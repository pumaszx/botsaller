const { ButtonBuilder, ActionRowBuilder, ChannelSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle, EmbedBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { JsonDatabase } = require("wio.db");
const { res } = require("../res");
const { configuracao, produtos } = require("../DataBaseJson");
const { gerarImagemRestock, corValida } = require("./ImagemRestock");
const emojisDb = require("../DataBaseJson/emojis.json");
const Emojis = { get: (name) => emojisDb[name] || "" };

const stockAutoConfig = new JsonDatabase({ databasePath: "./DataBaseJson/stockAutoConfig.json" });

// O canal fica salvo em ConfigChannels.reestock (junto com os outros canais em
// Painel > Configuracoes > Canais). Mantemos leitura do local antigo
// (stockAutoConfig) so como fallback pra quem ja tinha configurado antes.
function getCanalReestock() {
    return configuracao.get(`ConfigChannels.reestock`) || stockAutoConfig.get(`config.canal`) || null;
}

// Painel de configuracao do sistema automatico de stock
async function painelStockAuto(interaction) {
    const config = stockAutoConfig.get('config') || {};
    const canal = getCanalReestock();
    const status = config.status || false;
    const formato = config.formato || 'compv2';
    const botaoNome = config.botaoNome || 'Ver Produto';

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("_back_emoji"))
            .setCustomId("voltarautomaticos")
            .setLabel('Voltar')
            
            .setStyle(2)
    );

    const formatoTexto = formato === 'embed' ? 'Embed' : formato === 'mensagem' ? 'Mensagem Padrao' : `Comp V2 (moderno)`;

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Acoes Automaticas > Notificacao de Reestock` },
        { type: 14 },
        { type: 10, content: `**Notificacao de Reestock**\nQuando qualquer produto receber novo estoque, o bot enviara uma mensagem customizada no canal de reestock configurado.` },
        { type: 14 },
        { type: 10, content: `**Status:** ${status ? `${Emojis.get(`checker`) || ``} Ativo` : `${Emojis.get(`negative`) || ``} Inativo`}\n**Canal:** ${canal ? `<#${canal}>` : 'Nao configurado'}\n**Formato:** \`${formatoTexto}\`\n**Nome do Botao:** \`${botaoNome}\`\n**Imagem automatica:** ${config.imagemAuto === false ? `${Emojis.get(`negative`) || ``} Desligada` : `${Emojis.get(`checker`) || ``} Ligada`} (cor \`${corValida(config.imagemCor || config.corEmbed)}\`)` },
        { type: 14 },
        { type: 10, content: `**Variaveis disponiveis na mensagem:**\n> \`{Produto}\` = Nome do produto\n> \`{Stock}\` = Quantidade adicionada\n> \`{StockTotal}\` = Estoque total atual\n> \`{Campo}\` = Nome do campo que recebeu stock` },
        { type: 14 },
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: "stock_auto_status_select",
                placeholder: "Ativar/Desativar sistema",
                options: [
                    { label: "Ativar Sistema", value: "ativar_stock_auto", emoji: eAuto("ligado") },
                    { label: "Desativar Sistema", value: "desativar_stock_auto", emoji: eAuto("desligado") }
                ]
            }]
        },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Configurar Canal", custom_id: "stock_auto_config_canal", emoji: eAuto("logss") },
                { type: 2, style: 2, label: "Editar Mensagem", custom_id: "stock_auto_config_mensagem", emoji: eAuto("_lapis_emoji") },
                { type: 2, style: 2, label: "Configurar Formato", custom_id: "stock_auto_config_formato", emoji: eAuto("_settings_emoji") }
            ]
        },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Config. Botao", custom_id: "stock_auto_config_botao", emoji: eAuto("_settings_emoji") },
                { type: 2, style: 2, label: "Adicionar Imagem", custom_id: "stock_auto_config_imagem", emoji: eAuto("_add_emoji") },
                { type: 2, style: 2, label: "Estilo da Imagem", custom_id: "stock_auto_config_estilo", emoji: eAuto("_settings_emoji") },
                { type: 2, style: 2, label: "Testar Notificacao", custom_id: "stock_auto_testar", emoji: eAuto("sino") }
            ]
        }
    ).with({ components: [rowVoltar], flags: [64] });

    if (interaction.deferred || interaction.replied) {
        await interaction.editReply(containerContent);
    } else {
        await interaction.update(containerContent);
    }
}

