'use strict';
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Motor dos módulos que a Dashboard pode configurar neste bot.
//
// ESTA É A ÚNICA FONTE DE VERDADE do que pode ser alterado remotamente:
//   • a Dashboard desenha o formulário a partir do manifesto gerado aqui (buildManifest);
//   • o bot só grava chaves declaradas nos catálogos (whitelist) e só depois de validar o valor;
//   • nada que a Dashboard enviar fora do registro é gravado.
//
// Catálogos (o que existe):  DashboardCatalog.js (vendas/comunidade)  ·  DashboardCatalogMore.js (demais sistemas)
// Como adicionar um módulo: acrescente um bloco no catálogo. Só inclua chaves que o código do bot realmente LÊ e
// respeite o tipo que o bot já grava (ex.: Verificacaobrigatoria é a STRING "true"/"false").
//
// Dois formatos de módulo:
//   • simples     — { sections:[{fields}] }: um formulário só (ex.: Pagamentos)
//   • coleção     — { collection:{...}, sections }: lista de itens que se cria/edita/apaga (ex.: Produtos, Cupons)
//
// Tipos de campo: toggle text textarea number color url select channel role channels list secret secretlines stat
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Erro cuja mensagem pode ser mostrada à pessoa na Dashboard (as demais viram um texto genérico). */
class UserError extends Error {}

const MANIFEST_VERSION = 2;
const MAX_ITEMS = 300;

const SNOWFLAKE = /^\d{15,25}$/;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const KEY_RE = /^[A-Za-z0-9_.]{1,80}$/;

/* ───────────────────────────── construtores de campo ───────────────────────────── */
const mk = (type, base) => (key, label, o = {}) => ({ key, label, type, ...base, ...o });
const toggle = mk('toggle');
const text = mk('text', { maxLength: 200 });
const area = mk('textarea', { maxLength: 1500 });
const num = mk('number');
const color = mk('color');
const url = mk('url', { maxLength: 500 });
const channel = mk('channel');
const voiceChannel = mk('voiceChannel');
const role = mk('role');
const secret = mk('secret');
const channels = mk('channels', { maxItems: 25 });
const list = mk('list', { maxItems: 100, itemMax: 100 });
const lines = mk('secretlines', { maxItems: 1000, itemMax: 2000, append: true }); // texto protegido, só de escrita
const stat = mk('stat', { readonly: true });
const select = (key, label, options, o = {}) => ({ key, label, type: 'select', options, ...o });
const builders = { toggle, text, area, num, color, url, select, channel, voiceChannel, role, secret, channels, list, lines, stat };

/* ───────────────────────────── caminhos em objetos simples ───────────────────────────── */
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
function getPath(obj, p) {
  let o = obj;
  for (const k of p.split('.')) { if (o === null || typeof o !== 'object') return undefined; o = o[k]; }
  return o;
}
function setPath(obj, p, v) {
  const parts = p.split('.');
  if (parts.some((k) => FORBIDDEN.has(k))) throw new Error('caminho inválido');
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (o[parts[i]] === null || typeof o[parts[i]] !== 'object') o[parts[i]] = {};
    o = o[parts[i]];
  }
  o[parts[parts.length - 1]] = v;
}

/* ───────────────────────────── catálogo → índice ───────────────────────────── */
const GROUPS = [];
function addGroups(groups) {
  for (const g of groups) {
    const cur = GROUPS.find((x) => x.id === g.id);
    if (cur) cur.modules.push(...g.modules); else GROUPS.push({ ...g, modules: [...g.modules] });
  }
}
addGroups(require('./DashboardCatalog')(builders));
addGroups(require('./DashboardCatalogMore')(builders, { getPath, setPath, dbFor, UserError }));
addGroups(require('./DashboardCatalogLayout')(builders, { UserError }));

