const { ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { res } = require("../res");

async function Gerenciar(interaction, client) {

    const rowVoltar = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder()
                .setCustomId("voltar1")
                .setLabel('Voltar')
                .setEmoji(eAuto("_back_emoji"))
                .setStyle(2)
        )

    const menu = new StringSelectMenuBuilder()
        .setCustomId("configuracoes_menu")
        .setPlaceholder("Selecione uma configuração")
        .addOptions(
            { label: "Canais", description: "Configure os canais do servidor", value: "personalizarcanais", emoji: eAuto("logss") },
            { label: "Cargos", description: "Configure os cargos do bot", value: "configcargos", emoji: eAuto("cargovery") },
            { label: "Anti-Fake", description: "Configure a proteção contra contas falsas", value: "personalizarantifake", emoji: eAuto("defense_emoji") },
            { label: "Formas de pagamento", description: "Configure os meios de pagamento", value: "formasdepagamentos", emoji: eAuto("pagamentos") },
            { label: "Personalização", description: "Aparência e mensagens do bot", value: "painelpersonalizar", emoji: eAuto("_pincel_emoji") },
        );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Configurações` },
        { type: 14 },
        { type: 10, content: `## Configurações\n> Selecione a área que deseja configurar.` },
        { type: 14 },
        { type: 1, components: [menu] }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    if (interaction.message == undefined) {
        interaction.reply(containerContent)
    } else {
        interaction.update(containerContent)
    }
}

module.exports = {
    Gerenciar
}
