'use strict';
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Ponte Dashboard → Bot. O bot NÃO abre porta nenhuma: ele é quem pergunta, de tempos em tempos, assinando com a
// mesma chave por-bot que já usa para enviar vendas (api_key.json / link.json).
//
// A cada ciclo (POST /api/public/bot/config/sync):
//   bot  → dashboard:  manifesto dos módulos (só quando muda) · estado atual (só quando muda) · canais/cargos do servidor
//                      (de tempos em tempos) · resultado dos comandos já aplicados (acks)
//   dash → bot:        comandos pendentes ("grave estes valores neste módulo"), num envelope ASSINADO
//
// Segurança:
//   • Resposta assinada (HMAC com a chave do bot) + nonce da requisição: um proxy/atacante no meio não injeta comando
//     nem reaproveita resposta antiga.
//   • Só chaves do registro (DashboardModules) são gravadas, e só depois de validadas aqui no bot.
//   • Segredos (tokens de pagamento) nunca saem do bot: o estado informa apenas "está definido: sim/não".
//   • Nada de valor em log: só nome do módulo e das chaves alteradas.
//   • Qualquer falha é engolida e vira nova tentativa com espera crescente; nunca derruba o bot.
//
// LONG POLLING (entrega praticamente instantânea)
//   Quando não há nada pendente do lado do bot (sem acks para entregar, sem reenvio pedido), o pedido leva
//   `waitMs` (+ `lp: 1`): "pode segurar esta resposta até chegar comando". Se a Dashboard suporta, ela segura a
//   conexão e responde NA HORA em que um comando entra na fila (ou com lista vazia ao fim do prazo), sinalizando
//   `lp: 1` dentro do payload assinado. O bot então reconsulta imediatamente, sem esperar o intervalo.
//   Se a Dashboard não suporta (ignora `waitMs`, não devolve `lp: 1`), tudo funciona como antes, no ritmo de
//   `nextPollMs`. Se ela devolver respostas vazias rápido demais mesmo dizendo `lp: 1`, o bot desiste do modo
//   espera por um tempo (sem laço de consultas).
//
// PERSISTÊNCIA (DataBaseJson/dashboard_sync_state.json)
//   Acks ainda não entregues e ids de comandos já aplicados sobrevivem a reinício: se o bot cair depois de aplicar
//   e antes de confirmar, a Dashboard reenvia o comando e o bot responde "ok, duplicado" sem aplicar de novo.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { readDashboardConfig } = require('./DashboardConfig');
const { postSigned } = require('./DashboardHttp');
const Modules = require('./DashboardModules');

const SYNC_PATH = '/api/public/bot/config/sync';
const INTERVAL_MS = 15_000;          // ciclo normal
const FAST_MS = 800;                 // logo depois de aplicar comandos (devolve o novo estado rápido)
const MAX_BACKOFF_MS = 5 * 60_000;
const STATE_REFRESH_MS = 10 * 60_000; // reenvia o estado completo de tempos em tempos mesmo sem mudança
const GUILD_REFRESH_MS = 30 * 60_000;
const MAX_SKEW_MS = 5 * 60_000;
const MIN_POLL_MS = 1_500;          // a Dashboard pode sugerir outro intervalo (rápido só com a tela aberta); sempre dentro destes limites
const MAX_POLL_MS = 120_000;
const MAX_COMMANDS_PER_CYCLE = 20;
const LONG_POLL_WAIT_MS = 25_000;      // quanto o bot pede para a Dashboard segurar a resposta (abaixo do timeout de proxies)
const LONG_POLL_MARGIN_MS = 10_000;    // folga do timeout do pedido sobre o tempo de espera
const LP_RETRY_MS = 100;               // reconsulta depois de uma resposta de long polling
const LP_FAST_EMPTY_MS = 2_000;        // resposta vazia mais rápida que isto, mesmo com lp:1, conta como "não está segurando"
const LP_MAX_FAST_EMPTY = 3;           // quantas seguidas até suspender o modo espera
const LP_SUSPEND_MS = 5 * 60_000;      // por quanto tempo fica suspenso
const RECENT_TTL_MS = 30 * 60_000;
const MAX_PERSISTED_ACKS = 200;
const STATE_FILE = path.join(__dirname, '..', 'DataBaseJson', 'dashboard_sync_state.json');
const MAX_CHANNELS = 500;
const MAX_ROLES = 250;
const TEXT_CHANNEL_TYPES = new Set([0, 5]); // texto e anúncios (ChannelType.GuildText / GuildAnnouncement)
const VOICE_CHANNEL_TYPES = new Set([2]); // canais de voz usados pelo sistema de estatísticas

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const nowMs = () => Date.now();