// Modal configurar canal
async function modalConfigCanal(interaction) {
    const row = new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder()
            .setCustomId('stock_auto_select_canal')
            .setPlaceholder('Pesquise e selecione o canal de notificacoes')
            .setChannelTypes(ChannelType.GuildText)
            .setMinValues(1)
            .setMaxValues(1)
    );
    return interaction.reply({
        content: 'Selecione o canal para receber as notificacoes de reestoque.',
        components: [row],
        ephemeral: true
    });
}

// Modal editar mensagem
async function modalEditarMensagem(interaction) {
    const config = stockAutoConfig.get('config') || {};
    const msgAtual = config.mensagem || 'O produto **{Produto}** acabou de receber stock!\n\nStock adicionado: `{Stock}`\nStock total: `{StockTotal}`\nCampo: `{Campo}`';

    const modal = new ModalBuilder()
        .setCustomId('stock_auto_modal_mensagem')
        .setTitle('Editar Mensagem de Stock');

    modal.addComponents(
        new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('mensagem')
                .setLabel('Mensagem (use as variaveis)')
                .setPlaceholder('{Produto} {Stock} {StockTotal} {Campo}')
                .setValue(msgAtual)
                .setStyle(TextInputStyle.Paragraph)
                .setRequired(true)
                .setMaxLength(1500)
        ),
        new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('titulo')
                .setLabel('Titulo (para embed/comp v2)')
                .setPlaceholder('Ex: 🆕 Novo Stock Disponivel!')
                .setValue(config.titulo || `${Emojis.get('neworder_emoji') || ''} Novo Stock!`)
                .setStyle(TextInputStyle.Short)
                .setRequired(false)
                .setMaxLength(100)
        ),
        new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('cor_embed')
                .setLabel('Cor (hex, ex: #7c3aed)')
                .setPlaceholder('#7c3aed')
                .setValue(config.corEmbed || '#7c3aed')
                .setStyle(TextInputStyle.Short)
                .setRequired(false)
                .setMaxLength(10)
        )
    );

    await interaction.showModal(modal);
}

// Modal configurar formato
async function modalConfigFormato(interaction) {
    const modal = new ModalBuilder()
        .setCustomId('stock_auto_modal_formato')
        .setTitle('Configurar Formato da Notificacao');

    modal.addComponents(
        new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('formato')
                .setLabel('Formato: compv2, embed, ou mensagem')
                .setPlaceholder('compv2')
                .setValue(stockAutoConfig.get('config.formato') || 'compv2')
                .setStyle(TextInputStyle.Short)
                .setRequired(true)
                .setMaxLength(10)
        )
    );

    await interaction.showModal(modal);
}

// Modal configurar botao
async function modalConfigBotao(interaction) {
    const config = stockAutoConfig.get('config') || {};
    const modal = new ModalBuilder()
        .setCustomId('stock_auto_modal_botao')
        .setTitle('Configurar Botao de Notificacao');

    modal.addComponents(
        new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('botao_nome')
                .setLabel('Nome do Botao')
                .setPlaceholder('Ex: Ver Produto, Comprar Agora, Acessar Loja')
                .setValue(config.botaoNome || 'Ver Produto')
                .setStyle(TextInputStyle.Short)
                .setRequired(true)
                .setMaxLength(40)
        )
    );

    await interaction.showModal(modal);
}

// Modal configurar imagem
async function modalConfigImagem(interaction) {
    const config = stockAutoConfig.get('config') || {};
    const modal = new ModalBuilder()
        .setCustomId('stock_auto_modal_imagem')
        .setTitle('Configurar Imagem da Notificacao');

    modal.addComponents(
        new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('imagem_url')
                .setLabel('URL da Imagem (opcional)')
                .setPlaceholder('https://... (deixe vazio para remover)')
                .setValue(config.imagem || '')
                .setStyle(TextInputStyle.Short)
                .setRequired(false)
        )
    );

    await interaction.showModal(modal);
}

