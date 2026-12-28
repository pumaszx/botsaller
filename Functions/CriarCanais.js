const { ChannelType } = require('discord.js');
const fs = require('fs').promises;
const { Emojis } = require("../DataBaseJson")
const path = require('path');

module.exports = {
    async criarCanais(interaction) {
        
        const filePath = path.join(__dirname, '..', 'DataBaseJson', 'configuracao.json'); 

        try {
            
            try {
                await fs.access(filePath);
            } catch (error) {
                if (error.code === 'ENOENT') {
                    console.log('Arquivo de configuracao nao encontrado, criando...');
                    const defaultConfig = {
                        ConfigChannels: {}
                    };
                    await fs.writeFile(filePath, JSON.stringify(defaultConfig, null, 4));
                    console.log('Arquivo de configuracao criado com sucesso.');
                } else {
                    throw error;
                }
            }

            
            const data = await fs.readFile(filePath, 'utf8');
            let configFile;
            try {
                configFile = JSON.parse(data);
            } catch (e) {
                console.error('Erro ao fazer parse do JSON:', e);
                return interaction.reply({ content: `Erro no arquivo de configuracao.`, ephemeral: true });
            }

            const requiredKeys = ['logpedidos', 'eventbuy', 'systemlogs', 'entradas', 'saidas', 'mensagens', 'trafego', 'feedback', 'logsticket', 'antiraid', 'boasvindascoole', 'auditoria', 'logsban', 'logscomandos'];
            let channelsValid = true;

            
            for (const key of requiredKeys) {
                const channelId = configFile.ConfigChannels && configFile.ConfigChannels[key];
                if (!channelId || channelId.trim() === '' || !interaction.guild.channels.cache.get(channelId)) {
                    channelsValid = false;
                    break;
                }
            }

            
            if (channelsValid) {
                return interaction.update({ content: `${Emojis.get(`warn_emoji`)} Os canais ja foram criados e estao validos!\n-# Caso queira recriar os canais, e preciso apagar todos os canais antigos.`, embeds: [], components: [] });
            }

            
            interaction.update({ content: `${Emojis.get(`loading`)} Estou Criando os Canais Aguarde...`, embeds: [], components: [] });

            
            const guild = interaction.guild;
            const category = await guild.channels.create({
                name: 'Logs Bot Ryzen Systens',
                type: ChannelType.GuildCategory,
                permissionOverwrites: [{ id: guild.id, deny: ['ViewChannel'] }]
            });

            
            const canais = {
                logpedidos: `${Emojis.get('_settings_emoji') || ''}・Logs Pedidos`,
                eventbuy: `${Emojis.get('_settings_emoji') || ''}・Evento Compras`,
                systemlogs: `${Emojis.get('_settings_emoji') || ''}・Logs Sistema`,
                entradas: `${Emojis.get('_settings_emoji') || ''}・Logs Entradas`,
                'saidas': `${Emojis.get('_settings_emoji') || ''}・Logs Saidas`,
                mensagens: `${Emojis.get('_settings_emoji') || ''}・Logs Mensagens`,
                trafego: `${Emojis.get('_settings_emoji') || ''}・Logs Trafego`,
                feedback: `${Emojis.get('_settings_emoji') || ''}・Feedback`,
                logsticket: `${Emojis.get('_settings_emoji') || ''}・logs ticket`,
                antiraid: `${Emojis.get('_settings_emoji') || ''}・logs notificacoes`,
                boasvindas: `${Emojis.get('_settings_emoji') || ''}・logs boasvindas`,
                auditoria: `${Emojis.get('_settings_emoji') || ''}・Auditoria`,
                logsban: `${Emojis.get('_settings_emoji') || ''}・Logs Ban`,
                logscomandos: `${Emojis.get('_settings_emoji') || ''}・Logs Comandos`
            };

            let idsCanais = {};

            
            for (const key in canais) {
                const canal = await guild.channels.create({
                    name: canais[key],
                    type: ChannelType.GuildText,
                    parent: category.id
                });
                idsCanais[key] = canal.id;
            }

            
            const configFileAtual = JSON.parse(await fs.readFile(filePath, 'utf8'));
            configFileAtual.ConfigChannels = { ...configFileAtual.ConfigChannels, ...idsCanais };

            
            await fs.writeFile(filePath, JSON.stringify(configFileAtual, null, 4));

            
            interaction.editReply({ content: `${Emojis.get(`checker`)} Canais Criados e Configurados com Sucesso!\n-# Clique em **Voltar** e Apos isso Clique em **Canais** para atualizar a pagina`, embeds: [], components: [] });

        } catch (err) {
            console.error(err);
            interaction.reply({ content: 'Houve um erro ao criar os canais.', ephemeral: true });
        }
    }
};
