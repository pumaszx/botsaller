// Gera a imagem (card) do evento "Key resgatada" usada nos estilos com foto
// (Embed com foto, Container com foto e So a foto) do Sistema de Keys.
// Se o canvas nao estiver disponivel, retorna null e o sistema cai no estilo sem foto.
let createCanvas, loadImage;
try {
    const canvasMod = require("@napi-rs/canvas");
    createCanvas = canvasMod.createCanvas;
    loadImage = canvasMod.loadImage;
} catch (e) {
    console.warn("[KeysImagem] canvas nao disponivel, imagens do evento de keys desabilitadas:", e.message);
}
const axios = require("axios");
const { AttachmentBuilder } = require("discord.js");

const ACCENT = "#7464ff";
const NOME_ARQUIVO = "key-resgatada.png";

function rgba(hex, alpha) {
    const raw = String(hex || ACCENT).replace("#", "");
    const full = raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw;
    if (!/^[0-9a-fA-F]{6}$/.test(full)) return `rgba(116,100,255,${alpha})`;
    const n = parseInt(full, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function retanguloArredondado(ctx, x, y, w, h, r) {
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

function imagemCobrindo(ctx, img, x, y, w, h) {
    const proporcaoImg = img.width / img.height;
    const proporcaoCaixa = w / h;
    let sx, sy, sw, sh;
    if (proporcaoImg > proporcaoCaixa) {
        sh = img.height; sw = sh * proporcaoCaixa; sx = (img.width - sw) / 2; sy = 0;
    } else {
        sw = img.width; sh = sw / proporcaoCaixa; sx = 0; sy = (img.height - sh) / 2;
    }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function truncar(ctx, texto, larguraMax) {
    let t = String(texto ?? "");
    if (ctx.measureText(t).width <= larguraMax) return t;
    while (t.length > 1 && ctx.measureText(`${t}...`).width > larguraMax) t = t.slice(0, -1);
    return `${t}...`;
}

async function carregarImagem(url) {
    if (!loadImage || typeof url !== "string" || !/^https?:\/\//i.test(url)) return null;
    try {
        const resp = await axios.get(url, { responseType: "arraybuffer", timeout: 8000, maxContentLength: 8 * 1024 * 1024 });
        return await loadImage(Buffer.from(resp.data));
    } catch {
        return null;
    }
}

/**
 * @param {object} o
 * @param {string} [o.fundoURL]   imagem de fundo (opcional)
 * @param {string} [o.avatarURL]  avatar de quem resgatou
 * @param {string} [o.usuario]    nome de quem resgatou
 * @param {string} o.recompensa   o que a key deu (ex: "Cargo VIP" / "1x Netflix")
 * @param {string} [o.servidor]
 * @param {string} [o.cor]        cor de destaque (#hex)
 * @returns {Promise<AttachmentBuilder|null>}
 */
async function gerarImagemKey(o) {
    if (!createCanvas) return null;
    try {
        const W = 1000, H = 320, R = 26, PAD = 32;
        const cor = /^#[0-9a-fA-F]{6}$/.test(String(o.cor || "")) ? o.cor : ACCENT;
        const canvas = createCanvas(W, H);
        const ctx = canvas.getContext("2d");

        ctx.save();
        retanguloArredondado(ctx, 0, 0, W, H, R);
        ctx.clip();

        const fundo = await carregarImagem(o.fundoURL);
        if (fundo) {
            imagemCobrindo(ctx, fundo, 0, 0, W, H);
            const escuro = ctx.createLinearGradient(0, 0, W, 0);
            escuro.addColorStop(0, "rgba(8,8,12,0.94)");
            escuro.addColorStop(0.6, "rgba(8,8,12,0.66)");
            escuro.addColorStop(1, "rgba(8,8,12,0.38)");
            ctx.fillStyle = escuro;
            ctx.fillRect(0, 0, W, H);
        } else {
            ctx.fillStyle = "#0b0b0e";
            ctx.fillRect(0, 0, W, H);
            const brilho = ctx.createRadialGradient(W * 0.18, H * 0.22, 20, W * 0.18, H * 0.22, W * 0.85);
            brilho.addColorStop(0, rgba(cor, 0.30));
            brilho.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = brilho;
            ctx.fillRect(0, 0, W, H);
        }

        // Selo "KEY RESGATADA"
        const selo = "KEY RESGATADA";
        ctx.font = "700 13px Arial";
        const seloW = ctx.measureText(selo).width + 42, seloH = 30;
        ctx.fillStyle = rgba(cor, 0.16);
        retanguloArredondado(ctx, PAD, PAD, seloW, seloH, seloH / 2);
        ctx.fill();
        ctx.strokeStyle = rgba(cor, 0.55);
        ctx.lineWidth = 1;
        retanguloArredondado(ctx, PAD + 0.5, PAD + 0.5, seloW - 1, seloH - 1, (seloH - 1) / 2);
        ctx.stroke();
        ctx.fillStyle = cor;
        ctx.beginPath();
        ctx.arc(PAD + 18, PAD + seloH / 2, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.fillText(selo, PAD + 30, PAD + seloH / 2 + 4);

        if (o.servidor) {
            ctx.textAlign = "right";
            ctx.font = "600 12px Arial";
            ctx.fillStyle = "rgba(255,255,255,0.55)";
            ctx.fillText(truncar(ctx, o.servidor, 300), W - PAD, PAD + seloH / 2 + 4);
            ctx.textAlign = "left";
        }

        // Avatar + nome
        const av = 62, avX = PAD, avY = PAD + seloH + 26;
        ctx.fillStyle = cor;
        ctx.beginPath();
        ctx.arc(avX + av / 2, avY + av / 2, av / 2 + 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.beginPath();
        ctx.arc(avX + av / 2, avY + av / 2, av / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        const avatar = await carregarImagem(o.avatarURL);
        if (avatar) imagemCobrindo(ctx, avatar, avX, avY, av, av);
        else { ctx.fillStyle = cor; ctx.fillRect(avX, avY, av, av); }
        ctx.restore();

        const nomeX = avX + av + 20;
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 22px Arial";
        ctx.fillText(truncar(ctx, o.usuario || "Membro", W - nomeX - PAD - 40), nomeX, avY + 27);
        ctx.fillStyle = "rgba(255,255,255,0.55)";
        ctx.font = "500 13px Arial";
        ctx.fillText("resgatou uma key no servidor", nomeX, avY + 48);

        // Caixa da recompensa
        const bx = PAD, bw = W - PAD * 2, bh = 88, by = H - PAD - bh;
        ctx.fillStyle = "rgba(255,255,255,0.06)";
        retanguloArredondado(ctx, bx, by, bw, bh, 18);
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.10)";
        retanguloArredondado(ctx, bx + 0.5, by + 0.5, bw - 1, bh - 1, 18);
        ctx.stroke();
        ctx.fillStyle = rgba(cor, 1);
        retanguloArredondado(ctx, bx + 18, by + 18, 5, bh - 36, 3);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.55)";
        ctx.font = "700 12px Arial";
        ctx.fillText("RECOMPENSA", bx + 38, by + 34);
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 26px Arial";
        ctx.fillText(truncar(ctx, o.recompensa || "Recompensa", bw - 76), bx + 38, by + 68);

        ctx.restore();
        return new AttachmentBuilder(canvas.toBuffer("image/png"), { name: NOME_ARQUIVO });
    } catch (e) {
        console.warn("[KeysImagem] falha ao gerar imagem:", e.message);
        return null;
    }
}

module.exports = { gerarImagemKey, NOME_ARQUIVO };
