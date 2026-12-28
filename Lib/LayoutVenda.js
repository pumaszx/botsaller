'use strict';
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Layout personalizavel da mensagem de venda e do carrinho (Components V2).
//
// Cada "slot" tem uma lista ORDENADA de blocos. A posicao do bloco na lista = posicao na mensagem.
// Sem layout salvo (ou desligado) o bot usa o visual de sempre: este modulo so atua quando ha layout ativo, e
// qualquer erro aqui devolve null para o chamador cair no visual antigo. Nunca derruba venda nem carrinho.
//
// Slots:   produto            mensagem de venda publicada no canal (Functions/SenderMessagesOrUpdates.js)
//          carrinho_revisao   etapa 1 do carrinho: revisao do pedido (Functions/DentroCarrinho.js)
//          carrinho_pagamento etapa 2 do carrinho: escolha da forma de pagamento (DentroCarrinho2)
//
// Sem dependencia de discord.js: devolve JSON cru de componentes. Arquivo de dados: DataBaseJson/layout_venda.json
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');

const FILE = process.env.LAYOUT_VENDA_FILE || path.join(__dirname, '..', 'DataBaseJson', 'layout_venda.json');
const VERSION = 1;
const MAX_BLOCKS = 20;
const MAX_TEXT = 1500;          // por texto
const MAX_TOTAL_TEXT = 3000;    // soma dos textos do layout (o container aceita 4000 no total, sobra folga para as variaveis)
const MAX_RENDER_TEXT = 3900;
const MAX_COMPONENTS = 38;      // limite do Discord: 40 por mensagem
const MAX_BUTTON_LABEL = 80;

const STYLES = { azul: 1, cinza: 2, verde: 3, vermelho: 4 };
const STYLE_NAMES = Object.keys(STYLES);
const HEX = /^#[0-9a-fA-F]{6}$/;

/* ───────────────────────────── catalogo (a Dashboard desenha o editor a partir disto) ───────────────────────────── */
const VARS_COMUNS = { servidor: 'Nome do servidor', data: 'Data e hora (Brasilia)' };
const SLOTS = {
  produto: {
    label: 'Mensagem de venda',
    description: 'Mensagem publicada no canal de vendas de cada produto.',
    blocks: ['banner', 'cabecalho', 'titulo', 'descricao', 'texto', 'imagem', 'separador', 'info', 'compra', 'rodape'],
    required: ['compra'],
    vars: { ...VARS_COMUNS, produto: 'Nome do produto', descricao: 'Descricao do produto', valor: 'Valor (ou menor valor, se tiver varias opcoes)', estoque: 'Estoque (so produto com 1 opcao)', opcoes: 'Quantidade de opcoes', entrega: 'Linha verde "Entrega Automatica!" (emojis)', info: 'Texto padrao de valor e estoque' },
    buttons: { comprar: 'Comprar (produto com 1 opcao)', verop: 'Ver opcoes (produto com varias opcoes)' },
    defaultButtonOrder: ['comprar', 'verop'],
    requiredButtons: [],
  },
  carrinho_revisao: {
    label: 'Carrinho - etapa 1: revisao do pedido',
    description: 'Primeira mensagem do carrinho, com resumo do pedido, quantidade e cupom.',
    blocks: ['banner', 'cabecalho', 'titulo', 'descricao', 'texto', 'imagem', 'separador', 'info', 'botoes', 'rodape'],
    required: ['botoes'],
    vars: { ...VARS_COMUNS, usuario: 'Nome do cliente', produto: 'Nome do produto', campo: 'Opcao escolhida', descricao: 'Descricao do produto', quantidade: 'Quantidade', valor: 'Valor a pagar (ja com cupom)', valor_original: 'Valor sem cupom', cupom: 'Cupom aplicado (ou vazio)', estoque: 'Estoque da opcao', carrinho: 'Ex.: 2x Produto - Opcao', info: 'Texto padrao do resumo do pedido' },
    buttons: { irparapagamento: 'Ir para o pagamento', editarquantidade: 'Editar quantidade', usarcupom: 'Usar cupom', deletchannel: 'Cancelar' },
    defaultButtonOrder: ['irparapagamento', 'editarquantidade', 'usarcupom', 'deletchannel'],
    requiredButtons: ['irparapagamento'],
  },
  carrinho_pagamento: {
    label: 'Carrinho - etapa 2: forma de pagamento',
    description: 'Mensagem em que o cliente escolhe como pagar.',
    blocks: ['banner', 'titulo', 'descricao', 'texto', 'imagem', 'separador', 'botoes', 'rodape'],
    required: ['botoes'],
    vars: { ...VARS_COMUNS, usuario: 'Nome do cliente', produto: 'Nome do produto', campo: 'Opcao escolhida', quantidade: 'Quantidade', valor: 'Valor a pagar' },
    buttons: { pagarpix: 'Pix', pagarsaldo: 'Pagar com saldo (aparece so se o saldo estiver ativo)', pagarcrypto: 'Paypal (desativado)', voltarcarrinho: 'Voltar' },
    defaultButtonOrder: ['pagarpix', 'pagarsaldo', 'pagarcrypto', 'voltarcarrinho'],
    requiredButtons: ['pagarpix', 'voltarcarrinho'],
  },
};
const SLOT_IDS = Object.keys(SLOTS);

