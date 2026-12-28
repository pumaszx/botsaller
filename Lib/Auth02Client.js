'use strict';
// Cliente da API Auth02 da Dashboard. Usa a MESMA configuração e assinatura HMAC das vendas
// (link.json / api_key.json, gravados pela Dashboard no deploy). Sem token fixo no código.
//
// FONTE ÚNICA DO DOMÍNIO: a ordem de leitura é a mesma de Lib/DashboardConfig.js (vendas, Wallet e Marketplace):
//   1) link.json  2) variável de ambiente / .env (DASHBOARD_API_URL)  3) config.json (legado).
// Antes, aqui, a variável de ambiente vencia o link.json: quem trocava o domínio no link.json continuava gerando o
// botão "Verificar-se" com o domínio ANTIGO se existisse um DASHBOARD_API_URL velho no painel da hospedagem ou num
// .env legado, e o Discord respondia "redirect_uri de OAuth2 inválido".
const fs = require('fs');
const path = require('path');
const { postSigned } = require('./DashboardHttp');

const ROOT = path.join(__dirname, '..');
const VERIFY_PATH = '/auth02/verify';
const CHAVE_PATH = '/api/public/auth02/chave';
const CHAVE_RE = /^[0-9a-f]{64}$/i;
let chaveMem = ''; // chave buscada na Dashboard (vale mesmo se a hospedagem não deixar gravar o api_key.json)
const ouvintes = []; // quem precisa saber quando a chave muda (módulos que guardam a chave em cache)

// Aviso obrigatório em toda mensagem de verificação (o Discord também lista o escopo "Entrar em servidores para você").
const DISCLOSURE = 'Ao verificar, você autoriza este servidor a te reconvidar automaticamente caso ele seja recriado. Você pode revogar quando quiser em Configurações > Apps autorizados.';

function readEnvFile(file) {
    const out = {};
    try {
        for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
            const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
            if (m && !m[1].startsWith('#')) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
        }
    } catch (e) { /* sem .env */ }
    return out;
}

function readJson(file) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return {}; }
}

/**
 * Reduz qualquer URL da Dashboard à ORIGEM (https://host[:porta]). Aceita o domínio puro, o endpoint antigo de
 * vendas (/api/public/bot/sales) ou qualquer rota: caminho, query e hash são descartados. null se inválida.
 */
function normalizeOrigin(raw) {
    const text = String(raw == null ? '' : raw).trim();
    if (!text) return null;
    let parsed;
    try { parsed = new URL(text); } catch (e) { return null; }
    const localHttp = parsed.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(parsed.hostname);
    if (parsed.protocol !== 'https:' && !localHttp) return null;
    return parsed.origin;
}

/** ID do bot a partir do token ("<id em base64>.<...>.<...>"). */
function botIdDoToken(token) {
    try {
        const id = Buffer.from(String(token || '').split('.')[0], 'base64').toString('utf8');
        return /^\d{15,25}$/.test(id) ? id : '';
    } catch (e) { return ''; }
}

/** Token do bot, na mesma ordem que o index.js usa no login (DISCORD_TOKEN, depois config.json). Só prova a identidade à Dashboard. */
function tokenDoBot() {
    const json = readJson(path.join(ROOT, 'config.json'));
    return String(process.env.DISCORD_TOKEN || process.env.TOKEN || json.token || '').trim();
}

function resolveSources() {
    const env = readEnvFile(path.join(ROOT, '.env'));
    const json = readJson(path.join(ROOT, 'config.json'));
    const linkJson = readJson(path.join(ROOT, 'link.json'));
    const keyJson = readJson(path.join(ROOT, 'api_key.json'));

    // Do mais para o menos prioritário. O primeiro com valor preenchido vence; os demais só servem de aviso.
    const urlCandidates = [
        { source: 'link.json', value: linkJson.dashboardUrl || linkJson.dashboardURL || linkJson.dashboardApiUrl || linkJson.url || linkJson.link },
        { source: 'process.env.DASHBOARD_API_URL', value: process.env.DASHBOARD_API_URL },
        { source: '.env DASHBOARD_API_URL', value: env.DASHBOARD_API_URL },
        { source: 'config.json', value: json.dashboardApiUrl || json.dashboardUrl },
    ].map((c) => ({ source: c.source, value: String(c.value || '').trim() })).filter((c) => c.value);

    // A chave que acabou de vir da Dashboard (chaveMem) é a mais confiável; depois vêm os arquivos/variáveis.
    const key = String(
        chaveMem || keyJson.apiKey || keyJson.api_key || keyJson.dashboardApiKey || keyJson.key ||
        process.env.DASHBOARD_API_KEY || env.DASHBOARD_API_KEY || json.dashboardApiKey || ''
    ).trim();
    // Sem CLIENT_ID configurado, o ID do bot sai do próprio token.
    const botId = String(
        process.env.CLIENT_ID || env.CLIENT_ID || json.CLIENT_ID || json.clientId || json.botid ||
        botIdDoToken(tokenDoBot()) || ''
    ).trim();
    return { urlCandidates, key, botId };
}

