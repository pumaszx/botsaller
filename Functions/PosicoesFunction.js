const { ActionRowBuilder, ButtonBuilder } = require("discord.js")
const { eAuto } = require("./EmojiAuto");
const { configuracao } = require("../DataBaseJson")
const { EstatisticasStorm } = require("../index.js")
const { res } = require("../res")

function Posicao1(interaction, client) {

    const aa = configuracao.get(`posicoes`)

    const pos1 = aa?.pos1
    const pos2 = aa?.pos2
    const pos3 = aa?.pos3

    const row4 = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder()
                .setCustomId("Editarprimeiraposicao")
                .setLabel('Editar primeira posicao')
                .setEmoji(eAuto("_lapis_emoji"))
                .setStyle(2),
            new ButtonBuilder()
                .setCustomId("Editarsegundaposicao")
                .setLabel('Editar segunda posicao')
                .setEmoji(eAuto("_lapis_emoji"))
                .setStyle(2),
            new ButtonBuilder()
                .setCustomId("Editarterceiraposicao")
                .setLabel('Editar terceira posicao')
                .setEmoji(eAuto("_lapis_emoji"))
                .setStyle(2),
            new ButtonBuilder()
                .setCustomId("voltar3")
                .setLabel(`Voltar`)
                .setEmoji(eAuto("_back_emoji"))
                .setStyle(2)
        );

    const containerContent = res.main(
        { type: 10, content: `As "posicoes" sao cargos personalizaveis que voce pode definir para que os clientes recebam quando gastam uma certa quantia no servidor.` },
        { type: 14 },
        { type: 10, content: `> **Primeira Colocacao**\n> ${pos1 == undefined ? `Nao configurado` : `Recebe o cargo <@&${pos1.role}> apos gastar \`R$ ${Number(pos1.valor).toLocaleString(`pt-BR`, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\`.`}` },
        { type: 14 },
        { type: 10, content: `> **Segunda Colocacao**\n> ${pos2 == undefined ? `Nao configurado` : `Recebe o cargo <@&${pos2.role}> apos gastar \`R$ ${Number(pos2.valor).toLocaleString(`pt-BR`, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\`.`}` },
        { type: 14 },
        { type: 10, content: `> **Terceira Colocacao**\n> ${pos3 == undefined ? `Nao configurado` : `Recebe o cargo <@&${pos3.role}> apos gastar \`R$ ${Number(pos3.valor).toLocaleString(`pt-BR`, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\`.`}` }
    ).with({
        components: [row4],
        flags: [64]
    });

    interaction.update(containerContent)
}


async function CheckPosition(client) {
    const aa = configuracao.get(`posicoes`)
    if (aa === null) return;
    const { pos1, pos2, pos3 } = aa ?? {};
    await Promise.all(client.guilds.cache.map(async (guild) => {
        await processPosition(pos1, guild);
        await processPosition(pos2, guild);
        await processPosition(pos3, guild);
    }));
    async function processPosition(pos, guild) {
        if (!pos) return;

        const role = guild.roles.cache.get(pos.role);
        const aa = await EstatisticasStorm.GastouMais(null, Number(pos.valor));
        try {
            const members = await guild.members.fetch({ user: aa.map(user => user.userid) });

            for (const user of aa) {
                const member = members.get(user.userid);
                if (member && !member.roles.cache.has(role.id)) {
                    await member.roles.add(role.id).catch(() => {});
                }
            }
        } catch (error) {}
    }
}

module.exports = { Posicao1, CheckPosition }
