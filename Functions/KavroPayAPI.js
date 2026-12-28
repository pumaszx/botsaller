// KavroPay - cliente da API Pix (https://docs.kavropay.online)
// Base URL: https://api.kavropay.online/v1 | Auth: header "Authorization: Bearer <chave>"
// Chaves: a doc de autenticacao usa kvk_live_/kvk_test_ e o llms.txt usa sk_live_/sk_test_ -> aceitamos os dois.
// Valor SEMPRE como string decimal com 2 casas ("49.90"). Minimo por cobranca: R$ 0,05.
// Limite da API: 120 req/min por chave -> este cliente limita a si mesmo (ver aguardarVaga).
const crypto = require('crypto');
const { configuracao } = require('../DataBaseJson');
const { httpRequest } = require('./PaymentsCore');

const BASE_URL = 'https://api.kavropay.online/v1';

const KavroStatus = Object.freeze({
    WAITING_PAYMENT: 'waiting_payment',
    PAID: 'paid',
    EXPIRED: 'expired',
    CANCELLED: 'cancelled',
});

function getToken() {
    return String(configuracao.get('pagamentos.kavropaytoken') || '').trim();
}

// Chave salva (independente de estar ativada)
function isConfigured() {
    return !!getToken();
}

// Ativada + chave salva -> usada nos pagamentos
function isEnabled() {
    return !!(configuracao.get('pagamentos.KavroPaySystem') && getToken());
}

// Formato aceito: kvk_live_ / kvk_test_ (doc de autenticacao) ou sk_live_ / sk_test_ (llms.txt)
function isValidKeyFormat(key) {
    return /^(kvk|sk)_(live|test)_[A-Za-z0-9_\-]{8,}$/.test(String(key || '').trim());
}

// Chave de sandbox (testes, sem movimentacao real)?
function isTestKey(key) {
    return /^(kvk|sk)_test_/.test(String(key || '').trim());
}

function extractError(err) {
    const d = err?.response?.data;
    const st = err?.response?.status;
    if (d) {
        if (typeof d === 'string') return d.slice(0, 300);
        if (Array.isArray(d.message) && d.message.length) return d.message.map(String).join('; ').slice(0, 300);
        if (typeof d.message === 'string' && d.message) return d.message;
        if (typeof d.error === 'string' && d.error) return d.error;
        if (d.error && typeof d.error.message === 'string') return d.error.message;
        if (typeof d.detail === 'string') return d.detail;
    }
    if (st === 401) return 'Chave de API invalida, ausente ou expirada (401).';
    if (st === 403) return 'A chave de API nao tem o escopo necessario para esta rota (403).';
    if (st === 429) return 'Limite de requisicoes da KavroPay excedido (429). Tente novamente em instantes.';
    return err?.message || 'Erro desconhecido';
}

// Limitador local (janela deslizante de 60s). A KavroPay aceita 120 req/min por chave e o polling
// dos carrinhos abertos pode estourar isso. Consultas usam ate 90/min; criar cobranca (prioridade)
// pode usar ate 115/min, entao um pico de consultas nunca trava uma venda nova.
const RL = { windowMs: 60000, hits: [] };

async function aguardarVaga(prioridade) {
    const limite = prioridade ? 115 : 90;
    for (;;) {
        const agora = Date.now();
        RL.hits = RL.hits.filter(t => agora - t < RL.windowMs);
        if (RL.hits.length < limite) { RL.hits.push(agora); return; }
        const espera = RL.windowMs - (agora - RL.hits[0]) + 25;
        if (!prioridade && espera > 15000) {
            const e = new Error('Limite local de requisicoes da KavroPay atingido. Tente novamente em instantes.');
            e.response = { status: 429 };
            throw e;
        }
        await new Promise(r => setTimeout(r, Math.min(espera, 5000)));
    }
}

async function kavroRequest({ method, path, params, data, token, headers: extra }, opts = {}) {
    const key = token || getToken();
    if (!key) throw new Error('Chave de API da KavroPay nao configurada.');
    const { priority, ...httpOpts } = opts;
    const headers = { Authorization: `Bearer ${key}`, ...(extra || {}) };
    if (data !== undefined) headers['Content-Type'] = 'application/json';
    await aguardarVaga(!!priority);
    return httpRequest({ method, url: `${BASE_URL}${path}`, params, data, headers }, httpOpts);
}

