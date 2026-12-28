// Protecoes do servidor: ver Functions/Protecoes.js
const Protecoes = require("../../Functions/Protecoes");

module.exports = {
    name: "roleDelete",
    run: async (arg) => {
        try { await Protecoes.onRoleDelete(arg); } catch (e) { console.error("[Protecoes] roleDelete:", e && e.message); }
    },
};
