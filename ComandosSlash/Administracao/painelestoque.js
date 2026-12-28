const { ApplicationCommandType } = require("discord.js");
const UI = require("../../Functions/ComandosUI");
const { PainelSolicitarStock } = require("../../Functions/PainelSolicitarStock");

module.exports = {
    name: "painelestoque",
    description: "[📦 | Estoque] Configura e publica o painel de solicitação de estoque.",
    type: ApplicationCommandType.ChatInput,
    run: async (client, interaction) => {
        if (!await UI.temPermissao(client, interaction)) {
            return interaction.reply(UI.efemera(UI.aviso("erro", "Sem permissão", "Você não possui permissão para usar esse comando.")));
        }
        return PainelSolicitarStock(interaction, client);
    }
};
