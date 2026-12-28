let createCanvas, loadImage;
try {
    const canvasMod = require("@napi-rs/canvas");
    createCanvas = canvasMod.createCanvas;
    loadImage = canvasMod.loadImage;
} catch (e) {
    console.warn('[CalculadoraRobux] canvas nao disponivel, imagens desabilitadas:', e.message);
}
const path = require('path');
const { eAuto } = require("./EmojiAuto");
const { AttachmentBuilder, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require("discord.js");
const { JsonDatabase } = require("wio.db");
const { res } = require("../res");
const axios = require("axios");
const emojisDb = require("../DataBaseJson/emojis.json");
const Emojis = { get: (name) => emojisDb[name] || "" };

const robuxConfig = new JsonDatabase({ databasePath: "./DataBaseJson/configuracaorobux.json" });

// Calcular precos
function calcularPrecos(quantidade, config) {
    const valorPor1000 = parseFloat(config.get('config.valores.robux')) || 27;
    const valorGamepassPor1000 = parseFloat(config.get('config.valores.gamepass')) || 27;
    const valorGrupoPor1000 = parseFloat(config.get('config.valores.robuxGrupo')) || (valorPor1000 * 1.18);

    const precoSemTaxa = (quantidade / 1000) * valorPor1000;
    const recebeSemTaxa = Math.floor(quantidade * 0.7);

    const precoComTaxa = Math.ceil(precoSemTaxa / 0.75);
    const gamepassNecessario = Math.ceil(quantidade / 0.7);

    const precoViaGrupo = (quantidade / 1000) * valorGrupoPor1000;

    const precoGamepassProduto = (quantidade / 1000) * valorGamepassPor1000;

    return {
        semTaxa: { preco: precoSemTaxa, recebe: recebeSemTaxa },
        comTaxa: { preco: precoComTaxa, gamepassNecessario },
        viaGrupo: { preco: precoViaGrupo },
        gamepassProduto: { preco: precoGamepassProduto }
    };
}

function formatBRL(value) {
    return value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ─── VISUAL PERSONALIZAVEL ────────────────────────────────────────────────────
const calcCfg = new JsonDatabase({ databasePath: "./DataBaseJson/calculadoraConfig.json" });
const COR_PADRAO = '#e53935';

function getVisual(guild) {
    const v = calcCfg.get('visual') || {};
    const corRaw = String(v.cor || '').trim().replace('#', '');
    return {
        nome: String(v.nome || '').trim() || guild?.name || 'Loja de Robux',
        titulo: String(v.titulo || '').trim() || 'Calculadora Robux',
        cor: /^[0-9a-f]{6}$/i.test(corRaw) ? `#${corRaw}` : COR_PADRAO,
        logo: String(v.logo || '').trim() || null,
        rodape: String(v.rodape || '').trim() || null
    };
}

function hexToRgb(hex) {
    const n = parseInt(hex.replace('#', ''), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgba(hex, a) { const { r, g, b } = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; }
function clareia(hex, t) {
    const { r, g, b } = hexToRgb(hex);
    const f = (c) => Math.round(c + (255 - c) * t);
    return `rgb(${f(r)},${f(g)},${f(b)})`;
}
function cabeTexto(ctx, texto, maxW) {
    if (ctx.measureText(texto).width <= maxW) return texto;
    let t = texto;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t + '…';
}

const logoCache = new Map();
async function carregarLogo(logo, guild) {
    if (!logo || !loadImage) return null;
    let url = logo;
    if (logo.toLowerCase() === 'servidor') url = guild?.iconURL?.({ extension: 'png', size: 256 });
    if (!url || !/^https?:\/\//i.test(url)) return null;
    const hit = logoCache.get(url);
    if (hit && Date.now() - hit.t < 10 * 60 * 1000) return hit.img;
    try {
        const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!r.ok) return null;
        const img = await loadImage(Buffer.from(await r.arrayBuffer()));
        logoCache.set(url, { img, t: Date.now() });
        return img;
    } catch (e) { return null; }
}

// Gerar imagem da calculadora
async function gerarImagemCalculadora(quantidade, calculos, guild) {
    if (!createCanvas) throw new Error('Canvas nao disponivel neste ambiente.');
    const V = getVisual(guild);
    const W = 1000, H = 640, PAD = 40;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    const fmt = (n) => n.toLocaleString('pt-BR');

    // Fundo
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0b0b10');
    bg.addColorStop(1, '#13101a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const g1 = ctx.createRadialGradient(W - 60, 40, 0, W - 60, 40, 420);
    g1.addColorStop(0, rgba(V.cor, 0.22));
    g1.addColorStop(1, rgba(V.cor, 0));
    ctx.fillStyle = g1; ctx.fillRect(0, 0, W, H);
    const g2 = ctx.createRadialGradient(40, H, 0, 40, H, 380);
    g2.addColorStop(0, rgba(V.cor, 0.12));
    g2.addColorStop(1, rgba(V.cor, 0));
    ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);

    // Logo / inicial da loja
    const lx = PAD, ly = 36, ls = 56;
    const logoImg = await carregarLogo(V.logo, guild);
    ctx.save();
    ctx.beginPath();
    ctx.arc(lx + ls / 2, ly + ls / 2, ls / 2, 0, Math.PI * 2);
    ctx.clip();
    if (logoImg) {
        ctx.drawImage(logoImg, lx, ly, ls, ls);
    } else {
        const lg = ctx.createLinearGradient(lx, ly, lx + ls, ly + ls);
        lg.addColorStop(0, clareia(V.cor, 0.2));
        lg.addColorStop(1, V.cor);
        ctx.fillStyle = lg;
        ctx.fillRect(lx, ly, ls, ls);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 28px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText((V.nome.trim()[0] || 'R').toUpperCase(), lx + ls / 2, ly + ls / 2 + 10);
        ctx.textAlign = 'left';
    }
    ctx.restore();
    ctx.strokeStyle = rgba(V.cor, 0.7);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(lx + ls / 2, ly + ls / 2, ls / 2 + 1, 0, Math.PI * 2);
    ctx.stroke();

    // Nome + status
    ctx.font = 'bold 20px Arial, sans-serif';
    ctx.fillStyle = '#f2f2f7';
    ctx.fillText(cabeTexto(ctx, V.nome, 460), lx + ls + 18, ly + 26);
    ctx.fillStyle = '#57f287';
    ctx.beginPath(); ctx.arc(lx + ls + 24, ly + 44, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.font = '13px Arial, sans-serif';
    ctx.fillStyle = '#9a9ab0';
    ctx.fillText('Cálculo automático', lx + ls + 36, ly + 49);

    // Pill direita
    const pillTxt = 'Cotação atual';
    ctx.font = '600 13px Arial, sans-serif';
    const pw = ctx.measureText(pillTxt).width + 32, ph = 32;
    const px = W - PAD - pw, py = ly + 12;
    ctx.fillStyle = rgba(V.cor, 0.14);
    drawRoundedRect(ctx, px, py, pw, ph, 16); ctx.fill();
    ctx.strokeStyle = rgba(V.cor, 0.5); ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = clareia(V.cor, 0.35);
    ctx.fillText(pillTxt, px + 16, py + 21);

    // Titulo (ultima palavra com a cor do tema)
    let tSize = 50;
    ctx.font = `bold ${tSize}px Arial, sans-serif`;
    while (ctx.measureText(V.titulo).width > W - PAD * 2 && tSize > 24) {
        tSize -= 2; ctx.font = `bold ${tSize}px Arial, sans-serif`;
    }
    const palavras = V.titulo.split(/\s+/);
    const ultima = palavras.length > 1 ? palavras.pop() : null;
    const pre = ultima ? palavras.join(' ') + ' ' : '';
    const titleY = 172;
    ctx.fillStyle = '#ffffff';
    if (pre) ctx.fillText(pre, PAD, titleY);
    const preW = pre ? ctx.measureText(pre).width : 0;
    const alvo = ultima || V.titulo;
    const altW = ctx.measureText(alvo).width;
    const tg = ctx.createLinearGradient(PAD + preW, 0, PAD + preW + altW, 0);
    tg.addColorStop(0, clareia(V.cor, 0.3));
    tg.addColorStop(1, V.cor);
    ctx.fillStyle = tg;
    ctx.fillText(alvo, PAD + preW, titleY);

    // Subtitulo + badge
    ctx.font = '17px Arial, sans-serif';
    ctx.fillStyle = '#9a9ab0';
    ctx.fillText(`Preço estimado para ${fmt(quantidade)} Robux`, PAD, titleY + 32);

    const badgeTxt = `${fmt(quantidade)} Robux informado`;
    ctx.font = '600 14px Arial, sans-serif';
    const bw = ctx.measureText(badgeTxt).width + 28;
    const by = titleY + 52;
    ctx.fillStyle = '#1b1b25';
    drawRoundedRect(ctx, PAD, by, bw, 32, 8); ctx.fill();
    ctx.strokeStyle = rgba(V.cor, 0.45); ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#e6e6f0';
    ctx.fillText(badgeTxt, PAD + 14, by + 21);

    // Cards 2x2
    const gap = 16, top = by + 56, bottom = H - 64;
    const cardW = (W - PAD * 2 - gap) / 2;
    const cardH = (bottom - top - gap) / 2;
    const cards = [
        { t: 'Robux sem taxa', p: `R$ ${formatBRL(calculos.semTaxa.preco)}`, s: [`Você recebe: ${fmt(calculos.semTaxa.recebe)} Robux`] },
        { t: 'Robux com taxa', p: `R$ ${formatBRL(calculos.comTaxa.preco)}`, s: [`Você recebe ${fmt(quantidade)} Robux aprox.`, `Crie uma gamepass de ${fmt(calculos.comTaxa.gamepassNecessario)} Robux`] },
        { t: 'Robux via grupo', p: `R$ ${formatBRL(calculos.viaGrupo.preco)}`, s: [`Você recebe ${fmt(quantidade)} Robux exatos`] },
        { t: 'Gamepass produto', p: `R$ ${formatBRL(calculos.gamepassProduto.preco)}`, s: ['Compra de gamepass pronta em produto', `Preço estimado para ${fmt(quantidade)} Robux`] }
    ];
    cards.forEach((c, i) => {
        const cx = PAD + (i % 2) * (cardW + gap);
        const cy = top + Math.floor(i / 2) * (cardH + gap);
        const cg = ctx.createLinearGradient(cx, cy, cx, cy + cardH);
        cg.addColorStop(0, '#171721');
        cg.addColorStop(1, '#101017');
        ctx.fillStyle = cg;
        drawRoundedRect(ctx, cx, cy, cardW, cardH, 14); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1; ctx.stroke();

        // barra lateral na cor do tema
        const bar = ctx.createLinearGradient(0, cy, 0, cy + cardH);
        bar.addColorStop(0, clareia(V.cor, 0.25));
        bar.addColorStop(1, V.cor);
        ctx.fillStyle = bar;
        drawRoundedRect(ctx, cx, cy + 14, 5, cardH - 28, 3); ctx.fill();

        const tx = cx + 26;
        ctx.font = '600 14px Arial, sans-serif';
        ctx.fillStyle = clareia(V.cor, 0.3);
        ctx.fillText(c.t.toUpperCase(), tx, cy + 32);
        ctx.font = 'bold 38px Arial, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(c.p, tx, cy + 78);
        ctx.font = '13px Arial, sans-serif';
        ctx.fillStyle = '#9a9ab0';
        c.s.forEach((line, li) => ctx.fillText(cabeTexto(ctx, line, cardW - 44), tx, cy + 102 + li * 18));
    });

    // Rodape
    const limite = parseInt(robuxConfig.get('config.limites.robux')) || 100000;
    const now = new Date();
    const dataStr = now.toLocaleDateString('pt-BR') + ' • ' + now.toLocaleTimeString('pt-BR');
    ctx.font = '12px Arial, sans-serif';
    ctx.fillStyle = '#6a6a80';
    ctx.fillText(cabeTexto(ctx, V.rodape || `Valores baseados no limite atual de ${fmt(limite)} Robux`, 560), PAD, H - 26);
    ctx.textAlign = 'right';
    ctx.fillText(dataStr, W - PAD, H - 26);
    ctx.textAlign = 'left';

    return canvas.toBuffer('image/png');
}

function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

// Gerar calculadora como embed (Comp V2)
async function gerarEmbedCalculadora(interaction, quantidade) {
    const calculos = calcularPrecos(quantidade, robuxConfig);

    const containerContent = res.main(
        { type: 10, content: `# ${Emojis.get(`robux`) || Emojis.get('diamond') || ``} Calculadora Robux` },
        { type: 14 },
        { type: 10, content: `-# Preco estimado para ${quantidade.toLocaleString(`pt-BR`)} Robux\n**${quantidade.toLocaleString(`pt-BR`)} Robux informado**` },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 2, style: 2,
                    emoji: eAuto("dinheiro"),
                    label: `Sem Taxa — R$ ${formatBRL(calculos.semTaxa.preco)}`,
                    custom_id: `calc_info_semtaxa`, disabled: true
                },
                {
                    type: 2, style: 2,
                    emoji: eAuto("_diamond_emoji"),
                    label: `Com Taxa — R$ ${formatBRL(calculos.comTaxa.preco)}`,
                    custom_id: `calc_info_comtaxa`, disabled: true
                }
            ]
        },
        { type: 10, content: `**${Emojis.get(`negative`) || ``} Robux sem taxa**\n> Preco: \`R$ ${formatBRL(calculos.semTaxa.preco)}\`\n> Voce recebe: \`${calculos.semTaxa.recebe.toLocaleString(`pt-BR`)} Robux\` *(Roblox cobra 30%)*` },
        { type: 10, content: `**${Emojis.get(`checker`) || ``} Robux com taxa**\n> Preco: \`R$ ${formatBRL(calculos.comTaxa.preco)}\`\n> Voce recebe: \`${quantidade.toLocaleString(`pt-BR`)} Robux\` aproximados\n> Crie uma gamepass de: \`${calculos.comTaxa.gamepassNecessario.toLocaleString(`pt-BR`)} Robux\`` },
        { type: 10, content: `**${Emojis.get(`dinheiro`) || ``} Robux via grupo**\n> Preco: \`R$ ${formatBRL(calculos.viaGrupo.preco)}\`\n> Voce recebe: \`${quantidade.toLocaleString(`pt-BR`)} Robux\` exatos` },
        { type: 10, content: `**${Emojis.get(`robux`) || Emojis.get('diamond') || ''} Gamepass produto**\n> Preco: \`R$ ${formatBRL(calculos.gamepassProduto.preco)}\`\n> Compra de gamepass pronta em produto` },
        { type: 14 },
        { type: 10, content: `-# Valores baseados no limite de 100.000 Robux` }
    ).with({ flags: [64] });

    await interaction.reply(containerContent);
}

// Gerar calculadora como imagem
async function gerarImagemCalculadoraReply(interaction, quantidade) {
    await interaction.deferReply({ ephemeral: true });

    const calculos = calcularPrecos(quantidade, robuxConfig);

    try {
        const imageBuffer = await gerarImagemCalculadora(quantidade, calculos, interaction.guild);
        const attachment = new AttachmentBuilder(imageBuffer, { name: 'calculadora-robux.png' });

        await interaction.editReply({ files: [attachment] });
    } catch (e) {
        console.error(`[Calculadora] Erro ao gerar imagem:`, e);
        await interaction.editReply({ content: `${Emojis.get(`negative`) || ``} | Erro ao gerar imagem. Tente novamente.` });
    }
}

// Pergunta se quer imagem ou embed (ephemeral)
async function perguntarTipoCalculadora(interaction, quantidade) {
    const containerContent = res.main(
        { type: 10, content: `${Emojis.get(`robux`) || Emojis.get('diamond') || ``} **Calculadora de Robux — ${quantidade.toLocaleString(`pt-BR`)} Robux**` },
        { type: 10, content: `Como deseja visualizar o resultado?` },
        { type: 14 },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Gerar por Imagem", custom_id: `calc_imagem_${quantidade}`, emoji: eAuto("galeria") },
                { type: 2, style: 2, label: "Gerar como Embed", custom_id: `calc_embed_${quantidade}`, emoji: eAuto("_messages_emoji") }
            ]
        }
    ).with({ flags: [64] });

    await interaction.reply(containerContent);
}