// Propriedades aceitas por tipo de bloco (tudo fora disto e descartado na normalizacao)
const BLOCK_LABELS = {
  banner: 'Banner (imagem grande). Sem url = banner do produto.',
  cabecalho: 'Texto com miniatura ao lado (thumb: "produto", um link https ou vazio).',
  titulo: 'Titulo (nivel 1 a 3).',
  descricao: 'Descricao. Padrao: {descricao}.',
  texto: 'Texto livre com variaveis.',
  imagem: 'Imagem fixa por link https.',
  separador: 'Linha de separacao (espacamento 1 ou 2).',
  info: 'Resumo de valor/estoque/cupom. Padrao: {info}.',
  compra: 'Area de compra: botao Comprar, Ver opcoes ou menu de opcoes.',
  botoes: 'Linha(s) de botoes. Cada botao so pode aparecer uma vez no layout.',
  rodape: 'Texto pequeno de rodape.',
};

/* ───────────────────────────── modelos prontos ───────────────────────────── */
const B = (type, o = {}) => ({ type, ...o });
const PRESETS = {
  produto: {
    padrao: { label: 'Padrao (visual atual)', blocks: [B('banner'), B('titulo', { text: '{produto}', nivel: 3 }), B('descricao'), B('separador'), B('info'), B('compra'), B('separador'), B('rodape', { text: '{servidor} • {data}' })] },
    banner_embaixo: { label: 'Banner embaixo', blocks: [B('titulo', { text: '{produto}', nivel: 2 }), B('descricao'), B('separador'), B('info'), B('compra'), B('separador'), B('banner')] },
    vitrine: { label: 'Vitrine com miniatura', blocks: [B('banner'), B('cabecalho', { text: '## {produto}\n{descricao}', thumb: 'produto' }), B('separador', { spacing: 2 }), B('info'), B('compra')] },
    compacto: { label: 'Compacto', blocks: [B('titulo', { text: '{produto}', nivel: 3 }), B('info'), B('compra')] },
  },
  carrinho_revisao: {
    padrao: { label: 'Padrao (visual atual)', blocks: [B('cabecalho', { text: '**{usuario}**\n## Revisao do Pedido\n{descricao}\n{info}', thumb: 'produto' }), B('banner'), B('botoes', { itens: [{ id: 'irparapagamento' }, { id: 'editarquantidade' }], porLinha: 2 }), B('botoes', { itens: [{ id: 'usarcupom' }, { id: 'deletchannel' }], porLinha: 2 })] },
    banner_topo: { label: 'Banner no topo', blocks: [B('banner'), B('titulo', { text: 'Revisao do Pedido', nivel: 2 }), B('info'), B('separador'), B('botoes', { itens: [{ id: 'irparapagamento' }, { id: 'editarquantidade' }, { id: 'usarcupom' }, { id: 'deletchannel' }], porLinha: 4 })] },
    resumo_limpo: { label: 'Resumo limpo', blocks: [B('cabecalho', { text: '## Seu pedido\n{carrinho}\n**Total:** `{valor}`', thumb: 'produto' }), B('separador'), B('botoes', { itens: [{ id: 'irparapagamento' }, { id: 'editarquantidade' }], porLinha: 2 }), B('botoes', { itens: [{ id: 'usarcupom' }, { id: 'deletchannel' }], porLinha: 2 })] },
  },
  carrinho_pagamento: {
    padrao: { label: 'Padrao (visual atual)', blocks: [B('texto', { text: 'Selecione uma forma de pagamento.' }), B('separador'), B('botoes', { itens: [{ id: 'pagarpix' }, { id: 'pagarsaldo' }, { id: 'pagarcrypto' }, { id: 'voltarcarrinho' }], porLinha: 4 })] },
    com_total: { label: 'Com total do pedido', blocks: [B('titulo', { text: 'Como voce quer pagar?', nivel: 2 }), B('texto', { text: '{carrinho_resumo}' }), B('separador'), B('botoes', { itens: [{ id: 'pagarpix' }, { id: 'pagarsaldo' }, { id: 'pagarcrypto' }], porLinha: 3 }), B('botoes', { itens: [{ id: 'voltarcarrinho' }], porLinha: 1 })] },
  },
};
// {carrinho_resumo} so existe no slot de pagamento; e atalho para "quantidade x produto - total"
SLOTS.carrinho_pagamento.vars.carrinho_resumo = 'Resumo: 2x Produto - Opcao | R$ 20,00';

