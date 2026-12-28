// GoatPay - cliente da API Pix (https://docs.goatpay.com.br)
// Base URL: https://api.goatpay.com.br/v1 | Auth: header "X-API-Key: gp_live_..."
// Valor em reais (number), minimo R$ 1,00. Resposta de sucesso: { success, message, data, requestId }.
// Permissoes necessarias na chave: payment-pix/create, payment-pix/get, account/balance.
const { configuracao } = require('../DataBaseJson');
const { httpRequest } = require('./PaymentsCore');

const BASE_URL = 'https://api.goatpay.com.br/v1';

const GoatStatus = Object.freeze({
    PENDING: 'PENDING',
    PROCESSING: 'PROCESSING',
    COMPLETED: 'COMPLETED',
    FAILED: 'FAILED',
    CANCELED: 'CANCELED',
    REVERSED: 'REVERSED',
});

function getToken() {
    return String(configuracao.get('pagamentos.goatpaytoken') || '').trim();
}

// Chave salva (independente de estar ativada)
function isConfigured() {
    return !!getToken();
}

// Ativada + chave salva -> usada nos pagamentos
function isEnabled() {
    return !!(configuracao.get('pagamentos.GoatPaySystem') && getToken());
}

// Formato esperado: gp_live_...
function isValidKeyFormat(key) {
    return /^gp_[A-Za-z0-9_\-]{8,}$/.test(String(key || '').trim());
}

function extractError(err) {
    const d = err?.response?.data;
    const st = err?.response?.status;
    if (d) {
        if (typeof d === 'string') return d.slice(0, 300);
        if (typeof d.message === 'string' && d.message) return d.message;
        if (d.error && typeof d.error.message === 'string') return d.error.message;
        if (typeof d.error === 'string' && d.error) return d.error;
    }
    if (st === 401) return 'Chave de API invalida, ausente ou revogada (401).';
    if (st === 403) return 'A chave de API nao tem permissao para esta rota ou o IP nao esta liberado (403).';
    if (st === 429) return 'Limite de requisicoes da GoatPay excedido (429). Tente novamente em instantes.';
    return err?.message || 'Erro desconhecido';
}

async function goatRequest({ method, path, params, data, token, headers: extra }, opts = {}) {
    const key = token || getToken();
    if (!key) throw new Error('Chave de API da GoatPay nao configurada.');
    const headers = { 'X-API-Key': key, ...(extra || {}) };
    if (data !== undefined) headers['Content-Type'] = 'application/json';
    return httpRequest({ method, url: `${BASE_URL}${path}`, params, data, headers }, opts);
}

// A API devolve { success, message, data, requestId }; aqui sempre retornamos so o "data"
function unwrap(res) {
    const body = res?.data;
    if (body && typeof body === 'object' && body.data !== undefined && body.data !== null) return body.data;
    return body;
}

// POST /payment-pix/create -> cobranca Pix
// Retorna { id, status, amount, copyPaste, qrCodeBase64, qrcodeUrl, expiresAt, ... }
async function criarCobranca({ amount, description, externalReference, expirationSeconds, payerName }) {
    const valor = Number(Number(amount).toFixed(2));
    if (!Number.isFinite(valor) || valor < 1) {
        throw new Error('Valor invalido para pagamento via GoatPay (minimo R$ 1,00).');
    }
    let desc = String(description || 'Pagamento').trim();
    if (desc.length < 3) desc = `Pagamento ${desc}`.trim().padEnd(3, '.');
    const body = {
        amount: valor,
        description: desc.slice(0, 180),
        coverFee: false,
    };
    if (externalReference) body.externalReference = String(externalReference).slice(0, 120);
    if (expirationSeconds) body.expirationSeconds = Math.min(604800, Math.max(60, Math.floor(expirationSeconds)));
    if (payerName) body.payerName = String(payerName).slice(0, 120);

    // maxRetries 0: nao reenviar o POST automaticamente (evita cobranca duplicada em timeout)
    const res = await goatRequest({ method: 'post', path: '/payment-pix/create', data: body }, { timeout: 15000, maxRetries: 0 });
    return unwrap(res);
}

// GET /payment-pix/get/{id} -> dados e status da cobranca (id interno ou externalReference)
async function consultarCobranca(id, opts = {}) {
    const res = await goatRequest(
        { method: 'get', path: `/payment-pix/get/${encodeURIComponent(String(id))}` },
        { timeout: opts.timeout ?? 8000, maxRetries: opts.maxRetries ?? 2 }
    );
    return unwrap(res);
}

// Le o status em maiusculo, tolerando variacoes de formato da resposta
function lerStatus(tx) {
    const s = tx?.status ?? tx?.data?.status ?? '';
    return String(s).trim().toUpperCase();
}

function isPaid(tx) {
    return lerStatus(tx) === GoatStatus.COMPLETED;
}

// GET /account/balance -> { availableAmount, pendingAmount, blockedAmount, ... }
async function buscarSaldo(token, opts = {}) {
    const res = await goatRequest(
        { method: 'get', path: '/account/balance', token },
        { timeout: opts.timeout ?? 8000, maxRetries: opts.maxRetries ?? 1 }
    );
    return unwrap(res);
}

// Gera o Buffer do QR Code: usa o base64 da GoatPay; se faltar, gera a partir do Copia e Cola
async function qrBuffer(cob) {
    try {
        const b64src = cob?.qrCodeBase64 || cob?.qrCodeImage;
        if (b64src) {
            const b64 = String(b64src).replace(/^data:image\/\w+;base64,/, '');
            const buf = Buffer.from(b64, 'base64');
            if (buf.length > 0) return buf;
        }
    } catch (e) {}
    try {
        if (cob?.copyPaste) {
            const QRCode = require('qrcode');
            return await QRCode.toBuffer(String(cob.copyPaste), { margin: 1, width: 400 });
        }
    } catch (e) {}
    return null;
}

module.exports = {
    BASE_URL,
    GoatStatus,
    getToken,
    isConfigured,
    isEnabled,
    isValidKeyFormat,
    extractError,
    goatRequest,
    criarCobranca,
    consultarCobranca,
    lerStatus,
    isPaid,
    buscarSaldo,
    qrBuffer,
};
