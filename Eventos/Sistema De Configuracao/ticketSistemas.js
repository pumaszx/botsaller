// ─────────────────────────────────────────────────────────────────────────────
// TICKET > SISTEMAS DO TICKET
//   - abre a tela a partir do menu do painel do ticket (opção "Sistemas do Ticket")
//   - liga/desliga: Verificação Obrigatória, Motivo ao Abrir, Motivo ao Fechar
//   - define o limite de tickets abertos por pessoa (padrão 1)
//   - recebe o formulário do "Motivo ao Abrir" e continua a criação do ticket
//
// A tela e as regras ficam em Functions/TicketConfig.js.
// A Vera (IA) abre pelo botão vera_painel_<idDoPainel> (Eventos/Sistema De Configuracao/veraPainel.js).
// ─────────────────────────────────────────────────────────────────────────────
const TicketConfig = require("../../Functions/TicketConfig");
const { EmojisHelper } = require("../../DataBaseJson");

const E = (n) => { try { const v = EmojisHelper.get(n); return v && String(v).trim() ? String(v).trim() : ""; } catch { return ""; } };
const neg = (texto) => ({ content: `${E("negative")} | ${texto}`.replace(/^ \| /, ""), ephemeral: true });

async function mostrar(interaction, painelId, aviso) {
    const pagina = TicketConfig.paginaSistemas(painelId, aviso);
    if (!pagina) return interaction.reply(neg("Painel não encontrado!"));
    return interaction.update(pagina);
}

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        try {
            const id = interaction.customId;
            if (typeof id !== "string") return;

            // ---- abrir a tela pelo menu do painel de ticket ----
            if (interaction.isStringSelectMenu() && id === "ticket_acoes_select") {
                const valor = interaction.values[0] || "";
                if (!valor.startsWith("sistemas_")) return;
                return await mostrar(interaction, valor.slice("sistemas_".length));
            }

            // ---- voltar para a tela (vindo da Vera) ----
            if (interaction.isButton() && id.startsWith("ticket_sistemas_")) {
                return await mostrar(interaction, id.slice("ticket_sistemas_".length));
            }

            // ---- liga/desliga um sistema ----
            if (interaction.isButton() && id.startsWith("tksis:")) {
                const [, chave, ...resto] = id.split(":");
                const painelId = resto.join(":");
                const r = TicketConfig.alternar(painelId, chave);
                if (r.erro) return await interaction.reply(neg(r.erro));
                return await mostrar(interaction, painelId, `**${r.nome}** ${r.ligado ? "ativado" : "desativado"}.`);
            }

            // ---- limite de tickets por pessoa: abre o formulário ----
            if (interaction.isButton() && id.startsWith("tklimite:")) {
                const painelId = id.slice("tklimite:".length);
                return await interaction.showModal(TicketConfig.modalLimite(painelId));
            }

            // ---- limite de tickets por pessoa: salva o valor ----
            if (interaction.isModalSubmit() && id.startsWith("tklimite_modal::")) {
                const painelId = id.slice("tklimite_modal::".length);
                const r = TicketConfig.definirLimite(painelId, interaction.fields.getTextInputValue("limite"));
                if (r.erro) return await interaction.reply(neg(r.erro));
                return await mostrar(interaction, painelId, `Limite por pessoa definido para **${r.limite}** ticket${r.limite > 1 ? "s" : ""} aberto${r.limite > 1 ? "s" : ""} ao mesmo tempo.`);
            }

            // ---- formulário do Motivo ao Abrir: continua a criação do ticket ----
            if (interaction.isModalSubmit() && id.startsWith("tk_motivo_abrir::")) {
                const [, painelId, funcaoId] = id.split("::");
                const motivo = interaction.fields.getTextInputValue("motivo_abrir").trim();
                const { CreateTicket } = require("../../Functions/CreateTicket");
                await CreateTicket(interaction, painelId, funcaoId, { motivo }).catch((err) => {
                    console.error("[Ticket] Erro ao criar ticket (motivo ao abrir):", err);
                    const payload = neg(`Erro ao criar ticket: ${err.message}`);
                    if (interaction.deferred || interaction.replied) interaction.editReply({ content: payload.content }).catch(() => {});
                    else interaction.reply(payload).catch(() => {});
                });
            }
        } catch (error) {
            console.error("[TicketSistemas] Erro:", error);
            const payload = neg("Ocorreu um erro nessa ação.");
            try {
                if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
                else await interaction.reply(payload);
            } catch {}
        }
    },
};
