const CanaisEstatisticas = require("../../Functions/CanaisEstatisticas");

// Roteia todas as interacoes do painel Canais de Estatisticas (customId "cest_...")
module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {
        const cid = interaction.customId;
        if (!cid || typeof cid !== 'string' || !cid.startsWith('cest_')) return;

        try {
            await CanaisEstatisticas.handle(interaction, client);
        } catch (e) {
            console.error('[Canais Estatisticas] Erro na interacao:', e);
            try {
                const payload = { content: 'Ocorreu um erro ao processar essa acao.', flags: [64] };
                if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
                else await interaction.reply(payload);
            } catch {}
        }
    }
};
