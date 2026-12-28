// Tools da Conta (Extras do /panel): roteia botões, selects e modals com ids "tools_*"
// e a opção "paineltoolsconta" do menu Extras.
const { rotear, ehDoTools } = require("../../Functions/Tools/handlers");
const { isStaff } = require("../../Functions/Tools/acesso");

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        if (!ehDoTools(interaction.customId)) return;
        // Ignora o re-emit do painelMenu (já checou permissão) apenas na entrada; as demais sempre checam.
        if (!isStaff(interaction.user.id)) {
            return interaction.reply({ content: "Você não possui permissão para usar isso.", flags: [64] }).catch(() => {});
        }

        try {
            await rotear(client, interaction);
        } catch (err) {
            // Nunca loga o conteúdo da interação: ela pode conter o token da conta.
            console.error("[ToolsConta] Erro:", err && err.message);
            try {
                const msg = { content: "Ocorreu um erro interno no Tools.", flags: [64] };
                if (interaction.deferred || interaction.replied) await interaction.followUp(msg);
                else if (!interaction.isModalSubmit()) await interaction.reply(msg);
            } catch {}
        }
    },
};
