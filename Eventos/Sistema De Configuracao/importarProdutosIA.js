const { ehImportador, handleImportador } = require("../../Functions/ImportarProdutosIA");

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        try {
            if (!ehImportador(interaction)) return;
            await handleImportador(interaction, client);
        } catch (e) {
            console.error("[ImportarProdutosIA]", e);
            const payload = { content: "Ocorreu um erro ao importar produtos. Tente novamente.", ephemeral: true };
            try {
                if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
                else await interaction.reply(payload);
            } catch {}
        }
    }
};