// A navegação remota espelha CADA opção independente dos select menus de Functions/Painel.js.
// Os agrupamentos visuais "Loja e Vendas", "Servidor e Sistemas" e "Extras" do Discord
// não são categorias de configuração e, portanto, não aparecem como grupos no site.
function organizePanelGroups(groups) {
  const all = groups.flatMap((g) => g.modules);
  const byId = new Map(all.map((m) => [m.id, m]));
  const used = new Set();
  const take = (ids) => ids.flatMap((id) => {
    const m = byId.get(id);
    if (!m || used.has(id)) return [];
    used.add(id);
    return [m];
  });
  const group = (id, label, description, icon, ids = []) => ({ id, label, description, icon, modules: take(ids) });
  const result = [
    group('sistema-venda', 'Sistema de Venda', 'Produtos e ferramentas internas da loja.', 'shopping-cart', [
      'aparencia', 'produtos', 'campos', 'cupons', 'stock', 'afiliados', 'afiliados_ranking', 'saldo', 'saldo_usuarios', 'ranking', 'restock', 'auth02', 'keys', 'designer_servicos', 'designer_config', 'designer_relatorios', 'marketplace_config', 'gamepass_jogos', 'mensagens_venda', 'layout_produto', 'layout_carrinho_revisao', 'layout_carrinho_pagamento', 'recibo_venda', 'evento_design', 'pedidos_logs'
    ]),
    group('sistema-sorteios', 'Sistema de Sorteios', 'Consultar os sorteios que o bot está gerenciando.', 'gift', ['sorteios']),
    group('open-bux', 'Open Bux (Robux)', 'Configurações e ferramentas da loja de Robux.', 'coins', ['robux', 'cupons_robux', 'calculadora']),
    group('gift-cards', 'Gift Cards', 'Criar, editar, ativar e remover cartões-presente.', 'credit-card', ['giftcards']),
    group('ranking-compradores', 'Ranking Compradores', 'Consulta do ranking de maiores compradores.', 'trophy', ['ranking_compradores_dashboard']),
    group('rendimentos', 'Rendimentos', 'Indicadores de faturamento da loja.', 'chart-no-axes-combined', ['rendimentos_dashboard']),
    group('acoes-automaticas', 'Ações Automáticas', 'Automatizações executadas pelo bot.', 'zap', ['repostagem', 'sugestoes', 'invite_tracker', 'autolock', 'mensagens_automaticas', 'canais_estatisticas', 'anuncios', 'anuncios_botoes']),
    group('sistema-ticket', 'Sistema Ticket', 'Configuração dos painéis e recursos de atendimento.', 'ticket', ['tickets', 'ticket_paineis', 'vera_ia', 'vera_fatos']),
    group('boas-vindas', 'Boas Vindas', 'Mensagens e configurações de entrada de membros.', 'handshake', ['boasvindas']),
    group('moderacao', 'Moderação', 'Ferramentas e configurações de moderação.', 'gavel', ['moderacao']),
    group('protecao', 'Proteções', 'Proteções de segurança do servidor.', 'shield-check', ['antifake', 'protecoes']),
    group('verificacao-captcha', 'Verificação Captcha', 'Verificação de membros por desafio.', 'user-check', ['verificacao']),
    group('formulario-staff', 'Formulário Staff', 'Formulários de candidatura da equipe.', 'clipboard-list', ['formulario']),
    group('sistema-ia', 'Sistema IA', 'Configuração do assistente de inteligência artificial.', 'bot', ['ia']),
    group('monitor-feedbacks', 'Monitor Feedbacks', 'Monitoramento de avaliações e feedbacks.', 'message-square', ['feedback']),
    group('personalizar-bot', 'Personalizar Bot', 'Identidade visual e personalização do bot.', 'palette', ['personalizar_bot', 'mensagem_key', 'evento_key', 'mensagens_bot', 'paineis_publicos']),
    group('open-cloud', 'Flux Cloud', 'Autenticação e integrações Flux Cloud.', 'cloud', ['open_cloud_status']),
    group('configuracoes-gerais', 'Configurações Gerais', 'Configurações gerais do servidor e formas de pagamento.', 'settings', ['pagamentos', 'pix_imap', 'canais', 'cargos', 'configuracoes_basicas']),
    group('separador-login', 'Separador de Login', 'Textos, botões e publicação do painel separador.', 'layers', ['separador_login']),
  ];
  // Nenhum módulo desaparece silenciosamente. Módulos sem correspondência comprovada ficam em "Extras"
  // até o mapeamento do handler real; não são movidos para um sistema por suposição de nome.
  const remaining = all.filter((m) => !used.has(m.id));
  result.find((g) => g.id === 'separador-login').modules.push(...remaining);
  return result;
}
GROUPS.splice(0, GROUPS.length, ...organizePanelGroups(GROUPS));

function* eachField(mod) { for (const s of mod.sections) for (const f of s.fields) yield f; }

