const { ActionRowBuilder, ButtonBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { configuracao, Emojis } = require("../DataBaseJson");
const { res } = require("../res");

function msgbemvindo(interaction, client) {
    const canaisConfig = configuracao.get("Entradas.canaisConfig") || [];

    // Retrocompatibilidade: se nao tem novo formato, mostra canais legados
    const legacyMsg = configuracao.get("Entradas.msg");
    const legacyCanais = configuracao.get("Entradas.channelid") || [];
    const legacyTempo = configuracao.get("Entradas.tempo") || 0;

    let textoCanais = "*Nenhum canal configurado*";

    if (canaisConfig.length > 0) {
        textoCanais = canaisConfig.map(c => {
            const ch = interaction.guild.channels.cache.get(c.id);
            const nomeCh = ch ? `<#${c.id}>` : `\`${c.id}\``;
            const tempo = c.tempo > 0 ? `apagar em ${c.tempo}s` : `nunca apagar`;
            const msgPreview = c.msg ? c.msg.substring(0, 40) + (c.msg.length > 40 ? '...' : '') : 'sem mensagem';
            return `> ${nomeCh} — ${tempo}\n> -# Msg: \`${msgPreview}\``;
        }).join('\n');
    } else if (Array.isArray(legacyCanais) && legacyCanais.length > 0) {
        textoCanais = legacyCanais.map(id => {
            const ch = interaction.guild.channels.cache.get(id);
            return ch ? `<#${id}>` : `\`${id}\``;
        }).join(`, `);
        if (legacyMsg) {
            textoCanais += `\n> -# Msg legada: \`${legacyMsg.substring(0, 50)}${legacyMsg.length > 50 ? `...` : ``}\``;
        }
    }

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("_back_emoji"))
            .setCustomId("voltar1")
            .setLabel("Voltar")
            .setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Boas Vindas` },
        { type: 14 },
        { type: 10, content: `**Sistema de Boas-Vindas por Canal**\nConfigure mensagens automaticas para novos membros. Cada canal pode ter uma **mensagem e tempo de exclusao diferentes**.` },
        { type: 14 },
        { type: 10, content: `**Canais Configurados (${canaisConfig.length}):**\n${textoCanais}` },
        { type: 14 },
        { type: 10, content: `**Variaveis Disponiveis:**\n> \`{member}\` — Menciona o usuario\n> \`{guildname}\` — Nome do servidor\n> \`{user}\` — Nome do usuario\n> \`{count}\` — Total de membros` },
        { type: 14 },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Adicionar Canal", emoji: eAuto("_add_emoji"), custom_id: "bv_adicionar_canal" },
                { type: 2, style: 2, label: "Remover Canal", emoji: eAuto("_trash_emoji"), custom_id: "bv_remover_canal" },
                { type: 2, style: 2, label: "Personalizar Visual", emoji: eAuto("_settings_emoji"), custom_id: "bv_visual" }
            ]
        }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    if (interaction.deferred || interaction.replied) {
        return interaction.editReply(containerContent);
    }
    return interaction.update(containerContent);
}

module.exports = {
    msgbemvindo,
};
