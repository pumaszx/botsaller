// Pecas de visual e permissao compartilhadas por /addstock, /sincronizar e /sincronizar_all.
// Tudo em Components V2 (JSON puro), com emoji do pacote do bot (nunca unicode) e container sem cor por padrao.
const { PermissionFlagsBits, MessageFlags } = require("discord.js");
const { EmojisHelper, configuracao } = require("../DataBaseJson");
const { getPermissions } = require("./PermissionsCache.js");

// Containers nascem SEM cor. Cada "cor" abaixo so aponta para a chave de Personalizar bot > Cores
// (Cores.Principal / Cores.Sucesso / Cores.Erro); se a pessoa nao configurou, nao ha faixa colorida.
const COR = { sucesso: "Sucesso", erro: "Erro", aviso: "Principal", info: "Principal", estoque: "Sucesso" };
const CINZAS_PADRAO = new Set([0x2f3136, 0x2b2d31]);

function corParaInt(c) {
    if (typeof c === "number" && Number.isFinite(c)) return c;
    if (typeof c === "string" && /^#?[0-9a-fA-F]{6}$/.test(c.trim())) return parseInt(c.trim().replace("#", ""), 16);
    return null;
}

// Aceita a chave ("Sucesso"...) ou um numero/hex direto. Devolve o inteiro da cor ou null (= sem cor).
function resolverCor(cor) {
    try {
        if (typeof cor === "string" && /^(Principal|Sucesso|Erro)$/.test(cor)) {
            const n = corParaInt(configuracao.get(`Cores.${cor}`));
            return n === null || CINZAS_PADRAO.has(n) ? null : n;
        }
        const n = corParaInt(cor);
        return n === null || CINZAS_PADRAO.has(n) ? null : n;
    } catch { return null; }
}

// Emoji do pacote do bot. O 2o parametro (reserva) e ignorado de proposito: nunca cai para emoji unicode.
function emojiTexto(nome) {
    try {
        const v = EmojisHelper.get(nome);
        if (v && String(v).trim()) return String(v).trim();
    } catch {}
    return "";
}

function emojiBotao(nome) {
    const m = /^<(a?):([^:>]+):(\d+)>$/.exec(emojiTexto(nome));
    return m ? { id: m[3], name: m[2], animated: m[1] === "a" } : undefined;
}

const texto = (content) => ({ type: 10, content });
const divisor = (divider = true, spacing = 1) => ({ type: 14, divider, spacing });
const linhaBotoes = (...botoes) => ({ type: 1, components: botoes.filter(Boolean) });

function mensagem(cor, componentesDentro, componentesFora = []) {
    const container = { type: 17, components: componentesDentro };
    const corFinal = resolverCor(cor);
    if (corFinal !== null) container.accent_color = corFinal;
    return {
        flags: MessageFlags.IsComponentsV2,
        components: [container, ...componentesFora],
        allowedMentions: { parse: [] },
    };
}

const efemera = (payload) => ({ ...payload, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
// editReply nao aceita reenviar a flag Ephemeral, so a IsComponentsV2
const paraEdicao = (payload) => ({ ...payload, flags: MessageFlags.IsComponentsV2 });

function aviso(tipo, titulo, descricao) {
    const mapa = {
        erro: [COR.erro, emojiTexto("negative")],
        aviso: [COR.aviso, emojiTexto("alerta")],
        sucesso: [COR.sucesso, emojiTexto("checker")],
        carregando: [COR.info, emojiTexto("loading")],
        info: [COR.info, emojiTexto("info")],
    };
    const [cor, emoji] = mapa[tipo] || mapa.info || mapa.aviso;
    return mensagem(cor, [texto(`### ${emoji ? `${emoji} ` : ""}${titulo}${descricao ? `\n${descricao}` : ""}`)]);
}

// Mesma regra dos outros comandos de administracao (perms.json) + quem e Administrador do servidor
async function temPermissao(client, interaction) {
    try {
        const perm = await getPermissions(client.user.id);
        if (perm && perm.includes(interaction.user.id)) return true;
    } catch {}
    return !!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
}

function cortar(txt, max) {
    txt = String(txt ?? "");
    return txt.length > max ? txt.slice(0, max - 1) + "…" : txt;
}

// Tokens de curta duracao para carregar contexto em custom_id (limite de 100 caracteres)
const sessoes = new Map();
const TTL = 15 * 60 * 1000;
function criarSessao(dados) {
    const agora = Date.now();
    for (const [k, v] of sessoes) if (v.expira < agora) sessoes.delete(k);
    const token = Math.random().toString(36).slice(2, 10) + agora.toString(36).slice(-4);
    sessoes.set(token, { ...dados, expira: agora + TTL });
    return token;
}
function lerSessao(token) {
    const s = sessoes.get(token);
    if (!s) return null;
    if (s.expira < Date.now()) { sessoes.delete(token); return null; }
    return s;
}

module.exports = {
    COR, resolverCor, emojiTexto, emojiBotao, texto, divisor, linhaBotoes, mensagem,
    efemera, paraEdicao, aviso, temPermissao, cortar, criarSessao, lerSessao,
};
