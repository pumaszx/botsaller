const { PermissionFlagsBits } = require("discord.js");
const { configuracao, EmojisHelper } = require("../../DataBaseJson");
const { res } = require("../../res");
const MensagensBot = require("../../Functions/MensagensBot");

const E = (n) => { const v = EmojisHelper.get(n); return (v && v.trim()) ? v : ''; };

module.exports = {
    name: 'unmute',
    type: 1,
    description: 'Remove o silenciamento de um usuario.',
    defaultMemberPermissions: PermissionFlagsBits.ModerateMembers,
    options: [
        { type: 6, name: 'usuario', description: 'Usuario a dessilenciar.', required: true },
        { type: 3, name: 'motivo', description: 'Motivo.', required: false }
    ],
    run: async (client, interaction) => {
        const target = interaction.options.getUser('usuario');
        const reason = interaction.options.getString('motivo') || 'Silenciamento removido';

        try {
            const member = await interaction.guild.members.fetch(target.id).catch(() => null);
            if (!member) return interaction.reply(res.main({ type: 10, content: `${E('negative')} Usuario nao encontrado.` }).with({ flags: [64] }));
            if (!member.isCommunicationDisabled()) {
                return interaction.reply(res.main({ type: 10, content: `${E('negative')} Este usuario nao esta silenciado.` }).with({ flags: [64] }));
            }

            await member.timeout(null, reason);

            try { await MensagensBot.enviarDM(target, 'mod_unmute_dm', { ...MensagensBot.varsBase({ guild: interaction.guild, user: target }), motivo: reason, moderador: interaction.user.username, ...{} }); } catch {}

            const logCanalId = configuracao.get('moderacao.logCanal');
            if (logCanalId) {
                try {
                    const ch = await interaction.client.channels.fetch(logCanalId);
                    if (ch) await ch.send(res.main(
                        { type: 10, content: `-# Moderacao > Unmute` },
                        { type: 14 },
                        { type: 10, content: `### ${E('checker') || ''} Silenciamento Removido\n> **Usuario:** ${target.tag}\n> **Moderador:** ${interaction.user.tag}\n> **Motivo:** ${reason}` }
                    ));
                } catch {}
            }

            interaction.reply(res.main(
                { type: 10, content: `${E('checker') || ''} Silenciamento de **${target.tag}** removido.` }
            ).with({ flags: [64] }));
        } catch (e) {
            interaction.reply(res.main({ type: 10, content: `${E('negative')} Erro: \`${e.message}\`` }).with({ flags: [64] }));
        }
    }
};
