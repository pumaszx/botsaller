// Protecoes do servidor: ver Functions/Protecoes.js
const Protecoes = require("../../Functions/Protecoes");

module.exports = {
    name: "guildMemberRemove",
    run: async (arg) => {
        try { await Protecoes.onMemberRemove(arg); } catch (e) { console.error("[Protecoes] guildMemberRemove:", e && e.message); }
    },
};
