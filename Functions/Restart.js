const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { eAuto } = require("./EmojiAuto");
const { configuracao, Emojis } = require('../DataBaseJson');

async function restart(client) {
    if (configuracao.get('ConfigChannels.systemlogs') == null) return;

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("suporte"))
            .setLabel('Servidor de suporte')
            .setStyle(ButtonStyle.Link)
            .setURL('https://discord.gg/fluxpps'),
        new ButtonBuilder().setEmoji(eAuto("global"))
            .setLabel('Dashboard')
            .setStyle(ButtonStyle.Link)
            .setURL('https://openapplicantions.com.br')
    );

    const content = [
        `${Emojis.get('butts') || '🔄'} | **Sistema reiniciado**`,
        'O bot foi reiniciado e está iniciando os sistemas normalmente.',
        `${Emojis.get('permissions_emoji') || '⚙️'} | Versão: \`3.9.8\``,
        `${Emojis.get('time_emoji') || '🕒'} | Data: <t:${Math.floor(Date.now() / 1000)}:R>`
    ].join('\n');

    try {
        const channel = await client.channels.fetch(configuracao.get('ConfigChannels.systemlogs'));
        await channel.send({ content, components: [row], allowedMentions: { parse: [] } });
    } catch (error) {
        console.error('[RESTART] Não foi possível enviar o aviso de reinício:', error.message);
    }
}

module.exports = { restart };
