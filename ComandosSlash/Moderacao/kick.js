const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { configuracao, SystemMod, EmojisHelper } = require("../../DataBaseJson");
const { res } = require("../../res");
const MensagensBot = require("../../Functions/MensagensBot");

const E = (n) => { const v = EmojisHelper.get(n); return (v && v.trim()) ? v : ''; };

async function sendLog(client, logCanalId, containerContent) {
    if (!logCanalId) return;
    try { const ch = await client.channels.fetch(logCanalId); if (ch) await ch.send(containerContent); } catch {}
}

module.exports = {
    name: 'kick',
    type: 1,
    description: 'Expulsa um usuario do servidor.',
    defaultMemberPermissions: PermissionFlagsBits.KickMembers,
    options: [
        { type: 6, name: 'usuario', description: 'Usuario a ser expulso.', required: true },
        { type: 3, name: 'motivo', description: 'Motivo da expulsao.', required: false }
    ],
    run: async (client, interaction) => {
        const target = interaction.options.getUser('usuario');
        const reason = interaction.options.getString('motivo') || 'Nenhum motivo fornecido';

        if (target.id === interaction.user.id) {
            return interaction.reply(res.main({ type: 10, content: `${E('negative')} Voce nao pode se expulsar!` }).with({ flags: [64] }));
        }

        try {
            const member = await interaction.guild.members.fetch(target.id).catch(() => null);
            if (!member) return interaction.reply(res.main({ type: 10, content: `${E('negative')} Usuario nao encontrado no servidor.` }).with({ flags: [64] }));
            if (!member.kickable) return interaction.reply(res.main({ type: 10, content: `${E('negative')} Nao tenho permissao para expulsar este usuario.` }).with({ flags: [64] }));

            try { await MensagensBot.enviarDM(target, 'mod_kick_dm', { ...MensagensBot.varsBase({ guild: interaction.guild, user: target }), motivo: reason, moderador: interaction.user.username, ...{} }); } catch {}
            await member.kick(reason);

            const logCanalId = configuracao.get('moderacao.logCanal');
            const log = res.main(
                { type: 10, content: `-# Moderacao > Kick` },
                { type: 14 },
                { type: 10, content: `### ${E('negative') || ''} Usuario Expulso\n> **Usuario:** ${target.tag} (\`${target.id}\`)\n> **Motivo:** ${reason}\n> **Moderador:** ${interaction.user.tag}\n> **Quando:** <t:${Math.floor(Date.now()/1000)}:R>` }
            );
            await sendLog(client, logCanalId, log);

            interaction.reply(res.main(
                { type: 10, content: `${E('checker') || ''} **${target.tag}** foi expulso.\n-# Motivo: ${reason}` }
            ).with({ flags: [64] }));
        } catch (e) {
            interaction.reply(res.main({ type: 10, content: `${E('negative')} Erro ao expulsar: \`${e.message}\`` }).with({ flags: [64] }));
        }
    }
};
