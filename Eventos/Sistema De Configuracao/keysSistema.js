// Roteador do Sistema de Keys (painel admin, painel de resgate, copiar produto e Mensagem de Key).
const { Tratar } = require("../../Functions/SistemaKeys");

module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {
        try {
            if (!interaction.customId) return;
            await Tratar(interaction, client);
        } catch (e) {
            console.error('[Keys] Erro no roteador:', e);
        }
    }
};
