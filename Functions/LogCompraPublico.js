const { JsonDatabase } = require("wio.db");
const { eAuto } = require("./EmojiAuto");
const { res } = require("../res");
const { ButtonBuilder, ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const emojisDb = require("../DataBaseJson/emojis.json");
const Emojis = { get: (name) => emojisDb[name] || "" };
const { gerarBannerLogPublico, gerarReciboCompra } = require("./BannerLogPublico");

const logConfig = new JsonDatabase({ databasePath: "./DataBaseJson/logCompraPublico.json" });

function getEmojiObject(emojiStr) {
    if (!emojiStr || emojiStr === "") return undefined;
    if (/^\d+$/.test(emojiStr)) return { id: emojiStr };
    const match = emojiStr.match(/<a?:(\w+):(\d+)>/);
    if (match) return { id: match[2], name: match[1], animated: emojiStr.startsWith('<a:') };
    return { name: emojiStr };
}

const DEFAULT_MENSAGEM = `{emoji} O usuário {usuario} realizou uma compra no servidor`;

const PLACEHOLDERS_INFO = [
    `{usuario} - menciona quem comprou`,
    `{produto} - nome do produto`,
    `{campo} - variante/campo comprado`,
    `{quantidade} - quantidade comprada`,
    `{valor} - valor pago (formatado)`,
    `{servidor} - nome do servidor`,
    `{emoji} - emoji de novo pedido`
].join(`\n`);

// Estilos do anuncio de compra aprovada (/panel > Sistema de Vendas > Mensagens de Venda)
//   antigo     = sem foto (embed simples)
//   embed_foto = embed com a imagem do recibo
//   novo       = container (Components V2) com a imagem do recibo
//   so_foto    = apenas a imagem do recibo, sem texto
const ESTILOS = {
    antigo: { nome: 'Sem foto', descricao: 'Embed simples, so texto' },
    embed_foto: { nome: 'Embed com foto', descricao: 'Embed com a imagem do recibo' },
    novo: { nome: 'Container com foto', descricao: 'Container (V2) com imagem e texto' },
    so_foto: { nome: 'So a foto', descricao: 'Apenas a imagem do recibo, sem texto' },
    personalizado: { nome: 'Personalizado', descricao: 'Montado no editor visual da dashboard' },
};

function getEstilo() {
    const salvo = logConfig.get('estilo');
    return ESTILOS[salvo] ? salvo : 'antigo';
}

// URL do icone do servidor, aceitando Guild de verdade ou o objeto salvo no banco do carrinho
function iconeDoServidor(guild) {
    if (!guild) return null;
    try {
        if (typeof guild.iconURL === 'function') return guild.iconURL({ extension: 'png', size: 128 }) || null;
    } catch (e) {}
    if (typeof guild.iconURL === 'string' && guild.iconURL.startsWith('http')) return guild.iconURL;
    if (guild.id && typeof guild.icon === 'string') return `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128`;
    return null;
}

function getMensagem() {
    return logConfig.get('mensagem') || DEFAULT_MENSAGEM;
}

// Design do estilo "personalizado" (editado na dashboard). Sempre normalizado antes de usar.
function getDesign() {
    return require('./BannerPersonalizado').normalizarDesign(logConfig.get('design'));
}

function setDesign(raw) {
    logConfig.set('design', require('./BannerPersonalizado').normalizarDesign(raw));
}

function setEstilo(valor) {
    logConfig.set('estilo', ESTILOS[valor] ? valor : 'antigo');
}

function setMensagem(valor) {
    logConfig.set('mensagem', valor);
}

function renderTemplate(template, data) {
    return String(template)
        .replaceAll('{usuario}', `<@!${data.userId}>`)
        .replaceAll('{produto}', data.produto || '')
        .replaceAll('{campo}', data.campo || '')
        .replaceAll('{quantidade}', String(data.quantidade ?? 1))
        .replaceAll('{valor}', data.valorFormatado || '')
        .replaceAll('{servidor}', data.servidorNome || '')
        .replaceAll('{emoji}', Emojis.get('neworder_emoji') || '');
}

/**
 * Envia o log publico de uma compra aprovada no canal indicado, respeitando
 * o estilo configurado (antigo = embed simples, novo = recibo com banner do
 * produto) e a mensagem personalizada definida pelo staff.
 */
async function enviarLogPublicoCompra(channel, data) {
    if (!channel) return;
    let estilo = getEstilo();
    const valorFormatado = `R$ ${Number(data.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const mensagem = renderTemplate(getMensagem(), {
        userId: data.userId,
        produto: data.produto,
        campo: data.campo,
        quantidade: data.quantidade,
        valorFormatado,
        servidorNome: data.guild?.name,
    });

    const row = data.compraLink ? new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("comprar")).setURL(data.compraLink).setLabel('Comprar Tambem').setStyle(5)
    ) : null;

    const itemLabel = `${data.quantidade}x ${data.produto}${data.campo ? ` - ${data.campo}` : ``}`;
    const guildIcon = iconeDoServidor(data.guild);

    // So a foto: a mensagem leva apenas o recibo em imagem (se a imagem falhar, cai no estilo sem foto)
    if (estilo === 'so_foto') {
        let recibo = null;
        try {
            recibo = await gerarReciboCompra({
                avatarURL: data.compradorAvatarURL,
                nome: data.compradorNome || data.compradorUsername,
                username: data.compradorUsername,
                itemLabel,
                valorFormatado,
                servidorNome: data.guild?.name,
                guildIconURL: guildIcon,
                bannerURL: data.bannerURL,
            });
        } catch (e) {}
        if (recibo) {
            return channel.send({ files: [recibo], components: row ? [row] : [] }).catch(() => {});
        }
    }

    // Personalizado: a imagem vem do design salvo na dashboard. Se o canvas falhar, cai no estilo "novo".
    if (estilo === 'personalizado') {
        let anexo = null;
        const design = getDesign();
        try {
            anexo = await require('./BannerPersonalizado').gerarBannerPersonalizado(design, {
                nome: data.compradorNome || data.compradorUsername, username: data.compradorUsername, avatarURL: data.compradorAvatarURL,
                produto: data.produto, campo: data.campo, quantidade: data.quantidade, itemLabel, valorFormatado,
                servidorNome: data.guild?.name, bannerURL: data.bannerURL, produtoImagemURL: data.produtoImagemURL,
            });
        } catch (e) { console.error('[LogCompraPublico] design personalizado falhou:', e.message); }
        if (anexo) {
            if (!design.m) return channel.send({ files: [anexo], components: row ? [row] : [] }).catch(() => {});
            return channel.send(res.main(
                { type: 12, items: [{ media: { url: 'attachment://compra-personalizada.png' }, spoiler: false }] },
                { type: 10, content: mensagem }
            ).with({ components: row ? [row] : [], files: [anexo] })).catch(() => {});
        }
        estilo = 'novo';
    }

    if (estilo === 'novo') {

        // Gera o banner via canvas (fundo = banner do produto quando disponivel,
        // senao um fundo gerado). Isso evita depender apenas da URL crua do
        // banner do produto, que e o motivo do estilo "novo" as vezes nao
        // mostrar nenhuma imagem.
        let anexoBanner = null;
        try {
            anexoBanner = await gerarBannerLogPublico({
                bannerURL: data.bannerURL,
                avatarURL: data.compradorAvatarURL,
                username: data.compradorUsername,
                itemLabel,
                valorFormatado,
                servidorNome: data.guild?.name,
            });
        } catch (e) {}

        const temBannerBruto = typeof data.bannerURL === 'string' && data.bannerURL.startsWith('http');
        const mediaUrl = anexoBanner ? 'attachment://banner-compra.png' : (temBannerBruto ? data.bannerURL : null);

        const msgOptions = res.main(
            ...(mediaUrl ? [
                { type: 12, items: [{ media: { url: mediaUrl }, spoiler: false }] },
                { type: 14 },
            ] : []),
            { type: 10, content: `## ${Emojis.get('checker') || ''} Compra Aprovada` },
            { type: 10, content: mensagem },
            { type: 14 },
            { type: 10, content: `**Carrinho**\n\`${itemLabel}\`\n**Valor pago**\n\`${valorFormatado}\`` }
        ).with({ components: row ? [row] : [], files: anexoBanner ? [anexoBanner] : [] });
        return channel.send(msgOptions).catch(() => {});
    }

    // Embed: "antigo" = sem foto (texto simples) e "embed_foto" = o mesmo embed com a imagem do recibo.
    const { EmbedBuilder } = require("discord.js");
    let imagemEmbed = null;
    const arquivosEmbed = [];
    if (estilo === 'embed_foto') {
        let anexo = null;
        try {
            anexo = await gerarBannerLogPublico({
                bannerURL: data.bannerURL,
                avatarURL: data.compradorAvatarURL,
                username: data.compradorUsername,
                itemLabel,
                valorFormatado,
                servidorNome: data.guild?.name,
            });
        } catch (e) {}
        if (anexo) {
            arquivosEmbed.push(anexo);
            imagemEmbed = 'attachment://banner-compra.png';
        } else if (typeof data.bannerURL === 'string' && data.bannerURL.startsWith('http')) {
            imagemEmbed = data.bannerURL;
        }
    }

    const embed = new EmbedBuilder()
        .setColor('#00FF00')
        .setAuthor({ name: `Compra Aprovada` })
        .setDescription(mensagem)
        .addFields(
            { name: `**Carrinho**`, value: `\`${itemLabel}\`` },
            { name: `**Valor pago**`, value: `\`${valorFormatado}\`` }
        )
        .setFooter({ text: data.guild?.name || 'Compra', iconURL: guildIcon || undefined })
        .setTimestamp();
    if (guildIcon) embed.setThumbnail(guildIcon);
    if (imagemEmbed) embed.setImage(imagemEmbed);

    return channel.send({ embeds: [embed], components: row ? [row] : [], files: arquivosEmbed }).catch(() => {});
}