/* ───────────────────────────── armazenamento ───────────────────────────── */
let cache = { mtime: -1, data: {} };
function lerTudo() {
  try {
    const st = fs.statSync(FILE);
    if (st.mtimeMs === cache.mtime) return cache.data;
    const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    cache = { mtime: st.mtimeMs, data: j && typeof j === 'object' && !Array.isArray(j) ? j : {} };
  } catch (_) { cache = { mtime: -1, data: {} }; }
  return cache.data;
}
function gravarTudo(obj) {
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, FILE); // troca atomica
  cache = { mtime: -1, data: obj };
}

/* ───────────────────────────── normalizacao / validacao (autoridade final) ───────────────────────────── */
class LayoutError extends Error {}

const strip = (s) => String(s ?? '').replace(/\r\n/g, '\n').replace(/\u0000/g, '').trim();
function texto(v, max, nome) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new LayoutError(`${nome}: texto invalido.`);
  const s = strip(v);
  if (s.length > max) throw new LayoutError(`${nome}: maximo de ${max} caracteres.`);
  return s;
}
function urlHttps(v, nome, { vazio = true } = {}) {
  const s = strip(v);
  if (!s) { if (vazio) return ''; throw new LayoutError(`${nome}: informe um link https://.`); }
  if (s.length > 500) throw new LayoutError(`${nome}: link longo demais.`);
  let u; try { u = new URL(s); } catch (_) { throw new LayoutError(`${nome}: link invalido.`); }
  if (u.protocol !== 'https:') throw new LayoutError(`${nome}: use um link https://.`);
  return u.toString();
}
const EMOJI_UNICODE_RE = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]\uFE0F?\u20E3)[\uFE0F\u200D\u{1F3FB}-\u{1F3FF}\p{Extended_Pictographic}\p{Regional_Indicator}]*$/u;
/** Emoji de botao: id numerico, <:nome:id>, <a:nome:id> ou unicode. Invalido = erro (nada de emoji quebrado no Discord). */
function emojiBotao(v, nome) {
  const s = strip(v).replace(/^\\+/, '');
  if (!s) return '';
  if (/^\d{15,25}$/.test(s)) return s;
  if (/^<a?:\w{2,32}:\d{15,25}>$/.test(s)) return s;
  if (s.length <= 16 && EMOJI_UNICODE_RE.test(s)) return s;
  throw new LayoutError(`${nome}: emoji invalido. Use um emoji comum, <:nome:id> ou o ID.`);
}
function emojiParaApi(s) {
  if (!s) return undefined;
  if (/^\d+$/.test(s)) return { id: s };
  const m = s.match(/^<(a?):(\w+):(\d+)>$/);
  if (m) return { id: m[3], name: m[2], animated: m[1] === 'a' };
  return { name: s };
}

