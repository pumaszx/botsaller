// ─────────────────────────────────────────────────────────────────────────────
// MENSAGENS AUTOMATICAS - NUCLEO COMPARTILHADO
//
// Usado pelo agendador (Eventos/Sistemas Automaticos/mensagemauto.js), pelo painel do
// Discord (mensagemconfig.js) e compativel com o modulo do Dashboard (msgauto.json).
//
// Formato salvo (o mesmo do Dashboard):
//   { id, ativo, tipo: 'content' | 'embed' | 'container', intervalo (segundos), canais: [ids],
//     content, embed: { titulo, descricao, cor, imagem, thumbnail, rodape },
//     container: { titulo, conteudo, cor, imagem }, botoes: [{ label, url, emoji }],
//     botao: { texto, url } (espelho do 1o botao), lastSent (ms), lastMessageIds: { canal: msg } }
//
// Registros antigos do painel ({ enabled, chatIds, interval (min), message, buttons, lastPost })
// sao convertidos automaticamente na primeira leitura.
//
// 'container' = Componentes V2.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');

const FILE = path.resolve(__dirname, '../DataBaseJson/msgauto.json');
const FLAG_V2 = 1 << 15;
const FLAG_EPHEMERAL = 1 << 6;

const TIPOS = {
    content: { label: 'Texto simples', curto: 'Content' },
    embed: { label: 'Embed', curto: 'Embed' },
    container: { label: 'Componentes V2', curto: 'V2' },
};

function eTextoSeguro(nome) {
    try { return require('./EmojiAuto').eTexto(nome) || ''; } catch { return ''; }
}
function eAutoSeguro(nome) {
    try { return require('./EmojiAuto').eAuto(nome); } catch { return undefined; }
}

// ───────────────────────────── armazenamento ─────────────────────────────

function btnValido(b) {
    return !!b && typeof b.label === 'string' && b.label.trim() && typeof b.url === 'string' && /^https?:\/\//i.test(b.url.trim());
}

// Converte registros antigos e garante todos os campos. Devolve true se algo mudou.
function migrar(m) {
    let mudou = false;
    const ja = (k) => Object.prototype.hasOwnProperty.call(m, k);

    if (typeof m.id !== 'string') { m.id = String(m.id ?? ''); mudou = true; }

    if (ja('enabled')) { if (!ja('ativo')) m.ativo = m.enabled === true; delete m.enabled; mudou = true; }
    if (ja('chatIds')) {
        if (!Array.isArray(m.canais) || !m.canais.length) m.canais = (Array.isArray(m.chatIds) ? m.chatIds : []).map(String);
        delete m.chatIds; mudou = true;
    }
    if (ja('interval')) {
        if (!Number(m.intervalo)) m.intervalo = Math.max(30, Math.round(Number(m.interval) * 60) || 1800);
        delete m.interval; mudou = true;
    }
    if (ja('message')) {
        if (typeof m.content !== 'string' || !m.content) m.content = String(m.message ?? '');
        delete m.message; mudou = true;
    }
    if (ja('lastPost')) {
        if (!m.lastSent) { const t = m.lastPost ? new Date(m.lastPost).getTime() : 0; m.lastSent = Number.isFinite(t) ? t : 0; }
        delete m.lastPost; mudou = true;
    }
    if (Array.isArray(m.buttons)) {
        if (!Array.isArray(m.botoes)) m.botoes = m.buttons.filter(btnValido).map(b => ({ label: b.label, url: b.url, emoji: b.emoji || '' }));
        delete m.buttons; mudou = true;
    }

    if (typeof m.ativo !== 'boolean') { m.ativo = m.ativo === true; mudou = true; }
    if (!TIPOS[m.tipo]) { m.tipo = 'content'; mudou = true; }
    if (!Number.isFinite(Number(m.intervalo)) || Number(m.intervalo) < 1) { m.intervalo = 3600; mudou = true; }
    if (!Array.isArray(m.canais)) { m.canais = []; mudou = true; }
    if (typeof m.content !== 'string') { m.content = ''; mudou = true; }
    if (!m.embed || typeof m.embed !== 'object') { m.embed = {}; mudou = true; }
    if (!m.container || typeof m.container !== 'object') { m.container = {}; mudou = true; }
    if (!Array.isArray(m.botoes)) { m.botoes = []; mudou = true; }
    if (!m.lastMessageIds || typeof m.lastMessageIds !== 'object' || Array.isArray(m.lastMessageIds)) { m.lastMessageIds = {}; mudou = true; }
    if (!Number.isFinite(Number(m.lastSent))) { m.lastSent = 0; mudou = true; }
    return mudou;
}

