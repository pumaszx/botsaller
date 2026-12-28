// Invite Tracker: convite apagado (ou de uso unico, apagado ao ser usado).
const IT = require("../../Functions/InviteTracker");

module.exports = {
    name: "inviteDelete",
    run: async (invite) => {
        try { IT.aoApagarConvite(invite); } catch (e) { console.error("[InviteTracker] inviteDelete:", e && e.message); }
    },
};
