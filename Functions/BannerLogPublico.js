// Gera o banner (imagem) usado pelo estilo "novo" do Log Publico de Compras.
// Antes o estilo "novo" so funcionava se o produto tivesse um bannerURL http
// valido configurado (senao nenhuma imagem aparecia). Agora o banner e
// sempre desenhado via canvas: usa o banner do produto como fundo quando
// disponivel e, caso contrario, cai num fundo gerado (mesma logica do
// recibo interno em ReciboVenda.js), garantindo que o modo "novo" sempre
// produza uma imagem.
let createCanvas, loadImage;
try {
    const canvasMod = require("@napi-rs/canvas");
    createCanvas = canvasMod.createCanvas;
    loadImage = canvasMod.loadImage;
} catch (e) {
    console.warn('[BannerLogPublico] canvas nao disponivel, banner gerado desabilitado:', e.message);
}
const axios = require("axios");
const { AttachmentBuilder } = require("discord.js");
const { carregarImagem } = require("./ImagemCache");

const { config: configRecibo } = require('./PersonalizarRecibo');
const ACCENT = '#2563EB';

function rgba(hex, alpha) {
    const raw = String(hex || ACCENT).replace('#', '');
    const full = raw.length === 3 ? raw.split('').map(c => c + c).join('') : raw;
    const n = parseInt(full, 16);
    if (!Number.isFinite(n) || !/^[0-9a-fA-F]{6}$/.test(full)) return `rgba(37,99,235,${alpha})`;
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function corValida(value, fallback) {
    return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(String(value || '')) ? value : fallback;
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

function drawImageCover(ctx, img, x, y, w, h) {
    const imgRatio = img.width / img.height;
    const boxRatio = w / h;
    let sx, sy, sw, sh;
    if (imgRatio > boxRatio) {
        sh = img.height;
        sw = sh * boxRatio;
        sx = (img.width - sw) / 2;
        sy = 0;
    } else {
        sw = img.width;
        sh = sw / boxRatio;
        sx = 0;
        sy = (img.height - sh) / 2;
    }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function truncateText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(t + '...').width > maxWidth) {
        t = t.slice(0, -1);
    }
    return t + '...';
}

async function carregarImagemSegura(url) {
    return carregarImagem(url); // cache + 3 tentativas + ultima copia boa (ImagemCache.js)
}

/**
 * Gera o banner (landscape) do log publico de uma compra aprovada.
 * @param {object} opts
 * @param {string} [opts.bannerURL] - Banner do produto (fundo). Se ausente/invalido, usa fundo gerado.
 * @param {string} [opts.avatarURL] - Avatar do comprador.
 * @param {string} [opts.username] - Nome do comprador.
 * @param {string} opts.itemLabel - Descricao do item (ex: "1x Produto - Campo").
 * @param {string} opts.valorFormatado - Valor ja formatado (ex: "R$ 10,00").
 * @param {string} [opts.servidorNome]
 * @returns {Promise<AttachmentBuilder|null>}
 */
async function gerarBannerLogPublico(opts) {
    if (!createCanvas) return null;
    const { bannerURL, avatarURL, username, itemLabel, valorFormatado, servidorNome } = opts;

    const W = 1000, H = 320, R = 26, PAD = 32;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    ctx.save();
    drawRoundedRect(ctx, 0, 0, W, H, R);
    ctx.clip();

    const banner = await carregarImagemSegura(bannerURL);

    if (banner) {
        drawImageCover(ctx, banner, 0, 0, W, H);
        const scrim = ctx.createLinearGradient(0, 0, W, 0);
        scrim.addColorStop(0, 'rgba(8,8,12,0.94)');
        scrim.addColorStop(0.55, 'rgba(8,8,12,0.62)');
        scrim.addColorStop(1, 'rgba(8,8,12,0.30)');
        ctx.fillStyle = scrim;
        ctx.fillRect(0, 0, W, H);
        const bottomFade = ctx.createLinearGradient(0, H * 0.4, 0, H);
        bottomFade.addColorStop(0, 'rgba(6,6,10,0)');
        bottomFade.addColorStop(1, 'rgba(6,6,10,0.75)');
        ctx.fillStyle = bottomFade;
        ctx.fillRect(0, 0, W, H);
    } else {
        ctx.fillStyle = '#0b0b0e';
        ctx.fillRect(0, 0, W, H);
        const grad = ctx.createRadialGradient(W * 0.18, H * 0.22, 20, W * 0.18, H * 0.22, W * 0.85);
        grad.addColorStop(0, 'rgba(116,100,255,0.28)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        const grad2 = ctx.createRadialGradient(W * 0.95, H, 10, W * 0.95, H, W * 0.6);
        grad2.addColorStop(0, 'rgba(87,242,135,0.12)');
        grad2.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad2;
        ctx.fillRect(0, 0, W, H);
    }

    // Selo "COMPRA APROVADA" (topo esquerdo)
    const seloLabel = 'COMPRA APROVADA';
    ctx.font = '700 13px Arial';
    const seloTextW = ctx.measureText(seloLabel).width;
    const seloW = seloTextW + 42, seloH = 30;
    const seloX = PAD, seloY = PAD;
    ctx.fillStyle = 'rgba(87,242,135,0.14)';
    drawRoundedRect(ctx, seloX, seloY, seloW, seloH, seloH / 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(87,242,135,0.45)';
    ctx.lineWidth = 1;
    drawRoundedRect(ctx, seloX + 0.5, seloY + 0.5, seloW - 1, seloH - 1, (seloH - 1) / 2);
    ctx.stroke();
    ctx.fillStyle = '#57f287';
    ctx.beginPath();
    ctx.arc(seloX + 18, seloY + seloH / 2, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e9fff1';
    ctx.fillText(seloLabel, seloX + 30, seloY + seloH / 2 + 4);

    // Nome do servidor (topo direito)
    if (servidorNome) {
        ctx.textAlign = 'right';
        ctx.font = '600 12px Arial';
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.fillText(truncateText(ctx, servidorNome, 300), W - PAD, seloY + seloH / 2 + 4);
        ctx.textAlign = 'left';
    }

    // Avatar + nome do comprador
    const avatarSize = 62, avatarX = PAD, avatarY = seloY + seloH + 26;
    const avatarImg = await carregarImagemSegura(avatarURL);
    ctx.save();
    ctx.fillStyle = ACCENT;
    ctx.beginPath();
    ctx.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2 + 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (avatarImg) {
        drawImageCover(ctx, avatarImg, avatarX, avatarY, avatarSize, avatarSize);
    } else {
        ctx.fillStyle = ACCENT;
        ctx.fillRect(avatarX, avatarY, avatarSize, avatarSize);
    }
    ctx.restore();

    const nameX = avatarX + avatarSize + 20;
    const nameMaxW = W - nameX - PAD - 40;
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 22px Arial';
    ctx.fillText(truncateText(ctx, username || 'Cliente', nameMaxW), nameX, avatarY + 27);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '500 13px Arial';
    ctx.fillText('realizou uma compra no servidor', nameX, avatarY + 48);

    // Linha divisoria sutil
    const dividerY = avatarY + avatarSize + 26;
    const dividerGrad = ctx.createLinearGradient(PAD, 0, W - PAD, 0);
    dividerGrad.addColorStop(0, 'rgba(255,255,255,0.14)');
    dividerGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = dividerGrad;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, dividerY);
    ctx.lineTo(W - PAD, dividerY);
    ctx.stroke();

    // Rodape: cartao com item comprado (esquerda) e valor pago (direita),
    // colunas com largura fixa para nunca se sobrepor.
    const footerY = dividerY + 22;
    const footerH = H - PAD - footerY;
    const footerX = PAD, footerW = W - PAD * 2;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    drawRoundedRect(ctx, footerX, footerY, footerW, footerH, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    drawRoundedRect(ctx, footerX + 0.5, footerY + 0.5, footerW - 1, footerH - 1, 16);
    ctx.stroke();

    const innerPad = 26;
    const rightColW = 230;
    const dividerX = footerX + footerW - rightColW;

    // Coluna esquerda: item comprado
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '700 11px Arial';
    ctx.fillText('ITEM COMPRADO', footerX + innerPad, footerY + 30);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 24px Arial';
    const itemMaxW = dividerX - (footerX + innerPad) - 24;
    ctx.fillText(truncateText(ctx, itemLabel || 'Produto', itemMaxW), footerX + innerPad, footerY + 62);

    // Divisoria vertical entre as colunas
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath();
    ctx.moveTo(dividerX, footerY + 16);
    ctx.lineTo(dividerX, footerY + footerH - 16);
    ctx.stroke();

    // Coluna direita: valor pago (alinhado a direita)
    ctx.textAlign = 'right';
    const rightX = footerX + footerW - innerPad;
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '700 11px Arial';
    ctx.fillText('VALOR PAGO', rightX, footerY + 30);
    ctx.fillStyle = ACCENT;
    ctx.font = '800 27px Arial';
    ctx.fillText(valorFormatado || '', rightX, footerY + 64);
    ctx.textAlign = 'left';

    ctx.restore();

    // Borda externa sutil
    drawRoundedRect(ctx, 0.5, 0.5, W - 1, H - 1, R);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const buffer = canvas.toBuffer('image/png');
    return new AttachmentBuilder(buffer, { name: 'banner-compra.png' });
}

/**
 * Gera o recibo de compra no formato "so a foto" (card escuro com avatar, carrinho, subtotal e valor pago).
 * @param {object} opts
 * @param {string} [opts.avatarURL] - Avatar do comprador.
 * @param {string} [opts.nome] - Nome de exibicao do comprador.
 * @param {string} [opts.username] - @ do comprador.
 * @param {string} opts.itemLabel - Ex: "2x Produto - Campo".
 * @param {string} opts.valorFormatado - Ex: "R$ 13,00".
 * @param {string} [opts.servidorNome]
 * @param {string} [opts.guildIconURL]
 * @returns {Promise<AttachmentBuilder|null>}
 */
async function gerarReciboCompra(opts) {
    if (!createCanvas) return null;
    const { avatarURL, nome, username, itemLabel, valorFormatado, servidorNome, guildIconURL, bannerURL } = opts;
    const personalizacao = configRecibo();
    const accent = corValida(personalizacao.accent, ACCENT);
    const background = corValida(personalizacao.background, '#0B101B');

    const W = 960, H = 500, R = 28, PAD = 44;
    const FONTE = 'Arial, sans-serif';
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    // Fundo
    ctx.save();
    drawRoundedRect(ctx, 0, 0, W, H, R);
    ctx.clip();
    const banner = personalizacao.usarBanner === false ? null : await carregarImagemSegura(bannerURL);
    if (banner) {
        drawImageCover(ctx, banner, 0, 0, W, H);
        ctx.fillStyle = 'rgba(5, 8, 16, 0.78)';
        ctx.fillRect(0, 0, W, H);
    } else {
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, W, H);
        const grad = ctx.createRadialGradient(W / 2, H * 0.15, 20, W / 2, H * 0.15, W * 0.85);
        grad.addColorStop(0, rgba(accent, 0.20));
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
    drawRoundedRect(ctx, 1.5, 1.5, W - 3, H - 3, R);
    ctx.strokeStyle = rgba(accent, 0.55);
    ctx.lineWidth = 3;
    ctx.stroke();

    // Avatar + nome + @ (topo esquerdo)
    const avSize = 46, avX = PAD, avY = 30;
    const avatarImg = await carregarImagemSegura(avatarURL);
    ctx.save();
    ctx.beginPath();
    ctx.arc(avX + avSize / 2, avY + avSize / 2, avSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (avatarImg) drawImageCover(ctx, avatarImg, avX, avY, avSize, avSize);
    else { ctx.fillStyle = accent; ctx.fillRect(avX, avY, avSize, avSize); }
    ctx.restore();

    const textoX = avX + avSize + 10;
    ctx.fillStyle = '#e8f0ff';
    ctx.font = `700 28px ${FONTE}`;
    ctx.fillText(truncateText(ctx, nome || username || 'Cliente', 520), textoX, avY + 25);
    ctx.fillStyle = '#4ea3e8';
    ctx.font = `500 18px ${FONTE}`;
    ctx.fillText(truncateText(ctx, `@${username || nome || 'cliente'}`, 520), textoX, avY + 47);

    // Data e hora (topo direito)
    const partes = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(new Date());
    const p = (t) => (partes.find(x => x.type === t) || {}).value || '--';
    ctx.textAlign = 'right';
    ctx.fillStyle = accent;
    ctx.font = `500 18px ${FONTE}`;
    ctx.fillText(`${p('day')}/${p('month')} - ${p('hour')}:${p('minute')}`, W - PAD, avY + 24);
    ctx.textAlign = 'left';

    // Titulo "Compra Realizada" com selo de check
    const cx = PAD + 2, cy = 116;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(cx, cy, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = background;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 6, cy + 0.5);
    ctx.lineTo(cx - 1.5, cy + 5);
    ctx.lineTo(cx + 6.5, cy - 4.5);
    ctx.stroke();
    ctx.fillStyle = '#f4f7ff';
    ctx.font = `800 40px ${FONTE}`;
    ctx.fillText('Compra Realizada', PAD + 24, cy + 13);

    // Carrinho
    ctx.fillStyle = accent;
    ctx.font = `500 17px ${FONTE}`;
    ctx.fillText('CARRINHO', PAD, 178);
    ctx.fillStyle = '#e6eeff';
    ctx.font = `400 28px ${FONTE}`;
    ctx.textAlign = 'right';
    const precoLargura = ctx.measureText(valorFormatado || '').width;
    ctx.textAlign = 'left';
    ctx.fillText(truncateText(ctx, itemLabel || 'Produto', W - PAD * 2 - precoLargura - 30), PAD, 212);
    ctx.textAlign = 'right';
    ctx.fillText(valorFormatado || '', W - PAD, 212);
    ctx.textAlign = 'left';

    // Subtotal
    ctx.fillStyle = accent;
    ctx.font = `500 17px ${FONTE}`;
    ctx.fillText('SUBTOTAL', PAD, 276);
    ctx.fillStyle = accent;
    ctx.font = `700 26px ${FONTE}`;
    ctx.textAlign = 'right';
    ctx.fillText(valorFormatado || '', W - PAD, 280);
    ctx.textAlign = 'left';

    // Divisoria
    ctx.strokeStyle = rgba(accent, 0.45);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(PAD, 304);
    ctx.lineTo(W - PAD, 304);
    ctx.stroke();

    // Caixa "VALOR PAGO"
    const bx = PAD, by = 328, bw = W - PAD * 2, bh = 80;
    ctx.fillStyle = banner ? 'rgba(5, 8, 16, 0.82)' : background;
    drawRoundedRect(ctx, bx, by, bw, bh, 22);
    ctx.fill();
    ctx.strokeStyle = rgba(accent, 0.65);
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, bx + 1, by + 1, bw - 2, bh - 2, 22);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.font = `500 17px ${FONTE}`;
    ctx.fillText('VALOR PAGO', bx + 22, by + 46);
    ctx.fillStyle = accent;
    ctx.font = `800 58px ${FONTE}`;
    ctx.textAlign = 'right';
    ctx.fillText(valorFormatado || '', bx + bw - 24, by + 62);
    ctx.textAlign = 'left';

    // Rodape: icone do servidor + nome
    const icoSize = 28, icoX = PAD, icoY = 432;
    const icone = await carregarImagemSegura(guildIconURL);
    ctx.save();
    ctx.beginPath();
    ctx.arc(icoX + icoSize / 2, icoY + icoSize / 2, icoSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (icone) drawImageCover(ctx, icone, icoX, icoY, icoSize, icoSize);
    else { ctx.fillStyle = accent; ctx.fillRect(icoX, icoY, icoSize, icoSize); }
    ctx.restore();
    ctx.fillStyle = '#f4f7ff';
    ctx.font = `700 22px ${FONTE}`;
    ctx.fillText(truncateText(ctx, String(servidorNome || 'Servidor').toUpperCase(), W - PAD * 2 - icoSize - 14), icoX + icoSize + 12, icoY + 22);

    return new AttachmentBuilder(canvas.toBuffer('image/png'), { name: 'recibo-compra.png' });
}

module.exports = { gerarBannerLogPublico, gerarReciboCompra };
