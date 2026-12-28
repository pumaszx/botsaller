// Invite Tracker: quem sai deixa de contar como convite valido de quem o convidou.
const IT = require("../../Functions/InviteTracker");

module.exports = {
    name: "guildMemberRemove",
    run: async (member) => {
        try { IT.aoSair(member); } catch (e) { console.error("[InviteTracker] saida:", e && e.message); }
    },
};
