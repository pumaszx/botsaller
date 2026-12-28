
const Discord = require("discord.js")
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js")
const { produtos, configuracao } = require("../../DataBaseJson");
const { QuickDB } = require("../../Lib/quickdb-shim");
const { GerenciarCampos, GerenciarCampos2 } = require("../../Functions/GerenciarCampos");
const { MessageStock } = require("../../Functions/ConfigEstoque.js");
const { isInfinito, estoqueDisponivel, estoqueLabel, retirarItens } = require("../../Functions/EstoqueInfinito");
const { MessageCreate, UpdateMessageProduto } = require("../../Functions/SenderMessagesOrUpdates");
const db = new QuickDB();
const emojis = require("../../DataBaseJson/emojis.json");

const Emojis = {
    get: (name) => emojis[name] || ""
};


module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {

        if (interaction.isChannelSelectMenu()) {

            if (interaction.customId == 'selecionarcanalpostar') {

                MessageCreate(interaction, client)






            }

        }


        if (interaction.type == Discord.InteractionType.ModalSubmit) {
            if (interaction.customId === 'awdawdawdawdadawdawfewfryty565') {

                let a1 = interaction.fields.getTextInputValue('tokenMP');
                const ggg = await db.get(interaction.message.id)



                const selectaaa = new Discord.ChannelSelectMenuBuilder()
                    .setCustomId('selecionarcanalpostar')
                    .setPlaceholder(`Clique aqui para selecionar`)
                    .setChannelTypes(Discord.ChannelType.GuildText)

                const row1 = new ActionRowBuilder()
                    .addComponents(selectaaa);

                interaction.reply({ components: [row1], content: `${Emojis.get(`info`)} Selecione o canal onde quer postar a mensagem.`, ephemeral: true, })


                if (a1 == '') a1 = '#0cd4cc'

                db.set(`${interaction.user.id}_colocarvenda`, { produto: ggg.name, colorembed: a1 })


            } else if (interaction.customId === 'awdawdawdawdawdwadwadawdwaadawdawfewfryty565') {
                let a1 = interaction.fields.getTextInputValue('tokenMP');
                let a2 = interaction.fields.getTextInputValue('tokenMP2');
                let a3 = interaction.fields.getTextInputValue('tokenMP3');
                let a4 = interaction.fields.getTextInputValue('tokenMP4');

                if (a4 !== ``) {
                    const hexColorRegex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

                    if (!hexColorRegex.test(a4)) return interaction.reply({ content: `${Emojis.get(`negative`)} | Codigo Hex Color invalido.`, ephemeral: true })
                }

                const ggg = await db.get(interaction.message.id)

                if (a3 !== '') {
                    if (a3 !== 'verde' && a3 !== 'azul' && a3 !== 'cinza' && a3 !== `vermelho`) return interaction.reply({ content: `${Emojis.get(`negative`)} Voce interagiu incorretamente no estilo do Button`, ephemeral: true })
                } else {
                    a3 = 'cinza'
                }

                if (a1 == '') a1 = '<:carrin:1191792807451562004>'

                if (a2 == '') a2 = 'Comprar'

                if (a4 == '') a4 = '#2F3136'


                const emojiRegex = /^<:.+:\d+>$|^<a:.+:\d+>$|^\p{Emoji}$/u;
                if (!emojiRegex.test(a1)) {
                    a1 = '<:carrin:1191792807451562004>';
                }


                db.set(`${interaction.user.id}_colocarvenda`, { produto: ggg.name, emoji: a1, textobutton: a2, estilobutton: a3, colorembed: a4 })

                const selectaaa = new Discord.ChannelSelectMenuBuilder()
                    .setCustomId('selecionarcanalpostar')
                    .setPlaceholder('Clique aqui para selecionar')
                    .setChannelTypes(Discord.ChannelType.GuildText)

                const row1 = new ActionRowBuilder()
                    .addComponents(selectaaa);

                interaction.reply({ components: [row1], content: `Selecione o canal onde quer postar a mensagem.`, ephemeral: true, })


            }


            if (interaction.customId.startsWith('wdawdawdawdwadadsadawdwadwdw')) {

                let a1 = interaction.fields.getTextInputValue('tokenMP');
                if (a1 !== `sim`) return interaction.reply({ content: `${Emojis.get(`negative`)} | Acao nao validada para realizar reembolso.`, ephemeral: true })
                const id = interaction.customId.split(`_`)[1]

                await interaction.reply({ content: `${Emojis.get(`loading`)} | Estornando pagamento...`, ephemeral: true })

                const axios = require('axios');
                const refundResponse = await axios.post(`https://api.mercadopago.com/v1/payments/${id}/refunds`, {}, {
                    headers: {
                        'Authorization': `Bearer ${configuracao.get('pagamentos.MpAPI')}`
                    }
                });

                interaction.message.edit({ content: `${Emojis.get(`checker`)} | Pagamento estornado com sucesso. ( Responsavel: ${interaction.user} )`, components: [] })
                interaction.editReply({ content: `${Emojis.get(`checker`)} | Pagamento estornado com sucesso. ( Responsavel: ${interaction.user} )` })
            }

        }


        if (interaction.isButton()) {

            if (interaction.customId.startsWith(`refoundd_`)) {

                const modalaAA = new ModalBuilder()
                    .setCustomId(`wdawdawdawdwadadsadawdwadwdw_${interaction.customId.split(`_`)[1]}`)
                    .setTitle(`Estorno de pagamento`);

                const newnameboteN = new TextInputBuilder()
                    .setCustomId('tokenMP')
                    .setLabel(`Confirmacao de estorno`)
                    .setPlaceholder(`digite 'sim' para confirmar.`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)


                const firstActionRow3 = new ActionRowBuilder().addComponents(newnameboteN)


                modalaAA.addComponents(firstActionRow3);
                await interaction.showModal(modalaAA);





            }



            // Alterna a exibicao das opcoes: botao "Ver opcoes" <-> select direto na mensagem de venda
            if (interaction.customId == `modoopcoesproduto`) {
                const ggg = await db.get(interaction.message.id)
                if (!ggg || !produtos.get(ggg.name)) {
                    return interaction.reply({ content: `${Emojis.get(`negative`)} Produto nao encontrado.`, ephemeral: true })
                }
                const atual = produtos.get(`${ggg.name}.Config.modoOpcoes`) === 'select' ? 'select' : 'botao'
                const novo = atual === 'select' ? 'botao' : 'select'
                produtos.set(`${ggg.name}.Config.modoOpcoes`, novo)

                // Atualiza o painel e ja sincroniza as mensagens de venda postadas
                const { GerenciarProduto } = require("../../Functions/CreateProduto");
                await GerenciarProduto(interaction, 2, ggg.name)
                UpdateMessageProduto(client, ggg.name).catch(() => {})
                return interaction.followUp({
                    content: `${Emojis.get(`checker`)} Exibicao das opcoes alterada para **${novo === 'select' ? 'Select direto na mensagem' : 'Botao "Ver opcoes"'}**. As mensagens de venda ja postadas estao sendo atualizadas.`,
                    ephemeral: true
                }).catch(() => {})
            }

            if (interaction.customId == `syncproduto`) {
                const ggg = await db.get(interaction.message.id)

                await interaction.reply({ content: `${Emojis.get(`loading`)} Sincronizando mensagens...`, ephemeral: true }).then(async msg => {
                    await UpdateMessageProduto(client, ggg.name)
                    msg.edit({ content: `${Emojis.get(`checker`)} Mensagens sincronizadas.` })
                })
            }

            
            if (interaction.customId == `verpreviewproduto`) {
                const ggg = await db.get(interaction.message.id)
                const produtoData = produtos.get(ggg.name)
                
                if (!produtoData || produtoData.Campos.length === 0) {
                    return interaction.reply({ content: `${Emojis.get(`negative`)} Configure pelo menos um campo antes de ver o preview.`, ephemeral: true })
                }

                const { res } = require("../../res");
                
                
                const { montarCorpoV2 } = require("../../Functions/SenderMessagesOrUpdates");
                const itensContainer = montarCorpoV2(produtoData, ggg.name, {
                    guildName: interaction.guild?.name,
                    preview: true
                });

                const payload = res.main(...itensContainer).with({
                    components: [],
                    flags: [64]
                });
                try { require("../../Functions/SenderMessagesOrUpdates").aplicarCorLayout(payload); } catch (_) {}

                await interaction.reply(payload);
            }


            if (interaction.customId == `colocarvenda`) {

                const ggg = await db.get(interaction.message.id)

                const gg2 = produtos.get(`${ggg.name}.Campos`)

                if (gg2.length == 0) return interaction.reply({ content: `${Emojis.get(`negative`)} | Nenhum campo foi configurado.`, ephemeral: true })

                if (gg2.length > 1) {

                    const modalaAA = new ModalBuilder()
                        .setCustomId('awdawdawdawdadawdawfewfryty565')
                        .setTitle(`Personalizacao Opcional`);

                    const newnameboteN = new TextInputBuilder()
                        .setCustomId('tokenMP')
                        .setLabel(`COR DO EMBED`)
                        .setPlaceholder(`Insira aqui um codigo Hex Color, ex: FFFFFF`)
                        .setStyle(TextInputStyle.Short)
                        .setRequired(false)


                    const firstActionRow3 = new ActionRowBuilder().addComponents(newnameboteN)



                    modalaAA.addComponents(firstActionRow3);
                    await interaction.showModal(modalaAA);
                } else {

                    const modalaAA = new ModalBuilder()
                        .setCustomId('awdawdawdawdawdwadwadawdwaadawdawfewfryty565')
                        .setTitle(`Personalizacao Opcional`);

                    const newnameboteN = new TextInputBuilder()
                        .setCustomId('tokenMP')
                        .setLabel(`EMOJI`)
                        .setPlaceholder(`Insira aqui um id ou nome de emoji personalizado`)
                        .setStyle(TextInputStyle.Short)
                        .setRequired(false)

                    const newnameboteN2 = new TextInputBuilder()
                        .setCustomId('tokenMP2')
                        .setLabel(`TEXTO DO BOTAO`)
                        .setPlaceholder(`Insira aqui nome personalizado, ex: Comprar`)
                        .setStyle(TextInputStyle.Short)
                        .setRequired(false)

                    const newnameboteN3 = new TextInputBuilder()
                        .setCustomId('tokenMP3')
                        .setLabel(`ESTILO DO BOTAO`)
                        .setPlaceholder(`Insira aqui, verde, azul, cinza ou vermelho.`)
                        .setStyle(TextInputStyle.Short)
                        .setRequired(false)

                    const newnameboteN4 = new TextInputBuilder()
                        .setCustomId('tokenMP4')
                        .setLabel(`COR DO EMBED`)
                        .setPlaceholder(`Insira aqui um codigo Hex Color, ex: FFFFFF`)
                        .setStyle(TextInputStyle.Short)
                        .setRequired(false)


                    const firstActionRow3 = new ActionRowBuilder().addComponents(newnameboteN)
                    const firstActionRow4 = new ActionRowBuilder().addComponents(newnameboteN2)
                    const firstActionRow5 = new ActionRowBuilder().addComponents(newnameboteN3)
                    const firstActionRow6 = new ActionRowBuilder().addComponents(newnameboteN4)



                    modalaAA.addComponents(firstActionRow3, firstActionRow4, firstActionRow5, firstActionRow6);
                    await interaction.showModal(modalaAA);





                }

            }
        }

    }
}