function normalizarBotoes(slotDef, bloco, idx, usados) {
  const itens = [];
  if (!Array.isArray(bloco.itens) || bloco.itens.length === 0) throw new LayoutError(`Bloco ${idx + 1} (botoes): adicione ao menos um botao.`);
  if (bloco.itens.length > 8) throw new LayoutError(`Bloco ${idx + 1} (botoes): no maximo 8 botoes por bloco.`);
  for (const raw of bloco.itens) {
    const it = raw && typeof raw === 'object' ? raw : {};
    const id = strip(it.id);
    if (!slotDef.buttons[id]) throw new LayoutError(`Botao "${id.slice(0, 40)}" nao existe neste lugar.`);
    if (usados.has(id)) throw new LayoutError(`O botao "${slotDef.buttons[id]}" aparece mais de uma vez.`);
    usados.add(id);
    const out = { id };
    if (it.visible === false) {
      if (slotDef.requiredButtons.includes(id)) throw new LayoutError(`O botao "${slotDef.buttons[id]}" e obrigatorio e nao pode ser escondido.`);
      out.visible = false;
    }
    const label = texto(it.label, MAX_BUTTON_LABEL, `Botao ${id}`);
    if (label) out.label = label;
    if (it.style !== undefined && it.style !== '') {
      if (!STYLES[it.style]) throw new LayoutError(`Botao ${id}: cor invalida (use ${STYLE_NAMES.join(', ')}).`);
      out.style = it.style;
    }
    const em = emojiBotao(it.emoji, `Botao ${id}`);
    if (em) out.emoji = em;
    itens.push(out);
  }
  const porLinha = Number.isInteger(bloco.porLinha) ? Math.min(5, Math.max(1, bloco.porLinha)) : 5;
  return { type: 'botoes', itens, porLinha };
}

