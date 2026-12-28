const { ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ChannelSelectMenuBuilder, ChannelType, EmbedBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { res } = require("../res");
const { configuracao } = require("../DataBaseJson");
const emojis = require("../DataBaseJson/emojis.json");

const Emojis = {
    get: (name) => emojis[name] || ""
};


async function PainelSolicitarStock(interaction, client) {
    const canalLogs = configuracao.get(`solicitarStock.canalLogs`);
    const canalLogsMencao = canalLogs ? `<#${canalLogs}>` : 'Nao configurado';

    const rowBotoes = new ActionRowBuilder().addComponents(
        (() => { const b = new ButtonBuilder().setCustomId("stock_definir_canal").setLabel(`Definir canal de logs`).setStyle(2); const e = Emojis.get('logss'); if (e) b.setEmoji(e); return b; })(),
        (() => { const b = new ButtonBuilder().setCustomId("stock_configurar_embed").setLabel(`Configurar Embed`).setStyle(2); const e = Emojis.get('_lapis_emoji'); if (e) b.setEmoji(e); return b; })()
    );

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("voltar3").setLabel(`Voltar`).setEmoji(eAuto("_back_emoji")).setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Sistema de Vendas > Solicitar Stock` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get(`caixagrande`)} Painel de Solicitar Stock` },
        { type: 10, content: `Configure o painel de solicitacao de estoque para sua equipe.` },
        { type: 14 },
        { type: 10, content: `> **Canal de Logs:** ${canalLogsMencao}` },
        { type: 14 },
        { type: 10, content: `-# Utilize os botoes abaixo para configurar o painel.` }
    ).with({ components: [rowBotoes, rowVoltar], flags: [64] });

    if (interaction.message == undefined) interaction.reply(containerContent);
    else interaction.update(containerContent);
}


async function PaginaDefinirCanalStock(interaction) {
    const rowCanal = new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder().setCustomId("stock_select_canal_logs").setPlaceholder('Selecione o canal de logs...').setChannelTypes(ChannelType.GuildText)
    );
    const rowVoltar = new ActionRowBuilder().addComponents(
        (() => { const b = new ButtonBuilder().setCustomId("stock_voltar_painel").setLabel(`Voltar`).setStyle(2); const e = Emojis.get('_back_emoji'); if (e) b.setEmoji(e); return b; })()
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Solicitar Stock > Definir Canal` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get(`logss`)} Definir Canal de Logs` },
        { type: 10, content: `Selecione o canal onde as solicitacoes de estoque serao enviadas.` }
    ).with({ components: [rowCanal, rowVoltar], flags: [64] });

    interaction.update(containerContent);
}


