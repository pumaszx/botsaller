// Navegacao do painel: botao "casinha" ao lado de todo botao "Voltar" das telas de configuracao.
// - Aparece so para quem esta na lista de permissoes do bot e so em mensagens ephemeral (telas de painel).
//   Carrinhos e telas de cliente nao recebem o botao.
// - Clicou na casinha: volta direto para o painel inicial (/panel), sem voltar tela por tela.
const fs = require("fs");
const path = require("path");
const Discord = require("discord.js");

const HOME_ID = "voltarinicio";

// Botoes "Voltar" que ja levam ao inicio: a casinha ao lado deles seria repetida.
const JA_VOLTAM_AO_INICIO = new Set(["voltar00", "voltar1", "voltarauth", "voltarconfigs", "voltar_painel_principal", HOME_ID]);
// Botoes de cliente (nao sao telas de painel).
const IGNORAR = [/^voltarcarrinho/, /^comprar_voltar/, /^robux_voltar/, /^robux_cancelar/];

const EPHEMERAL = 64;

function ehAdmin(userId) {
    if (!userId) return false;
    try {
        const file = path.join(__dirname, "../../DataBaseJson/perms.json");
        const perms = JSON.parse(fs.readFileSync(file, "utf8"));
        return Object.values(perms).includes(userId);
    } catch {
        try { return Object.values(require("../../DataBaseJson/perms.json")).includes(userId); } catch { return false; }
    }
}

function flagsTemEphemeral(f) {
    if (f === undefined || f === null) return false;
    if (typeof f === "number") return (f & EPHEMERAL) !== 0;
    if (typeof f === "bigint") return (f & BigInt(EPHEMERAL)) !== 0n;
    if (typeof f === "string") return f === "Ephemeral";
    if (Array.isArray(f)) return f.some((x) => x === EPHEMERAL || x === "Ephemeral");
    if (typeof f.has === "function") { try { return f.has(EPHEMERAL); } catch { return false; } }
    return false;
}

function contextoEphemeral(interaction, options) {
    return (
        interaction.ephemeral === true ||
        options.ephemeral === true ||
        flagsTemEphemeral(options.flags) ||
        flagsTemEphemeral(interaction.message?.flags)
    );
}

function paraJSON(n) {
    return n && typeof n.toJSON === "function" ? n.toJSON() : n;
}

function ehBotaoVoltar(c) {
    return (
        c && c.type === 2 && c.style !== 5 && typeof c.custom_id === "string" && !c.disabled &&
        /^\s*voltar/i.test(String(c.label || "")) &&
        !JA_VOLTAM_AO_INICIO.has(c.custom_id) &&
        !IGNORAR.some((rx) => rx.test(c.custom_id))
    );
}

// Emoji do botao "casinha": usa um emoji do proprio bot (sem Unicode). So cai no Unicode se nenhum estiver registrado.
function emojiCasinha() {
    try {
        const { EmojisHelper } = require("../../DataBaseJson");
        for (const nome of ["store_emoji", "_cart_emoji", "sacola2"]) {
            const m = /^<(a?):(\w{2,32}):(\d{17,20})>$/.exec(String(EmojisHelper.get(nome) || "").trim());
            if (m) return { id: m[3], name: m[2], animated: !!m[1] };
        }
    } catch { /* registro indisponivel */ }
    return { name: "\u{1F3E0}" };
}

function botaoCasinha() {
    return { type: 2, style: 2, custom_id: HOME_ID, emoji: emojiCasinha() };
}

function injetarNaLinha(botoes, estado) {
    if (estado.adicionada || botoes.length >= 5) return botoes;
    if (botoes.some((b) => b && b.custom_id === HOME_ID)) { estado.adicionada = true; return botoes; }
    const idx = botoes.findIndex(ehBotaoVoltar);
    if (idx === -1) return botoes;
    estado.adicionada = true;
    return [...botoes.slice(0, idx + 1), botaoCasinha(), ...botoes.slice(idx + 1)];
}

function visitar(node, estado, admin) {
    const n = paraJSON(node);
    if (!n || typeof n !== "object" || !Array.isArray(n.components)) return node;
    let comps = n.components.map((c) => visitar(c, estado, admin));
    if (admin && n.type === 1) comps = injetarNaLinha(comps, estado);
    return { ...n, components: comps };
}

function processar(options, interaction) {
    if (!options || typeof options !== "object" || Array.isArray(options)) return options;
    if (!Array.isArray(options.components) || options.components.length === 0) return options;
    const admin = ehAdmin(interaction.user?.id) && contextoEphemeral(interaction, options);
    if (!admin) return options;
    const estado = { adicionada: false };
    const comps = options.components.map((c) => visitar(c, estado, admin));
    return estado.adicionada ? { ...options, components: comps } : options;
}

// Mensagens Components V2 (flag 32768) NAO aceitam `content` nem `embeds` no update: o Discord devolve
// 50035 MESSAGE_CANNOT_USE_LEGACY_FIELDS_WITH_COMPONENTS_V2 e o erro escapava como uncaughtException.
// - Painel PUBLICO (ex.: painel de tickets): a chamada e descartada (nao apaga o painel de todo mundo)
//   e o stack de quem chamou vai pro console para achar o handler de origem.
// - Mensagem efemera: o texto vira um TextDisplay e o update segue valido.
const FLAG_V2 = 32768;

