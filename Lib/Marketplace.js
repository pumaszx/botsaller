'use strict';
// Cliente do Marketplace (bot -> Dashboard). Usa a MESMA credencial que já assina as vendas e a Wallet

// envia taxa/forma de pagamento: tudo isso a Dashboard decide. Cada chamada leva o ID do Discord de quem clicou (actor).
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function readEnvFile(file) {
    const out = {};
    try {
        for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
            const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
            if (!m || m[1].startsWith('#')) continue;
            out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
        }
    } catch (e) { /* sem .env */ }
    return out;
}

let cfg; // undefined = não leu | null = desligado
try { require('./Auth02Client').aoMudarChave(() => { cfg = undefined; }); } catch (e) { /* sem cliente Auth02 */ }
function loadConfig(force = false) {
    if (cfg !== undefined && !force) return cfg;
    const dashboardConfig = require('./DashboardConfig').readDashboardConfig();
    const salesUrl = dashboardConfig.url;
    const key = dashboardConfig.key;
    const botId = dashboardConfig.botId;
    const okUrl = /^https:\/\/[^\s/]+/i.test(salesUrl) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(salesUrl);
    if (!okUrl || !/^[0-9a-f]{64}$/i.test(key) || !/^\d{15,25}$/.test(botId)) return null; // não guarda "desligado": a chave pode chegar depois
    const url = salesUrl.replace(/\/api\/public\/bot\/sales\/?$/, '/api/public/bot/marketplace');
    if (url === salesUrl) return (cfg = null);
    let origin;
    try { origin = new URL(salesUrl).origin; } catch (e) { return (cfg = null); }
    return (cfg = { url, key, botId, origin });
}

const isConfigured = () => !!loadConfig();
const dashboardOrigin = () => (loadConfig() || {}).origin || null;

/**
 * @param {string} action
 * @param {{id:string,name?:string,avatar_url?:string}|null} actor  quem clicou (ID do Discord)
 * @param {object} [extra]
 * @returns {Promise<{ok:boolean, status:number, data?:any, error?:string, message?:string}>}
 */
async function api(action, actor, extra = {}) {
    const c = loadConfig();
    if (!c) return { ok: false, status: 0, error: 'marketplace_disabled', message: 'O Marketplace ainda não está conectado à Dashboard deste bot (faltam DASHBOARD_API_URL / DASHBOARD_API_KEY).' };
    const body = { ...extra, action, bot_id: c.botId };
    if (actor) body.actor = { id: String(actor.id), name: actor.name || undefined, avatar_url: actor.avatar_url || undefined };
    const raw = JSON.stringify(body);
    try {
        const { postSigned } = require('./DashboardHttp');
        const res = await postSigned({ url: c.url, key: c.key, botId: c.botId, raw, timeoutMs: 20_000 });
        let json = {};
        try { json = JSON.parse(res.text) || {}; } catch (e) { /* não é JSON */ }
        if (res.status >= 200 && res.status < 300 && json.success) return { ok: true, status: res.status, data: json.data };
        if (!json.error) return { ok: false, status: res.status, error: 'resposta_invalida', message: 'A Dashboard não respondeu como esperado. Tente novamente em instantes.' };
        return { ok: false, status: res.status, error: json.error, message: json.message || friendly(json.error, res.status) };
    } catch (e) {
        return { ok: false, status: 0, error: e && e.name === 'TimeoutError' ? 'timeout' : 'network', message: 'Não consegui falar com a Dashboard agora. Tente novamente em instantes.' };
    }
}

function friendly(error, status) {
    if (status === 401) return 'Este bot não está autorizado na Dashboard.';
    if (status === 429) return 'Muitas ações seguidas. Aguarde alguns segundos.';
    if (status >= 500) return 'A Dashboard teve um problema. Tente novamente em instantes.';
    return 'Não foi possível concluir a ação.';
}

/** Perfil do usuário do Discord no formato que a Dashboard espera. */
function actorOf(user) {
    let avatar;
    try { avatar = user.displayAvatarURL({ extension: 'png', size: 128 }); } catch (e) { /* sem avatar */ }
    return { id: user.id, name: user.globalName || user.username, avatar_url: avatar };
}

/** R$ a partir de centavos inteiros. */
function brl(cents) {
    const neg = cents < 0; const a = Math.abs(Number(cents) || 0);
    const int = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${neg ? '-' : ''}R$ ${int},${String(a % 100).padStart(2, '0')}`;
}

module.exports = { api, actorOf, brl, isConfigured, dashboardOrigin, loadConfig };
