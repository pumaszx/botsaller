const { InteractionType } = require("discord.js");
const { Painel } = require("../../Functions/Painel");
const { painelGiftCard } = require("../../Functions/GiftCard");
const { painelIA } = require("../../Functions/SistemaIA");
const { painelStockAuto } = require("../../Functions/StockAutoNotify");
const { painelGamepassJogos } = require("../../Functions/GamepassProdutos");
const { painelFeedbackMonitor } = require("../../Functions/FeedbackMonitor");
const { PainelModeracao, ModConfigLogCanal, ModConfigReportCanal, ModConfigCargo, ModToggle, HandleModSelect } = require("../../Functions/ModeracaoPanel");
const { PainelVerificacao, HandleVerifButtons, HandleVerifSelect, HandleVerifModal } = require("../../Functions/VerificacaoSystem");
const { PainelFormulario, HandleFormularioButtons, HandleFormularioSelect, HandleFormularioModal } = require("../../Functions/FormularioSystem");
const { PainelWarnThresholds, ModalAddThreshold, HandleAddThresholdModal, HandleRemoveThreshold, HandleSelectRemoveThreshold } = require("../../Functions/WarnThresholds");

module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {
        const cid = interaction.customId;

        // ── Buttons ──────────────────────────────────────────────────────────
        if (interaction.isButton()) {
            // Sistemas antigos
            if (cid === 'painelgiftcard') return painelGiftCard(interaction);
            if (cid === 'painelistema') return painelIA(interaction);
            if (cid === 'painelstockauto') return painelStockAuto(interaction);
            if (cid === 'painelgamepassjogos') return painelGamepassJogos(interaction);
            if (cid === 'painel_feedback_monitor') return painelFeedbackMonitor(interaction);

            // "Voltar" das telas de Moderacao e Verificacao Captcha: leva ao painel principal.
            // Antes o id "voltarconfigs" nao tinha nenhum handler e o botao nao fazia nada.
            if (cid === 'voltarconfigs') {
                try { return await Painel(interaction, client); }
                catch (err) {
                    console.error('[Painel] Erro ao voltar ao painel principal:', err);
                    if (!interaction.replied && !interaction.deferred) await interaction.reply({ content: 'Ocorreu um erro ao voltar ao painel.', flags: [64] }).catch(() => {});
                    return;
                }
            }

            // Moderacao
            if (cid === 'painelmoderation' || cid === 'sistemamoderacao') return PainelModeracao(interaction, client);
            if (cid === 'mod_config_logcanal') return ModConfigLogCanal(interaction);
            if (cid === 'mod_config_reportcanal') return ModConfigReportCanal(interaction);
            if (cid === 'mod_config_cargo') return ModConfigCargo(interaction);
            if (cid === 'mod_toggle') return ModToggle(interaction, client);
            if (cid === 'mod_voltar_painel') return PainelModeracao(interaction, client);

            // Warn Thresholds (punicoes automaticas por warns)
            if (cid === 'mod_warn_thresholds') return PainelWarnThresholds(interaction, client);
            if (cid === 'warnth_add') return ModalAddThreshold(interaction);
            if (cid === 'warnth_remove') return HandleRemoveThreshold(interaction, client);
            if (cid === 'warnth_cancelremove') return PainelWarnThresholds(interaction, client);

            // Verificacao
            if (cid === 'painelverificacao') return PainelVerificacao(interaction, client);
            if (cid.startsWith('verif_')) return HandleVerifButtons(interaction, client);

            // Formulario
            if (cid === 'painelformulario') return PainelFormulario(interaction, client);
            if (cid === 'formulario_iniciar') return HandleFormularioButtons(interaction, client);
            if (cid.startsWith('form_')) return HandleFormularioButtons(interaction, client);
        }

        // ── Select Menus ──────────────────────────────────────────────────────
        if (interaction.isAnySelectMenu()) {
            // Moderacao
            if (['mod_select_logcanal', 'mod_select_reportcanal', 'mod_select_cargo'].includes(cid)) {
                return HandleModSelect(interaction, client);
            }
            // Warn Thresholds
            if (cid === 'warnth_select_remove') return HandleSelectRemoveThreshold(interaction, client);
            // Verificacao
            if (cid.startsWith('verif_select_')) return HandleVerifSelect(interaction, client);
            // Formulario
            if (cid.startsWith('form_select_')) return HandleFormularioSelect(interaction, client);
        }

        // ── Modals ────────────────────────────────────────────────────────────
        if (interaction.isModalSubmit()) {
            // Warn Thresholds
            if (cid === 'warnth_modal_add') return HandleAddThresholdModal(interaction, client);
            // Verificacao
            if (cid === 'verif_modal_imagem') return HandleVerifModal(interaction, client);
            // Formulario
            if (cid === 'form_modal_addpergunta' || cid.startsWith('formulario_resposta_')) return HandleFormularioModal(interaction, client);
        }
    }
};
