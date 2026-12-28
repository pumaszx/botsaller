// Protecoes do servidor: ver Functions/Protecoes.js
const Protecoes = require("../../Functions/Protecoes");

module.exports = {
    name: "guildMemberAdd",
    run: async (arg) => {
        try { await Protecoes.onMemberAdd(arg); } catch (e) { console.error("[Protecoes] guildMemberAdd:", e && e.message); }
    },
};