function lerBruto() {
    try {
        if (!fs.existsSync(FILE)) return [];
        const raw = fs.readFileSync(FILE, 'utf8').trim();
        const data = raw ? JSON.parse(raw) : [];
        return Array.isArray(data) ? data.filter(x => x && typeof x === 'object' && !Array.isArray(x)) : [];
    } catch (e) {
        console.error('[MensagemAuto] Erro ao ler msgauto.json:', e.message);
        return [];
    }
}

function saveAll(list) {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
    fs.renameSync(tmp, FILE);
}

function loadAll() {
    const list = lerBruto();
    let mudou = false;
    for (const m of list) if (migrar(m)) mudou = true;
    // ids vazios/duplicados ganham um novo id
    const vistos = new Set();
    for (const m of list) {
        if (!m.id || vistos.has(m.id)) { m.id = proximoId(list); mudou = true; }
        vistos.add(m.id);
    }
    if (mudou) { try { saveAll(list); } catch (e) { console.error('[MensagemAuto] Erro ao salvar migracao:', e.message); } }
    return list;
}

function proximoId(list) {
    const nums = list.map(m => Number(m.id)).filter(n => Number.isInteger(n) && n > 0);
    return String((nums.length ? Math.max(...nums) : 0) + 1);
}

function find(list, id) {
    return list.find(m => String(m.id) === String(id));
}

function novaMensagem(list, tipo = 'content') {
    return {
        id: proximoId(list), ativo: true, tipo, intervalo: 1800, canais: [],
        content: '', embed: { titulo: '', descricao: '', cor: '#2b2d31', imagem: '', thumbnail: '', rodape: '' },
        container: { titulo: '', conteudo: '', cor: '#2b2d31', imagem: '' },
        botoes: [], botao: { texto: '', url: '' }, lastSent: 0, lastMessageIds: {},
    };
}

// Atualiza so o estado de envio (nao sobrescreve edicoes feitas durante o envio).
function patchRuntime(id, patch) {
    const list = loadAll();
    const m = find(list, id);
    if (!m) return false;
    Object.assign(m, patch);
    saveAll(list);
    return true;
}

// Botoes validos (usa o botao unico do Dashboard se a lista estiver vazia).
function botoesDe(m) {
    let lista = (Array.isArray(m.botoes) ? m.botoes : []).filter(btnValido);
    if (!lista.length && m.botao && m.botao.texto && /^https?:\/\//i.test(String(m.botao.url || ''))) {
        lista = [{ label: m.botao.texto, url: m.botao.url, emoji: '' }];
    }
    return lista.slice(0, 5);
}

// Antes de mexer nos botoes pelo painel: traz o botao unico do Dashboard para a lista.
function materializarBotoes(m) {
    m.botoes = botoesDe(m).map(b => ({ label: b.label, url: b.url, emoji: b.emoji || '' }));
}

function sincronizarBotao(m) {
    const b = (m.botoes || [])[0];
    m.botao = b ? { texto: b.label, url: b.url } : { texto: '', url: '' };
}

// ───────────────────────────── cores de texto ─────────────────────────────
// O Discord nao tem texto colorido nativo. O unico jeito e um bloco ```ansi (aparece colorido
// no desktop/web). Tags: <vermelho>texto</vermelho>, <verde>, <amarelo>, <azul>, <rosa>, <ciano>,
// <branco>, <cinza>, <negrito>, <sublinhado>. Abra e feche na mesma linha.