const MODULES = new Map();
for (const g of GROUPS) {
  for (const mod of g.modules) {
    if (MODULES.has(mod.id)) throw new Error(`[DashboardModules] id de módulo repetido: ${mod.id}`);
    const fields = new Map();
    for (const f of eachField(mod)) {
      if (!KEY_RE.test(f.key)) throw new Error(`[DashboardModules] chave inválida: ${f.key}`);
      if (fields.has(f.key)) throw new Error(`[DashboardModules] campo repetido em ${mod.id}: ${f.key}`);
      fields.set(f.key, f);
    }
    MODULES.set(mod.id, { mod, group: g, fields });
  }
}
const getModule = (id) => MODULES.get(String(id))?.mod || null;
const getField = (mod, key) => MODULES.get(mod.id)?.fields.get(key) || null;
const isCollection = (mod) => !!mod.collection;

/* ───────────────────────────── bancos ───────────────────────────── */
// Sempre as MESMAS instâncias (wio.db) que o resto do bot usa. Os dois bancos abaixo não são exportados por
// DataBaseJson/index.js; abrimos o arquivo com a mesma classe (wio.db 4.0.22 lê e grava o arquivo a cada operação).
const EXTRA_FILES = { calcConfig: 'calculadoraConfig.json', feedbackConfig: 'feedbackConfig.json', giftcards: 'giftcards.json', sorteios: 'sorteios.json', pedidos: 'pedidos.json', estatisticas: 'estatisticas.json', invitetracker: 'invitetracker.json', keys: 'keys.json', loja_servicos: 'loja_servicos.json', loja_config: 'loja_config.json', loja_pedidos: 'loja_pedidos.json', protecoes: 'protecoes.json', gamepassJogos: 'gamepassJogos.json', saldo: 'saldo.json', anuncios: 'anuncios.json', keysConfig: 'keysConfig.json' };
const extraCache = new Map();
let dbOverride = null;
function dbFor(name = 'configuracao') {
  if (dbOverride) return typeof dbOverride === 'function' ? dbOverride(name) : dbOverride;
  const all = require('../DataBaseJson');
  if (all[name]) return all[name];
  const file = EXTRA_FILES[name];
  if (!file) throw new Error(`banco desconhecido: ${name}`);
  if (!extraCache.has(name)) {
    const { JsonDatabase } = require('wio.db');
    extraCache.set(name, new JsonDatabase({ databasePath: `./DataBaseJson/${file}` }));
  }
  return extraCache.get(name);
}
/** Só para testes: um banco único, ou uma função (nome) => banco. */
function __setDbForTests(fake) { dbOverride = fake; }

/* ───────────────────────────── manifesto ───────────────────────────── */
const PUBLIC_KEYS = ['help', 'placeholder', 'default', 'min', 'max', 'maxLength', 'integer', 'required', 'pattern', 'patternHint',
  'readonly', 'createOnly', 'optionsFrom', 'maxItems', 'itemMax', 'append'];
function publicField(f) {
  const out = { key: f.key, label: f.label, type: f.type };
  for (const k of PUBLIC_KEYS) if (f[k] !== undefined) out[k] = f[k];
  if (f.options) out.options = f.options.map((o) => ({ value: o.value, label: o.label }));
  return out;
}
function publicModule(m) {
  const out = {
    id: m.id, label: m.label, description: m.description, icon: m.icon, sensitive: !!m.sensitive,
    sections: m.sections.map((s) => ({ title: s.title, description: s.description, fields: s.fields.map(publicField) })),
  };
  if (m.meta && typeof m.meta === 'object') out.meta = m.meta; // dados estaticos para editores visuais da Dashboard
  if (m.collection) {
    const c = m.collection;
    out.collection = { itemLabel: c.itemLabel, canCreate: !!c.canCreate, canDelete: !!c.canDelete, createKeys: c.createKeys || [] };
  }
  return out;
}
function buildManifest() {
  return {
    version: MANIFEST_VERSION,
    groups: GROUPS.map((g) => ({ id: g.id, label: g.label, description: g.description, icon: g.icon, modules: g.modules.map(publicModule) })),
  };
}