async function PaginaConfigurarEmbed(interaction, client) {
    const embedConfig = configuracao.get('solicitarStock.embed') || {};
    const botaoConfig = configuracao.get('solicitarStock.botao') || {};

    const rowBotoes = new ActionRowBuilder().addComponents(
        (() => { const b = new ButtonBuilder().setCustomId("stock_enviar").setLabel(`Enviar`).setStyle(2); const e = Emojis.get('_send_emoji'); if (e) b.setEmoji(e); return b; })(),
        (() => { const b = new ButtonBuilder().setCustomId("stock_resetar").setLabel(`Resetar`).setStyle(2); const e = Emojis.get('negative'); if (e) b.setEmoji(e); return b; })(),
        (() => { const b = new ButtonBuilder().setCustomId("stock_visualizar").setLabel(`Visualizar`).setStyle(2); const e = Emojis.get('lupa'); if (e) b.setEmoji(e); return b; })()
    );

    const rowVoltar = new ActionRowBuilder().addComponents(
        (() => { const b = new ButtonBuilder().setCustomId("stock_voltar_painel").setLabel(`Voltar`).setStyle(2); const e = Emojis.get('_back_emoji'); if (e) b.setEmoji(e); return b; })()
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Solicitar Stock > Configurar Embed` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get(`_lapis_emoji`)} Configurar mensagem de solicitacao` },
        { type: 10, content: `Aqui voce pode configurar a mensagem de solicitacao utilizando os botoes abaixo.` },
        { type: 14 },
        { type: 10, content: `**Informacoes:**\n> Importe um **arquivo JSON**, [clique aqui](https://discord.com) e edite diretamente no site.` },
        { type: 14 },
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: "stock_select_embed",
                placeholder: "Selecione o elemento da embed",
                options: [
                    { label: "Titulo da Embed", description: "Alterar o titulo exibido na embed", value: "titulo", emoji: (Emojis.get('_lapis_emoji') ? { id: Emojis.get('_lapis_emoji').match(/\d+/)?.[0] } : undefined) },
                    { label: "Descricao da Embed", description: "Alterar o texto de descricao na embed", value: "descricao", emoji: (Emojis.get('codigo') ? { id: Emojis.get('codigo').match(/\d+/)?.[0] } : undefined) },
                    { label: "Cor da Embed", description: "Alterar a cor da barra lateral da embed", value: "cor", emoji: (Emojis.get('_pincel_emoji') ? { id: Emojis.get('_pincel_emoji').match(/\d+/)?.[0] } : undefined) },
                    { label: "Imagem da Embed", description: "Alterar a imagem principal exibida na embed", value: "imagem", emoji: (Emojis.get('photo_emoji') ? { id: Emojis.get('photo_emoji').match(/\d+/)?.[0] } : undefined) },
                    { label: "Miniatura da Embed", description: "Alterar a miniatura (thumbnail) exibida na embed", value: "thumbnail", emoji: (Emojis.get('square') ? { id: Emojis.get('square').match(/\d+/)?.[0] } : undefined) }
                ]
            }]
        },
        { type: 14 },
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: "stock_select_botao",
                placeholder: "Selecione o elemento do botao",
                options: [
                    { label: "Mensagem do botao", description: "Muda a mensagem do botao", value: "mensagem", emoji: (Emojis.get('_messages_emoji') ? { id: Emojis.get('_messages_emoji').match(/\d+/)?.[0] } : undefined) },
                    { label: "Emoji do botao", description: "Muda o emoji do botao", value: "emoji", emoji: (Emojis.get('_custom_emoji') ? { id: Emojis.get('_custom_emoji').match(/\d+/)?.[0] } : undefined) },
                    { label: "Cor do botao", description: "Muda a cor do botao", value: "cor", emoji: (Emojis.get('_pincel_emoji') ? { id: Emojis.get('_pincel_emoji').match(/\d+/)?.[0] } : undefined) }
                ]
            }]
        }
    ).with({ components: [rowBotoes, rowVoltar], flags: [64] });

    interaction.update(containerContent);
}


async function PaginaEscolherCanalPostar(interaction) {
    const rowCanal = new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder().setCustomId("stock_select_canal_postar").setPlaceholder('Selecione o canal para postar...').setChannelTypes(ChannelType.GuildText)
    );
    const rowVoltar = new ActionRowBuilder().addComponents(
        (() => { const b = new ButtonBuilder().setCustomId("stock_configurar_embed").setLabel(`Voltar`).setStyle(2); const e = Emojis.get('_back_emoji'); if (e) b.setEmoji(e); return b; })()
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Solicitar Stock > Postar Painel` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get(`_send_emoji`)} Escolher canal para postar` },
        { type: 10, content: `Selecione o canal onde o painel de solicitacao sera postado.` }
    ).with({ components: [rowCanal, rowVoltar], flags: [64] });

    interaction.update(containerContent);
}


async function ModalTituloEmbed(interaction) {
    const embedConfig = configuracao.get('solicitarStock.embed') || {};
    const modal = new ModalBuilder().setCustomId('modal_stock_titulo').setTitle('Configurar Titulo');
    const input = new TextInputBuilder().setCustomId('valor').setLabel('Titulo da Embed').setPlaceholder('Ex: Solicitar Estoque').setStyle(TextInputStyle.Short).setRequired(true).setValue(embedConfig.titulo || '').setMaxLength(256);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}

async function ModalDescricaoEmbed(interaction) {
    const embedConfig = configuracao.get('solicitarStock.embed') || {};
    const modal = new ModalBuilder().setCustomId('modal_stock_descricao').setTitle('Configurar Descricao');
    const input = new TextInputBuilder().setCustomId('valor').setLabel('Descricao da Embed').setPlaceholder('Ex: Clique no botao para solicitar estoque').setStyle(TextInputStyle.Paragraph).setRequired(true).setValue(embedConfig.descricao || '').setMaxLength(2000);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}

async function ModalCorEmbed(interaction) {
    const embedConfig = configuracao.get('solicitarStock.embed') || {};
    const modal = new ModalBuilder().setCustomId('modal_stock_cor').setTitle('Configurar Cor');
    const input = new TextInputBuilder().setCustomId('valor').setLabel('Cor da Embed (Hex)').setPlaceholder('Ex: #5865F2').setStyle(TextInputStyle.Short).setRequired(true).setValue(embedConfig.cor || '').setMaxLength(7);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}