const ANSI = {
    cinza: 30, vermelho: 31, verde: 32, amarelo: 33, azul: 34, rosa: 35, ciano: 36, branco: 37,
    negrito: 1, sublinhado: 4,
};
const TAG_NOMES = Object.keys(ANSI).join('|');
const TAG_G = new RegExp(`<(/?)(${TAG_NOMES})>`, 'gi');
const TAG_TESTE = new RegExp(`<(/?)(${TAG_NOMES})>`, 'i');
const ESC = String.fromCharCode(27);

function linhaAnsi(linha) {
    const pilha = [];
    let out = linha.replace(TAG_G, (_, fecha, nome) => {
        const n = nome.toLowerCase();
        if (!fecha) { pilha.push(n); return `${ESC}[${ANSI[n]}m`; }
        const i = pilha.lastIndexOf(n);
        if (i === -1) return '';
        pilha.splice(i, 1);
        return `${ESC}[0m` + pilha.map(p => `${ESC}[${ANSI[p]}m`).join('');
    });
    return out + `${ESC}[0m`;
}

function renderTexto(texto) {
    const t = String(texto ?? '');
    if (!TAG_TESTE.test(t)) return t;
    const saida = [];
    let bloco = [];
    const fechar = () => { if (bloco.length) { saida.push('```ansi\n' + bloco.join('\n') + '\n```'); bloco = []; } };
    for (const linha of t.split('\n')) {
        if (TAG_TESTE.test(linha)) bloco.push(linhaAnsi(linha));
        else { fechar(); saida.push(linha); }
    }
    fechar();
    return saida.join('\n');
}

// ───────────────────────────── montagem da mensagem ─────────────────────────────

function parseCor(cor) {
    const s = String(cor ?? '').trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(s)) return parseInt(s.split('').map(c => c + c).join(''), 16);
    if (/^[0-9a-f]{6}$/i.test(s)) return parseInt(s, 16);
    return null;
}

function urlHttp(u) {
    const s = String(u ?? '').trim();
    return /^https?:\/\/\S+$/i.test(s) ? s : '';
}

function parseEmoji(valor) {
    const s = String(valor ?? '').trim();
    if (!s) return undefined;
    const c = /^<(a?):([^:>]+):(\d+)>$/.exec(s);
    if (c) return { id: c[3], name: c[2], animated: !!c[1] };
    if (/^\d{17,20}$/.test(s)) return { id: s };
    return /\p{Extended_Pictographic}/u.test(s) ? { name: s } : undefined;
}

function linhaBotoes(m) {
    const lista = botoesDe(m);
    if (!lista.length) return null;
    return {
        type: 1,
        components: lista.map(b => {
            const comp = { type: 2, style: 5, label: String(b.label).trim().slice(0, 80), url: String(b.url).trim() };
            const emoji = parseEmoji(b.emoji) || eAutoSeguro('links');
            if (emoji) comp.emoji = emoji;
            return comp;
        }),
    };
}

