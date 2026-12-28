const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { configuracao, produtos, Emojis } = require("../../DataBaseJson");
const { agendarRepostagem, pararRepostagem } = require("../../Functions/repostagem");
const { res } = require("../../res");
const moment = require('moment-timezone');

module.exports = {
    name: `interactionCreate`,

    run: async (interaction, client) => {
        if (!interaction.isButton()) return;

        if (interaction.customId === "desabilityRepost" || interaction.customId === "enableRepost") {
            const currentStatus = configuracao.get(`Repostagem.Status`);
            const newStatus = !currentStatus;

            configuracao.set(`Repostagem.Status`, newStatus);

            const containerContent = await criarContainerRepostagem(interaction, client, newStatus);

            await interaction.update(containerContent);

            console.log(`Repostagem ${newStatus ? `habilitada` : 'desabilitada'} por ${interaction.user.tag} (${interaction.user.id})`);

            if (newStatus) {
                agendarRepostagem(client);
            } else {
                pararRepostagem();
            }
        }
    }
};

async function criarContainerRepostagem(interaction, client, currentStatus) {
    const repostagemHora = configuracao.get(`Repostagem.Hora`) || "00:01";
    const currentTime = moment.tz("America/Sao_Paulo");

    const [hours, minutes] = repostagemHora.split(':').map(Number);
    let nextExecutionTime = moment.tz("America/Sao_Paulo").set({ hour: hours, minute: minutes, second: 0, millisecond: 0 });

    if (nextExecutionTime.isBefore(currentTime)) {
        nextExecutionTime.add(1, 'day');
    }

    const nextExecutionTimestamp = Math.floor(nextExecutionTime.valueOf() / 1000);
    const todosProdutos = await produtos.all();

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('voltarautomaticos')
            .setLabel(`Voltar`)
            .setEmoji(Emojis.get(`_back_emoji`) || '')
            .setStyle(ButtonStyle.Secondary)
    );

    return res.main(
        { type: 10, content: `-# Painel > Acoes Automaticas > Repostagem Automatica` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get(`repost_emoji`)} Repostagem Automatica de Produtos` },
        { type: 10, content: `> Seu ${client.user.username} vai repostar seus produtos periodicamente, apagando a mensagem antiga e enviando-a novamente, para evitar denuncias nas mensagens.\n\n> **Observacao:** O sistema ajustara automaticamente o intervalo e a frequencia dos reposts, considerando o fluxo de interacoes e a quantidade de produtos postados.` },
        { type: 14 },
        { type: 10, content: `**Configuracoes Atuais:**\n> **Produtos em repostagem:** \`${todosProdutos.length}\`\n> **Status:** ${currentStatus ? `${Emojis.get(`ligado`)} \`Ativado\`` : `${Emojis.get(`desligado`)} \`Desativado\``}\n> **Horario configurado:** \`${repostagemHora}\`\n> **Proxima execucao:** ${currentStatus ? `\`${nextExecutionTime.format(`DD/MM/YYYY HH:mm:ss`)}\`` : `\`Desativado\``}\n> **Tempo restante:** ${currentStatus ? `<t:${nextExecutionTimestamp}:R>` : `\`Desativado\``}` },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 2,
                    style: currentStatus ? 4 : 3,
                    label: currentStatus ? "Desabilitar funcao" : "Habilitar funcao",
                    emoji: { id: Emojis.get('_settings_emoji')?.match(/:(\d+)>/)?.[1] || "1259569896472182784", name: "icon" },
                    custom_id: currentStatus ? "desabilityRepost" : "enableRepost"
                },
                {
                    type: 2,
                    style: 2,
                    label: "Definir horario",
                    emoji: { id: Emojis.get('relogio')?.match(/:(\d+)>/)?.[1] || "1241819612044197949", name: "icon" },
                    custom_id: "setTimeRepost",
                    disabled: !currentStatus
                }
            ]
        }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });
}