async function ModalImagemEmbed(interaction) {
    const embedConfig = configuracao.get('solicitarStock.embed') || {};
    const modal = new ModalBuilder().setCustomId('modal_stock_imagem').setTitle('Configurar Imagem');
    const input = new TextInputBuilder().setCustomId('valor').setLabel('URL da Imagem').setPlaceholder('Ex: https://exemplo.com/imagem.png').setStyle(TextInputStyle.Short).setRequired(false).setValue(embedConfig.imagem || '').setMaxLength(500);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}

async function ModalThumbnailEmbed(interaction) {
    const embedConfig = configuracao.get('solicitarStock.embed') || {};
    const modal = new ModalBuilder().setCustomId('modal_stock_thumbnail').setTitle('Configurar Miniatura');
    const input = new TextInputBuilder().setCustomId('valor').setLabel('URL da Miniatura').setPlaceholder('Ex: https://exemplo.com/thumb.png').setStyle(TextInputStyle.Short).setRequired(false).setValue(embedConfig.thumbnail || '').setMaxLength(500);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}


async function ModalMensagemBotao(interaction) {
    const botaoConfig = configuracao.get('solicitarStock.botao') || {};
    const modal = new ModalBuilder().setCustomId('modal_stock_botao_msg').setTitle('Configurar Mensagem do Botao');
    const input = new TextInputBuilder().setCustomId('valor').setLabel('Mensagem do Botao').setPlaceholder('Ex: Solicitar Estoque').setStyle(TextInputStyle.Short).setRequired(true).setValue(botaoConfig.mensagem || 'Solicitar Estoque').setMaxLength(80);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}

async function ModalEmojiBotao(interaction) {
    const botaoConfig = configuracao.get('solicitarStock.botao') || {};
    const modal = new ModalBuilder().setCustomId('modal_stock_botao_emoji').setTitle('Configurar Emoji do Botao');
    const input = new TextInputBuilder().setCustomId('valor').setLabel('Emoji do Botao').setPlaceholder('Ex: 📦 ou <:emoji:123456789>').setStyle(TextInputStyle.Short).setRequired(false).setValue(botaoConfig.emoji || '').setMaxLength(100);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}

async function ModalCorBotao(interaction) {
    const botaoConfig = configuracao.get('solicitarStock.botao') || {};
    const modal = new ModalBuilder().setCustomId('modal_stock_botao_cor').setTitle('Configurar Cor do Botao');
    const input = new TextInputBuilder().setCustomId('valor').setLabel('Cor do Botao (1=Azul, 2=Cinza, 3=Verde, 4=Vermelho)').setPlaceholder('Ex: 1').setStyle(TextInputStyle.Short).setRequired(true).setValue(botaoConfig.cor?.toString() || '1').setMaxLength(1);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}


async function VisualizarEmbed(interaction) {
    const embedConfig = configuracao.get('solicitarStock.embed') || {};
    const botaoConfig = configuracao.get(`solicitarStock.botao`) || {};
    
    if (!embedConfig.titulo) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Configure pelo menos o titulo da embed primeiro!`, ephemeral: true });
    }

    const embed = new EmbedBuilder()
        .setTitle(embedConfig.titulo)
        .setDescription(embedConfig.descricao || 'Sem descricao')
        .setColor(embedConfig.cor ? parseInt(embedConfig.cor.replace('#', ''), 16) : 0x5865F2);

    if (embedConfig.imagem) embed.setImage(embedConfig.imagem);
    if (embedConfig.thumbnail) embed.setThumbnail(embedConfig.thumbnail);

    const corBotao = parseInt(botaoConfig.cor) || 1;
    const rowBotao = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("caixa"))
            .setCustomId("stock_preview_btn")
            .setLabel(botaoConfig.mensagem || `Solicitar Estoque`)
            .setStyle(corBotao)
            .setDisabled(true)
    );

    await interaction.reply({ content: `-# Preview do painel:`, embeds: [embed], components: [rowBotao], ephemeral: true });
}