// Devolve { ok: true, options } ou { ok: false, motivo }.
function montar(m, { preview = false } = {}) {
    const tipo = TIPOS[m.tipo] ? m.tipo : 'content';
    const botoes = linhaBotoes(m);
    const efêmero = preview ? FLAG_EPHEMERAL : 0;

    if (tipo === 'content') {
        const texto = renderTexto(m.content).trim();
        if (!texto) return { ok: false, motivo: 'A mensagem de texto esta vazia.' };
        const options = { content: texto.slice(0, 2000), components: botoes ? [botoes] : [] };
        if (efêmero) options.flags = efêmero;
        return { ok: true, options };
    }

    if (tipo === 'embed') {
        const e = m.embed || {};
        const embed = {};
        if (String(e.titulo || '').trim()) embed.title = String(e.titulo).trim().slice(0, 256);
        const desc = renderTexto(e.descricao).trim();
        if (desc) embed.description = desc.slice(0, 4096);
        const cor = parseCor(e.cor);
        embed.color = cor ?? 0x2b2d31;
        if (urlHttp(e.imagem)) embed.image = { url: urlHttp(e.imagem) };
        if (urlHttp(e.thumbnail)) embed.thumbnail = { url: urlHttp(e.thumbnail) };
        if (String(e.rodape || '').trim()) embed.footer = { text: String(e.rodape).trim().slice(0, 2048) };
        if (!embed.title && !embed.description && !embed.image) return { ok: false, motivo: 'O embed esta vazio (precisa de titulo, descricao ou imagem).' };
        const options = { embeds: [embed], components: botoes ? [botoes] : [] };
        const fora = renderTexto(m.content).trim();
        if (fora) options.content = fora.slice(0, 2000);
        if (efêmero) options.flags = efêmero;
        return { ok: true, options };
    }

    // container = Componentes V2
    const c = m.container || {};
    const titulo = String(c.titulo || '').trim();
    const corpo = renderTexto(c.conteudo).trim();
    const imagem = urlHttp(c.imagem);
    if (!titulo && !corpo && !imagem) return { ok: false, motivo: 'O container esta vazio (precisa de titulo, conteudo ou imagem).' };
    const comps = [];
    if (titulo) comps.push({ type: 10, content: `## ${titulo}`.slice(0, 1000) });
    if (titulo && corpo) comps.push({ type: 14, divider: true, spacing: 1 });
    if (corpo) comps.push({ type: 10, content: corpo.slice(0, 3800) });
    if (imagem) comps.push({ type: 12, items: [{ media: { url: imagem } }] });
    if (botoes) { comps.push({ type: 14, divider: false, spacing: 1 }); comps.push(botoes); }
    const container = { type: 17, components: comps };
    const cor = parseCor(c.cor);
    if (cor != null) container.accent_color = cor;
    return { ok: true, options: { components: [container], flags: FLAG_V2 | efêmero } };
}

// ───────────────────────────── envio ─────────────────────────────

async function apagarAnterior(channel, messageId) {
    if (!messageId) return true;
    try {
        const antiga = await channel.messages.fetch(messageId);
        await antiga.delete();
        return true;
    } catch (error) {
        if (error.code === 10008 || error.code === 10003) return true; // ja apagada / canal removido
        return false;
    }
}

// Envia a mensagem em todos os canais dela. Atualiza m.lastMessageIds (em memoria).
async function enviar(client, m) {
    const resultado = { enviados: [], falhas: [] };
    const canais = Array.isArray(m.canais) ? m.canais : [];
    const feito = montar(m);
    if (!feito.ok) {
        for (const id of canais) resultado.falhas.push({ canal: id, erro: feito.motivo });
        return resultado;
    }
    if (!m.lastMessageIds || typeof m.lastMessageIds !== 'object') m.lastMessageIds = {};
    for (const canalId of canais) {
        try {
            const channel = await client.channels.fetch(canalId).catch(() => null);
            if (!channel || !channel.isTextBased?.() || !channel.send || !channel.messages) {
                resultado.falhas.push({ canal: canalId, erro: 'Canal nao encontrado ou sem acesso.' });
                continue;
            }
            const apagou = await apagarAnterior(channel, m.lastMessageIds[canalId]);
            if (!apagou) { resultado.falhas.push({ canal: canalId, erro: 'Nao consegui apagar a mensagem anterior.' }); continue; }
            const sent = await channel.send(feito.options);
            m.lastMessageIds[canalId] = sent.id;
            resultado.enviados.push(canalId);
        } catch (error) {
            resultado.falhas.push({ canal: canalId, erro: error.message });
        }
    }
    return resultado;
}

// Apaga as ultimas mensagens postadas (usado ao deletar a configuracao).
async function apagarUltimas(client, m) {
    for (const [canalId, msgId] of Object.entries(m.lastMessageIds || {})) {
        try {
            const channel = await client.channels.fetch(canalId).catch(() => null);
            if (channel?.messages) await apagarAnterior(channel, msgId);
        } catch (_) {}
    }
}

module.exports = {
    FILE, TIPOS, FLAG_V2, FLAG_EPHEMERAL,
    loadAll, saveAll, find, novaMensagem, proximoId, patchRuntime,
    botoesDe, materializarBotoes, sincronizarBotao,
    renderTexto, parseCor, urlHttp, montar, enviar, apagarUltimas, eTextoSeguro,
};
