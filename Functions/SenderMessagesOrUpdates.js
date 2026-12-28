const { produtos, configuracao } = require("../DataBaseJson");
const { eAuto } = require("./EmojiAuto");
const { QuickDB } = require("../Lib/quickdb-shim");
const { isInfinito, estoqueDisponivel, estoqueLabel, retirarItens } = require("./EstoqueInfinito");
const db = new QuickDB();
const Discord = require("discord.js");
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require("discord.js");
const { res } = require("../res"); 
const ModoPublico = require("./ModoPublico");
const { entregaAutoTexto } = require("./EntregaAuto");
const emojis = require("../DataBaseJson/emojis.json");
const { limparItens } = require("./ImagemSegura");

const Emojis = {
    get: (name) => emojis[name] || ""
};


const Entrega2 = configuracao.get(`Emojis_EntregAuto`);
let msg_entrega = ``;
if (Entrega2 !== null) {
    Entrega2.sort((a, b) => {
        const numA = parseInt(a.name.replace('ea', ''), 10);
        const numB = parseInt(b.name.replace('ea', ''), 10);
        return numA - numB;
    });
    Entrega2.forEach(element => {
        msg_entrega += `<:${element.name}:${element.id}>`;
    });
}


const EMOJI_UNICODE_RE = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]\uFE0F?\u20E3)[\uFE0F\u200D\u{1F3FB}-\u{1F3FF}\p{Extended_Pictographic}\p{Regional_Indicator}]*$/u;

function formatarEmoji(emojiData) {
    const padrao = { id: '1250848496987406487' };
    if (emojiData === undefined || emojiData === null) return padrao;
    const str = String(emojiData).trim().replace(/^\\+/, '');
    if (!str) return padrao;
    if (/^\d{15,25}$/.test(str)) return { id: str };
    const match = str.match(/<a?:\w+:(\d+)>/);
    if (match) return { id: match[1] };
    if (EMOJI_UNICODE_RE.test(str)) return { name: str };
    return padrao;
}


// Emoji de OPCAO de select: sem emoji configurado => NAO manda emoji.
// (O emoji padrao pode nao existir neste bot e o Discord recusa a mensagem inteira -> "nao respondeu a tempo".)
const EMOJI_PADRAO_ID = '1250848496987406487';
function formatarEmojiOpcional(emojiData) {
    const str = String(emojiData ?? '').trim();
    if (!str) return undefined;
    const f = formatarEmoji(str);
    if (f.id === EMOJI_PADRAO_ID && !str.includes(EMOJI_PADRAO_ID)) return undefined;
    return f;
}

function formatarDataHora() {
    const agora = new Date();
    const d = agora.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' });
    const h = agora.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false });
    return `${d} ${h}`;
}

function brl(v) {
    return `R$ ${Number(v).toLocaleString(`pt-BR`, { minimumFractionDigits: 2 })}`;
}

