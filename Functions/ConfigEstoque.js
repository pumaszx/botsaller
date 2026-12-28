const { ActionRowBuilder, ButtonBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { QuickDB } = require("../Lib/quickdb-shim");
const { res } = require("../res");
const { produtos } = require("../DataBaseJson");
const { isInfinito, isCaixa, MAX_QTD_INFINITO } = require("./EstoqueInfinito");
const db = new QuickDB();
const emojis = require("../DataBaseJson/emojis.json");

const Emojis = {
    get: (name) => emojis[name] || ""
};

function getEmojiObject(emojiStr) {
    if (!emojiStr || emojiStr === "") { const _id = String(Emojis.get('caixagrande') || '').match(/\d+/)?.[0]; return _id ? { id: _id } : undefined; }
    if (/^\d+$/.test(emojiStr)) return { id: emojiStr };
    const match = emojiStr.match(/<a?:\w+:(\d+)>/);
    if (match) return { id: match[1] };
    return { name: emojiStr };
}

function MessageStock(interaction, stat, prod, camp, update, reply) {

    const campoObj = (produtos.get(`${prod}.Campos`) || []).find(c => c.Nome === camp);
    const infinito = isInfinito(campoObj);
    const textoInfinito = infinito
        ? `\n> ${Emojis.get('infinity') || ''} **Estoque infinito ATIVADO** (limite de \`${MAX_QTD_INFINITO}\` por compra). Os itens adicionados ficam guardados, mas nao sao usados enquanto o modo infinito estiver ligado.`
        : `\n> ${Emojis.get('infinity') || ''} Estoque infinito: desativado.`;

    const caixa = isCaixa(campoObj);
    const qtdItens = Array.isArray(campoObj?.estoque) ? campoObj.estoque.length : 0;
    const textoCaixa = `### ${Emojis.get('caixa') || ''} Caixa Misteriosa\n`
        + `> Vende **caixas com prêmios variados** (ex.: Caixa Pix, Caixa Premium)? Coloque todos os prêmios no estoque e deixe o bot misturar.\n`
        + `> **Sorteio automático:** ${caixa ? `${Emojis.get('ligado') || ''} **Ligado**, cada compra recebe prêmios sorteados do estoque restante.` : `${Emojis.get('desligado') || ''} Desligado, a entrega segue a ordem do estoque.`}\n`
        + `> **Embaralhar agora:** mistura os \`${qtdItens}\` itens atuais na hora.`;

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("Voltar10")
            .setLabel('Voltar')
            .setEmoji(eAuto("_back_emoji"))
            .setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `-# ${prod} > ${camp} > Gerenciar Estoque` },
        { type: 14 },
        { type: 10, content: `**Selecione o metodo de adicao de estoque**\n> Escolha como deseja adicionar itens ao estoque deste campo.${textoInfinito}` },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 2,
                    style: 2,
                    label: "Adicionar",
                    custom_id: "addestoque1",
                    emoji: eAuto("_add_emoji")
                },
                {
                    type: 2,
                    style: 2,
                    label: "Enviar arquivo",
                    custom_id: "estoquearquivo",
                    emoji: eAuto("arquivos")
                },
                {
                    type: 2,
                    style: 2,
                    label: "Estoque fantasma",
                    custom_id: "estoquefantasma",
                    emoji: eAuto("caixa")
                },
                {
                    type: 2,
                    style: infinito ? 4 : 2,
                    label: infinito ? "Desativar infinito" : "Estoque infinito",
                    custom_id: "estoqueinfinito",
                    emoji: eAuto("repost_emoji")
                }
            ]
        },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 2,
                    style: 2,
                    label: "Ver estoque",
                    custom_id: "estoquedsadas",
                    emoji: getEmojiObject(Emojis.get('lupa'))
                },
                {
                    type: 2,
                    style: 2,
                    label: "Limpar estoque",
                    custom_id: "cleanestoquecampos",
                    emoji: getEmojiObject(Emojis.get('_trash_emoji'))
                }
            ]
        },
        { type: 14 },
        { type: 10, content: textoCaixa },
        {
            type: 1,
            components: [
                {
                    type: 2,
                    style: 1,
                    label: "Embaralhar agora",
                    custom_id: "caixa_embaralhar",
                    disabled: infinito || qtdItens < 2,
                    emoji: eAuto("caixa") || eAuto("repost_emoji")
                },
                {
                    type: 2,
                    style: caixa ? 3 : 2,
                    label: caixa ? "Sorteio automático: ON" : "Sorteio automático: OFF",
                    custom_id: "caixa_modo",
                    disabled: infinito,
                    emoji: eAuto(caixa ? "ligado" : "desligado")
                }
            ]
        }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    if (stat == 1) {
        if (update !== true) {
            interaction.reply({ ...containerContent, fetchReply: true, ephemeral: true }).then(async msg => {
                const message = await interaction.fetchReply();
                db.set(message.id, { name: prod, camposelect: camp });
            });
        } else {
            if (reply !== true) {
                interaction.update(containerContent).then(async () => {
                    db.set(interaction.message.id, { name: prod, camposelect: camp });
                });
            } else {
                interaction.reply({ ...containerContent, fetchReply: true, ephemeral: true }).then(async msg => {
                    const message = await interaction.fetchReply();
                    db.set(message.id, { name: prod, camposelect: camp });
                });
            }
        }
    } else {
        interaction.update(containerContent);
    }
}

module.exports = {
    MessageStock
};
