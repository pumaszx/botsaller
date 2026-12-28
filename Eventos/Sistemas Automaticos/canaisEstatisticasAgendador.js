const CanaisEstatisticas = require("../../Functions/CanaisEstatisticas");

// Inicia o agendador que atualiza os nomes dos canais de estatisticas.
module.exports = {
    name: 'ready',
    once: true,

    run: async (client) => {
        try {
            CanaisEstatisticas.iniciarAgendador(client);
        } catch (e) {
            console.error('[Canais Estatisticas] Erro ao iniciar agendador:', e.message);
        }
    }
};