let started = false;
let timer = null;
let running = false;
let failures = 0;
let warnedMissingConfig = false;

const sent = { manifestHash: null, stateHash: null, stateAt: 0, guildKey: null, guildAt: 0 };
const forceResend = { manifest: false, state: false, guild: false };
let pendingAcks = [];            // [{ id, ok, errors? }]
const recentIds = new Map();     // id -> timestamp (evita aplicar duas vezes se o servidor reenviar antes do ack chegar)
const lp = { fastEmpty: 0, suspendedUntil: 0, lastHold: false };
let stateLoaded = false;
let warnedPersist = false;

const log = (...a) => console.log('\x1b[36m[Dashboard]\x1b[0m', ...a);
const warn = (...a) => console.warn('\x1b[33m[Dashboard]\x1b[0m', ...a);

/* ───────────────────────────── persistência (acks pendentes e ids já aplicados) ───────────────────────────── */
function loadState() {
  if (stateLoaded) return;
  stateLoaded = true;
  try {
    const j = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    const t = nowMs();
    if (j && typeof j.recent === 'object' && j.recent) {
      for (const [id, at] of Object.entries(j.recent)) if (/^[0-9a-fA-F-]{8,64}$/.test(id) && Number.isFinite(at) && t - at < RECENT_TTL_MS) recentIds.set(id, at);
    }
    if (j && Array.isArray(j.acks)) {
      for (const a of j.acks.slice(0, MAX_PERSISTED_ACKS)) {
        if (a && typeof a.id === 'string' && /^[0-9a-fA-F-]{8,64}$/.test(a.id) && typeof a.ok === 'boolean') pendingAcks.push(a);
      }
    }
  } catch (_) { /* primeira execução ou arquivo ilegível: começa limpo */ }
}

