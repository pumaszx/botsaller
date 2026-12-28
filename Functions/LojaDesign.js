// ─────────────────────────────────────────────────────────────────────────────
// VENDA DE DESIGNERS
//
// Visual no mesmo padrão de Vendas (carrinho) e Tickets: 100% Components V2,
// container com a cor principal do bot, breadcrumb "-# Área > Tela", títulos "##",
// campos em citação "> **Campo:** valor", rodapé "-#" e emojis do próprio bot.
//
// FLUXO DO CLIENTE (tudo dentro de um tópico privado, igual ao ticket)
//   1. Botão "Comprar" no painel público  -> abre tópico privado só com o comprador
//   2. Escolhe um ou mais serviços (select múltiplo + carrinho com total) e clica em Continuar
//   3. Modal: nome do projeto, cores e diferenciais
//   4. Envia imagem de referência no tópico (ou clica em "Não tenho referência")
//   5. Escolhe a forma de pagamento e paga
//   6. Tópico vira "aguardando-design" e o cargo de design é marcado
//   7. Um designer clica em "Assumir pedido" -> tópico vira "em-producao"
//   8. Prévia -> aprovação -> finalização -> fechar pedido
//
// Os cliques chegam por Eventos/Sistema De Configuracao/painel.js (prefixo "ld:").
// A imagem de referência chega por Eventos/Sistema De Mensagens/designReferencia.js
// ─────────────────────────────────────────────────────────────────────────────
const { JsonDatabase } = require('wio.db');
const { eAuto, eAutoRaw } = require("./EmojiAuto");
const axios = require('axios');
const fs = require('fs');
const {
  ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder,
  ChannelType, PermissionsBitField, MessageFlags, AttachmentBuilder
} = require('discord.js');
const config = require('../config.json');
const { EmojisHelper, configuracao } = require('../DataBaseJson');
const { container } = require('../res');
const {
  enviarEventoCompra, montarEventoCompra, ESTILOS: ESTILOS_EVENTO, VARIAVEIS: VARIAVEIS_EVENTO, configCompleta: configEvento
} = require('./LojaDesignEvento');

const servicesDB = new JsonDatabase({ databasePath: './DataBaseJson/loja_servicos.json' });
const ordersDB = new JsonDatabase({ databasePath: './DataBaseJson/loja_pedidos.json' });
const settingsDB = new JsonDatabase({ databasePath: './DataBaseJson/loja_config.json' });
const portDB = new JsonDatabase({ databasePath: './DataBaseJson/loja_portfolio.json' });

// Limpeza única de textos já SALVOS nos bancos que ainda carregam a marca da referência ("Bē", "Behance", "B Design").
// Só reescreve o que contiver essa marca; todo o resto fica intacto e o painel passa a mostrar apenas o seu texto.
const MARCA_REF_RE = /(?:Bē|Be\u0304|Behance|B\s*Design)\s*(?:[-–—:·|]\s*)?/gi;
function limparMarcaRef(v) {
  if (typeof v === 'string') return v.replace(MARCA_REF_RE, '').replace(/[ \t]{2,}/g, ' ').trim();
  if (Array.isArray(v)) return v.map(limparMarcaRef);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = limparMarcaRef(v[k]); return o; }
  return v;
}
try {
  for (const chave of ['panelConfig', 'eventoCompra', 'portfolio', 'logs']) {
    const atual = settingsDB.get(chave);
    if (atual == null) continue;
    const novo = limparMarcaRef(atual);
    if (JSON.stringify(novo) !== JSON.stringify(atual)) settingsDB.set(chave, novo);
  }
  for (const reg of (portDB.all() || [])) {
    const atual = reg?.data;
    if (!atual || typeof atual !== 'object') continue;
    const novo = limparMarcaRef(atual);
    if (JSON.stringify(novo) !== JSON.stringify(atual)) portDB.set(reg.ID, novo);
  }
} catch (e) { console.error('[LojaDesign] Limpeza de marca:', e.message); }

const POLL_INTERVALO_MS = 15000;
const POLL_LIMITE_MS = 24 * 60 * 60 * 1000;
// Carrinho (pedido ainda sendo montado, sem pagamento gerado) parado por este tempo é encerrado sozinho.
const INATIVIDADE_MS = 15 * 60 * 1000;
const COOLDOWN_CHAMAR_MS = 10 * 60 * 1000;
const COOLDOWN_LEMBRAR_MS = 2 * 60 * 1000;
const COOLDOWN_HTML_MS = 30 * 1000;
const htmlCooldown = new Map();

const money = n => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const all = db => { try { return db.all().map(x => x.data).filter(x => x && typeof x === 'object'); } catch { return []; } };
const serviceList = () => all(servicesDB).filter(s => s.active !== false);
const orderList = () => all(ordersDB);
const saveOrder = o => ordersDB.set(o.id, o);
const getOrder = id => (id ? ordersDB.get(id) : null);
const designersIds = () => settingsDB.get('designers') || [];
const designerRoleId = () => settingsDB.get('designerRole') || null;
const comissao = () => settingsDB.get('commission') || { studio: 30, designer: 70 };
const panelCfg = () => settingsDB.get('panelConfig') || {};
// Canais de log/evento (/panel > Venda de Designers > Logs e eventos): { adminChannel, eventChannel }
const logsCfg = () => settingsDB.get('logs') || {};
const eventoSalvo = () => settingsDB.get('eventoCompra') || {};
const code = s => String(s ?? '').replace(/`/g, "'");
const cortar = (s, n) => { s = String(s ?? ''); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const quote = s => `> ${String(s).replace(/\n/g, '\n> ')}`;
const slug = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'cliente';

// ───────────────────────────── cupons de desconto (Venda de Designers) ─────────────────────────────
// Cupons próprios desta venda (/panel > Venda de Designers > Cupons), guardados em loja_config.json.
// O cliente aplica na etapa de pagamento: o desconto é em % sobre o total dos serviços e o pedido
// passa a ter price = total com desconto (pagamento, comissão e relatórios já leem price).
// O uso só é contado quando o pedido é pago (colocarEmFila).
const PRECO_MINIMO = 1;
const arred2 = n => Math.round(Number(n) * 100) / 100;
const pctTxt = n => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const cuponsDesign = () => { const c = settingsDB.get('cupons'); return Array.isArray(c) ? c : []; };
const salvarCupons = l => settingsDB.set('cupons', l);
const achaCupom = nome => { const n = String(nome || '').trim().toLowerCase(); return cuponsDesign().find(c => String(c.nome).toLowerCase() === n) || null; };
const cupomExpirado = c => !!c.expiraEm && Date.now() > c.expiraEm;
const cuponsAtivos = () => cuponsDesign().filter(c => !cupomExpirado(c) && !(c.limite && Number(c.usos || 0) >= c.limite));
// Só dá para mexer no cupom antes de qualquer pagamento ser gerado (evita pagar um valor e mudar o total depois).
const podeMexerCupom = o => o.step === 'pagamento' && o.status === 'Configurando' && !o.tentativasPagamento;
const precoBase = o => (o.cupom && o.precoOriginal != null ? Number(o.precoOriginal) : Number(o.price));

function validarCupom(c, i, order) {
  if (!c) return 'Cupom não encontrado.';
  if (cupomExpirado(c)) return 'Este cupom expirou.';
  if (c.limite && Number(c.usos || 0) >= c.limite) return `Este cupom atingiu o limite de ${c.limite} uso(s).`;
  if (c.cargo && !i.member?.roles?.cache?.has(c.cargo)) return 'Você não tem o cargo necessário para usar este cupom.';
  const final = arred2(precoBase(order) * (1 - Number(c.pct) / 100));
  if (final < PRECO_MINIMO) return `Com este cupom o total ficaria abaixo de ${money(PRECO_MINIMO)}, o mínimo aceito pelos pagamentos.`;
  return null;
}
function aplicarCupom(order, c) {
  const base = precoBase(order);
  const final = arred2(base * (1 - Number(c.pct) / 100));
  order.precoOriginal = base;
  order.cupom = c.nome;
  order.desconto = { nome: c.nome, pct: Number(c.pct), valor: arred2(base - final) };
  order.price = final;
}
function removerCupom(order) {
  if (order.precoOriginal != null) order.price = Number(order.precoOriginal);
  delete order.cupom; delete order.desconto; delete order.precoOriginal;
}
function contarUsoCupom(order) {
  if (!order.cupom || order.cupomContado) return;
  const lista = cuponsDesign();
  const c = lista.find(x => String(x.nome).toLowerCase() === String(order.cupom).toLowerCase());
  if (c) { c.usos = Number(c.usos || 0) + 1; salvarCupons(lista); }
  order.cupomContado = true;
}

function isAdmin(i) {
  if (i.user.id === String(config.owner || '')) return true;
  if (i.memberPermissions?.has(PermissionsBitField.Flags.Administrator)) return true;
  const adm = configuracao.get('ConfigRoles.cargoadm');
  return !!adm && !!i.member?.roles?.cache?.has(adm);
}
function ehDesigner(i) {
  if (designersIds().includes(i.user.id)) return true;
  const r = designerRoleId();
  return (!!r && !!i.member?.roles?.cache?.has(r)) || isAdmin(i);
}

// ───────────────────────────── emojis / cores ─────────────────────────────

function E(...nomes) {
  for (const n of nomes) {
    try { const v = EmojisHelper.get(n); if (v && String(v).trim()) return String(v).trim(); } catch {}
  }
  return '';
}
const ico = (...nomes) => { const e = E(...nomes); return e ? `${e} ` : ''; };
function emojiObj(nomes) {
  const m = /^<(a?):([^:>]+):(\d+)>$/.exec(E(...(Array.isArray(nomes) ? nomes : [nomes])));
  return m ? { id: m[3], name: m[2], animated: m[1] === 'a' } : undefined;
}
const hexOk = c => typeof c === 'string' && /^#?[0-9a-fA-F]{6}$/.test(c.trim());
const hexNorm = c => (c.trim().startsWith('#') ? c.trim().toLowerCase() : `#${c.trim().toLowerCase()}`);
// Cor configurada em /panel > Personalizar > Cores dos embeds (Cores.Principal / Sucesso / Erro).
// Se ainda não foi configurada, devolve null e o container fica SEM cor (sem barra lateral).
function cor(chave = 'Principal') {
  try {
    const c = configuracao.get(`Cores.${chave}`);
    return hexOk(c) ? hexNorm(c) : null;
  } catch { return null; }
}
const corSucesso = () => cor('Sucesso');
const corErro = () => cor('Erro');
const urlOk = u => typeof u === 'string' && /^https?:\/\/\S+$/i.test(u.trim());

// ───────────────────────────── componentes ─────────────────────────────

const T = content => ({ type: 10, content: String(content).slice(0, 3900) });
const SEP = () => ({ type: 14 });
const row = (...c) => ({ type: 1, components: c.filter(Boolean) });
function btn({ id, label, estilo = 2, emoji, url, disabled = false }) {
  const b = { type: 2, style: url ? 5 : estilo, label: String(label).slice(0, 80) };
  if (url) b.url = url; else b.custom_id = id;
  const e = emoji ? emojiObj(emoji) : undefined;
  if (e) b.emoji = e; else b.emoji = eAutoRaw(b);
  if (disabled) b.disabled = true;
  return b;
}
function select(id, placeholder, options) {
  return row({
    type: 3, custom_id: id, placeholder: cortar(placeholder, 150),
    options: options.slice(0, 25).map(o => ({
      label: cortar(o.label, 100) || '—', value: String(o.value).slice(0, 100),
      ...(o.description ? { description: cortar(o.description, 100) } : {})
    }))
  });
}
// Selects nativos do Discord: já trazem a busca por nome (usuários, cargos e canais do servidor).
const userSelect = (id, placeholder, max = 1) => row({ type: 5, custom_id: id, placeholder: cortar(placeholder, 150), min_values: 1, max_values: max });
const roleSelect = (id, placeholder) => row({ type: 6, custom_id: id, placeholder: cortar(placeholder, 150), min_values: 1, max_values: 1 });
const channelSelect = (id, placeholder) => row({ type: 8, custom_id: id, placeholder: cortar(placeholder, 150), min_values: 1, max_values: 1, channel_types: [ChannelType.GuildText] });
const secao = (texto, avatarUrl) => avatarUrl
  ? { type: 9, components: [T(texto)], accessory: { type: 11, media: { url: avatarUrl }, spoiler: false } }
  : T(texto);

// Tela = container V2 com a cor do bot. (container() ja devolve flags V2, embeds: [] e files: [])
// color === undefined -> cor principal do bot | color === null -> container sem cor
function semCor(payload) {
  for (const c of payload.components || []) {
    if (typeof c?.clearAccentColor === 'function') c.clearAccentColor();
    if (c?.data) delete c.data.accent_color;
    else if (c && typeof c === 'object') delete c.accent_color;
  }
  return payload;
}
const tela = (comps, color) => {
  const c = color === undefined ? cor() : color;
  const p = container(c || undefined, ...comps.filter(Boolean));
  return c ? p : semCor(p);
};
const eph = p => ({ ...p, flags: (Number(p.flags) || 0) | MessageFlags.Ephemeral });
const reply = (i, p) => i.reply(eph(p));
// Modal aberto a partir de uma mensagem edita essa mensagem; senao responde em privado.
const responder = (i, p) => (i.isFromMessage?.() ? i.update(p) : reply(i, p));
// Texto fora do container: é o que realmente notifica (menção) numa mensagem V2.
const comMencao = (p, texto) => (String(texto || '').trim() ? { ...p, components: [T(texto), ...p.components] } : p);
// Edição de mensagem V2 já enviada.
const editar = (m, p) => m.edit({ components: p.components, flags: MessageFlags.IsComponentsV2 });

function msg(texto, tipo = 'ok') {
  const e = tipo === 'ok' ? ico('checker', 'sucesso') : tipo === 'erro' ? ico('negative') : ico('information_emoji');
  const c = tipo === 'ok' ? corSucesso() : tipo === 'erro' ? corErro() : cor();
  return tela([T(`${e}${texto}`)], c);
}

async function dm(client, userId, payload) {
  try { const u = await client.users.fetch(userId); await u.send(payload); return true; } catch { return false; }
}

// Link para o painel público de vendas (usado no botão do evento de compra).
function linkPainelPublico(guildId) {
  const p = settingsDB.get('publicPanel') || {};
  if (!p.channelId) return null;
  return `https://discord.com/channels/${p.guildId || guildId}/${p.channelId}${p.messageId ? `/${p.messageId}` : ''}`;
}

// Log de admin: cada etapa importante do pedido vai para o canal escolhido em Logs e eventos.
// Nunca lança erro: um log que falha não pode travar o pedido.
async function logAdmin(client, titulo, order, tipo = 'info', extra = []) {
  try {
    const canalId = logsCfg().adminChannel;
    if (!canalId) return;
    const canal = await client.channels.fetch(canalId).catch(() => null);
    if (!canal?.isTextBased?.()) return;
    const itens = itensPedido(order);
    const linhas = [
      `> **Pedido:** \`${order.id}\``,
      `> **Cliente:** <@${order.userId}>`,
      itens.length ? `> **Serviço(s):** ${itens.map(s => `\`${cortar(code(s.name), 50)}\``).join(', ')}` : null,
      order.price ? `> **Valor:** \`${money(order.price)}\`` : null,
      order.cupom && order.desconto ? `> **Cupom:** \`${code(order.cupom)}\` (-${pctTxt(order.desconto.pct)}%)` : null,
      order.paymentMode ? `> **Pagamento:** \`${nomePagamento(order.paymentMode)}\`` : null,
      order.designerId ? `> **Designer:** <@${order.designerId}>` : null,
      ...extra
    ].filter(Boolean).join('\n');
    const c = tipo === 'ok' ? corSucesso() : tipo === 'erro' ? corErro() : cor();
    const icone = tipo === 'ok' ? ico('checker') : tipo === 'erro' ? ico('negative') : ico('information_emoji');
    await canal.send(tela([
      T('-# Venda de Designers > Log de admin'),
      SEP(),
      T(`## ${icone}${titulo}`),
      T(linhas),
      SEP(),
      T(`-# <t:${Math.floor(Date.now() / 1000)}:F>`)
    ], c));
  } catch (e) { console.error('[LojaDesign] Log admin:', e.message); }
}

// Evento de compra (anúncio público de pedido pago). Uma vez por pedido.
async function dispararEventoCompra(client, order) {
  try {
    const canalId = logsCfg().eventChannel;
    if (!canalId || order.eventoEnviado) return;
    order.eventoEnviado = true; saveOrder(order);
    const u = await client.users.fetch(order.userId).catch(() => null);
    await enviarEventoCompra(client, canalId, eventoSalvo(), {
      userId: order.userId,
      avatarURL: u?.displayAvatarURL?.({ extension: 'png', size: 256 }),
      username: u?.username || order.userName,
      itens: itensPedido(order),
      valor: order.price,
      pedido: order.id,
      guild: client.guilds.cache.get(order.guildId) || null,
      panelLink: linkPainelPublico(order.guildId)
    });
  } catch (e) { console.error('[LojaDesign] Disparar evento:', e.message); }
}

// ───────────────────────────── helpers de pedido ─────────────────────────────

const ETAPAS = ['Pago', 'Em Produção', 'Prévia enviada', 'Prévia aprovada', 'Finalizado'];
const ENCERRADOS = ['Finalizado', 'Cancelado', 'Pagamento expirado', 'Pagamento recusado', 'Falha ao gerar pagamento'];
const EM_PRODUCAO = ['Em Produção', 'Prévia enviada', 'Prévia aprovada'];
const ANTES_DO_PAGAMENTO = ['Configurando', 'Aguardando pagamento', 'Pagamento recusado', 'Pagamento expirado', 'Falha ao gerar pagamento'];
const PROXIMO_APOS_PAGO = ['Comprovante enviado', 'Aguardando pagamento'];

function progresso(status) {
  const i = ETAPAS.indexOf(status);
  return i < 0 ? '' : ` ${'▰'.repeat(i + 1)}${'▱'.repeat(ETAPAS.length - i - 1)}`;
}
function faseTexto(o) {
  if (o.status === 'Configurando') {
    return { servico: 'Escolhendo o serviço', briefing: 'Preenchendo o briefing', referencia: 'Aguardando a referência', pagamento: 'Escolhendo o pagamento' }[o.step] || 'Configurando o pedido';
  }
  return {
    'Aguardando pagamento': 'Aguardando pagamento',
    'Comprovante enviado': 'Pagamento em análise',
    'Pago': 'Aguardando design',
    'Em Produção': 'Em produção',
    'Prévia enviada': 'Prévia enviada ao cliente',
    'Prévia aprovada': 'Prévia aprovada',
    'Finalizado': 'Pedido finalizado',
    'Cancelado': 'Pedido cancelado'
  }[o.status] || o.status;
}
const barraEtapa = n => `${'▰'.repeat(n)}${'▱'.repeat(4 - n)}`;

// ───────────────────────────── carrinho de serviços ─────────────────────────────
// O cliente pode escolher mais de um serviço. O carrinho guarda só os ids (o.carrinho);
// ao continuar, o pedido recebe a lista (o.items) e os campos antigos passam a refletir o conjunto:
// serviceName = nomes unidos, category = categorias unidas, price = TOTAL. Pagamento, comissão e
// relatórios continuam lendo price/serviceName como antes.
function carrinhoItens(o) {
  const ativos = new Map(serviceList().map(s => [s.id, s]));
  return (Array.isArray(o.carrinho) ? o.carrinho : []).map(id => ativos.get(id)).filter(Boolean)
    .map(s => ({ id: s.id, name: s.name, category: s.category, price: Number(s.price) }));
}
const totalItens = itens => Math.round(itens.reduce((n, s) => n + Number(s.price || 0), 0) * 100) / 100;
function itensPedido(o) {
  if (Array.isArray(o.items) && o.items.length) return o.items;
  return o.serviceName ? [{ id: o.serviceId, name: o.serviceName, category: o.category, price: Number(o.price || 0) }] : [];
}
const linhasItens = itens => itens.map(s => `> • \`${cortar(code(s.name), 60)}\` · \`${money(s.price)}\``).join('\n');
const resumoServicos = o => {
  const n = itensPedido(o).length;
  return n > 1 ? `\`${n} serviços\`` : `\`${code(o.serviceName || '—')}\``;
};
// Select com seleção múltipla (min 0 permite desmarcar tudo). Opções já marcadas voltam marcadas.
function multiSelect(id, placeholder, options, marcados) {
  const ops = options.slice(0, 25);
  return row({
    type: 3, custom_id: id, placeholder: cortar(placeholder, 150),
    min_values: 0, max_values: Math.max(1, ops.length),
    options: ops.map(o => ({
      label: cortar(o.label, 100) || '—', value: String(o.value).slice(0, 100),
      ...(o.description ? { description: cortar(o.description, 100) } : {}),
      ...(marcados.has(o.value) ? { default: true } : {})
    }))
  });
}

function blocoPedido(o) {
  const linhas = [
    `${ico('_people_emoji')}**Cliente**\n<@${o.userId}>`,
    `${ico('_staff_emoji', 'ticketpanel')}**Designer responsável**\n${o.designerId ? `<@${o.designerId}>` : '`Aguardando designer`'}`
  ];
  const itensCard = itensPedido(o);
  if (itensCard.length > 1) linhas.push(`${ico('card_stamp_emoji', 'store_emoji')}**Serviços (${itensCard.length})**\n${linhasItens(itensCard)}\n> **Total:** \`${money(o.price)}\``);
  else if (o.serviceName) linhas.push(`${ico('card_stamp_emoji', 'store_emoji')}**Serviço**\n\`${code(o.serviceName)}\` · \`${money(o.price)}\``);
  if (o.cupom && o.desconto) linhas.push(`${ico('dinheiro', '_money_emoji')}**Cupom**\n\`${code(o.cupom)}\` · \`-${pctTxt(o.desconto.pct)}%\` (economia de \`${money(o.desconto.valor)}\`)`);
  linhas.push(`${ico('information_emoji')}**Status**\n\`${faseTexto(o)}\`${progresso(o.status)}`);
  return linhas.join('\n\n');
}

async function fetchThread(client, order) {
  const id = order?.threadId || order?.ticketId;
  return id ? client.channels.fetch(id).catch(() => null) : null;
}
// Renomear tópico é limitado pelo Discord (2 trocas / 10 min). Não bloqueia o fluxo.
function renomear(thread, nome) {
  if (!thread?.isThread?.() || thread.name === nome) return;
  thread.setName(String(nome).slice(0, 100)).catch(() => {});
}
const nomeFila = o => `aguardando-design・${slug(o.userName)}`;
const nomeProducao = o => `em-producao・${slug(o.designerName)}`;
const nomeFinal = o => `finalizado・${slug(o.userName)}`;

// ───────────────────────────── card do pedido (topo do tópico) ─────────────────────────────

