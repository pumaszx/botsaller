// Interacoes do /anuncios (painel, formularios, previa e botoes dos anuncios enviados): customId "anun:...".
const { handle } = require("../../Functions/Anuncios");

module.exports = {
    name: "interactionCreate",
    run: async (interaction, client) => {
        try {
            const id = interaction.customId;
            if (typeof id !== "string" || !id.startsWith("anun:")) return;
            await handle(interaction, client);
        } catch (e) {
            console.error("[Anuncios] evento:", e && e.message);
        }
    },
};
