const { ModalBuilder, TextInputBuilder, ActionRowBuilder, TextInputStyle, InteractionType, ButtonBuilder, ButtonStyle, EmbedBuilder } = require("discord.js");
const { eAuto } = require("../../Functions/EmojiAuto");
const auth02 = require("../../Lib/Auth02Client");
const fs = require('fs');
const path = require('path');
const { Emojis } = require("../../DataBaseJson/index");

const dbPathAuth = path.join(__dirname, "..", "..", "DataBaseJson", "configauth02api.json");

module.exports = {
    name: 'interactionCreate',

    async run(interaction, client) {
        
        if (interaction.isButton() && interaction.customId === 'recuperarmembroauth') {
            const modal = new ModalBuilder()
                .setCustomId('modal_pull_members')
                .setTitle('🔄 Recuperar Membros');

            const inputGuild = new TextInputBuilder()
                .setCustomId('guild_id_input')
                .setLabel('ID DO SERVIDOR DESTINO')
                .setPlaceholder('Ex: 123456789012345678')
                .setStyle(TextInputStyle.Short)
                .setRequired(true);

            const inputQtd = new TextInputBuilder()
                .setCustomId('qtd_input')
                .setLabel('QUANTIDADE DE MEMBROS')
                .setPlaceholder('Ex: 50')
                .setStyle(TextInputStyle.Short)
                .setRequired(true);

            modal.addComponents(
                new ActionRowBuilder().addComponents(inputGuild),
                new ActionRowBuilder().addComponents(inputQtd)
            );

            return await interaction.showModal(modal);
        }

        
        if (interaction.type === InteractionType.ModalSubmit && interaction.customId === 'modal_pull_members') {
            await interaction.deferReply({ ephemeral: true });

            const guildId = interaction.fields.getTextInputValue('guild_id_input').trim();
            const quantidade = parseInt(interaction.fields.getTextInputValue(`qtd_input`).trim());

            
            if (isNaN(quantidade) || quantidade <= 0) {
                return interaction.editReply(`${Emojis.get(`negative`)} Informe uma quantidade valida!`);
            }

            try {
                
                if (!fs.existsSync(dbPathAuth)) {
                    return interaction.editReply(`${Emojis.get('negative') || ''} Erro: Configuracao do Bot Auth02 nao encontrada!`);
                }
                
                const config = JSON.parse(fs.readFileSync(dbPathAuth, 'utf-8'));


                const infoRes = await auth02.call('info', { bot_id: String(config.bot_id).trim() }, 15000);
                if (!infoRes.ok) return interaction.editReply(`${Emojis.get('negative') || ''} **Erro na API:** ${infoRes.data.message || "Falha desconhecida"}`);
                const membrosDisponiveis = infoRes.data.membros || 0;

                if (quantidade > membrosDisponiveis) {
                    return interaction.editReply(`${Emojis.get(`negative`)} Voce tentou recuperar \`${quantidade}\` membros, mas seu bot possui apenas \`${membrosDisponiveis}\` verificados.`);
                }

                await interaction.editReply(`${Emojis.get(`loading`)} **Iniciando recuperacao...** Isso pode levar alguns minutos (maximo de 500 por execucao).`);

                const pullRes = await auth02.call('pull', {
                    bot_id: String(config.bot_id).trim(),
                    guild_id: String(guildId).trim(),
                    quantidade: quantidade
                }, 14 * 60 * 1000);

                if (pullRes.ok) {
                    const d = pullRes.data.detalhes;
                    const embedSucesso = new EmbedBuilder()
                        .setTitle(`${Emojis.get('checker') || ''} Recuperacao Finalizada`)
                        .setColor("#2b2d31")
                        .setDescription("O processo de recuperacao de membros foi concluido. Abaixo estao os detalhes da operacao.")
                        .addFields(
                            { name: 'Solicitados', value: `\`${d.solicitados}\``, inline: true },
                            { name: 'Adicionados', value: `\`${d.adicionados}\``, inline: true },
                            { name: 'Ja estavam', value: `\`${d.ja_estavam || 0}\``, inline: true },
                            { name: 'Falhas', value: `\`${d.falhas}\``, inline: true }
                        )
                        .setFooter({ text: `Destino: ${guildId}` })
                        .setTimestamp();
                    return interaction.editReply({ content: "", embeds: [embedSucesso] });
                }

                if (pullRes.data.code === 'bot_not_in_guild') {
                    const botId = String(config.bot_id).trim();
                    // Convite: so precisa de "Criar convite" (permissao 1) e ja abre com o servidor destino selecionado.
                    const convite = `https://discord.com/oauth2/authorize?client_id=${botId}&permissions=1&scope=bot${/^\d{15,25}$/.test(guildId) ? `&guild_id=${guildId}` : ''}`;
                    const rowInvite = new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setEmoji(eAuto("_add_emoji")).setLabel(`Adicionar Bot ao Servidor`).setStyle(ButtonStyle.Link).setURL(convite)
                    );

                    // Motivos comuns de "nao consigo adicionar o bot ao meu servidor"
                    const meuId = String(client.application?.id || client.user?.id || '');
                    const inst = pullRes.data.instalacao || {};
                    const dicas = [];
                    if (meuId && botId === meuId) {
                        dicas.push(`**O bot Auth02 e o mesmo bot desta loja.** Este bot sai sozinho de qualquer servidor alem do principal, por isso ele nunca fica no servidor destino. Crie **outra aplicacao** no Discord Developer Portal, use-a como bot Auth02 (Configurar Bot) e adicione ela ao servidor destino.`);
                    }
                    if (inst.bloqueio === 'privado') {
                        dicas.push(`**O bot Auth02 esta privado.** Em discord.com/developers/applications/${botId}/bot ligue **Public Bot** e salve.`);
                    } else if (inst.bloqueio === 'code_grant') {
                        dicas.push(`**O bot Auth02 exige OAuth2 Code Grant.** Em discord.com/developers/applications/${botId}/bot desligue **Requires OAuth2 Code Grant** e salve.`);
                    }
                    const dicaTxt = dicas.length ? `\n\n${dicas.map(d => `> ${d}`).join('\n')}` : `\n> Se o Discord recusar o convite, confira se voce tem a permissao **Gerenciar Servidor** nesse servidor.`;
                    return interaction.editReply({
                        content: `${Emojis.get(`negative`)} **Bot nao encontrado!**\n> O bot Auth02 (<@${botId}>) precisa estar no servidor destino para recuperar membros.${dicaTxt}`,
                        components: [rowInvite]
                    });
                }
                return interaction.editReply(`${Emojis.get('negative') || ''} **Erro na API:** ${pullRes.data.message || "Falha desconhecida"}`);

            } catch (err) {
                console.error("Erro no Interaction Pull:", err.message);
                const apiMessage = err.message;
                return interaction.editReply(`${Emojis.get('negative') || ''} **Falha no Pull:** \`${apiMessage}\``);
            }
        }
    }
};