/** Valida um layout vindo da Dashboard. Devolve o layout limpo ou lanca LayoutError com mensagem para a pessoa. */
function normalizar(slot, input) {
  const def = SLOTS[slot];
  if (!def) throw new LayoutError('Lugar de layout desconhecido.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new LayoutError('Layout invalido.');
  if (!Array.isArray(input.blocks) || input.blocks.length === 0) throw new LayoutError('Adicione ao menos um bloco ao layout.');
  if (input.blocks.length > MAX_BLOCKS) throw new LayoutError(`No maximo ${MAX_BLOCKS} blocos.`);
  let accent = '';
  if (input.accent !== undefined && input.accent !== '') {
    if (typeof input.accent !== 'string' || !HEX.test(input.accent.trim())) throw new LayoutError('Cor do container: use #RRGGBB.');
    accent = input.accent.trim().toUpperCase();
  }
  const usados = new Set();
  let total = 0;
  const blocks = input.blocks.map((raw, idx) => {
    const b = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const type = strip(b.type);
    if (!def.blocks.includes(type)) throw new LayoutError(`Bloco ${idx + 1}: tipo "${type.slice(0, 30)}" nao existe neste lugar.`);
    const out = { type };
    if (b.visible === false) {
      if (def.required.includes(type)) throw new LayoutError(`O bloco "${type}" e obrigatorio e nao pode ser escondido.`);
      out.visible = false;
    }
    const nome = `Bloco ${idx + 1} (${type})`;
    switch (type) {
      case 'banner': { const u = urlHttps(b.url, nome); if (u) out.url = u; break; }
      case 'imagem': out.url = urlHttps(b.url, nome, { vazio: false }); break;
      case 'titulo': {
        out.text = texto(b.text, 200, nome) || '{produto}';
        out.nivel = [1, 2, 3].includes(b.nivel) ? b.nivel : 2;
        total += out.text.length; break;
      }
      case 'cabecalho': {
        out.text = texto(b.text, MAX_TEXT, nome);
        if (!out.text) throw new LayoutError(`${nome}: escreva o texto.`);
        const t = strip(b.thumb);
        out.thumb = t === '' || t === 'produto' ? t : urlHttps(t, `${nome} miniatura`);
        total += out.text.length; break;
      }
      case 'descricao': out.text = texto(b.text, MAX_TEXT, nome) || '{descricao}'; total += out.text.length; break;
      case 'info': out.text = texto(b.text, MAX_TEXT, nome) || '{info}'; total += out.text.length; break;
      case 'texto': out.text = texto(b.text, MAX_TEXT, nome); if (!out.text) throw new LayoutError(`${nome}: escreva o texto.`); total += out.text.length; break;
      case 'rodape': out.text = texto(b.text, 300, nome); if (!out.text) throw new LayoutError(`${nome}: escreva o texto.`); total += out.text.length; break;
      case 'separador': out.spacing = b.spacing === 2 ? 2 : 1; out.linha = b.linha !== false; break;
      case 'compra': {
        // botoes da area de compra (slot produto): comprar / verop; menu de opcoes nao e personalizavel
        const itens = [];
        for (const rawBtn of (Array.isArray(b.itens) ? b.itens : [])) {
          const it = rawBtn && typeof rawBtn === 'object' ? rawBtn : {};
          const id = strip(it.id);
          if (!def.buttons[id]) throw new LayoutError(`Botao "${id.slice(0, 40)}" nao existe neste lugar.`);
          if (usados.has(id)) throw new LayoutError(`O botao "${def.buttons[id]}" aparece mais de uma vez.`);
          usados.add(id);
          const o = { id };
          const label = texto(it.label, MAX_BUTTON_LABEL, `Botao ${id}`); if (label) o.label = label;
          if (it.style !== undefined && it.style !== '') { if (!STYLES[it.style]) throw new LayoutError(`Botao ${id}: cor invalida (use ${STYLE_NAMES.join(', ')}).`); o.style = it.style; }
          const em = emojiBotao(it.emoji, `Botao ${id}`); if (em) o.emoji = em;
          itens.push(o);
        }
        out.itens = itens; break;
      }
      case 'botoes': Object.assign(out, normalizarBotoes(def, b, idx, usados)); break;
      default: break;
    }
    return out;
  });
  if (total > MAX_TOTAL_TEXT) throw new LayoutError(`Texto demais no layout (${total}/${MAX_TOTAL_TEXT} caracteres). Reduza os textos.`);
  for (const t of def.required) {
    if (!blocks.some((b) => b.type === t && b.visible !== false)) throw new LayoutError(`O bloco "${t}" e obrigatorio.`);
  }
  for (const id of def.requiredButtons) {
    if (!usados.has(id)) throw new LayoutError(`O botao "${def.buttons[id]}" e obrigatorio: coloque-o em algum bloco de botoes.`);
  }
  return { v: VERSION, enabled: input.enabled !== false, accent, blocks };
}

/* ───────────────────────────── leitura/gravacao por slot ───────────────────────────── */
const padrao = (slot) => ({ v: VERSION, enabled: true, accent: '', blocks: JSON.parse(JSON.stringify(PRESETS[slot].padrao.blocks)) });

/** Layout salvo (ou null). Nunca lanca. */
function obter(slot) {
  const l = lerTudo()[slot];
  return l && typeof l === 'object' && Array.isArray(l.blocks) ? l : null;
}
/** Layout para o editor: o salvo ou o padrao. */
function paraEditor(slot) { return obter(slot) || padrao(slot); }
function ativo(slot) { const l = obter(slot); return !!(l && l.enabled !== false); }

function salvar(slot, input) {
  const limpo = normalizar(slot, input);
  const tudo = { ...lerTudo(), [slot]: limpo };
  gravarTudo(tudo);
  return limpo;
}
function aplicarModelo(slot, nome) {
  const p = PRESETS[slot] && PRESETS[slot][nome];
  if (!p) throw new LayoutError('Modelo inexistente.');
  const atual = obter(slot);
  return salvar(slot, { enabled: atual ? atual.enabled !== false : true, accent: atual ? atual.accent : '', blocks: p.blocks });
}
function ligar(slot, on) {
  const atual = obter(slot) || padrao(slot);
  const tudo = { ...lerTudo(), [slot]: { ...atual, enabled: !!on } };
  gravarTudo(tudo);
}
function restaurar(slot) {
  const tudo = { ...lerTudo() };
  delete tudo[slot];
  gravarTudo(tudo);
}

/** Catalogo estatico que a Dashboard usa para montar o editor (vai no manifesto, nao no estado). */
function catalogo(slot) {
  const d = SLOTS[slot];
  return {
    v: VERSION, slot, label: d.label, description: d.description,
    limits: { maxBlocks: MAX_BLOCKS, maxText: MAX_TEXT, maxTotalText: MAX_TOTAL_TEXT, maxButtonLabel: MAX_BUTTON_LABEL, maxButtonsPerBlock: 8, maxPerRow: 5 },
    blocks: d.blocks.map((t) => ({ type: t, description: BLOCK_LABELS[t], required: d.required.includes(t) })),
    buttons: Object.keys(d.buttons).map((id) => ({ id, label: d.buttons[id], required: d.requiredButtons.includes(id) })),
    styles: STYLE_NAMES,
    variables: d.vars,
    presets: Object.entries(PRESETS[slot]).map(([id, p]) => ({ id, label: p.label, layout: { v: VERSION, enabled: true, accent: '', blocks: p.blocks } })),
  };
}

/* ───────────────────────────── renderizacao ───────────────────────────── */
function aplicarVars(tpl, vars) {
  return String(tpl).replace(/\{([a-z_]{2,20})\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) && vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m));
}