function linhasCard(o) {
  const fila = o.status === 'Pago';
  const prod = EM_PRODUCAO.includes(o.status);
  const painelDesign = btn({ id: `ld:pdesign:${o.id}`, label: 'Painel do Design', estilo: 2, emoji: ['_staff_emoji', 'ticketpanel'] });
  const painelMembro = btn({ id: `ld:pmember:${o.id}`, label: 'Painel do Membro', estilo: 2, emoji: ['_people_emoji'] });
  const info = btn({ id: `ld:info:${o.id}`, label: 'Informações', estilo: 2, emoji: ['information_emoji'] });
  if (fila || prod) {
    return [
      row(
        fila
          ? btn({ id: `ld:claim:${o.id}`, label: 'Assumir Pedido', estilo: 3, emoji: ['_confirm_emoji', 'checker'] })
          : btn({ id: `ld:release:${o.id}`, label: 'Liberar Pedido', estilo: 2, emoji: ['_left_emoji'], disabled: o.status !== 'Em Produção' }),
        btn({ id: `ld:close:${o.id}`, label: 'Fechar Pedido', estilo: 4, emoji: ['_trash_emoji'] })
      ),
      row(painelDesign, painelMembro, info)
    ];
  }
  if (o.status === 'Finalizado') {
    return [row(btn({ id: `ld:close:${o.id}`, label: 'Fechar Pedido', estilo: 4, emoji: ['_trash_emoji'] })), row(painelDesign, painelMembro, info)];
  }
  if (o.status === 'Cancelado') return [];
  return [row(btn({ id: `ld:close:${o.id}`, label: 'Cancelar Pedido', estilo: 4, emoji: ['_trash_emoji'] }), painelMembro, info)];
}

function cardPedido(o, cliente) {
  const ref = Array.isArray(o.referencias)
    ? (o.referencias.length ? `> ${o.referencias.length} imagem(ns) enviada(s) neste tópico` : '> Cliente não tem referência')
    : null;
  return comMencao(tela([
    secao(`## ${ico('_lapis_emoji', '_ticket_emoji', 'card_stamp_emoji')}Pedido ${o.id}\n-# ${faseTexto(o)}`, cliente?.displayAvatarURL?.({ extension: 'png', size: 128 })),
    SEP(),
    T(blocoPedido(o)),
    o.briefing ? SEP() : null,
    o.briefing ? T(`${ico('_lapis_emoji', 'information_emoji')}**Briefing**\n${quote(cortar(o.briefing, 1300))}`) : null,
    ref ? T(`${ico('_folder_emoji')}**Referência**\n${ref}`) : null,
    SEP(),
    ...linhasCard(o),
    T('-# Todas as ações do pedido ficam nos botões acima. Converse com o designer por este tópico.')
  ]), `<@${o.userId}>`);
}

async function atualizarCard(client, thread, order) {
  if (!thread?.messages || !order.cardMsgId) return false;
  const m = await thread.messages.fetch(order.cardMsgId).catch(() => null);
  if (!m) return false;
  const cliente = await client.users.fetch(order.userId).catch(() => null);
  await editar(m, cardPedido(order, cliente)).catch(e => console.error('[LojaDesign] card:', e.message));
  return true;
}

// ───────────────────────────── painel administrativo ─────────────────────────────

function mainAdmin() {
  const lista = all(servicesDB);
  const ativos = lista.filter(s => s.active !== false).length;
  const pub = settingsDB.get('publicPanel') || {};
  const alvo = panelCfg().channelId;
  const com = comissao();
  const fila = orderList().filter(o => o.status === 'Pago').length;
  const role = designerRoleId();
  return tela([
    T('-# Painel > Venda de Designers'),
    SEP(),
    T(`## ${ico('_tool_emoji', '_settings_emoji')}Venda de Designers`),
    T('Configure serviços, designers, comissões e o painel público de vendas.'),
    SEP(),
    T([
      `${ico('card_stamp_emoji', 'store_emoji')}**Serviços**\n\`${ativos}\` ativos · \`${lista.length}\` cadastrados`,
      `${ico('_staff_emoji', 'ticketpanel')}**Designers**\n${role ? `Cargo <@&${role}>` : '`Cargo não definido`'} · \`${designersIds().length}\` avulso(s)`,
      `${ico('dinheiro', '_money_emoji')}**Comissão**\nDesigner \`${com.designer}%\` · Estúdio \`${com.studio}%\``,
      `${ico('dinheiro', '_money_emoji')}**Cupons**\n\`${cuponsAtivos().length}\` ativo(s) · \`${cuponsDesign().length}\` cadastrado(s)`,
      `${ico('neworder_emoji', '_cart_emoji')}**Fila de produção**\n\`${fila}\` pedido(s) pago(s) aguardando designer`,
      `${ico('_folder_emoji')}**Painel público**\n${pub.channelId ? `Publicado em <#${pub.channelId}>` : alvo ? `Canal escolhido: <#${alvo}> (ainda não publicado)` : '`Ainda não publicado`'}`,
      `${ico('logss', 'information_emoji')}**Logs e evento de compra**\nLog de admin: ${logsCfg().adminChannel ? `<#${logsCfg().adminChannel}>` : '`não definido`'} · Evento: ${logsCfg().eventChannel ? `<#${logsCfg().eventChannel}>` : '`não definido`'}`
    ].join('\n\n')),
    SEP(),
    row(
      btn({ id: 'ld:services', label: 'Gerenciar serviços', estilo: 1, emoji: ['card_stamp_emoji', 'store_emoji'] }),
      btn({ id: 'ld:designers', label: 'Designers', estilo: 2, emoji: ['_tool_emoji', '_staff_emoji'] }),
      btn({ id: 'ld:panelcfg', label: 'Painel público', estilo: 3, emoji: ['_folder_emoji'] })
    ),
    row(
      btn({ id: 'ld:commission', label: 'Configurar comissões', estilo: 2, emoji: ['dinheiro', '_money_emoji'] }),
      btn({ id: 'ld:reports', label: 'Relatórios', estilo: 2, emoji: ['information_emoji'] }),
      btn({ id: 'ld:logs', label: 'Logs e eventos', estilo: 2, emoji: ['logss', 'information_emoji'] }),
      btn({ id: 'ld:cupons', label: 'Cupons', estilo: 2, emoji: ['dinheiro', '_money_emoji'] })
    ),
    SEP(),
    T('**Atalhos operacionais**'),
    row(
      btn({ id: 'ld:port', label: 'Portfólio', estilo: 1, emoji: ['_folder_emoji'] }),
      btn({ id: 'ld:pedidos', label: `Pedidos (${pedidosAbertos().length})`, estilo: 1, emoji: ['pedidos', 'neworder_emoji'] })
    ),
    T('-# As formas de pagamento são reaproveitadas de /panel > Configurações Gerais > Formas de Pagamento.')
  ]);
}

// ───────────────────────────── provedores de pagamento ─────────────────────────────
// Mesmos provedores do carrinho (Open Wallet, GoatPay, KavroPay, EvoPay) + Mercado Pago e Pix manual.
const NOMES_PAGAMENTO = { pixManual: 'Pix manual', pixAuto: 'Pix automático (Mercado Pago)', card: 'Cartão', orynwallet: 'Open Wallet', goatpay: 'GoatPay', kavropay: 'KavroPay', evopay: 'EvoPay' };
const nomePagamento = m => NOMES_PAGAMENTO[m] || '—';
const tentar = fn => { try { return !!fn(); } catch { return false; } };

const walletAtiva = () => tentar(() => require('../Lib/OrynWallet').isEnabled() && configuracao.get('pagamentos.OrynWalletSystem') !== false);
const goatAtiva = () => tentar(() => require('./GoatPayAPI').isEnabled());
const kavroAtiva = () => tentar(() => require('./KavroPayAPI').isEnabled());
const evoAtiva = () => tentar(() => require('./EvoPayAPI').isEnabled());

function existingPaymentMethods() {
  const mp = !!configuracao.get('pagamentos.MpAPI');
  const imap = configuracao.get('pagamentos.imap.status') === true && !!configuracao.get('pagamentos.imap.chavepiximap');
  const manual = configuracao.get('pagamentos.SemiAutomatico.status') !== false && !!configuracao.get('pagamentos.SemiAutomatico.pix');
  const options = [];
  if (walletAtiva()) options.push({ emoji: eAuto("pix"), label: 'Open Wallet (Pix automático)', value: 'orynwallet', description: 'Pix com aprovação automática' });
  if (goatAtiva()) options.push({ emoji: eAuto("pix"), label: 'GoatPay (Pix automático)', value: 'goatpay', description: 'Pix com aprovação automática' });
  if (kavroAtiva()) options.push({ emoji: eAuto("pix"), label: 'KavroPay (Pix automático)', value: 'kavropay', description: 'Pix com aprovação automática' });
  if (evoAtiva()) options.push({ emoji: eAuto("pix"), label: 'EvoPay (Pix automático)', value: 'evopay', description: 'Pix com aprovação automática' });
  if (manual || imap) options.push({ emoji: eAuto("pix"), label: 'Pix manual', value: 'pixManual', description: 'Usa o Pix manual já configurado no painel geral' });
  if (mp) options.push({ emoji: eAuto("_mp_emoji"), label: 'Pix automático (Mercado Pago)', value: 'pixAuto', description: 'Usa a integração Mercado Pago existente' });
  return options;
}

function semPagamentoMsg(i) {
  const base = 'A loja ainda não possui formas de pagamento disponíveis no momento. Avise a administração.';
  if (!isAdmin(i)) return msg(base, 'erro');
  return msg(`${base}\n-# Admin: ative uma forma em /panel > Configurações Gerais > Formas de Pagamento. Se usa a Open Wallet, ela pode estar conectando ou bloqueada (veja o status em Formas de Pagamento > Open Wallet).`, 'erro');
}

async function qrBase64(texto) {
  try { const b = await require('qrcode').toBuffer(String(texto), { margin: 1, width: 400 }); return b.toString('base64'); } catch { return ''; }
}
const bufB64 = b => (b && b.length ? Buffer.from(b).toString('base64') : '');

// Cria a cobrança Pix automática do provedor escolhido. Preenche e salva o pedido.
// Retorna { ok: true } ou { ok: false, erro: 'texto para o cliente' }.
async function criarPagamentoAuto(i, order, modo) {
  const preco = Number(order.price);
  const descricao = `Pedido ${order.id} - ${i.user.username}`;
  const tentativa = Number(order.tentativasPagamento || 0);
  order.tentativasPagamento = tentativa + 1;
  let r = null;
  try {
    if (modo === 'orynwallet') {
      const OW = require('../Lib/OrynWallet');
      const orderId = tentativa ? `${order.threadId}-${tentativa}` : String(order.threadId);
      const calc = await OW.somarTaxaAoValor(OW.reaisParaCentavos(preco), { orderId, customerId: i.user.id, product: order.serviceName, quantity: 1 });
      if (!calc.ok) return { ok: false, erro: calc.error === 'fee_unavailable' ? 'A taxa da Open Wallet ainda não foi configurada. Fale com o suporte.' : `Não foi possível calcular a taxa da Open Wallet (${calc.error}). Tente novamente.` };
      const x = await OW.criarPix({ orderId, customerId: i.user.id, product: order.serviceName, variant: order.category, quantity: 1, amountCents: calc.totalCents, guildId: i.guildId });
      if (!x.ok) {
        const m = {
          wallet_not_ready: 'A Wallet deste bot está bloqueada. Fale com o suporte.',
          limit_exceeded: 'Valor acima do limite permitido para esta conta de recebimento.',
          gateway_unavailable: 'Serviço de pagamento indisponível no momento. Tente novamente.',
          amount_conflict: 'Este pedido já possui um Pix com outro valor. Tente novamente em alguns minutos.',
          invalid_amount: 'Valor inválido (mínimo R$ 0,50).'
        }[x.error] || `Não foi possível gerar o Pix (${x.error}).`;
        return { ok: false, erro: m };
      }
      const pg = x.payment;
      if (!pg.copia_e_cola || !pg.id) return { ok: false, erro: 'A Open Wallet não retornou o código Pix.' };
      r = { id: String(pg.id), copia: pg.copia_e_cola, qr: await qrBase64(pg.copia_e_cola), expira: pg.expires_at ? Date.parse(pg.expires_at) : Date.now() + 600000 };
      order.taxa = calc.aplicada ? { base: calc.baseCents, taxa: calc.taxaCents, total: calc.totalCents } : null;
    } else if (modo === 'kavropay') {
      const K = require('./KavroPayAPI');
      const cob = await K.criarCobranca({ amount: Number(preco.toFixed(2)), description: descricao, externalId: `DESIGN_${order.id}_${Date.now()}`, expiresInMinutes: 10 });
      if (!cob?.pix_copy_paste || !cob?.id) return { ok: false, erro: 'A KavroPay não retornou o código Pix.' };
      r = { id: String(cob.id), copia: cob.pix_copy_paste, qr: bufB64(await K.qrBuffer(cob)), expira: cob.expires_at ? Date.parse(cob.expires_at) : Date.now() + 600000 };
    } else if (modo === 'goatpay') {
      const G = require('./GoatPayAPI');
      const cob = await G.criarCobranca({ amount: Number(preco.toFixed(2)), description: descricao, externalReference: `DESIGN_${order.id}_${Date.now()}`, expirationSeconds: 600, payerName: i.user.username });
      if (!cob?.copyPaste || !cob?.id) return { ok: false, erro: 'A GoatPay não retornou o código Pix.' };
      r = { id: String(cob.id), copia: cob.copyPaste, qr: bufB64(await G.qrBuffer(cob)), expira: cob.expiresAt ? Date.parse(cob.expiresAt) : Date.now() + 600000 };
    } else if (modo === 'evopay') {
      const E_ = require('./EvoPayAPI');
      const cob = await E_.criarCobranca({ amount: Number(preco.toFixed(2)), payerName: i.user.username, externalReference: `DESIGN_${order.id}_${Date.now()}` });
      if (!cob?.qrCodeText || !cob?.id) return { ok: false, erro: 'A EvoPay não retornou o código Pix.' };
      r = { id: String(cob.id), copia: cob.qrCodeText, qr: bufB64(await E_.qrBuffer(cob)), expira: null };
    } else if (modo === 'pixAuto') {
      const mp = await createPixPayment(i, order);
      if (!mp.ok) return { ok: false, erro: mp.erro };
      order.paymentAt = Date.now(); saveOrder(order);
      return { ok: true };
    } else return { ok: false, erro: 'Forma de pagamento não reconhecida.' };
  } catch (e) {
    console.error(`[LojaDesign] Criar pagamento (${modo}):`, e.response?.data || e.message);
    return { ok: false, erro: `Não foi possível gerar o Pix agora (${cortar(code(e.message || 'erro'), 120)}). Tente novamente.` };
  }
  order.paymentId = r.id; order.paymentMode = modo; order.pixCopyPaste = r.copia; order.pixQrBase64 = r.qr;
  order.paymentExpiresAt = r.expira || null; order.paymentAt = Date.now();
  saveOrder(order);
  return { ok: true };
}

// 'paid' | 'dead' (expirado/cancelado/recusado) | 'pending' | 'erro' (não deu para consultar agora)
async function consultarPagamento(modo, id) {
  try {
    if (modo === 'orynwallet') {
      const r = await require('../Lib/OrynWallet').consultarPix(id);
      if (!r.ok) return 'erro';
      if (r.status === 'PAID') return 'paid';
      return ['EXPIRED', 'CANCELLED', 'FAILED', 'REFUNDED'].includes(r.status) ? 'dead' : 'pending';
    }
    if (modo === 'kavropay') {
      const K = require('./KavroPayAPI');
      const tx = await K.consultarCobranca(id, { timeout: 8000, maxRetries: 1 });
      if (K.isPaid(tx)) return 'paid';
      return ['expired', 'cancelled'].includes(K.lerStatus(tx)) ? 'dead' : 'pending';
    }
    if (modo === 'goatpay') {
      const G = require('./GoatPayAPI');
      const tx = await G.consultarCobranca(id, { timeout: 8000, maxRetries: 1 });
      if (G.isPaid(tx)) return 'paid';
      return ['FAILED', 'CANCELED', 'REVERSED'].includes(G.lerStatus(tx)) ? 'dead' : 'pending';
    }
    if (modo === 'evopay') {
      const E_ = require('./EvoPayAPI');
      const tx = await E_.consultarCobranca(id, { timeout: 8000, maxRetries: 1 });
      const st = String(tx?.status || '').toUpperCase();
      if (st === E_.EvoStatus.COMPLETED) return 'paid';
      return ['CANCELED', 'EXPIRED', 'REFUNDED', 'WAITING_FOR_REFUND'].includes(st) ? 'dead' : 'pending';
    }
    if (modo === 'pixAuto') {
      const token = configuracao.get('pagamentos.MpAPI');
      if (!token) return 'erro';
      const r = await axios.get(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` }, timeout: 10000 });
      if (r.data?.status === 'approved') return 'paid';
      return ['cancelled', 'rejected', 'refunded', 'charged_back'].includes(r.data?.status) ? 'dead' : 'pending';
    }
  } catch (e) { console.error(`[LojaDesign] Consulta de pagamento (${modo}):`, e.message); }
  return 'erro';
}

function servicePanel() {
  const todos = all(servicesDB);
  const linhas = todos.slice(0, 12).map(s => {
    const status = s.active === false ? `${ico('negative')}Pausado` : `${ico('checker')}Ativo`;
    return `**${cortar(s.name, 60)}**\n> **Valor:** \`${money(s.price)}\`\n> **Categoria:** \`${code(s.category)}\`\n> **Status:** ${status}\n-# ID ${s.id}`;
  });
  if (todos.length > 12) linhas.push(`-# … e mais ${todos.length - 12} serviço(s).`);
  return tela([
    T('-# Painel > Venda de Designers > Serviços'),
    SEP(),
    T(`## ${ico('card_stamp_emoji', 'store_emoji')}Gerenciar serviços`),
    T(linhas.length ? linhas.join('\n\n') : 'Nenhum serviço cadastrado.'),
    SEP(),
    T('-# Cada serviço pode ser pausado sem apagar o histórico de pedidos.'),
    row(
      btn({ id: 'ld:addservice', label: 'Adicionar serviço', estilo: 3, emoji: ['_add_emoji', 'checker'] }),
      btn({ id: 'ld:editservice', label: 'Editar serviço', estilo: 1, emoji: ['editar', '_lapis_emoji'] }),
      btn({ id: 'ld:toggle-service', label: 'Ativar/desativar serviço', estilo: 2, emoji: ['_change_emoji'] }),
      btn({ id: 'ld:backadmin', label: 'Voltar', estilo: 2, emoji: ['_back_emoji'] })
    )
  ]);
}

function designersPanel(client) {
  const d = designersIds();
  const role = designerRoleId();
  const nome = id => client?.users?.cache?.get(id)?.username || id;
  return tela([
    T('-# Painel > Venda de Designers > Designers'),
    SEP(),
    T(`## ${ico('_staff_emoji', 'ticketpanel')}Designers`),
    T([
      `${ico('_staff_emoji', 'ticketpanel')}**Cargo dos designers**\n${role ? `> <@&${role}>\n> Quem tem esse cargo pode assumir pedidos e é marcado quando um pedido fica aguardando design.` : '> `Não definido`'}`,
      `${ico('_people_emoji')}**Designers avulsos** (${d.length})\n${d.length ? d.map(id => `> <@${id}>`).join('\n') : '> Nenhum designer avulso.'}`
    ].join('\n\n')),
    SEP(),
    roleSelect('ld:sel:role', 'Escolha o cargo dos designers (pesquise pelo nome)'),
    userSelect('ld:sel:adddesigner', 'Adicionar designer avulso (pesquise por nome)', 5),
    d.length ? select('ld:sel:rmdesigner', 'Remover designer avulso', d.map(id => ({ label: nome(id), value: id, emoji: eAuto("perfil") }))) : null,
    row(
      role ? btn({ id: 'ld:clearrole', label: 'Limpar cargo', estilo: 4, emoji: ['_trash_emoji'] }) : null,
      btn({ id: 'ld:backadmin', label: 'Voltar', estilo: 2, emoji: ['_back_emoji'] })
    ),
    T('-# Somente designers (cargo ou avulsos) e administradores podem assumir pedidos pagos.')
  ]);
}

const DESC_PADRAO = 'Contrate serviços de design direto pelo Discord e acompanhe o pedido até a entrega.\n\n> **1.** Clique em Comprar e escolha o serviço\n> **2.** Responda o briefing e envie a referência\n> **3.** Pague via Pix\n> **4.** Aprove a prévia e receba os arquivos finais';

function painelPublicoCfg() {
  const c = panelCfg();
  const pub = settingsDB.get('publicPanel') || {};
  const publicado = pub.channelId && pub.channelId === c.channelId;
  return tela([
    T('-# Painel > Venda de Designers > Painel público'),
    SEP(),
    T(`## ${ico('_folder_emoji')}Painel público`),
    T('Escolha o canal e personalize o texto que aparece no painel de vendas. Se a descrição ficar vazia, o bot usa um texto padrão.'),
    SEP(),
    T([
      `> **Canal:** ${c.channelId ? `<#${c.channelId}>` : '`Não definido`'}`,
      `> **Título:** \`${code(cortar(c.title || 'Venda de Designers', 80))}\``,
      `> **Descrição:** \`${c.description?.trim() ? 'Personalizada' : 'Padrão'}\``,
      `> **Banner:** ${urlOk(c.banner) ? '`Definido`' : '`Nenhum`'}`,
      `> **Cor:** \`${hexOk(c.color) ? hexNorm(c.color) : 'Cor principal do bot'}\``,
      `> **Botão:** \`${code(c.buttonLabel || 'Comprar')}\``,
      `> **Situação:** ${publicado ? 'Publicado' : '`Ainda não publicado neste canal`'}`
    ].join('\n')),
    SEP(),
    channelSelect('ld:sel:panelchannel', 'Escolha o canal do painel de vendas (pesquise pelo nome)'),
    row(
      btn({ id: 'ld:paneltext', label: 'Editar texto', estilo: 2, emoji: ['_lapis_emoji'] }),
      btn({ id: 'ld:publishpanel', label: publicado ? 'Atualizar painel' : 'Publicar painel', estilo: 3, emoji: ['_folder_emoji'], disabled: !c.channelId }),
      btn({ id: 'ld:backadmin', label: 'Voltar', estilo: 2, emoji: ['_back_emoji'] })
    )
  ]);
}

// ───────────────────────────── logs e evento de compra ─────────────────────────────
// Os canais são escolhidos em selects nativos do Discord (com busca por nome).

// ───────────────────────────── painel de cupons (admin) + modais ─────────────────────────────

function painelCupons(nota) {
  const lista = cuponsDesign();
  const blocos = lista.map(c => {
    const validade = c.expiraEm ? (cupomExpirado(c) ? '`Expirado`' : `<t:${Math.floor(c.expiraEm / 1000)}:R>`) : '`Nunca expira`';
    return `**${cortar(code(c.nome), 40)}** · \`${pctTxt(c.pct)}%\`\n> **Validade:** ${validade}\n> **Usos:** \`${c.usos || 0}${c.limite ? `/${c.limite}` : ''}\`\n> **Cargo:** ${c.cargo ? `<@&${c.cargo}>` : '`Qualquer pessoa`'}`;
  });
  return tela([
    T('-# Painel > Venda de Designers > Cupons'),
    SEP(),
    T(`## ${ico('dinheiro', '_money_emoji')}Cupons de desconto`),
    T('O cliente aplica o cupom na etapa de pagamento do pedido. O desconto é em porcentagem sobre o total dos serviços.'),
    SEP(),
    nota ? T(`${ico('information_emoji')}${nota}`) : null,
    T(blocos.length ? blocos.join('\n\n') : '`Nenhum cupom criado ainda.`'),
    SEP(),
    lista.length ? select('ld:sel:cupomdel', 'Excluir um cupom', lista.map(c => ({ label: c.nome, value: c.nome, description: `${pctTxt(c.pct)}% · ${c.expiraEm ? (cupomExpirado(c) ? 'expirado' : 'com validade') : 'sem validade'}` }))) : null,
    row(
      btn({ id: 'ld:cupomadd', label: 'Criar cupom', estilo: 3, emoji: ['_add_emoji', 'checker'] }),
      btn({ id: 'ld:backadmin', label: 'Voltar', estilo: 2, emoji: ['_back_emoji'] })
    )
  ]);
}

function cupomAddModal() {
  const campo = (id, label, style, required, max, placeholder) => new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required).setMaxLength(max).setPlaceholder(placeholder)
  );
  return new ModalBuilder().setCustomId('ld:modal:cupomadd').setTitle('Criar cupom de desconto').addComponents(
    campo('nome', 'Nome do cupom (sem espaços)', TextInputStyle.Short, true, 32, 'Ex.: DESIGN10'),
    campo('pct', 'Desconto em % (ex.: 10)', TextInputStyle.Short, true, 6, '10'),
    campo('dias', 'Validade em dias (0 = nunca expira)', TextInputStyle.Short, true, 4, '0'),
    campo('limite', 'Limite de usos (vazio = ilimitado)', TextInputStyle.Short, false, 6, 'Ex.: 50'),
    campo('cargo', 'ID do cargo exigido (opcional)', TextInputStyle.Short, false, 22, 'Deixe vazio para qualquer pessoa')
  );
}

