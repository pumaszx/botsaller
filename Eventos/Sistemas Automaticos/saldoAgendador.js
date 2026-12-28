const SaldoSystem = require("../../Functions/SaldoSystem");

// Inicia a verificacao periodica dos depositos pendentes.
module.exports = {
    name: 'ready',
    once: true,

    run: async (client) => {
        try {
            SaldoSystem.iniciarAgendador(client);
        } catch (e) {
            console.error('[Saldo] Erro ao iniciar agendador:', e.message);
        }
    }
};
