const { ApplicationCommandType, ApplicationCommandOptionType } = require("discord.js");
const { Emojis } = require("../../DataBaseJson");
const { fecharTicket, isStaff, getTicketOwnerId, ehTicket, motivoAtivo } = require("../../Functions/TicketFechar");

module.exports = {
    name: "fechar_ticket",
    description: "[🎫 | Ticket] Fecha o ticket atual (use dentro do ticket)",
    type: ApplicationCommandType.ChatInput,
    options: [
        {
            name: "motivo",
            description: "Motivo do fechamento (opcional)",
            type: ApplicationCommandOptionType.String,
            required: false,
            maxLength: 500,
        },
    ],

    run: async (client, interaction) => {
        const neg = Emojis.get("negative") || "";
        const canal = interaction.channel;

        if (!ehTicket(canal)) {
            return interaction.reply({ content: `${neg} | Use este comando dentro de um ticket.`, ephemeral: true });
        }

        const staff = isStaff(interaction.member);
        const dono = interaction.user.id === getTicketOwnerId(canal);
        if (!staff && !dono) {
            return interaction.reply({ content: `${neg} | Apenas a equipe ou quem abriu o ticket pode fecha-lo.`, ephemeral: true });
        }

        // Sistema de motivo (/panel > Ticket > ticket > Motivo ao Fechar)
        const motivoInformado = (interaction.options.getString("motivo") || "").trim();
        const motivoLigado = motivoAtivo(canal);
        let motivo;
        if (!staff && dono) motivo = "Encerrado pelo proprio cliente.";
        else if (motivoLigado && motivoInformado) motivo = motivoInformado;

        await interaction.deferReply({ ephemeral: true });
        const resultado = await fecharTicket(interaction, { motivo });

        if (resultado && resultado.ok) {
            const aviso = motivoInformado && !motivoLigado && staff
                ? "\n-# O sistema de motivo esta desativado neste ticket, entao o motivo foi ignorado."
                : "";
            await interaction.editReply({ content: `${Emojis.get("checker") || ""} | Ticket fechado.${aviso}` }).catch(() => {});
        }
    },
};