function buildPainelLogPublicoContent() {
    const estilo = getEstilo();
    const mensagem = getMensagem();

    const rowVoltar = new ActionRowBuilder().addComponents(
        (() => { const b = new ButtonBuilder().setCustomId('voltar_configgeral_vendas').setLabel('Voltar').setStyle(2); const e = Emojis.get('_back_emoji'); if (e) b.setEmoji(e); return b; })()
    );

    const iconMensagens = Emojis.get('receipt') || Emojis.get('logss') || '';
    const iconEditar = Emojis.get('edit') || '';
    const iconAntigo = Emojis.get('speech') || Emojis.get('double_speech') || '';
    const nomeEstilo = (ESTILOS[estilo] || ESTILOS.antigo).nome;
    const iconNovo = Emojis.get('image') || Emojis.get('photo_emoji') || '';

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Sistema de Vendas > Mensagens de Venda` },
        { type: 14 },
        { type: 10, content: `${iconMensagens} **Mensagens de Venda**\n-# Escolha como o anuncio de "compra aprovada" aparece no canal publico e personalize a mensagem exibida para seus clientes.` },
        { type: 14 },
        { type: 10, content: `**Estilo atual:** ${Emojis.get('checker') || ''} ${nomeEstilo}${estilo === 'so_foto' ? `\n-# Neste estilo so a imagem e enviada, a mensagem personalizada nao aparece.` : ``}\n**Mensagem atual:**\n\`\`\`${mensagem}\`\`\`` },
        { type: 14 },
        { type: 10, content: `-# Variaveis disponiveis na mensagem:\n${PLACEHOLDERS_INFO}` },
        { type: 14 },
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: 'logpublico_estilo_select',
                placeholder: 'Escolher estilo do anuncio',
                options: [
                    { label: ESTILOS.antigo.nome, description: ESTILOS.antigo.descricao, value: 'antigo', default: estilo === 'antigo', emoji: getEmojiObject(iconAntigo) },
                    { label: ESTILOS.embed_foto.nome, description: ESTILOS.embed_foto.descricao, value: 'embed_foto', default: estilo === 'embed_foto', emoji: getEmojiObject(iconNovo) },
                    { label: ESTILOS.novo.nome, description: ESTILOS.novo.descricao, value: 'novo', default: estilo === 'novo', emoji: getEmojiObject(iconNovo) },
                    { label: ESTILOS.so_foto.nome, description: ESTILOS.so_foto.descricao, value: 'so_foto', default: estilo === 'so_foto', emoji: getEmojiObject(iconNovo) },
                    { label: ESTILOS.personalizado.nome, description: ESTILOS.personalizado.descricao, value: 'personalizado', default: estilo === 'personalizado', emoji: getEmojiObject(iconNovo) }
                ]
            }]
        },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: 'Editar Mensagem', custom_id: 'logpublico_editar_mensagem', emoji: getEmojiObject(iconEditar) }
            ]
        }
    ).with({ components: [rowVoltar], flags: [64] });

    return containerContent;
}

