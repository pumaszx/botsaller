// Invite Tracker: ao ligar o bot, tira a foto dos convites, retoma as mensagens que ainda precisam ser apagadas e confere quem saiu enquanto estava offline.
const IT = require("../../Functions/InviteTracker");

module.exports = {
    name: "ready",
    once: true,
    run: async (_clientPronto, client) => {
        try { await IT.iniciar(client); } catch (e) { console.error("[InviteTracker] iniciar:", e && e.message); }
    },
};
