const { PermissionFlagsBits } = require("discord.js");
const { configuracao } = require("../../DataBaseJson");
const LS = require("../../Functions/LockSystem");

module.exports = {
    name: 'lock',
    type: 1,
    description: 'Bloqueia o envio de mensagens no canal.',
    defaultMemberPermissions: PermissionFlagsBits.ManageChannels,
    options: [
        { type: 7, name: 'canal', description: 'Canal para bloquear (padrao: canal atual).', required: false, channel_types: [0, 5] },
        { type: 3, name: 'motivo', description: 'Motivo do lock.', required: false }
    ],
    run: async (client, interaction) => {
        const channel = interaction.options.getChannel('canal') || interaction.channel;
        const reason = interaction.options.getString('motivo') || 'Sem motivo';

        if (!LS.checarPermissoesDoBot(channel)) {
            return interaction.reply(LS.erro(`Não tenho permissão de **Gerenciar Canais** em ${channel}.`));
        }
        if (LS.estaBloqueado(channel)) {
            return interaction.reply(LS.aviso(`O canal ${channel} já está **bloqueado**.`));
        }

        try {
            await interaction.deferReply({ flags: [64] });

            const { anterior } = await LS.bloquear(channel, { motivo: reason, autor: interaction.user.tag });
            const bloqueadoEm = Math.floor(Date.now() / 1000);

            let avisoEnvio = '';
            try {
                await channel.send(LS.montarMensagem({
                    tipo: 'lock', canal: channel, moderador: `${interaction.user}`,
                    motivo: reason, anterior, bloqueadoEm,
                }));
            } catch {
                avisoEnvio = '\n-# Não consegui enviar o aviso no canal (sem permissão de enviar mensagens nele).';
            }

            const logCanalId = configuracao.get('moderacao.logCanal');
            if (logCanalId) {
                try {
                    const ch = await client.channels.fetch(logCanalId);
                    if (ch) await ch.send(LS.montarLog({ tipo: 'lock', canal: channel, moderador: interaction.user.tag, motivo: reason }));
                } catch {}
            }

            await interaction.editReply(LS.paraEdicao(LS.ok(`Canal ${channel} bloqueado com sucesso.${avisoEnvio}`)));
        } catch (e) {
            const payload = LS.erro(`Erro ao bloquear: \`${e.message}\``);
            if (interaction.deferred || interaction.replied) interaction.editReply(LS.paraEdicao(payload)).catch(() => {});
            else interaction.reply(payload).catch(() => {});
        }
    }
};
