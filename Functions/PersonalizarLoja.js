// /panel > Configurar loja > Personalizar Loja: porta de entrada unica para personalizar carrinho,
// mensagens de venda, tickets, entrega automatica, keys e designer. Nada e recriado aqui: cada opcao abre
// o sistema que ja existe (MensagensBot, PersonalizarRecibo, LogCompraPublico, SistemaKeys, LojaDesign).
const { res } = require("../res");
const { eAuto, eTexto } = require("./EmojiAuto");

const sep = { type: 14 };
// Lembra de onde o usuario abriu as mensagens, para o "Voltar" nao jogar ele em outra tela.
const origens = new Map(); // userId -> "carrinho" | "ticket" | "todas" | null
const setOrigem = (uid, o) => { if (o) origens.set(uid, o); else origens.delete(uid); };
const getOrigem = (uid) => origens.get(uid) || null;
const texto = (content) => ({ type: 10, content });
const emojiCarrinho = () => eAuto("_cart_emoji") || eAuto("carrinho") || eAuto("loja");

function tela(blocos, voltarId) {
    return res.main(...blocos).with({
        components: [{ type: 1, components: [{ type: 2, style: 2, custom_id: voltarId, label: "Voltar", emoji: eAuto("_back_emoji") }] }],
        flags: [64],
        attachments: [],
    });
}

async function enviar(interaction, payload) {
    if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
    const deComponente = interaction.isMessageComponent?.() || interaction.isFromMessage?.();
    return deComponente ? interaction.update(payload) : interaction.reply(payload);
}

async function abrir(interaction) {
    const opcoes = [
        { label: "Carrinho e entrega", description: "Mensagens do carrinho, pagamento confirmado e entrega", value: "carrinho", emoji: emojiCarrinho() },
        { label: "Mensagens de venda", description: "Venda aprovada: anúncio e banner de compra", value: "venda", emoji: eAuto("receipt") || eAuto("logss") },
        { label: "Mensagens do ticket", description: "Abertura, staff, fechamento e lembretes", value: "ticket", emoji: eAuto("ticketpanel") },
        { label: "Cores da entrega automática", description: "Cor da mensagem de entrega e do recibo", value: "entrega", emoji: eAuto("_pincel_emoji") },
        { label: "Designer", description: "Mensagem de venda e configurações do módulo Designer", value: "designer", emoji: eAuto("panelpersonalizado") },
        { label: "Todas as mensagens do bot", description: "Lista completa de mensagens personalizáveis", value: "todas", emoji: eAuto("configpanel") },
    ].map((o) => { if (!o.emoji) delete o.emoji; return o; });
    return enviar(interaction, tela([
        texto("-# Flux Applications • Painel > Configurar loja > Personalizar Loja"),
        sep,
        texto("## Personalizar Loja\nAjuste o carrinho, as mensagens de venda, tickets, entrega automática e designer."),
        sep,
        { type: 1, components: [{ type: 3, custom_id: "perslj_menu", placeholder: "Escolha o que deseja personalizar", options: opcoes }] },
    ], "painelconfigvendas"));
}

async function listaGrupo(interaction, grupo) {
    setOrigem(interaction.user.id, grupo);
    const M = require("./MensagensBot.js");
    const info = M.GRUPOS[grupo];
    const itens = Object.values(M.REGISTRO).filter((r) => r.grupo === grupo);
    const opcoes = itens.slice(0, 25).map((r) => ({
        label: r.nome.slice(0, 100),
        description: `${M.personalizada(r.id) ? "Personalizada" : "Padrão"}${r.opcional && !M.ativa(r.id) ? " | Desativada" : ""}`,
        value: r.id,
    }));
    return enviar(interaction, tela([
        texto(`-# Flux Applications • Painel > Configurar loja > Personalizar Loja > ${info.nome}`),
        sep,
        texto(`## ${info.nome}\nEscolha a mensagem que deseja editar (textos, cor, banner, botão).\n> **Personalizadas:** \`${itens.filter((r) => M.personalizada(r.id)).length}\` de \`${itens.length}\``),
        sep,
        { type: 1, components: [{ type: 3, custom_id: "mbot_sel", placeholder: "Selecione uma mensagem", options: opcoes }] },
    ], "perslj_voltar"));
}

function reemitir(interaction, client, { customId, values, select = false }) {
    interaction.customId = customId;
    if (values) interaction.values = values;
    if (!select) {
        interaction.isButton = () => true;
        interaction.isStringSelectMenu = () => false;
        interaction.isSelectMenu = () => false;
        interaction.isAnySelectMenu = () => false;
    }
    client.emit("interactionCreate", interaction);
}

async function escolher(interaction, client, valor) {
    switch (valor) {
        case "carrinho": return listaGrupo(interaction, "carrinho");
        case "ticket": return listaGrupo(interaction, "ticket");
        case "venda": return require("./LogCompraPublico").painelLogPublico(interaction);
        case "entrega": return reemitir(interaction, client, { customId: "mbot_recibo_abrir" });
        case "designer": return interaction.update(require("./LojaDesign").mainAdmin());
        case "todas": setOrigem(interaction.user.id, "todas"); return reemitir(interaction, client, { customId: "mbot_abrir" });
        default: return interaction.reply({ content: `${eTexto("negative")} | Opção desconhecida.`, flags: [64] });
    }
}

// true quando a interacao e deste sistema.
async function tratar(interaction, client) {
    const id = interaction.customId;
    try {
        if (interaction.isStringSelectMenu?.() && id === "perslj_menu") { await escolher(interaction, client, interaction.values[0]); return true; }
        if (interaction.isButton?.() && id === "perslj_voltar") { await abrir(interaction); return true; }
    } catch (e) {
        console.error("[PersonalizarLoja] Erro:", e);
        const p = { content: `${eTexto("negative")} | Não consegui abrir essa opção. Tente novamente.`, flags: [64] };
        if (interaction.deferred || interaction.replied) interaction.followUp(p).catch(() => {});
        else interaction.reply(p).catch(() => {});
        return true;
    }
    return false;
}

module.exports = { abrir, tratar, listaGrupo, setOrigem, getOrigem };