function botaoFinal(base, ov) {
  const b = { ...base };
  if (ov.label) b.label = ov.label;
  if (ov.style && STYLES[ov.style]) b.style = STYLES[ov.style];
  const em = emojiParaApi(ov.emoji);
  if (em) b.emoji = em;
  return b;
}

/**
 * Mensagem de venda: a linha de Entrega Automatica tem que aparecer SEMPRE, entre o titulo e a descricao.
 * Se nenhum bloco visivel usa {entrega}, ela e inserida aqui (so na hora de montar: o layout salvo nao e alterado).
 */
function comEntregaAuto(slot, blocks) {
  if (slot !== 'produto' || !Array.isArray(blocks)) return blocks;
  const vis = (b) => b && b.visible !== false;
  if (blocks.some((b) => vis(b) && typeof b.text === 'string' && b.text.includes('{entrega}'))) return blocks; // o dono ja posicionou
  const out = blocks.slice();
  const ENTREGA = { type: 'texto', text: '{entrega}' };
  const iTit = out.findIndex((b) => vis(b) && b.type === 'titulo');
  if (iTit >= 0) { out.splice(iTit + 1, 0, ENTREGA); return out; }
  const iCab = out.findIndex((b) => vis(b) && b.type === 'cabecalho');
  if (iCab >= 0) {
    const b = out[iCab];
    if (typeof b.text === 'string' && b.text.includes('{descricao}')) out[iCab] = { ...b, text: b.text.replace('{descricao}', () => '{entrega}\n{descricao}') };
    else out.splice(iCab + 1, 0, ENTREGA);
    return out;
  }
  const iDesc = out.findIndex((b) => vis(b) && b.type === 'descricao');
  if (iDesc >= 0) { out.splice(iDesc, 0, ENTREGA); return out; }
  const iBan = out.findIndex((b) => vis(b) && b.type === 'banner');
  out.splice(iBan >= 0 ? iBan + 1 : 0, 0, ENTREGA);
  return out;
}

/**
 * Monta os itens (JSON cru de Components V2) de um slot.
 * ctx: {
 *   vars:    { nome: valor }                       variaveis de texto
 *   banner:  url do banner do produto ('' = nenhum)
 *   icone:   url da miniatura do produto ('' = nenhuma)
 *   buttons: { id: <JSON do botao padrao> }        botoes ja prontos (custom_id, emoji e estado originais do bot)
 *   select:  <JSON da linha com o menu de opcoes>  (slot produto, produto com varias opcoes em modo "select")
 *   multi:   boolean                               (slot produto) tem mais de uma opcao
 * }
 * Devolve { items, accent } ou null (sem layout ativo, ou algo invalido: o chamador usa o visual de antes).
 */
