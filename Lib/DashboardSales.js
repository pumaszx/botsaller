'use strict';
// Envia cada venda aprovada para a Dashboard Oryn (POST <DASHBOARD_API_URL>).
//
// - Nunca atrapalha o bot: reportSale() não lança erro e não bloqueia a entrega.
// - Autenticação por assinatura HMAC: a chave (DASHBOARD_API_KEY) NUNCA vai na requisição, só a assinatura
//   de "<timestamp>.<corpo>" (headers x-oryn-*). Ver src/lib/sales-auth.server.ts na Dashboard.
// - Não perde venda: antes de enviar, grava numa fila em disco (DataBaseJson/dashboard_sales_outbox.json).
//   Se a Dashboard estiver fora do ar, tenta de novo com espera crescente (até 7 dias). Reenviar é seguro:
//   a Dashboard ignora pedido repetido (único por bot + pedido).
// - Configuração (a Dashboard grava no .env do bot no deploy): DASHBOARD_API_URL e DASHBOARD_API_KEY.
//   Sem elas a integração fica desligada e o bot funciona normalmente.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const OUTBOX_FILE = path.join(ROOT, 'DataBaseJson', 'dashboard_sales_outbox.json');

const REQUEST_TIMEOUT_MS = 10_000;
const FLUSH_INTERVAL_MS = 30_000;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_OUTBOX = 1000;
const BACKOFF_MS = [10_000, 30_000, 120_000, 600_000, 1_800_000, 3_600_000];
const PERMANENT_STATUS = new Set([400, 404, 413, 422]); // reenviar igual não adianta: descarta e loga

const TAG = '\x1b[36m[Dashboard]\x1b[35m';
const log = (msg) => console.log(`${TAG} ${msg}\x1b[0m`);
const warn = (msg) => console.warn(`\x1b[31m[Dashboard]\x1b[0m ${msg}`);

/* ---------------------------- configuração ---------------------------- */

function readEnvFile(file) {
    const out = {};
    try {
        for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
            const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
            if (!m || m[1].startsWith('#')) continue;
            out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
        }
    } catch (e) { /* sem .env: tudo bem */ }
    return out;
}

let cached; // undefined = ainda não leu | null = desligada | objeto = ativa
let loggedOff = false;
try { require('./Auth02Client').aoMudarChave(() => { cached = undefined; }); } catch (e) { /* sem cliente Auth02 */ }
function loadConfig() {
    if (cached !== undefined) return cached;
    const dashboardConfig = require('./DashboardConfig').readDashboardConfig();
    const url = dashboardConfig.url;
    const key = dashboardConfig.key;
    const fallbackBotId = dashboardConfig.botId;

    if (!url || !key) {
        // Não guarda "desligada": a chave pode chegar depois (busca automática na Dashboard no boot).
        if (!loggedOff) { loggedOff = true; log('integração de vendas aguardando a chave da Dashboard (link.json / api_key.json).'); }
        return null;
    }
    const urlOk = /^https:\/\/[^\s/]+/i.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(url);
    if (!urlOk || !/^[0-9a-f]{64}$/i.test(key)) {
        warn('DASHBOARD_API_URL precisa ser https:// e DASHBOARD_API_KEY precisa ter 64 caracteres hex. Integração desligada.');
        return (cached = null);
    }
    log('integração de vendas ativa.');
    cached = { url, key, fallbackBotId };
    startTimer();
    return cached;
}

/* ------------------------------- envio ------------------------------- */

const sign = (key, ts, raw) => crypto.createHmac('sha256', key).update(`${ts}.${raw}`).digest('hex');

/** @returns {'sent'|'permanent'|'retry'} */
async function send(cfg, payload) {
    const raw = JSON.stringify(payload); // o MESMO texto é assinado e enviado
    try {
        const { postSigned } = require('./DashboardHttp');
        const res = await postSigned({ url: cfg.url, key: cfg.key, botId: payload.bot_id, raw, timeoutMs: REQUEST_TIMEOUT_MS });
        if (res.status === 200 || res.status === 201) return 'sent';
        if (PERMANENT_STATUS.has(res.status)) {
            warn(`venda ${payload.order_id} recusada pela Dashboard (HTTP ${res.status}); descartada.`);
            return 'permanent';
        }
        if (res.status === 401 || res.status === 403) warnOnce(`Dashboard recusou a autenticação (HTTP ${res.status}). Confira DASHBOARD_API_KEY.`);
        return 'retry';
    } catch (e) {
        warnOnce(`não consegui falar com a Dashboard (${e && e.name === 'TimeoutError' ? 'tempo esgotado' : e.cause?.code || e.message}). Vou tentar de novo.`);
        return 'retry';
    }
}

let lastWarn = 0;
function warnOnce(msg) { // no máx. 1 aviso a cada 10 min: Dashboard fora do ar não enche o console
    if (Date.now() - lastWarn < 10 * 60_000) return;
    lastWarn = Date.now();
    warn(msg);
}