const logged = new Set();
function logOnce(id, fn) { if (logged.has(id)) return; logged.add(id); try { fn(); } catch (e) { /* log nunca derruba */ } }

/**
 * Configuração efetiva. `origin` = domínio da Dashboard; `source` = de onde veio; `conflicts` = outras fontes que
 * apontam para OUTRO domínio (ignoradas). Nunca inclui a chave. null se a Dashboard não estiver configurada.
 */
function getConfig() {
    const { urlCandidates, key, botId } = resolveSources();
    if (!/^[0-9a-f]{64}$/i.test(key) || !/^\d{15,25}$/.test(botId)) return null;

    const chosen = urlCandidates.find((c) => normalizeOrigin(c.value));
    if (!chosen) return null;
    const origin = normalizeOrigin(chosen.value);

    const conflicts = urlCandidates
        .filter((c) => c !== chosen)
        .map((c) => ({ source: c.source, origin: normalizeOrigin(c.value) }))
        .filter((c) => c.origin && c.origin !== origin);

    logOnce(`cfg:${origin}:${chosen.source}`, () => console.log(`[Auth02] Dashboard: ${origin} (fonte: ${chosen.source}) | redirect_uri: ${origin}${VERIFY_PATH}`));
    for (const c of conflicts) {
        logOnce(`conf:${c.source}:${c.origin}`, () => console.warn(`[Auth02] ATENÇÃO: ${c.source} aponta para ${c.origin}, mas o domínio em uso é ${origin} (${chosen.source}). Atualize ou remova o valor antigo.`));
    }
    return { origin, key, botId, source: chosen.source, conflicts };
}

/** URL de retorno do OAuth (cadastre em Redirects da aplicação Auth02). null se a Dashboard não estiver configurada. */
function redirectUrl() {
    const c = getConfig();
    return c ? `${c.origin}${VERIFY_PATH}` : null;
}

/** Resumo SEM segredos para painel/logs: { origin, source, redirect, conflicts } ou null. */
function describe() {
    const c = getConfig();
    return c ? { origin: c.origin, source: c.source, redirect: `${c.origin}${VERIFY_PATH}`, conflicts: c.conflicts } : null;
}

/** Link do botão "Verificar-se". client_id = id da aplicação Auth02 do cliente; state = o mesmo id (a Dashboard localiza o app por ele). */
function authorizeLink(appId) {
    const id = String(appId == null ? '' : appId).trim();
    if (!/^\d{15,25}$/.test(id)) return null;
    const redirect = redirectUrl();
    if (!redirect) return null;
    return `https://discord.com/api/oauth2/authorize?client_id=${id}&redirect_uri=${encodeURIComponent(redirect)}&response_type=code&scope=identify%20guilds.join&state=${id}`;
}

let buscandoChave = null;

/**
 * Busca a chave de API deste bot na Dashboard, sozinha (cada bot recebe a SUA chave, derivada do ID dele).
 * O bot se identifica com o próprio token via HTTPS; a Dashboard confere e devolve a chave, que fica em memória e
 * salva em api_key.json. Sem `forcar`, só busca se a chave atual estiver ausente/inválida. Nunca lança erro.
 * @returns {Promise<boolean>} true se há uma chave válida ao final.
 */
