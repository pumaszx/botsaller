// Invite Tracker: mantem a foto dos convites em dia quando alguem cria um convite novo.
const IT = require("../../Functions/InviteTracker");

module.exports = {
    name: "inviteCreate",
    run: async (invite) => {
        try { IT.aoCriarConvite(invite); } catch (e) { console.error("[InviteTracker] inviteCreate:", e && e.message); }
    },
};