function cupomUseModal(order) {
  return new ModalBuilder().setCustomId(`ld:modal:cupomuse:${order.id}`).setTitle('Cupom de desconto').addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('codigo').setLabel('Código do cupom').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(32).setPlaceholder('Digite o cupom')
    )
  );
}

function painelLogs() {
  const l = logsCfg();
  const ev = configEvento(eventoSalvo());
  return tela([
    T('-# Painel > Venda de Designers > Logs e eventos'),
    SEP(),
    T(`## ${ico('logss', 'information_emoji')}Logs e evento de compra`),
    T('Defina o canal de log para a administração e o canal do evento público de compra. Nos menus, digite para pesquisar o canal pelo nome.'),
    SEP(),
    T([
      `> **Log de admin:** ${l.adminChannel ? `<#${l.adminChannel}>` : '`Não definido`'}`,
      `> **Evento de compra:** ${l.eventChannel ? `<#${l.eventChannel}>` : '`Não definido`'}`,
      `> **Evento:** ${ev.ativo ? '`Ativado`' : '`Desativado`'} · Estilo: \`${ESTILOS_EVENTO[ev.estilo].nome}\``
    ].join('\n')),
    SEP(),
    T(`**Canal de log de admin**\n-# Recebe cada etapa do pedido: aberto, pago, assumido, prévia, finalizado e fechado.`),
    channelSelect('ld:sel:logadmin', 'Canal de log de admin (pesquise pelo nome)'),
    T(`**Canal do evento de compra**\n-# Anúncio público quando um pedido de design é pago.`),
    channelSelect('ld:sel:evtcanal', 'Canal do evento de compra (pesquise pelo nome)'),
    row(
      btn({ id: 'ld:evento', label: 'Personalizar evento', estilo: 1, emoji: ['neworder_emoji', '_cart_emoji'] }),
      btn({ id: 'ld:logclear', label: 'Limpar canais', estilo: 4, emoji: ['_trash_emoji'] }),
      btn({ id: 'ld:backadmin', label: 'Voltar', estilo: 2, emoji: ['_back_emoji'] })
    )
  ]);
}

function painelEvento(nota) {
  const ev = configEvento(eventoSalvo());
  const canal = logsCfg().eventChannel;
  const estiloSelect = row({
    type: 3, custom_id: 'ld:sel:evtestilo', placeholder: 'Escolher estilo do anúncio',
    options: Object.entries(ESTILOS_EVENTO).map(([k, v]) => ({
      label: v.nome, value: k, description: v.descricao, ...(ev.estilo === k ? { default: true } : {})
    }))
  });
  return tela([
    T('-# Painel > Venda de Designers > Logs e eventos > Evento de compra'),
    SEP(),
    T(`## ${ico('neworder_emoji', '_cart_emoji')}Evento de compra`),
    T('Escolha como o anúncio de "pedido de design pago" aparece no canal público e personalize tudo: título, mensagem, rodapé, cor, imagem e botão.'),
    SEP(),
    T([
      `> **Status:** ${ev.ativo ? '`Ativado`' : '`Desativado`'}`,
      `> **Canal:** ${canal ? `<#${canal}>` : '`Não definido (escolha em Logs e eventos)`'}`,
      `> **Estilo atual:** \`${ESTILOS_EVENTO[ev.estilo].nome}\``,
      `> **Título:** \`${code(cortar(ev.titulo, 60))}\``,
      `> **Rodapé:** ${ev.rodape ? `\`${code(cortar(ev.rodape, 60))}\`` : '`Sem rodapé`'}`,
      `> **Cor:** \`${hexOk(ev.cor) ? hexNorm(ev.cor) : 'Padrão'}\``,
      `> **Imagem de fundo:** ${urlOk(ev.imagem) ? '`Definida`' : '`Padrão`'}`,
      `> **Botão:** ${String(ev.botao || '').trim() ? `\`${code(cortar(ev.botao, 40))}\`` : '`Sem botão`'}`
    ].join('\n')),
    SEP(),
    T(`**Mensagem atual**${ev.estilo === 'so_foto' ? '\n-# Neste estilo só a imagem é enviada, a mensagem não aparece.' : ''}\n\`\`\`${code(cortar(ev.mensagem, 600))}\`\`\``),
    T(`-# Variáveis disponíveis (título, mensagem e rodapé):\n${VARIAVEIS_EVENTO.join('\n')}`),
    SEP(),
    estiloSelect,
    row(
      btn({ id: 'ld:evtmsg', label: 'Editar mensagem', estilo: 2, emoji: ['_lapis_emoji'] }),
      btn({ id: 'ld:evtvis', label: 'Imagem, cor e botão', estilo: 2, emoji: ['_pincel_emoji', 'photo_emoji'] }),
      btn({ id: 'ld:evttest', label: 'Enviar teste', estilo: 3, emoji: ['checker'] })
    ),
    row(
      btn({ id: 'ld:evttoggle', label: ev.ativo ? 'Desativar evento' : 'Ativar evento', estilo: ev.ativo ? 4 : 3, emoji: [ev.ativo ? 'desligado' : 'ligado'] }),
      btn({ id: 'ld:logs', label: 'Voltar', estilo: 2, emoji: ['_back_emoji'] })
    ),
    nota ? T(nota) : null
  ]);
}

function eventoModalCampo(id, label, estilo, max, valor, opts = {}) {
  const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(estilo).setRequired(opts.obrigatorio !== false).setMaxLength(max);
  if (opts.placeholder) t.setPlaceholder(opts.placeholder);
  if (valor) t.setValue(String(valor).slice(0, max));
  return new ActionRowBuilder().addComponents(t);
}

function eventoMsgModal() {
  const ev = configEvento(eventoSalvo());
  return new ModalBuilder().setCustomId('ld:modal:evtmsg').setTitle('Mensagem do evento de compra').addComponents(
    eventoModalCampo('titulo', 'Título', TextInputStyle.Short, 100, ev.titulo),
    eventoModalCampo('mensagem', 'Mensagem (use as variáveis do painel)', TextInputStyle.Paragraph, 1000, ev.mensagem),
    eventoModalCampo('rodape', 'Rodapé (vazio = sem rodapé)', TextInputStyle.Short, 150, ev.rodape, { obrigatorio: false })
  );
}

function eventoVisModal() {
  const ev = configEvento(eventoSalvo());
  return new ModalBuilder().setCustomId('ld:modal:evtvis').setTitle('Imagem, cor e botão').addComponents(
    eventoModalCampo('cor', 'Cor em hexadecimal (vazio = padrão)', TextInputStyle.Short, 7, ev.cor, { obrigatorio: false, placeholder: '#7464ff' }),
    eventoModalCampo('imagem', 'Imagem de fundo (link, vazio = padrão)', TextInputStyle.Short, 500, ev.imagem, { obrigatorio: false, placeholder: 'https://...' }),
    eventoModalCampo('botao', 'Texto do botão (vazio = sem botão)', TextInputStyle.Short, 40, ev.botao, { obrigatorio: false })
  );
}

function relatorio() {
  const orders = orderList();
  const paid = orders.filter(o => ETAPAS.includes(o.status));
  const soma = l => l.reduce((n, o) => n + Number(o.price || 0), 0);
  const inicio = new Date(); inicio.setDate(1); inicio.setHours(0, 0, 0, 0);
  const mes = paid.filter(o => (o.paidAt || 0) >= inicio.getTime());
  const cfg = comissao();
  const porDesigner = {};
  mes.filter(o => o.status === 'Finalizado').forEach(o => {
    const k = o.designerId || 'Sem designer';
    porDesigner[k] = (porDesigner[k] || 0) + Number(o.price || 0) * Number(cfg.designer || 70) / 100;
  });
  const modos = [...new Set(mes.map(o => o.paymentMode).filter(Boolean))];
  const linhasPg = modos.length ? modos.map(m => `> **${nomePagamento(m)}:** \`${money(soma(mes.filter(o => o.paymentMode === m)))}\``).join('\n') : '> Nenhuma venda neste mês.';
  const linhasCom = Object.entries(porDesigner).map(([uid, v]) => `> ${uid === 'Sem designer' ? uid : `<@${uid}>`}: \`${money(v)}\``).join('\n');
  return tela([
    T('-# Painel > Venda de Designers > Relatórios'),
    SEP(),
    T(`## ${ico('information_emoji')}Relatório financeiro`),
    T([
      `${ico('dinheiro', '_money_emoji')}**Faturamento**\n> **Total registrado:** \`${money(soma(paid))}\`\n> **Neste mês:** \`${money(soma(mes))}\``,
      `${ico('pix_stamp_emoji')}**Por forma de pagamento (mês)**\n${linhasPg}`,
      `${ico('_staff_emoji', 'ticketpanel')}**Comissões de designers (pedidos finalizados no mês)**\n${linhasCom || '> Nenhuma comissão registrada.'}`
    ].join('\n\n')),
    SEP(),
    T(`-# Comissão atual: estúdio ${cfg.studio}% · designer ${cfg.designer}%`),
    row(
      btn({ id: 'ld:commission', label: 'Configurar comissão', estilo: 2, emoji: ['dinheiro', '_money_emoji'] }),
      btn({ id: 'ld:backadmin', label: 'Voltar', estilo: 2, emoji: ['_back_emoji'] })
    )
  ]);
}

// Sem argumento: modal de adicionar. Com um serviço: modal de editar, já preenchido.
function serviceModal(existente) {
  const editando = !!existente;
  const m = new ModalBuilder()
    .setCustomId(editando ? `ld:modal:editservice:${existente.id}` : 'ld:modal:addservice')
    .setTitle(editando ? 'Editar serviço' : 'Adicionar serviço');
  const campo = (id, label, estilo, req, max, valor, placeholder) => {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(estilo).setRequired(req).setMaxLength(max);
    if (placeholder) t.setPlaceholder(placeholder);
    if (editando && valor !== undefined && valor !== null && String(valor) !== '') t.setValue(String(valor).slice(0, max));
    return new ActionRowBuilder().addComponents(t);
  };
  m.addComponents(
    campo('name', 'Nome do serviço', TextInputStyle.Short, true, 80, existente?.name),
    campo('price', 'Preço em reais (ex.: 7,00)', TextInputStyle.Short, true, 12, editando ? Number(existente.price || 0).toFixed(2).replace('.', ',') : ''),
    campo('category', 'Categoria', TextInputStyle.Short, true, 50, existente?.category, 'Design, Thumbnail, Identidade visual...'),
    campo('description', 'Descrição do serviço', TextInputStyle.Paragraph, false, 800, existente?.description)
  );
  return m;
}

function panelTextModal() {
  const c = panelCfg();
  const campo = (id, label, estilo, max, valor, ph) => {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(estilo).setRequired(false).setMaxLength(max);
    if (ph) t.setPlaceholder(ph);
    if (valor) t.setValue(String(valor).slice(0, max));
    return new ActionRowBuilder().addComponents(t);
  };
  return new ModalBuilder().setCustomId('ld:modal:paneltext').setTitle('Texto do painel público').addComponents(
    campo('title', 'Título', TextInputStyle.Short, 80, c.title, 'Venda de Designers'),
    campo('description', 'Descrição (vazio = texto padrão)', TextInputStyle.Paragraph, 1500, c.description),
    campo('banner', 'Link do banner (opcional)', TextInputStyle.Short, 300, c.banner, 'https://...'),
    campo('color', 'Cor em hexadecimal (opcional)', TextInputStyle.Short, 7, c.color, '#7464ff'),
    campo('button', 'Texto do botão de compra', TextInputStyle.Short, 30, c.buttonLabel, 'Comprar')
  );
}

// ───────────────────────────── painel público (canal de vendas) ─────────────────────────────

function publicSalesPanel(guildName) {
  const c = panelCfg();
  const titulo = c.title?.trim() || 'Venda de Designers';
  const desc = c.description?.trim() || DESC_PADRAO;
  const corPainel = hexOk(c.color) ? hexNorm(c.color) : cor();
  return tela([
    T(`## ${ico('_lapis_emoji', 'card_stamp_emoji', 'store_emoji')}${cortar(titulo, 80)}`),
    T(cortar(desc, 1800)),
    urlOk(c.banner) ? SEP() : null,
    urlOk(c.banner) ? { type: 12, items: [{ media: { url: c.banner.trim() }, spoiler: false }] } : null,
    SEP(),
    row(btn({ id: 'ld:open-shop', label: c.buttonLabel?.trim() || 'Comprar', estilo: 3, emoji: ['_cart_emoji', 'store_emoji'] })),
    T(`-# ${guildName || 'Venda de Designers'}`)
  ], corPainel);
}

// ───────────────────────────── etapas do cliente (dentro do tópico) ─────────────────────────────

function etapaServico(o, cat) {
  const todos = serviceList();
  const porCategoria = !cat && todos.length > 25;
  const grupo = cat ? todos.filter(s => s.category === cat) : todos;
  const itens = carrinhoItens(o);
  const total = totalItens(itens);
  const marcados = new Set(itens.map(s => s.id));
  const cats = [...new Set(todos.map(s => s.category))];
  const vitrine = grupo.slice(0, 8).map(s => `**${cortar(s.name, 60)}** — \`${money(s.price)}\`${s.description ? `\n> ${cortar(s.description, 110)}` : ''}`);
  if (grupo.length > 8) vitrine.push(`-# … e mais ${grupo.length - 8} serviço(s) no menu abaixo.`);
  const carrinho = itens.length
    ? `${ico('_cart_emoji', 'store_emoji')}**Seu carrinho** (${itens.length})\n${linhasItens(itens)}\n\n${ico('dinheiro', '_money_emoji')}**Total:** \`${money(total)}\``
    : `${ico('_cart_emoji', 'store_emoji')}**Seu carrinho**\n> Nenhum serviço selecionado ainda.`;
  return tela([
    T(`-# Pedido > Etapa 1 de 4 > ${cat ? cortar(cat, 50) : 'Serviços'}  ${barraEtapa(1)}`),
    SEP(),
    T(`## ${ico('card_stamp_emoji', 'store_emoji')}${cat ? cortar(cat, 80) : 'Escolha os serviços'}`),
    T(porCategoria
      ? 'Escolha uma categoria para ver os serviços. Você pode combinar serviços de categorias diferentes no mesmo pedido.'
      : (vitrine.join('\n\n') || 'Nenhum serviço disponível nesta categoria.')),
    SEP(),
    T(carrinho),
    SEP(),
    porCategoria
      ? select(`ld:cat:${o.id}`, 'Escolha a categoria', cats.map(c => ({ label: c, value: c, description: `${todos.filter(s => s.category === c).length} serviço(s)` })))
      : (grupo.length ? multiSelect(`ld:svc:${o.id}`, 'Marque um ou mais serviços', grupo.map(s => ({ label: s.name, value: s.id, description: `${money(s.price)} · ${s.category}` })), marcados) : null),
    row(
      cat ? btn({ id: `ld:catback:${o.id}`, label: 'Voltar', estilo: 2, emoji: ['_back_emoji'] }) : null,
      btn({ id: `ld:cont:${o.id}`, label: itens.length ? `Continuar · ${money(total)}` : 'Continuar', estilo: 3, emoji: ['_confirm_emoji', 'checker'], disabled: !itens.length }),
      btn({ id: `ld:limpar:${o.id}`, label: 'Limpar', estilo: 2, emoji: ['_clean_emoji', '_trash_emoji'], disabled: !itens.length })
    ),
    T('-# Marque os serviços e feche o menu para atualizar o total. Somente quem abriu o pedido pode usar estas opções.')
  ]);
}

function briefingModal(o) {
  const campo = (id, label, estilo, req, max, ph) => {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(estilo).setRequired(req).setMaxLength(max);
    if (ph) t.setPlaceholder(ph);
    return new ActionRowBuilder().addComponents(t);
  };
  return new ModalBuilder().setCustomId(`ld:modal:briefing:${o.id}`).setTitle('Briefing do pedido').addComponents(
    campo('project', 'Nome do projeto', TextInputStyle.Short, true, 100),
    campo('colors', 'Cores que você quer', TextInputStyle.Short, false, 150, 'Ex.: roxo e preto, tons escuros...'),
    campo('diff', 'Diferenciais e detalhes do pedido', TextInputStyle.Paragraph, false, 1000, 'O que torna o projeto único? Estilo, textos, público...')
  );
}

function etapaReferencia(o) {
  return tela([
    T(`-# Pedido > Etapa 3 de 4 > Referência  ${barraEtapa(3)}`),
    SEP(),
    T(`## ${ico('_search_emoji', 'lupa')}Imagem de referência`),
    T(`Briefing salvo para o projeto **${cortar(code(o.brief?.project || ''), 80)}**.\n\n> **Tem uma referência?** Envie a imagem aqui neste tópico (até 10 imagens na mesma mensagem).\n> **Não tem?** Clique em **Não tenho referência**.`),
    SEP(),
    row(btn({ id: `ld:noref:${o.id}`, label: 'Não tenho referência', estilo: 2, emoji: ['negative'] })),
    T('-# O bot continua automaticamente assim que a imagem for enviada.')
  ]);
}

function etapaPagamento(o, nota) {
  const options = existingPaymentMethods();
  return tela([
    T(`-# Pedido > Etapa 4 de 4 > Pagamento  ${barraEtapa(4)}`),
    SEP(),
    T(`## ${ico('_cart_emoji', 'store_emoji')}Resumo do pedido`),
    T([
      itensPedido(o).length > 1
        ? `${ico('card_stamp_emoji', 'store_emoji')}**Serviços (${itensPedido(o).length})**\n${linhasItens(itensPedido(o))}`
        : `${ico('card_stamp_emoji', 'store_emoji')}**Serviço**\n\`${code(o.serviceName)}\``,
      itensPedido(o).length > 1 ? null : `${ico('_folder_emoji')}**Categoria**\n\`${code(o.category)}\``,
      o.cupom && o.desconto ? `${ico('dinheiro', '_money_emoji')}**Subtotal**\n\`${money(o.precoOriginal)}\`\n> **Cupom \`${code(o.cupom)}\`:** \`-${pctTxt(o.desconto.pct)}%\` (\`-${money(o.desconto.valor)}\`)` : null,
      `${ico('dinheiro', '_money_emoji')}**${itensPedido(o).length > 1 || o.cupom ? 'Total a pagar' : 'Valor'}**\n\`${money(o.price)}\``,
      `${ico('_search_emoji', 'lupa')}**Referência**\n${o.referencias?.length ? `\`${o.referencias.length}\` imagem(ns) enviada(s)` : '`Sem referência`'}`
    ].filter(Boolean).join('\n\n')),
    SEP(),
    T(`${ico('_lapis_emoji', 'information_emoji')}**Briefing**\n${quote(cortar(o.briefing || 'Não informado', 1200))}`),
    SEP(),
    nota ? T(`${ico('negative')}${nota}`) : null,
    podeMexerCupom(o) && (o.cupom || cuponsAtivos().length)
      ? row(o.cupom
        ? btn({ id: `ld:cupomrm:${o.id}`, label: 'Remover cupom', estilo: 2, emoji: ['_trash_emoji'] })
        : btn({ id: `ld:cupom:${o.id}`, label: 'Usar cupom', estilo: 1, emoji: ['dinheiro', '_money_emoji'] }))
      : null,
    options.length
      ? select(`ld:pay:${o.id}`, 'Escolha a forma de pagamento', options)
      : T(`${ico('negative')}Nenhuma forma de pagamento ativa. Avise a administração.`),
    T('-# Depois do pagamento, o pedido entra na fila e o cargo de design é avisado.')
  ]);
}

// ───────────────────────────── abrir pedido (botão Comprar) ─────────────────────────────

async function abrirPedido(i, client, opcoes = {}) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  let canal = i.channel;
  if (opcoes.doPortfolio) {
    // Vindo do portfólio: o tópico do pedido é criado no canal do painel público (se existir); senão, no canal atual.
    const pid = (settingsDB.get('publicPanel') || {}).channelId;
    if (pid) {
      const cp = i.guild?.channels?.cache?.get(pid) || await i.guild?.channels?.fetch(pid).catch(() => null);
      if (cp?.threads && !cp.isThread?.()) canal = cp;
    }
  }
  if (!canal?.threads || canal.isThread?.()) return i.editReply(msg(opcoes.doPortfolio ? 'Não consegui abrir o pedido neste canal. Fale com a equipe do estúdio.' : 'Use o botão no canal do painel de vendas.', 'erro'));
  if (!serviceList().length) return i.editReply(msg('Ainda não há serviços disponíveis. Entre em contato com a administração.', 'erro'));
  if (!designerRoleId() && !designersIds().length) return i.editReply(msg('A loja ainda não tem designers configurados. Avise a administração.', 'erro'));
  if (!existingPaymentMethods().length) return i.editReply(semPagamentoMsg(i));

  // Já tem um pedido aberto? Leva para ele em vez de abrir outro.
  for (const o of orderList().filter(x => x.userId === i.user.id && x.guildId === i.guildId && x.threadId && !ENCERRADOS.includes(x.status))) {
    const t = await client.channels.fetch(o.threadId).catch(() => null);
    if (t) {
      return i.editReply(tela([
        T(`${ico('negative')}Você já tem um pedido em andamento.`),
        row(btn({ label: 'Ir para o pedido', url: `https://discord.com/channels/${i.guildId}/${t.id}` }))
      ], corErro()));
    }
    o.status = 'Cancelado'; saveOrder(o);
  }

  const idOrder = `OA-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  let thread;
  try {
    const base = { name: `pedido・${slug(i.user.username)}`, type: ChannelType.PrivateThread, invitable: false, reason: `Pedido ${idOrder}` };
    thread = await canal.threads.create({ ...base, autoArchiveDuration: 10080 }).catch(() => canal.threads.create(base));
    await thread.members.add(i.user.id);
  } catch (e) {
    console.error('[LojaDesign] Criar tópico:', e.message);
    if (thread) thread.delete().catch(() => {});
    return i.editReply(msg('Não consegui criar o tópico privado. O bot precisa das permissões Criar Tópicos Privados, Enviar Mensagens em Tópicos e Gerenciar Tópicos neste canal.', 'erro'));
  }

  const order = {
    id: idOrder, userId: i.user.id, userName: i.user.username, guildId: i.guildId, channelId: canal.id,
    threadId: thread.id, ticketId: thread.id, status: 'Configurando', step: 'servico', carrinho: [], createdAt: Date.now(), lastActivityAt: Date.now()
  };
  saveOrder(order);
  settingsDB.set(`threads.${thread.id}`, order.id);

  try {
    const card = await thread.send(cardPedido(order, i.user));
    const etapa = await thread.send(etapaServico(order));
    order.cardMsgId = card.id; order.stepMsgId = etapa.id; saveOrder(order);
  } catch (e) {
    console.error('[LojaDesign] Enviar etapas no tópico:', e.message);
    settingsDB.delete(`threads.${thread.id}`); ordersDB.delete(order.id);
    thread.delete().catch(() => {});
    return i.editReply(msg('Não consegui enviar as mensagens do pedido no tópico. Confira as permissões do bot e tente de novo.', 'erro'));
  }

  logAdmin(client, 'Pedido aberto', order);

  // Mesmo formato da resposta de "Ticket criado": texto em content + botão de link (sem container).
  return i.editReply({
    content: `${ico('checker')}Pedido criado! Continue por lá.`,
    components: [row(btn({ label: 'Ir para o pedido', url: `https://discord.com/channels/${i.guildId}/${thread.id}` }))]
  });
}