// Modal estilo da imagem automatica de restock
async function modalConfigEstilo(interaction) {
    const config = stockAutoConfig.get('config') || {};
    const modal = new ModalBuilder()
        .setCustomId('stock_auto_modal_estilo')
        .setTitle('Estilo da Imagem de Restock');

    const campo = (id, label, ph, val, req = false, max = 100) => new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(ph)
            .setValue(String(val || '')).setStyle(TextInputStyle.Short).setRequired(req).setMaxLength(max)
    );

    modal.addComponents(
        campo('img_auto', 'Imagem automatica? (sim ou nao)', 'sim', config.imagemAuto === false ? 'nao' : 'sim', true, 3),
        campo('img_cor', 'Cor de destaque (hex)', '#8b5cf6', config.imagemCor || config.corEmbed || '#8b5cf6', false, 7),
        campo('img_loja', 'Nome da loja no rodape (vazio = servidor)', 'Black Store', config.imagemLoja, false, 40),
        campo('img_logo', 'URL do logo (vazio = icone do servidor)', 'https://...', config.imagemLogo, false, 300),
        campo('img_fundo', 'Fundo com banner do produto? (sim ou nao)', 'sim', config.imagemFundo === false ? 'nao' : 'sim', true, 3)
    );
    await interaction.showModal(modal);
}

async function handleModalEstilo(interaction) {
    const sim = (v) => !/^n/i.test(String(v || '').trim());
    const cor = interaction.fields.getTextInputValue('img_cor').trim();
    if (cor && !/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(cor)) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Cor invalida! Use o formato hex, ex: \`#8b5cf6\`.`, ephemeral: true });
    }
    const logo = interaction.fields.getTextInputValue('img_logo').trim();
    if (logo && !/^https?:\/\//i.test(logo)) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | O logo precisa ser uma URL que comece com http(s)://`, ephemeral: true });
    }
    const loja = interaction.fields.getTextInputValue('img_loja').trim();

    stockAutoConfig.set('config.imagemAuto', sim(interaction.fields.getTextInputValue('img_auto')));
    stockAutoConfig.set('config.imagemFundo', sim(interaction.fields.getTextInputValue('img_fundo')));
    if (cor) stockAutoConfig.set('config.imagemCor', cor); else stockAutoConfig.delete('config.imagemCor');
    if (loja) stockAutoConfig.set('config.imagemLoja', loja); else stockAutoConfig.delete('config.imagemLoja');
    if (logo) stockAutoConfig.set('config.imagemLogo', logo); else stockAutoConfig.delete('config.imagemLogo');

    await painelStockAuto(interaction);
    interaction.followUp({ content: `${Emojis.get('checker') || ''} | Estilo da imagem atualizado! Use **Testar Notificacao** para ver o resultado.`, ephemeral: true });
}

// Acha o produto (por id ou por nome) para pegar o banner usado como fundo da imagem
function acharBannerProduto(produtoNomeOuId) {
    try {
        const direto = produtos.get(`${produtoNomeOuId}.Config`);
        if (direto) return direto.banner || null;
        const todos = typeof produtos.all === 'function' ? produtos.all() : [];
        const achado = todos.find(p => p?.data?.Config?.name === produtoNomeOuId);
        return achado?.data?.Config?.banner || null;
    } catch { return null; }
}

// Handlers dos modais
async function handleModalCanal(interaction) {
    const canal = interaction.channels.first();
    if (!canal || canal.type !== ChannelType.GuildText) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} Selecione um canal de texto valido.`, ephemeral: true });
    }
    configuracao.set('ConfigChannels.reestock', canal.id);
    stockAutoConfig.set('config.canal', canal.id);
    return interaction.update({
        content: `${Emojis.get('checker') || ''} Canal de notificacoes definido como <#${canal.id}>.`,
        components: []
    });
}

async function handleModalMensagem(interaction) {
    const mensagem = interaction.fields.getTextInputValue('mensagem');
    const titulo = interaction.fields.getTextInputValue('titulo');
    const corEmbed = interaction.fields.getTextInputValue('cor_embed');

    stockAutoConfig.set('config.mensagem', mensagem);
    if (titulo) stockAutoConfig.set('config.titulo', titulo);
    if (corEmbed) stockAutoConfig.set(`config.corEmbed`, corEmbed);

    await painelStockAuto(interaction);
    interaction.followUp({ content: `${Emojis.get(`checker`) || ''} | Mensagem configurada com sucesso!`, ephemeral: true });
}

async function handleModalFormato(interaction) {
    const formato = interaction.fields.getTextInputValue('formato').toLowerCase().trim();
    const formatosValidos = ['compv2', 'embed', `mensagem`];
    if (!formatosValidos.includes(formato)) {
        return interaction.reply({ content: `${Emojis.get(`negative`) || ''} | Formato invalido! Use: \`compv2\`, \`embed\` ou \`mensagem\`.`, ephemeral: true });
    }

    stockAutoConfig.set(`config.formato`, formato);
    await painelStockAuto(interaction);
    interaction.followUp({ content: `${Emojis.get(`checker`) || ''} | Formato definido como \`${formato}\`!`, ephemeral: true });
}