/* ───────────────────────────── leitura ───────────────────────────── */
/** Converte o valor cru guardado no bot para o que a Dashboard mostra. */
function coerce(f, raw) {
  switch (f.type) {
    case 'toggle':
      if (raw === undefined || raw === null) return !!f.default;
      if (f.onValue !== undefined) return raw === f.onValue;
      return f.storage === 'string' ? raw === 'true' : !!raw && raw !== 'false';
    case 'number': {
      if (raw === undefined || raw === null || raw === '') return null;
      const n = Number(raw);
      return Number.isFinite(n) ? n : null;
    }
    case 'stat': {
      if (typeof raw === 'number' || typeof raw === 'string') return raw;
      return raw === undefined || raw === null ? null : String(raw);
    }
    case 'secret': return typeof raw === 'string' && raw.length > 0; // nunca sai: só "definido?"
    case 'secretlines': return null;                                 // só de escrita
    case 'select': return typeof raw === 'string' && raw ? raw : (f.default ?? '');
    case 'channels':
    case 'list': return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string' || typeof x === 'number').map(String).slice(0, f.maxItems || 100) : [];
    default: return typeof raw === 'string' ? raw : '';
  }
}
const readField = (f, store = dbFor(f.db)) => coerce(f, store.get(f.key));

function readObject(mod, obj) {
  const out = {};
  for (const f of eachField(mod)) {
    try { out[f.key] = coerce(f, f.compute ? f.compute(obj) : getPath(obj, f.key)); } catch (_) { out[f.key] = null; }
  }
  return out;
}

