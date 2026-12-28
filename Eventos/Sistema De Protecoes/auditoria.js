// Anti-Nuke em TEMPO REAL: o Discord entrega cada entrada do registro de auditoria assim que acontece.
// Exige a intent GuildModeration (index.js) e a permissao "Ver registro de auditoria" no bot. Ver Functions/Protecoes.js
const Protecoes = require("../../Functions/Protecoes");

module.exports = {
    name: "guildAuditLogEntryCreate",
    run: async (entry, guild) => {
        try { await Protecoes.onAuditEntry(entry, guild); } catch (e) { console.error("[Protecoes] guildAuditLogEntryCreate:", e && e.message); }
    },
};