async function handleModalBotao(interaction) {
    const botaoNome = interaction.fields.getTextInputValue('botao_nome');
    stockAutoConfig.set(`config.botaoNome`, botaoNome);
    await painelStockAuto(interaction);
    interaction.followUp({ content: `${Emojis.get(`checker`) || ''} | Nome do botao definido como \`${botaoNome}\`!`, ephemeral: true });
}

async function handleModalImagem(interaction) {
    const imagemUrl = interaction.fields.getTextInputValue('imagem_url').trim();
    if (imagemUrl) {
        stockAutoConfig.set('config.imagem', imagemUrl);
    } else {
        stockAutoConfig.delete(`config.imagem`);
    }

    await painelStockAuto(interaction);
    interaction.followUp({ content: `${Emojis.get(`checker`) || ``} | Imagem ${imagemUrl ? `configurada` : 'removida'} com sucesso!`, ephemeral: true });
}

// Processar variaveis na mensagem
function processarVariaveis(texto, vars) {
    return texto
        .replace(/\{Produto\}/gi, vars.produto || 'N/A')
        .replace(/\{Stock\}/gi, vars.stock || '0')
        .replace(/\{StockTotal\}/gi, vars.stockTotal || '0')
        .replace(/\{Campo\}/gi, vars.campo || 'N/A');
}

// Enviar notificacao de stock (chamada externamente quando stock e adicionado)
// mensagensOuCanal: array de {channelid, mesageid, guildid} OU string de channelId (legado)
async function notificarStockAdicionado(client, produtoNome, campoNome, qtdAdicionada, stockTotal, mensagensOuCanal) {
    try {
        const config = stockAutoConfig.get('config') || {};
        const canalId = getCanalReestock();
        if (!config.status || !canalId) return;

        const canal = await client.channels.fetch(canalId).catch(() => null);
        if (!canal) return;

        const vars = {
            produto: produtoNome,
            campo: campoNome,
            stock: String(qtdAdicionada),
            stockTotal: String(stockTotal)
        };

        const mensagemBase = config.mensagem || 'O produto **{Produto}** acabou de receber stock!\n\nStock adicionado: `{Stock}`\nStock total: `{StockTotal}`\nCampo: `{Campo}`';
        const mensagemProcessada = processarVariaveis(mensagemBase, vars);
        const titulo = processarVariaveis(config.titulo || `${Emojis.get('neworder_emoji') || ''} Novo Stock!`, vars);
        const formato = config.formato || 'compv2';
        const botaoNome = config.botaoNome || 'Ver Produto';
        const corEmbed = config.corEmbed || '#7c3aed';

        // Verificar existencia da mensagem do produto para o link do botao
        let linkUrl = null;
        const guildId = canal.guildId || canal.guild?.id;
        if (Array.isArray(mensagensOuCanal) && mensagensOuCanal.length > 0) {
            for (const m of mensagensOuCanal) {
                if (!m?.channelid) continue;
                try {
                    const ch = await client.channels.fetch(m.channelid).catch(() => null);
                    if (!ch) continue;
                    if (m.mesageid) {
                        const msg = await ch.messages.fetch(m.mesageid).catch(() => null);
                        if (msg) {
                            const gid = m.guildid || guildId;
                            linkUrl = `https://discord.com/channels/${gid}/${m.channelid}/${m.mesageid}`;
                            break;
                        }
                    } else {
                        linkUrl = `https://discord.com/channels/${guildId}/${m.channelid}`;
                        break;
                    }
                } catch (e2) {}
            }
        } else if (typeof mensagensOuCanal === 'string' && mensagensOuCanal) {
            // Legado: apenas channelId
            linkUrl = `https://discord.com/channels/${guildId}/${mensagensOuCanal}`;
        }

        // Imagem automatica (card de restock desenhado via canvas). Se falhar, cai na imagem fixa configurada.
        let anexoImg = null;
        if (config.imagemAuto !== false) {
            try {
                const bannerProd = config.imagemFundo === false ? null : acharBannerProduto(produtoNome);
                // Limite total de 15s: se a imagem demorar demais, o aviso sai com a imagem fixa (ou sem imagem).
                anexoImg = await Promise.race([gerarImagemRestock({
                    produto: produtoNome, campo: campoNome, qtd: qtdAdicionada, total: stockTotal,
                    bannerURL: typeof bannerProd === 'string' && bannerProd.startsWith('http') ? bannerProd : null,
                    logoURL: config.imagemLogo || canal.guild?.iconURL?.({ extension: 'png', size: 256 }) || null,
                    servidorNome: config.imagemLoja || canal.guild?.name,
                    cor: config.imagemCor || config.corEmbed
                }), new Promise((_, rej) => setTimeout(() => rej(new Error('tempo esgotado ao gerar a imagem')), 15000))]);
            } catch (eImg) { console.error('[StockAutoNotify] Erro ao gerar imagem:', eImg.message); }
        }
        const imagemFinal = anexoImg ? 'attachment://restock.png' : (config.imagem || null);
        const arquivos = anexoImg ? [anexoImg] : [];

        let rowBotao = null;
        if (linkUrl) {
            rowBotao = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setEmoji(eAuto("links"))
                    .setLabel(botaoNome)
                    .setURL(linkUrl)
                    .setStyle(5)
                    
            );
        }

        if (formato === 'embed') {
            const embed = new EmbedBuilder()
                .setColor(corEmbed)
                .setTitle(titulo)
                .setDescription(mensagemProcessada)
                .setFooter({ text: canal.guild?.name || 'Servidor' })
                .setTimestamp();

            if (imagemFinal) embed.setImage(imagemFinal);

            const payload = { embeds: [embed], files: arquivos };
            if (rowBotao) payload.components = [rowBotao];
            await canal.send(payload);

        } else if (formato === 'mensagem') {
            const payload = { content: `${titulo}\n\n${mensagemProcessada}`, files: arquivos };
            if (rowBotao) payload.components = [rowBotao];
            await canal.send(payload);

        } else {
            // CompV2 — botao fica dentro do container como action row
            const itens = [
                { type: 10, content: `**${titulo}**` },
                { type: 14 },
                { type: 10, content: mensagemProcessada }
            ];

            if (imagemFinal) {
                itens.push({ type: 12, items: [{ media: { url: imagemFinal }, spoiler: false }] });
            }

            if (linkUrl) {
                itens.push({
                    type: 1,
                    components: [{ emoji: eAuto("links"), type: 2, style: 5, label: botaoNome, url: linkUrl }]
                });
            }

            const containerContent = res.main(...itens).with({ files: arquivos });
            await canal.send(containerContent);
        }
    } catch (e) {
        console.error('[StockAutoNotify] Erro ao enviar notificacao:', e.message);
    }
}

