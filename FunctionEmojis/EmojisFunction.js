const { EmojisHelper } = require('../DataBaseJson');
const path = require('path');

// emojis.json tem ~19MB (imagens em base64). Antes ele era carregado inteiro no boot e ficava
// na RAM o tempo todo (~27MB de RSS), pesado para o plano de 256MB. Agora so e lido quando
// realmente precisa criar algum emoji, e e liberado em seguida.
const ALL_EMOJIS_PATH = path.join(__dirname, 'emojis.json');
let _allEmojis = null;

// emojis_extra.json: emojis novos (arquivo pequeno), somados ao emojis.json pesado sem precisar mexer nele.
const EXTRA_EMOJIS_PATH = path.join(__dirname, 'emojis_extra.json');
function lerExtras() {
    try { return JSON.parse(fs.readFileSync(EXTRA_EMOJIS_PATH, 'utf8')); } catch { return []; }
}

function getAllEmojis() {
    if (!_allEmojis) {
        const base = JSON.parse(fs.readFileSync(ALL_EMOJIS_PATH, 'utf8'));
        const nomes = new Set(base.map(e => e.name));
        _allEmojis = base.concat(lerExtras().filter(e => e && e.name && !nomes.has(e.name)));
    }
    return _allEmojis;
}

function liberarAllEmojis() {
    _allEmojis = null;
}

// Lista so os nomes lendo o texto do arquivo (sem montar os objetos com as imagens em memoria).
// Pacote Larp: imagens carregadas individualmente, sem guardar centenas de base64 na RAM.
const LARP_DIR = path.join(__dirname, 'larp');
function listarLarp() {
    try { return fs.readdirSync(LARP_DIR).filter(f => /\.(png|gif)$/i.test(f)).map(f => ({name: path.parse(f).name, file: path.join(LARP_DIR, f)})); }
    catch { return []; }
}
function imagemLarp(nome) {
    const item = listarLarp().find(e => e.name === nome);
    if (!item) return null;
    const ext = path.extname(item.file).toLowerCase();
    return { name: nome, image: `data:image/${ext === '.gif' ? 'gif' : 'png'};base64,${fs.readFileSync(item.file).toString('base64')}` };
}
function listarNomesEmojis() {
    const texto = fs.readFileSync(ALL_EMOJIS_PATH, 'utf8');
    const nomes = [];
    const re = /\{"name":"([^"]+)"/g;
    let m;
    while ((m = re.exec(texto))) nomes.push(m[1]);
    for (const e of lerExtras()) if (e && e.name && !nomes.includes(e.name)) nomes.push(e.name);
    for (const item of listarLarp()) if (!nomes.includes(item.name)) nomes.push(item.name);
    return nomes;
}
const axios = require('axios');
const fs = require('fs');

const EMOJI_CACHE_TTL_MS = 15000;
let emojiCache = { applicationId: null, fetchedAt: 0, items: null };
let emojiFetchPromise = null;

async function fetchEmojis(client, forceRefresh = false) {
    const applicationId = client.application?.id;
    if (!applicationId || !client.token) {
        throw new Error('Cliente Discord ainda não está pronto para consultar os emojis.');
    }

    const fresh = emojiCache.applicationId === applicationId &&
        Array.isArray(emojiCache.items) &&
        Date.now() - emojiCache.fetchedAt < EMOJI_CACHE_TTL_MS;

    if (!forceRefresh && fresh) return emojiCache.items;
    if (!forceRefresh && emojiFetchPromise) return emojiFetchPromise;

    emojiFetchPromise = axios.get(`https://discord.com/api/v10/applications/${applicationId}/emojis`, {
        headers: { Authorization: `Bot ${client.token}` },
        timeout: 10000
    }).then(response => {
        const items = Array.isArray(response.data?.items) ? response.data.items : [];
        emojiCache = { applicationId, fetchedAt: Date.now(), items };
        return items;
    }).finally(() => {
        emojiFetchPromise = null;
    });

    return emojiFetchPromise;
}

async function createEmoji(client, name, image) {
    const maxAttempts = 5;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const response = await axios.post(
                `https://discord.com/api/v10/applications/${client.application.id}/emojis`,
                { name, image },
                {
                    headers: { Authorization: `Bot ${client.token}` },
                    timeout: 15000
                }
            );

            const emojiId = response.data.id;
            const isAnimated = Boolean(response.data.animated) || /^data:image\/gif;base64,/i.test(image);
            emojiCache = { applicationId: client.application.id, fetchedAt: 0, items: null };
            await saveEmojiToDatabase(name, emojiId, isAnimated);

            return isAnimated ? `<a:${name}:${emojiId}>` : `<:${name}:${emojiId}>`;
        } catch (error) {
            const status = error.response?.status;
            const retryAfter = Number(error.response?.data?.retry_after);
            const retryable = status === 429 || status >= 500 || !status;

            if (!retryable || attempt === maxAttempts) {
                console.error(`[Emojis] Falha ao adicionar ${name} (tentativa ${attempt}/${maxAttempts}): ${error.message}`);
                return null;
            }

            const delay = status === 429 && Number.isFinite(retryAfter) && retryAfter > 0
                ? Math.min(retryAfter * 1000, 30000)
                : Math.min(1000 * (2 ** (attempt - 1)), 8000);

            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }

    return null;
}

