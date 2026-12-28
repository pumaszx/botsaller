const { configuracao, EmojisHelper } = require("../../DataBaseJson");
const { res } = require("../../res");

const Emojis = EmojisHelper;

module.exports = {
    name: 'voiceStateUpdate',
    run: async (oldState, newState, client) => {

        if (oldState.channelId !== newState.channelId) {

            const logChannelId = configuracao.get(`ConfigChannels.trafego`);
            const logChannel = client.channels.cache.get(logChannelId);
            if (!logChannel) return;

            const iconVoz = Emojis.get('double_speech') || Emojis.get('speech') || '';

            if (!oldState.channelId && newState.channelId) {
                const containerContent = res.main(
                    { type: 10, content: `**${iconVoz} Usuario Entrou em Canal de Voz**` },
                    { type: 14 },
                    { type: 10, content: `> **Usuario:** ${newState.member}\n> **Canal:** ${newState.channel}` }
                ).with({});

                logChannel.send(containerContent).catch(console.error);
            }

            else if (oldState.channelId && !newState.channelId) {
                const containerContent = res.main(
                    { type: 10, content: `**${iconVoz} Usuario Saiu de Canal de Voz**` },
                    { type: 14 },
                    { type: 10, content: `> **Usuario:** ${oldState.member}\n> **Canal:** ${oldState.channel}` }
                ).with({});

                logChannel.send(containerContent).catch(console.error);
            }

            else if (oldState.channelId && newState.channelId) {
                const containerContent = res.main(
                    { type: 10, content: `**${iconVoz} Usuario Mudou de Canal de Voz**` },
                    { type: 14 },
                    { type: 10, content: `> **Usuario:** ${oldState.member}\n> **De:** ${oldState.channel}\n> **Para:** ${newState.channel}` }
                ).with({});

                logChannel.send(containerContent).catch(console.error);
            }
        }
    }
};
