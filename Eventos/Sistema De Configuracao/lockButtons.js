// Botoes das mensagens de lock/unlock ("Desbloquear canal" / "Bloquear canal").
// O estado vem no custom_id (veja Functions/LockSystem.js).
const { PermissionFlagsBits } = require("discord.js");
const { configuracao } = require("../../DataBaseJson");
const LS = require("../../Functions/LockSystem");

module.exports = {
    name: 'interactionCreate',

    async run(interaction, client) {
        if (!interaction.isButton() || !interaction.customId.startsWith(`${LS.PREFIXO}:`)) return;

        const [, acao, canalId, anterior, bloqueadoEm] = interaction.customId.split(':');

        // Quem clica precisa ter Gerenciar Canais
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
            return interaction.reply(LS.erro('Você precisa da permissão **Gerenciar Canais** para usar este botão.')).catch(() => {});
        }

        const canal = interaction.guild?.channels.cache.get(canalId)
            || await interaction.guild?.channels.fetch(canalId).catch(() => null);
        if (!canal) {
            return interaction.reply(LS.erro('Esse canal não existe mais.')).catch(() => {});
        }
        if (!LS.checarPermissoesDoBot(canal)) {
            return interaction.reply(LS.erro(`Não tenho permissão de **Gerenciar Canais** em ${canal}.`)).catch(() => {});
        }

        const bloquear = acao === 'lock';
        const motivo = 'Via botão';

        // Alguem ja mudou o estado antes deste clique
        if (bloquear && LS.estaBloqueado(canal)) {
            return interaction.reply(LS.aviso(`O canal ${canal} já está **bloqueado**.`)).catch(() => {});
        }
        if (!bloquear && !LS.estaBloqueado(canal)) {
            return interaction.reply(LS.aviso(`O canal ${canal} já está **desbloqueado**.`)).catch(() => {});
        }

        await interaction.deferUpdate().catch(() => {});

        try {
            let msg;
            if (bloquear) {
                const { anterior: prev } = await LS.bloquear(canal, { motivo, autor: interaction.user.tag });
                msg = LS.montarMensagem({
                    tipo: 'lock', canal, moderador: `${interaction.user}`, motivo,
                    anterior: prev, bloqueadoEm: Math.floor(Date.now() / 1000),
                });
            } else {
                await LS.desbloquear(canal, { anterior, motivo, autor: interaction.user.tag });
                msg = LS.montarMensagem({
                    tipo: 'unlock', canal, moderador: `${interaction.user}`, motivo, bloqueadoEm,
                });
            }

            // A mensagem do botao vira o novo estado (alterna entre lock e unlock)
            await interaction.editReply(msg);

            const logCanalId = configuracao.get('moderacao.logCanal');
            if (logCanalId) {
                try {
                    const ch = await client.channels.fetch(logCanalId);
                    if (ch) await ch.send(LS.montarLog({
                        tipo: bloquear ? 'lock' : 'unlock', canal, moderador: interaction.user.tag, motivo,
                    }));
                } catch {}
            }
        } catch (e) {
            console.error('[LockButtons] Erro:', e);
            interaction.followUp(LS.erro(`Erro: \`${e.message}\``)).catch(() => {});
        }
    }
};
