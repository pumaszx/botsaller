'use strict';
// Evita o "placeholder cinza" (carinha triste) do Discord na mensagem de venda.
// Quando o link do banner/miniatura deixa de carregar (ex.: link de anexo do Discord que expira, imagem apagada, site fora),
// o Discord mostra um quadrado cinza enorme. Aqui conferimos as imagens ANTES de enviar/atualizar a mensagem e removemos so as quebradas;
// o resto da venda (titulo, valores, botao de comprar) continua normal. O link e conferido de novo depois de alguns minutos,
// entao se o vendedor corrigir/voltar o link a imagem reaparece sozinha na proxima atualizacao/repostagem.
//
// Regra de seguranca: so remove quando a resposta e DEFINITIVA (404/403/410/401 ou conteudo que nao e imagem/video).
// Erro de rede, timeout ou 5xx contam como "nao sei" e a imagem e mantida (nunca esconde banner por instabilidade).
const TTL_OK_MS = 30 * 60_000;
const TTL_QUEBRADA_MS = 5 * 60_000;
const TIMEOUT_MS = 4000;
const MAX_CACHE = 500;
const cache = new Map(); // url -> { ok: boolean, ate: number }

const ehHttp = (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim());

// ───────── Links de anexo do Discord (cdn.discordapp.com/attachments/...) ─────────
// O Discord assina esses links e eles expiram. Em vez de descartar a imagem, o bot pede um link novo ao proprio Discord
// (POST /attachments/refresh-urls). Funciona enquanto a mensagem original com a imagem continuar existindo.
const RENOVA_TTL_PADRAO_MS = 6 * 60 * 60_000;
const renovadas = new Map(); // url original -> { url: novo | null, ate }

function ehAnexoDiscord(u) {
    try {
        const x = new URL(String(u).trim());
        return /(^|\.)discord(app)?\.(com|net)$/i.test(x.hostname) && /^\/attachments\//.test(x.pathname);
    } catch (e) { return false; }
}

function tokenDoBot() {
    if (process.env.DISCORD_TOKEN && String(process.env.DISCORD_TOKEN).trim()) return String(process.env.DISCORD_TOKEN).trim();
    try { const t = require('../config.json').token; return t && String(t).trim() ? String(t).trim() : ''; } catch (e) { return ''; }
}

/** Devolve um link de anexo do Discord que carrega agora (renovado), ou null se nao foi possivel. Links que nao sao anexo do Discord voltam iguais. */
async function renovarUrl(url) {
    if (!ehHttp(url)) return url;
    url = url.trim();
    if (!ehAnexoDiscord(url)) return url;
    const c = renovadas.get(url);
    if (c && c.ate > Date.now()) return c.url;

    // Link ainda dentro do prazo (com folga de 10 min): usa como esta.
    try {
        const ex = new URL(url).searchParams.get('ex');
        if (ex && /^[0-9a-f]+$/i.test(ex) && parseInt(ex, 16) * 1000 > Date.now() + 10 * 60_000) return url;
    } catch (e) { /* segue para a renovacao */ }

    const token = tokenDoBot();
    let novo = null, ate = Date.now() + 2 * 60_000; // falha: tenta de novo em 2 min
    if (token) {
        try {
            const r = await fetch('https://discord.com/api/v10/attachments/refresh-urls', {
                method: 'POST',
                headers: { 'content-type': 'application/json', authorization: `Bot ${token}`, 'user-agent': 'DiscordBot (FluxApplications, 1.0)' },
                body: JSON.stringify({ attachment_urls: [url] }),
                signal: AbortSignal.timeout(TIMEOUT_MS * 2),
            });
            if (r.ok) {
                const j = await r.json();
                const item = Array.isArray(j?.refreshed_urls) ? j.refreshed_urls[0] : null;
                if (item && typeof item.refreshed === 'string' && /^https:\/\//.test(item.refreshed)) {
                    novo = item.refreshed;
                    const ex = new URL(novo).searchParams.get('ex');
                    const fim = ex && /^[0-9a-f]+$/i.test(ex) ? parseInt(ex, 16) * 1000 - 10 * 60_000 : Date.now() + RENOVA_TTL_PADRAO_MS;
                    ate = Math.max(Date.now() + 60_000, Math.min(fim, Date.now() + RENOVA_TTL_PADRAO_MS));
                }
            } else console.warn(`[ImagemSegura] Discord recusou renovar o anexo (HTTP ${r.status}): ${url.slice(0, 100)}`);
        } catch (e) { console.warn('[ImagemSegura] nao consegui renovar o anexo do Discord:', e.message); }
    }
    if (renovadas.size >= MAX_CACHE) renovadas.delete(renovadas.keys().next().value);
    renovadas.set(url, { url: novo, ate });
    return novo;
}