async function PostarPainelStock(interaction, canalId, client) {
    const canalLogs = configuracao.get('solicitarStock.canalLogs');
    const embedConfig = configuracao.get('solicitarStock.embed') || {};
    const botaoConfig = configuracao.get(`solicitarStock.botao`) || {};

    if (!canalLogs) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Configure o canal de logs primeiro!`, ephemeral: true });
    }

    if (!embedConfig.titulo) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Configure a embed primeiro!`, ephemeral: true });
    }

    const canal = await client.channels.fetch(canalId).catch(() => null);
    if (!canal) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Canal nao encontrado!`, ephemeral: true });
    }

    const embed = new EmbedBuilder()
        .setTitle(embedConfig.titulo)
        .setDescription(embedConfig.descricao || 'Clique no botao abaixo para solicitar estoque.')
        .setColor(embedConfig.cor ? parseInt(embedConfig.cor.replace('#', ''), 16) : 0x5865F2);

    if (embedConfig.imagem) embed.setImage(embedConfig.imagem);
    if (embedConfig.thumbnail) embed.setThumbnail(embedConfig.thumbnail);

    const corBotao = parseInt(botaoConfig.cor) || 1;
    const rowBotao = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("caixa"))
            .setCustomId("solicitar_estoque_btn")
            .setLabel(botaoConfig.mensagem || `Solicitar Estoque`)
            .setStyle(corBotao)
    );

    await canal.send({ embeds: [embed], components: [rowBotao] });
    
    const containerSucesso = res.main(
        { type: 10, content: `-# Painel > Solicitar Stock` },
        { type: 14 },
        { type: 10, content: `${Emojis.get(`checker`)} **Painel postado com sucesso!**` },
        { type: 10, content: `> O painel foi enviado em <#${canalId}>` }
    ).with({ components: [], flags: [64] });

    await interaction.update(containerSucesso);
}


async function ResetarConfiguracoes(interaction, client) {
    configuracao.delete('solicitarStock.embed');
    configuracao.delete(`solicitarStock.botao`);
    await interaction.reply({ content: `${Emojis.get(`checker`)} | Configuracoes resetadas!`, ephemeral: true });
}


async function ModalSolicitarEstoque(interaction) {
    const modal = new ModalBuilder().setCustomId('modal_solicitar_estoque').setTitle('Solicitar Estoque');
    const produtoInput = new TextInputBuilder().setCustomId('stock_produto').setLabel('Nome do Produto').setPlaceholder('Ex: Nitro Gaming').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100);
    const quantidadeInput = new TextInputBuilder().setCustomId('stock_quantidade').setLabel('Quantidade').setPlaceholder('Ex: 10').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(10);
    modal.addComponents(
        new ActionRowBuilder().addComponents(produtoInput),
        new ActionRowBuilder().addComponents(quantidadeInput)
    );
    await interaction.showModal(modal);
}


async function EnviarLogSolicitacao(interaction, client) {
    const canalLogsId = configuracao.get(`solicitarStock.canalLogs`);
    if (!canalLogsId) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Canal de logs nao configurado!`, ephemeral: true });
    }

    const canal = await client.channels.fetch(canalLogsId).catch(() => null);
    if (!canal) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Canal de logs nao encontrado!`, ephemeral: true });
    }

    const produto = interaction.fields.getTextInputValue('stock_produto');
    const quantidade = interaction.fields.getTextInputValue(`stock_quantidade`);

    const embed = new EmbedBuilder()
        .setTitle(`${Emojis.get(`caixagrande`)} Nova Solicitacao de Estoque`)
        .setDescription(`o Usuario ${interaction.user} Solicitou Stock Utilizando o Sistema Veja os detalhes do pedido Logo Abaixo.`)
        .setColor(0x5865F2)
        .addFields(
            { name: `${Emojis.get(`user`)} Usuario`, value: `${interaction.user} (\`${interaction.user.id}\`)`, inline: false },
            { name: `${Emojis.get(`caixagrande`)} Produto Solicitado`, value: produto, inline: true },
            { name: `${Emojis.get(`caixa`)} Quantidade`, value: quantidade, inline: true }
        )
        .setTimestamp()
        .setFooter({ text: `Solicitado por ${interaction.user.username}`, iconURL: interaction.user.displayAvatarURL() });

    await canal.send({ embeds: [embed] });
    await interaction.reply({ content: `${Emojis.get(`checker`)} | Solicitacao enviada com sucesso!`, ephemeral: true });
}

module.exports = {
    PainelSolicitarStock, PaginaDefinirCanalStock, PaginaConfigurarEmbed, PaginaEscolherCanalPostar,
    ModalTituloEmbed, ModalDescricaoEmbed, ModalCorEmbed, ModalImagemEmbed, ModalThumbnailEmbed,
    ModalMensagemBotao, ModalEmojiBotao, ModalCorBotao, VisualizarEmbed, PostarPainelStock,
    ResetarConfiguracoes, ModalSolicitarEstoque, EnviarLogSolicitacao
};