function listItems(mod) {
  const c = mod.collection;
  const items = [];
  for (const { id, obj } of c.handlers.list()) {
    if (typeof id !== 'string' || !id || id.length > 100) continue;
    items.push({ id, title: String(c.handlers.title(obj, id) ?? id).slice(0, 120), subtitle: String(c.handlers.subtitle?.(obj, id) ?? '').slice(0, 160), values: readObject(mod, obj) });
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

function readModule(mod, store, client) {
  if (isCollection(mod)) return { items: listItems(mod) };
  if (typeof mod.read === 'function') {
    const raw = mod.read(client);
    const out = {};
    for (const f of eachField(mod)) { try { out[f.key] = coerce(f, raw?.[f.key]); } catch (_) { out[f.key] = null; } }
    return out;
  }
  const out = {};
  for (const f of eachField(mod)) {
    try { out[f.key] = store ? readField(f, store) : readField(f); } catch (_) { out[f.key] = null; }
  }
  return out;
}
function readAll(store, client) {
  const out = {};
  for (const { mod } of MODULES.values()) { try { out[mod.id] = readModule(mod, store, client); } catch (_) { out[mod.id] = isCollection(mod) ? { items: [] } : {}; } }
  return out;
}

/* ───────────────────────────── validação (autoridade final) ───────────────────────────── */
function validateField(f, v, ctx, opts = {}) {
  if (f.readonly || f.type === 'stat') return { error: 'Somente leitura.' };
  if (f.createOnly && !opts.create) return { error: 'Só pode ser definido ao criar.' };
  const r = validateByType(f, v, ctx);
  if (r.error || !f.check) return r;
  const e = f.check(r.value, ctx);
  return e ? { error: e } : r;
}

function validateByType(f, v, ctx) {
  switch (f.type) {
    case 'toggle':
      if (typeof v !== 'boolean') return { error: 'Use ligado ou desligado.' };
      if (f.onValue !== undefined) return { value: v ? f.onValue : f.offValue };
      return { value: f.storage === 'string' ? (v ? 'true' : 'false') : v };
    case 'text':
    case 'textarea': {
      if (typeof v !== 'string') return { error: 'Texto inválido.' };
      const s = v.replace(/\r\n/g, '\n').trim();
      if (f.type === 'text' && /[\r\n]/.test(s)) return { error: 'Este campo não aceita quebra de linha.' };
      if (/\u0000/.test(s)) return { error: 'Caractere inválido.' };
      if (f.required && !s) return { error: 'Preencha este campo.' };
      if (s.length > (f.maxLength || 200)) return { error: `Máximo de ${f.maxLength || 200} caracteres.` };
      if (s && f.pattern && !new RegExp(f.pattern).test(s)) return { error: f.patternHint || 'Formato inválido.' };
      return { value: s };
    }
    case 'url': {
      if (typeof v !== 'string') return { error: 'URL inválida.' };
      const s = v.trim();
      if (s === '') return { value: '' };
      if (s.length > (f.maxLength || 500)) return { error: 'URL longa demais.' };
      let u;
      try { u = new URL(s); } catch (_) { return { error: 'URL inválida.' }; }
      if (u.protocol !== 'https:') return { error: 'Use um link https://.' };
      return { value: u.toString() };
    }
    case 'color':
      if (typeof v !== 'string' || !HEX_COLOR.test(v.trim())) return { error: 'Use uma cor no formato #RRGGBB.' };
      return { value: v.trim() };
    case 'number': {
      if (typeof v !== 'number' || !Number.isFinite(v)) return { error: 'Número inválido.' };
      if (f.integer && !Number.isInteger(v)) return { error: 'Use um número inteiro.' };
      if (f.min !== undefined && v < f.min) return { error: `Mínimo: ${f.min}.` };
      if (f.max !== undefined && v > f.max) return { error: `Máximo: ${f.max}.` };
      return { value: f.storage === 'string' ? String(v) : v };
    }
    case 'select':
      if (f.optionsFrom) return typeof v === 'string' && v.trim() && v.length <= 100 ? { value: v } : { error: 'Escolha uma opção.' }; // quem confere é o check()
      return (f.options || []).some((o) => o.value === v) ? { value: v } : { error: 'Opção inválida.' };
    case 'channel':
    case 'voiceChannel':
    case 'role': {
      if (typeof v !== 'string') return { error: 'Seleção inválida.' };
      const id = v.trim();
      if (id === '') return { value: '' };
      return checkGuildRef(f.type, id, ctx);
    }
    case 'channels': {
      if (!Array.isArray(v)) return { error: 'Seleção inválida.' };
      if (v.length > (f.maxItems || 25)) return { error: `No máximo ${f.maxItems || 25} canais.` };
      const out = [];
      for (const raw of v) {
        if (typeof raw !== 'string') return { error: 'Seleção inválida.' };
        const r = checkGuildRef('channel', raw.trim(), ctx);
        if (r.error) return r;
        if (!out.includes(r.value)) out.push(r.value);
      }
      return { value: out };
    }
    case 'list': {
      if (!Array.isArray(v)) return { error: 'Lista inválida.' };
      const out = [];
      for (const raw of v) {
        if (typeof raw !== 'string') return { error: 'Lista inválida.' };
        const s = raw.trim();
        if (!s) continue;
        if (/[\r\n\u0000]/.test(s)) return { error: 'Itens não aceitam quebra de linha.' };
        if (s.length > (f.itemMax || 100)) return { error: `Cada item tem no máximo ${f.itemMax || 100} caracteres.` };
        if (!out.includes(s)) out.push(s);
      }
      if (out.length > (f.maxItems || 100)) return { error: `No máximo ${f.maxItems || 100} itens.` };
      return { value: out };
    }
    case 'secret': {
      if (typeof v !== 'string') return { error: 'Valor inválido.' };
      if (v === '') return { value: '' };
      if (v.length < 8 || v.length > 600) return { error: 'Tamanho inválido (8 a 600 caracteres).' };
      if (/\s/.test(v)) return { error: 'Não pode conter espaços ou quebras de linha.' };
      return { value: v };
    }
    case 'secretlines': {
      if (typeof v !== 'string') return { error: 'Texto inválido.' };
      const arr = v.replace(/\r\n/g, '\n').split('\n').map((s) => s.trim()).filter(Boolean);
      if (arr.length === 0) return { error: 'Informe pelo menos uma linha.' };
      if (arr.length > (f.maxItems || 1000)) return { error: `No máximo ${f.maxItems || 1000} linhas por vez.` };
      if (arr.some((s) => s.length > (f.itemMax || 2000) || /\u0000/.test(s))) return { error: `Cada linha tem no máximo ${f.itemMax || 2000} caracteres.` };
      return { value: arr };
    }
    default:
      return { error: 'Tipo de campo desconhecido.' };
  }
}

function checkGuildRef(kind, id, ctx) {
  if (!SNOWFLAKE.test(id)) return { error: 'Seleção inválida.' };
  const guild = ctx.guild;
  if (!guild) return { error: 'O bot ainda não carregou o servidor. Tente de novo em instantes.' };
  if (kind === 'channel' || kind === 'voiceChannel') {
    const ch = guild.channels?.cache?.get(id);
    if (!ch) return { error: 'Canal não encontrado no servidor.' };
    if (kind === 'voiceChannel') {
      if (ch.type !== 2) return { error: 'Escolha um canal de voz.' };
    } else if ((typeof ch.isTextBased === 'function' && !ch.isTextBased()) || (ch.type !== undefined && ![0, 5].includes(ch.type))) {
      return { error: 'Escolha um canal de texto.' };
    }
  } else {
    const r = guild.roles?.cache?.get(id);
    if (!r) return { error: 'Cargo não encontrado no servidor.' };
    if (r.id === guild.id) return { error: 'Não use o cargo @everyone.' };
  }
  return { value: id };
}

function validateValues(mod, values, ctx = {}, opts = {}) {
  const errors = {};
  const clean = {};
  if (!values || typeof values !== 'object' || Array.isArray(values)) return { ok: false, clean, errors: { _: 'Valores inválidos.' } };
  const keys = Object.keys(values);
  if (keys.length === 0 && !opts.allowEmpty) return { ok: false, clean, errors: { _: 'Nada para alterar.' } };
  if (keys.length > 80) return { ok: false, clean, errors: { _: 'Alterações demais de uma vez.' } };
  for (const key of keys) {
    const f = getField(mod, key);
    if (!f) { errors[key] = 'Campo não permitido.'; continue; }
    const r = validateField(f, values[key], ctx, opts);
    if (r.error) errors[key] = r.error; else clean[key] = r.value;
  }
  if (opts.create) {
    for (const f of eachField(mod)) if (f.required && f.createOnly !== false && !(f.key in clean) && !errors[f.key]) errors[f.key] = 'Preencha este campo.';
  }
  return { ok: Object.keys(errors).length === 0, clean, errors };
}

/* ───────────────────────────── escrita ───────────────────────────── */
/** Módulo simples: grava valores JÁ validados, na ordem do registro. */
function applyValues(mod, clean, store, client) {
  if (typeof mod.apply === 'function') return mod.apply(client, clean);
  const written = [];
  for (const f of eachField(mod)) {
    if (!Object.prototype.hasOwnProperty.call(clean, f.key)) continue;
    (store || dbFor(f.db)).set(f.key, clean[f.key]);
    written.push(f.key);
  }
  return written;
}

/** Coleção: aplica os valores num objeto (item) já carregado. */
function writeObject(mod, obj, clean) {
  const written = [];
  for (const f of eachField(mod)) {
    if (!Object.prototype.hasOwnProperty.call(clean, f.key) || f.virtual) continue; // virtual: só o handler usa
    if (f.type === 'secretlines') {
      if (f.join !== undefined) setPath(obj, f.key, clean[f.key].join(f.join)); // guardado como texto único
      else {
        const cur = Array.isArray(getPath(obj, f.key)) ? getPath(obj, f.key) : [];
        setPath(obj, f.key, f.append === false ? clean[f.key] : cur.concat(clean[f.key]));
      }
    } else setPath(obj, f.key, clean[f.key]);
    written.push(f.key);
  }
  return written;
}

/** Valida e valida o id do item (texto simples, sem controle). */
function validateItemId(mod, id) {
  if (typeof id !== 'string' || !id.trim() || id.length > 100 || /[\u0000-\u001f]/.test(id)) return 'Item inválido.';
  const rule = mod.collection.handlers.idRule?.(id);
  return rule || null;
}

/**
 * Executa um comando de coleção JÁ validado.
 * @returns {{written: string[]}}
 */
function applyItem(mod, op, id, clean, client) {
  const h = mod.collection.handlers;
  let written = [];
  if (op === 'set') {
    const found = h.mutate(id, (obj) => { written = writeObject(mod, obj, clean); }, clean);
    if (!found) throw new UserError('Item não encontrado.');
  } else if (op === 'create') {
    if (h.exists(id)) throw new UserError('Já existe um item com esse nome.');
    h.create(id, clean, (obj) => { written = writeObject(mod, obj, clean); });
  } else if (op === 'delete') {
    if (!h.remove(id, client)) throw new UserError('Item não encontrado.');
  }
  try {
    const after = h.afterApply?.(client, op, id);
    if (after && typeof after.then === 'function') return after.then(() => ({ written }));
  } catch (e) { throw e; }
  return { written };
}

module.exports = {
  MANIFEST_VERSION, MAX_ITEMS, GROUPS, UserError,
  getModule, getField, isCollection, buildManifest,
  readModule, readAll, readField,
  validateValues, validateItemId, applyValues, applyItem,
  __setDbForTests, dbFor,
};
