// Mensagem de venda personalizada (editor livre da dashboard): normaliza o "design" salvo e desenha a imagem via canvas.
// O design chega como JSON compacto (ate 24000 chars). TUDO que vem dele e revalidado aqui: cores, tamanhos, fontes e URLs.
// Designs antigos (v1) continuam funcionando: sao convertidos para elementos livres na leitura.
let createCanvas, loadImage, GlobalFonts;
try { ({ createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas')); } catch (e) { console.warn('[BannerPersonalizado] canvas indisponivel:', e.message); }
const axios = require('axios');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AttachmentBuilder } = require('discord.js');
const { carregarImagem } = require('./ImagemCache');

const MAX_JSON = 24000;
/* ===== NUCLEO DO DESIGN (identico no bot e na dashboard: normalizacao + desenho) ===== */
const FORMATS = { wide: [1000, 320], card: [800, 420], square: [640, 640], banner: [1200, 400], tall: [640, 800] };
const MAX_EL = 40;
const SYS = { 'sys-sans': 'Arial, Helvetica, sans-serif', 'sys-serif': 'Georgia, "Times New Roman", serif', 'sys-mono': '"Courier New", monospace', 'sys-display': 'Impact, "Arial Black", Arial, sans-serif' };
const LEGACY_FONT = { sans: 'sys-sans', serif: 'sys-serif', mono: 'sys-mono', display: 'sys-display' };
// [id (fontsource), nome, categoria, pesos]
const FONT_LIST = [
  ['sys-sans', 'Arial', 'Sistema', [400, 700]], ['sys-serif', 'Georgia', 'Sistema', [400, 700]], ['sys-mono', 'Courier', 'Sistema', [400, 700]], ['sys-display', 'Impact', 'Sistema', [400, 700]],
  ['inter', 'Inter', 'Moderna', [400, 700]], ['poppins', 'Poppins', 'Moderna', [400, 700]], ['montserrat', 'Montserrat', 'Moderna', [400, 700]], ['roboto', 'Roboto', 'Moderna', [400, 700]],
  ['nunito', 'Nunito', 'Moderna', [400, 700]], ['raleway', 'Raleway', 'Moderna', [400, 700]], ['outfit', 'Outfit', 'Moderna', [400, 700]], ['space-grotesk', 'Space Grotesk', 'Moderna', [400, 700]],
  ['dm-sans', 'DM Sans', 'Moderna', [400, 700]], ['plus-jakarta-sans', 'Plus Jakarta Sans', 'Moderna', [400, 700]], ['sora', 'Sora', 'Moderna', [400, 700]], ['manrope', 'Manrope', 'Moderna', [400, 700]],
  ['lexend', 'Lexend', 'Moderna', [400, 700]], ['rubik', 'Rubik', 'Moderna', [400, 700]], ['work-sans', 'Work Sans', 'Moderna', [400, 700]], ['fredoka', 'Fredoka', 'Moderna', [400, 700]],
  ['bebas-neue', 'Bebas Neue', 'Impacto', [400]], ['anton', 'Anton', 'Impacto', [400]], ['oswald', 'Oswald', 'Impacto', [400, 700]], ['archivo-black', 'Archivo Black', 'Impacto', [400]],
  ['bangers', 'Bangers', 'Impacto', [400]], ['russo-one', 'Russo One', 'Impacto', [400]], ['righteous', 'Righteous', 'Impacto', [400]], ['lilita-one', 'Lilita One', 'Impacto', [400]],
  ['luckiest-guy', 'Luckiest Guy', 'Impacto', [400]], ['black-ops-one', 'Black Ops One', 'Impacto', [400]], ['staatliches', 'Staatliches', 'Impacto', [400]], ['teko', 'Teko', 'Impacto', [400, 700]],
  ['bungee', 'Bungee', 'Impacto', [400]], ['paytone-one', 'Paytone One', 'Impacto', [400]], ['titan-one', 'Titan One', 'Impacto', [400]], ['passion-one', 'Passion One', 'Impacto', [400, 700]],
  ['orbitron', 'Orbitron', 'Tecnologia', [400, 700]], ['audiowide', 'Audiowide', 'Tecnologia', [400]], ['chakra-petch', 'Chakra Petch', 'Tecnologia', [400, 700]], ['press-start-2p', 'Press Start 2P', 'Tecnologia', [400]],
  ['playfair-display', 'Playfair Display', 'Clássica', [400, 700]], ['merriweather', 'Merriweather', 'Clássica', [400, 700]], ['lora', 'Lora', 'Clássica', [400, 700]], ['cinzel', 'Cinzel', 'Clássica', [400, 700]],
  ['cormorant-garamond', 'Cormorant Garamond', 'Clássica', [400, 700]], ['dm-serif-display', 'DM Serif Display', 'Clássica', [400]], ['abril-fatface', 'Abril Fatface', 'Clássica', [400]], ['bodoni-moda', 'Bodoni Moda', 'Clássica', [400, 700]],
  ['pacifico', 'Pacifico', 'Manuscrita', [400]], ['dancing-script', 'Dancing Script', 'Manuscrita', [400, 700]], ['lobster', 'Lobster', 'Manuscrita', [400]], ['great-vibes', 'Great Vibes', 'Manuscrita', [400]],
  ['satisfy', 'Satisfy', 'Manuscrita', [400]], ['caveat', 'Caveat', 'Manuscrita', [400, 700]], ['permanent-marker', 'Permanent Marker', 'Manuscrita', [400]], ['sacramento', 'Sacramento', 'Manuscrita', [400]],
  ['kaushan-script', 'Kaushan Script', 'Manuscrita', [400]], ['yellowtail', 'Yellowtail', 'Manuscrita', [400]],
  ['jetbrains-mono', 'JetBrains Mono', 'Mono', [400, 700]], ['fira-code', 'Fira Code', 'Mono', [400, 700]], ['space-mono', 'Space Mono', 'Mono', [400, 700]], ['vt323', 'VT323', 'Mono', [400]], ['share-tech-mono', 'Share Tech Mono', 'Mono', [400]],
];
const FONT_MAP = Object.fromEntries(FONT_LIST.map((f) => [f[0], f]));
const fontId = (v, d) => { v = LEGACY_FONT[v] || v; return FONT_MAP[v] ? v : d; };
const fontCss = (id) => SYS[id] || `"oa-${id}", Arial, sans-serif`;
const fontW = (id, bold) => { const w = FONT_MAP[id] ? FONT_MAP[id][3] : [400, 700]; return bold ? (w.includes(700) ? 700 : Math.max(...w)) : (w.includes(400) ? 400 : Math.min(...w)); };
const fontUrl = (id, w) => `https://cdn.jsdelivr.net/fontsource/fonts/${id}@latest/latin-${w}-normal.woff`;

const clampN = (n, lo, hi, d) => { n = Number(n); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const flag = (v, d) => (v === undefined || v === null ? d : v === 0 || v === false || v === '0' ? 0 : 1);
const hex = (v, d) => {
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(String(v || ''));
  if (!m) return d;
  return '#' + (m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1]).toLowerCase();
};
const urlOk = (v) => { const s = String(v || '').trim(); return /^https:\/\/[^\s]{3,900}$/.test(s) ? s : ''; };
const txt = (v, d, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').slice(0, max) : d);
const clone = (o) => JSON.parse(JSON.stringify(o));
const AL = ['left', 'center', 'right'], VA = ['top', 'middle', 'bottom'];

// Padroes de cada tipo de elemento (o que for igual ao padrao nao e gravado no JSON)
const ED = {
  text: { s: 'Texto', c: '#ffffff', z: 24, b: 0, ft: '', al: 'left', va: 'middle', lh: 120, up: 0, fit: 1, sc: '', sw: 0, sh: 0 },
  img: { src: 'url', u: '', fit: 'cover', rd: 0, bw: 0, bc: '#ffffff', sh: 0 },
  shape: { k: 'rect', f: 'solid', c: '#ffffff22', c2: '#000000', d: 135, rd: 0, bw: 0, bc: '#ffffff', sh: 0, cl: 0, s: '', tc: '#ffffff', z: 18, b: 1, ft: '', al: 'center' },
};
const ED_COMMON = { rot: 0, op: 100, on: 1, pid: '', nm: '' };

function normEl(it, W, H) {
  if (!it || typeof it !== 'object') return null;
  const t = oneOf(it.t, ['text', 'img', 'shape'], null); if (!t) return null;
  const d = ED[t];
  const o = {
    id: String(it.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 6), t,
    x: clampN(it.x, -W, W * 2, 0), y: clampN(it.y, -H, H * 2, 0),
    w: clampN(it.w, 4, 3000, t === 'text' ? 240 : 120), h: clampN(it.h, 4, 3000, t === 'text' ? 48 : 120),
    rot: clampN(it.rot, -180, 180, 0), op: clampN(it.op, 0, 100, 100), on: flag(it.on, 1),
    pid: String(it.pid || '').replace(/[^a-z0-9]/gi, '').slice(0, 6), nm: txt(it.nm, '', 24),
  };
  if (t === 'text') Object.assign(o, {
    s: txt(it.s, d.s, 300), c: hex(it.c, d.c), z: clampN(it.z, 6, 300, d.z), b: flag(it.b, 0), ft: it.ft ? fontId(it.ft, '') : '',
    al: oneOf(it.al, AL, d.al), va: oneOf(it.va, VA, d.va), lh: clampN(it.lh, 80, 250, d.lh), up: flag(it.up, 0), fit: flag(it.fit, 1),
    sc: it.sc ? hex(it.sc, '') : '', sw: clampN(it.sw, 0, 12, 0), sh: flag(it.sh, 0),
  });
  else if (t === 'img') Object.assign(o, {
    src: oneOf(it.src, ['user', 'product', 'url'], d.src), u: urlOk(it.u), fit: oneOf(it.fit, ['cover', 'contain'], d.fit),
    rd: clampN(it.rd, 0, 2000, 0), bw: clampN(it.bw, 0, 40, 0), bc: hex(it.bc, d.bc), sh: flag(it.sh, 0),
  });
  else Object.assign(o, {
    k: oneOf(it.k, ['rect', 'ellipse'], d.k), f: oneOf(it.f, ['solid', 'grad', 'none'], d.f), c: hex(it.c, d.c), c2: hex(it.c2, d.c2), d: clampN(it.d, 0, 360, d.d),
    rd: clampN(it.rd, 0, 2000, 0), bw: clampN(it.bw, 0, 40, 0), bc: hex(it.bc, d.bc), sh: flag(it.sh, 0), cl: flag(it.cl, 0),
    s: txt(it.s, '', 120), tc: hex(it.tc, d.tc), z: clampN(it.z, 6, 300, d.z), b: flag(it.b, 1), ft: it.ft ? fontId(it.ft, '') : '', al: oneOf(it.al, AL, d.al),
  });
  return o;
}

function norm2(src) {
  const f = oneOf(src.f, Object.keys(FORMATS), 'wide'), [W, H] = FORMATS[f], bg = src.bg && typeof src.bg === 'object' ? src.bg : {};
  const seen = new Set(), el = []; let n = 0;
  for (const it of Array.isArray(src.el) ? src.el.slice(0, MAX_EL) : []) {
    const o = normEl(it, W, H); if (!o) continue;
    if (!o.id || seen.has(o.id)) { do { o.id = 'e' + (++n).toString(36); } while (seen.has(o.id)); }
    seen.add(o.id); el.push(o);
  }
  const by = Object.fromEntries(el.map((e) => [e.id, e]));
  for (const e of el) { if (e.pid && (e.pid === e.id || !by[e.pid] || by[e.pid].t !== 'shape')) e.pid = ''; }
  const depth = (e, k = 0) => (!e.pid || k > 3 ? k : depth(by[e.pid], k + 1));
  for (const e of el) if (e.pid && depth(e) > 3) e.pid = '';
  return {
    v: 2, p: String(src.p || 'custom').replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'custom', f, r: clampN(src.r, 0, 80, 28), ac: hex(src.ac, '#7c6cff').slice(0, 7),
    ft: fontId(src.ft, 'sys-sans'), m: flag(src.m, 0), g: flag(src.g, 1),
    bg: { t: oneOf(bg.t, ['grad', 'solid', 'image'], 'grad'), a: hex(bg.a, '#0b0b12'), b: hex(bg.b, '#1d1450'), d: clampN(bg.d, 0, 360, 135), s: oneOf(bg.s, ['product', 'url'], 'product'), u: urlOk(bg.u), o: clampN(bg.o, 0, 90, 55), bl: clampN(bg.bl, 0, 100, 0), fx: oneOf(bg.fx, ['none', 'dots', 'grid', 'lines', 'vignette'], 'none') },
    el,
  };
}

// Designs antigos (v1: lista fixa de itens em coluna) viram elementos livres na mesma posicao.
function migrateV1(src) {
  const f = oneOf(src.f, Object.keys(FORMATS), 'wide'), [W, H] = FORMATS[f], PAD = 36;
  const al = oneOf(src.al, AL, 'left'), ac = hex(src.ac, '#7c6cff'), bgS = src.bg || {}, imS = src.im || {};
  const im = { s: oneOf(imS.s, ['user', 'product', 'url', 'none'], 'user'), u: urlOk(imS.u), sh: oneOf(imS.sh, ['circle', 'rounded', 'square'], 'circle'), z: clampN(imS.z, 48, 220, 96), pos: oneOf(imS.pos, ['left', 'right', 'top'], 'left'), ring: imS.ring === 0 ? 0 : 1 };
  const z = Math.min(im.z, im.pos === 'top' ? Math.round(H * 0.42) : H - PAD * 2);
  let colX = PAD, colW = W - PAD * 2, colTop = 0, colH = H; const el = [];
  if (im.s !== 'none') {
    let ix = 0, iy = 0;
    if (im.pos === 'left') { ix = PAD; iy = (H - z) / 2; colX = PAD + z + 28; colW = W - colX - PAD; }
    else if (im.pos === 'right') { ix = W - PAD - z; iy = (H - z) / 2; colW = ix - 28 - PAD; }
    else { iy = PAD; ix = al === 'center' ? (W - z) / 2 : al === 'right' ? W - PAD - z : PAD; colTop = PAD + z + 18; colH = H - colTop; }
    el.push({ t: 'img', x: ix, y: iy, w: z, h: z, src: im.s, u: im.u, rd: im.sh === 'circle' ? Math.round(z / 2) : im.sh === 'rounded' ? Math.round(z * 0.22) : 0, bw: im.ring ? 4 : 0, bc: ac });
  }
  const BASE = [{ k: 'badge', on: 1, t: 'COMPRA APROVADA', c: '#57f287', z: 13, b: 1 }, { k: 'name', on: 1, c: '#ffffff', z: 28, b: 1 }, { k: 'text', on: 1, t: 'realizou uma compra no servidor', c: '#a8a8b8', z: 15, b: 0 }, { k: 'item', on: 1, c: '#e6e6f0', z: 18, b: 0 }, { k: 'price', on: 1, c: '#57f287', z: 30, b: 1 }, { k: 'server', on: 0, c: '#8a8aa0', z: 13, b: 0 }];
  const items = [];
  for (const it of Array.isArray(src.it) ? src.it.slice(0, 8) : BASE) {
    const base = it && BASE.find((x) => x.k === it.k); if (!base) continue;
    if (it.k !== 'text' && items.some((x) => x.k === it.k)) continue;
    items.push({ k: it.k, on: it.on === 0 || it.on === false ? 0 : 1, c: hex(it.c, base.c), z: clampN(it.z, 9, 64, base.z), b: it.b ? 1 : 0, t: txt(it.t, base.t || '', 80) });
  }
  const lista = (items.length ? items : BASE).filter((x) => x.on), hL = (x) => (x.k === 'badge' ? x.z * 2.1 : x.z * 1.3), gap = 8;
  const total = lista.reduce((s, x) => s + hL(x), 0) + gap * Math.max(0, lista.length - 1);
  let y = im.s !== 'none' && im.pos === 'top' ? colTop : colTop + Math.max(0, (colH - total) / 2);
  const VAR = { name: '{usuario}', item: '{item}', price: '{valor}', server: '{servidor}' };
  for (const x of lista) {
    const h = Math.round(hL(x)), t = VAR[x.k] || x.t;
    if (x.k === 'badge') {
      const w = Math.round(t.length * x.z * 0.62 + 44), bx = al === 'left' ? colX : al === 'center' ? colX + (colW - w) / 2 : colX + colW - w;
      el.push({ t: 'shape', x: Math.round(bx), y: Math.round(y), w, h, rd: Math.round(h / 2), c: x.c + '26', bw: 1, bc: x.c + '80', s: t, tc: x.c, z: x.z, b: x.b });
    } else el.push({ t: 'text', x: colX, y: Math.round(y), w: colW, h, s: t, c: x.c, z: x.z, b: x.b, al });
    y += h + gap;
  }
  return { v: 2, p: src.p, f, r: src.r, ac, ft: src.ft, m: src.m, g: 1, bg: { ...bgS, bl: 0, fx: 'none' }, el };
}

function normalizeDesign(raw) {
  let src = raw;
  if (typeof raw === 'string') { try { src = JSON.parse(raw); } catch { src = null; } }
  if (!src || typeof src !== 'object' || Array.isArray(src)) return clone(DEFAULT_DESIGN);
  return norm2(src.v === 2 ? src : migrateV1(src));
}
// Versao compacta (sem valores padrao) para caber folgado no limite do campo.
function compactEl(o) {
  const d = { ...ED_COMMON, ...ED[o.t] }, out = {};
  for (const k of Object.keys(o)) if (['id', 't', 'x', 'y', 'w', 'h'].includes(k) || o[k] !== d[k]) out[k] = o[k];
  return out;
}
const serializeDesign = (D) => JSON.stringify({ ...D, el: D.el.map(compactEl) });

function applyVars(t, v) { return String(t || '').replace(/\{(usuario|produto|campo|quantidade|valor|servidor|item|data)\}/g, (_, k) => (v && v[k] != null ? String(v[k]) : '')); }

/** O que precisa estar pronto antes de desenhar: fontes e imagens (key = user | product | u:<url>). */
function collectNeeds(D) {
  const fonts = new Set(), imgs = new Map(); const hid = new Set(D.el.filter((e) => !e.on).map((e) => e.id));
  const add = (src, u) => { const key = src === 'url' ? 'u:' + u : src; if ((src !== 'url' || u) && !imgs.has(key)) imgs.set(key, { key, src, u }); };
  const font = (id) => { id = id || D.ft; if (FONT_MAP[id] && !SYS[id]) fonts.add(id); };
  if (D.bg.t === 'image') add(D.bg.s === 'url' ? 'url' : 'product', D.bg.u);
  for (const e of D.el) {
    if (hid.has(e.id)) continue;
    if (e.t === 'img') add(e.src, e.u);
    else if (e.t === 'text' || (e.t === 'shape' && e.s)) font(e.ft);
  }
  return { fonts: [...fonts], imgs: [...imgs.values()] };
}

/* ───── desenho ───── */
function rr(ctx, x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); ctx.closePath(); }
function cover(ctx, img, x, y, w, h) {
  const ir = img.width / img.height, br = w / h; let sx = 0, sy = 0, sw = img.width, sh = img.height;
  if (ir > br) { sw = sh * br; sx = (img.width - sw) / 2; } else { sh = sw / br; sy = (img.height - sh) / 2; }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}
function contain(ctx, img, x, y, w, h) { const s = Math.min(w / img.width, h / img.height), dw = img.width * s, dh = img.height * s; ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); }
function lgrad(ctx, w, h, deg, c1, c2) {
  const a = (deg * Math.PI) / 180, cx = w / 2, cy = h / 2, L = Math.abs(w * Math.sin(a)) / 2 + Math.abs(h * Math.cos(a)) / 2;
  const g = ctx.createLinearGradient(cx - Math.sin(a) * L, cy + Math.cos(a) * L, cx + Math.sin(a) * L, cy - Math.cos(a) * L);
  g.addColorStop(0, c1); g.addColorStop(1, c2); return g;
}
/** Foto de exemplo (a foto do usuario/produto so existe na hora da compra). */
function placeholder(ctx, x, y, w, h, kind, ac) {
  const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, ac); g.addColorStop(1, '#2b2b45'); ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  if (kind === 'user') { ctx.beginPath(); ctx.arc(x + w / 2, y + h * 0.4, w * 0.18, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.ellipse(x + w / 2, y + h * 0.95, w * 0.34, h * 0.36, 0, Math.PI, 0); ctx.fill(); }
  else { ctx.fillRect(x + w * 0.22, y + h * 0.3, w * 0.56, h * 0.42); ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(x + w * 0.22, y + h * 0.3, w * 0.56, h * 0.12); }
}
function wrapLines(ctx, text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const test = line ? line + ' ' + word : word;
      if (!line || ctx.measureText(test).width <= maxW) {
        if (ctx.measureText(test).width > maxW) { // palavra maior que a caixa: quebra por caractere
          let part = '';
          for (const ch of test) { if (part && ctx.measureText(part + ch).width > maxW) { out.push(part); part = ch; } else part += ch; }
          line = part;
        } else line = test;
      } else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}
function drawText(ctx, D, o, s, w, h, env) {
  let t = applyVars(s, env.vars); if (o.up) t = t.toUpperCase(); if (!t.trim()) return;
  const ft = o.ft || D.ft, fam = fontCss(ft), wt = fontW(ft, o.b);
  let size = o.z, lines, lh;
  for (;;) {
    ctx.font = `${wt} ${size}px ${fam}`; lines = wrapLines(ctx, t, w); lh = (size * o.lh) / 100;
    if (!o.fit || lines.length * lh <= h + 1 || size <= 8) break;
    size -= Math.max(1, Math.round(size * 0.05));
  }
  ctx.save(); ctx.beginPath(); ctx.rect(-8, -8, w + 16, h + 16); ctx.clip();
  const total = lines.length * lh, y0 = o.va === 'top' ? 0 : o.va === 'bottom' ? h - total : (h - total) / 2, x = o.al === 'left' ? 0 : o.al === 'center' ? w / 2 : w;
  ctx.textAlign = o.al; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  if (o.sw > 0 && o.sc) { ctx.strokeStyle = o.sc; ctx.lineWidth = o.sw * 2; lines.forEach((l, i) => ctx.strokeText(l, x, y0 + i * lh + lh / 2)); }
  if (o.sh) { ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2; }
  ctx.fillStyle = o.c; lines.forEach((l, i) => ctx.fillText(l, x, y0 + i * lh + lh / 2));
  ctx.restore();
}
const shadowOn = (ctx) => { ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 22; ctx.shadowOffsetY = 8; };
function drawImg(ctx, D, el, env) {
  const img = env.imgs[el.src === 'url' ? 'u:' + el.u : el.src] || null, rd = Math.min(el.rd, el.w / 2, el.h / 2);
  if (el.sh) { ctx.save(); shadowOn(ctx); ctx.fillStyle = '#000'; rr(ctx, 0, 0, el.w, el.h, rd); ctx.fill(); ctx.restore(); }
  ctx.save(); rr(ctx, 0, 0, el.w, el.h, rd); ctx.clip();
  if (img) (el.fit === 'contain' ? contain : cover)(ctx, img, 0, 0, el.w, el.h); else if (env.preview) placeholder(ctx, 0, 0, el.w, el.h, el.src === 'user' ? 'user' : 'product', D.ac); else { ctx.fillStyle = D.ac; ctx.fillRect(0, 0, el.w, el.h); }
  ctx.restore();
  if (el.bw > 0) { ctx.strokeStyle = el.bc; ctx.lineWidth = el.bw; rr(ctx, el.bw / 2, el.bw / 2, el.w - el.bw, el.h - el.bw, rd - el.bw / 2); ctx.stroke(); }
}
function shapePath(ctx, el, inset) {
  const i = inset || 0;
  if (el.k === 'ellipse') { ctx.beginPath(); ctx.ellipse(el.w / 2, el.h / 2, Math.max(1, el.w / 2 - i), Math.max(1, el.h / 2 - i), 0, 0, Math.PI * 2); ctx.closePath(); }
  else rr(ctx, i, i, el.w - i * 2, el.h - i * 2, el.rd - i);
}
function drawShape(ctx, D, all, el, env, depth) {
  if (el.f !== 'none') {
    ctx.save(); if (el.sh) shadowOn(ctx);
    ctx.fillStyle = el.f === 'grad' ? lgrad(ctx, el.w, el.h, el.d, el.c, el.c2) : el.c; shapePath(ctx, el); ctx.fill(); ctx.restore();
  }
  if (el.bw > 0) { ctx.strokeStyle = el.bc; ctx.lineWidth = el.bw; shapePath(ctx, el, el.bw / 2); ctx.stroke(); }
  if (el.s) { ctx.save(); ctx.translate(12, 0); drawText(ctx, D, { c: el.tc, z: el.z, b: el.b, ft: el.ft, al: el.al, va: 'middle', lh: 120, up: 0, fit: 1, sc: '', sw: 0, sh: 0 }, el.s, Math.max(4, el.w - 24), el.h, env); ctx.restore(); }
  const kids = all.filter((k) => k.pid === el.id && k.on);
  if (kids.length && depth < 3) { ctx.save(); if (el.cl) { shapePath(ctx, el); ctx.clip(); } for (const k of kids) drawEl(ctx, D, all, k, env, depth + 1); ctx.restore(); }
}
function drawEl(ctx, D, all, el, env, depth) {
  ctx.save(); ctx.translate(el.x + el.w / 2, el.y + el.h / 2); if (el.rot) ctx.rotate((el.rot * Math.PI) / 180); ctx.translate(-el.w / 2, -el.h / 2);
  ctx.globalAlpha *= el.op / 100;
  if (el.t === 'text') drawText(ctx, D, el, el.s, el.w, el.h, env); else if (el.t === 'img') drawImg(ctx, D, el, env); else drawShape(ctx, D, all, el, env, depth);
  ctx.restore();
}
function drawBackground(ctx, D, W, H, env) {
  const b = D.bg;
  if (b.t === 'image') {
    const img = env.imgs[b.s === 'url' ? 'u:' + b.u : 'product'] || null;
    if (!img && !env.preview) { ctx.fillStyle = lgrad(ctx, W, H, b.d, b.a, b.b); ctx.fillRect(0, 0, W, H); }
    else if (!img) placeholder(ctx, 0, 0, W, H, 'product', D.ac);
    else if (!b.bl) cover(ctx, img, 0, 0, W, H);
    else { // desfoque portavel: reduz e amplia com suavizacao
      const k = 1 + b.bl / 4, sw = Math.max(8, Math.round(W / k)), sh = Math.max(8, Math.round(H / k)), c = env.mk(sw, sh); cover(c.getContext('2d'), img, 0, 0, sw, sh);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(c, 0, 0, sw, sh, 0, 0, W, H);
    }
    if (img || env.preview) { ctx.fillStyle = `rgba(6,6,10,${b.o / 100})`; ctx.fillRect(0, 0, W, H); }
  } else if (b.t === 'solid') { ctx.fillStyle = b.a; ctx.fillRect(0, 0, W, H); }
  else { ctx.fillStyle = lgrad(ctx, W, H, b.d, b.a, b.b); ctx.fillRect(0, 0, W, H); }
  if (D.g) { const g = ctx.createRadialGradient(W * 0.12, H * 0.1, 10, W * 0.12, H * 0.1, W * 0.6); g.addColorStop(0, D.ac + '33'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
  if (b.fx === 'none') return;
  ctx.save();
  if (b.fx === 'vignette') { const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.55)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
  else {
    ctx.strokeStyle = ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.lineWidth = 1;
    if (b.fx === 'dots') { for (let x = 14; x < W; x += 24) for (let y = 14; y < H; y += 24) { ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 6.3); ctx.fill(); } }
    else { ctx.beginPath(); if (b.fx === 'grid') { for (let x = 0; x < W; x += 32) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); } for (let y = 0; y < H; y += 32) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); } } else { for (let x = -H; x < W; x += 18) { ctx.moveTo(x, H); ctx.lineTo(x + H, 0); } } ctx.stroke(); }
  }
  ctx.restore();
}
/** env = { imgs: {chave: imagem}, vars: {...}, mk: (w,h) => canvas, preview?: true (mostra ilustracao no lugar das fotos reais) } */
function renderDesign(ctx, D, env) {
  const [W, H] = FORMATS[D.f];
  ctx.clearRect(0, 0, W, H); ctx.save(); rr(ctx, 0, 0, W, H, D.r); ctx.clip();
  drawBackground(ctx, D, W, H, env);
  for (const el of D.el) if (!el.pid && el.on) drawEl(ctx, D, D.el, el, env, 0);
  ctx.restore();
}
const DEFAULT_DESIGN = norm2(migrateV1({ p: 'midnight', f: 'wide', r: 28, ac: '#7c6cff', ft: 'sans', al: 'left', m: 0, bg: { t: 'grad', a: '#0b0b12', b: '#1d1450', d: 135, s: 'product', u: '', o: 55 }, im: { s: 'user', sh: 'circle', z: 96, pos: 'left', ring: 1 } }));
/* ===== fim do nucleo ===== */

