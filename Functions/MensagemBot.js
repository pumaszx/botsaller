// Logica do comando /mensagem (falar pelo bot).
// Tipos: "v2" (Componentes V2 em container), "embed" e "content" (texto puro).
// Em V2, (separator) / {separator} / [separator] viram uma linha separadora dentro do container.
const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    MediaGalleryBuilder,
    MediaGalleryItemBuilder,
    EmbedBuilder,
    MessageFlags,
    PermissionFlagsBits,
} = require("discord.js");

const TIPOS = Object.freeze({
    v2: "Componentes V2",
    embed: "Embed",
    content: "Texto puro",
});

const LIMITES = Object.freeze({
    content: 2000,      // texto puro
    embedDesc: 4000,    // descricao do embed (limite do Discord: 4096)
    embedTitulo: 256,
    v2Texto: 4000,      // soma de todo o texto dos componentes V2 da mensagem
    v2Blocos: 20,       // blocos de texto separados por (separator) -> bem abaixo do limite de 40 componentes
});

// (separator), {separator}, [separator] (tambem "separador"), com ou sem espacos dentro
const SEPARATOR_RE = /[\(\{\[]\s*(?:separator|separador)\s*[\)\}\]]/gi;

function parseCor(input) {
    const str = String(input ?? "").trim();
    if (!str) return { ok: true, valor: null };
    const m = str.match(/^#?([0-9a-fA-F]{6})$/);
    if (!m) return { ok: false };
    return { ok: true, valor: parseInt(m[1], 16) };
}

function parseUrl(input) {
    const str = String(input ?? "").trim();
    if (!str) return { ok: true, valor: null };
    try {
        const u = new URL(str);
        if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false };
        return { ok: true, valor: u.toString() };
    } catch {
        return { ok: false };
    }
}

// Divide o texto nos pontos onde ha (separator); ignora blocos vazios (separators no inicio/fim/repetidos)
function dividirSeparador(texto) {
    return String(texto ?? "")
        .split(SEPARATOR_RE)
        .map((t) => t.trim())
        .filter((t) => t.length > 0);
}

// Valida o texto conforme o tipo. Retorna string de erro ou null se estiver ok.
function validarTexto(tipo, texto) {
    const t = String(texto ?? "").trim();
    if (!t) return "A mensagem nao pode ficar vazia.";
    if (tipo === "content") {
        if (t.length > LIMITES.content) return `O texto puro aceita no maximo ${LIMITES.content} caracteres (voce usou ${t.length}).`;
    } else if (tipo === "embed") {
        if (t.length > LIMITES.embedDesc) return `A descricao do embed aceita no maximo ${LIMITES.embedDesc} caracteres (voce usou ${t.length}).`;
    } else if (tipo === "v2") {
        const blocos = dividirSeparador(t);
        if (blocos.length === 0) return "A mensagem so tem separadores. Escreva algum texto.";
        if (blocos.length > LIMITES.v2Blocos) return `Muitos blocos: no maximo ${LIMITES.v2Blocos} separados por (separator).`;
        const total = blocos.reduce((a, b) => a + b.length, 0);
        if (total > LIMITES.v2Texto) return `O texto dos Componentes V2 aceita no maximo ${LIMITES.v2Texto} caracteres no total (voce usou ${total}).`;
    }
    return null;
}

// Monta o payload pronto para channel.send()
function montarMensagem({ tipo, texto, titulo, cor, imagem, corPadrao }) {
    const allowedMentions = { parse: ["users", "roles"] }; // nunca marca @everyone/@here
    const t = String(texto ?? "").trim();

    if (tipo === "content") {
        return { content: t, allowedMentions };
    }

    if (tipo === "embed") {
        const embed = new EmbedBuilder().setDescription(t);
        if (titulo) embed.setTitle(String(titulo).slice(0, LIMITES.embedTitulo));
        const c = cor ?? corPadrao;
        if (c !== null && c !== undefined) embed.setColor(c);
        if (imagem) embed.setImage(imagem);
        return { embeds: [embed], allowedMentions };
    }

    // v2
    const container = new ContainerBuilder();
    const c = cor ?? corPadrao;
    if (c !== null && c !== undefined) container.setAccentColor(c);

    if (imagem) {
        container.addMediaGalleryComponents(
            new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(imagem))
        );
    }

    const blocos = dividirSeparador(t);
    blocos.forEach((bloco, i) => {
        if (i > 0) {
            container.addSeparatorComponents(
                new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)
            );
        }
        container.addTextDisplayComponents(new TextDisplayBuilder().setContent(bloco));
    });

    return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions };
}

// Confere se o bot consegue ver e enviar mensagens no canal. Retorna texto de erro ou null.
function checarCanal(canal) {
    if (!canal || !canal.isTextBased?.() || !canal.guild) return "Canal invalido.";
    const perms = canal.permissionsFor(canal.guild.members.me);
    const ehThread = canal.isThread?.();
    const precisa = [PermissionFlagsBits.ViewChannel, ehThread ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages];
    if (!perms || !perms.has(precisa)) return `Eu nao tenho permissao para ver e enviar mensagens em ${canal}.`;
    if (canal.isThread?.() && canal.archived) return "Essa thread esta arquivada.";
    return null;
}

module.exports = {
    TIPOS,
    LIMITES,
    SEPARATOR_RE,
    parseCor,
    parseUrl,
    dividirSeparador,
    validarTexto,
    montarMensagem,
    checarCanal,
};
