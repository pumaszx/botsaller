// Inicia o agendador da recuperacao de carrinhos da IA do Carrinho.
const IACarrinho = require("../../Functions/IACarrinho");

module.exports = {
    name: 'ready',
    once: true,

    run: async (client) => {
        try {
            IACarrinho.iniciarAgendador(client);
        } catch (e) {
            console.error('[IACarrinho] Erro ao iniciar agendador:', e.message);
        }
    }
};
