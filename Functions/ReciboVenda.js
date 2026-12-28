let createCanvas, loadImage;
try {
    const canvasMod = require("@napi-rs/canvas");
    createCanvas = canvasMod.createCanvas;
    loadImage = canvasMod.loadImage;
} catch (e) {
    console.warn('[ReciboVenda] canvas nao disponivel, imagem de recibo desabilitada:', e.message);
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
    if (!Number.isFinite(n)) return `rgba(37,99,235,${alpha})`;
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function formatBRL(value) {
    return `R$ ${Number(value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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
 * Gera a imagem do recibo de uma venda aprovada.
 * @param {object} opts
 * @param {string} opts.username - Nome do comprador.
 * @param {string} opts.avatarURL - URL do avatar do comprador.
 * @param {string} opts.itemLabel - Descricao do item comprado (ex: "1x Produto - Campo").
 * @param {number} opts.subtotal - Subtotal do carrinho.
 * @param {number} opts.valorPago - Valor efetivamente pago.
 * @param {string} [opts.bannerURL] - Banner do produto (usado como fundo). Se ausente, usa fundo padrao.
 * @returns {Promise<AttachmentBuilder|null>}
 */
async function gerarReciboVenda(opts) {
    if (!createCanvas) return null;
    const { username, avatarURL, itemLabel, subtotal, valorPago, bannerURL } = opts;
    const personalizacao = configRecibo();
    const accent = personalizacao.accent || ACCENT;
    const background = personalizacao.background || '#0B101B';

    const W = 700, H = 430, R = 22, PAD = 32;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    ctx.save();
    drawRoundedRect(ctx, 0, 0, W, H, R);
    ctx.clip();

    const banner = personalizacao.usarBanner === false ? null : await carregarImagemSegura(bannerURL);

    if (banner) {
        drawImageCover(ctx, banner, 0, 0, W, H);
        ctx.fillStyle = 'rgba(6,6,10,0.6)';
        ctx.fillRect(0, 0, W, H);
        const scrim = ctx.createLinearGradient(0, H * 0.25, 0, H);
        scrim.addColorStop(0, 'rgba(6,6,10,0)');
        scrim.addColorStop(1, 'rgba(6,6,10,0.85)');
        ctx.fillStyle = scrim;
        ctx.fillRect(0, 0, W, H);
    } else {
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, W, H);
        const grad = ctx.createRadialGradient(W / 2, H * 0.2, 40, W / 2, H * 0.2, W * 0.8);
        grad.addColorStop(0, rgba(accent, 0.20));
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
    }

    // Cabecalho: "RECIBO" + selo "PAGO"
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '700 12px Arial';
    ctx.fillText('R E C I B O', PAD, PAD + 6);

    ctx.font = '700 12px Arial';
    const pagoLabel = 'PAGO';
    const pagoTextW = ctx.measureText(pagoLabel).width;
    const pillW = pagoTextW + 38, pillH = 26;
    const pillX = W - PAD - pillW, pillY = PAD - 14;
    ctx.fillStyle = 'rgba(15,15,20,0.55)';
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.fillStyle = '#57f287';
    ctx.beginPath();
    ctx.arc(pillX + 16, pillY + pillH / 2, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(pagoLabel, pillX + 26, pillY + pillH / 2 + 4);

    // Avatar + nome do comprador
    const avatarSize = 54, avatarX = PAD, avatarY = PAD + 26;
    const avatarImg = await carregarImagemSegura(avatarURL);
    ctx.save();
    ctx.beginPath();
    ctx.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (avatarImg) {
        drawImageCover(ctx, avatarImg, avatarX, avatarY, avatarSize, avatarSize);
    } else {
        ctx.fillStyle = accent;
        ctx.fillRect(avatarX, avatarY, avatarSize, avatarSize);
    }
    ctx.restore();

    const nameX = avatarX + avatarSize + 16;
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 19px Arial';
    ctx.fillText(truncateText(ctx, username || 'Cliente', W - nameX - PAD - 130), nameX, avatarY + 24);

    const agora = new Date();
    const dataStr = `${String(agora.getDate()).padStart(2, '0')}/${String(agora.getMonth() + 1).padStart(2, '0')} as ${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`;
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '500 12px Arial';
    ctx.textAlign = 'right';
    ctx.fillText(dataStr, W - PAD, avatarY + 20);
    ctx.textAlign = 'left';

    // Titulo
    const titleY = avatarY + avatarSize + 44;
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 30px Arial';
    ctx.fillText('Compra Realizada', PAD, titleY);

    // Linha divisoria
    const dividerY = titleY + 26;
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, dividerY);
    ctx.lineTo(W - PAD, dividerY);
    ctx.stroke();

    // Carrinho
    let y = dividerY + 30;
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.font = '700 11px Arial';
    ctx.fillText('C A R R I N H O', PAD, y);

    y += 26;
    ctx.font = '600 15px Arial';
    ctx.fillStyle = '#ffffff';
    const precoTxt = formatBRL(subtotal);
    const precoW = ctx.measureText(precoTxt).width;
    ctx.fillText(truncateText(ctx, itemLabel || 'Produto', W - PAD * 2 - precoW - 20), PAD, y);
    ctx.textAlign = 'right';
    ctx.fillText(precoTxt, W - PAD, y);
    ctx.textAlign = 'left';

    y += 34;
    ctx.font = '500 13px Arial';
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillText('SUBTOTAL', PAD, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(formatBRL(subtotal), W - PAD, y);
    ctx.textAlign = 'left';

    // Caixa "VALOR PAGO"
    const boxY = y + 22, boxH = 70;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    drawRoundedRect(ctx, PAD, boxY, W - PAD * 2, boxH, 14);
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '600 13px Arial';
    ctx.fillText('VALOR PAGO', PAD + 22, boxY + boxH / 2 + 5);

    ctx.textAlign = 'right';
    ctx.fillStyle = accent;
    ctx.font = '800 30px Arial';
    ctx.fillText(formatBRL(valorPago), W - PAD - 22, boxY + boxH / 2 + 10);
    ctx.textAlign = 'left';

    ctx.restore();

    // Borda sutil da carta
    drawRoundedRect(ctx, 0.5, 0.5, W - 1, H - 1, R);
    ctx.strokeStyle = rgba(accent, 0.55);
    ctx.lineWidth = 1;
    ctx.stroke();

    // Marca d'agua "Flux Applications" no rodape
    const wmY = H - 18;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(PAD + 4, wmY - 4, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '600 12px Arial';
    ctx.fillText('Flux Applications', PAD + 16, wmY);

    const buffer = canvas.toBuffer('image/png');
    return new AttachmentBuilder(buffer, { name: 'recibo-venda.png' });
}

module.exports = { gerarReciboVenda };