/* --------------------------- fila em disco --------------------------- */

function readOutbox() {
    try {
        const v = JSON.parse(fs.readFileSync(OUTBOX_FILE, 'utf8'));
        return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
}

function writeOutbox(items) {
    try {
        fs.mkdirSync(path.dirname(OUTBOX_FILE), { recursive: true });
        const tmp = `${OUTBOX_FILE}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(items));
        fs.renameSync(tmp, OUTBOX_FILE); // troca atômica: nunca fica arquivo pela metade
    } catch (e) {
        warn(`não consegui gravar a fila de vendas: ${e.message}`);
    }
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
            const items = readOutbox();
            const due = items.find((i) => i.nextAt <= now);
            if (!due) break;

            const result = now - due.createdAt > MAX_AGE_MS ? 'permanent' : await send(cfg, due.payload);
            const current = readOutbox();
            const idx = current.findIndex((i) => i.key === due.key);
            if (idx === -1) continue;
            if (result === 'sent' || result === 'permanent') {
                current.splice(idx, 1);
            } else {
                const attempts = (current[idx].attempts || 0) + 1;
                current[idx].attempts = attempts;
                current[idx].nextAt = Date.now() + BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)];
            }
            writeOutbox(current);
            if (result === 'retry') break; // Dashboard indisponível: espera o próximo ciclo
        }
    } catch (e) {
        warn(`erro ao enviar fila de vendas: ${e.message}`);
    } finally {
        flushing = false;
    }
}

let timer = null;
function startTimer() {
    if (timer) return;
    timer = setInterval(() => { flush().catch(() => {}); }, FLUSH_INTERVAL_MS);
    if (timer.unref) timer.unref();
    const first = setTimeout(() => { flush().catch(() => {}); }, 15_000); // reenvia o que sobrou antes de um reinício
    if (first.unref) first.unref();
}

/* ------------------------------- API ------------------------------- */

const queuedThisRun = new Set();

/**
 * Registra uma venda aprovada para ir à Dashboard. Fire-and-forget: nunca lança e não precisa de await.
 * @param {object} s
 * @param {object} [s.client]       discord.js Client (o id do bot vem de client.user.id)
 * @param {string|number} s.orderId id do pedido (único por bot — é a chave anti-duplicidade)
 * @param {string|number} s.customerId  id do cliente no Discord
 * @param {string} s.product
 * @param {string} [s.variant]
 * @param {number} s.value          valor total pago em REAIS (ex.: 12.5)
 * @param {number} [s.quantity]
 * @param {number} [s.paidAt]       epoch ms (padrão: agora)
 * @param {object} [s.metadata]
 */
function reportSale(s) {
    try {
        const cfg = loadConfig();
        if (!cfg) return;

        const botId = String((s.client && s.client.user && s.client.user.id) || cfg.fallbackBotId || '');
        const orderId = String(s.orderId == null ? '' : s.orderId).trim();
        const customerId = String(s.customerId == null ? '' : s.customerId).trim();
        const product = String(s.product == null ? '' : s.product).trim();
        const amountCents = Math.round(Number(s.value) * 100);
        if (!/^[0-9]{15,25}$/.test(botId) || !orderId || !customerId || !product || !Number.isFinite(amountCents) || amountCents < 0) {
            warn(`venda ignorada (dados incompletos): pedido=${orderId || '?'} bot=${botId || '?'}`);
            return;
        }

        const key = `${botId}:${orderId}`;
        if (queuedThisRun.has(key)) return; // já enfileirada neste ciclo de vida do bot
        queuedThisRun.add(key);
        if (queuedThisRun.size > 2000) queuedThisRun.delete(queuedThisRun.values().next().value);

        const items = readOutbox();
        if (items.some((i) => i.key === key)) return;
        if (items.length >= MAX_OUTBOX) {
            warn('fila de vendas cheia; descartando a mais antiga.');
            items.shift();
        }

        const paidAt = Number(s.paidAt) > 0 ? Number(s.paidAt) : Date.now();
        items.push({
            key,
            createdAt: Date.now(),
            attempts: 0,
            nextAt: 0,
            payload: {
                order_id: orderId,
                bot_id: botId,
                customer_id: customerId,
                product: product.slice(0, 200),
                variant: s.variant ? String(s.variant).slice(0, 200) : null,
                amount_cents: amountCents,
                quantity: Math.max(1, Math.floor(Number(s.quantity) || 1)),
                paid_at: new Date(paidAt).toISOString(),
                payment_status: 'PAID',
                metadata: s.metadata && typeof s.metadata === 'object' ? s.metadata : {},
            },
        });
        writeOutbox(items);
        flush().catch(() => {});
    } catch (e) {
        warn(`falha ao registrar venda: ${e.message}`);
    }
}

module.exports = { reportSale, flush };