// POST /v1/charges -> cobranca Pix (cash-in)
// Retorna { id, status, amount, fee, net, pix_copy_paste, qr_code_base64, payment_link, expires_at, ... }
async function criarCobranca({ amount, description, externalId, expiresInMinutes, metadata, customer }) {
    const valor = Number(Number(amount).toFixed(2));
    if (!Number.isFinite(valor) || valor < 0.05) {
        throw new Error('Valor invalido para pagamento via KavroPay (minimo R$ 0,05).');
    }
    const body = { amount: valor.toFixed(2) }; // string com 2 casas
    // "description" e obrigatorio na API: nunca enviar vazio
    body.description = String(description || 'Pagamento').slice(0, 140);
    if (externalId) body.externalId = String(externalId).slice(0, 100);
    if (expiresInMinutes) body.expiresInMinutes = Math.max(1, Math.floor(expiresInMinutes));
    if (metadata && typeof metadata === 'object') body.metadata = metadata;
    if (customer && typeof customer === 'object') body.customer = customer;

    // Idempotency-Key: se houver retry por timeout/5xx dentro do httpRequest, a API devolve a mesma cobranca (sem duplicar).
    const headers = { 'Idempotency-Key': crypto.randomUUID() };
    const res = await kavroRequest({ method: 'post', path: '/charges', data: body, headers }, { timeout: 15000, maxRetries: 1, priority: true });
    const out = res.data?.data && !res.data?.id ? res.data.data : res.data;
    return out;
}

// GET /v1/charges/{id}/status (endpoint leve p/ polling, retorna { id, status, paid, paid_at, amount })
// Se o endpoint leve falhar (404/formato inesperado), cai para GET /v1/charges/{id} (objeto completo).
// id pode ser o PAY... ou o externalId.
async function consultarCobranca(id, opts = {}) {
    const rotaId = encodeURIComponent(String(id));
    const reqOpts = { timeout: opts.timeout ?? 8000, maxRetries: opts.maxRetries ?? 2 };
    const normalizar = (r) => (r.data?.data && !r.data?.status ? r.data.data : r.data);
    try {
        const leve = normalizar(await kavroRequest({ method: 'get', path: `/charges/${rotaId}/status` }, reqOpts));
        if (leve && (leve.status !== undefined || leve.paid !== undefined)) return leve;
    } catch (e) {
        const st = e?.response?.status;
        if (st === 401 || st === 403 || st === 429) throw e; // erro de chave/limite: o fallback falharia igual
    }
    return normalizar(await kavroRequest({ method: 'get', path: `/charges/${rotaId}` }, reqOpts));
}

// Le o status em minusculo, tolerando variacoes de formato da resposta
function lerStatus(tx) {
    const s = tx?.status ?? tx?.data?.status ?? tx?.charge?.status ?? '';
    return String(s).trim().toLowerCase();
}

function isPaid(tx) {
    return lerStatus(tx) === KavroStatus.PAID || tx?.paid === true;
}

// GET /v1/balance -> { available, blocked, currency }
async function buscarSaldo(token, opts = {}) {
    const res = await kavroRequest(
        { method: 'get', path: '/balance', token },
        { timeout: opts.timeout ?? 8000, maxRetries: opts.maxRetries ?? 1 }
    );
    return res.data;
}

// Gera o Buffer do QR Code: usa o base64 da KavroPay; se faltar, gera a partir do Copia e Cola
async function qrBuffer(cob) {
    try {
        if (cob?.qr_code_base64) {
            const b64 = String(cob.qr_code_base64).replace(/^data:image\/\w+;base64,/, '');
            const buf = Buffer.from(b64, 'base64');
            if (buf.length > 0) return buf;
        }
    } catch (e) {}
    try {
        if (cob?.pix_copy_paste) {
            const QRCode = require('qrcode');
            return await QRCode.toBuffer(String(cob.pix_copy_paste), { margin: 1, width: 400 });
        }
    } catch (e) {}
    return null;
}

module.exports = {
    BASE_URL,
    KavroStatus,
    getToken,
    isConfigured,
    isEnabled,
    isValidKeyFormat,
    isTestKey,
    extractError,
    kavroRequest,
    criarCobranca,
    consultarCobranca,
    lerStatus,
    isPaid,
    buscarSaldo,
    qrBuffer,
};
