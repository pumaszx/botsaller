// Protecoes do servidor: ver Functions/Protecoes.js
const Protecoes = require("../../Functions/Protecoes");

module.exports = {
    name: "messageCreate",
    run: async (arg) => {
        try { await Protecoes.onMessage(arg); } catch (e) { console.error("[Protecoes] messageCreate:", e && e.message); }
    },
};