// Painel de configuracao do admin
async function painelCalculadora(interaction) {
    const calcConfig = new JsonDatabase({ databasePath: "./DataBaseJson/calculadoraConfig.json" });
    const canal = calcConfig.get('canal');
    const status = calcConfig.get(`status`) || false;

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Calculadora Robux` },
        { type: 14 },
        { type: 10, content: `**Calculadora Robux Automatica**\nQuando ativado, qualquer numero enviado no canal configurado gera automaticamente a imagem de calculo de precos.` },
        { type: 14 },
        { type: 10, content: `**Status:** ${status ? `${Emojis.get(`checker`) || ``} Ativo` : `${Emojis.get(`negative`) || ``} Inativo`}\n**Canal Automatico:** ${canal ? `<#${canal}>` : 'Nao configurado'}\n**Visual:** ${(calcConfig.get('visual')?.nome || 'nome do servidor')} • ${(calcConfig.get('visual')?.cor || '#e53935')} • logo ${calcConfig.get('visual')?.logo ? 'personalizado' : 'padrão (inicial)'}` },
        { type: 14 },
        { type: 10, content: `**Como funciona:**\n> Alguem digita um numero (ex: \`1500\`) no canal configurado\n> O bot automaticamente gera e envia a imagem da calculadora com os precos atuais` },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 2,
                    style: status ? 4 : 3,
                    label: status ? "Desativar Sistema" : "Ativar Sistema",
                    custom_id: "calc_toggle_status",
                    emoji: { id: status ? "1387981760649756782" : "1387981762050920548", name: "icon" }
                },
                { type: 2, style: 2, label: "Configurar Canal", custom_id: "calc_config_canal", emoji: eAuto("logss") }
            ]
        },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Personalizar Imagem", custom_id: "calc_personalizar", emoji: eAuto("_pincel_emoji") },
                { type: 2, style: 2, label: "Pré-visualizar", custom_id: "calc_preview", emoji: eAuto("_search_emoji") },
                { type: 2, style: 2, label: "Resetar Visual", custom_id: "calc_resetar_visual", emoji: eAuto("restartbot_emoji") }
            ]
        },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Enviar Calculadora (Embed/Container)", custom_id: "calc_enviar_painel", emoji: eAuto("_messages_emoji") }
            ]
        }
    ).with({ flags: [64] });

    if (interaction.deferred || interaction.replied) {
        await interaction.editReply(containerContent);
    } else {
        await interaction.update(containerContent);
    }
}

