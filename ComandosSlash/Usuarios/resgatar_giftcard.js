const { ApplicationCommandType, ApplicationCommandOptionType } = require("discord.js");
const { resgatarGiftCard } = require("../../Functions/GiftCard");

module.exports = {
    name: "resgatar",
    description: "[🎁 | Publico] Resgate um gift card com seu codigo",
    type: ApplicationCommandType.ChatInput,
    options: [
        {
            name: "codigo",
            description: "Codigo do gift card",
            type: ApplicationCommandOptionType.String,
            required: true
        }
    ],

    run: async (client, interaction) => {
        const codigo = interaction.options.getString("codigo");
        await resgatarGiftCard(interaction, codigo);
    }
};