/** Troca, na arvore de componentes da venda, os links de anexo do Discord pelos renovados (se nao renovar, mantem o original). */
async function renovarItens(itens) {
    const trocas = new Map();
    for (const u of coletarUrls(itens)) if (ehAnexoDiscord(u)) trocas.set(u, await renovarUrl(u));
    const mudou = [...trocas.entries()].filter(([a, b]) => b && b !== a);
    if (!mudou.length) return itens;
    const mapa = new Map(mudou);
    const sub = (u) => (ehHttp(u) && mapa.has(u.trim()) ? mapa.get(u.trim()) : u);
    const andar = (lista) => (lista || []).map((it) => {
        if (!it || typeof it !== 'object') return it;
        const o = { ...it };
        if (o.type === 12) o.items = (o.items || []).map((m) => (m?.media?.url ? { ...m, media: { ...m.media, url: sub(m.media.url) } } : m));
        if (o.type === 11 && o.media?.url) o.media = { ...o.media, url: sub(o.media.url) };
        if (o.accessory) o.accessory = andar([o.accessory])[0];
        if (Array.isArray(o.components)) o.components = andar(o.components);
        return o;
    });
    return andar(itens);
}

// Link de anexo do Discord com assinatura (?ex=...): expira sozinho, ja da pra saber pela propria URL.
function expiradaPelaUrl(url) {
    try {
        const u = new URL(url);
        if (!/(^|\.)discord(app)?\.(com|net)$/i.test(u.hostname) || !/^\/attachments\//.test(u.pathname)) return false;
        const ex = u.searchParams.get('ex');
        return !!ex && /^[0-9a-f]+$/i.test(ex) && parseInt(ex, 16) * 1000 < Date.now();
    } catch (e) { return false; }
}

async function requisitar(url, metodo) {
    return fetch(url, {
        method: metodo,
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; FluxApplicationsBot/1.0)', ...(metodo === 'GET' ? { range: 'bytes=0-0' } : {}) },
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
}

/** @returns {Promise<boolean>} false somente quando a imagem esta DEFINITIVAMENTE quebrada. */
async function verificarUrl(url) {
    if (!ehHttp(url)) return true;
    url = url.trim();
    const c = cache.get(url);
    if (c && c.ate > Date.now()) return c.ok;

    let ok = true;
    if (expiradaPelaUrl(url)) ok = !!(await renovarUrl(url));
    else {
        try {
            let r = await requisitar(url, 'HEAD');
            if (r.status === 405 || r.status === 501 || r.status === 400) r = await requisitar(url, 'GET'); // alguns hosts nao aceitam HEAD
            if ([401, 403, 404, 410].includes(r.status)) ok = false;
            else if (r.ok) {
                const tipo = String(r.headers.get('content-type') || '').toLowerCase();
                if (tipo && !/^(image|video)\//.test(tipo) && !tipo.startsWith('application/octet-stream')) ok = false; // pagina HTML etc.
            }
        } catch (e) { ok = true; } // rede/timeout: nao sabemos, mantem
    }
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
    cache.set(url, { ok, ate: Date.now() + (ok ? TTL_OK_MS : TTL_QUEBRADA_MS) });
    if (!ok) console.warn(`[ImagemSegura] imagem quebrada, removida da mensagem de venda: ${url.slice(0, 120)}`);
    return ok;
}

function coletarUrls(itens, out = new Set()) {
    for (const it of itens || []) {
        if (!it || typeof it !== 'object') continue;
        if (it.type === 12) (it.items || []).forEach((m) => ehHttp(m?.media?.url) && out.add(m.media.url.trim()));
        if (it.type === 11 && ehHttp(it.media?.url)) out.add(it.media.url.trim());
        if (it.accessory) coletarUrls([it.accessory], out);
        if (Array.isArray(it.components)) coletarUrls(it.components, out);
    }
    return out;
}

function limpar(itens, quebradas) {
    const mal = (u) => ehHttp(u) && quebradas.has(u.trim());
    const out = [];
    for (const it of itens || []) {
        if (!it || typeof it !== 'object') { out.push(it); continue; }
        if (it.type === 12) { // galeria: tira so as imagens quebradas; sem nenhuma sobrando, some a galeria
            const resto = (it.items || []).filter((m) => !mal(m?.media?.url));
            if (resto.length) out.push({ ...it, items: resto });
            continue;
        }
        if (it.type === 9 && it.accessory?.type === 11 && mal(it.accessory.media?.url)) { // secao com miniatura quebrada vira so texto
            out.push(...limpar(it.components || [], quebradas));
            continue;
        }
        out.push(Array.isArray(it.components) ? { ...it, components: limpar(it.components, quebradas) } : it);
    }
    return out;
}

/**
 * Recebe os itens do container da venda (resultado de montarCorpoV2) e devolve os mesmos itens sem as imagens quebradas.
 * Nunca lanca erro: em qualquer falha devolve os itens originais.
 */
async function limparItens(itens) {
    try {
        itens = await renovarItens(itens);
        const urls = [...coletarUrls(itens)];
        if (!urls.length) return itens;
        const res = await Promise.all(urls.map(async (u) => [u, await verificarUrl(u)]));
        const quebradas = new Set(res.filter(([, ok]) => !ok).map(([u]) => u));
        return quebradas.size ? limpar(itens, quebradas) : itens;
    } catch (e) {
        console.error('[ImagemSegura] falhou, mantendo a mensagem original:', e.message);
        return itens;
    }
}

module.exports = { limparItens, verificarUrl, expiradaPelaUrl, renovarUrl, ehAnexoDiscord };