// ───────────────────────────── pagamentos ─────────────────────────────

// Mesmo payload que os produtos normais usam (DentroCarrinho/SaldoSystem): o Mercado Pago recusava o Pix do design
// por causa do e-mail "@discord.invalid" e da falta de identificação/endereço do pagador.
// Retorna { ok: true } ou { ok: false, erro } com o motivo devolvido pelo Mercado Pago.
async function createPixPayment(i, order) {
  const token = String(configuracao.get('pagamentos.MpAPI') || '').trim();
  if (!token) return { ok: false, erro: 'O token do Mercado Pago não está configurado.' };
  try {
    const exp = new Date(Date.now() + 30 * 60 * 1000); // mínimo aceito pelo MP = 30 min
    const expStr = new Date(exp.getTime() - 3 * 60 * 60 * 1000).toISOString().replace('Z', '-03:00');
    const response = await axios.post('https://api.mercadopago.com/v1/payments', {
      transaction_amount: Number(Number(order.price).toFixed(2)),
      description: `Pedido ${order.id} - ${order.serviceName}`.slice(0, 250),
      date_of_expiration: expStr,
      payment_method_id: 'pix',
      external_reference: `DESIGN_${order.id}`,
      payer: {
        email: `${i.user.id}@discord-user.com`,
        first_name: 'Victor Andre',
        last_name: 'Ricardo Almeida',
        identification: { type: 'CPF', number: '15084299872' },
        address: { zip_code: '86063190', street_name: 'Rua Jacomo Piccinin', street_number: '971', neighborhood: 'Pinheiros', city: 'Londrina', federal_unit: 'PR' }
      }
    }, {
      // Chave nova a cada tentativa: com order.id fixo, trocar de forma de pagamento e voltar devolvia o Pix antigo/cancelado.
      headers: { Authorization: `Bearer ${token}`, 'X-Idempotency-Key': require('crypto').randomUUID(), 'Content-Type': 'application/json' },
      timeout: 20000
    });
    const td = response.data?.point_of_interaction?.transaction_data;
    if (!td?.qr_code || !response.data?.id) return { ok: false, erro: 'O Mercado Pago não retornou o código Pix.' };
    order.paymentId = String(response.data.id); order.paymentMode = 'pixAuto'; order.taxa = null; order.paymentExpiresAt = exp.getTime();
    order.pixCopyPaste = td.qr_code || '';
    order.pixQrBase64 = td.qr_code_base64 || '';
    saveOrder(order);
    return { ok: true };
  } catch (e) {
    const d = e.response?.data;
    console.error('[LojaDesign] Mercado Pago:', d || e.message);
    const motivo = d?.cause?.[0]?.description || d?.message || e.message || 'erro desconhecido';
    return { ok: false, erro: `Mercado Pago recusou o Pix: ${cortar(String(motivo), 140)}` };
  }
}

function pixManualTela(order, pix) {
  return tela([
    T('-# Pedido > Pagamento'),
    SEP(),
    T(`## ${ico('pix_stamp_emoji')}Pagamento via Pix manual`),
    T([
      `${ico('information_emoji')}**Pedido**\n\`${order.id}\``,
      itensPedido(order).length > 1
        ? `${ico('card_stamp_emoji', 'store_emoji')}**Serviços (${itensPedido(order).length})**\n${linhasItens(itensPedido(order))}`
        : `${ico('card_stamp_emoji', 'store_emoji')}**Serviço**\n\`${code(order.serviceName)}\``,
      `${ico('dinheiro', '_money_emoji')}**${itensPedido(order).length > 1 ? 'Total' : 'Valor'}**\n\`${money(order.price)}\``
    ].join('\n\n')),
    SEP(),
    T(`${ico('codigocopia')}**Chave Pix**\n\`\`\`${pix.key || 'Não configurada'}\`\`\`\n${pix.beneficiary ? `> **Beneficiário:** ${pix.beneficiary}\n` : ''}${pix.city ? `> **Cidade:** ${pix.city}` : ''}`),
    SEP(),
    T('-# Após pagar, clique em “Já paguei” para solicitar a validação manual.'),
    row(btn({ id: `ld:proof:${order.id}`, label: 'Já paguei', estilo: 3, emoji: ['checker'] }))
  ]);
}

function pixAutoTela(user, order, semQR = false) {
  const tem = !!order.pixQrBase64 && !semQR;
  const fmt = c => money(c / 100);
  const valores = order.taxa
    ? `${ico('dinheiro', '_money_emoji')}**Valor:** \`${fmt(order.taxa.base)}\`\n> **Taxa ${nomePagamento(order.paymentMode)}:** \`${fmt(order.taxa.taxa)}\`\n> **Total a pagar:** \`${fmt(order.taxa.total)}\``
    : `${ico('dinheiro', '_money_emoji')}**Valor:** \`${money(order.price)}\``;
  const expira = order.paymentExpiresAt ? `\n${ico('time_emoji', 'information_emoji')}**Expira:** <t:${Math.floor(order.paymentExpiresAt / 1000)}:R>` : '';
  const p = tela([
    secao(`**${code(user.username)}**\n## ${ico('pix_stamp_emoji')}Pagamento via PIX criado`, user.displayAvatarURL?.({ extension: 'png', size: 128 })),
    SEP(),
    T(`${ico('information_emoji')}**Pedido:** \`${order.id}\`\n${ico('card_stamp_emoji', 'store_emoji')}**Serviço${itensPedido(order).length > 1 ? 's' : ''}:** ${resumoServicos(order)}\n${valores}${expira}`),
    tem ? SEP() : null,
    tem ? { type: 12, items: [{ media: { url: 'attachment://payment.png' }, spoiler: false }] } : null,
    SEP(),
    T(`${ico('codigocopia')}**Código copia e cola**\n\`\`\`${order.pixCopyPaste || 'Código indisponível'}\`\`\``),
    row(
      btn({ id: `ld:copy:${order.id}`, label: 'Copiar código', estilo: 2, emoji: ['codigocopia'] }),
      btn({ id: `ld:repay:${order.id}`, label: 'Trocar forma de pagamento', estilo: 2, emoji: ['_change_emoji'] })
    ),
    T('-# O bot verifica a confirmação do pagamento automaticamente.')
  ]);
  if (tem) p.files = [new AttachmentBuilder(Buffer.from(order.pixQrBase64, 'base64'), { name: 'payment.png' })];
  return p;
}

// Apaga a mensagem de pagamento (container com a chave Pix ou o QR Code) do tópico.
async function apagarMensagemPagamento(thread, order) {
  if (!order.stepMsgId) return;
  const m = await thread.messages.fetch(order.stepMsgId).catch(() => null);
  if (m) await m.delete().catch(e => console.error('[LojaDesign] apagar container de pagamento:', e.message));
  order.stepMsgId = null; saveOrder(order);
}

// Tira do tópico todos os designers (cargo de design e avulsos), menos quem assumiu, o cliente, o dono e o bot.
async function removerOutrosDesigners(client, thread, order, manterId) {
  const removidos = [];
  try {
    const membros = (await thread.members.fetch().catch(() => null)) || thread.members.cache;
    const cargo = designerRoleId();
    const avulsos = new Set(designersIds());
    const protegidos = new Set([order.userId, manterId, client.user.id, String(config.owner || '')].filter(Boolean));
    for (const uid of membros.keys()) {
      if (protegidos.has(uid)) continue;
      let designer = avulsos.has(uid);
      if (!designer && cargo) {
        const gm = await thread.guild.members.fetch(uid).catch(() => null);
        designer = !!gm?.roles?.cache?.has(cargo);
      }
      if (!designer) continue;
      const ok = await thread.members.remove(uid, 'Pedido assumido por outro designer').then(() => true).catch(() => false);
      if (ok) removidos.push(uid);
    }
  } catch (e) { console.error('[LojaDesign] remover outros designers:', e.message); }
  return removidos;
}

// Marca o cargo de design (e designers avulsos) no tópico.
function alvoFila() {
  const r = designerRoleId();
  return [r ? `<@&${r}>` : '', ...designersIds().map(id => `<@${id}>`)].filter(Boolean).join(' ');
}

// Pedido pago: tópico vira "aguardando-design", card é atualizado e o cargo de design é marcado.
async function colocarEmFila(client, order, { avisarAdmin = true } = {}) {
  contarUsoCupom(order);
  order.step = 'fila'; saveOrder(order);
  dispararEventoCompra(client, order);
  logAdmin(client, 'Pedido pago', order, 'ok');
  const thread = await fetchThread(client, order);
  const linhas = `> **Pedido:** \`${order.id}\`\n> **Serviço:** \`${code(order.serviceName)}\`\n> **Valor:** \`${money(order.price)}\`\n> **Cliente:** <@${order.userId}>`;

  if (avisarAdmin && config.owner) {
    await dm(client, config.owner, tela([T(`## ${ico('checker')}Pedido pago`), T(`${linhas}\n\nO pedido entrou na fila de produção.`)], corSucesso()));
  }

  if (thread?.isThread?.()) {
    // O container com a chave Pix / QR Code não serve mais: some do tópico assim que o pagamento é confirmado.
    await apagarMensagemPagamento(thread, order);
    renomear(thread, nomeFila(order));
    for (const uid of designersIds()) thread.members.add(uid).catch(() => {});
    await atualizarCard(client, thread, order);
    const aviso = tela([
      T(`## ${ico('checker')}Pagamento confirmado`),
      T(`O pedido entrou na fila e está **aguardando um designer**.\nO primeiro designer a clicar em **Assumir Pedido** fica responsável por ele.`),
      SEP(),
      T(linhas)
    ], corSucesso());
    await thread.send(comMencao(aviso, `${alvoFila()} <@${order.userId}>`.trim())).catch(e => console.error('[LojaDesign] fila:', e.message));
  }
  await dm(client, order.userId, tela([
    T(`## ${ico('checker')}Pagamento confirmado`),
    T(`Seu pedido \`${order.id}\` (${code(order.serviceName)}) foi pago e entrou na fila de produção. Você será avisado quando um designer assumir.`),
    thread ? row(btn({ label: 'Ir para o pedido', url: `https://discord.com/channels/${order.guildId}/${thread.id}` })) : null
  ], corSucesso()));
}

// Volta o pedido para a escolha da forma de pagamento (Pix expirou, falhou ou o cliente quer trocar).
async function reabrirSelecao(client, order, nota) {
  order.status = 'Configurando'; order.step = 'pagamento'; order.lastActivityAt = Date.now();
  order.paymentId = null; order.pixCopyPaste = ''; order.pixQrBase64 = ''; order.taxa = null; order.paymentExpiresAt = null; order.method = null; order.paymentMode = null;
  saveOrder(order);
  const thread = await fetchThread(client, order);
  if (!thread?.isThread?.()) return;
  const payload = etapaPagamento(order, nota);
  const m = order.stepMsgId ? await thread.messages.fetch(order.stepMsgId).catch(() => null) : null;
  if (m) await m.edit({ components: payload.components, files: [], flags: MessageFlags.IsComponentsV2 }).catch(e => console.error('[LojaDesign] reabrir:', e.message));
  else {
    const nova = await thread.send(comMencao(payload, `<@${order.userId}>`)).catch(() => null);
    if (nova) { order.stepMsgId = nova.id; saveOrder(order); }
  }
  await atualizarCard(client, thread, order);
}

const guardarAnterior = (order, modo, id) => {
  if (!id || modo === 'pixManual') return;
  order.pagamentosAnteriores = [...(order.pagamentosAnteriores || []).filter(x => x.id !== id), { modo, id }].slice(-5);
};

// Confere um pedido: o pagamento atual e os que o cliente abandonou ao trocar de forma (se algum for pago, o pedido avança).
async function verificarPedido(client, id) {
  const o0 = ordersDB.get(id);
  if (!o0) return;
  const refs = [];
  if (o0.status === 'Aguardando pagamento' && o0.paymentId && o0.paymentMode !== 'pixManual') refs.push({ modo: o0.paymentMode, id: o0.paymentId, atual: true });
  if (['Aguardando pagamento', 'Configurando'].includes(o0.status)) for (const a of o0.pagamentosAnteriores || []) refs.push({ ...a, atual: false });
  for (const ref of refs) {
    let st = await consultarPagamento(ref.modo, ref.id);
    if (st === 'pending' && ref.atual && Date.now() - (o0.paymentAt || o0.createdAt || 0) > POLL_LIMITE_MS) st = 'dead';
    const o = ordersDB.get(id); // pode ter mudado durante a consulta
    if (!o) return;
    if (st === 'paid') {
      if (!['Aguardando pagamento', 'Configurando'].includes(o.status)) return;
      o.paymentMode = ref.modo; o.paymentId = ref.id; o.status = 'Pago'; o.paidAt = Date.now(); o.pagamentosAnteriores = [];
      saveOrder(o);
      await colocarEmFila(client, o);
      return;
    }
    if (st === 'dead') {
      if (ref.atual) {
        if (o.status === 'Aguardando pagamento' && o.paymentId === ref.id) await reabrirSelecao(client, o, 'O Pix expirou ou foi cancelado. Escolha a forma de pagamento para gerar outro.');
      } else {
        o.pagamentosAnteriores = (o.pagamentosAnteriores || []).filter(x => x.id !== ref.id); saveOrder(o);
      }
    }
  }
}

// ───────────────────────────── inatividade do carrinho ─────────────────────────────
// Atividade = mensagem de gente no tópico ou clique/seleção/modal do pedido. Só vale para o carrinho ainda em montagem
// ('Configurando', sem Pix gerado e sem pagamento anterior pendente): pedido com pagamento em andamento nunca é encerrado aqui.
function registrarAtividade(threadId) {
  try {
    const idOrder = threadId && settingsDB.get(`threads.${threadId}`);
    const o = idOrder && getOrder(idOrder);
    if (!o || o.status !== 'Configurando') return;
    o.lastActivityAt = Date.now(); saveOrder(o);
  } catch {}
}

async function encerrarInativos(client) {
  const agora = Date.now();
  for (const o of orderList()) {
    if (o.status !== 'Configurando' || o.paidAt || o.paymentId) continue;
    if ((o.pagamentosAnteriores || []).length) continue;
    if (!o.lastActivityAt) { o.lastActivityAt = agora; saveOrder(o); continue; } // pedido antigo: começa a contar daqui
    if (agora - o.lastActivityAt < INATIVIDADE_MS) continue;
    const atual = getOrder(o.id);
    if (!atual || atual.status !== 'Configurando' || atual.lastActivityAt !== o.lastActivityAt) continue;
    const thread = await fetchThread(client, atual);
    await encerrarPedido(client, atual, thread, client.user, 'Encerrado automaticamente: 15 minutos sem atividade no carrinho.')
      .catch(e => console.error('[LojaDesign] Encerrar por inatividade:', e.message));
  }
}

let verificador = null; let verificando = false;
async function verificarPendentes(client) {
  if (verificando) return;
  verificando = true;
  try {
    for (const o of orderList()) {
      if (!['Aguardando pagamento', 'Configurando'].includes(o.status)) continue;
      if (!((o.status === 'Aguardando pagamento' && o.paymentId) || (o.pagamentosAnteriores || []).length)) continue;
      await verificarPedido(client, o.id).catch(e => console.error('[LojaDesign] Verificação de pagamento:', e.message));
    }
    await encerrarInativos(client).catch(e => console.error('[LojaDesign] Inatividade:', e.message));
  } finally { verificando = false; }
}
// Um único verificador para todos os pedidos; também retoma pedidos pendentes depois de um reinício do bot.
function iniciarVerificador(client) {
  if (verificador) return;
  verificador = setInterval(() => verificarPendentes(client).catch(e => console.error('[LojaDesign] Verificador:', e.message)), POLL_INTERVALO_MS);
  verificador.unref?.();
  verificarPendentes(client).catch(() => {});
}

// ───────────────────────────── referência (mensagem com imagem no tópico) ─────────────────────────────

