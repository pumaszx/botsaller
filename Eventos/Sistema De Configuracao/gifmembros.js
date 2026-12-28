const { ModalBuilder, TextInputBuilder, ActionRowBuilder, TextInputStyle, InteractionType, ButtonBuilder, ButtonStyle, EmbedBuilder } = require("discord.js");
const { eAuto } = require("../../Functions/EmojiAuto");
const auth02 = require("../../Lib/Auth02Client");
const fs = require('fs');
const path = require('path');
const { Emojis } = require("../../DataBaseJson/index");

const dbPathAuth = path.join(__dirname, "..", "..", "DataBaseJson", "configauth02api.json");
const GIFT_MAX = 500; // mesmo limite da Dashboard

module.exports = {
    name: 'interactionCreate',

    async run(interaction, client) {

        // Botao "Criar GIF de membro" -> pergunta quantos membros o GIF vai ter
        if (interaction.isButton() && interaction.customId === 'criar_gif_membro_auth02') {
            const modal = new ModalBuilder()
                .setCustomId('modal_criar_gif_membro')
                .setTitle('Criar GIF de membro');

            const inputQtd = new TextInputBuilder()
                .setCustomId('gif_qtd_input')
                .setLabel('QUANTOS MEMBROS TERA O GIF?')
                .setPlaceholder(`Ex: 50 (maximo ${GIFT_MAX})`)
                .setStyle(TextInputStyle.Short)
                .setRequired(true);

            modal.addComponents(new ActionRowBuilder().addComponents(inputQtd));
            return await interaction.showModal(modal);
        }

        if (interaction.type === InteractionType.ModalSubmit && interaction.customId === 'modal_criar_gif_membro') {
            await interaction.deferReply({ ephemeral: true });

            const bruto = interaction.fields.getTextInputValue('gif_qtd_input').trim();
            const quantidade = /^\d+$/.test(bruto) ? parseInt(bruto, 10) : NaN;
            const neg = Emojis.get('negative') || '';

            if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > GIFT_MAX) {
                return interaction.editReply(`${neg} Informe uma quantidade valida, de 1 a ${GIFT_MAX}.`);
            }

            try {
                if (!fs.existsSync(dbPathAuth)) {
                    return interaction.editReply(`${neg} Configure o Bot Auth02 primeiro!`);
                }
                const config = JSON.parse(fs.readFileSync(dbPathAuth, 'utf-8'));
                const botId = String(config.bot_id || '').trim();
                if (!botId) return interaction.editReply(`${neg} Configure o Bot Auth02 primeiro!`);

                // So deixa criar se ele tiver esses membros verificados (a Dashboard confere de novo)
                const infoRes = await auth02.call('info', { bot_id: botId }, 15000);
                if (!infoRes.ok) return interaction.editReply(`${neg} **Erro na API:** ${infoRes.data.message || 'Falha desconhecida'}`);
                const disponiveis = infoRes.data.membros || 0;

                if (quantidade > disponiveis) {
                    return interaction.editReply(`${neg} Voce quer \`${quantidade}\` membros, mas so tem \`${disponiveis}\` verificados ativos.`);
                }

                const res = await auth02.call('gift-criar', {
                    bot_id: botId,
                    quantidade,
                    criado_por: interaction.user.id
                }, 20000);

                if (!res.ok) return interaction.editReply(`${neg} **Nao foi possivel criar o GIF:** ${res.data.message || 'Falha desconhecida'}`);

                // Se a Dashboard nao devolver o link (DASHBOARD_PUBLIC_URL ausente), monta pelo mesmo dominio da verificacao
                let link = res.data.link;
                if (!link) {
                    const redirect = auth02.redirectUrl();
                    if (redirect) link = `${new URL(redirect).origin}/gift/${res.data.codigo}`;
                }
                if (!link) return interaction.editReply(`${neg} GIF criado, mas a Dashboard nao tem URL publica configurada para gerar o link.`);

                const expira = res.data.expira_em ? Math.floor(new Date(res.data.expira_em).getTime() / 1000) : null;

                const embed = new EmbedBuilder()
                    .setTitle(`${Emojis.get('checker') || ''} GIF de membro criado`)
                    .setColor('#2b2d31')
                    .setDescription(
                        `Abra o link abaixo e siga os passos:\n` +
                        `> **1.** Informe o ID do servidor\n> **2.** Adicione o bot ao servidor (a pagina confere sozinha)\n> **3.** Clique em liberar os membros\n\n` +
                        `Os membros entram um por vez e leva alguns minutos. Depois de iniciar, quem usa o link pode fechar a pagina: a puxada continua e o mesmo link mostra o andamento.`
                    )
                    .addFields(
                        { name: 'Membros no GIF', value: `\`${res.data.quantidade}\``, inline: true },
                        { name: 'Expira', value: expira ? `<t:${expira}:R>` : '`7 dias`', inline: true }
                    )
                    .setFooter({ text: 'Quem tiver este link consegue resgatar os membros. Compartilhe so com quem for usar.' })
                    .setTimestamp();

                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setEmoji(eAuto("galeria")).setLabel('Abrir GIF').setStyle(ButtonStyle.Link).setURL(link)
                );

                return interaction.editReply({ content: '', embeds: [embed], components: [row] });
            } catch (err) {
                console.error('Erro ao criar GIF de membro:', err.message);
                return interaction.editReply(`${neg} **Falha ao criar o GIF:** \`${err.message}\``);
            }
        }
    }
};
