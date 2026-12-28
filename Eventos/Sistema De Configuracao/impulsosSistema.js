// Roteador do Sistema de Impulsos (painel admin em Extras, painel de resgate e modais).
const {
    painelImpulsos, modalConfig, modalCriarKey, modalRemoverKey, modalBoostAdmin, modalConsultarOrdem, modalResgate,
    handleModalConfig, handleModalCriarKey, handleModalRemoverKey, handleModalBoostAdmin, handleModalResgate,
    iniciarRestock, enviarPainelResgate, selecionarCanalPainel, consultarOrdem, ehAdmin, negarAdmin,
} = require("../../Functions/SistemaImpulsos");

// Botões/modais que exigem permissão de admin do bot.
const BOTOES_ADMIN = {
    painelimpulsos: (i) => painelImpulsos(i),
    imp_restock_1m: (i) => iniciarRestock(i, "1m"),
    imp_restock_3m: (i) => iniciarRestock(i, "3m"),
    imp_criar_key: (i) => modalCriarKey(i),
    imp_remover_key: (i) => modalRemoverKey(i),
    imp_boost_admin: (i) => modalBoostAdmin(i),
    imp_enviar_painel: (i) => selecionarCanalPainel(i),
    imp_consultar_ordem: (i) => modalConsultarOrdem(i),
    imp_config: (i) => modalConfig(i),
};

const MODAIS_ADMIN = {
    imp_modal_config: handleModalConfig,
    imp_modal_criar_key: handleModalCriarKey,
    imp_modal_remover_key: handleModalRemoverKey,
    imp_modal_boost_admin: handleModalBoostAdmin,
    imp_modal_ordem: (i) => consultarOrdem(i, i.fields.getTextInputValue("codigo")),
};

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        try {
            const cid = interaction.customId;
            if (!cid) return;

            if (interaction.isButton()) {
                if (cid === "imp_resgatar") return modalResgate(interaction); // público
                const acao = BOTOES_ADMIN[cid];
                if (!acao) return;
                if (!(await ehAdmin(interaction))) return negarAdmin(interaction);
                return acao(interaction);
            }

            if (interaction.isChannelSelectMenu?.() && cid === "imp_sel_canal_painel") {
                return enviarPainelResgate(interaction, client, interaction.values[0]);
            }

            if (interaction.isModalSubmit()) {
                if (cid === "imp_modal_resgate") return handleModalResgate(interaction, client); // público
                const acao = MODAIS_ADMIN[cid];
                if (acao) return acao(interaction, client);
            }
        } catch (e) {
            console.error("[Impulsos] Erro no roteador:", e);
            const msg = { content: "Ocorreu um erro no sistema de impulsos.", ephemeral: true };
            try {
                if (interaction.deferred || interaction.replied) await interaction.followUp(msg);
                else await interaction.reply(msg);
            } catch {}
        }
    },
};
