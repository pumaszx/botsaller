const { EmojisHelper: Emojis } = require("../DataBaseJson");
const { eAuto } = require("./EmojiAuto");
const { ActionRowBuilder, ButtonBuilder } = require("discord.js");
const { produtos, configuracao } = require("../DataBaseJson");
const { res } = require("../res");
const { isInfinito, estoqueDisponivel, estoqueLabel, retirarItens } = require("./EstoqueInfinito");
const { QuickDB } = require("../Lib/quickdb-shim");
const db = new QuickDB();

async function GerenciarProduto(interaction, status, produtoname) {
    
    const ggg = produtos.get(produtoname);

    
    const totalCampos = ggg.Campos.length;
    const totalCupons = ggg.Cupom.length;
    
    
    let estoqueTotal = 0;
    let temInfinito = false;
    ggg.Campos.forEach(campo => {
        if (isInfinito(campo)) temInfinito = true;
        else estoqueTotal += campo.estoque.length;
    });
    if (temInfinito) estoqueTotal = estoqueTotal > 0 ? `${estoqueTotal} + ∞` : `∞`;

    
    const modoSelect = ggg.Config.modoOpcoes === 'select';

    const dataCriacao = ggg.Config.dataCriacao || Date.now();
    const dataFormatada = `<t:${Math.floor(dataCriacao / 1000)}:R>`;

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("voltar3")
            .setLabel("Voltar")
            .setEmoji(eAuto("_back_emoji"))
            .setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Loja > Produtos > ${ggg.Config.name}` },
        { type: 14 },
        { type: 10, content: `**Informacoes do produto**\n> **Nome:** \`${ggg.Config.name}\`\n> **Tipo de entrega:** \`${ggg.Config.entrega === 'Sim' ? 'Automatica' : `Manual`}\`\n> **Banner:** \`${ggg.Config.banner || `Nao configurado`}\`\n> **Exibicao das opcoes:** \`${modoSelect ? `Select direto na mensagem` : `Botao "Ver opcoes"`}\`${totalCampos > 1 ? `` : ` (vale para produtos com 2+ campos)`}` },
        { type: 14 },
        { type: 10, content: `**Descricao**` },
        { type: 10, content: `\`\`\`${ggg.Config.desc || `Sem descricao`}\`\`\`` },
        { type: 14 },
        { type: 10, content: `**Gerenciamento**\n> Criado em: ${dataFormatada}\n> **Campos:** \`${totalCampos}\` | **Estoque:** \`${estoqueTotal}\`\n> **Cupons:** \`${totalCupons}\`` },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 2,
                    style: 2,
                    label: "Editar",
                    custom_id: "editproduto",
                    emoji: eAuto("_lapis_emoji")
                },
                {
                    type: 2,
                    style: 2,
                    label: "Gerenciar Campos",
                    custom_id: "gencampos",
                    emoji: eAuto("_folder_emoji")
                },
                {
                    type: 2,
                    style: 2,
                    label: "Gerenciar Cupons",
                    custom_id: "gencupons",
                    emoji: eAuto("cupom")
                },
                {
                    type: 2,
                    style: modoSelect ? 3 : 2,
                    label: modoSelect ? "Opções: Select" : "Opções: Botão",
                    custom_id: "modoopcoesproduto",
                    emoji: eAuto("_settings_emoji")
                }
            ]
        },
        {
            type: 1,
            components: [
                {
                    type: 2,
                    style: 2,
                    label: "Publicar mensagem",
                    custom_id: "colocarvenda",
                    emoji: eAuto("_send_emoji")
                },
                {
                    type: 2,
                    style: 2,
                    label: "Ver Preview",
                    custom_id: "verpreviewproduto",
                    emoji: eAuto("visivel")
                },
                {
                    type: 2,
                    style: 2,
                    label: "Sincronizar",
                    custom_id: "syncproduto",
                    emoji: eAuto("atualizacoes")
                },
                {
                    type: 2,
                    style: 2,
                    label: "Apagar",
                    custom_id: "excluirproduto",
                    emoji: eAuto("_trash_emoji")
                }
            ]
        }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    try {
        if (status == 1) {
            await interaction.editReply(containerContent);
            await db.set(interaction.message?.id || 'noid', { name: produtoname });
        } else if (status == 2) {
            if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate().catch(() => {});
            await interaction.editReply(containerContent);
            await db.set(interaction.message?.id || 'noid', { name: produtoname });
        } else if (status == 3) {
            if (!interaction.deferred && !interaction.replied) {
                await interaction.reply({ ...containerContent, fetchReply: true, ephemeral: true });
                const message = await interaction.fetchReply();
                await db.set(message.id, { name: produtoname });
            } else {
                await interaction.editReply(containerContent);
            }
        } else if (status == 4) {
            await interaction.editReply(containerContent);
            await db.set(interaction.message?.id || 'noid', { name: produtoname });
        }
    } catch (e) {
        try { await interaction.followUp({ content: `${Emojis.get('negative') || ''} Erro ao abrir gerenciamento do produto.`, ephemeral: true }); } catch {}
    }
}

module.exports = {
    GerenciarProduto,
};
