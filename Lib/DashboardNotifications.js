'use strict';
// Open Notifications: envia eventos operacionais reais do bot para a Dashboard
// (POST <dashboard>/api/public/bot/notification-event).
//
// - Mesma autenticação HMAC e mesma chave das vendas (DashboardHttp.postSigned). A chave nunca vai na requisição.
// - Fire-and-forget: notify() nunca lança e nunca bloqueia venda, entrega ou ticket.
// - Fila em disco própria (DataBaseJson/dashboard_notifications_outbox.json) com reenvio crescente por até 7 dias.
// - Anti-duplicidade: o event_id é determinístico (ex.: "sale:<pedido>") e a Dashboard ignora repetidos por bot + event_id.
// - Privacidade: a Dashboard recusa metadata com chaves como token/email/cpf/phone; aqui elas já são removidas antes de enviar.
//   Nunca envie nome, contato ou chave Pix de cliente.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUTBOX_FILE = path.join(ROOT, 'DataBaseJson', 'dashboard_notifications_outbox.json');

const REQUEST_TIMEOUT_MS = 10_000;
const FLUSH_INTERVAL_MS = 30_000;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_OUTBOX = 1000;
const BACKOFF_MS = [10_000, 30_000, 120_000, 600_000, 1_800_000, 3_600_000];
const PERMANENT_STATUS = new Set([400, 404, 413, 422]);

const CATEGORIES = ['sales', 'payments', 'bots', 'withdrawals', 'stock', 'tickets', 'security', 'delivery'];
const PRIORITIES = ['urgent', 'high', 'normal', 'low'];
// Mesma regra da Dashboard (notification-event.ts): chaves assim são recusadas, então removemos antes.
const FORBIDDEN_KEY = /(?:token|secret|password|authorization|pix.?key|cpf|email|phone|customer.?name)/i;

const TAG = '\x1b[36m[Notificações]\x1b[35m';
const log = (msg) => console.log(`${TAG} ${msg}\x1b[0m`);
const warn = (msg) => console.warn(`\x1b[31m[Notificações]\x1b[0m ${msg}`);

let cached; // undefined = não leu | null = desligada | objeto = ativa
try { require('./Auth02Client').aoMudarChave(() => { cached = undefined; }); } catch (e) { /* sem cliente Auth02 */ }
function loadConfig() {
    if (cached !== undefined) return cached;
    const c = require('./DashboardConfig').readDashboardConfig();
    if (!c.url || !c.key) return null; // não guarda "desligada": a chave pode chegar depois
    if (!/^[0-9a-f]{64}$/i.test(c.key)) return (cached = null);
    const url = c.url.replace(/\/api\/public\/bot\/sales\/?$/i, '/api/public/bot/notification-event');
    const urlOk = /^https:\/\/[^\s/]+/i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(url);
    if (!urlOk || !/\/api\/public\/bot\/notification-event$/.test(url)) return (cached = null);
    cached = { url, key: c.key, fallbackBotId: c.botId };
    startTimer();
    return cached;
}

/** Id estável para dedupe: só [A-Za-z0-9:_-], 8..100 caracteres. */
function eventId(...parts) {
    let id = parts.map((p) => String(p == null ? '' : p)).join(':').replace(/[^A-Za-z0-9:_-]/g, '_');
    if (id.length < 8) id = id.padEnd(8, '_');
    return id.slice(0, 100);
}

function cleanMetadata(value, depth = 0) {
    if (depth > 4) return undefined;
    if (Array.isArray(value)) return value.slice(0, 20).map((v) => cleanMetadata(v, depth + 1)).filter((v) => v !== undefined);
    if (value && typeof value === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            if (FORBIDDEN_KEY.test(k)) continue;
            const c = cleanMetadata(v, depth + 1);
            if (c !== undefined) out[k] = c;
        }
        return out;
    }
    if (typeof value === 'string') return value.slice(0, 300);
    if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
    if (typeof value === 'boolean' || value === null) return value;
    return undefined;
}

async function send(cfg, payload) {
    const raw = JSON.stringify(payload); // o MESMO texto é assinado e enviado
    try {
        const { postSigned } = require('./DashboardHttp');
        const res = await postSigned({ url: cfg.url, key: cfg.key, botId: payload.bot_id, raw, timeoutMs: REQUEST_TIMEOUT_MS });
        if (res.status === 200 || res.status === 201) return 'sent';
        if (PERMANENT_STATUS.has(res.status)) {
            warn(`evento ${payload.event_id} recusado pela Dashboard (HTTP ${res.status}); descartado.`);
            return 'permanent';
        }
        if (res.status === 401 || res.status === 403) warnOnce(`Dashboard recusou a autenticação (HTTP ${res.status}). Confira a chave da API.`);
        return 'retry'; // 429, 5xx etc.
    } catch (e) {
        warnOnce(`não consegui falar com a Dashboard (${e && e.name === 'TimeoutError' ? 'tempo esgotado' : (e.cause && e.cause.code) || e.message}). Vou tentar de novo.`);
        return 'retry';
    }
}

