const { tickets } = require("../../DataBaseJson");
const { PaginaGerenciarPainel } = require("../../Functions/PainelTickets");
const emojis = require("../../DataBaseJson/emojis.json");

const Emojis = { get: (name) => emojis[name] || "" };

// /panel > Ticket > (ticket criado) > "Motivo ao Fechar"
// Liga/desliga o pedido de motivo quando a equipe fecha um ticket deste painel.
// Ligado (padrao): a equipe preenche o motivo (opcional) ao fechar; ele vai no log e na DM do cliente.
// Desligado: o ticket fecha direto, sem pedir motivo.
module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        try {
            if (!interaction.isStringSelectMenu() || interaction.customId !== "ticket_acoes_select") return;
            const valor = interaction.values[0] || "";
            if (!valor.startsWith("motivo_")) return;

            const painelId = valor.slice("motivo_".length);
            const painel = tickets.get(`tickets.paineis.${painelId}`);
            if (!painel) {
                return interaction.reply({ content: `${Emojis.get("negative")} | Painel nao encontrado!`, ephemeral: true });
            }

            // se estava desligado (false) liga; caso contrario desliga
            tickets.set(`tickets.paineis.${painelId}.motivoFechar`, painel.motivoFechar === false);
            await PaginaGerenciarPainel(interaction, painelId);
        } catch (error) {
            console.error("[TicketMotivo] Erro:", error);
        }
    }
};
