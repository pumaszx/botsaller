// Configuração central da Dashboard: altere o domínio em link.json e a credencial em api_key.json.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

function readJson(name) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, name), 'utf8')); }
  catch (_) { return {}; }
}
function readEnvFile() {
  const out = {};
  try {
    for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !m[1].startsWith('#')) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  } catch (_) {}
  return out;
}
function auto() { try { return require('./Auth02Client'); } catch (_) { return null; } }
function readDashboardConfig() {
  const link = readJson('link.json');
  const secret = readJson('api_key.json');
  const config = readJson('config.json');
  const env = readEnvFile();
  // Os JSONs separados têm prioridade para facilitar futuras trocas de domínio/chave.
  let url = String(link.dashboardUrl || link.dashboardApiUrl || link.url || process.env.DASHBOARD_API_URL || env.DASHBOARD_API_URL || '').trim();
  // Aceita tanto o domínio puro quanto o endpoint antigo de vendas.
  if (url && !/\/api\/public\/bot\/sales\/?$/i.test(url)) url = url.replace(/\/+$/, '') + '/api/public/bot/sales';
  return {
    url,
    // A chave buscada sozinha na Dashboard (Auth02Client.garantirChave) vem primeiro; depois api_key.json/variáveis.
    key: String((auto() && auto().chaveAtual()) || secret.apiKey || secret.dashboardApiKey || process.env.DASHBOARD_API_KEY || env.DASHBOARD_API_KEY || '').trim(),
    // Sem CLIENT_ID configurado, o ID do bot sai do próprio token.
    botId: String(process.env.CLIENT_ID || env.CLIENT_ID || config.CLIENT_ID || config.botid || (auto() && auto().botIdDoToken(process.env.DISCORD_TOKEN || process.env.TOKEN || config.token)) || '').trim()
  };
}
module.exports = { readDashboardConfig };
