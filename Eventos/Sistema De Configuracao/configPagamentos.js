const { ActionRowBuilder, TextInputBuilder, TextInputStyle, InteractionType, ModalBuilder, EmbedBuilder, ButtonBuilder, Embed, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,ChannelType, ChannelSelectMenuBuilder } = require("discord.js");
const { eAuto } = require("../../Functions/EmojiAuto");
const { configuracao } = require("../../DataBaseJson");
const { Gerenciar } = require("../../Functions/Gerenciar");
const { FormasDePagamentos } = require("../../Functions/FormasDePagamentosConfig");
const { mpConfigs, BloquearBancos, BloquearConta } = require("../../Functions/mpConfigs");
const { efiConfigs, efiToggleSistema, efiModalCredenciais, efiHandleModalCredenciais } = require("../../Functions/efiConfigs");
const { misticConfigs } = require("../../Functions/misticpayconfig");
const { evoPayConfigs } = require("../../Functions/evopayconfig");
const { kavroPayConfigs } = require("../../Functions/kavropayconfig");
const { goatPayConfigs } = require("../../Functions/goatpayconfig");
const { orynWalletConfigs } = require("../../Functions/orynwalletconfig");
const axios = require('axios');
const mercadopago = require('mercadopago');
const { msgbemvindo } = require("../../Functions/MensagemBemVindo");
const { Emojis } = require("../../DataBaseJson");

const pendingWelcomeChannels = new Map();

const bankNames = {
'Nu Pagamentos S.A.': 'nu',
'Mercadopago.com Representacoes Ltda.': 'mp',
'Banco do Brasil S.A.': 'bdb',
'Caixa Economica Federal': 'caixa',
'Banco Itau Unibanco S.A.': 'itau',
'Banco Bradesco S.A.': 'bradesco',
'Banco Inter S.A.': 'inter',
'Neon Pagamentos S.A.': 'neon',
'Original S.A.': 'original',
'Next': 'next',
'Agibank': 'agibank',
'Santander (Brasil) S.A.': 'santander',
'C6 Bank S.A.': 'c6',
'Banrisul': 'banrisul',
'PagSeguro Internet S.A.': 'pagseguro',
'Picpay Servicos S.A.': 'picpay',
'Modalmais': 'modalmais'
};

