// Sistema 2FA: roteia botoes, selects e modals do sistema (ids "twofa_*"
// e a opcao "painelsistema2fa" do menu Extras do /panel).
const { HandleSistema2FA } = require("../../Functions/Sistema2FA");

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        const cid = interaction.customId;
        if (typeof cid !== "string") return;
        if (cid !== "painelsistema2fa" && !cid.startsWith("twofa_")) return;

        try {
            await HandleSistema2FA(interaction, client);
        } catch (err) {
            // Nunca loga o conteudo da interacao: ela pode conter a chave 2FA do membro.
            console.error("[Sistema2FA] Erro:", err && err.message);
            try {
                const msg = { content: "Ocorreu um erro ao processar o Sistema 2FA.", flags: [64] };
                if (interaction.deferred || interaction.replied) await interaction.followUp(msg);
                else await interaction.reply(msg);
            } catch {}
        }
    },
};
