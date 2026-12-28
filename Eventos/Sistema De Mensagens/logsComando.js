// ─────────────────────────────────────────────────────────────────────────────
// Comando de prefixo:  !logs @usuario   (ou !logs <id do usuário>)
// Só administradores e suporte (cargos configurados em /panel > Cargos e Canais).
// Quem não tem permissão é ignorado em silêncio.
// ─────────────────────────────────────────────────────────────────────────────
const { isStaff } = require("../../Functions/TicketFechar");
const { montarTela } = require("../../Functions/LogsUsuario");
const { EmojisHelper } = require("../../DataBaseJson");

const E = (n) => { try { const v = EmojisHelper.get(n); return v && String(v).trim() ? `${String(v).trim()} | ` : ""; } catch { return ""; } };

module.exports = {
    name: "messageCreate",

    run: async (message, client) => {
        try {
            if (!message.guild || message.author.bot) return;
            const [cmd, ...args] = message.content.trim().split(/\s+/);
            if (!cmd || cmd.toLowerCase() !== "!logs") return;

            const membro = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
            if (!isStaff(membro)) return;

            // alvo: menção ou ID
            const idTexto = (args[0] || "").match(/\d{15,25}/)?.[0];
            const alvo = message.mentions.users.first() || (idTexto ? await client.users.fetch(idTexto).catch(() => null) : null);
            if (!alvo) {
                return message.reply({ content: `${E("negative")}Use: \`!logs @usuario\``, allowedMentions: { parse: [] } }).catch(() => {});
            }

            await message.reply(montarTela({ autorId: message.author.id, alvo, guild: message.guild, visao: null }));
        } catch (e) {
            console.error("[Logs] Erro no comando !logs:", e);
            message.reply({ content: `${E("negative")}Não foi possível abrir os logs agora.`, allowedMentions: { parse: [] } }).catch(() => {});
        }
    },
};