async function receberReferencia(message, client) {
  const idOrder = settingsDB.get(`threads.${message.channelId}`);
  if (!idOrder) return;
  const order = ordersDB.get(idOrder);
  if (!order) return;
  if (order.previewAguardando && message.author.id === order.previewAguardando) return receberPrevia(message, client, order);
  if (order.step !== 'referencia' || message.author.id !== order.userId) return;
  const imgs = [...message.attachments.values()].filter(a => /^image\//i.test(a.contentType || '') || /\.(png|jpe?g|gif|webp)$/i.test(a.name || ''));
  if (!imgs.length) return;

  order.step = 'pagamento';
  order.referencias = imgs.slice(0, 10).map(a => ({ url: a.url, name: a.name }));
  order.refMessageId = message.id;
  saveOrder(order);

  const thread = message.channel;
  const payload = etapaPagamento(order);
  const stepMsg = order.stepMsgId ? await thread.messages.fetch(order.stepMsgId).catch(() => null) : null;
  if (stepMsg) await editar(stepMsg, payload).catch(() => {});
  else { const nova = await thread.send(payload); order.stepMsgId = nova.id; saveOrder(order); }
  await atualizarCard(client, thread, order);
}

// ───────────────────────────── painéis do tópico (efêmeros) ─────────────────────────────

const RESPOSTAS_RAPIDAS = {
  aguarde: { label: 'Aguarde um momento', texto: 'Estou verificando o seu pedido, aguarde um momento por favor.' },
  detalhes: { label: 'Pedir mais detalhes', texto: 'Preciso de mais detalhes para continuar. Pode explicar melhor o que você deseja?' },
  referencia: { label: 'Pedir mais referências', texto: 'Pode enviar mais referências ou exemplos do estilo que você gosta?' },
  inatividade: { label: 'Aviso de inatividade', texto: 'Ainda está por aí? Se não houver resposta, o pedido poderá ser encerrado por inatividade.' }
};

function painelDesign(o, nota) {
  const assumido = !!o.designerId;
  return tela([
    T('-# Pedido > Painel do Design'),
    SEP(),
    T(`## ${ico('_staff_emoji', 'ticketpanel')}Painel do Design`),
    T(`> **Cliente:** <@${o.userId}>\n> **Designer:** ${o.designerId ? `<@${o.designerId}>` : '`Ninguém assumiu`'}\n> **Serviço:** \`${code(o.serviceName || '—')}\`\n> **Status:** \`${faseTexto(o)}\``),
    SEP(),
    row(
      assumido
        ? btn({ id: `ld:release:${o.id}`, label: 'Liberar Pedido', estilo: 2, emoji: ['_left_emoji'], disabled: o.status !== 'Em Produção' })
        : btn({ id: `ld:claim:${o.id}`, label: 'Assumir Pedido', estilo: 3, emoji: ['_confirm_emoji', 'checker'], disabled: o.status !== 'Pago' }),
      btn({ id: `ld:preview:${o.id}`, label: 'Enviar Prévia', estilo: 1, emoji: ['_search_emoji', 'lupa'], disabled: !['Em Produção', 'Prévia enviada'].includes(o.status) }),
      btn({ id: `ld:finish:${o.id}`, label: 'Finalizar Pedido', estilo: 3, emoji: ['checker'], disabled: o.status !== 'Prévia aprovada' })
    ),
    userSelect(`ld:padd:${o.id}`, 'Adicionar pessoa ao pedido (pesquise por nome)', 5),
    userSelect(`ld:prem:${o.id}`, 'Remover pessoa do pedido (pesquise por nome)', 5),
    select(`ld:quick:${o.id}`, 'Resposta rápida para o cliente', Object.entries(RESPOSTAS_RAPIDAS).map(([k, v]) => ({ label: v.label, value: k, emoji: eAuto("_messages_emoji") }))),
    row(
      btn({ id: `ld:remind:${o.id}`, label: 'Lembrar Cliente', estilo: 2, emoji: ['_notify_emoji', 'sino'] }),
      btn({ id: `ld:html:${o.id}`, label: 'Gerar HTML', estilo: 2, emoji: ['codigocopia'] }),
      btn({ id: `ld:closereason:${o.id}`, label: 'Fechar com Motivo', estilo: 4, emoji: ['_trash_emoji'] })
    ),
    nota ? T(`-# ${nota}`) : null
  ]);
}

function painelMembro(o, nota) {
  const podeFechar = ANTES_DO_PAGAMENTO.includes(o.status) || o.status === 'Finalizado';
  return tela([
    T('-# Pedido > Painel do Membro'),
    SEP(),
    T(`## ${ico('_people_emoji')}Painel do Membro`),
    T(`> **Designer:** ${o.designerId ? `<@${o.designerId}>` : '`Aguardando designer`'}\n> **Status:** \`${faseTexto(o)}\`\n> **Valor:** \`${money(o.price)}\``),
    SEP(),
    row(
      btn({ id: `ld:call:${o.id}`, label: 'Chamar Designer', estilo: 1, emoji: ['sino', '_notify_emoji'] }),
      btn({ id: `ld:approvepreview:${o.id}`, label: 'Aprovar Prévia', estilo: 3, emoji: ['checker'], disabled: o.status !== 'Prévia enviada' }),
      btn({ id: `ld:html:${o.id}`, label: 'Gerar HTML', estilo: 2, emoji: ['codigocopia'] })
    ),
    userSelect(`ld:madd:${o.id}`, 'Adicionar pessoa ao pedido (pesquise por nome)', 5),
    userSelect(`ld:mrem:${o.id}`, 'Remover pessoa do pedido (pesquise por nome)', 5),
    row(btn({ id: `ld:close:${o.id}`, label: o.status === 'Finalizado' ? 'Fechar Pedido' : 'Cancelar Pedido', estilo: 4, emoji: ['_trash_emoji'], disabled: !podeFechar })),
    nota ? T(`-# ${nota}`) : T(podeFechar ? '-# Você pode cancelar o pedido enquanto ele não foi pago.' : '-# Pedidos pagos só podem ser fechados pelo designer responsável ou por um administrador.')
  ]);
}

function painelInfo(o, thread) {
  const criado = Math.floor((o.createdAt || Date.now()) / 1000);
  return tela([
    T('-# Pedido > Informações'),
    SEP(),
    T(`## ${ico('information_emoji')}Informações do pedido`),
    T([
      `> **Pedido:** \`${o.id}\``,
      `> **Cliente:** <@${o.userId}>`,
      `> **Designer:** ${o.designerId ? `<@${o.designerId}>` : '`Ninguém assumiu`'}`,
      `> **Serviço${itensPedido(o).length > 1 ? 's' : ''}:** ${resumoServicos(o)} · \`${money(o.price)}\``,
      `> **Status:** \`${faseTexto(o)}\``,
      `> **Pagamento:** \`${nomePagamento(o.paymentMode)}\``,
      `> **Aberto em:** <t:${criado}:f> (<t:${criado}:R>)`,
      `> **Membros no tópico:** \`${typeof thread?.memberCount === 'number' ? thread.memberCount : '—'}\``
    ].join('\n'))
  ]);
}

// ───────────────────────────── ações do pedido ─────────────────────────────

async function assumirPedido(i, client, order) {
  if (!ehDesigner(i)) return reply(i, msg('Somente designers podem assumir pedidos.', 'erro'));
  if (order.status !== 'Pago') return reply(i, msg(order.designerId ? `Este pedido já foi assumido por <@${order.designerId}>.` : 'Este pedido não está disponível para assumir.', 'erro'));
  // Reserva antes de qualquer await: dois designers não pegam o mesmo pedido.
  order.status = 'Em Produção'; order.designerId = i.user.id; order.designerName = i.user.username; order.claimedAt = Date.now(); saveOrder(order);
  await i.deferReply({ flags: MessageFlags.Ephemeral });

  const thread = await fetchThread(client, order);
  if (thread?.isThread?.()) {
    await thread.members.add(i.user.id).catch(() => {});
    const removidos = await removerOutrosDesigners(client, thread, order, i.user.id);
    renomear(thread, nomeProducao(order));
    await atualizarCard(client, thread, order);
    await thread.send(comMencao(tela([
      T(`## ${ico('checker')}Pedido assumido`),
      T(`${i.user} assumiu o pedido e será responsável pela produção.\nEnvie aqui os detalhes que faltarem e acompanhe a prévia por este tópico.${removidos.length ? `\n\n-# Os outros designers (${removidos.length}) foram removidos do tópico.` : ''}`)
    ], corSucesso()), `<@${order.userId}> <@${i.user.id}>`)).catch(() => {});
  }
  await dm(client, order.userId, tela([
    T(`## ${ico('checker')}Designer a caminho`),
    T(`Seu pedido \`${order.id}\` foi assumido por ${i.user}.`),
    thread ? row(btn({ label: 'Ir para o pedido', url: `https://discord.com/channels/${order.guildId}/${thread.id}` })) : null
  ], corSucesso()));
  logAdmin(client, 'Pedido assumido', order);
  return i.editReply(msg(`Você assumiu o pedido \`${order.id}\`.`));
}

async function liberarPedido(i, client, order) {
  if (order.status !== 'Em Produção') return reply(i, msg('Só é possível liberar um pedido que ainda está em produção, sem prévia enviada.', 'erro'));
  if (order.designerId !== i.user.id && !isAdmin(i)) return reply(i, msg(`Apenas <@${order.designerId}> ou um administrador pode liberar este pedido.`, 'erro'));
  order.status = 'Pago'; order.designerId = null; order.designerName = null; saveOrder(order);
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const thread = await fetchThread(client, order);
  if (thread?.isThread?.()) {
    renomear(thread, nomeFila(order));
    for (const uid of designersIds()) thread.members.add(uid).catch(() => {});
    await atualizarCard(client, thread, order);
    await thread.send(comMencao(tela([
      T(`## ${ico('_left_emoji')}Pedido liberado`),
      T(`${i.user} liberou o pedido. Ele voltou para a fila e está **aguardando um designer**.`)
    ]), alvoFila())).catch(() => {});
  }
  logAdmin(client, 'Pedido liberado', order, 'erro', [`> **Liberado por:** <@${i.user.id}>`]);
  return i.editReply(msg('Pedido devolvido para a fila.'));
}

async function enviarPrevia(i, client, order) {
  if (order.designerId !== i.user.id && !isAdmin(i)) return reply(i, msg('Somente o designer responsável pode enviar a prévia.', 'erro'));
  if (!['Em Produção', 'Prévia enviada'].includes(order.status)) return reply(i, msg(`Não é possível enviar prévia com o pedido em \`${order.status}\`.`, 'erro'));
  // Arma o recebimento: a próxima mensagem com imagem de quem clicou aqui, no tópico, vira a prévia.
  order.previewAguardando = i.user.id; saveOrder(order);
  return reply(i, tela([
    T(`## ${ico('_search_emoji', 'lupa')}Enviar prévia`),
    T('Envie agora **neste tópico** a imagem da prévia (até 10 imagens; um texto junto vira a observação para o cliente).\n\nO bot apaga a sua mensagem e reenvia as mesmas imagens com os botões para o cliente dizer se **gostou**, se **quer mudanças** ou se **não gostou**.'),
    SEP(),
    row(btn({ id: `ld:pvcancel:${order.id}`, label: 'Cancelar envio', estilo: 2, emoji: ['negative'] }))
  ]));
}

const soImagens = message => [...message.attachments.values()].filter(a => /^image\//i.test(a.contentType || '') || /\.(png|jpe?g|gif|webp)$/i.test(a.name || ''));

// Mensagem da prévia (container com as imagens + botões de avaliação). estado = texto final quando os botões saem.
function mensagemPrevia(order, nomes, nota, estado) {
  return tela([
    T(`## ${ico('_search_emoji', 'lupa')}Prévia #${order.previewCount || 1}`),
    T(`> **Pedido:** \`${order.id}\`\n> **Designer:** ${order.designerId ? `<@${order.designerId}>` : '—'}${nota ? `\n> **Observação:** ${cortar(nota, 600)}` : ''}`),
    SEP(),
    { type: 12, items: nomes.map(n => ({ media: { url: `attachment://${n}` }, spoiler: false })) },
    SEP(),
    estado
      ? T(`-# ${estado}`)
      : T('**O que você achou da prévia?**'),
    estado ? null : row(
      btn({ id: `ld:pvlike:${order.id}`, label: 'Gostei', estilo: 3, emoji: ['checker'] }),
      btn({ id: `ld:pvchange:${order.id}`, label: 'Quero mudanças', estilo: 1, emoji: ['_lapis_emoji', 'editar'] }),
      btn({ id: `ld:pvdislike:${order.id}`, label: 'Não gostei', estilo: 4, emoji: ['negative'] })
    )
  ]);
}

// Tira os botões da mensagem da prévia atual (aprovada, mudança pedida ou substituída por outra).
async function fecharBotoesPrevia(thread, order, estado) {
  if (!order.previewMsgId || !thread?.messages) return;
  const m = await thread.messages.fetch(order.previewMsgId).catch(() => null);
  if (!m) return;
  const nomes = [...m.attachments.values()].map(a => a.name);
  if (!nomes.length) return;
  await editar(m, mensagemPrevia(order, nomes, order.previewNota, estado)).catch(e => console.error('[LojaDesign] fechar botões da prévia:', e.message));
}

// O designer mandou a imagem: baixa, reenvia com os botões e só então apaga a mensagem original.
async function receberPrevia(message, client, order) {
  const imgs = soImagens(message).slice(0, 10);
  if (!imgs.length) return;
  const autor = order.previewAguardando;
  order.previewAguardando = null; saveOrder(order); // reserva antes dos awaits: duas mensagens seguidas não duplicam a prévia
  const thread = message.channel;

  const arquivos = [];
  for (const [n, a] of imgs.entries()) {
    try {
      const r = await axios.get(a.url, { responseType: 'arraybuffer', timeout: 25000, maxContentLength: 25 * 1024 * 1024 });
      const ext = ((/\.(png|jpe?g|gif|webp)$/i.exec(a.name || '') || [])[1] || 'png').toLowerCase();
      arquivos.push(new AttachmentBuilder(Buffer.from(r.data), { name: `previa-${n + 1}.${ext}` }));
    } catch (e) { console.error('[LojaDesign] baixar imagem da prévia:', e.message); }
  }
  if (!arquivos.length) {
    order.previewAguardando = autor; saveOrder(order);
    await thread.send(msg('Não consegui baixar a imagem da prévia. Envie de novo neste tópico.', 'erro')).catch(() => {});
    return;
  }

  await fecharBotoesPrevia(thread, order, 'Substituída por uma nova prévia.');
  order.status = 'Prévia enviada';
  order.previewCount = Number(order.previewCount || 0) + 1;
  order.previewNota = cortar(String(message.content || '').trim(), 600);
  saveOrder(order);

  const nomes = arquivos.map(f => f.name);
  const payload = comMencao(mensagemPrevia(order, nomes, order.previewNota), `<@${order.userId}>`);
  const sent = await thread.send({ ...payload, files: arquivos }).catch(e => { console.error('[LojaDesign] enviar prévia:', e.message); return null; });
  if (!sent) {
    // Não conseguiu reenviar: a mensagem original fica intacta e o designer tenta de novo.
    order.status = 'Em Produção'; order.previewCount = Math.max(0, order.previewCount - 1); order.previewAguardando = autor; saveOrder(order);
    await thread.send(msg('Não consegui reenviar a prévia. Tente de novo.', 'erro')).catch(() => {});
    return;
  }
  order.previewMsgId = sent.id; saveOrder(order);
  await message.delete().catch(e => console.error('[LojaDesign] apagar mensagem do designer (o bot precisa de "Gerenciar Mensagens"):', e.message));

  await atualizarCard(client, thread, order);
  await dm(client, order.userId, tela([
    T(`## ${ico('_search_emoji', 'lupa')}Prévia pronta para avaliação`),
    T(`A prévia do pedido \`${order.id}\` foi enviada. Diga se você gostou, se quer mudanças ou se não gostou.`),
    row(btn({ label: 'Ver prévia', url: `https://discord.com/channels/${order.guildId}/${thread.id}/${sent.id}` }))
  ]));
  logAdmin(client, 'Prévia enviada', order);
}

// Cliente pediu mudanças ou não gostou: o pedido volta para produção e o designer recebe o texto.
function modalRevisao(order, tipo) {
  const mud = tipo === 'change';
  return new ModalBuilder().setCustomId(`ld:modal:pv${tipo}:${order.id}`).setTitle(mud ? 'Pedir mudanças' : 'Não gostei da prévia').addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('texto').setLabel(mud ? 'O que você quer mudar?' : 'O que você não gostou?')
        .setStyle(TextInputStyle.Paragraph).setRequired(true).setMinLength(5).setMaxLength(1000)
        .setPlaceholder(mud ? 'Ex.: trocar a cor do fundo, aumentar o logo...' : 'Conte o que não agradou para o designer acertar na próxima.')
    )
  );
}

async function registrarRevisao(i, client, order, tipo, texto) {
  const mud = tipo === 'change';
  order.status = 'Em Produção';
  order.revisoes = [...(order.revisoes || []), { tipo, texto, em: Date.now(), previa: order.previewCount || 1 }];
  saveOrder(order);
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const thread = await fetchThread(client, order);
  if (thread?.isThread?.()) {
    await fecharBotoesPrevia(thread, order, mud ? 'O cliente pediu mudanças.' : 'O cliente não gostou desta prévia.');
    await atualizarCard(client, thread, order);
    await thread.send(comMencao(tela([
      T(`## ${ico(mud ? '_lapis_emoji' : 'negative', 'information_emoji')}${mud ? 'Mudanças solicitadas' : 'Cliente não gostou da prévia'}`),
      T(`> **Cliente:** <@${order.userId}>\n> **Prévia:** #${order.previewCount || 1}\n\n${texto}`),
      SEP(),
      T('-# O designer ajusta e envia uma nova prévia pelo Painel do Design.')
    ], mud ? undefined : corErro()), order.designerId ? `<@${order.designerId}>` : alvoFila())).catch(() => {});
  }
  if (order.designerId) await dm(client, order.designerId, msg(`O cliente ${mud ? 'pediu mudanças na' : 'não gostou da'} prévia do pedido \`${order.id}\`:\n${cortar(texto, 900)}`, mud ? 'info' : 'erro'));
  logAdmin(client, mud ? 'Mudanças solicitadas' : 'Prévia reprovada', order, mud ? 'info' : 'erro', [`> **Cliente:** <@${order.userId}>`, `> **Motivo:** ${cortar(texto, 300)}`]);
  return i.editReply(msg(mud ? 'Pedido de mudanças enviado ao designer.' : 'Avisei o designer que você não gostou. Ele vai preparar uma nova prévia.'));
}

async function aprovarPrevia(i, client, order) {
  if (order.userId !== i.user.id) return reply(i, msg('Esta prévia não pode ser aprovada por esta conta.', 'erro'));
  if (order.status === 'Prévia aprovada') return reply(i, msg('Esta prévia já foi aprovada.', 'info'));
  if (order.status !== 'Prévia enviada') return reply(i, msg('Esta prévia não está mais disponível para aprovação.', 'erro'));
  order.status = 'Prévia aprovada'; order.approvedAt = Date.now(); saveOrder(order);
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const thread = await fetchThread(client, order);
  if (thread?.isThread?.()) {
    await fecharBotoesPrevia(thread, order, 'Prévia aprovada pelo cliente.');
    await atualizarCard(client, thread, order);
    await thread.send(comMencao(tela([
      T(`## ${ico('checker')}Prévia aprovada`),
      T('O cliente aprovou a prévia. O designer já pode finalizar a entrega.')
    ], corSucesso()), order.designerId ? `<@${order.designerId}>` : '')).catch(() => {});
  }
  if (order.designerId) await dm(client, order.designerId, msg(`O cliente aprovou a prévia do pedido \`${order.id}\`. Você já pode finalizar a entrega.`));
  logAdmin(client, 'Prévia aprovada', order, 'ok');
  return i.editReply(msg('Prévia aprovada.'));
}

async function finalizarPedido(i, client, order) {
  if (order.designerId !== i.user.id && !isAdmin(i)) return reply(i, msg('Somente o designer responsável pode finalizar.', 'erro'));
  if (order.status === 'Finalizado') return reply(i, msg('Este pedido já foi finalizado.', 'info'));
  if (order.status !== 'Prévia aprovada') return reply(i, msg('O cliente precisa aprovar a prévia antes da finalização.', 'erro'));
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const cfg = comissao();
  order.status = 'Finalizado'; order.finishedAt = Date.now();
  order.studioShare = Number(order.price) * Number(cfg.studio) / 100;
  order.designerShare = Number(order.price) * Number(cfg.designer) / 100;
  saveOrder(order);

  const thread = await fetchThread(client, order);
  let links = [];
  if (thread?.isTextBased?.()) {
    const msgs = await thread.messages.fetch({ limit: 100 }).catch(() => null);
    if (msgs) links = [...msgs.values()].filter(m => m.author.id === order.designerId).flatMap(m => [...m.attachments.values()].map(a => a.url));
  }
  if (thread?.isThread?.()) {
    renomear(thread, nomeFinal(order));
    await atualizarCard(client, thread, order);
    await thread.send(comMencao(tela([
      T(`## ${ico('checker')}Pedido finalizado`),
      T('Os arquivos finais estão neste tópico. Quando estiver tudo certo, use **Fechar Pedido** para encerrar.\nObrigado pela compra!')
    ], corSucesso()), `<@${order.userId}>`)).catch(() => {});
  }
  await dm(client, order.userId, tela([
    T(`## ${ico('checker')}Pedido finalizado`),
    T(`O pedido \`${order.id}\` foi finalizado.${links.length ? `\n\n${ico('_folder_emoji')}**Arquivos finais**\n${links.slice(0, 15).join('\n')}` : '\nEntre no tópico para acessar os arquivos finais.'}`)
  ], corSucesso()));
  logAdmin(client, 'Pedido finalizado', order, 'ok', [`> **Comissão designer:** \`${money(order.designerShare)}\``, `> **Comissão estúdio:** \`${money(order.studioShare)}\``]);
  return i.editReply(msg(`Pedido finalizado. Comissão registrada: designer \`${money(order.designerShare)}\` · estúdio \`${money(order.studioShare)}\`.`));
}

// Permissão para fechar: cliente só antes do pagamento (ou depois de finalizado); designer responsável/admin sempre.
function podeFecharPedido(i, o) {
  if (isAdmin(i)) return true;
  if (o.designerId && o.designerId === i.user.id) return true;
  if (o.userId === i.user.id) return ANTES_DO_PAGAMENTO.includes(o.status) || o.status === 'Finalizado';
  return false;
}

function confirmarFechar(o) {
  const pago = !!o.paidAt && o.status !== 'Finalizado';
  return tela([
    T(`## ${ico('_trash_emoji')}${o.status === 'Finalizado' ? 'Fechar pedido' : 'Cancelar pedido'}`),
    T(`${o.status === 'Finalizado' ? 'O tópico será apagado e o cliente recebe a transcrição por DM.' : 'O pedido será cancelado, o tópico apagado e o cliente recebe a transcrição por DM.'}${pago ? '\n\n> **Atenção:** este pedido já foi pago. Cancelar exige estorno manual.' : ''}`),
    SEP(),
    row(
      btn({ id: `ld:closeyes:${o.id}`, label: 'Confirmar', estilo: 4, emoji: ['_trash_emoji'] }),
      btn({ id: 'ld:closeno', label: 'Voltar', estilo: 2, emoji: ['_back_emoji'] })
    )
  ], corErro());
}

// Dados do pedido para a pagina online do transcript (/transcript/<token> na Dashboard).
function onlineInfo(client, order, por, rotulo) {
  const preco = Number(order.price);
  return {
    kind: 'design',
    title: `Pedido de design · ${order.id}`,
    category: order.serviceName || undefined,
    buyer: { id: String(order.userId), name: client.users.cache.get(order.userId)?.username || undefined },
    closedBy: { id: por.id, name: por.username || por.tag },
    closedLabel: rotulo,
    reason: order.closeReason || undefined,
    item: order.serviceName || undefined,
    value: Number.isFinite(preco) && preco > 0 ? preco.toFixed(2).replace('.', ',') : undefined
  };
}

async function encerrarPedido(client, order, thread, por, motivo) {
  const finalizado = order.status === 'Finalizado';
  const pagoNaoEntregue = !!order.paidAt && !finalizado;
  if (!finalizado) { order.status = 'Cancelado'; order.canceledAt = Date.now(); }
  order.closedAt = Date.now(); order.closedBy = por.id; if (motivo) order.closeReason = motivo;
  saveOrder(order);

  let transcript = null;
  if (thread?.isThread?.()) {
    try {
      const { createHtmlTranscript } = require('./Transcript');
      // Versao ONLINE (pagina da Dashboard, valida por 30 min); sem Dashboard o link vem null e vale so o .html.
      transcript = await createHtmlTranscript(thread, `Pedido ${order.id}`, por.tag || por.username, { online: onlineInfo(client, order, por) });
    } catch (e) { console.error('[LojaDesign] transcript:', e.message); }
  }
  const linkOnline = transcript?.link || null;
  const linhaOnline = linkOnline ? row(btn({ label: 'Ver transcript online (30 min)', url: linkOnline, emoji: ['transcricao', 'codigocopia'] })) : null;
  const nomeArq = transcript?.attachment?.name || `pedido_${order.id}.html`;
  const arquivo = () => new AttachmentBuilder(transcript.attachment.attachment, { name: nomeArq });
  const resumo = [
    `> **Pedido:** \`${order.id}\``,
    `> **Serviço:** \`${code(order.serviceName || '—')}\``,
    `> **Status:** \`${order.status}\``,
    `> **Fechado por:** <@${por.id}>`,
    motivo ? `> **Motivo:** ${cortar(motivo, 300)}` : null
  ].filter(Boolean).join('\n');
  const comArquivo = (titulo, texto) => {
    const p = tela([T(`## ${titulo}`), T(texto), transcript ? { type: 13, file: { url: `attachment://${nomeArq}` } } : null,
      linhaOnline ? T('-# Também dá para ler online, com busca de palavras. O link expira em **30 minutos**.') : null, linhaOnline]);
    if (transcript) p.files = [arquivo()];
    return p;
  };

  await dm(client, order.userId, comArquivo(`${ico('_trash_emoji')}Pedido encerrado`, resumo));
  const logId = configuracao.get('ConfigChannels.logsticket');
  const logCh = logId && thread?.guild ? thread.guild.channels.cache.get(logId) : null;
  if (logCh?.isTextBased?.()) await logCh.send(comArquivo(`${ico('_ticket_emoji', 'information_emoji')}Pedido de design encerrado`, `${resumo}\n> **Cliente:** <@${order.userId}>`)).catch(() => {});
  if (logsCfg().adminChannel && logsCfg().adminChannel !== logId) {
    await logAdmin(client, finalizado ? 'Pedido fechado' : 'Pedido cancelado', order, finalizado ? 'info' : 'erro', [`> **Fechado por:** <@${por.id}>`, motivo ? `> **Motivo:** ${cortar(motivo, 300)}` : null].filter(Boolean));
  }
  if (pagoNaoEntregue && config.owner) {
    await dm(client, config.owner, msg(`O pedido pago \`${order.id}\` (${code(order.serviceName)}, ${money(order.price)}) foi encerrado sem finalização por ${por}. Confira se é preciso estornar o cliente.`, 'erro'));
  }

  settingsDB.delete(`threads.${order.threadId || order.ticketId}`);
  if (thread) await thread.delete(`Pedido ${order.id} encerrado`).catch(e => console.error('[LojaDesign] apagar tópico:', e.message));
}

async function gerarHtml(i, client, order) {
  const ultimo = htmlCooldown.get(`${i.user.id}:${order.id}`) || 0;
  const resta = COOLDOWN_HTML_MS - (Date.now() - ultimo);
  if (resta > 0) return reply(i, msg(`Aguarde ${Math.ceil(resta / 1000)}s para gerar outro HTML.`, 'erro'));
  htmlCooldown.set(`${i.user.id}:${order.id}`, Date.now());
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const thread = await fetchThread(client, order);
  if (!thread) return i.editReply(msg('Não encontrei o tópico deste pedido.', 'erro'));
  try {
    const { createHtmlTranscript } = require('./Transcript');
    const { attachment, messageCount, link } = await createHtmlTranscript(thread, `Pedido ${order.id}`, i.user.tag, { rotulo: 'Gerado por', online: onlineInfo(client, order, i.user, 'Gerado por') });
    return i.editReply({
      content: `${ico('checker')}| Transcrição gerada com ${messageCount} mensagem(ns).${link ? '\nA versão online, com busca de palavras, expira em **30 minutos**.' : ''}`,
      files: [attachment],
      components: link ? [row(btn({ label: 'Ver transcript online (30 min)', url: link, emoji: ['transcricao', 'codigocopia'] }))] : []
    });
  } catch (e) {
    console.error('[LojaDesign] html:', e.message);
    return i.editReply(msg('Não foi possível gerar o HTML agora.', 'erro'));
  }
}

// ───────────────────────────── portfólio do estúdio ─────────────────────────────
// /panel > Venda de Designers > Portfólio (atalho "Portfólio" no painel principal).
//
//  • Adicionar arte: escolhe a categoria -> modal (título, descrição e upload da imagem/GIF).
//    O arquivo é BAIXADO e guardado em DataBaseJson/portfolio/, porque links de anexo do Discord expiram
//    e, sem a cópia local, "Reenviar artes" perderia as imagens.
//  • Cada categoria publica no seu próprio canal (Configurar canais). Depois de cada arte o bot apaga e
//    reenvia a mensagem "Gostou do nosso portfólio?" para ela ficar sempre por último.
//  • Reenviar artes: apaga as mensagens antigas e republica tudo em ordem (mais antiga -> mais nova).
//  • Apagar arte: remove a mensagem do canal, o arquivo local e o cadastro.
//  • "Quero um parecido": botão que abre direto o pedido/carrinho de design para o cliente (tópico privado).
// Dados: loja_portfolio.json (artes) e settingsDB "portfolio" { categorias, canais, rodape }.

const PORT_DIR = './DataBaseJson/portfolio';
const PORT_CATEGORIAS_PADRAO = [
  { id: 'logo', nome: 'Logo' },
  { id: 'logo-gif', nome: 'Logo GIF' },
  { id: 'banner', nome: 'Banner' },
  { id: 'avatar', nome: 'Avatar' },
  { id: 'outros', nome: 'Outros' }
];
const PORT_MAX_CATEGORIAS = 25;
const PORT_POR_PAGINA = 25;
const PORT_INTERVALO_MS = 1200;

const portCfg = () => settingsDB.get('portfolio') || {};
const portCategorias = () => { const l = portCfg().categorias; return Array.isArray(l) && l.length ? l : PORT_CATEGORIAS_PADRAO; };
const portCanal = catId => (portCfg().canais || {})[catId] || null;
const portRodapeId = catId => (portCfg().rodape || {})[catId] || null;
const portArtes = () => all(portDB).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
const nomeCategoria = catId => portCategorias().find(c => c.id === catId)?.nome || catId;
const dormir = ms => new Promise(r => setTimeout(r, ms));

// Fila simples: publicar/reenviar nunca roda ao mesmo tempo (evita mensagens fora de ordem).
let portFila = Promise.resolve();
const naFila = fn => { const p = portFila.then(fn, fn); portFila = p.catch(() => {}); return p; };

function portCaminho(arte) { return `${PORT_DIR}/${arte.arquivo}`; }
function portLerArquivo(arte) { try { return fs.readFileSync(portCaminho(arte)); } catch { return null; } }

// ───── telas ─────

function painelPortfolio(nota) {
  const artes = portArtes();
  const linhas = portCategorias().map(c => {
    const n = artes.filter(a => a.categoria === c.id).length;
    const canal = portCanal(c.id);
    return `> **${cortar(c.nome, 40)}:** \`${n}\` arte(s) · ${canal ? `<#${canal}>` : '`canal não definido`'}`;
  });
  return tela([
    T('-# Painel > Venda de Designers > Portfólio'),
    SEP(),
    T(`## Gerenciamento de Portfólio`),
    T('Aqui você pode gerenciar as artes e projetos do estúdio.'),
    SEP(),
    T(`${ico('_folder_emoji')}**Artes por categoria** (\`${artes.length}\` no total)\n${linhas.join('\n')}`),
    nota ? T(nota) : null,
    SEP(),
    row(
      btn({ id: 'ld:port:add', label: 'Adicionar Arte', estilo: 3, emoji: ['_lapis_emoji', 'editar'] }),
      btn({ id: 'ld:port:resend', label: 'Reenviar artes', estilo: 1, emoji: ['sincronizacao', '_change_emoji'] }),
      btn({ id: 'ld:port:canais', label: 'Configurar Canais', estilo: 2, emoji: ['_settings_emoji', 'configuracoes'] })
    ),
    row(
      btn({ id: 'ld:port:del:0', label: 'Apagar Arte', estilo: 4, emoji: ['_folder_emoji', '_trash_emoji'] }),
      btn({ id: 'ld:backadmin', label: 'Painel principal', estilo: 2, emoji: ['_left_emoji', '_back_emoji'] })
    )
  ]);
}

function painelPortCategoria() {
  return tela([
    T('-# Painel > Venda de Designers > Portfólio > Adicionar arte'),
    SEP(),
    T(`## ${ico('_lapis_emoji', 'editar')}Adicionar arte`),
    T('Escolha a categoria da arte. Em seguida você informa o título, a descrição e anexa a imagem ou o GIF.'),
    SEP(),
    select('ld:sel:portcat', 'Escolha a categoria', portCategorias().map(c => ({
      label: c.nome, value: c.id, description: portCanal(c.id) ? 'Canal definido' : 'Canal ainda não definido'
    }))),
    row(btn({ id: 'ld:port', label: 'Voltar', estilo: 2, emoji: ['_back_emoji'] }))
  ]);
}

function portModal(catId) {
  return {
    custom_id: `ld:modal:portadd:${catId}`,
    title: cortar(`Nova arte · ${nomeCategoria(catId)}`, 45),
    components: [
      { type: 18, label: 'Título da arte', component: { type: 4, custom_id: 'titulo', style: 2, required: true, max_length: 80, placeholder: 'RODI | LOGO' } },
      { type: 18, label: 'Descrição', component: { type: 4, custom_id: 'descricao', style: 2, required: true, max_length: 600 } },
      { type: 18, label: 'Imagem ou GIF', description: 'PNG, JPG, WEBP ou GIF', component: { type: 19, custom_id: 'arquivo', min_values: 1, max_values: 1, required: true } }
    ]
  };
}

function portCatModal() {
  return {
    custom_id: 'ld:modal:portcat', title: 'Nova categoria',
    components: [{ type: 18, label: 'Nome da categoria', component: { type: 4, custom_id: 'nome', style: 2, required: true, max_length: 30, placeholder: 'Mockup' } }]
  };
}

function painelPortCanais(nota) {
  const linhas = portCategorias().map(c => `> **${cortar(c.nome, 40)}:** ${portCanal(c.id) ? `<#${portCanal(c.id)}>` : '`não definido`'}`);
  return tela([
    T('-# Painel > Venda de Designers > Portfólio > Canais'),
    SEP(),
    T(`## ${ico('_settings_emoji', 'configuracoes')}Configurar canais`),
    T('Cada categoria publica as artes no próprio canal. Escolha uma categoria para definir o canal dela.'),
    SEP(),
    T(linhas.join('\n')),
    nota ? T(nota) : null,
    SEP(),
    select('ld:sel:portcanalcat', 'Escolha a categoria', portCategorias().map(c => ({ label: c.nome, value: c.id }))),
    row(
      btn({ id: 'ld:port:novacat', label: 'Nova categoria', estilo: 3, emoji: ['_add_emoji', 'checker'] }),
      btn({ id: 'ld:port', label: 'Voltar', estilo: 2, emoji: ['_back_emoji'] })
    ),
    T('-# Após mudar um canal, use "Reenviar artes" para republicar as artes no canal novo.')
  ]);
}

function painelPortCanalEscolher(catId) {
  return tela([
    T('-# Painel > Venda de Designers > Portfólio > Canais'),
    SEP(),
    T(`## ${ico('_settings_emoji', 'configuracoes')}Canal de ${cortar(nomeCategoria(catId), 40)}`),
    T('Escolha o canal onde as artes desta categoria serão publicadas.'),
    SEP(),
    row({
      type: 8, custom_id: `ld:sel:portcanal:${catId}`, placeholder: 'Escolha o canal (pesquise pelo nome)',
      min_values: 1, max_values: 1, channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement]
    }),
    row(btn({ id: 'ld:port:canais', label: 'Voltar', estilo: 2, emoji: ['_back_emoji'] }))
  ]);
}

function painelPortApagar(pagina = 0) {
  const lista = portArtes().reverse(); // mais novas primeiro
  const paginas = Math.max(1, Math.ceil(lista.length / PORT_POR_PAGINA));
  const pg = Math.min(Math.max(0, Number(pagina) || 0), paginas - 1);
  const fatia = lista.slice(pg * PORT_POR_PAGINA, (pg + 1) * PORT_POR_PAGINA);
  return tela([
    T('-# Painel > Venda de Designers > Portfólio > Apagar arte'),
    SEP(),
    T(`## ${ico('_trash_emoji')}Apagar arte`),
    T(lista.length ? 'Escolha a arte que deseja remover. Ela some do canal e do portfólio.' : 'Nenhuma arte cadastrada ainda.'),
    lista.length ? SEP() : null,
    lista.length ? select('ld:sel:portdel', 'Escolha a arte', fatia.map(a => ({ label: a.titulo, value: a.id, description: nomeCategoria(a.categoria) }))) : null,
    row(
      pg > 0 ? btn({ id: `ld:port:del:${pg - 1}`, label: 'Anteriores', estilo: 2, emoji: ['_left_emoji'] }) : null,
      pg < paginas - 1 ? btn({ id: `ld:port:del:${pg + 1}`, label: 'Próximas', estilo: 2, emoji: ['_rigth_emoji', 'next'] }) : null,
      btn({ id: 'ld:port', label: 'Voltar', estilo: 2, emoji: ['_back_emoji'] })
    ),
    lista.length > PORT_POR_PAGINA ? T(`-# Página ${pg + 1} de ${paginas} · mais novas primeiro.`) : null
  ]);
}

function confirmarApagarArte(a) {
  return tela([
    T('-# Painel > Venda de Designers > Portfólio > Apagar arte'),
    SEP(),
    T(`## ${ico('negative')}Apagar esta arte?`),
    T(`> **Título:** \`${cortar(code(a.titulo), 80)}\`\n> **Categoria:** \`${code(nomeCategoria(a.categoria))}\``),
    T('A mensagem será apagada do canal e o arquivo será removido. Essa ação não pode ser desfeita.'),
    SEP(),
    row(
      btn({ id: `ld:port:delok:${a.id}`, label: 'Apagar', estilo: 4, emoji: ['_trash_emoji'] }),
      btn({ id: 'ld:port:del:0', label: 'Cancelar', estilo: 2, emoji: ['_back_emoji'] })
    )
  ], corErro());
}

function confirmarReenvio() {
  const n = portArtes().length;
  return tela([
    T('-# Painel > Venda de Designers > Portfólio > Reenviar'),
    SEP(),
    T(`## ${ico('sincronizacao', '_change_emoji')}Reenviar artes`),
    T(`O bot vai apagar as mensagens atuais do portfólio e republicar as \`${n}\` arte(s) em ordem (da mais antiga para a mais nova), cada uma no canal da sua categoria. Categorias sem canal definido são puladas.`),
    SEP(),
    row(
      btn({ id: 'ld:port:resendok', label: 'Reenviar agora', estilo: 1, emoji: ['sincronizacao', '_change_emoji'] }),
      btn({ id: 'ld:port', label: 'Cancelar', estilo: 2, emoji: ['_back_emoji'] })
    )
  ]);
}

const PEDIDOS_ABERTOS = ETAPAS.filter(s => s !== 'Finalizado');
const pedidosAbertos = () => orderList().filter(o => PEDIDOS_ABERTOS.includes(o.status));

function painelPedidos() {
  const lista = pedidosAbertos().sort((a, b) => (a.paidAt || a.createdAt || 0) - (b.paidAt || b.createdAt || 0));
  const linhas = lista.slice(0, 10).map(o => {
    let servicos = '';
    try { servicos = cortar(resumoServicos(o), 80); } catch {}
    return `**${cortar(code(o.userName), 30)}** · \`${o.status}\` · \`${money(o.price)}\`\n> ${o.threadId ? `<#${o.threadId}>` : '—'}${o.designerId ? ` · designer <@${o.designerId}>` : ' · sem designer'}${servicos ? `\n> ${servicos}` : ''}\n-# ${o.id}`;
  });
  if (lista.length > 10) linhas.push(`-# … e mais ${lista.length - 10} pedido(s).`);
  return tela([
    T('-# Painel > Venda de Designers > Pedidos'),
    SEP(),
    T(`## ${ico('pedidos', 'neworder_emoji')}Pedidos em andamento`),
    T(lista.length ? linhas.join('\n\n') : 'Nenhum pedido em andamento (pago e ainda não finalizado).'),
    SEP(),
    row(btn({ id: 'ld:backadmin', label: 'Painel principal', estilo: 2, emoji: ['_back_emoji'] }))
  ]);
}

// ───── publicação no canal ─────

function portBotao(guildId) {
  // Sempre um botão de interação (e não de link): ao clicar, o bot abre o carrinho/pedido de design para o cliente.
  return row(btn({ id: 'ld:port:quero', label: 'Quero um parecido', estilo: 3, emoji: ['_cart_emoji', 'card_stamp_emoji', 'store_emoji'] }));
}

function payloadArte(guildId, arte, buffer) {
  const p = tela([
    T(`## ${cortar(code(arte.titulo), 80)}`),
    T(cortar(arte.descricao, 700)),
    { type: 12, items: [{ media: { url: `attachment://${arte.arquivo}` }, spoiler: false }] }
  ], null);
  p.files = [new AttachmentBuilder(buffer, { name: arte.arquivo })];
  p.components.push(portBotao(guildId));
  return p;
}

function payloadRodape(guild) {
  const p = tela([
    T(`## Gostou do nosso portfólio?`),
    T(`Esperamos que tenha curtido nossos trabalhos! Se quiser transformar sua ideia em realidade, fale com a **${cortar(code(guild.name), 60)}** e peça um orçamento. Será um prazer criar algo único para você.`),
    T(`-# ${cortar(code(guild.name), 80)}`)
  ], null);
  p.components.push(portBotao(guild.id));
  return p;
}

async function portCanalObj(client, guild, catId) {
  const id = portCanal(catId);
  if (!id) throw new Error('canal da categoria não definido');
  const ch = guild.channels.cache.get(id) || await client.channels.fetch(id).catch(() => null);
  if (!ch || !ch.isTextBased?.() || !ch.send || ch.guild?.id !== guild.id) throw new Error('canal inválido ou sem acesso do bot');
  return ch;
}

async function portApagarMensagem(client, canalId, msgId) {
  if (!canalId || !msgId) return;
  try {
    const ch = client.channels.cache.get(canalId) || await client.channels.fetch(canalId).catch(() => null);
    if (ch?.messages) await ch.messages.delete(msgId).catch(() => {});
  } catch {}
}

async function portApagarRodape(client, catId) {
  const mid = portRodapeId(catId);
  if (mid) await portApagarMensagem(client, portCanal(catId), mid);
  settingsDB.delete(`portfolio.rodape.${catId}`);
}

async function portEnviarRodape(client, guild, catId) {
  const ch = await portCanalObj(client, guild, catId);
  const r = await ch.send(payloadRodape(guild));
  settingsDB.set(`portfolio.rodape.${catId}`, r.id);
}

// Publica UMA arte (e reposiciona o rodapé no fim do canal).
async function portPublicar(client, guild, arte) {
  const ch = await portCanalObj(client, guild, arte.categoria);
  const buf = portLerArquivo(arte);
  if (!buf) throw new Error('arquivo da arte não encontrado no disco');
  await portApagarRodape(client, arte.categoria);
  const m = await ch.send(payloadArte(guild.id, arte, buf));
  arte.canalId = ch.id; arte.messageId = m.id; portDB.set(arte.id, arte);
  await portEnviarRodape(client, guild, arte.categoria).catch(e => console.error('[LojaDesign] rodapé do portfólio:', e.message));
}

async function portReenviar(client, guild) {
  const r = { ok: 0, falhas: [], semCanal: [] };
  for (const cat of portCategorias()) {
    const artes = portArtes().filter(a => a.categoria === cat.id);
    if (!artes.length) continue;
    if (!portCanal(cat.id)) { r.semCanal.push(cat.nome); continue; }
    let ch;
    try { ch = await portCanalObj(client, guild, cat.id); } catch (e) { r.falhas.push(`${cat.nome}: ${e.message}`); continue; }
    await portApagarRodape(client, cat.id);
    for (const a of artes) {
      await portApagarMensagem(client, a.canalId || ch.id, a.messageId);
      try {
        const buf = portLerArquivo(a);
        if (!buf) throw new Error('arquivo não encontrado no disco');
        const m = await ch.send(payloadArte(guild.id, a, buf));
        a.canalId = ch.id; a.messageId = m.id; portDB.set(a.id, a);
        r.ok++;
      } catch (e) {
        a.messageId = null; portDB.set(a.id, a);
        r.falhas.push(`${cortar(a.titulo, 40)}: ${e.message}`);
      }
      await dormir(PORT_INTERVALO_MS);
    }
    await portEnviarRodape(client, guild, cat.id).catch(e => r.falhas.push(`${cat.nome} (rodapé): ${e.message}`));
  }
  return r;
}

async function portApagar(client, arte) {
  await portApagarMensagem(client, arte.canalId, arte.messageId);
  try { fs.unlinkSync(portCaminho(arte)); } catch {}
  portDB.delete(arte.id);
}

// Anexo enviado no campo de upload do modal.
function anexoDoModal(i) {
  try { const c = i.fields.getUploadedFiles('arquivo'); const a = c?.first?.(); if (a) return a; } catch {}
  try { const a = i.fields.fields?.get('arquivo')?.attachments?.first?.(); if (a) return a; } catch {}
  return null;
}

async function portAdicionar(i, client, catId) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  if (!portCategorias().some(c => c.id === catId)) return i.editReply(msg('Categoria não encontrada.', 'erro'));
  const titulo = i.fields.getTextInputValue('titulo').trim();
  const descricao = i.fields.getTextInputValue('descricao').trim();
  if (!titulo || !descricao) return i.editReply(msg('Título e descrição não podem ficar vazios.', 'erro'));
  const anexo = anexoDoModal(i);
  if (!anexo) return i.editReply(msg('Não recebi a imagem. Anexe um arquivo no campo "Imagem ou GIF" e tente de novo.', 'erro'));
  const m = /\.(png|jpe?g|gif|webp)$/i.exec(anexo.name || '');
  if (!m && !/^image\/(png|jpe?g|gif|webp)/i.test(anexo.contentType || '')) return i.editReply(msg('Formato inválido. Envie PNG, JPG, WEBP ou GIF.', 'erro'));
  const limite = Number(i.guild?.maximumUploadLimit) || 10 * 1024 * 1024;
  if (Number(anexo.size) > limite) return i.editReply(msg(`O arquivo tem ${(anexo.size / 1048576).toFixed(1)} MB e o limite de envio deste servidor é ${(limite / 1048576).toFixed(0)} MB. Comprima o arquivo e tente de novo.`, 'erro'));

  let buffer;
  try {
    const r = await axios.get(anexo.url, { responseType: 'arraybuffer', timeout: 30000, maxContentLength: limite + 1024 });
    buffer = Buffer.from(r.data);
  } catch (e) {
    console.error('[LojaDesign] baixar arte:', e.message);
    return i.editReply(msg('Não consegui baixar a imagem enviada. Tente novamente.', 'erro'));
  }
  let ext = (m ? m[1] : (/^image\/(\w+)/i.exec(anexo.contentType || '') || [])[1] || 'png').toLowerCase();
  if (ext === 'jpeg') ext = 'jpg';
  const id = `art-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  try {
    fs.mkdirSync(PORT_DIR, { recursive: true });
    fs.writeFileSync(`${PORT_DIR}/${id}.${ext}`, buffer);
  } catch (e) {
    console.error('[LojaDesign] salvar arte:', e.message);
    return i.editReply(msg('Não consegui salvar o arquivo no disco do bot.', 'erro'));
  }
  const arte = { id, titulo, descricao, categoria: catId, arquivo: `${id}.${ext}`, createdAt: Date.now(), createdBy: i.user.id };
  portDB.set(id, arte);

  let aviso;
  if (portCanal(catId)) {
    try { await naFila(() => portPublicar(client, i.guild, arte)); aviso = `Publicada em <#${portCanal(catId)}>.`; }
    catch (e) { aviso = `Arte salva, mas não consegui publicar: ${e.message}. Corrija o canal e use **Reenviar artes**.`; }
  } else {
    aviso = `Arte salva. Defina o canal de **${code(nomeCategoria(catId))}** em Configurar Canais e use **Reenviar artes** para publicar.`;
  }
  return i.editReply(tela([
    T(`${ico('checker', 'sucesso')}**${cortar(code(titulo), 80)}** adicionada em \`${code(nomeCategoria(catId))}\`.`),
    T(aviso),
    row(
      btn({ id: 'ld:port:add', label: 'Adicionar outra', estilo: 3, emoji: ['_add_emoji'] }),
      btn({ id: 'ld:port', label: 'Portfólio', estilo: 2, emoji: ['_folder_emoji'] })
    )
  ], corSucesso()));
}

