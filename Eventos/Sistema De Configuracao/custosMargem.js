// Custos e Margem: roteia botoes, selects e modals do sistema (ids "custo_*"
// e a opcao "painelcustos" do menu Extras do /panel).
const { HandleCustos } = require("../../Functions/CustosMargem");

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        const cid = interaction.customId;
        if (typeof cid !== "string") return;
        if (cid !== "painelcustos" && !cid.startsWith("custo_")) return;

        try {
            await HandleCustos(interaction, client);
        } catch (err) {
            console.error("[CustosMargem] Erro:", err);
            try {
                const msg = { content: "Ocorreu um erro ao processar o Custos e Margem.", flags: [64] };
                if (interaction.deferred || interaction.replied) await interaction.followUp(msg);
                else await interaction.reply(msg);
            } catch {}
        }
    },
};
