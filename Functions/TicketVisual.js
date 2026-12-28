// ─────────────────────────────────────────────────────────────────────────────
// TICKET > VISUAL (emoji das categorias + cor do painel)
//
// Antes: o emoji da categoria era lido com  emoji.match(/\d+/)[0]  (pega o PRIMEIRO numero do texto,
// entao um emoji como <:ticket2:123456789012345678> virava id "2" -> "Invalid emoji"), emoji Unicode
// era ignorado, o menu de varias categorias nunca mostrava emoji e nao existia campo de cor no painel.
//
// Aqui fica tudo num lugar so:
//   parse(valor)            -> { id, name, animated } | { name: "🎫" } | undefined
//   resolver(valor, ctx)    -> { ok, salvo, erro }   (aceita <:nome:id>, <a:nome:id>, :nome:, ID, nome do emoji
//                                                     do pacote do bot / do servidor / da aplicacao, ou Unicode)
//   paraTexto(emoji)        -> texto para usar dentro de mensagens
//   paraComponente(salvo, fallback) -> objeto de emoji para botoes e opcoes de menu
//   corPersonalizada(painel)-> "#rrggbb" ou null (null = usar a cor padrao do bot em Personalizar > Cores)
//   corValida / normalizarCor
// ─────────────────────────────────────────────────────────────────────────────
const { eAuto } = require("./EmojiAuto");
const axios = require("axios");

const COR_PADRAO = "#5865f2"; // valor gravado em todo painel novo (antes de existir o campo de cor)

const RE_CUSTOM = /^<(a?):([A-Za-z0-9_]{1,32}):(\d{17,20})>$/;
const RE_URL_EMOJI = /^https?:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/emojis\/(\d{17,20})\.(?:png|webp|gif|jpe?g)(?:\?.*)?$/i;
const RE_ID = /^\d{17,20}$/;
const RE_DOIS_PONTOS = /^:([A-Za-z0-9_]{2,32}):$/;
const RE_NOME = /^[A-Za-z0-9_]{2,32}$/;
const RE_UNICODE_OK = /^[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D\u20E30-9#*]+$/u;
const RE_UNICODE_TEM = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3]/u;

// ───────────────────────────── cor ─────────────────────────────

function corValida(c) {
    return typeof c === "string" && /^#?[0-9a-fA-F]{6}$/.test(c.trim());
}

function normalizarCor(c) {
    return `#${String(c).trim().replace(/^#/, "").toLowerCase()}`;
}

// Cor escolhida de verdade para o painel. O "#5865F2" gravado automaticamente em paineis antigos
// NAO conta como escolha (senao todo container antigo ficaria azul de repente).
function corPersonalizada(painel) {
    if (!painel || !corValida(painel.cor)) return null;
    const c = normalizarCor(painel.cor);
    if (c === COR_PADRAO && !painel.corDefinida) return null;
    return c;
}

// ───────────────────────────── emoji ─────────────────────────────

// Limpa o que costuma vir junto ao copiar/colar: espacos invisiveis, "\\" antes de <:nome:id> (como o Discord
// mostra ao escrever \\:emoji:) e link da imagem do emoji (cdn.discordapp.com/emojis/ID.png).
function limpar(valor) {
    let v = String(valor === undefined || valor === null ? "" : valor)
        .replace(/[\u200B\u2060\uFEFF]/g, "")
        .trim();
    v = v.replace(/^\\+/, "").trim();
    const u = RE_URL_EMOJI.exec(v);
    if (u) return u[1];
    return v;
}

// Separa em "emojis visiveis" (grafemas): uma bandeira, um emoji com tom de pele ou 👨‍💻 contam como UM.
function grafemas(v) {
    try { return [...new Intl.Segmenter("pt-BR", { granularity: "grapheme" }).segment(v)].map((x) => x.segment); }
    catch { return [...v]; }
}

function parse(valor) {
    const v = limpar(valor);
    if (!v || v === ">") return undefined; // ">" era o "emoji" padrao gravado antigamente

    const c = RE_CUSTOM.exec(v);
    if (c) return { id: c[3], name: c[2], animated: c[1] === "a" };

    if (RE_ID.test(v)) return { id: v };

    const nome = RE_DOIS_PONTOS.exec(v)?.[1] || (RE_NOME.test(v) ? v : null);
    if (nome) {
        const doBot = eAuto(nome); // pacote de emojis do proprio bot
        return doBot || undefined;
    }

    if (v.length <= 64 && RE_UNICODE_OK.test(v) && RE_UNICODE_TEM.test(v)) {
        // Dados antigos podem ter varios emojis juntos ("🎫🎫"): o Discord recusa o botao/menu inteiro.
        // Fica so o primeiro, para a categoria continuar funcionando.
        const primeiro = grafemas(v).find((g) => RE_UNICODE_TEM.test(g));
        return primeiro ? { name: primeiro } : undefined;
    }
    return undefined;
}

function paraTexto(e) {
    if (!e) return "";
    if (e.id) return `<${e.animated ? "a" : ""}:${e.name || "e"}:${e.id}>`;
    return e.name || "";
}

// Valor gravado no painel (sempre texto normalizado, ou "" quando nao ha emoji).
function normalizar(valor) {
    return paraTexto(parse(valor));
}

function paraComponente(valorSalvo, fallback) {
    return parse(valorSalvo) || fallback || undefined;
}