async function GetEmoji(client, emojiName) {
    const emojis = await fetchEmojis(client);
    const existingEmoji = emojis.find(e => e.name === emojiName);
    if (existingEmoji) {
        return existingEmoji.animated
            ? `<a:${emojiName}:${existingEmoji.id}>`
            : `<:${emojiName}:${existingEmoji.id}>`;
    }
    if (!listarNomesEmojis().includes(emojiName)) return null;
    try {
        const emojiData = emojiName.startsWith("larp_") ? imagemLarp(emojiName) : getAllEmojis().find(e => e.name === emojiName);
        if (emojiData) {
            return await createEmoji(client, emojiData.name, emojiData.image);
        }
        return null;
    } finally {
        liberarAllEmojis();
    }
}

async function saveEmojiToDatabase(emojiName, emojiId, isAnimated) {
    try {
        const emojiMention = isAnimated
            ? `<a:${emojiName}:${emojiId}>`
            : `<:${emojiName}:${emojiId}>`;

        const dbPath = './DataBaseJson/emojis.json';
        let emojiData = {};
        if (fs.existsSync(dbPath)) {
            try { emojiData = JSON.parse(fs.readFileSync(dbPath)); } catch { emojiData = {}; }
        }
        emojiData[emojiName] = emojiMention;
        fs.writeFileSync(dbPath, JSON.stringify(emojiData, null, 2));
        EmojisHelper.reload();
    } catch (error) {
        console.log(`\x1b[31m[Emojis]\x1b[0m Erro ao salvar o emoji ${emojiName}: ${error.message}`);
    }
}

async function UploadEmojis(client, options = {}) {
    const emojis = await fetchEmojis(client, true);
    const existingNames = new Set(emojis.map(e => e.name));

    // Reconstruir emojis.json do zero com os IDs reais da aplicacao.
    // Garante que IDs antigos/invalidos sejam sempre substituidos na startup.
    const freshEmojiData = {};
    for (const emoji of emojis) {
        freshEmojiData[emoji.name] = emoji.animated
            ? `<a:${emoji.name}:${emoji.id}>`
            : `<:${emoji.name}:${emoji.id}>`;
    }
    fs.writeFileSync('./DataBaseJson/emojis.json', JSON.stringify(freshEmojiData, null, 2));
    EmojisHelper.reload();

    // Enviar emojis que ainda nao existem na aplicacao — SEQUENCIALMENTE para evitar
    // race condition de escrita simultanea no emojis.json
    // So le o arquivo pesado se realmente faltar algum emoji; senao nem chega a carregar as imagens.
    const faltando = listarNomesEmojis().filter(nome => !existingNames.has(nome));
    if (faltando.length > 0) {
        // Evita centenas de requisições e timeout ao iniciar na hospedagem.
        // FLUX_EMOJI_BATCH controla quantos novos emojis podem ser registrados por boot (padrão 15).
        const batch = Math.max(0, Math.min(100, Number(options.limit ?? process.env.FLUX_EMOJI_BATCH ?? 15) || 0));
        let registrados = 0;
        let falhas = 0;
        try {
            const baseEmojis = faltando.some(n => !n.startsWith('larp_')) ? getAllEmojis() : [];
            for (const nome of faltando) {
                if (registrados >= batch) break;
                const emoji = nome.startsWith('larp_') ? imagemLarp(nome) : baseEmojis.find(e => e.name === nome);
                if (!emoji) continue;
                const result = await createEmoji(client, emoji.name, emoji.image);
                if (result) { registrados++; } else { falhas++; if (falhas >= 3) break; }
            }
        } finally { liberarAllEmojis(); }
        console.log(`[Flux Emojis] ${registrados} cadastrados nesta inicialização; ${faltando.length} pendentes antes do lote.`);
    }

    EmojisHelper.reload();
    console.log('\x1b[36m[Emojis]\x1b[0m Cache de emojis atualizado.');
    return { registrados: Math.max(0, (await fetchEmojis(client)).length - emojis.length), total: listarNomesEmojis().length, disponiveis: (await fetchEmojis(client, true)).length };
}

module.exports = { GetEmoji, UploadEmojis };