async function handlePortfolio(interaction, client, id) {
  // ───── botões ─────
  if (interaction.isButton()) {
    if (id === 'ld:port:quero') return abrirPedido(interaction, client, { doPortfolio: true });
    if (id === 'ld:port') return interaction.update(painelPortfolio());
    if (id === 'ld:pedidos') return interaction.update(painelPedidos());
    if (id === 'ld:port:add') return interaction.update(painelPortCategoria());
    if (id === 'ld:port:canais') return interaction.update(painelPortCanais());
    if (id === 'ld:port:novacat') {
      if (portCategorias().length >= PORT_MAX_CATEGORIAS) return reply(interaction, msg(`Limite de ${PORT_MAX_CATEGORIAS} categorias atingido.`, 'erro'));
      return interaction.showModal(portCatModal());
    }
    if (id === 'ld:port:resend') return interaction.update(confirmarReenvio());
    if (id === 'ld:port:resendok') {
      await interaction.update(tela([T(`## ${ico('loading', 'sincronizacao')}Reenviando artes…`), T('Isso pode levar alguns instantes (há uma pausa entre cada envio para respeitar o limite do Discord). Não feche esta tela.')]));
      const r = await naFila(() => portReenviar(client, interaction.guild)).catch(e => ({ ok: 0, falhas: [e.message], semCanal: [] }));
      const partes = [`\`${r.ok}\` arte(s) republicada(s).`];
      if (r.semCanal.length) partes.push(`Sem canal definido (puladas): ${r.semCanal.map(n => `\`${code(n)}\``).join(', ')}.`);
      if (r.falhas.length) partes.push(`Falhas:\n${r.falhas.slice(0, 8).map(f => `> ${cortar(code(f), 150)}`).join('\n')}`);
      return interaction.editReply(painelPortfolio(partes.join('\n')));
    }
    const pgApagar = parteId(id, 'ld:port:del:');
    if (pgApagar !== null) return interaction.update(painelPortApagar(pgApagar));
    const idApagar = parteId(id, 'ld:port:delok:');
    if (idApagar) {
      const a = portDB.get(idApagar);
      if (!a) return interaction.update(painelPortfolio('Essa arte já havia sido removida.'));
      await interaction.deferUpdate();
      await portApagar(client, a);
      return interaction.editReply(painelPortfolio(`Arte **${cortar(code(a.titulo), 80)}** apagada.`));
    }
    return;
  }

  // ───── menus de seleção ─────
  if (interaction.isStringSelectMenu() || interaction.isChannelSelectMenu()) {
    if (id === 'ld:sel:portcat') {
      const cat = interaction.values[0];
      if (!portCategorias().some(c => c.id === cat)) return reply(interaction, msg('Categoria não encontrada.', 'erro'));
      return interaction.showModal(portModal(cat));
    }
    if (id === 'ld:sel:portdel') {
      const a = portDB.get(interaction.values[0]);
      if (!a) return interaction.update(painelPortApagar(0));
      return interaction.update(confirmarApagarArte(a));
    }
    if (id === 'ld:sel:portcanalcat') {
      const cat = interaction.values[0];
      if (!portCategorias().some(c => c.id === cat)) return reply(interaction, msg('Categoria não encontrada.', 'erro'));
      return interaction.update(painelPortCanalEscolher(cat));
    }
    const catCanal = parteId(id, 'ld:sel:portcanal:');
    if (catCanal) {
      settingsDB.set(`portfolio.canais.${catCanal}`, interaction.values[0]);
      return interaction.update(painelPortCanais(`Canal de **${code(nomeCategoria(catCanal))}** definido: <#${interaction.values[0]}>.`));
    }
    return;
  }

  // ───── modais ─────
  if (interaction.isModalSubmit()) {
    const catAdd = parteId(id, 'ld:modal:portadd:');
    if (catAdd) return portAdicionar(interaction, client, catAdd);
    if (id === 'ld:modal:portcat') {
      const nome = interaction.fields.getTextInputValue('nome').trim();
      const novoId = slug(nome);
      const lista = portCategorias();
      if (!nome || novoId === 'cliente') return reply(interaction, msg('Informe um nome válido para a categoria.', 'erro'));
      if (lista.length >= PORT_MAX_CATEGORIAS) return reply(interaction, msg(`Limite de ${PORT_MAX_CATEGORIAS} categorias atingido.`, 'erro'));
      if (lista.some(c => c.id === novoId || c.nome.toLowerCase() === nome.toLowerCase())) return reply(interaction, msg('Já existe uma categoria com esse nome.', 'erro'));
      settingsDB.set('portfolio.categorias', [...lista, { id: novoId, nome }]);
      return responder(interaction, painelPortCanais(`Categoria **${code(nome)}** criada. Escolha-a no menu para definir o canal.`));
    }
  }
}

