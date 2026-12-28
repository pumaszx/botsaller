const { configuracao, EmojisHelper } = require("../../DataBaseJson");
const { res } = require("../../res");

const Emojis = EmojisHelper;

module.exports = {
    name: 'guildMemberRemove',
    run: async (member, client) => {

        try {
            const testando = configuracao.get(`ConfigChannels.saidas`);
            const canal_logs = member.guild.channels.cache.get(testando);
            if (!canal_logs) return

            const nomeUsuario = member.user.username;
            const iconSaida = Emojis.get('_back_emoji') || Emojis.get('negative') || '';

            const containerContent = res.main(
                { type: 10, content: `**${iconSaida} Saida**` },
                { type: 14 },
                { type: 10, content: `> **Usuario:** ${member} **${nomeUsuario}**\n> saiu do servidor.` }
            ).with({});

            canal_logs.send(containerContent);
        } catch (error) {
            console.error('Erro:', error);
        }
    }
}