// Lista de campos (variacoes) com preco, estoque e DESCRICAO de cada um.
// O select menu do Discord so aceita 100 caracteres por opcao, entao a descricao completa vai em texto, acima do menu.
// maxTotal = orcamento de caracteres da lista inteira (o container aceita 4000 no total; mensagem normal, 2000).
function montarListaCampos(campos, { maxTotal = 1800 } = {}) {
    const lista = (campos || []).slice(0, 25);
    if (!lista.length) return '';
    const blocos = lista.map(c => ({
        cab: `**${String(c.Nome).slice(0, 100)}** - \`${brl(c.valor)}\` | Estoque: \`${estoqueLabel(c)}\``,
        desc: String(c.desc || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim()
    }));
    const totalCab = blocos.reduce((a, b) => a + b.cab.length + 1, 0);
    const comDesc = blocos.filter(b => b.desc).length;
    const sobra = maxTotal - totalCab - comDesc * 6;
    const porDesc = comDesc ? Math.floor(sobra / comDesc) : 0;
    const saida = [];
    let usado = 0;
    for (let i = 0; i < blocos.length; i++) {
        const b = blocos[i];
        let linha = b.cab;
        if (b.desc && porDesc >= 25) {
            const txt = b.desc.length > porDesc ? b.desc.slice(0, porDesc - 3).trimEnd() + '...' : b.desc;
            linha += `\n> ${txt.replace(/\n/g, '\n> ')}`;
        }
        if (usado + linha.length + 2 > maxTotal) { saida.push(`-# ... e mais ${blocos.length - i} opcao(oes) no menu abaixo`); break; }
        saida.push(linha);
        usado += linha.length + 2;
    }
    return saida.join(comDesc ? '\n\n' : '\n');
}

// Menu de opcoes (usado no botao "Ver opcoes", em mensagem efemera)
function montarSelectOpcoes(produtoId, campos, customId = 'comprarid', prefixoValue = '', placeholder = `Selecione uma opcao`) {
    return {
        type: 1,
        components: [{
            type: 3,
            custom_id: customId,
            placeholder: String(placeholder).slice(0, 150),
            options: campos.slice(0, 25).map(element => ({
                label: String(element.Nome).slice(0, 100),
                description: (() => {
                    const base = `${brl(element.valor)} - Estoque: ${estoqueLabel(element)}`;
                    const d = String(element.desc || '').replace(/\s+/g, ' ').trim();
                    return (d ? `${base} | ${d}` : base).slice(0, 100);
                })(),
                value: `${prefixoValue}${element.Nome}_${produtoId}`,
                emoji: formatarEmojiOpcional(element.emoji)
            }))
        }]
    };
}

// Layout personalizado pela Dashboard (Lib/LayoutVenda.js). Devolve os itens do container ou null (sem layout ativo / erro):
// nesse caso o visual de sempre (abaixo, em montarCorpoV2) continua valendo.
function montarCorpoLayout(yyy, produtoId, opts = {}) {
    const L = require('../Lib/LayoutVenda');
    if (!L.ativo('produto')) return null;
    const campos = yyy.Campos || [];
    const cfg = yyy.Config || {};
    if (!campos.length) return null;
    const preview = !!opts.preview;
    const multi = campos.length > 1;
    const emojiCarrinho = Emojis.get('_cart_emoji') || '<:carrin:1191792807451562004>';
    const b = opts.btn || {};
    let estilo = 2;
    if (b.style == 'verde') estilo = 3;
    if (b.style == 'azul') estilo = 1;
    if (b.style == 'vermelho') estilo = 4;

    const botoes = multi
        ? { verop: { type: 2, style: 2, label: 'Ver opções', custom_id: preview ? 'preview_verop' : `verop_${produtoId}`, emoji: formatarEmoji(emojiCarrinho) } }
        : { comprar: { type: 2, style: estilo, label: b.label || 'Comprar', custom_id: preview ? 'preview_comprar_disabled' : `comprarid_${campos[0].Nome}_${produtoId}`, emoji: formatarEmoji(b.emoji || emojiCarrinho), disabled: preview } };

    const menor = Math.min(...campos.map(c => Number(c.valor)));
    const modoSelect = multi && cfg.modoOpcoes === 'select';
    const info = !multi
        ? `**Valor:** \`${brl(campos[0].valor)}\`\n**Restam:** \`${estoqueLabel(campos[0])}\` unidades`
        : modoSelect
            ? `**A partir de** \`${brl(menor)}\`\nEscolha uma opção abaixo para comprar`
            : `**A partir de** \`${brl(menor)}\`\nClique no botão **"Ver opções"** para ver as variações disponíveis`;
    const select = modoSelect
        ? montarSelectOpcoes(produtoId, campos, preview ? 'preview_selectmenu' : 'comprarid', '', 'Clique aqui para ver as opções')
        : null;
    const http = (u) => (typeof u === 'string' && u.trim().startsWith('http') ? u.trim() : '');

    const r = L.renderizar('produto', {
        vars: {
            produto: cfg.name || 'Produto',
            descricao: !cfg.desc || cfg.desc == '' ? 'Faca sua compra automatica abaixo!' : cfg.desc,
            valor: brl(multi ? menor : campos[0].valor),
            estoque: multi ? '' : String(estoqueLabel(campos[0])),
            opcoes: campos.length,
            servidor: opts.guildName || '',
            data: formatarDataHora(),
            entrega: entregaAutoTexto(),
            info
        },
        banner: http(cfg.banner),
        icone: http(cfg.icon),
        buttons: botoes,
        select,
        multi
    });
    return r ? r.items : null;
}

// Aplica a cor do container escolhida no layout (se houver) em um payload ja montado.
function aplicarCorLayout(payload) {
    try { const L = require('../Lib/LayoutVenda'); const c = L.accentAtivo('produto'); if (c) L.aplicarAccent(payload, c); } catch (_) {}
    return payload;
}

// Corpo do container do produto (layout unico: envio, atualizacao, repostagem e preview)
// opts: { guildName, preview, btn: { style, label, emoji } }
function montarCorpoV2(yyy, produtoId, opts = {}) {
    const itens = [];
    const campos = yyy.Campos || [];
    const cfg = yyy.Config || {};
    const preview = !!opts.preview;

    try {
        const custom = montarCorpoLayout(yyy, produtoId, opts);
        if (custom) return custom;
    } catch (e) { console.error('[Layout] usando o visual padrao da venda:', e.message); }

    // Banner
    if (cfg.banner && cfg.banner.startsWith('http')) {
        itens.push({
            type: 12,
            items: [{ media: { url: cfg.banner.trim() }, spoiler: false }]
        });
    }

    // Titulo do produto
    itens.push({ type: 10, content: `### ${cfg.name || "Produto"}` });

    // Entrega automatica: logo abaixo do titulo e antes da descricao
    itens.push({ type: 10, content: entregaAutoTexto() });

    // Descricao do produto
    const textoDesc = !cfg.desc || cfg.desc == '' ? `Faca sua compra automatica abaixo!` : cfg.desc;
    itens.push({ type: 10, content: textoDesc });

    // Separador entre descricao e area de compra
    itens.push({ type: 14, divider: true, spacing: 1 });

    const emojiCarrinho = Emojis.get('_cart_emoji') || '<:carrin:1191792807451562004>';

    if (campos.length === 1) {
        // Produto de campo unico: valor + estoque + botao de compra DENTRO do container
        itens.push({
            type: 10,
            content: `**Valor:** \`${brl(campos[0].valor)}\`\n**Restam:** \`${estoqueLabel(campos[0])}\` unidades`
        });

        let estilo = 2;
        const b = opts.btn || {};
        if (b.style == 'verde') estilo = 3;
        if (b.style == 'azul') estilo = 1;
        if (b.style == 'vermelho') estilo = 4;

        itens.push({
            type: 1,
            components: [{
                type: 2,
                style: estilo,
                label: b.label || "Comprar",
                custom_id: preview ? 'preview_comprar_disabled' : `comprarid_${campos[0].Nome}_${produtoId}`,
                emoji: formatarEmoji(b.emoji || emojiCarrinho),
                disabled: preview
            }]
        });
    } else if (campos.length > 1) {
        const menor = Math.min(...campos.map(c => Number(c.valor)));
        if (cfg.modoOpcoes === 'select') {
            // Modo "Select direto": o menu de opcoes fica na propria mensagem de venda
            itens.push({
                type: 10,
                content: `**A partir de** \`${brl(menor)}\`\nEscolha uma opção abaixo para comprar`
            });
            itens.push(montarSelectOpcoes(
                produtoId,
                campos,
                preview ? 'preview_selectmenu' : 'comprarid',
                '',
                'Clique aqui para ver as opções'
            ));
        } else {
            // Modo "Botao": "A partir de" + botao "Ver opcoes" DENTRO do container
            itens.push({
                type: 10,
                content: `**A partir de** \`${brl(menor)}\`\nClique no botão **"Ver opções"** para ver as variações disponíveis`
            });
            itens.push({
                type: 1,
                components: [{
                    type: 2,
                    style: 2,
                    label: 'Ver opções',
                    custom_id: preview ? 'preview_verop' : `verop_${produtoId}`,
                    emoji: formatarEmoji(emojiCarrinho)
                }]
            });
        }
    }

    // Rodape
    itens.push({ type: 14, divider: true, spacing: 1 });
    const loja = opts.guildName ? `${opts.guildName} • ` : ``;
    itens.push({ type: 10, content: `-# ${loja}${formatarDataHora()}` });

    return itens;
}

// Publica o painel de venda de um produto em um canal e registra a mensagem em `produto.mensagens`.
// Fonte única: usada pelo fluxo do Discord (MessageCreate) e pela Dashboard (ação publish-product-panel).
// opts: { style, label, emoji } -> personalizacao do botao (so vale para produto com 1 campo)
async function publicarProdutoEmCanal(client, produtoId, channel, opts = {}) {
    const produto = produtos.get(produtoId);
    if (!produto) throw new Error('PRODUTO_INEXISTENTE');
    if (!Array.isArray(produto.Campos) || produto.Campos.length === 0) throw new Error('SEM_CAMPOS');

    const itensContainer = await limparItens(montarCorpoV2(produto, produtoId, {
        guildName: channel.guild?.name,
        btn: { style: opts.style, label: opts.label, emoji: opts.emoji }
    }));

    const payload = res.main(...itensContainer).with({
        content: " ",
        components: [],
        flags: [64]
    });
    aplicarCorLayout(payload);

    const msggg = await channel.send(ModoPublico.adaptar('produto', payload));

    await produtos.push(`${produtoId}.mensagens`, {
        guildid: msggg.guild.id, channelid: msggg.channel.id, mesageid: msggg.id,
        btn_style: opts.style, btn_emoji: opts.emoji, btn_text: opts.label
    });

    return msggg;
}

async function MessageCreate(interaction, client) {
    const fdfd = await db.get(`${interaction.user.id}_colocarvenda`);
    if (!fdfd) return interaction.reply({ content: "Erro ao recuperar dados.", ephemeral: true });

    const channel = await client.channels.fetch(interaction.values[0]);

    try {
        await interaction.update({ content: `${Emojis.get(`loading`)} Publicando...`, components: [], embeds: [] });

        const msggg = await publicarProdutoEmCanal(client, fdfd.produto, channel, {
            style: fdfd.estilobutton, label: fdfd.textobutton, emoji: fdfd.emoji
        });

        const rowLink = new ActionRowBuilder().addComponents(new ButtonBuilder().setEmoji(eAuto("loja")).setURL(msggg.url).setLabel(`Ir para a venda`).setStyle(5));
        await interaction.editReply({ content: `${Emojis.get(`checker`)} Postado!`, components: [rowLink] });

    } catch (error) {
        console.error(error);
    }
}

// Atualiza as mensagens de venda ja publicadas.
// Retorna { total, atualizadas, falhas } para quem quiser informar o resultado (os chamadores antigos ignoram o retorno).
async function UpdateMessageProduto(client, produto, apenasMensagemId = null) {
    const resultado = { total: 0, atualizadas: 0, falhas: 0 };
    const ghgh = await produtos.get(produto);
    if (!ghgh || !ghgh.mensagens) return resultado;

    for (const element of ghgh.mensagens) {
        if (apenasMensagemId && element.mesageid !== apenasMensagemId) continue;
        resultado.total++;
        try {
            let channel;
            try { channel = await client.channels.fetch(element.channelid); } catch (ce) { resultado.falhas++; continue; }
            if (!channel) { resultado.falhas++; continue; }
            let fetchedMessage;
            try { fetchedMessage = await channel.messages.fetch(element.mesageid); } catch (me) { resultado.falhas++; continue; }
            if (!fetchedMessage) { resultado.falhas++; continue; }

            const itensContainer = await limparItens(montarCorpoV2(ghgh, produto, {
                guildName: channel.guild?.name,
                btn: { style: element.btn_style, label: element.btn_text, emoji: element.btn_emoji }
            }));

            const updateResponse = res.main(...itensContainer).with({
                content: " ",
                components: [],
                flags: [64]
            });
            aplicarCorLayout(updateResponse);

            await fetchedMessage.edit(ModoPublico.adaptar('produto', updateResponse, { message: fetchedMessage }));
            resultado.atualizadas++;
        } catch (error) { resultado.falhas++; console.error(error); }
    }
    return resultado;
}

module.exports = { aplicarCorLayout, MessageCreate, UpdateMessageProduto, publicarProdutoEmCanal, montarCorpoV2, montarSelectOpcoes, montarListaCampos };