let lastWarn = 0;
function warnOnce(msg) {
    if (Date.now() - lastWarn < 10 * 60_000) return;
    lastWarn = Date.now();
    warn(msg);
}

function readOutbox() {
    try { const v = JSON.parse(fs.readFileSync(OUTBOX_FILE, 'utf8')); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
function writeOutbox(items) {
    try {
        fs.mkdirSync(path.dirname(OUTBOX_FILE), { recursive: true });
        const tmp = `${OUTBOX_FILE}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(items));
        fs.renameSync(tmp, OUTBOX_FILE);
    } catch (e) { warn(`não consegui gravar a fila de notificações: ${e.message}`); }
}

let flushing = false;
async function flush() {
    if (flushing) return;
    const cfg = loadConfig();
    if (!cfg) return;
    flushing = true;
    try {
        for (;;) {
            const now = Date.now();
            const due = readOutbox().find((i) => i.nextAt <= now);
            if (!due) break;
            const result = now - due.createdAt > MAX_AGE_MS ? 'permanent' : await send(cfg, due.payload);
            const current = readOutbox();
            const idx = current.findIndex((i) => i.key === due.key);
            if (idx === -1) continue;
            if (result === 'sent' || result === 'permanent') current.splice(idx, 1);
            else {
                const attempts = (current[idx].attempts || 0) + 1;
                current[idx].attempts = attempts;
                current[idx].nextAt = Date.now() + BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)];
            }
            writeOutbox(current);
            if (result === 'retry') break;
        }
    } catch (e) { warn(`erro ao enviar fila de notificações: ${e.message}`); } finally { flushing = false; }
}

let timer = null;
function startTimer() {
    if (timer) return;
    timer = setInterval(() => { flush().catch(() => {}); }, FLUSH_INTERVAL_MS);
    if (timer.unref) timer.unref();
    const first = setTimeout(() => { flush().catch(() => {}); }, 20_000);
    if (first.unref) first.unref();
}

const queuedThisRun = new Set();

/**
 * Registra um evento. Nunca lança.
 * @param {object} e
 * @param {object} [e.client]   discord.js Client (id do bot = client.user.id)
 * @param {string} e.eventId    estável e único por acontecimento (use eventId(...))
 * @param {string} e.category   sales|payments|bots|withdrawals|stock|tickets|security|delivery
 * @param {string} e.type       ex.: "sale.approved", "delivery.completed"
 * @param {string} e.title
 * @param {string} [e.message]
 * @param {string} [e.status]   PAID, FAILED, OFFLINE, LOW...
 * @param {string} [e.priority] urgent|high|normal|low
 * @param {string} [e.entityType] order|ticket|product|bot|guild
 * @param {string|number} [e.entityId]
 * @param {number} [e.at]       epoch ms (padrão: agora)
 * @param {object} [e.metadata]
 * @returns {boolean} true se entrou na fila
 */
function notify(e) {
    try {
        const cfg = loadConfig();
        if (!cfg) return false;
        const botId = String((e.client && e.client.user && e.client.user.id) || cfg.fallbackBotId || '');
        const id = eventId(e.eventId);
        const title = String(e.title || '').trim().slice(0, 140);
        if (!/^[0-9]{15,25}$/.test(botId) || !e.eventId || !title || !CATEGORIES.includes(e.category) || !e.type) {
            warn(`evento ignorado (dados incompletos): ${e.eventId || '?'}`);
            return false;
        }
        const key = `${botId}:${id}`;
        if (queuedThisRun.has(key)) return false;
        queuedThisRun.add(key);
        if (queuedThisRun.size > 4000) queuedThisRun.delete(queuedThisRun.values().next().value);

        const items = readOutbox();
        if (items.some((i) => i.key === key)) return false;
        if (items.length >= MAX_OUTBOX) { warn('fila de notificações cheia; descartando a mais antiga.'); items.shift(); }

        const payload = {
            bot_id: botId,
            event_id: id,
            category: e.category,
            event_type: String(e.type).replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 60),
            title,
            message: String(e.message || '').trim().slice(0, 500),
            status: String(e.status || 'INFO').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 32).padEnd(2, '_'),
            metadata: cleanMetadata(e.metadata && typeof e.metadata === 'object' ? e.metadata : {}) || {},
        };
        if (PRIORITIES.includes(e.priority)) payload.priority = e.priority;
        if (e.entityType) payload.entity_type = String(e.entityType).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40);
        if (e.entityId != null && String(e.entityId)) payload.entity_id = String(e.entityId).slice(0, 128);
        const at = Number(e.at) > 0 ? Number(e.at) : Date.now();
        payload.occurred_at = new Date(at).toISOString();

        items.push({ key, createdAt: Date.now(), attempts: 0, nextAt: 0, payload });
        writeOutbox(items);
        flush().catch(() => {});
        return true;
    } catch (err) {
        warn(`falha ao registrar evento: ${err.message}`);
        return false;
    }
}

module.exports = { notify, flush, eventId, cleanMetadata, CATEGORIES };