function renderizar(slot, ctx = {}) {
  try {
    const def = SLOTS[slot];
    const layout = obter(slot);
    if (!def || !layout || layout.enabled === false) return null;
    const vars = ctx.vars || {};
    const botoes = ctx.buttons || {};
    const items = [];
    const usados = new Set();
    let chars = 0;
    const txt = (t) => { const s = aplicarVars(t, vars).slice(0, 3000); chars += s.length; return s; };

    for (const b of comEntregaAuto(slot, layout.blocks)) {
      if (b.visible === false) continue;
      switch (b.type) {
        case 'banner': {
          const url = b.url || ctx.banner;
          if (url) items.push({ type: 12, items: [{ media: { url }, spoiler: false }] });
          break;
        }
        case 'imagem': if (b.url) items.push({ type: 12, items: [{ media: { url: b.url }, spoiler: false }] }); break;
        case 'titulo': items.push({ type: 10, content: `${'#'.repeat(b.nivel || 2)} ${txt(b.text)}` }); break;
        case 'descricao': case 'info': case 'texto': {
          const t = txt(b.text); if (t.trim()) items.push({ type: 10, content: t }); break;
        }
        case 'rodape': items.push({ type: 10, content: `-# ${txt(b.text)}` }); break;
        case 'separador': items.push({ type: 14, divider: b.linha !== false, spacing: b.spacing === 2 ? 2 : 1 }); break;
        case 'cabecalho': {
          const t = txt(b.text);
          const thumb = b.thumb === 'produto' ? ctx.icone : b.thumb;
          items.push(thumb ? { type: 9, components: [{ type: 10, content: t }], accessory: { type: 11, media: { url: thumb }, spoiler: false } } : { type: 10, content: t });
          break;
        }
        case 'compra': {
          const ov = Object.fromEntries((b.itens || []).map((i) => [i.id, i]));
          const id = ctx.multi ? 'verop' : 'comprar';
          usados.add('comprar'); usados.add('verop');
          if (ctx.multi && ctx.select) items.push(ctx.select);
          else if (botoes[id]) items.push({ type: 1, components: [botaoFinal(botoes[id], ov[id] || {})] });
          break;
        }
        case 'botoes': {
          const lista = [];
          for (const it of b.itens) {
            usados.add(it.id);
            // O botao de saldo na escolha de pagamento nao pode ser escondido por layout salvo.
            const _fixoSaldo = slot === 'carrinho_pagamento' && it.id === 'pagarsaldo';
            if ((it.visible === false && !_fixoSaldo) || !botoes[it.id]) continue;
            lista.push(botaoFinal(botoes[it.id], it));
          }
          for (let i = 0; i < lista.length; i += b.porLinha || 5) items.push({ type: 1, components: lista.slice(i, i + (b.porLinha || 5)) });
          break;
        }
        default: break;
      }
    }
    // Rede de seguranca: botao obrigatorio que ficou de fora (layout antigo, botao novo no bot) entra no final.
    // O botao de saldo e opcional (so existe com o saldo ligado): se um layout salvo nao o incluiu, entra no final mesmo assim.
    const opcionaisFixos = slot === 'carrinho_pagamento' ? ['pagarsaldo'] : [];
    const faltando = [...def.requiredButtons, ...opcionaisFixos].filter((id) => !usados.has(id) && botoes[id]);
    if (faltando.length) items.push({ type: 1, components: faltando.map((id) => botoes[id]) });

    if (chars > MAX_RENDER_TEXT) return null;
    let comps = 0;
    for (const it of items) comps += 1 + (Array.isArray(it.components) ? it.components.length : 0) + (it.items ? it.items.length : 0);
    if (items.length === 0 || comps > MAX_COMPONENTS) return null;
    return { items, accent: layout.accent || '' };
  } catch (e) {
    console.error(`[LayoutVenda] layout "${slot}" ignorado (usando o visual padrao): ${e && e.message}`);
    return null;
  }
}

/** Cor (#RRGGBB) do layout ativo de um slot, ou '' quando nao ha layout ativo. */
function accentAtivo(slot) { const l = obter(slot); return l && l.enabled !== false && HEX.test(l.accent || '') ? l.accent : ''; }

/** Aplica a cor do layout no container de um payload ja montado por res.main(...).with(...). Silencioso. */
function aplicarAccent(payload, accent) {
  try {
    if (!accent || !HEX.test(accent)) return payload;
    const c = payload && Array.isArray(payload.components) ? payload.components[0] : null;
    if (c && typeof c.setAccentColor === 'function') c.setAccentColor(parseInt(accent.slice(1), 16));
  } catch (_) { /* cor e enfeite: nunca impede a mensagem */ }
  return payload;
}

module.exports = {
  VERSION, SLOTS, SLOT_IDS, PRESETS, LayoutError,
  normalizar, obter, paraEditor, ativo, salvar, aplicarModelo, ligar, restaurar, catalogo,
  renderizar, aplicarAccent, accentAtivo, aplicarVars,
  __file: FILE,
};