// Procura o emoji personalizado pelo ID: servidor, servidores do bot e emojis do aplicativo (bot).
async function acharPorId(id, ctx = {}) {
    const por = (col) => { try { return col && col.get ? col.get(id) : null; } catch { return null; } };
    let e = por(ctx.guild && ctx.guild.emojis && ctx.guild.emojis.cache) || por(ctx.client && ctx.client.emojis && ctx.client.emojis.cache);
    if (!e && ctx.client && ctx.client.application && ctx.client.application.emojis) {
        try { e = por(ctx.client.application.emojis.cache) || por(await ctx.client.application.emojis.fetch()); } catch {}
    }
    return e || null;
}

// Confere no CDN do Discord se o emoji existe (de QUALQUER servidor) e se e animado.
// true = existe | false = nao existe (404) | null = nao deu para conferir (nao bloqueia).
async function existeNoCdn(id) {
    try {
        const r = await axios.head(`https://cdn.discordapp.com/emojis/${id}.png`, { timeout: 2500, validateStatus: () => true });
        if (r.status === 404) return false;
        if (r.status >= 200 && r.status < 300) return true;
        return null;
    } catch { return null; }
}
async function eAnimadoNoCdn(id) {
    try {
        const r = await axios.head(`https://cdn.discordapp.com/emojis/${id}.gif`, { timeout: 2500, validateStatus: () => true });
        return r.status >= 200 && r.status < 300;
    } catch { return false; }
}

const ERRO_EMOJI = "Emoji inválido. Envie **um** emoji Unicode (ex.: 🎫), um emoji personalizado (`<:nome:id>`), só o **ID** do emoji, o `:nome:` de um emoji do servidor/bot, ou deixe em branco para ficar sem emoji.";

// Valida o que a pessoa digitou no formulario. ctx = { guild, client } (opcional) para achar emoji por nome/ID.
// Retorna { ok: true, salvo } (salvo "" = sem emoji) ou { ok: false, erro }.
async function resolver(valor, ctx = {}) {
    const v = limpar(valor);
    if (!v || v === ">") return { ok: true, salvo: "" };

    const direto = parse(v);
    if (direto) {
        // Unicode: o Discord aceita UM emoji por botao/opcao.
        if (!direto.id) {
            const qtd = grafemas(v).filter((g) => RE_UNICODE_TEM.test(g)).length;
            if (qtd > 1) return { ok: false, erro: "Use apenas **um** emoji por categoria (o Discord não aceita vários no mesmo botão/opção)." };
            return { ok: true, salvo: direto.name };
        }
        // Personalizado: completa nome/animado pelo cache e confere se o ID existe de verdade.
        const achado = await acharPorId(direto.id, ctx);
        if (achado) return { ok: true, salvo: `<${achado.animated ? "a" : ""}:${achado.name}:${achado.id}>` };
        const existe = await existeNoCdn(direto.id);
        if (existe === false) return { ok: false, erro: `Não encontrei nenhum emoji com o ID \`${direto.id}\`. Confira o ID (ou apague o emoji do campo para ficar sem emoji).` };
        const animado = direto.animated === true || (direto.animated === undefined && existe === true ? await eAnimadoNoCdn(direto.id) : false);
        return { ok: true, salvo: `<${animado ? "a" : ""}:${direto.name || "emoji"}:${direto.id}>` };
    }

    // :nome: ou nome  ->  procura entre os emojis do servidor e da aplicacao (bot)
    const nome = RE_DOIS_PONTOS.exec(v)?.[1] || (RE_NOME.test(v) ? v : null);
    if (nome) {
        const alvo = nome.toLowerCase();
        const achar = (colecao) => {
            try { return colecao && [...colecao.values()].find((e) => String(e.name).toLowerCase() === alvo); } catch { return null; }
        };
        let achado = achar(ctx.guild && ctx.guild.emojis && ctx.guild.emojis.cache);
        if (!achado && ctx.client) {
            achado = achar(ctx.client.emojis && ctx.client.emojis.cache);
            if (!achado) {
                try {
                    const app = await ctx.client.application.emojis.fetch();
                    achado = achar(app);
                } catch {}
            }
        }
        if (achado) return { ok: true, salvo: `<${achado.animated ? "a" : ""}:${achado.name}:${achado.id}>` };
    }

    return { ok: false, erro: ERRO_EMOJI };
}

// O emoji salvo e personalizado (tem ID)? Usado pelo "plano B" para tirar so os personalizados.
function ehPersonalizado(valorSalvo) {
    const e = parse(valorSalvo);
    return !!(e && e.id);
}

// O Discord recusa a mensagem inteira se UM emoji personalizado nao puder ser usado pelo bot.
function ehErroEmoji(err) {
    try {
        const txt = `${err && err.message || ""} ${JSON.stringify(err && err.rawError || {})}`;
        return /emoji/i.test(txt);
    } catch {
        return /emoji/i.test(String(err && err.message));
    }
}

// Chave interna (id) da categoria: sem acento, sem ponto/dois-pontos/barra e unica dentro do painel.
function gerarChaveCategoria(nome, existentes = {}) {
    let base = String(nome || "")
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 40);
    if (!base) base = "categoria";
    let chave = base;
    let n = 2;
    while (Object.prototype.hasOwnProperty.call(existentes, chave)) chave = `${base}_${n++}`;
    return chave;
}

module.exports = {
    COR_PADRAO, corValida, normalizarCor, corPersonalizada,
    parse, paraTexto, normalizar, paraComponente, resolver, ehErroEmoji, ehPersonalizado, gerarChaveCategoria,
};