module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {

        // Carteira pelo bot (ver saldo, chave Pix, sacar)
        if (await require("../../Functions/orynwalletsaque").handle(interaction).catch(() => false)) return;

        if (interaction.isChannelSelectMenu() && interaction.customId === 'entradas_select_canais') {
            const pendingKey = `${interaction.guildId}:${interaction.user.id}`;
            const pending = pendingWelcomeChannels.get(pendingKey);
            if (!pending) return interaction.reply({ content: `${Emojis.get('negative')} | Esta selecao expirou. Abra a configuracao novamente.`, ephemeral: true });
            const canais = interaction.channels.filter(c => c.type === ChannelType.GuildText && c.guildId === interaction.guildId);
            if (!canais.size) return interaction.reply({ content: `${Emojis.get('negative')} | Selecione pelo menos um canal de texto valido.`, ephemeral: true });
            configuracao.set('Entradas', { msg: pending.msg, tempo: pending.tempo, channelid: [...canais.keys()].map(String) });
            pendingWelcomeChannels.delete(pendingKey);
            return interaction.update({ content: `${Emojis.get('checker')} | Configuracao atualizada para ${canais.map(c => `<#${c.id}>`).join(', ')}.`, components: [] });
        }

              if (interaction.isButton()) {

            if (interaction.customId === 'editarmensagemboasvindas') {

                const modalaAA = new ModalBuilder()
                    .setCustomId('sdaju111idsjjsdua')
                    .setTitle(`Editar Boas Vindas`);

                const newnameboteN = new TextInputBuilder()
                    .setCustomId('tokenMP')
                    .setLabel(`Mensagem`)
                    .setPlaceholder(`Insira aqui sua mensagem, use {member} para mencionar o membro e {guildname} para o servidor.`)
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(true)
                    .setMaxLength(1000)

                const newnameboteN2 = new TextInputBuilder()
                    .setCustomId('tokenMP2')
                    .setLabel(`TEMPO PARA APAGAR A MENSAGEM`)
                    .setPlaceholder(`Insira aqui a quantidade em segundos.`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false)
                    .setMaxLength(6)


                const firstActionRow3 = new ActionRowBuilder().addComponents(newnameboteN);
                const firstActionRow4 = new ActionRowBuilder().addComponents(newnameboteN2);
                modalaAA.addComponents(firstActionRow3, firstActionRow4);
                await interaction.showModal(modalaAA);

            }
         }
      
 if (interaction.type == InteractionType.ModalSubmit) {
    if (interaction.customId === 'sdaju111idsjjsdua') {
        const title = interaction.fields.getTextInputValue('tokenMP');
        let title2 = interaction.fields.getTextInputValue('tokenMP2');

        if (!title || title.trim() === '') {
            return interaction.reply({
                content: `${Emojis.get(`negative`)} | O campo de mensagem nao pode estar vazio!`,
                ephemeral: true
            });
        }

        if (title2 !== '') {
            if (isNaN(title2)) {
                return interaction.reply({
                    content: `${Emojis.get(`negative`)} | Voce colocou um tempo incorreto para a mensagem ser apagada!`,
                    ephemeral: true
                  });
              }
          } else {
              title2 = 0;
          }

          pendingWelcomeChannels.set(`${interaction.guildId}:${interaction.user.id}`, { msg: title, tempo: Number(title2) });
          const row = new ActionRowBuilder().addComponents(
              new ChannelSelectMenuBuilder().setCustomId('entradas_select_canais')
                  .setPlaceholder('Pesquise e selecione os canais de boas-vindas')
                  .setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(25)
          );
          return interaction.reply({ content: 'Selecione um ou mais canais de texto onde a mensagem de boas-vindas sera enviada.', components: [row], ephemeral: true });
          }
       }

        if (interaction.type == InteractionType.ModalSubmit) {
            if (interaction.customId === `bloquearConta`) {
                const idconta = interaction.fields.getTextInputValue('idconta');
                const motivo = interaction.fields.getTextInputValue('motivo') || 'Sem motivo';
                const contasBloqueadas = await configuracao.get(`pagamentos.ContasBloqueadas`) || [];

                if (isNaN(idconta)) {
                    await BloquearConta(client, interaction);
                    await interaction.followUp({ content: `${Emojis.get(`negative`)} O ID da conta deve ser um numero!`, ephemeral: true });
                    return
                }

                if (contasBloqueadas.some(conta => conta.startsWith(`${idconta}`))) {
                    await BloquearConta(client, interaction);
                    await interaction.followUp({ content: `${Emojis.get(`negative`)} Esta conta ja esta bloqueada!`, ephemeral: true });
                    return;
                }

                contasBloqueadas.push(`${idconta}:${motivo}`);
                configuracao.set(`pagamentos.ContasBloqueadas`, contasBloqueadas);
                await BloquearConta(client, interaction);
                await interaction.followUp({ content: `${Emojis.get(`checker`)} Conta bloqueada com sucesso!`, ephemeral: true });
            } 
            if (interaction.customId === `desbloquearConta`) {
                const idconta = interaction.fields.getTextInputValue('idconta');
                const contasBloqueadas = await configuracao.get(`pagamentos.ContasBloqueadas`) || [];

                if (isNaN(idconta)) {
                    await BloquearConta(client, interaction);
                    await interaction.followUp({ content: `${Emojis.get(`negative`)} O ID da conta deve ser um numero!`, ephemeral: true });
                    return
                }

                if (!contasBloqueadas.some(conta => conta.startsWith(`${idconta}`))) {
                    await BloquearConta(client, interaction);
                    await interaction.followUp({ content: `${Emojis.get(`negative`)} Esta conta nao esta bloqueada!`, ephemeral: true });
                    return;
                }

                const contas = contasBloqueadas.filter(conta => conta.split(':')[0] !== idconta);
                configuracao.set(`pagamentos.ContasBloqueadas`, contas);
                await BloquearConta(client, interaction);
                await interaction.followUp({ content: `${Emojis.get(`checker`)} Conta desbloqueada com sucesso!`, ephemeral: true });
            }
        }
        if (interaction.isStringSelectMenu()) {
            
            if (interaction.customId == 'formas_pagamento_menu') {
                const selectedValue = interaction.values[0];
                
                if (selectedValue === 'configurarmercadopago') {
                    mpConfigs(interaction);
                }
                if (selectedValue === 'config_pagamentos_efibank') {
                    efiConfigs(interaction);
                }
                if (selectedValue === 'config_pagamentos_inter') {
                    const { imapConfigs } = require("../../Functions/configinter");
                    imapConfigs(interaction);
                }
                if (selectedValue === 'ConfigurarPagamentoManual') {
                    const { semiConfigs } = require("../../Functions/semiConfigs");
                    semiConfigs(interaction, client);
                }
                if (selectedValue === 'configurarmistic') {
                    misticConfigs(interaction, client);
                }
                if (selectedValue === 'configurarevopay') {
                    evoPayConfigs(interaction, client);
                }
                if (selectedValue === 'configurarkavropay') {
                    kavroPayConfigs(interaction, client);
                }
                if (selectedValue === 'configurargoatpay') {
                    goatPayConfigs(interaction, client);
                }
                if (selectedValue === 'configurarorynwallet') {
                    orynWalletConfigs(interaction, client);
                }
            }
            
            if (interaction.customId == `bloquearcontaselect`) {
                let option = interaction.values[0];
                if (option === `bloquearConta`) {
                    const modal = new ModalBuilder()
                        .setCustomId('bloquearConta')
                        .setTitle(`Bloquear Conta`);

                    const idconta = new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('idconta')
                            .setLabel(`Numero da Conta Bancaria`)
                            .setPlaceholder(`Insira o numero da conta bancaria aqui..`)
                            .setStyle(TextInputStyle.Short)
                            .setRequired(true)
                    )

                    const motivo = new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('motivo')
                            .setLabel(`Motivo do bloqueio (opcional)`)
                            .setPlaceholder(`Insira o motivo do bloqueio aqui..`)
                            .setStyle(TextInputStyle.Paragraph)
                            .setRequired(false)
                    )

                    modal.addComponents(idconta, motivo);
                    await interaction.showModal(modal);
                } else if (option === `desbloquearConta`) {
                    const modal = new ModalBuilder()
                        .setCustomId('desbloquearConta')
                        .setTitle(`Desbloquear Conta`);

                    const idconta = new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('idconta')
                            .setLabel(`Numero da Conta Bancaria`)
                            .setPlaceholder(`Insira o numero da conta bancaria aqui..`)
                            .setStyle(TextInputStyle.Short)
                            .setRequired(true)
                    )

                    modal.addComponents(idconta);
                    await interaction.showModal(modal);
                } else if (option === `verContas`) {
                    const contasBloqueadas = await configuracao.get(`pagamentos.ContasBloqueadas`) || [];
                    if (contasBloqueadas.length === 0) {
                        interaction.reply({ content: `${Emojis.get(`_multi_silueta_emoji`)} Nenhuma conta bloqueada!`, ephemeral: true });
                        return;
                    }
                    let contas = '';

                    for (const conta of contasBloqueadas) {
                        contas += `\`Conta: ${conta.split(`:`)[0]} | Motivo: ${conta.split(`:`)[1]}\`\n`;
                    }
                    
                    interaction.reply({ content: `${Emojis.get(`_multi_silueta_emoji`)} Contas bloqueadas:\n${contas}`, ephemeral: true });
                }
            }
            if (interaction.customId == `desbloquearbancosselect`) {
                let bancos = interaction.values;
                let bancosBloqueados = await configuracao.get(`pagamentos.BancosBloqueados`);
                bancos = bancosBloqueados.filter(banco => bancos.includes(banco));
                bancosBloqueados = bancosBloqueados.filter(banco => !bancos.includes(banco));
                configuracao.set(`pagamentos.BancosBloqueados`, bancosBloqueados);
                await mpConfigs(interaction);
                interaction.followUp({ content: `${Emojis.get(`checker`)} Banco(s) desbloqueado(s) com sucesso!`, ephemeral: true });
            }
            if (interaction.customId == `bloquearbancosselect`) {
                let bancos = interaction.values;
                let bancosBloqueados = await configuracao.get(`pagamentos.BancosBloqueados`);
                bancos = bancos.filter(banco => !bancosBloqueados.includes(banco));
                bancosBloqueados = bancosBloqueados.concat(bancos);
                configuracao.set(`pagamentos.BancosBloqueados`, bancosBloqueados);
                await mpConfigs(interaction);
                interaction.followUp({ content: `${Emojis.get(`checker`)} Banco(s) bloqueado(s) com sucesso!`, ephemeral: true });
            }
            if (interaction.customId == `configurarmpselect`) {
                let option = interaction.values[0];
                if (option == 'alterarAccessToken') {
                    const modal = new ModalBuilder()
                        .setCustomId('tokenMP')
                        .setTitle(`Configurar Mercado Pago`);

                    const token = new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('tokenMP')
                            .setLabel(`Chave SKD da API (Mercado Pago)`)
                            .setPlaceholder(`APP_USR-000000000000000-XX...`)
                            .setValue(configuracao.get(`pagamentos.MpAPI`) ? `${configuracao.get(`pagamentos.MpAPI`)}` : '')
                            .setStyle(TextInputStyle.Short)
                            .setRequired(true)
                    )

                    modal.addComponents(token);
                    await interaction.showModal(modal);
                } else if (option == `bloquearBanco`) {
                    BloquearBancos(client, interaction)
                } else if (option == `bloquearUsuario`) {
                    BloquearConta(client, interaction)
                }
            }
        }

        if (interaction.isButton()) {
            if (interaction.customId === 'desbloqueartodos') {
                configuracao.set(`pagamentos.BancosBloqueados`, []);
                await mpConfigs(interaction);
                interaction.followUp({ content: `${Emojis.get(`checker`)} Todos os bancos desbloqueados com sucesso!`, ephemeral: true });
            }
            if (interaction.customId === 'liberarbanco') {
                let bancosBloqueados = await configuracao.get(`pagamentos.BancosBloqueados`);
                let opcoes = []

                for (const banco of bancosBloqueados) {
                    opcoes.push({ emoji: eAuto("banco"),
                        label: bankNames[banco],
                        value: banco
                    });
                }

                const selectMenu = new ActionRowBuilder().addComponents(
                    new StringSelectMenuBuilder()
                        .setCustomId(`desbloquearbancosselect`)
                        .setPlaceholder(`Desbloquear bancos`)
                        .setMaxValues(opcoes.length)
                        .addOptions(opcoes.map(({ label, value }) => {
                            return new StringSelectMenuOptionBuilder()
                                .setLabel(`${value}`)
                                .setValue(`${value}`)
                        })
                        )
                )

                const botao2 = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId(`desbloqueartodos`)
                        .setLabel(`Desbloquear todos`)
                        .setEmoji(Emojis.get(`_trash_emoji`) || '')
                        .setStyle(2)
                )

                const botaovoltar = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("configurarmercadopago")
                        .setLabel('Voltar')
                        .setEmoji(eAuto("_back_emoji"))
                        .setStyle(2),
                )

                await interaction.update({ components: [selectMenu, botao2, botaovoltar] })
            }
            if (interaction.customId === 'editarmensagemboasvindas') {
                const modalaAA = new ModalBuilder()
                    .setCustomId('editarmensagemboasvindas')
                    .setTitle(`Editar Boas Vindas`);

                const newnameboteN = new TextInputBuilder()
                    .setCustomId('tokenMP')
                    .setLabel(`Mensagem`)
                    .setPlaceholder(`Insira aqui sua mensagem, use {member} para mencionar o membro e {guildname} para o servidor.`)
                    .setStyle(TextInputStyle.Paragraph)
                    .setValue(configuracao.get('Entradas.msg'))
                    .setRequired(true)
                    .setMaxLength(1000)

                const newnameboteN2 = new TextInputBuilder()
                    .setCustomId('tokenMP2')
                    .setLabel(`TEMPO PARA APAGAR A MENSAGEM`)
                    .setPlaceholder(`Insira aqui a quantidade em segundos.`)
                    .setValue(configuracao.get('Entradas.tempo'))
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setMaxLength(6)

                const firstActionRow3 = new ActionRowBuilder().addComponents(newnameboteN);
                const firstActionRow4 = new ActionRowBuilder().addComponents(newnameboteN2);


                modalaAA.addComponents(firstActionRow3, firstActionRow4);
                await interaction.showModal(modalaAA);

            }



            if (interaction.customId == '+18porra') {

                const modalaAA = new ModalBuilder()
                    .setCustomId('tokenMP')
                    .setTitle(`Alterar Token`);

                const newnameboteN = new TextInputBuilder()
                    .setCustomId('tokenMP')
                    .setLabel("TOKEN: APP_USR-000000000000000-XX...")
                    .setPlaceholder("APP_USR-000000000000000-XX...")
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setMaxLength(256)

                const firstActionRow3 = new ActionRowBuilder().addComponents(newnameboteN);
                modalaAA.addComponents(firstActionRow3);
                await interaction.showModal(modalaAA);

            }

            if (interaction.customId == '-18porra') {


                const fernandinhaa = new ActionRowBuilder()
                    .addComponents(
                        new ButtonBuilder().setEmoji(eAuto("_mp_emoji"))
                            .setURL(`https://Kingappsauth.camposcloud.app/auth2/${interaction.guild.id}/VendasPrivadaV2`)
                            .setStyle(5)
                            .setLabel('Autorizar Mercado Pago'),
                        new ButtonBuilder()
                            .setCustomId('configurarmercadopago')
                            .setStyle(2)
                            .setEmoji(eAuto("_mp_emoji"))

                    )

                const forFormat = Date.now() + 10 * 60 * 1000

                const timestamp = Math.floor(forFormat / 1000)

                interaction.update({ embeds: [], content: `Autorizar seu **Mercado Pago** a **King Applications**\n\n**Status:** Aguardando voce autorizar.\nEssa mensagem vai expirar em <t:${timestamp}:R>\n (Para autorizar, clique no botao abaixo, selecione 'Brasil' e clique em Continuar/Confirmar/Autorizar)`, components: [fernandinhaa] }).then(async msgg => {

                    const response2 = await axios.get(`https://stormappsauth.camposcloud.app/token2/${interaction.guild.id}/VendasPrivadaV2`, { timeout: 8000 });
                    const geral = response2.data;

                    var existia = null

                    if (geral.message !== 'Usuario nao encontado!') {
                        existia = geral.access_token
                    } else {
                        existia = 'Nao definido'
                    }

                    var status = false;
                    var intervalId = null;
                    var timeoutId = null;
                    var requestRunning = false;
                    var tempoLimite = 5 * 60 * 1000;


                    if (status === false) {
                        intervalId = setInterval(async () => {
                            if (requestRunning || status) return;
                            requestRunning = true;
                            try {
                                const response = await axios.get(`https://Kingappsauth.camposcloud.app/token2/${interaction.guild.id}/VendasPrivadaV2`, { timeout: 8000 });
                                const geral = response.data;

                                if (geral.message == 'Usuario nao encontado!') {
                                    status = false;
                                } else if (existia === 'Nao definido' || existia !== geral.access_token) {
                                    status = true;
                                    clearInterval(intervalId);
                                    clearTimeout(timeoutId);
                                    configuracao.set(`pagamentos.MpAPI`, geral.access_token)

                                    const fernandinhaa = new ActionRowBuilder()
                                        .addComponents(
                                            new ButtonBuilder()
                                                .setCustomId('configurarmercadopago')
                                                .setStyle(2)
                                                .setEmoji(eAuto("_mp_emoji"))

                                        )

                                    await interaction.editReply({
                                        content: `**Status:** ${Emojis.get(`checker`)} Autorizacao bem sucedida!.`,
                                        components: [fernandinhaa]
                                    });
                                }
                            } catch (error) {
                                console.error('[Pagamentos] Erro verificando autorização do Mercado Pago:', error.message);
                            } finally {
                                requestRunning = false;
                            }
                        }, 5000);
                        timeoutId = setTimeout(async () => {
                            if (status) return;
                            clearInterval(intervalId);

                            const fernandinhaa = new ActionRowBuilder()
                                .addComponents(
                                    new ButtonBuilder()
                                        .setCustomId('voltar1234sda')
                                        .setStyle(2)
                                        .setEmoji(eAuto("_back_emoji"))

                                )

                            interaction.editReply({
                                embeds: [
                                    new EmbedBuilder()
                                        .setDescription(`${Emojis.get(`negative`)} Voce nao se cadastrou durante 5 Minutos, cadastre-se novamente!`)
                                ],
                                components: [fernandinhaa]
                            })

                        }, tempoLimite);
                    }
                }).catch(error => {
                    console.error('[Pagamentos] Não foi possível iniciar a autorização do Mercado Pago:', error.message);
                    interaction.followUp({
                        content: 'Não foi possível iniciar a autorização agora. Tente novamente em instantes.',
                        ephemeral: true
                    }).catch(() => {});
                })
            }


            if (interaction.customId === 'voltaradawdwa') {
                Gerenciar(interaction, client)
            }
            if (interaction.customId === 'formasdepagamentos') {
                FormasDePagamentos(interaction)
            }
            // Botoes do menu Formas de Pagamento (cada um abre a tela de configuracao ja existente)
            if (typeof interaction.customId === 'string' && interaction.customId.startsWith('fp_')) {
                switch (interaction.customId) {
                    case 'fp_mp':
                        return mpConfigs(interaction);
                    case 'fp_efi':
                        return efiConfigs(interaction);
                    case 'fp_inter':
                        return require("../../Functions/configinter").imapConfigs(interaction);
                    case 'fp_manual':
                        return require("../../Functions/semiConfigs").semiConfigs(interaction, client);
                    case 'fp_mistic':
                        return misticConfigs(interaction, client);
                    case 'fp_evopay':
                        return evoPayConfigs(interaction, client);
                    case 'fp_kavropay':
                        return kavroPayConfigs(interaction, client);
                    case 'fp_goatpay':
                        return goatPayConfigs(interaction, client);
                }
            }
            if (interaction.customId === 'btn_configurarorynwallet') {
                orynWalletConfigs(interaction, client);
            }
            if (interaction.customId === 'toggleOrynWalletStatus') {
                const atual = configuracao.get('pagamentos.OrynWalletSystem') !== false;
                configuracao.set('pagamentos.OrynWalletSystem', !atual);
                orynWalletConfigs(interaction, client);
            }
            if (interaction.customId === 'toggleOrynWalletTaxa') {
                const atual = configuracao.get('pagamentos.OrynWalletTaxaCliente') === true;
                configuracao.set('pagamentos.OrynWalletTaxaCliente', !atual);
                orynWalletConfigs(interaction, client);
            }
            if (interaction.customId === 'refreshOrynWallet') {
                await interaction.deferUpdate().catch(() => {});
                await require("../../Lib/OrynWallet").refresh().catch(() => {});
                orynWalletConfigs(interaction, client);
            }
            if (interaction.customId === 'voltarformasdepagamentos') {
                FormasDePagamentos(interaction)
            }
            if (interaction.customId == 'configurarmercadopago') {
                mpConfigs(interaction);
            }
            
            
            if (interaction.customId === 'efi_alterar_credenciais') {
                await efiModalCredenciais(interaction);
            }
            if (interaction.customId === 'efi_toggle_sistema') {
                await efiToggleSistema(interaction);
            }
            
            if (interaction.customId == `exemplesbancks`) {
                interaction.reply({
                    embeds: [
                        new EmbedBuilder()
                            .setTitle(`Exemplos Bancos`)
                            .setDescription(`Em cima fica o banco que sera bloqueado e em baixo o que setar no **Bloquear Banco** para bloquear aquele banco, vale ressaltar que para setar varios bancos no bloquear banco, usa-se virgula a cada nome setado. Ex: \`inter, nu\``)
                            .setFields(
                                {
                                    name: `Nu Pagamentos S.A.`, value: `\`nu\``, inline: true
                                },
                                {
                                   name: `Picpay Servicos S.A.`, value: `\`picpay\``, inline: true
                                },
                                {
                                  name: `Modalmais`, value: `\`modalmais\``,inline: true
                                },
                                {
                                 name: `PagSeguro Internet S.A.`, value: `\`pagseguro\``, inline: true
                                },
                                {
                                 name: `Banrisul`, value: `\`banrisul\``, inline: true
                                },
                                {
                                 name: `C6 Bank S.A.`, value: `\`c6\``, inline: true
                                },
                                {
                                 name: `Santander (Brasil) S.A.`,value: `\`santander\``, inline: true
                                },
                                {
                                 name: `Agibank`, value: `\`agibank\``, inline: true
                                },
                                {
                                 name: `Next`, value: `\`next\``, inline: true
                                },
                                {
                                 name: `Original S.A.`,value: `\`original\``, inline: true
                                },
                                {
                                 name: `Neon Pagamentos S.A.`, value: `\`neon\``, inline: true
                                },
                                {
                                 name: `Banco Inter S.A.`, value: `\`inter\``, inline: true
                                },
                                {
                                 name: `Banco Bradesco S.A.`, value: `\`bradesco\``, inline: true
                                },
                                {
                                 name: `Banco Itau Unibanco S.A.`, value: `\`itau\``, inline: true
                                },
                                {
                                 name: `Caixa Economica Federal`, value: `\`caixa\``, inline: true
                                },
                                {
                                 name: `Banco do Brasil S.A`, value: `\`bdb\``, inline: true
                                },
                                {
                                 name: `Mercadopago.com Representacoes Ltda.`, value: `\`mp\``, inline: true
                                }
                              
                            )
                            .setColor(`${configuracao.get(`Cores.Principal`) == null ? `0cd4cc` : configuracao.get('Cores.Principal')}`)
                            .setFooter(
                                { text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) }
                            )
                            .setTimestamp()
                    ], ephemeral: true
                })

            }

            if (interaction.customId == 'onOffMp') {

                if (configuracao.get(`pagamentos.MpOnOff`) == true) {
                    configuracao.set(`pagamentos.MpOnOff`, false)
                } else {
                    configuracao.set(`pagamentos.MpOnOff`, true)
                }

                mpConfigs(interaction)
            }
            if (interaction.customId == 'alterarSiteMp') {

                if (configuracao.get(`pagamentos.MpSite`) == true) {
                    configuracao.set(`pagamentos.MpSite`, false)
                } else {
                    configuracao.set(`pagamentos.MpSite`, true)
                }

                mpConfigs(interaction)
            }

            if (interaction.customId == 'bloquearbancos') {

                const validBanks = ['nu', 'mp', 'bdb', 'caixa', 'itau', 'bradeosco', 'inter', 'neon','original','next','agibank','santander','c6','banrisul','pagsegur','picpay','modalmais'];

                const blockedBanks = configuracao.get(`pagamentos.BancosBloqueados`);
                let bankList = '';
                blockedBanks.forEach((bank) => {
                    bankList += `${bank}, `;
                });
                bankList = bankList.trim().replace(/, $/, '');

                const modal = new ModalBuilder()
                    .setCustomId('gostmpbancos')
                    .setTitle(`Bloquear Bancos`);

                const bankInput = new TextInputBuilder()
                    .setCustomId('tokenMP2')
                    .setLabel("BANCOS BLOQUEADOS")
                    .setPlaceholder(`Insira os bancos que deseja recusar separado por virgula, ex: inter, nu`)
                    .setStyle(TextInputStyle.Paragraph)
                    .setValue(bankList)
                    .setRequired(false);

                const actionRow = new ActionRowBuilder().addComponents(bankInput);
                modal.addComponents(actionRow);
                await interaction.showModal(modal);
            }
        }
        if (interaction.type == InteractionType.ModalSubmit) {

            
            if (interaction.customId === 'efi_modal_credenciais') {
                await efiHandleModalCredenciais(interaction);
                return;
            }

            if (interaction.customId === 'sdaju111idsjjsdua') {
                const title = interaction.fields.getTextInputValue('tokenMP');
                let title2 = interaction.fields.getTextInputValue('tokenMP2');

                if (title2 !== '') {
                    if (isNaN(title2) == true) return interaction.reply({ content: `${Emojis.get(`negative`)} Voce colocou um tempo incorreto para a mensagem ser apagada!`, ephemeral: true })
                } else {
                    title2 = 0
                }


                configuracao.set('Entradas', {
                    msg: title,
                    tempo: Number(title2)
                })

                await msgbemvindo(interaction, client)
            }


            if (interaction.customId === 'gostmpbancos') {

                const validBanks = ['nu', 'mp', 'bdb', 'caixa', 'itau', 'bradesco', 'inter', 'neon','original','next','agibank','santander','c6','banrisul','pagseguro','picpay','modalmais'];

                const inputBanks = interaction.fields.getTextInputValue('tokenMP2');
                if (inputBanks !== '') {
                    const inputBanksArray = inputBanks.replace(/\s/g, '').split(`,`);
                    const invalidBanks = inputBanksArray.filter((bank) => !validBanks.includes(bank));
                    if (invalidBanks.length > 0) {
                        await interaction.reply({
                            embeds: [
                                new EmbedBuilder()
                                    .setDescription(`Ops... parece que o banco que voce setou e invalido, olhe exemplos de banco clicando no botao **Exemplos Bancos** abaixo.`)
                                    .setColor(`${configuracao.get(`Cores.Principal`) == null ? `0cd4cc` : configuracao.get('Cores.Principal')}`)
                            ], components: [
                                new ActionRowBuilder()
                                    .addComponents(
                                        new ButtonBuilder()
                                            .setCustomId("exemplesbancks")
                                            .setLabel('Exemplos Bancos')
                                            .setEmoji(eAuto("banco"))
                                            .setStyle(2)
                                            .setDisabled(false)
                                    )], ephemeral: true
                        });
                    } else {
                        configuracao.set(`pagamentos.BancosBloqueados`, inputBanksArray);
                        mpConfigs(interaction);
                    }
                } else {
                    configuracao.set(`pagamentos.BancosBloqueados`, []);
                    mpConfigs(interaction);
                }
            }



            if (interaction.customId === 'tokenMP') {
                const token = interaction.fields.getTextInputValue('tokenMP');
                let response = await fetch('https://api.mercadopago.com/v1/customers/search?email=jhon@doe.com', {
                    headers: {
                        'Authorization': `Bearer ${token}`
                    }
                })

                response = await response.json()

                if (response?.code == 'unauthorized') {
                    await mpConfigs(interaction)
                    interaction.followUp({ content: `${Emojis.get(`negative`)} Token MP invalido!`, ephemeral: true })
                    return
                }

                configuracao.set(`pagamentos.MpAPI`, token);
                await mpConfigs(interaction)
                interaction.followUp({ content: `${Emojis.get(`checker`)} Token MP alterado com sucesso!`, ephemeral: true })
            }
        }
    }
}