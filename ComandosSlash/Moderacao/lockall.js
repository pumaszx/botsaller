const { PermissionFlagsBits, ChannelType } = require("discord.js");
const { configuracao } = require("../../DataBaseJson");
const LS = require("../../Functions/LockSystem");

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = {
    name: 'lockall',
    type: 1,
    description: 'Bloqueia o envio de mensagens em todos os canais de texto do servidor.',
    defaultMemberPermissions: PermissionFlagsBits.ManageChannels,
    options: [
        { type: 7, name: 'categoria', description: 'Bloquear apenas os canais desta categoria (padrao: servidor todo).', required: false, channel_types: [4] },
        { type: 3, name: 'motivo', description: 'Motivo do lock.', required: false },
        { type: 5, name: 'avisar', description: 'Enviar o aviso de bloqueio em cada canal (padrao: sim).', required: false }
    ],
    run: async (client, interaction) => {
        if (!interaction.guild) {
            return interaction.reply(LS.erro('Este comando só funciona dentro de um servidor.'));
        }
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
            return interaction.reply(LS.erro('Você precisa da permissão **Gerenciar Canais** para usar este comando.'));
        }

        const categoria = interaction.options.getChannel('categoria');
        const reason = interaction.options.getString('motivo') || 'Sem motivo';
        const avisar = interaction.options.getBoolean('avisar') ?? true;

        try {
            await interaction.deferReply({ flags: [64] });

            const todos = await interaction.guild.channels.fetch();
            const everyone = interaction.guild.roles.everyone;

            // So canais de texto/anuncio que o @everyone enxerga (canais privados nao precisam de lock)
            const alvos = [...todos.values()].filter((c) =>
                c &&
                [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(c.type) &&
                (!categoria || c.parentId === categoria.id) &&
                c.permissionsFor(everyone)?.has(PermissionFlagsBits.ViewChannel)
            );

            if (!alvos.length) {
                return interaction.editReply(LS.paraEdicao(LS.aviso('Não encontrei nenhum canal de texto para bloquear.')));
            }

            let bloqueados = 0, jaBloqueados = 0, semPermissao = 0;
            const falhas = [];

            for (const canal of alvos) {
                if (LS.estaBloqueado(canal)) { jaBloqueados++; continue; }
                if (!LS.checarPermissoesDoBot(canal)) { semPermissao++; continue; }

                try {
                    const { anterior } = await LS.bloquear(canal, { motivo: reason, autor: interaction.user.tag });
                    bloqueados++;

                    if (avisar) {
                        await canal.send(LS.montarMensagem({
                            tipo: 'lock', canal, moderador: `${interaction.user}`,
                            motivo: reason, anterior, bloqueadoEm: Math.floor(Date.now() / 1000),
                        })).catch(() => {});
                    }
                } catch (e) {
                    falhas.push(`${canal} — \`${e.message}\``);
                }
                await esperar(350); // evita rate limit do Discord
            }

            const logCanalId = configuracao.get('moderacao.logCanal');
            if (logCanalId && bloqueados > 0) {
                try {
                    const ch = await client.channels.fetch(logCanalId);
                    if (ch) await ch.send(LS.montarLog({
                        tipo: 'lock',
                        canal: `**${bloqueados}** canais${categoria ? ` (${categoria.name})` : ''}`,
                        moderador: interaction.user.tag, motivo: reason,
                    }));
                } catch {}
            }

            const linhas = [`**${bloqueados}** canal(is) bloqueado(s)${categoria ? ` na categoria **${categoria.name}**` : ''}.`];
            if (jaBloqueados) linhas.push(`-# ${jaBloqueados} já estava(m) bloqueado(s).`);
            if (semPermissao) linhas.push(`-# ${semPermissao} sem permissão de **Gerenciar Canais** para o bot.`);
            if (falhas.length) linhas.push(`-# Falhas:\n${falhas.slice(0, 8).map((f) => `-# ${f}`).join('\n')}${falhas.length > 8 ? `\n-# ... e mais ${falhas.length - 8}.` : ''}`);

            const payload = bloqueados > 0 || !falhas.length ? LS.ok(linhas.join('\n')) : LS.erro(linhas.join('\n'));
            await interaction.editReply(LS.paraEdicao(payload));
        } catch (e) {
            const payload = LS.erro(`Erro ao bloquear os canais: \`${e.message}\``);
            if (interaction.deferred || interaction.replied) interaction.editReply(LS.paraEdicao(payload)).catch(() => {});
            else interaction.reply(payload).catch(() => {});
        }
    }
};
