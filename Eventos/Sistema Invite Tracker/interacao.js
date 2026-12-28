// Invite Tracker: painel (/panel > Acoes Automaticas > Invite Tracker), formularios, botoes das mensagens, lista e ranking.
// Todos os customIds do sistema comecam com "invt:".
const { handle } = require("../../Functions/InviteTracker");

module.exports = {
    name: "interactionCreate",
    run: async (interaction, client) => {
        try {
            const id = interaction.customId;
            if (typeof id !== "string" || !id.startsWith("invt:")) return;
            await handle(interaction, client);
        } catch (e) {
            console.error("[InviteTracker] evento:", e && e.message);
        }
    },
};
