const { configuracao, EmojisHelper } = require("../../DataBaseJson");
const { res } = require("../../res");

const Emojis = EmojisHelper;

module.exports = {
    name: 'messageDelete',
    run: async (message, client) => {
        try {
            if (!message.guild) return;
            if (!message.author || message.author.bot) return;

            const truncate = (s, n) => (s && s.length > n) ? s.slice(0, n - 3) + '...' : (s || `N/A`);
            const iconDelete = Emojis.get('_trash_emoji') || '';

            const containerContent = res.main(
                { type: 10, content: `**${iconDelete} Mensagem Deletada**` },
                { type: 14 },
                { type: 10, content: `> **Autor:** ${message.author} \`(${message.author.id})\`\n> **Canal:** ${message.channel}\n> **Mensagem:** ${truncate(message.content || 'N/A', 1024)}` }
            ).with({});

            const logChannelId = configuracao.get(`ConfigChannels.mensagens`);
            const logChannel = client.channels.cache.get(logChannelId);
            if (logChannel) logChannel.send(containerContent).catch(() => {});
        } catch (e) {}
    }
};
