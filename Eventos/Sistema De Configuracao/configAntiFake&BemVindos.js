const { EmojisHelper: Emojis } = require("../../DataBaseJson");
const { ActionRowBuilder, TextInputBuilder, TextInputStyle, InteractionType, ModalBuilder } = require("discord.js");
const { configuracao } = require("../../DataBaseJson");

module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {

        if (interaction.isButton() || interaction.isStringSelectMenu()) {
            if (interaction.customId === 'personalizarantifake' || (interaction.customId === 'configuracoes_menu' && interaction.values?.[0] === 'personalizarantifake')) {
                const modalaAA = new ModalBuilder()
                    .setCustomId('joaozinhoAntiFake')
                    .setTitle(`Configurar anti fake`);

                const newnameboteN = new TextInputBuilder()
                    .setCustomId('tokenMP')
                    .setLabel(`QUANTIDADE DE DIAS MINIMA PARA ENTRAR`)
                    .setPlaceholder(`Digite "nao" para desativar, serve para todos os campos.`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)

                const newnameboteN2 = new TextInputBuilder()
                    .setCustomId('tokenMP2')
                    .setLabel(`LISTA DE STATUS QUE DESEJA BLOQUEAR`)
                    .setPlaceholder(`Digite separado por virgual os status das contas que deseja punir se detectadas.`)
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(true)
                    .setMaxLength(4000)

                const newnameboteN3 = new TextInputBuilder()
                    .setCustomId('tokenMP3')
                    .setLabel(`LISTA DE NOMES QUE DESEJA BLOQUEAR`)
                    .setPlaceholder(`Digite separado por virgual os nomes das contas que deseja punir se detectadas.`)
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(true)
                    .setMaxLength(4000)

                const firstActionRow3 = new ActionRowBuilder().addComponents(newnameboteN);
                const firstActionRow4 = new ActionRowBuilder().addComponents(newnameboteN2);
                const firstActionRow5 = new ActionRowBuilder().addComponents(newnameboteN3);


                modalaAA.addComponents(firstActionRow3, firstActionRow4, firstActionRow5);
                await interaction.showModal(modalaAA);
            }
        }

        if (interaction.type == InteractionType.ModalSubmit) {

            if (interaction.customId === 'joaozinhoAntiFake') {
                const title = interaction.fields.getTextInputValue('tokenMP');
                const title2 = interaction.fields.getTextInputValue('tokenMP2');
                const title3 = interaction.fields.getTextInputValue('tokenMP3');


                if (title !== 'nao') {
                    if (!isNaN(title)) {
                        configuracao.set(`AntiFake.diasminimos`, Number(title))
                    } else {
                        interaction.reply({ content: `${Emojis.get('negative') || ''} | Voce colocou um numero incorreto nos dias!`, ephemeral: true })
                        return
                    }
                } else {
                    configuracao.set(`AntiFake.diasminimos`, 0)
                }


                if (title2 !== 'nao') {

                    const stringSemEspacos = title2.replace(/\s/g, '');
                    const arrayDeBancos = stringSemEspacos.split(',');
                    configuracao.set(`AntiFake.status`, arrayDeBancos)
                }


                if (title3 !== 'nao') {

                    const stringSemEspacos = title3.replace(/\s/g, '');
                    const arrayDeBancos = stringSemEspacos.split(',');
                    configuracao.set(`AntiFake.nomes`, arrayDeBancos)
                }


                interaction.reply({ content: `${Emojis.get('checker') || ''} | Todas configuracoes de Anti-Fake foram configuradas com sucesso!`, ephemeral: true })


            }

        }


    }
}