// Testar notificacao
async function testarNotificacao(interaction, client) {
    const canalId = getCanalReestock();
    if (!canalId) {
        return interaction.reply({ content: `${Emojis.get(`negative`) || ``} | Configure um canal primeiro!`, ephemeral: true });
    }

    // Confirma para o Discord NA HORA (limite de 3s). Gerar a imagem demora, entao o resto vem depois via editReply.
    await interaction.deferReply({ ephemeral: true });

    try {
        // Encontrar um canal de produto real ou usar o mesmo
        const canalProdutos = interaction.guild.channels.cache.find(c => c.name.includes('produto') || c.name.includes('loja'));

        await notificarStockAdicionado(
            client,
            'Produto Exemplo',
            `Nitro Mensal`,
            50,
            150,
            canalProdutos?.id || canalId
        );

        await interaction.editReply({ content: `${Emojis.get(`checker`) || ''} | Notificacao de teste enviada em <#${canalId}>!` });
    } catch (e) {
        console.error('[StockAutoNotify] Erro no teste de notificacao:', e.message);
        await interaction.editReply({ content: `${Emojis.get(`negative`) || ''} | Nao consegui enviar o teste. Confira o canal de reestock e as permissoes do bot.` }).catch(() => {});
    }
}

module.exports = {
    painelStockAuto,
    modalConfigCanal,
    modalEditarMensagem,
    modalConfigFormato,
    modalConfigBotao,
    modalConfigImagem,
    modalConfigEstilo,
    handleModalEstilo,
    handleModalCanal,
    handleModalMensagem,
    handleModalFormato,
    handleModalBotao,
    handleModalImagem,
    notificarStockAdicionado,
    testarNotificacao,
    stockAutoConfig
};
