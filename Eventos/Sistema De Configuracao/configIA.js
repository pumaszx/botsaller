const { InteractionType } = require("discord.js");
const {
    painelIA,
    modalConfigCanal,
    modalConfigAPIKey,
    modalConfigPrompt,
    handleModalCanal,
    handleModalAPIKey,
    handleProvedor,
    handleModalPrompt,
    selecionarPartePrompt,
    limparPartesExtras,
    handleLimparHistorico,
    iaConfig
} = require("../../Functions/SistemaIA");
const IA = require("../../Functions/IAProvider");
const emojisDb = require("../../DataBaseJson/emojis.json");
const Emojis = { get: (name) => emojisDb[name] || "" };

module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {

        if (interaction.type === InteractionType.ModalSubmit) {
            if (interaction.customId === 'ia_modal_apikey') return handleModalAPIKey(interaction, 'groq');
            if (interaction.customId === 'ia_modal_apikey_gpt') return handleModalAPIKey(interaction, 'openai');
            if (interaction.customId === 'ia_modal_prompt' || /^ia_modal_prompt_\d+$/.test(interaction.customId)) return handleModalPrompt(interaction);
        }

        if (interaction.isChannelSelectMenu() && interaction.customId === 'ia_select_canal') {
            return handleModalCanal(interaction);
        }

        if (interaction.isStringSelectMenu()) {
            if (interaction.customId === 'ia_provedor_select') return handleProvedor(interaction);
            if (interaction.customId === 'ia_prompt_parte_select') return selecionarPartePrompt(interaction);
            if (interaction.customId === 'ia_status_select') {
                const value = interaction.values[0];
                if (value === 'ativar_ia') {
                    if (!(IA.temKey('groq') || IA.temKey('openai'))) return interaction.reply({ content: `${Emojis.get('negative')||''} | Configure a API Key antes de ativar o sistema!`, ephemeral: true });
                    if (!iaConfig.get('canal')) return interaction.reply({ content: `${Emojis.get('negative')||''} | Configure o canal antes de ativar o sistema!`, ephemeral: true });
                    iaConfig.set('status', true);
                    await painelIA(interaction);
                    return interaction.followUp({ content: `${Emojis.get('checker')||''} | Sistema de IA ativado!`, ephemeral: true });
                } else {
                    iaConfig.set('status', false);
                    await painelIA(interaction);
                    return interaction.followUp({ content: `${Emojis.get('checker')||''} | Sistema de IA desativado!`, ephemeral: true });
                }
            }
        }

        if (interaction.isButton()) {
            if (interaction.customId === 'ia_config_canal') return modalConfigCanal(interaction);
            if (interaction.customId === 'ia_config_apikey') return modalConfigAPIKey(interaction, 'groq');
            if (interaction.customId === 'ia_config_apikey_gpt') return modalConfigAPIKey(interaction, 'openai');
            if (interaction.customId === 'ia_config_prompt') return modalConfigPrompt(interaction);
            if (interaction.customId === 'ia_prompt_limpar_extras') return limparPartesExtras(interaction);
            if (interaction.customId === 'ia_limpar_historico') return handleLimparHistorico(interaction);
        }
    }
};