/* ───── lado do bot: fontes, imagens e canvas ───── */
// Bloqueia hosts internos: a URL e digitada por quem configura o bot e o bot que baixa a imagem.
function hostInterno(u) {
    try {
        const h = new URL(u).hostname.toLowerCase();
        return h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h === '::1' || h.startsWith('[');
    } catch { return true; }
}
async function baixar(url) {
    if (!loadImage || !url || !/^https:\/\//.test(url) || hostInterno(url)) return null;
    return carregarImagem(url); // cache + 3 tentativas + ultima copia boa (ImagemCache.js)
}

// Fontes: baixadas uma vez do CDN (jsDelivr/fontsource), guardadas em disco e registradas no canvas.
// Se algo falhar o texto cai na fonte padrao do sistema, a imagem sai do mesmo jeito.
const FONT_DIR = path.join(os.tmpdir(), 'oa-fontes');
const fontesProntas = new Map();
async function baixarFonte(id, w) {
    try {
        const file = path.join(FONT_DIR, `${id}-${w}.woff`);
        let buf;
        if (fs.existsSync(file)) buf = fs.readFileSync(file);
        else {
            const r = await axios.get(fontUrl(id, w), { responseType: 'arraybuffer', timeout: 8000, maxContentLength: 2 * 1024 * 1024 });
            buf = Buffer.from(r.data);
            try { fs.mkdirSync(FONT_DIR, { recursive: true }); fs.writeFileSync(file, buf); } catch { /* cache em disco e opcional */ }
        }
        return !!GlobalFonts.register(buf, `oa-${id}`);
    } catch { return false; }
}
function garantirFonte(id) {
    if (!GlobalFonts || !FONT_MAP[id] || SYS[id]) return Promise.resolve();
    return Promise.all(FONT_MAP[id][3].map((w) => {
        const k = `${id}-${w}`;
        if (!fontesProntas.has(k)) fontesProntas.set(k, baixarFonte(id, w).then((ok) => { if (!ok) fontesProntas.delete(k); return ok; }));
        return fontesProntas.get(k);
    }));
}

/** @returns {Promise<AttachmentBuilder|null>} */
async function gerarBannerPersonalizado(designRaw, d) {
    if (!createCanvas) return null;
    const D = normalizeDesign(designRaw), [W, H] = FORMATS[D.f], need = collectNeeds(D);
    const origem = { user: d.avatarURL, product: d.produtoImagemURL || d.bannerURL };
    const imgs = {};
    await Promise.all([
        ...need.fonts.map(garantirFonte),
        ...need.imgs.map(async (n) => { imgs[n.key] = await baixar(n.src === 'url' ? n.u : origem[n.src]); }),
    ]);
    const quantidade = String(d.quantidade ?? 1), produto = d.produto || '';
    const vars = {
        usuario: d.nome || d.username || 'Cliente', produto, campo: d.campo || '', quantidade, valor: d.valorFormatado || '', servidor: d.servidorNome || '',
        item: d.itemLabel || `${quantidade}x ${produto}`, data: new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
    };
    const canvas = createCanvas(W, H);
    renderDesign(canvas.getContext('2d'), D, { imgs, vars, mk: (w, h) => createCanvas(w, h) });
    return new AttachmentBuilder(canvas.toBuffer('image/png'), { name: 'compra-personalizada.png' });
}

module.exports = {
    normalizarDesign: normalizeDesign, serializarDesign: serializeDesign, gerarBannerPersonalizado,
    DEFAULT_DESIGN, FORMATOS: FORMATS, FONTES: FONT_LIST, MAX_JSON, MAX_EL,
};
