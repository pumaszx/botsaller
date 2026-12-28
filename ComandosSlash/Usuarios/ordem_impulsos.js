const { ApplicationCommandType, ApplicationCommandOptionType } = require("discord.js");
const { consultarOrdem } = require("../../Functions/SistemaImpulsos");

module.exports = {
    name: "ordem_impulsos",
    description: "[🚀 | Publico] Veja as informações de uma ordem de impulsos sua",
    type: ApplicationCommandType.ChatInput,
    options: [
        {
            name: "codigo",
            description: "ID da ordem",
            type: ApplicationCommandOptionType.String,
            required: true,
        },
    ],

    run: async (client, interaction) => {
        await consultarOrdem(interaction, interaction.options.getString("codigo"));
    },
};