function mensagemEhV2(interaction) {
    try {
        const f = interaction.message?.flags;
        if (!f) return false;
        if (typeof f.has === "function") return f.has(FLAG_V2);
        return (Number(f) & FLAG_V2) !== 0;
    } catch { return false; }
}

const TIPOS_V2 = new Set([9, 10, 11, 12, 13, 14, 17]); // section, text display, thumbnail, gallery, file, separator, container
function payloadEhV2(options) {
    try {
        const f = options.flags;
        if (f !== undefined && f !== null) {
            if (typeof f === "number" && (f & FLAG_V2)) return true;
            if (Array.isArray(f) && f.some((x) => x === FLAG_V2 || x === "IsComponentsV2")) return true;
            if (typeof f.has === "function" && f.has(FLAG_V2)) return true;
        }
        const comps = Array.isArray(options.components) ? options.components : [];
        return comps.some((c) => { const j = c && typeof c.toJSON === "function" ? c.toJSON() : c; return j && TIPOS_V2.has(j.type); });
    } catch { return false; }
}

function protegerV2(options, interaction) {
    if (!options || typeof options !== "object" || Array.isArray(options)) return { options };
    if (!mensagemEhV2(interaction) && !payloadEhV2(options)) return { options };
    const temTexto = typeof options.content === "string" && options.content.trim() !== "";
    const temEmbeds = Array.isArray(options.embeds) && options.embeds.length > 0;
    const temCampoLegado = "content" in options || "embeds" in options;
    if (!temCampoLegado) return { options };

    if (!temTexto && !temEmbeds) {
        const { content, embeds, ...limpo } = options; // content vazio/null tambem e recusado em mensagem V2
        return { options: limpo };
    }

    const efemera = flagsTemEphemeral(interaction.message?.flags);
    const origem = (new Error().stack || "").split("\n").filter((l) => l.includes(process.cwd()) && !l.includes("navegacaoPainel")).slice(0, 4).join("\n");
    if (!efemera) {
        console.warn(`[NavegacaoPainel] update com content/embeds em painel V2 publico descartado (customId: ${interaction.customId}). Origem:\n${origem}`);
        return { pular: true };
    }
    console.warn(`[NavegacaoPainel] update com content/embeds em mensagem V2 convertido (customId: ${interaction.customId}). Origem:\n${origem}`);
    const { content, embeds, ...resto } = options;
    const comps = Array.isArray(resto.components) ? [...resto.components] : [];
    if (temTexto) comps.unshift({ type: 10, content });
    return { options: { ...resto, components: comps } };
}

// Envolve reply/update/editReply/followUp. Se algo falhar ao processar, envia o original sem alteracao.
function aplicarPatch() {
    const classes = [
        "ButtonInteraction", "StringSelectMenuInteraction", "UserSelectMenuInteraction", "RoleSelectMenuInteraction",
        "ChannelSelectMenuInteraction", "MentionableSelectMenuInteraction", "ModalSubmitInteraction", "ChatInputCommandInteraction",
    ];
    for (const nome of classes) {
        const C = Discord[nome];
        if (!C || !C.prototype) continue;
        for (const metodo of ["reply", "update", "editReply", "followUp"]) {
            const desc = Object.getOwnPropertyDescriptor(C.prototype, metodo);
            if (!desc || typeof desc.value !== "function" || desc.value.__navegacao) continue;
            const original = desc.value;
            const embrulhado = function (options, ...resto) {
                let o = options;
                if (metodo === "update") {
                    try {
                        const r = protegerV2(options, this);
                        if (r.pular) return Promise.resolve(null);
                        o = r.options;
                    } catch { o = options; }
                }
                try { o = processar(o, this); } catch { /* mantem o */ }
                const ret = original.call(this, o, ...resto);
                if (metodo === "update" && ret && typeof ret.catch === "function") {
                    const origem = (new Error().stack || "").split("\n").filter((l) => l.includes(process.cwd()) && !l.includes("navegacaoPainel")).slice(0, 4).join("\n");
                    return ret.catch((err) => {
                        if (err && err.code === 50035 && /COMPONENTS_V2/.test(String(err.message))) {
                            console.warn(`[NavegacaoPainel] update recusado pelo Discord (V2 + content) customId=${this.customId}. Origem:\n${origem}`);
                            return null;
                        }
                        throw err;
                    });
                }
                return ret;
            };
            embrulhado.__navegacao = true;
            Object.defineProperty(C.prototype, metodo, { ...desc, value: embrulhado });
        }
    }
}

try { aplicarPatch(); console.log("[NavegacaoPainel] protecao Components V2 ativa."); } catch (e) { console.error("[NavegacaoPainel] Nao foi possivel ativar a casinha:", e?.message); }

module.exports = {
    name: "interactionCreate",

    async run(interaction, client) {
        if (!interaction.isButton() || interaction.customId !== HOME_ID) return;

        if (!ehAdmin(interaction.user.id)) {
            return interaction.reply({ content: "Faltam permissoes.", ephemeral: true }).catch(() => {});
        }
        try {
            const { Painel } = require("../../Functions/Painel");
            await Painel(interaction, client);
        } catch (e) {
            console.error("[NavegacaoPainel] Erro ao voltar ao inicio:", e);
            const payload = { content: "Ocorreu um erro ao abrir o painel inicial.", ephemeral: true };
            if (interaction.replied || interaction.deferred) interaction.followUp(payload).catch(() => {});
            else interaction.reply(payload).catch(() => {});
        }
    },

    // exportado para testes
    _processar: processar,
    HOME_ID,
};