// ───────────────────────────── roteador de interações ─────────────────────────────

const ADMIN_BTNS = ['ld:services', 'ld:designers', 'ld:reports', 'ld:backadmin', 'ld:addservice', 'ld:editservice', 'ld:toggle-service', 'ld:commission', 'ld:panelcfg', 'ld:paneltext', 'ld:publishpanel', 'ld:clearrole', 'ld:logs', 'ld:logclear', 'ld:evento', 'ld:evtmsg', 'ld:evtvis', 'ld:evttoggle', 'ld:evttest', 'ld:cupons', 'ld:cupomadd'];
const ADMIN_SELECTS = ['ld:sel:role', 'ld:sel:adddesigner', 'ld:sel:rmdesigner', 'ld:sel:panelchannel', 'ld:sel:logadmin', 'ld:sel:evtcanal', 'ld:sel:evtestilo', 'ld:toggle-service-select', 'ld:edit-service-select', 'ld:sel:cupomdel'];
const ADMIN_MODALS = ['ld:modal:addservice', 'ld:modal:commission', 'ld:modal:paneltext', 'ld:modal:evtmsg', 'ld:modal:evtvis', 'ld:modal:cupomadd'];
const SEM_PERMISSAO = () => msg('Você não tem permissão para usar esta área.', 'erro');
const NAO_E_SEU = () => msg('Somente quem abriu este pedido pode usar esta opção.', 'erro');

// Partes do customId com id do pedido: "ld:acao:ORDERID"
const parteId = (id, prefixo) => (id.startsWith(prefixo) ? id.slice(prefixo.length) : null);

async function handle(interaction, client) {
  iniciarVerificador(client);
  if (interaction.channel?.isThread?.()) registrarAtividade(interaction.channelId);
  try {
    return await handleInterno(interaction, client);
  } catch (e) {
    console.error('[LojaDesign] Erro na interação', interaction.customId, e);
    // Sem isto, uma interação já adiada ficava "pensando" para sempre e o bot parecia não responder.
    const p = eph(msg('Ocorreu um erro ao processar esta opção. Tente novamente em instantes.', 'erro'));
    try {
      if (interaction.deferred || interaction.replied) await interaction.followUp(p);
      else await interaction.reply(p);
    } catch {}
  }
}

