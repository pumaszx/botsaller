// EvoPay - cliente da API Pix (https://docs.evopay.cash)
// Base URL: https://pix.evopay.cash/v1 | Auth: header "API-Key: <UUID v4>"
// Valores SEMPRE em reais decimais (10.50) - nunca em centavos.
const { configuracao } = require('../DataBaseJson');
const { httpRequest } = require('./PaymentsCore');

const BASE_URL = 'https://pix.evopay.cash/v1';

const EvoStatus = Object.freeze({
    PENDING: 'PENDING',
    COMPLETED: 'COMPLETED',
    CANCELED: 'CANCELED',
    WAITING_FOR_REFUND: 'WAITING_FOR_REFUND',
    REFUNDED: 'REFUNDED',
    EXPIRED: 'EXPIRED',
});

const PIX_TYPES = ['cpf', 'cnpj', 'email', 'phone', 'evp'];

function getToken() {
    return String(configuracao.get('pagamentos.evopaytoken') || '').trim();
}

// Token salvo (independente de estar ativada)
function isConfigured() {
    return !!getToken();
}

// Ativada + token salvo -> usada nos pagamentos
function isEnabled() {
    return !!(configuracao.get('pagamentos.EvoPaySystem') && getToken());
}

function extractError(err) {
    const d = err?.response?.data;
    if (d) {
        if (typeof d === 'string') return d;
        if (d.message) return String(d.message);
        if (d.error) return String(d.error);
    }
    if (err?.response?.status === 401) return 'Token invalido, ausente ou conta bloqueada (401).';
    return err?.message || 'Erro desconhecido';
}

// payerName da EvoPay aceita apenas letras e espacos (^[a-zA-Z ]+$)
function sanitizeName(name) {
    const s = String(name || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z ]/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim()
        .slice(0, 60);
    return s;
}

async function evoRequest({ method, path, params, data, token }, opts = {}) {
    const key = token || getToken();
    if (!key) throw new Error('Token da EvoPay nao configurado.');
    const headers = { 'API-Key': key };
    if (data !== undefined) headers['Content-Type'] = 'application/json';
    return httpRequest({ method, url: `${BASE_URL}${path}`, params, data, headers }, opts);
}

// POST /v1/pix -> cobranca Pix (cash-in)
// Retorna { id, status, amount, taxAmount, amountWithTax, qrCodeText, qrCodeBase64, qrCodeUrl }
async function criarCobranca({ amount, payerName, externalReference, callbackUrl }) {
    const valor = Number(Number(amount).toFixed(2));
    if (!Number.isFinite(valor) || valor < 1) {
        throw new Error('O valor minimo para pagamento via EvoPay e R$ 1,00.');
    }
    const body = { amount: valor };
    const nome = sanitizeName(payerName);
    if (nome) body.payerName = nome;
    if (externalReference) body.externalReference = String(externalReference);
    if (callbackUrl) body.callbackUrl = callbackUrl;

    // externalReference identifica a cobranca -> retry seguro em 5xx/timeout
    const res = await evoRequest({ method: 'post', path: '/pix', data: body }, { timeout: 15000, maxRetries: 1 });
    return res.data;
}

// GET /v1/pix?id=... -> consulta cobranca/transacao
async function consultarCobranca(id, opts = {}) {
    const res = await evoRequest(
        { method: 'get', path: '/pix', params: { id } },
        { timeout: opts.timeout ?? 8000, maxRetries: opts.maxRetries ?? 2 }
    );
    return res.data;
}

// GET /v1/account/balance -> { balance, eligibleWithdraw }
async function buscarSaldo(token, opts = {}) {
    const res = await evoRequest(
        { method: 'get', path: '/account/balance', token },
        { timeout: opts.timeout ?? 8000, maxRetries: opts.maxRetries ?? 1 }
    );
    return res.data;
}

// POST /v1/withdraw -> saque (cash-out) para chave Pix
// SEM retry automatico: e movimentacao de dinheiro.
async function criarSaque({ amount, pixKey, pixType, callbackUrl }) {
    const type = String(pixType || '').toLowerCase();
    if (!PIX_TYPES.includes(type)) {
        throw new Error(`Tipo de chave invalido. Use: ${PIX_TYPES.join(', ')}.`);
    }
    const body = { amount: Number(Number(amount).toFixed(2)), pixKey: String(pixKey).trim(), pixType: type };
    if (callbackUrl) body.callbackUrl = callbackUrl;
    const res = await evoRequest({ method: 'post', path: '/withdraw', data: body }, { timeout: 20000, maxRetries: 0 });
    return res.data;
}

// GET /v1/account/transactions -> { total, pages, transactions }
async function listarTransacoes(params = {}, opts = {}) {
    const res = await evoRequest(
        { method: 'get', path: '/account/transactions', params },
        { timeout: opts.timeout ?? 15000, maxRetries: opts.maxRetries ?? 2 }
    );
    return res.data;
}

// Gera o Buffer do QR Code: usa o base64 da EvoPay; se faltar, gera a partir do Copia e Cola
async function qrBuffer(cob) {
    try {
        if (cob?.qrCodeBase64) {
            const b64 = String(cob.qrCodeBase64).replace(/^data:image\/\w+;base64,/, '');
            const buf = Buffer.from(b64, 'base64');
            if (buf.length > 0) return buf;
        }
    } catch (e) {}
    try {
        if (cob?.qrCodeText) {
            const QRCode = require('qrcode');
            return await QRCode.toBuffer(String(cob.qrCodeText), { margin: 1, width: 400 });
        }
    } catch (e) {}
    return null;
}

module.exports = {
    BASE_URL,
    EvoStatus,
    PIX_TYPES,
    getToken,
    isConfigured,
    isEnabled,
    extractError,
    sanitizeName,
    evoRequest,
    criarCobranca,
    consultarCobranca,
    buscarSaldo,
    criarSaque,
    listarTransacoes,
    qrBuffer,
};
