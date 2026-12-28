const { ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder, ButtonStyle, MessageFlags } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { configuracao, Emojis } = require("../DataBaseJson");
const { res } = require("../res");


async function ConfigChannels(interaction, client) {

    const row1 = new ActionRowBuilder()
        .addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(`selectChannelC`)
                .addOptions(
                    {
                        value: `logpedidos`,
                        label: `Definir canal de logs de pedidos`,
                        emoji: `1246953187529855037`
                    },
                    {
                        value: `eventbuy`,
                        label: `Definir canal de evento de compras`,
                        emoji: `1246953442283618334`
                    },
                    {
                        value: `systemlogs`,
                        label: `Definir canal de logs do sistema`,
                        emoji: `${Emojis.get(`_staff_emoji`)}`
                    },
                    {
                        value: `antiraidlogschannel`,
                        label: `Definir canal de logs do AntiRaid`,
                        emoji: `${Emojis.get(`_staff_emoji`)}`
                    },
                    {
                        value: `logentrada`,
                        label: `Definir canal de logs de entradas`,
                        emoji: `1246955020050759740`
                    },
                    {
                        value: `logsaida`,
                        label: `Definir canal de logs de saidas`,
                        emoji: `1246955006242983936`
                    },
                    {
                        value: `logmensagem`,
                        label: `Definir canal de logs de mensagens`,
                        emoji: `1246953149009367173`
                    },
                    {
                        value: `trafegocall`,
                        label: `Definir canal de logs de trafego de call`,
                        emoji: `1246954972155875328`
                    },
                    {
                        value: `feedback`,
                        label: `Definir canal de logs de feedback`,
                        emoji: `1246955036433453259`
                    },
                    {
                        value: `auditoria`,
                        label: `Definir canal de auditoria`,
                        emoji: `${Emojis.get(`_staff_emoji`)}`
                    },
                    {
                        value: `logsban`,
                        label: `Definir canal de logs de ban`,
                        emoji: `1246953187529855037`
                    },
                    {
                        value: `logscomandos`,
                        label: `Definir canal de logs de comandos`,
                        emoji: `1246953149009367173`
                    },
                    {
                        value: `reestock`,
                        label: `Definir canal de reestock`,
                        emoji: `${Emojis.get(`antena`)}`
                    }
                )
                .setPlaceholder(`Clique aqui para redefinir algum canal`)
                .setMaxValues(1)
        )

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("voltar2")
            .setLabel('Voltar')
            .setEmoji(eAuto("_back_emoji"))
            .setStyle(2),
         (() => { const b = new ButtonBuilder().setCustomId("criarcanaisfds").setLabel('Criar Canais Automaticamente').setStyle(2); const e = Emojis.get('_text_emoji'); if (e) b.setEmoji(e); return b; })(),
    )

    const containerContent = res.main(
        { type: 10, content: `**Configurar Canais**` },
        { type: 14 },
        { type: 10, content: `> **Canal de log de pedidos:** ${configuracao.get(`ConfigChannels.logpedidos`) == null ? `Nao definido` : `<#${configuracao.get(`ConfigChannels.logpedidos`)}>`}\n> **Canal de evento de compras:** ${configuracao.get(`ConfigChannels.eventbuy`) == null ? `Nao definido` : `<#${configuracao.get(`ConfigChannels.eventbuy`)}>`}\n> **Canal de logs do sistema:** ${configuracao.get(`ConfigChannels.systemlogs`) == null ? `Nao definido` : `<#${configuracao.get(`ConfigChannels.systemlogs`)}>`}\n> **Canal de logs do AntiRaid:** ${configuracao.get(`ConfigChannels.antiraid`) == null ? `Nao definido` : `<#${configuracao.get(`ConfigChannels.antiraid`)}>`}\n> **Canal de logs de entradas:** ${configuracao.get(`ConfigChannels.entradas`) == null ? `Nao definido` : `<#${configuracao.get(`ConfigChannels.entradas`)}>`}` },
        { type: 14 },
        { type: 10, content: `> **Canal de logs de saidas:** ${configuracao.get(`ConfigChannels.saidas`) == null ? `Nao definido` : `<#${configuracao.get(`ConfigChannels.saidas`)}>`}\n> **Canal de logs de mensagens:** ${configuracao.get(`ConfigChannels.mensagens`) == null ? `Nao definido` : `<#${configuracao.get(`ConfigChannels.mensagens`)}>`}\n> **Canal de logs de trafego em call:** ${configuracao.get(`ConfigChannels.trafego`) == null ? `Nao definido` : `<#${configuracao.get(`ConfigChannels.trafego`)}>`}\n> **Canal de feedback:** ${configuracao.get(`ConfigChannels.feedback`) == null ? `Nao definido` : `<#${configuracao.get(`ConfigChannels.feedback`)}>`}` },
        { type: 14 },
        { type: 10, content: `> **Canal de auditoria:** ${configuracao.get(`ConfigChannels.auditoria`) == null ? `Nao definido` : `<#${configuracao.get(`ConfigChannels.auditoria`)}>`}\n> **Canal de logs de ban:** ${configuracao.get(`ConfigChannels.logsban`) == null ? `Nao definido` : `<#${configuracao.get(`ConfigChannels.logsban`)}>`}\n> **Canal de logs de comandos:** ${configuracao.get(`ConfigChannels.logscomandos`) == null ? `Nao definido` : `<#${configuracao.get(`ConfigChannels.logscomandos`)}>`}` },
        { type: 14 },
        { type: 10, content: `> **Canal de reestock:** ${configuracao.get(`ConfigChannels.reestock`) == null ? `Nao definido` : `<#${configuracao.get(`ConfigChannels.reestock`)}>`}` }
    ).with({
        components: [row1, row2],
        flags: [64]
    });

    interaction.update(containerContent)
}


async function ConfigRoles(interaction, client) {

    const row1 = new ActionRowBuilder()
        .addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(`selectCargoC`)
                .addOptions(
                    {
                        value: `definircargoadm`,
                        label: `Definir cargo de Administrador`,
                        emoji: `1246954960218886146`
                    },
                    {
                        value: `definircargosup`,
                        label: `Definir cargo de Suporte`,
                        emoji: `1246955036433453259`
                    },
                    {
                        value: `roleclienteease`,
                        label: `Definir cargo de Cliente`,
                        emoji: `1256806658101870684`
                    },
                    {
                        value: `rolememberok`,
                        label: `Definir cargo de Membro`,
                        emoji: `1246955106944028774`
                    },
                    {
                        value: `definircargoverificado`,
                        label: `Definir cargo de Verificado`,
                        description: `Cargo entregue ao se verificar (Auth02)`,
                        ...(Emojis.get(`cargovery`) ? { emoji: `${Emojis.get(`cargovery`)}` } : {})
                    }
                )
                .setPlaceholder(`Clique aqui para redefinir algum cargo`)
                .setMaxValues(1)
        )

    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("voltar2")
            .setLabel('Voltar')
            .setEmoji(eAuto("_back_emoji"))
            .setStyle(2),
    )

    let cargoVerificadoTxt = `Nao definido`;
    try {
        const cfgAuth = require("./Auth02Mensagem").lerConfig();
        if (cfgAuth && cfgAuth.role_id) cargoVerificadoTxt = `<@&${cfgAuth.role_id}>`;
    } catch (e) {}

    const containerContent = res.main(
        { type: 10, content: `**Configurar Cargos**` },
        { type: 14 },
        { type: 10, content: `> **Cargo de Administrador:** ${configuracao.get(`ConfigRoles.cargoadm`) == null ? `Nao definido` : `<@&${configuracao.get(`ConfigRoles.cargoadm`)}>`}\n> **Cargo de Suporte:** ${configuracao.get(`ConfigRoles.cargosup`) == null ? `Nao definido` : `<@&${configuracao.get(`ConfigRoles.cargosup`)}>`}\n> **Cargo de Cliente:** ${configuracao.get(`ConfigRoles.cargoCliente`) == null ? `Nao definido` : `<@&${configuracao.get(`ConfigRoles.cargoCliente`)}>`}\n> **Cargo de Membro:** ${configuracao.get(`ConfigRoles.cargomembro`) == null ? `Nao definido` : `<@&${configuracao.get(`ConfigRoles.cargomembro`)}>`}\n> **Cargo de Verificado:** ${cargoVerificadoTxt}` }
    ).with({
        components: [row1, row2],
        flags: [64]
    });

    if (interaction.deferred || interaction.replied) {
        // editReply nao aceita reenviar a flag Ephemeral (a mensagem ja e efemera)
        return interaction.editReply({ ...containerContent, flags: MessageFlags.IsComponentsV2 }).catch(() => {});
    }
    return interaction.update(containerContent)
}

module.exports = {
    ConfigRoles,
    ConfigChannels
}
