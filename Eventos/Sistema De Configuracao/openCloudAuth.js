const OpenCloudAuth = require("../../Functions/OpenCloudAuth");

// Roteia os botoes/modais "oc_*" do menu Flux Cloud > Auth (URL, tutorial do Discord Developer etc.)
module.exports = {
    name: "interactionCreate",

    async run(interaction, client) {
        const cid = interaction.customId;
        if (typeof cid !== "string" || !cid.startsWith("oc_")) return;
        try {
            await OpenCloudAuth.handle(interaction, client);
        } catch (err) {
            console.error("[OpenCloud] Erro:", err);
            const payload = { content: "Ocorreu um erro ao abrir esta página do Flux Cloud.", flags: [64] };
            try {
                if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
                else await interaction.reply(payload);
            } catch { /* interacao expirada */ }
        }
    }
};
