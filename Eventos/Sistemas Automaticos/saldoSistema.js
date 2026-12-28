const SaldoSystem = require("../../Functions/SaldoSystem");

// Roteia as interacoes do Sistema de Saldo (customId "saldo_...")
module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {
        const cid = interaction.customId;
        if (!cid || typeof cid !== 'string' || !cid.startsWith('saldo_')) return;

        try {
            await SaldoSystem.handle(interaction, client);
        } catch (e) {
            console.error('[Saldo] Erro na interacao:', e);
            try {
                const payload = { content: 'Ocorreu um erro ao processar essa acao.', flags: [64] };
                if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
                else await interaction.reply(payload);
            } catch {}
        }
    }
};
