const { ApplicationCommandType, ApplicationCommandOptionType } = require("discord.js");
const { comandoInvites } = require("../../Functions/InviteTracker");

// Mostra quantas pessoas a pessoa convidou para o servidor (validos, entradas, saidas, fake, bonus, posicao no ranking),
// com botoes para ver quem ela convidou e o ranking. Configuracao em /panel > Acoes Automaticas > Invite Tracker.
module.exports = {
    name: "invites",
    description: "[Publico] Veja quantas pessoas voce convidou para o servidor",
    type: ApplicationCommandType.ChatInput,
    options: [
        {
            name: "usuario",
            description: "Veja os convites de outra pessoa (padrao: voce)",
            type: ApplicationCommandOptionType.User,
            required: false,
        },
    ],

    run: async (client, interaction) => {
        await comandoInvites(interaction);
    },
};
