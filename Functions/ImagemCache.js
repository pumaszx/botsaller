// Download de imagens (banner/fundo/avatar) para os geradores de imagem de venda.
// Problema que isto resolve: antes cada venda baixava a imagem do zero, sem tentar de novo.
// Bastava uma falha de rede/CDN (timeout, 429, 5xx) e a imagem saia sem o banner configurado.
// Agora: (1) cache em memoria e em disco, (2) ate 3 tentativas com espera, (3) se tudo falhar usa a
// ultima copia boa guardada, (4) downloads iguais ao mesmo tempo viram um so.
const axios = require('axios');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

let loadImage;
try { ({ loadImage } = require('@napi-rs/canvas')); } catch (e) { /* canvas indisponivel */ }

const CACHE_DIR = path.join(os.tmpdir(), 'oa-imagens');
const TTL_MS = 6 * 60 * 60 * 1000;      // copia "fresca": nao baixa de novo por 6h
const MAX_MEM = 60;                     // maximo de imagens em memoria
const MAX_BYTES = 8 * 1024 * 1024;
const TENTATIVAS = 3;

const mem = new Map();                  // url -> { buf, t }
const emVoo = new Map();                // url -> Promise<Buffer|null>

const chave = (url) => crypto.createHash('sha1').update(url).digest('hex');
const arquivo = (url) => path.join(CACHE_DIR, chave(url) + '.bin');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function hostInterno(u) {
    try {
        const h = new URL(u).hostname.toLowerCase();
        return h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h === '::1' || h.startsWith('[');
    } catch { return true; }
}

function guardarMem(url, buf) {
    mem.delete(url);
    mem.set(url, { buf, t: Date.now() });
    while (mem.size > MAX_MEM) mem.delete(mem.keys().next().value);
}

function lerDisco(url) {
    try {
        const f = arquivo(url);
        const st = fs.statSync(f);
        return { buf: fs.readFileSync(f), t: st.mtimeMs };
    } catch { return null; }
}

function gravarDisco(url, buf) {
    try { fs.mkdirSync(CACHE_DIR, { recursive: true }); fs.writeFileSync(arquivo(url), buf); } catch { /* cache em disco e opcional */ }
}

async function baixarBuffer(url) {
    for (let i = 0; i < TENTATIVAS; i++) {
        try {
            const r = await axios.get(url, {
                responseType: 'arraybuffer', timeout: 10000, maxContentLength: MAX_BYTES, maxRedirects: 3,
                headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FluxApplicationsBot/1.0)', Accept: 'image/*,*/*;q=0.8' },
            });
            const buf = Buffer.from(r.data);
            if (buf.length) return buf;
        } catch (e) {
            const status = e && e.response && e.response.status;
            if (status === 404 || status === 403 || status === 410) break; // nao adianta insistir
        }
        if (i < TENTATIVAS - 1) await espera(600 * (i + 1));
    }
    return null;
}

/** Devolve o Buffer da imagem (cache -> download -> ultima copia boa) ou null. */
async function obterBuffer(url) {
    if (!url || typeof url !== 'string' || !/^https?:\/\//.test(url) || hostInterno(url)) return null;

    const m = mem.get(url);
    if (m && Date.now() - m.t < TTL_MS) return m.buf;
    const d = !m ? lerDisco(url) : null;
    if (d && Date.now() - d.t < TTL_MS) { guardarMem(url, d.buf); return d.buf; }
    const velha = m || d; // copia vencida: so e usada se o download falhar

    if (emVoo.has(url)) return emVoo.get(url);
    const p = (async () => {
        // Anexo do Discord expirado: pede um link novo ao Discord antes de baixar (se nao der, tenta o original mesmo assim).
        let real = url;
        try { const S = require('./ImagemSegura'); if (S.ehAnexoDiscord(url)) real = (await S.renovarUrl(url)) || url; } catch { /* usa o original */ }
        const buf = await baixarBuffer(real);
        if (buf) { guardarMem(url, buf); gravarDisco(url, buf); return buf; }
        if (velha) { guardarMem(url, velha.buf); return velha.buf; }
        return null;
    })().finally(() => emVoo.delete(url));
    emVoo.set(url, p);
    return p;
}

/** Baixa e decodifica a imagem para o canvas. Se a copia em cache estiver corrompida, descarta e baixa de novo. */
async function carregarImagem(url) {
    if (!loadImage) return null;
    const buf = await obterBuffer(url);
    if (!buf) return null;
    try { return await loadImage(buf); } catch {
        mem.delete(url);
        try { fs.unlinkSync(arquivo(url)); } catch { /* ignora */ }
        const novo = await baixarBuffer(url);
        if (!novo) return null;
        try { const img = await loadImage(novo); guardarMem(url, novo); gravarDisco(url, novo); return img; } catch { return null; }
    }
}

module.exports = { carregarImagem, obterBuffer, hostInterno };
