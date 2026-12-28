const {
    ActionRowBuilder,
    ButtonBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ChannelSelectMenuBuilder,
    ChannelType,
    PermissionFlagsBits
} = require("discord.js");
const { eAuto } = require("../../Functions/EmojiAuto");
const { configuracao, Emojis, autolock } = require("../../DataBaseJson");
const { res } = require("../../res");

const pendingLockConfig = new Map();

function readAutomaticos() {
    return autolock.all() || {};
}

function writeAutomaticos(guildId, data) {
    if (data === null) {
        autolock.delete(guildId);
    } else {
        autolock.set(guildId, data);
    }
}

function isValidTime(time) {
    const regex = /^([01]\d|2[0-3]):([0-5]\d)$/;
    return regex.test(time);
}

async function isValidChannelId(client, guildId, channelId) {
    try {
        const guild = await client.guilds.fetch(guildId);
        const channel = await guild.channels.fetch(channelId);
        return !!channel;
    } catch {
        return false;
    }
}

async function validateChannelIds(client, guildId, channelIds) {
    const invalidIds = [];
    for (const channelId of channelIds) {
        if (!await isValidChannelId(client, guildId, channelId.trim())) {
            invalidIds.push(channelId);
        }
    }
    return invalidIds;
}

async function showLockConfig(interaction) {
    const automaticos = readAutomaticos();
    const guildId = interaction.guild.id;
    const config = automaticos[guildId] || {};

    let channelNames = config.channels
        ? config.channels.map(id => `<#${id}>`).join(', ')
        : `*Nao configurado*`;

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("voltarautomaticos")
            .setEmoji(Emojis.get(`_back_emoji`) || '')
            .setLabel(`Voltar`)
            .setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Acoes Automaticas > Lock Automatico` },
        { type: 14 },
        { type: 10, content: `**Configuracao de Lock Automatico**\n\n> Bloqueie e desbloqueie canais automaticamente em horarios especificos.` },
        { type: 14 },
        { type: 10, content: `**Configuracoes Atuais:**\n> **Horario de Bloqueio:** \`${config.abrir || `Nao configurado`}\`\n> **Horario de Desbloqueio:** \`${config.fechar || `Nao configurado`}\`\n> **Canais:** ${channelNames}` },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 2,
                    style: 2,
                    label: "Modificar",
                    emoji: eAuto("_settings_emoji"),
                    custom_id: "modifyConfig"
                },
                {
                    type: 2,
                    style: 2,
                    label: "Desativar",
                    emoji: eAuto("desligado"),
                    custom_id: "disableConfig"
                }
            ]
        }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    if (interaction.deferred || interaction.replied) {
        await interaction.editReply(containerContent);
    } else {
        await interaction.update(containerContent);
    }
}

