// Cliques do !logs: select de visão (compras / tickets) e select de transcript.
// Só quem executou o comando, e que ainda é administrador/suporte, pode usar.
const { MessageFlags } = require("discord.js");
const { isStaff } = require("../../Functions/TicketFechar");
const { montarTela, enviarTranscript, ID_MENU, ID_TICKET } = require("../../Functions/LogsUsuario");
const { EmojisHelper } = require("../../DataBaseJson");

const E = (n) => { try { const v = EmojisHelper.get(n); return v && String(v).trim() ? `${String(v).trim()} | ` : ""; } catch { return ""; } };
const negar = (interaction, texto) => interaction.reply({ content: `${E("negative")}${texto}`, flags: MessageFlags.Ephemeral });

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        try {
            if (!interaction.isStringSelectMenu()) return;
            const [tipo, autorId, alvoId] = String(interaction.customId).split(":");
            if (tipo !== ID_MENU && tipo !== ID_TICKET) return;

            if (!isStaff(interaction.member)) return await negar(interaction, "Você não tem permissão para fazer isso!");
            if (interaction.user.id !== autorId) return await negar(interaction, "Apenas quem executou o comando pode usar este menu. Use `!logs @usuario` você mesmo.");

            if (tipo === ID_TICKET) return await enviarTranscript(interaction, alvoId, interaction.values[0]);

            const alvo = await client.users.fetch(alvoId).catch(() => null);
            if (!alvo) return await negar(interaction, "Não encontrei esse usuário.");
            await interaction.update(montarTela({ autorId, alvo, guild: interaction.guild, visao: interaction.values[0] }));
        } catch (e) {
            console.error("[Logs] Erro na interação:", e);
            const payload = { content: `${E("negative")}Ocorreu um erro ao abrir os logs.`, flags: MessageFlags.Ephemeral };
            try {
                if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
                else await interaction.reply(payload);
            } catch {}
        }
    },
};
