const { ApplicationCommandType } = require("discord.js");
const { isStaff, getTicketOwnerId, ehTicket } = require("../../Functions/TicketFechar");
const UI = require("../../Functions/TicketUI");

// Abre o Painel do Atendente (o mesmo do botao da mensagem de abertura) sem precisar subir o ticket.
// Os botoes do painel sao tratados pelo ticketPainelV2.js, entao tudo continua funcionando normalmente.
module.exports = {
    name: "painel-staff-ticket",
    description: "[🎫 | Ticket] Abre o painel do atendente (use dentro do ticket)",
    type: ApplicationCommandType.ChatInput,

    run: async (client, interaction) => {
        const canal = interaction.channel;

        if (!ehTicket(canal)) {
            return interaction.reply(UI.neg("Use este comando dentro de um ticket."));
        }

        if (!isStaff(interaction.member)) {
            return interaction.reply(UI.neg("Você não tem permissão para acessar o Painel do Atendente."));
        }

        const ownerId = getTicketOwnerId(canal);
        return interaction.reply(UI.painelAtendente({ channel: canal, ownerId }));
    },
};