// ─── PAINEL PUBLICO: BOTAO "CALCULAR ROBUX" + MODAL ──────────────────────────
const CALC_MAX_ROBUX = 100000;

function montarPainelPublicoCalculadora(guild, tipo) {
    const V = getVisual(guild);
    const iconeRobux = Emojis.get('robux') || Emojis.get('diamond') || '';
    const botao = {
        type: 2, style: 2, label: "Calcular Robux",
        custom_id: "calc_abrir_modal", emoji: eAuto("robux")
    };
    const descricao = [
        `Quer saber quanto custa a quantidade de Robux que você precisa?`,
        `> Clique em **Calcular Robux**`,
        `> Informe a quantidade no formulário`,
        `> Receba o preço na hora — só você vê a resposta`
    ].join('\n');

    if (tipo === 'embed') {
        const embed = new EmbedBuilder()
            .setTitle(`${iconeRobux} ${V.titulo}`.trim())
            .setDescription(descricao)
            .setColor(V.cor);
        let thumb = V.logo;
        if (thumb && thumb.toLowerCase() === 'servidor') thumb = guild?.iconURL?.({ extension: 'png', size: 256 }) || null;
        if (thumb && /^https?:\/\//i.test(thumb)) embed.setThumbnail(thumb);
        if (V.rodape) embed.setFooter({ text: V.rodape });
        return { embeds: [embed], components: [{ type: 1, components: [botao] }] };
    }

    // container (Components V2)
    return res.main(
        { type: 10, content: `# ${iconeRobux} ${V.titulo}`.trim() },
        { type: 14 },
        { type: 10, content: descricao },
        { type: 14 },
        { type: 1, components: [botao] },
        ...(V.rodape ? [{ type: 10, content: `-# ${V.rodape}` }] : [])
    ).with({ components: [] });
}

async function enviarPainelCalculadora(interaction, canalId, tipo) {
    const canal = interaction.guild.channels.cache.get(canalId);
    if (!canal || !canal.isTextBased?.()) return false;
    try {
        await canal.send(montarPainelPublicoCalculadora(interaction.guild, tipo));
        return true;
    } catch (e) {
        console.error('[Calculadora] Erro ao enviar painel publico:', e);
        return false;
    }
}

async function abrirModalCalculadora(interaction) {
    const modal = new ModalBuilder().setCustomId('calc_modal_quantidade').setTitle('Calcular Robux');
    modal.addComponents(
        new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('calc_qtd')
                .setLabel(`Quantidade de Robux (1 a ${CALC_MAX_ROBUX.toLocaleString('pt-BR')})`)
                .setPlaceholder('Ex: 1500')
                .setStyle(TextInputStyle.Short)
                .setRequired(true)
                .setMaxLength(10)
        )
    );
    await interaction.showModal(modal);
}