function saveState() {
  try {
    const t = nowMs();
    const recent = {};
    for (const [id, at] of recentIds) if (t - at < RECENT_TTL_MS) recent[id] = at;
    const tmp = `${STATE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, recent, acks: pendingAcks.slice(0, MAX_PERSISTED_ACKS) }));
    fs.renameSync(tmp, STATE_FILE); // troca atômica: nunca fica arquivo pela metade
  } catch (e) {
    if (!warnedPersist) { warnedPersist = true; warn(`não consegui gravar o estado da sincronização (${e.code || e.message}); segue sem persistência.`); }
  }
}

/* ───────────────────────────── montagem do que vai para a Dashboard ───────────────────────────── */
function getGuild(client) {
  try { return client.guilds.cache.first() || null; } catch (_) { return null; }
}

function buildGuildPayload(guild) {
  if (!guild) return null;
  const channels = [];
  for (const ch of guild.channels.cache.values()) {
    if (!TEXT_CHANNEL_TYPES.has(ch.type) && !VOICE_CHANNEL_TYPES.has(ch.type)) continue;
    channels.push({ id: ch.id, name: String(ch.name).slice(0, 100), parent: ch.parent ? String(ch.parent.name).slice(0, 100) : null, type: ch.type, position: ch.rawPosition ?? 0 });
  }
  channels.sort((a, b) => a.position - b.position);
  const roles = [];
  for (const r of guild.roles.cache.values()) {
    if (r.id === guild.id || r.managed) continue; // @everyone e cargos de integração não são atribuíveis
    roles.push({ id: r.id, name: String(r.name).slice(0, 100), color: r.hexColor || '#000000', position: r.position ?? 0 });
  }
  roles.sort((a, b) => b.position - a.position);
  return {
    id: guild.id,
    name: String(guild.name).slice(0, 100),
    channels: channels.slice(0, MAX_CHANNELS).map(({ position, ...c }) => c),
    roles: roles.slice(0, MAX_ROLES).map(({ position, ...r }) => r),
  };
}

function botVersion() {
  try { return String(require('../package.json').version || '0'); } catch (_) { return '0'; }
}

function buildBody(client, nonce) {
  const t = nowMs();
  const manifest = Modules.buildManifest();
  const manifestJson = JSON.stringify(manifest);
  const manifestHash = sha(manifestJson);

  const state = Modules.readAll(undefined, client);
  const stateJson = JSON.stringify(state);
  const stateHash = sha(stateJson);

  const guild = buildGuildPayload(getGuild(client));
  const guildKey = guild ? sha(JSON.stringify(guild)) : null;

  const body = {
    v: 1,
    nonce,
    botVersion: botVersion(),
    manifestHash,
    stateHash,
    guildHash: guildKey, // null quando o bot não está em servidor nenhum
    acks: pendingAcks.slice(0, 50),
  };
  const marks = {};

  if (forceResend.manifest || sent.manifestHash !== manifestHash) { body.manifest = manifest; marks.manifestHash = manifestHash; }
  if (forceResend.state || sent.stateHash !== stateHash || t - sent.stateAt > STATE_REFRESH_MS) { body.state = state; marks.stateHash = stateHash; }
  if (guild && (forceResend.guild || sent.guildKey !== guildKey || t - sent.guildAt > GUILD_REFRESH_MS)) { body.guild = guild; marks.guildKey = guildKey; }
  if (!guild) forceResend.guild = false; // pedido de reenvio que não dá para atender: não fica em laço

  // Long polling: só pede para segurar a resposta quando o bot não tem nada para entregar agora
  // (acks, estado novo, manifesto, canais) nem reenvio pedido: senão o que ele mandou ficaria parado esperando.
  const nothingToDeliver = body.acks.length === 0 && !body.manifest && !body.state && !body.guild &&
    !forceResend.manifest && !forceResend.state && !forceResend.guild;
  const hold = nothingToDeliver && t >= lp.suspendedUntil;
  if (hold) { body.lp = 1; body.waitMs = LONG_POLL_WAIT_MS; }

  return { body, marks, acksSent: body.acks.length, hold };
}

function commitMarks(marks) {
  const t = nowMs();
  if (marks.manifestHash) { sent.manifestHash = marks.manifestHash; forceResend.manifest = false; }
  if (marks.stateHash) { sent.stateHash = marks.stateHash; sent.stateAt = t; forceResend.state = false; }
  if (marks.guildKey) { sent.guildKey = marks.guildKey; sent.guildAt = t; forceResend.guild = false; }
}

/* ───────────────────────────── verificação da resposta ───────────────────────────── */
// Envelope: { ts, payload: "<json em texto>", sig }, sig = HMAC(chave, `resp.<botId>.<ts>.<payload>`)
function verifyEnvelope(env, key, botId, nonce, now = nowMs()) {
  if (!env || typeof env !== 'object') return null;
  const { ts, payload, sig } = env;
  if (typeof ts !== 'string' || !/^\d{10,16}$/.test(ts)) return null;
  if (typeof payload !== 'string' || typeof sig !== 'string' || !/^[0-9a-f]{64}$/i.test(sig)) return null;
  if (Math.abs(now - Number(ts)) > MAX_SKEW_MS) return null;
  const expected = crypto.createHmac('sha256', key).update(`resp.${botId}.${ts}.${payload}`).digest();
  const given = Buffer.from(sig, 'hex');
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  let data;
  try { data = JSON.parse(payload); } catch (_) { return null; }
  if (!data || typeof data !== 'object' || data.nonce !== nonce) return null; // resposta de outra requisição
  return data;
}

/* ───────────────────────────── aplicar comandos ───────────────────────────── */
function applyCommand(cmd, client) {
  const id = cmd && typeof cmd.id === 'string' && /^[0-9a-fA-F-]{8,64}$/.test(cmd.id) ? cmd.id : null;
  if (!id) return null; // sem id válido não há como confirmar: ignora
  if (recentIds.has(id)) return { id, ok: true, duplicate: true };

  const isPanelAction = cmd.module === 'panel-action' || cmd.module === '__panel_action__';
  const mod = isPanelAction ? null : Modules.getModule(cmd.module);
  if (!mod && !isPanelAction) return { id, ok: false, errors: { _: 'Este bot ainda não tem esse módulo. Atualize o bot.' } };

  const guild = getGuild(client);
  const done = (what) => { recentIds.set(id, nowMs()); for (const [k, t] of recentIds) if (nowMs() - t > RECENT_TTL_MS) recentIds.delete(k); saveState(); log(what); return { id, ok: true }; };
  const crash = (e) => {
    if (e instanceof Modules.UserError) return { id, ok: false, errors: { _: e.message } };
    warn(`falha ao ${isPanelAction ? 'executar uma ação do painel' : `gravar o módulo "${mod.id}"`}: ${e && e.message}`);
    return { id, ok: false, errors: { _: 'Não foi possível concluir a operação no bot.' } };
  };

  // Operações explícitas e limitadas da Dashboard (publicação/atualização de painéis).
  // O ID da ação vem em item; os valores continuam dentro do envelope HMAC já verificado.
  if (isPanelAction) {
    if (cmd.op !== 'set' || typeof cmd.item !== 'string' || cmd.item.length > 80 || !cmd.values || typeof cmd.values !== 'object' || Array.isArray(cmd.values)) {
      return { id, ok: false, errors: { _: 'Comando de ação inválido.' } };
    }
    const { executeAction } = require('./DashboardActions');
    return Promise.resolve().then(() => executeAction(cmd.item, cmd.values, client, cmd.userId))
      .then((result) => done(`ação do painel "${cmd.item}" executada: ${String(result || 'ok').slice(0, 120)}`))
      .catch((e) => crash(e));
  }

  // Módulo de lista (produtos, campos, cupons...): criar, editar ou apagar UM item.
  if (Modules.isCollection(mod)) {
    const op = ['set', 'create', 'delete'].includes(cmd.op) ? cmd.op : null;
    const c = mod.collection;
    if (!op) return { id, ok: false, errors: { _: 'Operação inválida.' } };
    if ((op === 'create' && !c.canCreate) || (op === 'delete' && !c.canDelete)) return { id, ok: false, errors: { _: 'Operação não permitida neste módulo.' } };
    const idErr = Modules.validateItemId(mod, cmd.item);
    if (idErr) return { id, ok: false, errors: { _: idErr } };
    let clean = {};
    if (op !== 'delete') {
      const res = Modules.validateValues(mod, cmd.values, { guild }, { create: op === 'create', allowEmpty: op === 'create' });
      if (!res.ok) return { id, ok: false, errors: res.errors };
      clean = res.clean;
    }
    try {
      const r = Modules.applyItem(mod, op, cmd.item, clean, client);
      const finish = (out) => done(`módulo "${mod.id}": ${op === 'create' ? 'item criado' : op === 'delete' ? 'item apagado' : 'item atualizado'} (campos: ${out.written.join(', ') || '-'})`); // nunca imprime valores nem nomes
      return r && typeof r.then === 'function' ? r.then(finish).catch(crash) : finish(r);
    } catch (e) { return crash(e); }
  }

  // Módulo simples: um formulário só.
  const res = Modules.validateValues(mod, cmd.values, { guild });
  if (!res.ok) return { id, ok: false, errors: res.errors };
  try {
    const written = Modules.applyValues(mod, res.clean, undefined, client);
    if (typeof mod.afterApply === 'function') {
      try { mod.afterApply(client, written); } catch (e) { warn(`módulo "${mod.id}" salvo, mas o reinício do agendamento falhou: ${e.message}`); }
    }
    return done(`módulo "${mod.id}" atualizado pela Dashboard (campos: ${written.join(', ')})`);
  } catch (e) { return crash(e); }
}

/* ───────────────────────────── um ciclo ───────────────────────────── */
/** @returns {Promise<number>} ms até o próximo ciclo */
async function tick(client) {
  loadState();
  const cfg = readDashboardConfig();
  if (!cfg.url || !cfg.key || !cfg.botId) {
    if (!warnedMissingConfig) { warnedMissingConfig = true; warn('sincronização desligada: link.json / api_key.json / CLIENT_ID incompletos.'); }
    return 60_000;
  }
  let origin;
  try { origin = new URL(cfg.url).origin; } catch (_) { return 60_000; }

  const nonce = crypto.randomBytes(16).toString('hex');
  const { body, marks, acksSent, hold } = buildBody(client, nonce);

  let res;
  const startedAt = nowMs();
  try {
    res = await postSigned({ url: origin + SYNC_PATH, key: cfg.key, botId: cfg.botId, raw: JSON.stringify(body), timeoutMs: hold ? LONG_POLL_WAIT_MS + LONG_POLL_MARGIN_MS : 20_000 });
  } catch (e) {
    return backoff(`sem conexão com a Dashboard (${e.name || 'erro'}${e.cause?.code ? `: ${e.cause.code}` : (e.message ? `: ${String(e.message).slice(0, 60)}` : '')})`);
  }

  if (res.status === 200) {
    let env = null;
    try { env = JSON.parse(res.text); } catch (_) { /* resposta que não é da API */ }
    const data = verifyEnvelope(env, cfg.key, cfg.botId, nonce);
    if (!data) return backoff('resposta da Dashboard não verificada (ignorada)');

    failures = 0;
    commitMarks(marks);
    pendingAcks = pendingAcks.slice(acksSent); // só descarta os acks que a Dashboard recebeu
    if (acksSent > 0) saveState();

    if (data.want && typeof data.want === 'object') {
      if (data.want.manifest) forceResend.manifest = true;
      if (data.want.state) forceResend.state = true;
      if (data.want.guild) forceResend.guild = true;
    }

    const commands = Array.isArray(data.commands) ? data.commands.slice(0, MAX_COMMANDS_PER_CYCLE) : [];
    let applied = 0;
    for (const cmd of commands) {
      const ack = await applyCommand(cmd, client);
      if (ack) { pendingAcks.push(ack); applied++; }
    }
    if (applied > 0) saveState(); // o ack fica guardado em disco até a Dashboard confirmar o recebimento
    // Aplicou algo (ou a Dashboard pediu reenvio): volta logo para confirmar e mostrar o novo estado.
    if (applied > 0 || forceResend.manifest || forceResend.state || forceResend.guild) return FAST_MS;
    // Long polling: a Dashboard confirmou (dentro do envelope assinado) que segura a conexão. Reconsulta já.
    // Resposta vazia rápida demais = ela não está segurando de verdade: depois de algumas, suspende o modo espera.
    if (hold && data.lp === 1) {
      lp.lastHold = true;
      if (commands.length === 0 && nowMs() - startedAt < LP_FAST_EMPTY_MS) {
        if (++lp.fastEmpty >= LP_MAX_FAST_EMPTY) { lp.fastEmpty = 0; lp.suspendedUntil = nowMs() + LP_SUSPEND_MS; lp.lastHold = false; warn('a Dashboard respondeu rápido demais ao pedido de espera; long polling suspenso por 5 min.'); }
        else return MIN_POLL_MS;
      } else { lp.fastEmpty = 0; return LP_RETRY_MS; }
    } else { lp.lastHold = false; }
    // Sem pressa: segue o intervalo que a Dashboard sugeriu (curto com a tela aberta, longo sem ninguém olhando).
    const hint = Number(data.nextPollMs);
    return Number.isFinite(hint) ? Math.min(MAX_POLL_MS, Math.max(MIN_POLL_MS, Math.trunc(hint))) : INTERVAL_MS;
  }

  // Dashboard que valida o corpo de forma estrita e não conhece `lp`/`waitMs`: desliga o pedido de espera e segue como antes.
  if (res.status === 400 && hold) {
    lp.suspendedUntil = nowMs() + LP_SUSPEND_MS; lp.lastHold = false;
    warn('a Dashboard recusou o pedido de espera (long polling); seguindo com consultas periódicas.');
    return MIN_POLL_MS;
  }
  if (res.status === 401) return backoff('Dashboard recusou a assinatura (chave do bot incorreta?)', MAX_BACKOFF_MS);
  if (res.status === 404) return backoff('Dashboard não reconhece este bot (expirado ou ainda não configurado)', MAX_BACKOFF_MS);
  if (res.status === 429) return backoff('limite de requisições atingido', 60_000);
  return backoff(`Dashboard respondeu ${res.status}`);
}

function backoff(reason, floor = 0) {
  failures++;
  const wait = Math.min(MAX_BACKOFF_MS, Math.max(floor, INTERVAL_MS * 2 ** Math.min(failures, 5)));
  if (failures === 1 || failures % 10 === 0) warn(`${reason}; nova tentativa em ${Math.round(wait / 1000)}s.`);
  return wait;
}

/* ───────────────────────────── laço ───────────────────────────── */
function schedule(client, ms) {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (running) return schedule(client, INTERVAL_MS);
    running = true;
    let next = INTERVAL_MS;
    try { next = await tick(client); } catch (e) { next = backoff(`erro inesperado: ${e && e.message}`); }
    finally { running = false; }
    schedule(client, next === LP_RETRY_MS ? next : next + Math.floor(Math.random() * 1500)); // jitter: bots não batem todos no mesmo segundo (menos no long polling, que já está espaçado pela espera)
  }, ms);
  if (timer.unref) timer.unref();
}

/** Liga a sincronização. Idempotente. Chame no evento "ready". */
function start(client) {
  if (started) return;
  started = true;
  loadState();
  schedule(client, 5_000 + Math.floor(Math.random() * 5_000));
  log('sincronização de configuração com a Dashboard ligada.');
}

module.exports = {
  start,
  // exportados para teste
  _internal: { _resetForTest() { recentIds.clear(); pendingAcks = []; stateLoaded = false; lp.fastEmpty = 0; lp.suspendedUntil = 0; lp.lastHold = false; failures = 0; }, tick, applyCommand, verifyEnvelope, buildBody, buildGuildPayload, SYNC_PATH, loadState, saveState, STATE_FILE, lp, LP_RETRY_MS, LONG_POLL_WAIT_MS },
};
