const { InteractionType, ModalBuilder, TextInputBuilder, ActionRowBuilder, TextInputStyle, RoleSelectMenuBuilder } = require("discord.js");
const auth02c = require("../../Lib/Auth02Client");
const fs = require('fs');
const path = require('path');


const { Emojis } = require("../../DataBaseJson/index");
const { auth02api } = require("../../Functions/configurarauth02.js");


const dbPathAuth = path.join(__dirname, "..", "..", "DataBaseJson", "configauth02api.json");

module.exports = {
    name: 'interactionCreate',

    async run(interaction, client) {

        if (interaction.isRoleSelectMenu() && interaction.customId === 'auth02_select_verified_role') {
            await interaction.deferReply({ ephemeral: true });
            try {
                if (!fs.existsSync(dbPathAuth)) return interaction.editReply(`${Emojis.get('negative') || ''} Configure o Bot primeiro!`);
                const config = JSON.parse(fs.readFileSync(dbPathAuth, 'utf-8'));
                const role = interaction.roles.first();
                if (!role || role.guild.id !== interaction.guildId) return interaction.editReply(`${Emojis.get('negative') || ''} Selecione um cargo valido deste servidor.`);
                const response = await auth02c.call('configurar-geral', {
                    bot_id: config.bot_id,
                    webhook_url: config.webhook_logs || null,
                    role_id: role.id,
                    guild_id: interaction.guild.id
                });
                if (!response.ok) return interaction.editReply(`${Emojis.get('negative') || ''} ${response.data.message || 'Erro ao sincronizar configuracoes.'}`);
                config.role_id = role.id;
                fs.writeFileSync(dbPathAuth, JSON.stringify(config, null, 4));
                return interaction.editReply(`${Emojis.get('checker') || ''} Cargo de verificado definido para <@&${role.id}>.`);
            } catch (err) {
                console.error('[ERRO CONFIG CARGO AUTH02]:', err.message);
                return interaction.editReply(`${Emojis.get('negative') || ''} Erro ao sincronizar o cargo.`);
            }
        }


        
        if (interaction.isButton()) {

            if (interaction.customId === 'auth02_dashboard') {
                const { gerarLink } = require("../../Lib/DashboardLink");
                const l = gerarLink(interaction.user.id, client.user && client.user.id, client.user && client.user.username);
                if (!l) return interaction.reply({ content: `${Emojis.get('negative') || ''} Dashboard nao configurada. Confira o dominio em link.json e a chave em api_key.json.`, ephemeral: true });
                return interaction.reply({
                    content: `${Emojis.get('checker') || ''} Link pessoal (vale 30 minutos e so funciona com a sua conta do Discord). Entre na dashboard com ela para vincular este bot.`,
                    components: [{ type: 1, components: [{ type: 2, style: 5, label: "Abrir dashboard", url: l.url }] }],
                    ephemeral: true
                });
            }

            if (interaction.customId === 'setAuth02Keys') {
                const modal = new ModalBuilder()
                    .setCustomId('modal_set_auth02_keys')
                    .setTitle('🔑 Configurar Auth02 Enterprise');

                const inputToken = new TextInputBuilder()
                    .setCustomId('auth_token_input')
                    .setLabel('TOKEN DO BOT')
                    .setPlaceholder('Insira o token do bot de retencao')
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true);

                const inputSecret = new TextInputBuilder()
                    .setCustomId('auth_secret_input')
                    .setLabel('CLIENT SECRET')
                    .setPlaceholder('Insira o Client Secret da aplicacao')
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true);

                modal.addComponents(
                    new ActionRowBuilder().addComponents(inputToken),
                    new ActionRowBuilder().addComponents(inputSecret)
                );

                return await interaction.showModal(modal);
            }

            
            if (interaction.customId === 'logauth') {
                const modal = new ModalBuilder()
                    .setCustomId('modal_webhook_logs')
                    .setTitle('🛰️ Configuracoes de Verificacao');

                const inputWeb = new TextInputBuilder()
                    .setCustomId('webhook_url_input')
                    .setLabel('URL DA WEBHOOK DE LOGS')
                    .setPlaceholder('https://discord.com/api/webhooks/...')
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false); 

                modal.addComponents(new ActionRowBuilder().addComponents(inputWeb));

                return await interaction.showModal(modal);
            }
        }

        
        if (interaction.type === InteractionType.ModalSubmit) {

            
            if (interaction.customId === 'modal_set_auth02_keys') {
                await interaction.deferReply({ ephemeral: true });

                const token = interaction.fields.getTextInputValue('auth_token_input').trim();
                const secret = interaction.fields.getTextInputValue('auth_secret_input').trim();

                const response = await auth02c.call('configurar', {
                    user_id: interaction.user.id,
                    client_secret: secret,
                    token: token
                });

                if (!response.ok) {
                    console.error('[ERRO API] configurar:', response.data && response.data.message);
                    return interaction.editReply({ content: `${Emojis.get('negative') || ''} **Erro:** ${response.data.message || 'Nao foi possivel sincronizar com a API.'}` });
                }

                // Token e secret ficam so na Dashboard (criptografados). Localmente guardamos apenas o que o bot precisa.
                let anterior = {};
                try { anterior = JSON.parse(fs.readFileSync(dbPathAuth, 'utf-8')); } catch (e) { /* primeira vez */ }
                const mesmo = String(anterior.bot_id) === String(response.data.bot_id);
                const dadosBot = {
                    bot_id: response.data.bot_id,
                    role_id: mesmo ? anterior.role_id : undefined,
                    webhook_logs: mesmo ? anterior.webhook_logs : undefined,
                    data_config: new Date().toISOString()
                };
                fs.writeFileSync(dbPathAuth, JSON.stringify(dadosBot, null, 4));

                const redirectLocal = auth02c.redirectUrl();
                let avisoRedirect = '';
                if (redirectLocal && response.data.redirect_uri && response.data.redirect_uri !== redirectLocal) {
                    avisoRedirect = `\n> ⚠️ **Dominio divergente:** este bot gera \`${redirectLocal}\`, mas a Dashboard espera \`${response.data.redirect_uri}\`. Atualize o link.json deste bot.`;
                } else if (response.data.redirect_status === 'missing') {
                    avisoRedirect = `\n> ⚠️ Esta URL **ainda nao esta** nos Redirects da aplicacao. Adicione-a antes de enviar a verificacao.`;
                } else if (response.data.redirect_status === 'ok') {
                    avisoRedirect = `\n> ${Emojis.get('checker') || ''} Redirect ja cadastrado no Discord.`;
                }

                await interaction.editReply({
                    content: `${Emojis.get(`checker`) || ''} | **Bot Auth02 configurado e sincronizado!**\n> Cadastre em **OAuth2 > Redirects** da aplicacao: \`${redirectLocal || 'Dashboard nao configurada'}\`${avisoRedirect}`
                });

                try { await auth02api(interaction); } catch (e) {}
            }

            
            if (interaction.customId === 'modal_webhook_logs') {
                await interaction.deferReply({ ephemeral: true });
                
                const url = interaction.fields.getTextInputValue('webhook_url_input').trim();

                try {
                    if (!fs.existsSync(dbPathAuth)) return interaction.editReply(`${Emojis.get('negative') || ''} Configure o Bot primeiro!`);
                    const config = JSON.parse(fs.readFileSync(dbPathAuth, 'utf-8'));

                    
                    const geral = await auth02c.call('configurar-geral', {
                        bot_id: config.bot_id,
                        webhook_url: url || null,
                        role_id: config.role_id || null,
                        guild_id: interaction.guild.id
                    });
                    if (!geral.ok) {
                        return interaction.editReply({ content: `${Emojis.get('negative') || ''} ${geral.data.message || 'Erro ao sincronizar configuracoes.'}` });
                    }

                    
                    config.webhook_logs = url || config.webhook_logs;
                    fs.writeFileSync(dbPathAuth, JSON.stringify(config, null, 4));

                    const row = new ActionRowBuilder().addComponents(
                        new RoleSelectMenuBuilder()
                            .setCustomId('auth02_select_verified_role')
                            .setPlaceholder('Pesquise e selecione o cargo de verificado')
                            .setMinValues(1)
                            .setMaxValues(1)
                    );
                    return interaction.editReply({
                        content: `${Emojis.get('checker') || ''} | Webhook de logs salva. Agora selecione o cargo que sera atribuido ao usuario verificado.`,
                        components: [row]
                    });

                } catch (err) {
                    console.error('[ERRO CONFIG GERAL]:', err.message);
                    return interaction.editReply({ content: `${Emojis.get('negative') || ''} Erro ao sincronizar configuracoes.` });
                }
            }
        }
    }
};