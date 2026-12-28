// Protecoes do servidor: ver Functions/Protecoes.js
const Protecoes = require("../../Functions/Protecoes");

module.exports = {
    name: "roleCreate",
    run: async (arg) => {
        try { await Protecoes.onRoleCreate(arg); } catch (e) { console.error("[Protecoes] roleCreate:", e && e.message); }
    },
};