module.exports = {
    name: 'interactionCreate',
    run: async (interaction, client) => {
        try {
            
            if (!interaction.guild) return;
            
            if (interaction.isButton()) {
                const guildId = interaction.guild.id;

                if (interaction.customId === 'configlock') {
                    await showLockConfig(interaction);
                }

                if (interaction.customId === 'modifyConfig') {
                    const modal = new ModalBuilder()
                        .setCustomId('configurarBloqueio')
                        .setTitle('Configurar Bloqueio Automatico');

                    const lockTimeInput = new TextInputBuilder()
                        .setCustomId('lockTime')
                        .setLabel('Horario de Bloqueio (HH:mm)')
                        .setStyle(TextInputStyle.Short)
                        .setRequired(true);

                    const unlockTimeInput = new TextInputBuilder()
                        .setCustomId('unlockTime')
                        .setLabel('Horario de Desbloqueio (HH:mm)')
                        .setStyle(TextInputStyle.Short)
                        .setRequired(true);

                    modal.addComponents(
                        new ActionRowBuilder().addComponents(lockTimeInput),
                        new ActionRowBuilder().addComponents(unlockTimeInput)
                    );

                    await interaction.showModal(modal);
                }

                if (interaction.customId === `disableConfig`) {
                    const automaticos = readAutomaticos();

                    if (automaticos[guildId]) {
                        writeAutomaticos(guildId, null);
                        
                        await showLockConfig(interaction);
                        await interaction.followUp({ content: `${Emojis.get(`checker`)} Configuracao de bloqueio automatico desativada.`, ephemeral: true });
                    } else {
                        await interaction.reply({ content: `${Emojis.get(`negative`)} Nenhuma configuracao encontrada para desativar.`, ephemeral: true });
                    }
                }

                
                if (interaction.customId === `unlock_channel`) {
                    
                    if (!interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
                        return await interaction.reply({
                            content: `${Emojis.get(`negative`)} Voce nao tem permissao para destrancar este canal. Apenas administradores podem usar este botao.`,
                            ephemeral: true
                        });
                    }

                    const channel = interaction.channel;

                    try {
                        
                        await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
                            SendMessages: true
                        });

                        
                        await interaction.message.delete().catch(() => {});

                        await interaction.reply({
                            content: `${Emojis.get(`checker`)} Canal destrancado com sucesso por ${interaction.user}!`,
                            ephemeral: false
                        });
                    } catch (error) {
                        console.error(`Erro ao destrancar canal:`, error);
                        await interaction.reply({
                            content: `${Emojis.get(`negative`)} Ocorreu um erro ao destrancar o canal.`,
                            ephemeral: true
                        });
                    }
                }
            }

            if (interaction.isModalSubmit() && interaction.customId === 'configurarBloqueio') {
                const lockTime = interaction.fields.getTextInputValue('lockTime');
                const unlockTime = interaction.fields.getTextInputValue('unlockTime');
                if (!isValidTime(lockTime) || !isValidTime(unlockTime)) {
                    return interaction.reply({ content: `${Emojis.get(`negative`)} Horario invalido. Use o formato HH:mm.`, ephemeral: true });
                }
                pendingLockConfig.set(`${interaction.guildId}:${interaction.user.id}`, { abrir: lockTime, fechar: unlockTime });
                const row = new ActionRowBuilder().addComponents(
                    new ChannelSelectMenuBuilder().setCustomId('autolock_select_canais')
                        .setPlaceholder('Pesquise e selecione os canais para bloquear')
                        .setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(25)
                );
                return interaction.reply({ content: 'Selecione os canais que serao bloqueados e desbloqueados automaticamente.', components: [row], ephemeral: true });
            }

            if (interaction.isChannelSelectMenu() && interaction.customId === 'autolock_select_canais') {
                const key = `${interaction.guildId}:${interaction.user.id}`;
                const pending = pendingLockConfig.get(key);
                if (!pending) return interaction.reply({ content: `${Emojis.get(`negative`)} Esta selecao expirou. Configure os horarios novamente.`, ephemeral: true });
                const channels = interaction.channels.filter(c => c.type === ChannelType.GuildText && c.guildId === interaction.guildId);
                if (!channels.size) return interaction.reply({ content: `${Emojis.get(`negative`)} Selecione pelo menos um canal de texto valido.`, ephemeral: true });
                const configData = { abrir: pending.abrir, fechar: pending.fechar, channels: [...channels.keys()].map(String), serverid: interaction.guildId };
                writeAutomaticos(interaction.guildId, configData);
                pendingLockConfig.delete(key);
                return interaction.update({ content: `${Emojis.get(`checker`)} Configuracao atualizada para ${channels.map(c => `<#${c.id}>`).join(', ')}.`, components: [] });
            }

        } catch (error) {
            console.error(`Erro no interactionCreate:`, error);
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp({
                    content: `${Emojis.get(`negative`)} Ocorreu um erro ao processar sua solicitacao.`,
                    ephemeral: true
                });
            } else {
                await interaction.reply({
                    content: `${Emojis.get(`negative`)} Ocorreu um erro ao processar sua solicitacao.`,
                    ephemeral: true
                });
            }
        }
    }
};
