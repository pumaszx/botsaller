// Invite Tracker: descobre qual convite foi usado, conta para quem convidou e envia as mensagens de entrada.
const IT = require("../../Functions/InviteTracker");

module.exports = {
    name: "guildMemberAdd",
    run: async (member, client) => {
        try { await IT.aoEntrar(member, client); } catch (e) { console.error("[InviteTracker] entrada:", e && e.message); }
    },
};
