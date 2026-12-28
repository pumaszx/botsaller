'use strict';
// Link assinado "Configurar na dashboard": o dono clica no botão, o bot gera um link de 30 min assinado com a chave
// do próprio bot (api_key.json) e a dashboard vincula o bot à conta do Discord de quem clicou (ver /vincular/<token>).
const crypto = require('crypto');
const { readDashboardConfig } = require('./DashboardConfig');
const Auth02Client = require('./Auth02Client');

const TTL_MS = 30 * 60_000;

function gerarLink(userId, botId, botName) {
    const cfg = readDashboardConfig();
    const info = Auth02Client.describe();
    const origin = info && info.origin;
    const id = String(botId || cfg.botId || '').trim();
    if (!origin || !cfg.key || !/^\d{15,25}$/.test(id) || !/^\d{15,25}$/.test(String(userId))) return null;
    const body = Buffer.from(JSON.stringify({ b: id, u: String(userId), n: String(botName || 'Meu bot').slice(0, 80), e: Date.now() + TTL_MS }), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', cfg.key).update(body).digest('hex');
    return { url: `${origin}/vincular/${body}.${sig}`, origin };
}

module.exports = { gerarLink };
