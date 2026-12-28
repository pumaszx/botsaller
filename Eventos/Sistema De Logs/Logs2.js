const { configuracao, EmojisHelper } = require("../../DataBaseJson");
const { res } = require("../../res");

const Emojis = EmojisHelper;

module.exports = {
    name: 'messageUpdate',
    run: async (oldMessage, newMessage, client) => {
        try {
            if (!oldMessage.guild) return;
            if (!oldMessage.author || oldMessage.author.bot) return;
            if (oldMessage.content === newMessage.content) return;

            const truncate = (s, n) => (s && s.length > n) ? s.slice(0, n - 3) + '...' : (s || 'N/A');
            const iconEdit = Emojis.get('_lapis_emoji') || '';

            const containerContent = res.main(
                { type: 10, content: `**${iconEdit} Mensagem Editada**` },
                { type: 14 },
                { type: 10, content: `> **Autor:** ${oldMessage.author} \`(${oldMessage.author.id})\`\n> **Canal:** ${oldMessage.channel}` },
                { type: 14 },
                { type: 10, content: `> **Antes:**\n${truncate(oldMessage.content || 'N/A', 1000)}` },
                { type: 10, content: `> **Depois:**\n${truncate(newMessage.content || 'N/A', 1000)}` }
            ).with({});

            const logChannelId = configuracao.get(`ConfigChannels.mensagens`);
            const logChannel = client.channels.cache.get(logChannelId);
            if (logChannel) logChannel.send(containerContent).catch(() => {});
        } catch (e) {}
    }
};
