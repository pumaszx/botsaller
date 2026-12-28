// Protecoes do servidor: ver Functions/Protecoes.js
const Protecoes = require("../../Functions/Protecoes");

module.exports = {
    name: "channelDelete",
    run: async (arg) => {
        try { await Protecoes.onChannelDelete(arg); } catch (e) { console.error("[Protecoes] channelDelete:", e && e.message); }
    },
};