async function responderModalCalculadora(interaction) {
    const bruto = interaction.fields.getTextInputValue('calc_qtd');
    const digitos = String(bruto).trim().replace(/[.,\s]/g, '');
    const quantidade = /^\d+$/.test(digitos) ? parseInt(digitos, 10) : NaN;

    if (isNaN(quantidade) || quantidade < 1 || quantidade > CALC_MAX_ROBUX) {
        return interaction.reply({
            content: `${Emojis.get('negative') || ''} | Quantidade inválida! Informe um número entre **1** e **${CALC_MAX_ROBUX.toLocaleString('pt-BR')}** Robux.`,
            ephemeral: true
        });
    }

    const c = calcularPrecos(quantidade, robuxConfig);
    const q = quantidade.toLocaleString('pt-BR');

    // reply (e nao update): o modal vem de um botao da mensagem publica, que nao pode ser alterada
    return interaction.reply(res.main(
        { type: 10, content: `# ${Emojis.get('robux') || Emojis.get('diamond') || ''} Calculadora Robux`.replace('#  ', '# ') },
        { type: 14 },
        { type: 10, content: `-# Preço estimado para ${q} Robux\n**${q} Robux informado**` },
        { type: 14 },
        { type: 10, content: `**${Emojis.get('negative') || ''} Robux sem taxa**\n> Preço: \`R$ ${formatBRL(c.semTaxa.preco)}\`\n> Você recebe: \`${c.semTaxa.recebe.toLocaleString('pt-BR')} Robux\` *(Roblox cobra 30%)*` },
        { type: 10, content: `**${Emojis.get('checker') || ''} Robux com taxa**\n> Preço: \`R$ ${formatBRL(c.comTaxa.preco)}\`\n> Você recebe: \`${q} Robux\` aproximados\n> Crie uma gamepass de: \`${c.comTaxa.gamepassNecessario.toLocaleString('pt-BR')} Robux\`` },
        { type: 10, content: `**${Emojis.get('dinheiro') || ''} Robux via grupo**\n> Preço: \`R$ ${formatBRL(c.viaGrupo.preco)}\`\n> Você recebe: \`${q} Robux\` exatos` },
        { type: 10, content: `**${Emojis.get('robux') || Emojis.get('diamond') || ''} Gamepass produto**\n> Preço: \`R$ ${formatBRL(c.gamepassProduto.preco)}\`\n> Compra de gamepass pronta em produto` },
        { type: 14 },
        { type: 10, content: `-# Valores calculados com a cotação atual da loja` }
    ).with({ flags: [64] }));
}

module.exports = {
    perguntarTipoCalculadora,
    gerarEmbedCalculadora,
    gerarImagemCalculadoraReply,
    gerarImagemCalculadora,
    calcularPrecos,
    formatBRL,
    painelCalculadora,
    enviarPainelCalculadora,
    abrirModalCalculadora,
    responderModalCalculadora
};