async function painelLogPublico(interaction) {
    const containerContent = buildPainelLogPublicoContent();

    try {
        if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate().catch(() => {});
        await interaction.editReply(containerContent);
    } catch (e) {
        try { await interaction.reply({ ...containerContent, flags: [64] }); } catch {}
    }
}

async function modalEditarMensagem(interaction) {
    const modal = new ModalBuilder().setCustomId('logpublico_modal_mensagem').setTitle('Editar Mensagem do Anuncio');
    modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder()
            .setCustomId('mensagem')
            .setLabel('Mensagem (use as variaveis do painel)')
            .setValue(getMensagem())
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(1000)
    ));
    await interaction.showModal(modal);
}

async function handleModalMensagem(interaction) {
    const mensagem = interaction.fields.getTextInputValue('mensagem');
    setMensagem(mensagem);
    await painelLogPublico(interaction);
}

async function handleEstiloSelect(interaction) {
    const valor = interaction.values[0];
    setEstilo(ESTILOS[valor] ? valor : 'antigo');
    await painelLogPublico(interaction);
}

module.exports = {
    getEstilo,
    getMensagem,
    getDesign,
    setDesign,
    setEstilo,
    setMensagem,
    enviarLogPublicoCompra,
    painelLogPublico,
    modalEditarMensagem,
    handleModalMensagem,
    handleEstiloSelect,
};
