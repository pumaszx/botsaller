const { InteractionType, ModalBuilder, ActionRowBuilder, TextInputBuilder, TextInputStyle, ChannelSelectMenuBuilder, ChannelType } = require("discord.js");
const { configuracao, EmojisHelper } = require("../../DataBaseJson");
const { msgbemvindo } = require("../../Functions/MensagemBemVindo");
const { HandleVisual, ehVisual } = require("../../Functions/BemVindoVisual");

const Emojis = EmojisHelper;
const canalPendentePorUsuario = new Map();

module.exports = {
    name: 'interactionCreate',
    run: async (interaction, client) => {

        // Visual da mensagem (embed / container / foto / texto)
        if (ehVisual(interaction.customId)) {
            try { return await HandleVisual(interaction, client); }
            catch (e) {
                console.error('[BoasVindas] visual:', e);
                const aviso = { content: `Erro: \`${e.message}\``, flags: [64] };
                if (interaction.deferred || interaction.replied) return interaction.followUp(aviso).catch(() => {});
                return interaction.reply(aviso).catch(() => {});
            }
        }

        if (interaction.isButton()) {
            // Botao: Adicionar Canal
            if (interaction.customId === 'bv_adicionar_canal') {
                const row = new ActionRowBuilder().addComponents(
                    new ChannelSelectMenuBuilder()
                        .setCustomId('bv_select_add_canal')
                        .setPlaceholder('Pesquise e selecione o canal')
                        .setChannelTypes(ChannelType.GuildText)
                        .setMinValues(1)
                        .setMaxValues(1)
                );
                return interaction.reply({ content: 'Selecione o canal para configurar as boas-vindas.', components: [row], ephemeral: true });
            }

            // Botao: Remover Canal
            if (interaction.customId === `bv_remover_canal`) {
                const canaisConfig = configuracao.get("Entradas.canaisConfig") || [];

                if (canaisConfig.length === 0) {
                    return interaction.reply({ content: `${Emojis.get(`negative`)||''} | Nenhum canal configurado para remover.`, ephemeral: true });
                }

                const row = new ActionRowBuilder().addComponents(
                    new ChannelSelectMenuBuilder()
                        .setCustomId('bv_select_remove_canal')
                        .setPlaceholder('Pesquise e selecione o canal para remover')
                        .setChannelTypes(ChannelType.GuildText)
                        .setMinValues(1)
                        .setMaxValues(1)
                );
                return interaction.reply({ content: 'Selecione o canal de boas-vindas que deseja remover.', components: [row], ephemeral: true });
            }
        }

        if (interaction.isChannelSelectMenu() && interaction.customId === 'bv_select_add_canal') {
            const canal = interaction.channels.first();
            if (!canal || canal.type !== ChannelType.GuildText) {
                return interaction.reply({ content: 'Selecione um canal de texto valido.', ephemeral: true });
            }
            canalPendentePorUsuario.set(interaction.user.id, canal.id);
            const modal = new ModalBuilder().setCustomId('bv_modal_add_canal').setTitle('Adicionar Canal de Boas Vindas');
            modal.addComponents(
                new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('mensagem').setLabel('Mensagem de Boas Vindas').setPlaceholder(`Ex: Bem-vindo(a) {member} ao {guildname}! ${Emojis.get('giveaway') || ''}`).setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)),
                new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('tempo').setLabel('Tempo para apagar em segundos (0 = nunca)').setPlaceholder('Ex: 30 ou 0').setValue('0').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(6))
            );
            return interaction.showModal(modal);
        }

        if (interaction.isChannelSelectMenu() && interaction.customId === 'bv_select_remove_canal') {
            const canal = interaction.channels.first();
            if (!canal) return interaction.reply({ content: 'Canal invalido.', ephemeral: true });
            let canaisConfig = configuracao.get('Entradas.canaisConfig') || [];
            const antes = canaisConfig.length;
            canaisConfig = canaisConfig.filter(c => c.id !== canal.id);
            configuracao.set('Entradas.canaisConfig', canaisConfig);
            if (antes === canaisConfig.length) {
                return interaction.update({ content: `Canal <#${canal.id}> nao estava na lista configurada.`, components: [] });
            }
            return interaction.update({ content: `Canal <#${canal.id}> removido com sucesso.`, components: [] });
        }

        if (interaction.type === InteractionType.ModalSubmit) {
            // Modal: Adicionar Canal
            if (interaction.customId === 'bv_modal_add_canal') {
                const canalId = canalPendentePorUsuario.get(interaction.user.id);
                canalPendentePorUsuario.delete(interaction.user.id);
                if (!canalId) return interaction.reply({ content: 'A selecao do canal expirou. Tente novamente.', ephemeral: true });
                const mensagem = interaction.fields.getTextInputValue('mensagem').trim();
                const tempoStr = interaction.fields.getTextInputValue(`tempo`).trim();
                const tempo = Math.max(0, parseInt(tempoStr) || 0);

                const canal = interaction.guild.channels.cache.get(canalId);
                if (!canal) {
                    return interaction.reply({
                        content: `${Emojis.get(`negative`)||``} | Canal nao encontrado com o ID \`${canalId}\`. Verifique o ID e tente novamente.`,
                        ephemeral: true
                    });
                }

                let canaisConfig = configuracao.get("Entradas.canaisConfig") || [];
                canaisConfig = canaisConfig.filter(c => c.id !== canalId);
                canaisConfig.push({ id: canalId, msg: mensagem, tempo });
                configuracao.set("Entradas.canaisConfig", canaisConfig);

                return interaction.reply({
                    content: `${Emojis.get('checker')||''} | Canal <#${canalId}> adicionado com sucesso!\n> Mensagem configurada. Exclusao: ${tempo > 0 ? `\`${tempo}s\`` : 'nunca'}\n-# Reabra o painel de Boas Vindas para ver as alteracoes.`,
                    ephemeral: true
                });
            }


        }
    }
};
