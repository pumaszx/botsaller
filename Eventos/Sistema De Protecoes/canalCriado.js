// Protecoes do servidor: ver Functions/Protecoes.js
const Protecoes = require("../../Functions/Protecoes");

module.exports = {
    name: "channelCreate",
    run: async (arg) => {
        try { await Protecoes.onChannelCreate(arg); } catch (e) { console.error("[Protecoes] channelCreate:", e && e.message); }
    },
};
