// Gera a imagem (banner) do aviso de NOVO ESTOQUE.
// Visual: card escuro com glow na cor da loja, anel de progresso com o "+N adicionados",
// cards de estoque atual / antes / novos %, barra segmentada, selo de nivel de estoque,
// data/hora, logo + nome da loja e chamada para o botao de compra.
// Fundo: banner do produto (desfocado) quando existir, senao um fundo gerado.
// Personalizavel em Painel > Reestock > "Estilo da Imagem" (cor, nome da loja, logo, fundo).
let createCanvas;
try {
    ({ createCanvas } = require("@napi-rs/canvas"));
} catch (e) {
    console.warn('[ImagemRestock] canvas nao disponivel, imagem de restock desabilitada:', e.message);
}
const { AttachmentBuilder } = require("discord.js");
const { carregarImagem } = require("./ImagemCache");

// Baixar banner/logo nunca pode segurar o restock: cada imagem tem no maximo este tempo (depois disso, segue sem ela).
const LIMITE_IMAGEM_MS = 5000;
const comLimite = (promessa, ms, fallback = null) => Promise.race([
    Promise.resolve(promessa).catch(() => fallback),
    new Promise((r) => setTimeout(() => r(fallback), ms))
]);
// Devolve o controle ao event loop (deixa o Discord receber/enviar respostas antes do desenho pesado).
const respirar = () => new Promise((r) => setImmediate(r));

const FONT = 'Arial, sans-serif';
const COR_PADRAO = '#8b5cf6';

