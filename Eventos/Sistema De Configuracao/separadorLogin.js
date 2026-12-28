// Separador de Login: roteia botoes, selects e modals do sistema (ids "seplog_*"
// e a opcao "painelseparadorlogin" do menu Extras do /panel).
const { HandleSeparador } = require("../../Functions/SeparadorLogin");

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        const cid = interaction.customId;
        if (typeof cid !== "string") return;
        if (cid !== "painelseparadorlogin" && !cid.startsWith("seplog_")) return;

        try {
            await HandleSeparador(interaction, client);
        } catch (err) {
            console.error("[SeparadorLogin] Erro:", err);
            try {
                const msg = { content: "Ocorreu um erro ao processar o Separador de Login.", flags: [64] };
                if (interaction.deferred || interaction.replied) await interaction.followUp(msg);
                else await interaction.reply(msg);
            } catch {}
        }
    },
};
