const { EmojisHelper: Emojis } = require("../../DataBaseJson");
const { MessageFlags, ContainerBuilder, TextDisplayBuilder } = require('discord.js');

module.exports = {
    name: 'interactionCreate',
    run: async (interaction, client) => {

        // ── Botao: Ranking Compradores no painel ──────────────────────────
        if (interaction.isButton() && interaction.customId === 'painelrankingcompras') {
            const rankingCmd = client.slashCommands.get('ranking-compras');
            if (!rankingCmd) {
                return interaction.reply({ content: `${Emojis.get('negative') || ''} Comando de ranking nao carregado.`, ephemeral: true });
            }
            return rankingCmd.run(client, interaction);
        }
    }
};