async function handleInterno(interaction, client) {
  const id = interaction.customId || '';

  // Portfólio do estúdio e atalho de pedidos (tudo admin, exceto o botão público "Quero um parecido").
  if (id === 'ld:port' || id === 'ld:pedidos' || id.startsWith('ld:port:') || id.startsWith('ld:sel:port') || id.startsWith('ld:modal:port')) {
    if (id !== 'ld:port:quero' && !isAdmin(interaction)) return reply(interaction, SEM_PERMISSAO());
    return handlePortfolio(interaction, client, id);
  }

  // ───── botões ─────
  if (interaction.isButton()) {
    if (ADMIN_BTNS.includes(id) && !isAdmin(interaction)) return reply(interaction, SEM_PERMISSAO());

    if (id === 'ld:services') return interaction.update(servicePanel());
    if (id === 'ld:designers') return interaction.update(designersPanel(client));
    if (id === 'ld:backadmin') return interaction.update(mainAdmin());
    if (id === 'ld:reports') return interaction.update(relatorio());
    if (id === 'ld:addservice') return interaction.showModal(serviceModal());
    if (id === 'ld:panelcfg') return interaction.update(painelPublicoCfg());
    if (id === 'ld:cupons') return interaction.update(painelCupons());
    if (id === 'ld:cupomadd') {
      if (cuponsDesign().length >= 25) return reply(interaction, msg('Limite de 25 cupons atingido. Exclua algum antes de criar outro.', 'erro'));
      return interaction.showModal(cupomAddModal());
    }
    if (id === 'ld:paneltext') return interaction.showModal(panelTextModal());

    // Logs e evento de compra
    if (id === 'ld:logs') return interaction.update(painelLogs());
    if (id === 'ld:evento') return interaction.update(painelEvento());
    if (id === 'ld:evtmsg') return interaction.showModal(eventoMsgModal());
    if (id === 'ld:evtvis') return interaction.showModal(eventoVisModal());
    if (id === 'ld:logclear') { settingsDB.set('logs', {}); return interaction.update(painelLogs()); }
    if (id === 'ld:evttoggle') {
      settingsDB.set('eventoCompra', { ...eventoSalvo(), ativo: !configEvento(eventoSalvo()).ativo });
      return interaction.update(painelEvento());
    }
    if (id === 'ld:evttest') {
      // Prévia só para quem clicou (ephemeral): mostra exatamente como o anúncio vai ficar.
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        const payload = await montarEventoCompra(eventoSalvo(), {
          userId: interaction.user.id,
          avatarURL: interaction.user.displayAvatarURL({ extension: 'png', size: 256 }),
          username: interaction.user.username,
          itens: [{ name: 'Logo profissional', price: 120 }, { name: 'Banner para redes sociais', price: 60 }],
          valor: 180,
          pedido: 'OA-TESTE',
          guild: interaction.guild,
          panelLink: linkPainelPublico(interaction.guildId)
        });
        return await interaction.editReply(payload);
      } catch (e) {
        console.error('[LojaDesign] Teste do evento:', e.message);
        return interaction.editReply(msg('Não consegui montar a prévia do evento. Confira a imagem e a cor configuradas.', 'erro'));
      }
    }

    if (id === 'ld:clearrole') { settingsDB.delete('designerRole'); return interaction.update(designersPanel(client)); }

    if (id === 'ld:editservice') {
      const list = all(servicesDB);
      if (!list.length) return reply(interaction, msg('Não existem serviços cadastrados para editar.', 'erro'));
      return reply(interaction, tela([
        T(`## ${ico('editar', '_lapis_emoji')}Editar serviço`),
        T('Selecione o serviço que deseja editar. Nome, preço, categoria e descrição podem ser alterados.'),
        select('ld:edit-service-select', 'Serviço', list.slice(0, 25).map(s => ({ label: cortar(`${s.active === false ? '[Pausado] ' : ''}${s.name}`, 100), value: s.id, description: cortar(`${money(s.price)} · ${s.category || 'Sem categoria'}`, 100) }))),
        list.length > 25 ? T(`-# Mostrando os 25 primeiros de ${list.length} serviços.`) : null
      ]));
    }

    if (id === 'ld:toggle-service') {
      const list = all(servicesDB);
      if (!list.length) return reply(interaction, msg('Não existem serviços cadastrados.', 'erro'));
      return reply(interaction, tela([
        T(`## ${ico('_change_emoji', 'card_stamp_emoji')}Ativar/desativar serviço`),
        T('Selecione o serviço para alternar entre ativo e pausado.'),
        select('ld:toggle-service-select', 'Serviço', list.map(s => ({ label: `${s.active === false ? '[Pausado] ' : ''}${s.name}`, value: s.id })))
      ]));
    }

    if (id === 'ld:commission') {
      const c = comissao();
      const m = new ModalBuilder().setCustomId('ld:modal:commission').setTitle('Comissão por pedido');
      m.addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('studio').setLabel('Percentual do estúdio').setStyle(TextInputStyle.Short).setRequired(true).setValue(String(c.studio))),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('designer').setLabel('Percentual do designer').setStyle(TextInputStyle.Short).setRequired(true).setValue(String(c.designer)))
      );
      return interaction.showModal(m);
    }

    if (id === 'ld:publishpanel') {
      const c = panelCfg();
      if (!c.channelId) return reply(interaction, msg('Escolha primeiro o canal do painel de vendas.', 'erro'));
      await interaction.deferUpdate();
      const channel = await interaction.guild.channels.fetch(c.channelId).catch(() => null);
      if (!channel || !channel.isTextBased() || !channel.send) return interaction.followUp(eph(msg('Não encontrei esse canal de texto no servidor. Escolha outro canal.', 'erro')));
      const payload = publicSalesPanel(interaction.guild.name);
      try {
        const antigo = settingsDB.get('publicPanel') || {};
        let enviado = null;
        if (antigo.channelId === channel.id && antigo.messageId) {
          const m = await channel.messages.fetch(antigo.messageId).catch(() => null);
          if (m) { await editar(m, payload); enviado = m; }
        }
        if (!enviado) enviado = await channel.send(payload);
        settingsDB.set('publicPanel', { guildId: interaction.guildId, channelId: channel.id, messageId: enviado.id, updatedAt: Date.now() });
      } catch (error) {
        console.error('[LojaDesign] Publicação do painel:', error.message);
        return interaction.followUp(eph(msg('Não consegui publicar nesse canal. Confira as permissões Ver Canal e Enviar Mensagens.', 'erro')));
      }
      await interaction.editReply(painelPublicoCfg());
      return interaction.followUp(eph(msg(`Painel de vendas publicado em <#${channel.id}>.`)));
    }

    // ── cliente: comprar ──
    if (id === 'ld:open-shop') return abrirPedido(interaction, client);

    // ── botões ligados a um pedido ──
    const m = /^ld:([a-z]+):(.+)$/.exec(id);
    if (m) {
      const [, acao, oid] = m;
      const order = getOrder(oid);
      if (!order) return reply(interaction, msg('Pedido não encontrado.', 'erro'));
      const doCliente = interaction.user.id === order.userId;

      if (acao === 'cupom') {
        if (!doCliente) return reply(interaction, NAO_E_SEU());
        if (!podeMexerCupom(order)) return reply(interaction, msg('Não é mais possível alterar o cupom deste pedido.', 'info'));
        return interaction.showModal(cupomUseModal(order));
      }

      if (acao === 'cupomrm') {
        if (!doCliente) return reply(interaction, NAO_E_SEU());
        if (!podeMexerCupom(order)) return reply(interaction, msg('Não é mais possível alterar o cupom deste pedido.', 'info'));
        if (!order.cupom) return reply(interaction, msg('Este pedido não tem cupom aplicado.', 'info'));
        removerCupom(order); saveOrder(order);
        await interaction.update(etapaPagamento(order));
        const t = await fetchThread(client, order); if (t) await atualizarCard(client, t, order);
        return;
      }

      if (acao === 'noref') {
        if (!doCliente) return reply(interaction, NAO_E_SEU());
        if (order.step !== 'referencia') return reply(interaction, msg('Esta etapa já foi concluída.', 'info'));
        order.step = 'pagamento'; order.referencias = []; saveOrder(order);
        await interaction.update(etapaPagamento(order));
        const t = await fetchThread(client, order); if (t) await atualizarCard(client, t, order);
        return;
      }

      if (acao === 'catback') {
        if (!doCliente) return reply(interaction, NAO_E_SEU());
        order.catAtual = null; saveOrder(order);
        return interaction.update(etapaServico(order));
      }

      if (acao === 'limpar') {
        if (!doCliente) return reply(interaction, NAO_E_SEU());
        if (!['servico', 'briefing'].includes(order.step)) return reply(interaction, msg('Esta etapa já foi concluída.', 'info'));
        order.carrinho = []; saveOrder(order);
        return interaction.update(etapaServico(order, order.catAtual || undefined));
      }

      if (acao === 'cont') {
        if (!doCliente) return reply(interaction, NAO_E_SEU());
        if (!['servico', 'briefing'].includes(order.step)) return reply(interaction, msg('Esta etapa já foi concluída.', 'info'));
        const itens = carrinhoItens(order);
        if (!itens.length) return interaction.update(etapaServico(order, order.catAtual || undefined));
        // Congela a lista e o total no pedido (preço da época; mudanças futuras no catálogo não alteram o pedido).
        order.items = itens;
        order.serviceId = itens[0].id;
        order.serviceName = cortar(itens.map(x => x.name).join(' + '), 100);
        order.category = cortar([...new Set(itens.map(x => x.category))].join(', '), 100);
        order.price = totalItens(itens);
        order.step = 'briefing'; saveOrder(order);
        return interaction.showModal(briefingModal(order));
      }

      if (acao === 'proof') {
        if (!doCliente) return reply(interaction, NAO_E_SEU());
        if (order.status !== 'Aguardando pagamento') return reply(interaction, msg(`Este pedido já está em \`${order.status}\`.`, 'info'));
        order.status = 'Comprovante enviado'; saveOrder(order);
        await interaction.deferUpdate();
        const pedido = tela([
          T(`## ${ico('aviso', 'information_emoji')}Pagamento aguardando aprovação`),
          T(`> **Pedido:** \`${order.id}\`\n> **Serviço:** \`${code(order.serviceName)}\`\n> **Valor:** \`${money(order.price)}\`\n> **Cliente:** <@${order.userId}>`),
          SEP(),
          T('-# Revise o pagamento manualmente antes de aprovar.'),
          row(
            btn({ id: `ld:approve:${order.id}`, label: 'Aprovar pagamento', estilo: 3, emoji: ['checker'] }),
            btn({ id: `ld:reject:${order.id}`, label: 'Recusar', estilo: 4, emoji: ['negative'] })
          )
        ]);
        if (config.owner) await dm(client, config.owner, pedido);
        const t = await fetchThread(client, order);
        // Também vai no tópico (só administradores conseguem aprovar), caso as DMs do dono estejam fechadas.
        if (t?.isThread?.()) { await atualizarCard(client, t, order); await t.send(pedido).catch(() => {}); }
        return interaction.editReply(tela([
          T(`## ${ico('checker')}Comprovante informado`),
          T(`Seu pagamento do pedido \`${order.id}\` será validado pela administração. O pedido avança sozinho assim que for aprovado.`)
        ], corSucesso()));
      }

      if (acao === 'approve' || acao === 'reject') {
        if (!isAdmin(interaction)) return reply(interaction, SEM_PERMISSAO());
        if (!PROXIMO_APOS_PAGO.includes(order.status)) return interaction.update(msg(`O pedido \`${order.id}\` já foi processado (\`${order.status}\`).`, 'info'));
        const aprovar = acao === 'approve';
        order.status = aprovar ? 'Pago' : 'Pagamento recusado'; order.paidAt = aprovar ? Date.now() : null; saveOrder(order);
        await interaction.deferUpdate();
        const t = await fetchThread(client, order);
        if (aprovar) await colocarEmFila(client, order, { avisarAdmin: false });
        else {
          if (t) await atualizarCard(client, t, order);
          await dm(client, order.userId, msg(`Seu pagamento do pedido \`${order.id}\` foi recusado. Entre em contato com a administração.`, 'erro'));
          if (t?.isThread?.()) await t.send(comMencao(msg(`O pagamento do pedido \`${order.id}\` foi recusado pela administração.`, 'erro'), `<@${order.userId}>`)).catch(() => {});
        }
        return interaction.editReply(msg(`Pedido \`${order.id}\`: **${order.status}**.`, aprovar ? 'ok' : 'erro'));
      }

      if (acao === 'copy') {
        if (!doCliente && !ehDesigner(interaction)) return reply(interaction, NAO_E_SEU());
        if (!order.pixCopyPaste) return reply(interaction, msg('Não há código Pix ativo neste pedido.', 'info'));
        return interaction.reply({ content: order.pixCopyPaste, flags: MessageFlags.Ephemeral });
      }

      if (acao === 'repay') {
        if (!doCliente) return reply(interaction, NAO_E_SEU());
        if (order.status !== 'Aguardando pagamento') return reply(interaction, msg(`Este pedido já está em \`${order.status}\`.`, 'info'));
        await interaction.deferUpdate();
        const atual = ordersDB.get(order.id);
        if (!atual || atual.status !== 'Aguardando pagamento') return;
        const st = atual.paymentId ? await consultarPagamento(atual.paymentMode, atual.paymentId) : 'dead';
        const depois = ordersDB.get(order.id);
        if (!depois || depois.status !== 'Aguardando pagamento') return;
        if (st === 'paid') {
          depois.status = 'Pago'; depois.paidAt = Date.now(); saveOrder(depois);
          await interaction.editReply({ ...tela([T(`${ico('checker')}Pagamento confirmado! Seu pedido entrou na fila.`)], corSucesso()), files: [] });
          return colocarEmFila(client, depois);
        }
        if (st !== 'dead') guardarAnterior(depois, depois.paymentMode, depois.paymentId); // continua sendo vigiado
        await reabrirSelecao(client, depois, null);
        return;
      }

      if (acao === 'claim') return assumirPedido(interaction, client, order);
      if (acao === 'release') {
        if (!ehDesigner(interaction)) return reply(interaction, msg('Somente designers podem liberar pedidos.', 'erro'));
        return liberarPedido(interaction, client, order);
      }
      if (acao === 'preview') return enviarPrevia(interaction, client, order);
      if (acao === 'pvcancel') {
        if (order.designerId !== interaction.user.id && !isAdmin(interaction)) return reply(interaction, SEM_PERMISSAO());
        order.previewAguardando = null; saveOrder(order);
        return interaction.update(msg('Envio de prévia cancelado.', 'info'));
      }
      if (acao === 'pvlike') {
        if (!doCliente) return reply(interaction, NAO_E_SEU());
        return aprovarPrevia(interaction, client, order);
      }
      if (acao === 'pvchange' || acao === 'pvdislike') {
        if (!doCliente) return reply(interaction, NAO_E_SEU());
        if (order.status !== 'Prévia enviada') return reply(interaction, msg('Esta prévia não está mais disponível para avaliação.', 'info'));
        return interaction.showModal(modalRevisao(order, acao === 'pvchange' ? 'change' : 'dislike'));
      }
      if (acao === 'approvepreview') return aprovarPrevia(interaction, client, order);
      if (acao === 'finish') return finalizarPedido(interaction, client, order);

      if (acao === 'pdesign') {
        if (!ehDesigner(interaction)) return reply(interaction, msg('O Painel do Design é exclusivo da equipe de design.', 'erro'));
        return reply(interaction, painelDesign(order));
      }
      if (acao === 'pmember') {
        if (!doCliente && !ehDesigner(interaction)) return reply(interaction, NAO_E_SEU());
        return reply(interaction, painelMembro(order));
      }
      if (acao === 'info') {
        if (!doCliente && !ehDesigner(interaction)) return reply(interaction, NAO_E_SEU());
        const t = interaction.channel?.isThread?.() ? interaction.channel : await fetchThread(client, order);
        return reply(interaction, painelInfo(order, t));
      }

      if (acao === 'call') {
        if (!doCliente) return reply(interaction, NAO_E_SEU());
        const resta = COOLDOWN_CHAMAR_MS - (Date.now() - (order.lastCall || 0));
        if (resta > 0) return reply(interaction, msg(`O designer já foi chamado recentemente. Tente de novo <t:${Math.floor((Date.now() + resta) / 1000)}:R>.`, 'erro'));
        order.lastCall = Date.now(); saveOrder(order);
        await interaction.deferUpdate();
        const t = await fetchThread(client, order);
        if (t?.isThread?.()) await t.send(comMencao(tela([T(`## ${ico('sino', '_notify_emoji')}Cliente chamando`), T(`${interaction.user} está pedindo a atenção ${order.designerId ? 'do designer responsável' : 'da equipe de design'}.`)]), order.designerId ? `<@${order.designerId}>` : alvoFila())).catch(() => {});
        return interaction.editReply(painelMembro(order, 'Designer chamado.'));
      }

      if (acao === 'remind') {
        if (order.designerId !== interaction.user.id && !isAdmin(interaction)) return reply(interaction, msg('Somente o designer responsável pode lembrar o cliente.', 'erro'));
        const resta = COOLDOWN_LEMBRAR_MS - (Date.now() - (order.lastRemind || 0));
        if (resta > 0) return reply(interaction, msg(`Aguarde ${Math.ceil(resta / 1000)}s para lembrar o cliente novamente.`, 'erro'));
        order.lastRemind = Date.now(); saveOrder(order);
        await interaction.deferUpdate();
        const t = await fetchThread(client, order);
        if (t?.isThread?.()) await t.send(comMencao(tela([T(`## ${ico('_notify_emoji', 'sino')}Lembrete do designer`), T(`${interaction.user} está aguardando a sua resposta neste pedido.`)]), `<@${order.userId}>`)).catch(() => {});
        return interaction.editReply(painelDesign(order, 'Cliente lembrado.'));
      }

      if (acao === 'html') {
        if (!doCliente && !ehDesigner(interaction)) return reply(interaction, NAO_E_SEU());
        return gerarHtml(interaction, client, order);
      }

      if (acao === 'closereason') {
        if (!podeFecharPedido(interaction, order)) return reply(interaction, msg('Somente o designer responsável ou um administrador pode fechar este pedido.', 'erro'));
        const modal = new ModalBuilder().setCustomId(`ld:modal:closereason:${order.id}`).setTitle('Fechar pedido com motivo');
        modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('motivo').setLabel('Motivo do fechamento').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(400)));
        return interaction.showModal(modal);
      }

      if (acao === 'close') {
        if (!podeFecharPedido(interaction, order)) {
          return reply(interaction, msg(doCliente ? 'Pedidos pagos só podem ser fechados pelo designer responsável ou por um administrador.' : 'Somente o designer responsável ou um administrador pode fechar este pedido.', 'erro'));
        }
        return reply(interaction, confirmarFechar(order));
      }

      if (acao === 'closeyes') {
        if (!podeFecharPedido(interaction, order)) return interaction.update(msg('Você não pode mais fechar este pedido.', 'erro'));
        await interaction.update(msg('Encerrando o pedido...', 'info'));
        const t = await fetchThread(client, order);
        return encerrarPedido(client, order, t, interaction.user, null);
      }
    }

    if (id === 'ld:closeno') return interaction.update(msg('Fechamento cancelado.', 'info'));
    return;
  }

  // ───── menus de seleção (texto, usuário, cargo e canal) ─────
  if (interaction.isStringSelectMenu() || interaction.isUserSelectMenu() || interaction.isRoleSelectMenu() || interaction.isChannelSelectMenu()) {
    if (ADMIN_SELECTS.includes(id) && !isAdmin(interaction)) return reply(interaction, SEM_PERMISSAO());

    if (id === 'ld:sel:cupomdel') {
      const nome = interaction.values[0];
      salvarCupons(cuponsDesign().filter(c => String(c.nome).toLowerCase() !== String(nome).toLowerCase()));
      return interaction.update(painelCupons(`Cupom \`${code(nome)}\` excluído.`));
    }

    if (id === 'ld:sel:role') {
      settingsDB.set('designerRole', interaction.values[0]);
      return interaction.update(designersPanel(client));
    }
    if (id === 'ld:sel:adddesigner') {
      const d = designersIds();
      for (const uid of interaction.values) {
        const u = interaction.users?.get(uid);
        if (u?.bot) continue;
        if (!d.includes(uid)) d.push(uid);
      }
      settingsDB.set('designers', d);
      return interaction.update(designersPanel(client));
    }
    if (id === 'ld:sel:rmdesigner') {
      settingsDB.set('designers', designersIds().filter(x => x !== interaction.values[0]));
      return interaction.update(designersPanel(client));
    }
    if (id === 'ld:sel:logadmin') {
      settingsDB.set('logs', { ...logsCfg(), adminChannel: interaction.values[0] });
      return interaction.update(painelLogs());
    }
    if (id === 'ld:sel:evtcanal') {
      settingsDB.set('logs', { ...logsCfg(), eventChannel: interaction.values[0] });
      return interaction.update(painelLogs());
    }
    if (id === 'ld:sel:evtestilo') {
      const novo = ESTILOS_EVENTO[interaction.values[0]] ? interaction.values[0] : 'embed';
      settingsDB.set('eventoCompra', { ...eventoSalvo(), estilo: novo });
      return interaction.update(painelEvento());
    }
    if (id === 'ld:sel:panelchannel') {
      settingsDB.set('panelConfig', { ...panelCfg(), channelId: interaction.values[0] });
      return interaction.update(painelPublicoCfg());
    }
    if (id === 'ld:edit-service-select') {
      const s = servicesDB.get(interaction.values[0]);
      if (!s) return reply(interaction, msg('Serviço não encontrado.', 'erro'));
      return interaction.showModal(serviceModal(s));
    }
    if (id === 'ld:toggle-service-select') {
      const s = servicesDB.get(interaction.values[0]);
      if (!s) return reply(interaction, msg('Serviço não encontrado.', 'erro'));
      s.active = s.active === false; servicesDB.set(s.id, s);
      return interaction.update(msg(`Serviço **${s.name}**: ${s.active ? 'ativo' : 'pausado'}.`));
    }

    const m = /^ld:([a-z]+):(.+)$/.exec(id);
    if (!m) return;
    const [, acao, oid] = m;
    const order = getOrder(oid);
    if (!order) return reply(interaction, msg('Pedido não encontrado.', 'erro'));
    const doCliente = interaction.user.id === order.userId;

    if (acao === 'cat') {
      if (!doCliente) return reply(interaction, NAO_E_SEU());
      if (order.step !== 'servico') return reply(interaction, msg('Esta etapa já foi concluída.', 'info'));
      order.catAtual = interaction.values[0]; saveOrder(order);
      return interaction.update(etapaServico(order, order.catAtual));
    }

    if (acao === 'svc') {
      if (!doCliente) return reply(interaction, NAO_E_SEU());
      if (!['servico', 'briefing'].includes(order.step)) return reply(interaction, msg('Esta etapa já foi concluída.', 'info'));
      // O menu mostra um grupo (a categoria aberta, ou até 25 serviços). A seleção substitui só o que é desse grupo,
      // então serviços escolhidos em outras categorias continuam no carrinho.
      const todos = serviceList();
      const grupo = order.catAtual ? todos.filter(x => x.category === order.catAtual) : todos;
      const noMenu = new Map(grupo.slice(0, 25).map(x => [x.id, x]));
      const escolhidos = [...new Set(interaction.values)].filter(v => noMenu.has(v));
      const resto = (Array.isArray(order.carrinho) ? order.carrinho : []).filter(v => !noMenu.has(v));
      order.carrinho = [...resto, ...escolhidos]; saveOrder(order);
      return interaction.update(etapaServico(order, order.catAtual || undefined));
    }

    if (acao === 'pay') {
      if (!doCliente) return reply(interaction, NAO_E_SEU());
      if (order.step !== 'pagamento' || order.status !== 'Configurando') return reply(interaction, msg('O pagamento deste pedido já foi iniciado.', 'info'));
      const method = interaction.values[0];
      if (!existingPaymentMethods().map(x => x.value).includes(method)) return reply(interaction, msg('Esta forma de pagamento não está ativa em Configurações Gerais > Formas de Pagamento.', 'erro'));
      order.method = method; order.paymentMode = method; order.status = 'Aguardando pagamento'; saveOrder(order);
      const sincronizar = () => fetchThread(client, order).then(t => t && atualizarCard(client, t, order)).catch(() => {});

      if (method === 'pixManual') {
        const pix = {
          key: configuracao.get('pagamentos.SemiAutomatico.pix') || configuracao.get('pagamentos.imap.chavepiximap') || '',
          beneficiary: configuracao.get('pagamentos.SemiAutomatico.nome') || '',
          city: configuracao.get('pagamentos.SemiAutomatico.cidade') || ''
        };
        await interaction.update(pixManualTela(order, pix));
        return sincronizar();
      }

      await interaction.update(tela([T(`${ico('loading')}Gerando pagamento...`)]));
      const r = await criarPagamentoAuto(interaction, order, method);
      if (!r.ok) {
        // Falhou: o cliente volta para a escolha da forma de pagamento (antes o pedido ficava travado).
        order.status = 'Configurando'; order.step = 'pagamento'; order.method = null; order.paymentMode = null; order.lastActivityAt = Date.now(); saveOrder(order);
        sincronizar();
        return interaction.editReply({ ...etapaPagamento(order, r.erro), files: [] });
      }
      sincronizar();
      try {
        await interaction.editReply(pixAutoTela(interaction.user, ordersDB.get(order.id)));
      } catch (errQR) {
        // Servidor com upload de arquivos limitado (erro 400001): reenvia sem o QR Code, so com o Pix copia e cola.
        const limitado = errQR && (errQR.code === 400001 || /file uploads has been limited/i.test(String(errQR.message || '')));
        if (!limitado) throw errQR;
        console.log('[LojaDesign] Upload de arquivos limitado neste servidor, enviando somente o Pix copia e cola (sem QR Code).');
        await interaction.editReply({ ...pixAutoTela(interaction.user, ordersDB.get(order.id), true), files: [] });
      }
      iniciarVerificador(client);
      return;
    }

    // ── painéis do tópico: adicionar/remover pessoas, resposta rápida ──
    if (['padd', 'prem', 'madd', 'mrem', 'quick'].includes(acao)) {
      const doDesign = acao === 'padd' || acao === 'prem' || acao === 'quick';
      if (doDesign ? !ehDesigner(interaction) : (!doCliente && !ehDesigner(interaction))) return reply(interaction, SEM_PERMISSAO());
      const painel = doDesign ? painelDesign : painelMembro;
      const t = await fetchThread(client, order);
      if (!t?.isThread?.()) return reply(interaction, msg('Não encontrei o tópico deste pedido.', 'erro'));

      if (acao === 'quick') {
        if (order.designerId !== interaction.user.id && !isAdmin(interaction)) return interaction.update(painelDesign(order, 'Somente o designer responsável usa respostas rápidas.'));
        const r = RESPOSTAS_RAPIDAS[interaction.values[0]];
        if (!r) return;
        await t.send(comMencao(tela([T(r.texto)]), `<@${order.userId}>`)).catch(() => {});
        return interaction.update(painelDesign(order, 'Resposta enviada ao cliente.'));
      }

      const protegidos = new Set([order.userId, order.designerId, client.user.id].filter(Boolean));
      if (acao === 'padd' || acao === 'madd') {
        let n = 0;
        for (const uid of interaction.values) {
          if (interaction.users?.get(uid)?.bot) continue;
          if (await t.members.add(uid).then(() => true).catch(() => false)) n++;
        }
        return interaction.update(painel(order, n ? `${n} pessoa(s) adicionada(s) ao pedido.` : 'Não consegui adicionar essas pessoas.'));
      }
      let n = 0;
      for (const uid of interaction.values) {
        if (protegidos.has(uid)) continue;
        if (await t.members.remove(uid).then(() => true).catch(() => false)) n++;
      }
      return interaction.update(painel(order, n ? `${n} pessoa(s) removida(s) do pedido.` : 'Nada removido (o cliente e o designer não podem ser removidos).'));
    }
    return;
  }

  // ───── modais ─────
  if (interaction.isModalSubmit()) {
    if (ADMIN_MODALS.includes(id) && !isAdmin(interaction)) return reply(interaction, SEM_PERMISSAO());

    if (id === 'ld:modal:evtmsg') {
      const g = k => interaction.fields.getTextInputValue(k).trim();
      if (!g('titulo') || !g('mensagem')) return reply(interaction, msg('Título e mensagem não podem ficar vazios.', 'erro'));
      settingsDB.set('eventoCompra', { ...eventoSalvo(), titulo: g('titulo'), mensagem: g('mensagem'), rodape: g('rodape') });
      return responder(interaction, painelEvento('-# Mensagem salva. Use **Enviar teste** para ver como ficou.'));
    }
    if (id === 'ld:modal:evtvis') {
      const g = k => interaction.fields.getTextInputValue(k).trim();
      const cor_ = g('cor'); const imagem = g('imagem');
      if (cor_ && !hexOk(cor_)) return reply(interaction, msg('Informe uma cor hexadecimal válida, como #7464ff.', 'erro'));
      if (imagem && !urlOk(imagem)) return reply(interaction, msg('A imagem precisa ser um link que comece com http:// ou https://.', 'erro'));
      settingsDB.set('eventoCompra', { ...eventoSalvo(), cor: cor_ ? hexNorm(cor_) : '', imagem, botao: g('botao') });
      return responder(interaction, painelEvento('-# Visual salvo. Use **Enviar teste** para ver como ficou.'));
    }

    if (id === 'ld:modal:paneltext') {
      const g = k => interaction.fields.getTextInputValue(k).trim();
      const cor_ = g('color'); const banner = g('banner');
      if (cor_ && !hexOk(cor_)) return reply(interaction, msg('Informe uma cor hexadecimal válida, como #7464ff.', 'erro'));
      if (banner && !urlOk(banner)) return reply(interaction, msg('O banner precisa ser um link que comece com http:// ou https://.', 'erro'));
      settingsDB.set('panelConfig', { ...panelCfg(), title: g('title'), description: g('description'), banner, color: cor_ ? hexNorm(cor_) : '', buttonLabel: g('button') });
      return responder(interaction, painelPublicoCfg());
    }

    if (id === 'ld:modal:addservice') {
      const name = interaction.fields.getTextInputValue('name').trim();
      const price = Number(interaction.fields.getTextInputValue('price').replace(/\./g, '').replace(',', '.'));
      const category = interaction.fields.getTextInputValue('category').trim();
      const description = interaction.fields.getTextInputValue('description') || '';
      if (!Number.isFinite(price) || price <= 0) return reply(interaction, msg('Informe um preço válido maior que zero.', 'erro'));
      const sid = `svc-${Date.now().toString(36)}`;
      servicesDB.set(sid, { id: sid, name, price, category, description, active: true, createdAt: Date.now() });
      return responder(interaction, servicePanel());
    }

    const sidEditar = parteId(id, 'ld:modal:editservice:');
    if (sidEditar) {
      if (!isAdmin(interaction)) return reply(interaction, SEM_PERMISSAO());
      const atual = servicesDB.get(sidEditar);
      if (!atual) return reply(interaction, msg('Serviço não encontrado. Ele pode ter sido removido.', 'erro'));
      const name = interaction.fields.getTextInputValue('name').trim();
      const price = Number(interaction.fields.getTextInputValue('price').replace(/\./g, '').replace(',', '.'));
      const category = interaction.fields.getTextInputValue('category').trim();
      const description = (interaction.fields.getTextInputValue('description') || '').trim();
      if (!name || !category) return reply(interaction, msg('Nome e categoria não podem ficar vazios.', 'erro'));
      if (!Number.isFinite(price) || price <= 0) return reply(interaction, msg('Informe um preço válido maior que zero.', 'erro'));
      // Mantém id, status (ativo/pausado) e data de criação; pedidos já abertos guardam o nome/preço da época.
      servicesDB.set(atual.id, { ...atual, name, price, category, description, updatedAt: Date.now() });
      return responder(interaction, servicePanel());
    }

    if (id === 'ld:modal:commission') {
      const studio = Number(interaction.fields.getTextInputValue('studio'));
      const designer = Number(interaction.fields.getTextInputValue('designer'));
      if (!Number.isFinite(studio) || !Number.isFinite(designer) || studio < 0 || designer < 0 || studio > 100 || designer > 100 || Math.round(studio + designer) !== 100) return reply(interaction, msg('Os percentuais devem ser válidos e somar exatamente 100%.', 'erro'));
      settingsDB.set('commission', { studio, designer });
      return reply(interaction, msg(`Comissão salva: estúdio ${studio}% · designer ${designer}%.`));
    }

    if (id === 'ld:modal:cupomadd') {
      const f = k => interaction.fields.getTextInputValue(k).trim();
      const num = s => Number(String(s).replace(',', '.'));
      const nome = f('nome');
      const pct = num(f('pct'));
      const dias = f('dias') === '' ? 0 : num(f('dias'));
      const limiteTxt = f('limite');
      const cargo = f('cargo');
      if (nome.length < 2 || /\s/.test(nome)) return reply(interaction, msg('O nome do cupom precisa ter pelo menos 2 caracteres e não pode ter espaços. Ex.: `DESIGN10`.', 'erro'));
      if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) return reply(interaction, msg('O desconto precisa ser maior que 0% e menor que 100%.', 'erro'));
      if (!Number.isFinite(dias) || dias < 0 || dias > 3650) return reply(interaction, msg('A validade precisa ser um número de dias entre 0 e 3650 (0 = nunca expira).', 'erro'));
      let limite = null;
      if (limiteTxt !== '') {
        limite = Number(limiteTxt);
        if (!Number.isInteger(limite) || limite < 1) return reply(interaction, msg('O limite de usos precisa ser um número inteiro maior que zero (ou deixe em branco para ilimitado).', 'erro'));
      }
      if (cargo !== '') {
        const r = /^\d{15,22}$/.test(cargo) ? await interaction.guild?.roles.fetch(cargo).catch(() => null) : null;
        if (!r) return reply(interaction, msg('Não encontrei esse cargo neste servidor. Informe o ID numérico do cargo (ou deixe em branco).', 'erro'));
      }
      if (achaCupom(nome)) return reply(interaction, msg(`Já existe um cupom chamado \`${code(nome)}\`.`, 'erro'));
      if (cuponsDesign().length >= 25) return reply(interaction, msg('Limite de 25 cupons atingido. Exclua algum antes de criar outro.', 'erro'));
      salvarCupons([...cuponsDesign(), {
        nome, pct, usos: 0, createdAt: Date.now(),
        expiraEm: dias > 0 ? Date.now() + Math.round(dias * 24 * 60 * 60 * 1000) : null,
        limite, cargo: cargo || null
      }]);
      return responder(interaction, painelCupons(`Cupom \`${code(nome)}\` criado: ${pctTxt(pct)}% de desconto.`));
    }

    const oidCupom = parteId(id, 'ld:modal:cupomuse:');
    if (oidCupom) {
      const order = getOrder(oidCupom);
      if (!order) return reply(interaction, msg('Pedido não encontrado.', 'erro'));
      if (order.userId !== interaction.user.id) return reply(interaction, NAO_E_SEU());
      if (!podeMexerCupom(order)) return reply(interaction, msg('Não é mais possível alterar o cupom deste pedido.', 'info'));
      if (order.cupom) return reply(interaction, msg('Este pedido já tem um cupom aplicado. Remova-o antes de usar outro.', 'info'));
      const c = achaCupom(interaction.fields.getTextInputValue('codigo'));
      const erro = validarCupom(c, interaction, order);
      if (erro) return reply(interaction, msg(erro, 'erro'));
      aplicarCupom(order, c); saveOrder(order);
      await responder(interaction, etapaPagamento(order));
      const t = await fetchThread(client, order); if (t) await atualizarCard(client, t, order);
      return;
    }

    const oid = parteId(id, 'ld:modal:briefing:');
    if (oid) {
      const order = getOrder(oid);
      if (!order) return reply(interaction, msg('Pedido não encontrado.', 'erro'));
      if (order.userId !== interaction.user.id) return reply(interaction, NAO_E_SEU());
      if (order.step !== 'briefing') return reply(interaction, msg('Esta etapa já foi concluída.', 'info'));
      const f = k => interaction.fields.getTextInputValue(k).trim();
      order.brief = { project: f('project'), colors: f('colors'), diff: f('diff') };
      order.briefing = `Projeto: ${order.brief.project}\nCores: ${order.brief.colors || 'Não informado'}\nDiferenciais: ${order.brief.diff || 'Não informado'}`;
      order.step = 'referencia'; saveOrder(order);
      order.stepMsgId = interaction.message?.id || order.stepMsgId; saveOrder(order);
      await interaction.update(etapaReferencia(order));
      const t = await fetchThread(client, order); if (t) await atualizarCard(client, t, order);
      return;
    }

    const oidRev = parteId(id, 'ld:modal:pvchange:') || parteId(id, 'ld:modal:pvdislike:');
    if (oidRev) {
      const order = getOrder(oidRev);
      if (!order) return reply(interaction, msg('Pedido não encontrado.', 'erro'));
      if (order.userId !== interaction.user.id) return reply(interaction, NAO_E_SEU());
      if (order.status !== 'Prévia enviada') return reply(interaction, msg('Esta prévia não está mais disponível para avaliação.', 'info'));
      return registrarRevisao(interaction, client, order, id.startsWith('ld:modal:pvchange:') ? 'change' : 'dislike', interaction.fields.getTextInputValue('texto').trim());
    }

    const oidFechar = parteId(id, 'ld:modal:closereason:');
    if (oidFechar) {
      const order = getOrder(oidFechar);
      if (!order) return reply(interaction, msg('Pedido não encontrado.', 'erro'));
      if (!podeFecharPedido(interaction, order)) return reply(interaction, msg('Somente o designer responsável ou um administrador pode fechar este pedido.', 'erro'));
      await interaction.reply(eph(msg('Encerrando o pedido...', 'info')));
      const t = await fetchThread(client, order);
      return encerrarPedido(client, order, t, interaction.user, interaction.fields.getTextInputValue('motivo').trim());
    }
  }
}

async function publishPublicPanel(client, guild, channelId) {
  const cfg = panelCfg();
  const targetId = channelId || cfg.channelId;
  if (!targetId) throw new Error('Configure o canal do painel público primeiro.');
  const channel = guild?.channels?.cache?.get(targetId) || await client.channels.fetch(targetId).catch(() => null);
  if (!channel || !channel.isTextBased?.() || !channel.send || channel.guild?.id !== guild?.id) throw new Error('O canal selecionado não é um canal de texto válido deste servidor.');
  const payload = publicSalesPanel(guild.name);
  const previous = settingsDB.get('publicPanel') || {};
  let message = null;
  if (previous.channelId === channel.id && previous.messageId) {
    const old = await channel.messages.fetch(previous.messageId).catch(() => null);
    if (old) { await editar(old, payload); message = old; }
  }
  if (!message) message = await channel.send(payload);
  settingsDB.set('publicPanel', { guildId: guild.id, channelId: channel.id, messageId: message.id, updatedAt: Date.now() });
  return { channelId: channel.id, messageId: message.id, updated: !!(previous.channelId === channel.id && previous.messageId === message.id) };
}

module.exports = { handle, mainAdmin, receberReferencia, registrarAtividade, iniciarVerificador, publishPublicPanel };
