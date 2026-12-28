// Painel de Protecoes (/panel > Servidor e Sistemas > Protecoes): customId "painelprotecoes" e "prot:...".
const { handle } = require("../../Functions/Protecoes");

module.exports = {
    name: "interactionCreate",
    run: async (interaction, client) => {
        try {
            const id = interaction.customId;
            if (typeof id !== "string" || (id !== "painelprotecoes" && !id.startsWith("prot:"))) return;
            await handle(interaction, client);
        } catch (e) {
            console.error("[Protecoes] evento:", e && e.message);
        }
    },
};