async function garantirChave({ forcar = false } = {}) {
    const { urlCandidates, key } = resolveSources();
    if (!forcar && CHAVE_RE.test(key)) return true;
    if (buscandoChave) return buscandoChave;
    buscandoChave = (async () => {
        try {
            const chosen = urlCandidates.find((c) => normalizeOrigin(c.value));
            const token = tokenDoBot();
            if (!chosen) { console.error('[Auth02] Não consegui buscar a chave: domínio da Dashboard ausente/inválido no link.json.'); return false; }
            if (!token) { console.error('[Auth02] Não consegui buscar a chave: token do bot ausente (DISCORD_TOKEN ou config.json).'); return false; }
            const origin = normalizeOrigin(chosen.value);
            const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
            let res; let data = {};
            // Se o proxy da hospedagem barrar (403 em HTML), tenta de novo com cabeçalhos mais simples.
            for (const headers of [
                { 'user-agent': UA, accept: 'application/json', 'accept-language': 'pt-BR,pt;q=0.9', origin, referer: `${origin}/`, 'content-type': 'application/json' },
                { 'user-agent': 'OrynClient/1.0 (+' + origin + ')', accept: 'application/json', 'content-type': 'application/json' },
            ]) {
                res = await fetch(`${origin}${CHAVE_PATH}`, { method: 'POST', headers, body: JSON.stringify({ token }), signal: AbortSignal.timeout(15_000), redirect: 'error' });
                data = {};
                try { data = JSON.parse(await res.text()); } catch (e) { /* resposta fora do padrão */ }
                if (!(res.status === 403 && !data.message && !data.error)) break;
            }
            if (!res.ok || !data.sucesso || !CHAVE_RE.test(String(data.apiKey || ''))) {
                const motivo = String(data.message || data.error || '').slice(0, 80);
                console.error(`[Auth02] A Dashboard não entregou a chave (HTTP ${res.status}${motivo ? `: ${motivo}` : ''}). Confira se o token deste bot está cadastrado na Dashboard.`);
                return CHAVE_RE.test(resolveSources().key); // mantém uma chave anterior válida como contingência
            }
            const nova = String(data.apiKey).toLowerCase();
            const mudou = nova !== resolveSources().key.toLowerCase();
            chaveMem = nova;
            try {
                const arq = path.join(ROOT, 'api_key.json');
                fs.writeFileSync(`${arq}.tmp`, JSON.stringify({ apiKey: nova }, null, 2) + '\n');
                fs.renameSync(`${arq}.tmp`, arq);
            } catch (e) { console.warn('[Auth02] Não consegui gravar o api_key.json; a chave ficou só em memória:', e.message); }
            console.log('[Auth02] Chave de API obtida automaticamente da Dashboard.');
            if (mudou) for (const fn of ouvintes) { try { fn(); } catch (e) { /* ouvinte nunca derruba */ } }
            return true;
        } catch (e) {
            console.error('[Auth02] Falha ao buscar a chave na Dashboard:', (e.cause && e.cause.code) || e.message);
            return CHAVE_RE.test(resolveSources().key); // falha temporária não apaga uma chave anterior
        } finally { buscandoChave = null; }
    })();
    return buscandoChave;
}

/** Chave atual (arquivo, variável ou a buscada na Dashboard). Uso interno dos módulos Dashboard*; nunca logar. */
function chaveAtual() { const { key } = resolveSources(); return CHAVE_RE.test(key) ? key : ''; }

/** Registra uma função chamada quando a chave muda (para módulos que guardam a configuração em cache). */
function aoMudarChave(fn) { if (typeof fn === 'function') ouvintes.push(fn); }

/**
 * POST assinado para /api/public/auth02/<route>. Busca/renova a chave sozinho quando precisa.
 * @returns {Promise<{ok:boolean,status:number,data:any}>} nunca lança erro.
 */
async function call(route, body, timeoutMs = 20_000, jaRenovou = false) {
    let c = getConfig();
    if (!c && (await garantirChave())) c = getConfig();
    if (!c) return { ok: false, status: 0, data: { message: 'Integração com a Dashboard não configurada (link.json / api_key.json).' } };
    try {
        const res = await postSigned({ url: `${c.origin}/api/public/auth02/${route}`, key: c.key, botId: c.botId, raw: JSON.stringify(body), timeoutMs });
        let data = {};
        try { data = JSON.parse(res.text); } catch (e) { data = { message: `Resposta inesperada da Dashboard (HTTP ${res.status}).` }; }
        // 401 = chave antiga/trocada: busca a atual na Dashboard e repete UMA vez.
        if (res.status === 401 && !jaRenovou && (await garantirChave({ forcar: true }))) return call(route, body, timeoutMs, true);
        return { ok: res.status >= 200 && res.status < 300 && data.sucesso === true, status: res.status, data };
    } catch (e) {
        return { ok: false, status: 0, data: { message: e && e.name === 'TimeoutError' ? 'Tempo esgotado falando com a Dashboard.' : `Falha de conexão com a Dashboard (${e.cause?.code || e.message}).` } };
    }
}

module.exports = { call, garantirChave, chaveAtual, aoMudarChave, botIdDoToken, redirectUrl, authorizeLink, describe, normalizeOrigin, VERIFY_PATH, DISCLOSURE };
