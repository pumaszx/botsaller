// Sorteios: ao ligar o bot, retoma o relogio dos sorteios que ainda estavam ativos (sem isso, depois de um reinicio eles nunca terminavam).
const { restaurarSorteios } = require("../../Functions/PainelSorteios.js");

module.exports = {
    name: "ready",
    once: true,
    run: async (_clientPronto, client) => {
        try {
            const total = restaurarSorteios(client);
            if (total) console.log(`\x1b[36m[Sorteios]\x1b[35m ${total} sorteio(s) ativo(s) retomado(s).`);
        } catch (e) { console.error("[Sorteios] restaurar:", e && e.message); }
    },
};
