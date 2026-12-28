// ─────────────────────────────────────────────────────────────────────────────
// TICKET > CATEGORIAS > EDITAR (nome, descricao e emoji)
//   botao   ticket_editfuncao_<painelId>      -> lista as categorias do painel
//   select  ticket_select_editfuncao          -> abre o formulario da categoria escolhida
//   modal   modal_editfuncao::<painel>::<cat> -> salva
//
// As telas ficam em Functions/TicketCategorias.js. Adicionar/Remover continuam em painel.js.
// ─────────────────────────────────────────────────────────────────────────────
const { PaginaEditarFuncao, ModalEditarFuncao, HandleEditarFuncao } = require("../../Functions/TicketCategorias");
const { EmojisHelper } = require("../../DataBaseJson");

const E = (n) => { try { const v = EmojisHelper.get(n); return v && String(v).trim() ? String(v).trim() : ""; } catch { return ""; } };
const neg = (texto) => ({ content: `${E("negative")} | ${texto}`.replace(/^ \| /, ""), ephemeral: true });

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        try {
            const id = interaction.customId;
            if (typeof id !== "string") return;

            if (interaction.isButton() && id.startsWith("ticket_editfuncao_")) {
                return await PaginaEditarFuncao(interaction, id.slice("ticket_editfuncao_".length));
            }

            if (interaction.isStringSelectMenu() && id === "ticket_select_editfuncao") {
                const [painelId, funcaoId] = String(interaction.values[0] || "").split("::");
                if (!painelId || !funcaoId) return await interaction.reply(neg("Categoria não encontrada!"));
                return await ModalEditarFuncao(interaction, painelId, funcaoId);
            }

            if (interaction.isModalSubmit() && id.startsWith("modal_editfuncao::")) {
                const [, painelId, funcaoId] = id.split("::");
                return await HandleEditarFuncao(interaction, painelId, funcaoId);
            }
        } catch (error) {
            console.error("[TicketCategorias] Erro:", error);
            const payload = neg("Ocorreu um erro nessa ação.");
            try {
                if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
                else await interaction.reply(payload);
            } catch {}
        }
    },
};