// ---------- utilitarios de cor ----------
function corValida(v, fb = COR_PADRAO) {
    const s = String(v || '').trim();
    return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s) ? s : fb;
}
function rgbDe(hex) {
    let h = corValida(hex).replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgba = (hex, a) => { const [r, g, b] = rgbDe(hex); return `rgba(${r},${g},${b},${a})`; };
function clarear(hex, t) {
    const [r, g, b] = rgbDe(hex);
    const f = (c) => Math.round(c + (255 - c) * t);
    return `rgb(${f(r)},${f(g)},${f(b)})`;
}

// ---------- utilitarios de desenho ----------
function rrect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

function cover(ctx, img, x, y, w, h) {
    const ir = img.width / img.height, br = w / h;
    let sx = 0, sy = 0, sw = img.width, sh = img.height;
    if (ir > br) { sw = sh * br; sx = (img.width - sw) / 2; }
    else { sh = sw / br; sy = (img.height - sh) / 2; }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

// texto com espacamento entre letras (letterSpacing nem sempre existe no canvas)
function textoEsp(ctx, txt, x, y, esp, align = 'left') {
    const chars = [...txt];
    const larguras = chars.map(c => ctx.measureText(c).width);
    const total = larguras.reduce((a, b) => a + b, 0) + esp * (chars.length - 1);
    let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
    const old = ctx.textAlign;
    ctx.textAlign = 'left';
    chars.forEach((c, i) => { ctx.fillText(c, cx, y); cx += larguras[i] + esp; });
    ctx.textAlign = old;
    return total;
}
function larguraEsp(ctx, txt, esp) {
    const chars = [...txt];
    return chars.reduce((a, c) => a + ctx.measureText(c).width, 0) + esp * Math.max(0, chars.length - 1);
}

function limpar(txt, fb) {
    const t = String(txt ?? '')
        .replace(/<a?:\w+:\d+>/g, '')
        .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '')
        .replace(/\s+/g, ' ')
        .trim();
    return t || fb;
}

function cortar(ctx, txt, maxW) {
    if (ctx.measureText(txt).width <= maxW) return txt;
    let t = txt;
    while (t.length > 1 && ctx.measureText(t + '...').width > maxW) t = t.slice(0, -1);
    return t.trimEnd() + '...';
}

// quebra o texto em ate maxLinhas linhas
function quebrar(ctx, txt, maxW, maxLinhas) {
    const palavras = txt.split(' ');
    const linhas = [];
    let atual = '';
    for (const p of palavras) {
        const teste = atual ? atual + ' ' + p : p;
        if (ctx.measureText(teste).width <= maxW || !atual) atual = teste;
        else { linhas.push(atual); atual = p; }
    }
    if (atual) linhas.push(atual);
    if (linhas.length > maxLinhas) {
        const resto = linhas.slice(maxLinhas - 1).join(' ');
        return [...linhas.slice(0, maxLinhas - 1), cortar(ctx, resto, maxW)];
    }
    return linhas.map(l => cortar(ctx, l, maxW));
}

function fmtNum(n) {
    n = Number(n) || 0;
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.0', '') + 'M';
    if (n >= 1e5) return Math.round(n / 1e3) + 'k';
    return n.toLocaleString('pt-BR');
}

function nivel(total) {
    if (total <= 5) return { txt: 'POUCAS UNIDADES', cor: '#fbbf24' };
    if (total <= 25) return { txt: 'ESTOQUE MODERADO', cor: '#38bdf8' };
    if (total <= 100) return { txt: 'BOM ESTOQUE', cor: '#34d399' };
    return { txt: 'ESTOQUE ALTO', cor: '#a3e635' };
}

function dataHora() {
    try {
        const d = new Date();
        const p = new Intl.DateTimeFormat('pt-BR', {
            timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit', hour12: false
        }).formatToParts(d).reduce((o, x) => (o[x.type] = x.value, o), {});
        return `${p.day}/${p.month}/${p.year}  ·  ${p.hour}:${p.minute}`;
    } catch { return new Date().toLocaleString('pt-BR'); }
}

// ---------- gerador principal ----------
/**
 * @param {object} o
 * @param {string} o.produto       Nome do produto
 * @param {string} [o.campo]       Nome do campo/variacao
 * @param {number} o.qtd           Quantidade adicionada
 * @param {number} o.total         Estoque total atual
 * @param {string} [o.bannerURL]   Banner do produto (fundo)
 * @param {string} [o.logoURL]     Logo da loja
 * @param {string} [o.servidorNome]
 * @param {string} [o.cor]         Cor de destaque (#hex)
 * @returns {Promise<AttachmentBuilder|null>}
 */
async function gerarImagemRestock(o) {
    if (!createCanvas) return null;

    const W = 1200, H = 570, R = 36, PAD = 46;
    const cor = corValida(o.cor);
    const corClara = clarear(cor, 0.45);
    const qtd = Math.max(0, Number(o.qtd) || 0);
    const total = Math.max(0, Number(o.total) || 0);
    const antes = Math.max(0, total - qtd);
    const pct = total > 0 ? Math.min(100, Math.round((qtd / total) * 100)) : 100;
    const lvl = nivel(total);
    const produto = limpar(o.produto, 'Produto');
    const campo = limpar(o.campo, '');
    const loja = limpar(o.servidorNome, 'Loja');

    // Baixa banner e logo ao mesmo tempo e com limite de tempo, ANTES de desenhar.
    const [banner, logo] = await Promise.all([
        o.bannerURL ? comLimite(carregarImagem(o.bannerURL), LIMITE_IMAGEM_MS) : null,
        o.logoURL ? comLimite(carregarImagem(o.logoURL), LIMITE_IMAGEM_MS) : null
    ]);
    await respirar();

    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    ctx.textBaseline = 'alphabetic';

    // ===== fundo =====
    ctx.save();
    rrect(ctx, 0, 0, W, H, R);
    ctx.clip();

    ctx.fillStyle = '#06080b';
    ctx.fillRect(0, 0, W, H);

    if (banner) {
        // "blur" barato: reduz e amplia com suavizacao
        const mini = createCanvas(80, Math.round(80 * H / W));
        mini.getContext('2d').drawImage(banner, 0, 0, mini.width, mini.height);
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = 0.55;
        ctx.drawImage(mini, 0, 0, W, H);
        ctx.globalAlpha = 1;
    }
    const scrim = ctx.createLinearGradient(0, 0, W, H);
    scrim.addColorStop(0, banner ? 'rgba(5,7,10,0.86)' : 'rgba(5,7,10,0.35)');
    scrim.addColorStop(1, banner ? 'rgba(5,7,10,0.78)' : 'rgba(5,7,10,0.60)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, W, H);

    const g1 = ctx.createRadialGradient(230, 280, 10, 230, 280, 520);
    g1.addColorStop(0, rgba(cor, 0.34));
    g1.addColorStop(1, rgba(cor, 0));
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);
    const g2 = ctx.createRadialGradient(W, H, 10, W, H, 520);
    g2.addColorStop(0, rgba(cor, 0.20));
    g2.addColorStop(1, rgba(cor, 0));
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);

    // pontinhos sutis
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    for (let x = 20; x < W; x += 26) for (let y = 20; y < H; y += 26) ctx.fillRect(x, y, 2, 2);

    // numero gigante marca d'agua (so se couber)
    ctx.save();
    ctx.font = `900 360px ${FONT}`;
    ctx.fillStyle = rgba(cor, 0.06);
    ctx.textAlign = 'right';
    ctx.fillText(`+${fmtNum(qtd)}`, W - 10, H - 70);
    ctx.restore();
    ctx.restore();

    // borda do card (gradiente) + brilho no topo
    ctx.save();
    const borda = ctx.createLinearGradient(0, 0, W, H);
    borda.addColorStop(0, rgba(cor, 0.85));
    borda.addColorStop(0.5, 'rgba(255,255,255,0.10)');
    borda.addColorStop(1, rgba(cor, 0.55));
    ctx.strokeStyle = borda;
    ctx.lineWidth = 2.5;
    rrect(ctx, 1.5, 1.5, W - 3, H - 3, R - 1);
    ctx.stroke();
    ctx.restore();

    // ===== anel de progresso (esquerda) =====
    const cx = 232, cy = 262, rr = 126, esp = 24;
    // marcas
    for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2 - Math.PI / 2;
        const grande = i % 6 === 0;
        const r1 = rr + esp / 2 + 14, r2 = r1 + (grande ? 16 : 8);
        ctx.strokeStyle = grande ? rgba(cor, 0.7) : 'rgba(255,255,255,0.16)';
        ctx.lineWidth = grande ? 3 : 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
        ctx.stroke();
    }
    // miolo
    const miolo = ctx.createRadialGradient(cx, cy, 10, cx, cy, rr);
    miolo.addColorStop(0, rgba(cor, 0.22));
    miolo.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = miolo;
    ctx.beginPath(); ctx.arc(cx, cy, rr - esp / 2, 0, Math.PI * 2); ctx.fill();
    // trilho
    ctx.lineWidth = esp;
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
    // progresso (parte "nova" do estoque)
    const frac = Math.max(0.05, Math.min(1, total > 0 ? qtd / total : 1));
    const ini = -Math.PI / 2, fim = ini + Math.PI * 2 * frac;
    const gArc = ctx.createLinearGradient(cx - rr, cy - rr, cx + rr, cy + rr);
    gArc.addColorStop(0, cor);
    gArc.addColorStop(1, corClara);
    ctx.save();
    ctx.shadowColor = rgba(cor, 0.9);
    ctx.shadowBlur = 26;
    ctx.lineCap = 'round';
    ctx.strokeStyle = gArc;
    ctx.beginPath(); ctx.arc(cx, cy, rr, ini, fim); ctx.stroke();
    ctx.restore();
    // bolinha na ponta
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(cx + Math.cos(fim) * rr, cy + Math.sin(fim) * rr, 6, 0, Math.PI * 2); ctx.fill();

    // +N no centro
    const txtQtd = `+${fmtNum(qtd)}`;
    let fs = 92;
    ctx.font = `900 ${fs}px ${FONT}`;
    while (ctx.measureText(txtQtd).width > 190 && fs > 40) { fs -= 4; ctx.font = `900 ${fs}px ${FONT}`; }
    ctx.save();
    ctx.shadowColor = rgba(cor, 0.8);
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(txtQtd, cx, cy + fs * 0.28);
    ctx.restore();
    ctx.font = `700 15px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    textoEsp(ctx, qtd === 1 ? 'ADICIONADO' : 'ADICIONADOS', cx, cy + fs * 0.28 + 34, 4, 'center');

    // selo de nivel de estoque
    ctx.font = `800 15px ${FONT}`;
    const lw = larguraEsp(ctx, lvl.txt, 3);
    const bw = lw + 56, bh = 38, bx = cx - bw / 2, by = 452;
    ctx.fillStyle = rgba(lvl.cor, 0.14);
    rrect(ctx, bx, by, bw, bh, bh / 2); ctx.fill();
    ctx.strokeStyle = rgba(lvl.cor, 0.6);
    ctx.lineWidth = 1.5;
    rrect(ctx, bx + 0.75, by + 0.75, bw - 1.5, bh - 1.5, bh / 2); ctx.stroke();
    ctx.fillStyle = lvl.cor;
    ctx.beginPath(); ctx.arc(bx + 24, by + bh / 2, 5, 0, Math.PI * 2); ctx.fill();
    textoEsp(ctx, lvl.txt, bx + 40, by + bh / 2 + 5.5, 3);

    // ===== coluna direita =====
    const X = 470, RW = W - PAD - X; // largura util

    // pill do topo com raio
    const pillTxt = antes === 0 ? 'VOLTOU AO ESTOQUE' : 'ESTOQUE REPOSTO';
    ctx.font = `800 17px ${FONT}`;
    const pw = larguraEsp(ctx, pillTxt, 4) + 78, ph = 44, py = 40;
    const gPill = ctx.createLinearGradient(X, 0, X + pw, 0);
    gPill.addColorStop(0, cor);
    gPill.addColorStop(1, corClara);
    ctx.save();
    ctx.shadowColor = rgba(cor, 0.6);
    ctx.shadowBlur = 20;
    ctx.fillStyle = gPill;
    rrect(ctx, X, py, pw, ph, 14); ctx.fill();
    ctx.restore();
    // raio
    ctx.fillStyle = '#071014';
    ctx.beginPath();
    const bx0 = X + 22, by0 = py + 10;
    ctx.moveTo(bx0 + 9, by0); ctx.lineTo(bx0, by0 + 14); ctx.lineTo(bx0 + 7, by0 + 14);
    ctx.lineTo(bx0 + 4, by0 + 24); ctx.lineTo(bx0 + 15, by0 + 9); ctx.lineTo(bx0 + 8, by0 + 9);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#071014';
    textoEsp(ctx, pillTxt, X + 52, py + 29, 4);

    // data/hora
    ctx.font = `600 18px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.textAlign = 'right';
    ctx.fillText(dataHora(), W - PAD, py + 29);
    ctx.textAlign = 'left';

    // titulo (produto) - 1 ou 2 linhas
    let tfs = 56, linhas;
    for (; tfs >= 34; tfs -= 4) {
        ctx.font = `900 ${tfs}px ${FONT}`;
        linhas = quebrar(ctx, produto, RW, 2);
        if (linhas.length === 1 || tfs <= 40) break;
    }
    ctx.font = `900 ${tfs}px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    const ty0 = linhas.length === 1 ? 152 : 140;
    linhas.forEach((l, i) => ctx.fillText(l, X, ty0 + i * (tfs + 6)));
    const tyFim = ty0 + (linhas.length - 1) * (tfs + 6);

    // barra de destaque + chip do campo
    const gBar = ctx.createLinearGradient(X, 0, X + 280, 0);
    gBar.addColorStop(0, cor);
    gBar.addColorStop(1, rgba(cor, 0));
    ctx.fillStyle = gBar;
    rrect(ctx, X, tyFim + 18, 280, 6, 3); ctx.fill();
    if (campo) {
        ctx.font = `700 15px ${FONT}`;
        const ct = cortar(ctx, campo.toUpperCase(), 380);
        const cw = larguraEsp(ctx, ct, 2) + 34;
        const chipX = X + 300;
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        rrect(ctx, chipX, tyFim + 7, cw, 28, 14); ctx.fill();
        ctx.fillStyle = corClara;
        textoEsp(ctx, ct, chipX + 17, tyFim + 26, 2);
    }

    // cards de estatistica
    const cardY = 262, cardH = 124, gap = 18, cardW = (RW - gap * 2) / 3;
    const cards = [
        { lbl: 'ESTOQUE ATUAL', val: fmtNum(total), cor: '#ffffff' },
        { lbl: 'ANTES', val: fmtNum(antes), cor: 'rgba(255,255,255,0.72)' },
        { lbl: 'NOVOS', val: `${pct}%`, cor: corClara },
    ];
    cards.forEach((c, i) => {
        const x = X + i * (cardW + gap);
        const gc = ctx.createLinearGradient(0, cardY, 0, cardY + cardH);
        gc.addColorStop(0, 'rgba(255,255,255,0.08)');
        gc.addColorStop(1, 'rgba(255,255,255,0.025)');
        ctx.fillStyle = gc;
        rrect(ctx, x, cardY, cardW, cardH, 22); ctx.fill();
        ctx.strokeStyle = i === 2 ? rgba(cor, 0.55) : 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 1.5;
        rrect(ctx, x + 0.75, cardY + 0.75, cardW - 1.5, cardH - 1.5, 21); ctx.stroke();
        ctx.font = `700 14px ${FONT}`;
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        textoEsp(ctx, c.lbl, x + cardW / 2, cardY + 34, 3, 'center');
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(x + cardW / 2 - 22, cardY + 46, 44, 2);
        let vfs = 58;
        ctx.font = `900 ${vfs}px ${FONT}`;
        while (ctx.measureText(c.val).width > cardW - 28 && vfs > 26) { vfs -= 4; ctx.font = `900 ${vfs}px ${FONT}`; }
        ctx.save();
        if (i === 2) { ctx.shadowColor = rgba(cor, 0.7); ctx.shadowBlur = 18; }
        ctx.fillStyle = c.cor;
        ctx.textAlign = 'center';
        ctx.fillText(c.val, x + cardW / 2, cardY + 102);
        ctx.restore();
    });

    // barra segmentada: parte antiga + parte nova
    const barY = 412, barH = 16;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    rrect(ctx, X, barY, RW, barH, barH / 2); ctx.fill();
    const wAntes = total > 0 ? RW * (antes / total) : 0;
    ctx.save();
    rrect(ctx, X, barY, RW, barH, barH / 2); ctx.clip();
    if (wAntes > 0) { ctx.fillStyle = 'rgba(255,255,255,0.30)'; ctx.fillRect(X, barY, wAntes, barH); }
    const gNovo = ctx.createLinearGradient(X + wAntes, 0, X + RW, 0);
    gNovo.addColorStop(0, cor);
    gNovo.addColorStop(1, corClara);
    ctx.fillStyle = gNovo;
    ctx.fillRect(X + wAntes, barY, RW - wAntes, barH);
    ctx.restore();
    ctx.font = `600 17px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillText(`${fmtNum(antes)} que já estavam`, X, barY + 42);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'right';
    ctx.fillText(`+${fmtNum(qtd)} novos (${pct}%)`, X + RW, barY + 42);
    ctx.textAlign = 'left';

    // ===== rodape =====
    const fy = 500;
    const gDiv = ctx.createLinearGradient(PAD, 0, W - PAD, 0);
    gDiv.addColorStop(0, rgba(cor, 0.0));
    gDiv.addColorStop(0.5, rgba(cor, 0.55));
    gDiv.addColorStop(1, rgba(cor, 0.0));
    ctx.fillStyle = gDiv;
    ctx.fillRect(PAD, fy - 6, W - PAD * 2, 2);

    const ls = 46, lx = PAD, ly = fy + 6;
    ctx.save();
    ctx.beginPath(); ctx.arc(lx + ls / 2, ly + ls / 2, ls / 2, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
    if (logo) cover(ctx, logo, lx, ly, ls, ls);
    else {
        ctx.fillStyle = cor; ctx.fillRect(lx, ly, ls, ls);
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 22px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(loja.charAt(0).toUpperCase(), lx + ls / 2, ly + ls / 2 + 8);
        ctx.textAlign = 'left';
    }
    ctx.restore();
    ctx.strokeStyle = rgba(cor, 0.8);
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(lx + ls / 2, ly + ls / 2, ls / 2, 0, Math.PI * 2); ctx.stroke();

    ctx.font = `800 21px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    textoEsp(ctx, cortar(ctx, loja.toUpperCase(), 520), lx + ls + 18, ly + ls / 2 + 8, 4);

    // chamada + seta
    ctx.font = `800 18px ${FONT}`;
    ctx.fillStyle = corClara;
    textoEsp(ctx, 'COMPRE PELO BOTÃO ABAIXO', W - PAD - 34, ly + ls / 2 + 7, 3, 'right');
    ctx.strokeStyle = corClara;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(W - PAD - 24, ly + ls / 2 - 4);
    ctx.lineTo(W - PAD - 16, ly + ls / 2 + 5);
    ctx.lineTo(W - PAD - 8, ly + ls / 2 - 4);
    ctx.stroke();

    await respirar();
    // encode() e assincrono (nao trava o bot); toBuffer so como reserva.
    const png = typeof canvas.encode === 'function' ? await canvas.encode('png') : canvas.toBuffer('image/png');
    return new AttachmentBuilder(png, { name: 'restock.png' });
}

module.exports = { gerarImagemRestock, corValida };
