const { InteractionType } = require("discord.js");
const {
    modalEditarMensagem,
    handleModalMensagem,
    handleEstiloSelect,
    painelLogPublico,
} = require("../../Functions/LogCompraPublico");
const { ConfiguracoesGeraisVendas } = require("../../Functions/Painel");

module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {

        if (interaction.type === InteractionType.ModalSubmit) {
            if (interaction.customId === 'logpublico_modal_mensagem') return handleModalMensagem(interaction);
        }

        if (interaction.isStringSelectMenu()) {
            if (interaction.customId === 'logpublico_estilo_select') return handleEstiloSelect(interaction);
            if (interaction.customId === 'configgeral_vendas_menu') {
                const valor = interaction.values[0];
                if (valor === 'configgeral_banner_sistema') return painelLogPublico(interaction);
            }
        }

        if (interaction.isButton()) {
            if (interaction.customId === 'voltar_configgeral_vendas') return ConfiguracoesGeraisVendas(interaction, client);
            if (interaction.customId === 'logpublico_editar_mensagem') return modalEditarMensagem(interaction);
        }
    }
};
