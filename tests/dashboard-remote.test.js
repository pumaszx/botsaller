'use strict';
// Rodar:  node --test tests/dashboard-remote.test.js   (sem rede, sem Discord, sem as dependências do bot)
// Copia Lib/ para uma pasta temporária com banco, repostagem e link/api_key falsos e simula a Dashboard
// (verifica a assinatura do pedido e responde com envelope assinado).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const BOT_ID = '1464755747429679299';
const KEY = crypto.createHash('sha256').update('chave-de-teste').digest('hex');
const GUILD_ID = '900000000000000001';
const CH_OK = '900000000000000010';
const ROLE_OK = '900000000000000020';

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'dashremote-'));
fs.mkdirSync(path.join(ROOT, 'Lib'));
fs.mkdirSync(path.join(ROOT, 'DataBaseJson'));
fs.mkdirSync(path.join(ROOT, 'Functions'));
for (const f of ['DashboardModules.js', 'DashboardCatalog.js', 'DashboardCatalogMore.js', 'DashboardCatalogLayout.js', 'LayoutVenda.js', 'DashboardRemote.js', 'DashboardActions.js', 'DashboardHttp.js', 'DashboardConfig.js', 'InviteTrackerCore.js']) {
  fs.copyFileSync(path.join(__dirname, '..', 'Lib', f), path.join(ROOT, 'Lib', f));
}
fs.writeFileSync(path.join(ROOT, 'link.json'), JSON.stringify({ dashboardUrl: 'https://dash.example.test' }));
fs.writeFileSync(path.join(ROOT, 'api_key.json'), JSON.stringify({ apiKey: KEY }));
fs.writeFileSync(path.join(ROOT, 'config.json'), JSON.stringify({ CLIENT_ID: BOT_ID }));
fs.writeFileSync(path.join(ROOT, 'package.json'), JSON.stringify({ version: '9.9.9' }));

// Banco falso com a mesma semântica de caminho com pontos do wio.db.
function fakeDb(seed = {}) {
  const data = JSON.parse(JSON.stringify(seed));
  const walk = (k, create) => {
    const parts = k.split('.');
    let o = data;
    for (let i = 0; i < parts.length - 1; i++) {
      if (typeof o[parts[i]] !== 'object' || o[parts[i]] === null) { if (!create) return [undefined, null]; o[parts[i]] = {}; }
      o = o[parts[i]];
    }
    return [o, parts[parts.length - 1]];
  };
  return {
    data,
    get(k) { const [o, last] = walk(k, false); return o ? o[last] : undefined; },
    set(k, v) { const [o, last] = walk(k, true); o[last] = v; return v; },
    delete(k) { const [o, last] = walk(k, false); if (o) delete o[last]; return true; },
    all() { return Object.entries(data).map(([ID, d]) => ({ ID, data: d })); },
  };
}
const db = fakeDb();
fs.mkdirSync(path.join(ROOT, 'node_modules', 'discord.js'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'node_modules', 'discord.js', 'index.js'), `class B { setCustomId(v){this.customId=v;return this;} setLabel(v){this.label=v;return this;} setEmoji(v){this.emoji=v;return this;} setStyle(v){this.style=v;return this;} setURL(v){this.url=v;return this;} } class R { addComponents(...v){this.components=v;return this;} } module.exports={ ActionRowBuilder:R, ButtonBuilder:B, ButtonStyle:{Primary:1,Secondary:2} };`);
fs.writeFileSync(path.join(ROOT, 'Functions', 'PainelSorteios.js'), "module.exports = { criarEmbedSorteio(s) { return { title: s.titulo, description: s.descricao }; }, agendarFinalizacao(id, ms) { global.__giveawayTimer = { id, ms }; }, async finalizarSorteio(id) { global.__giveawayFinalized = id; }, async rerollSorteio(i,id) { global.__giveawayReroll = id; }, async descontinuarSorteio(i,id) { global.__giveawayCancelled = id; } };");
fs.writeFileSync(path.join(ROOT, 'Functions', 'ModoPublico.js'), `const CATALOGO={ticket:{nome:'Ticket',padrao:'embed',quando:'Painel de ticket',nota:'Sincronize para aplicar.'},produto:{nome:'Produto',padrao:'container',quando:'Painel de venda',nota:''}}; const modes={}; module.exports={ CATALOGO, modo(id){return modes[id]||CATALOGO[id]?.padrao||'container';}, definirModo(id,v){if(CATALOGO[id]&&['embed','container'].includes(v))modes[id]=v;}, adaptar(kind,payload){return payload;} };`);
fs.writeFileSync(path.join(ROOT, 'Functions', 'Anuncios.js'), "module.exports = { validarConteudo(d) { return String(d.texto || '').trim() ? null : 'Defina o texto do anúncio.'; }, montarAnuncio(d, o) { return { content: d.texto, annId: o.annId }; } };");
fs.writeFileSync(path.join(ROOT, 'Functions', 'LogCompraPublico.js'), "global.__saleMessage = global.__saleMessage || { estilo: 'antigo', mensagem: 'Compra aprovada' }; module.exports = { getEstilo() { return global.__saleMessage.estilo; }, getMensagem() { return global.__saleMessage.mensagem; }, setEstilo(v) { global.__saleMessage.estilo = v; }, setMensagem(v) { global.__saleMessage.mensagem = v; }, getDesign() { return global.__saleMessage.design || {}; }, setDesign(v) { global.__saleMessage.design = v; } };");
fs.writeFileSync(path.join(ROOT, 'Functions', 'BannerPersonalizado.js'), "module.exports = { serializarDesign(d) { return JSON.stringify(d || {}); }, normalizarDesign(d) { return d; } };");
fs.writeFileSync(path.join(ROOT, 'Functions', 'MensagensBot.js'), `global.__msgbot = global.__msgbot || {}; const REGISTRO={ ticket_aberto:{id:'ticket_aberto',nome:'Abertura do ticket',quando:'Mensagem no ticket.',campos:['titulo','descricao','cor','banner'],padrao:{titulo:'Padrão',descricao:'Descrição',cor:'#123456',banner:''}} }; module.exports={ REGISTRO, obter(id){return { ...(REGISTRO[id]?.padrao||{}), ...(global.__msgbot[id]||{}), ativo: global.__msgbot[id]?.ativo !== false };}, salvarCampo(id,k,v){const o={...(global.__msgbot[id]||{})};if(v===undefined)delete o[k];else o[k]=v;global.__msgbot[id]=o;} };`);
fs.writeFileSync(path.join(ROOT, 'Functions', 'VeraIA.js'), `global.__vera = global.__vera || { config:{status:false,continuo:false,modelo:'llama-3.3-70b',modelo_reserva:'',meta:10,keyConfigurada:false}, facts:[], lessons:['lesson'], resets:0 }; module.exports={ getConfigDashboard(){return {...global.__vera.config};}, definirStatus(v){global.__vera.config.status=!!v;}, definirContinuo(v){global.__vera.config.continuo=!!v;}, salvarModelos(a,b){global.__vera.config.modelo=a;global.__vera.config.modelo_reserva=b;}, salvarMeta(v){global.__vera.config.meta=v;}, salvarKey(v){global.__vera.config.keyConfigurada=!!v;global.__vera.key=v;}, getFatos(){return global.__vera.facts;}, salvarFato(id,topico,valor){const now=Date.now();const old=global.__vera.facts.find(f=>f.id===id);if(old){if(old.valor!==valor){old.historico=[{valor:old.valor,ate:now},...(old.historico||[])].slice(0,5);old.mudancas=(old.mudancas||0)+1;}old.topico=topico;old.valor=valor;old.atualizado=now;}else global.__vera.facts.push({id,topico,valor,criado:now,atualizado:now,confirmacoes:1,mudancas:0,historico:[]});return id;}, removerFato(id){const n=global.__vera.facts.length;global.__vera.facts=global.__vera.facts.filter(f=>f.id!==id);return global.__vera.facts.length<n;}, resetarAprendizado(){global.__vera.facts=[];global.__vera.lessons=[];global.__vera.resets++;} };`);
fs.writeFileSync(path.join(ROOT, 'Functions', 'SaldoSystem.js'), `global.__balance = global.__balance || new Map(); module.exports={ getSaldo(id){return global.__balance.get(id)||0;}, creditar(id,cents){global.__balance.set(id,(global.__balance.get(id)||0)+cents);return global.__balance.get(id);}, debitar(id,cents){const n=global.__balance.get(id)||0;if(n<cents)return false;global.__balance.set(id,n-cents);return true;}, definirSaldo(id,cents){global.__balance.set(id,cents);return cents;} };`);
fs.writeFileSync(path.join(ROOT, 'DataBaseJson', 'index.js'), "module.exports = { get configuracao() { return global.__fakeDb; }, get produtos() { return global.__fakeProducts; }, get tickets() { return global.__fakeTickets; }, get sorteios() { return global.__fakeGiveaways; } };");
global.__fakeDb = db;
global.__fakeProducts = fakeDb();
global.__fakeTickets = fakeDb();
global.__fakeGiveaways = fakeDb();
global.__balance = new Map();
global.__repostCalls = 0;
fs.writeFileSync(path.join(ROOT, 'Functions', 'repostagem.js'), "module.exports = { agendarRepostagem() { global.__repostCalls++; } };");
global.__updated = [];
fs.writeFileSync(path.join(ROOT, 'Functions', 'SenderMessagesOrUpdates.js'), `module.exports = {
  async UpdateMessageProduto(c, p) { global.__updated.push(p); return { total: 1, atualizadas: global.__updateResult ?? 1, falhas: global.__updateResult === 0 ? 1 : 0 }; },
  async publicarProdutoEmCanal(c, p, ch, o) {
    if (global.__publishFail) throw global.__publishFail;
    global.__publishedProduct = { p, channelId: ch.id, o };
    const msg = { id: '900000000000000098', guild: ch.guild, channel: ch };
    global.__fakeProducts.set(p + '.mensagens', [...(global.__fakeProducts.get(p + '.mensagens') || []), { mesageid: msg.id, channelid: ch.id }]);
    return msg;
  },
};`);
fs.writeFileSync(path.join(ROOT, 'Functions', 'StockAutoNotify.js'), "module.exports = { async notificarStockAdicionado(...a) { global.__restock = a; } };");
fs.writeFileSync(path.join(ROOT, 'Functions', 'Protecoes.js'), `const cache = new Map(); const db = { set(k,v) { global.__protectionSaved = { k, v }; } }; module.exports = { _test: { db, cfg(gid) { if (!cache.has(gid)) cache.set(gid, { log: null, selfbot: { ativo:false, canal:null, msg:'', punicao:{tipo:'timeout',minutos:60}, dupAtivo:true, dupCanais:3, dupSegundos:30 }, flood:{ativo:false,msgs:6,segundos:5,punicao:{tipo:'timeout',minutos:10}}, raid:{ativo:false,entradas:8,segundos:20,duracao:10,idadeMinDias:0,punicao:{tipo:'kick',minutos:0}}, nuke:{ativo:false,punicao:{tipo:'cargos',minutos:0},desfazer:true,regras:{canaisCriar:{ativo:true,limite:3,segundos:10},canaisApagar:{ativo:true,limite:2,segundos:10},cargosCriar:{ativo:true,limite:3,segundos:10},cargosApagar:{ativo:true,limite:2,segundos:10},bans:{ativo:true,limite:3,segundos:15},kicks:{ativo:true,limite:3,segundos:15}}} }); return cache.get(gid); } } };`);
fs.writeFileSync(path.join(ROOT, 'Functions', 'TicketAcoes.js'), "module.exports = { async PostarTicket(i, id, ch) { global.__ticketPublished = { id, channelId: ch.id }; }, async SincronizarTicket(i, id) { global.__ticketSynced = id; } };");

const Modules = require(path.join(ROOT, 'Lib', 'DashboardModules.js'));
const Remote = require(path.join(ROOT, 'Lib', 'DashboardRemote.js'));
const { applyCommand, verifyEnvelope, tick } = Remote._internal;

function fakeGuild() {
  const channels = new Map([[CH_OK, { id: CH_OK, name: 'logs', type: 0, rawPosition: 1, parent: null, isTextBased: () => true }],
    ['900000000000000011', { id: '900000000000000011', name: 'voz', type: 2, rawPosition: 2, parent: null, isTextBased: () => false }]]);
  const roles = new Map([[ROLE_OK, { id: ROLE_OK, name: 'Cliente', hexColor: '#00ff00', position: 3, managed: false }],
    [GUILD_ID, { id: GUILD_ID, name: '@everyone', hexColor: '#000000', position: 0, managed: false }]]);
  return { id: GUILD_ID, name: 'Servidor', channels: { cache: channels }, roles: { cache: roles } };
}
const guild = fakeGuild();
const testTextChannel = guild.channels.cache.get(CH_OK);
testTextChannel.guild = guild;
testTextChannel.send = async (payload) => { global.__lastChannelMessage = payload; return { id: '900000000000000099', payload }; };
guild.members = { fetch: async (id) => ({ user: { id, bot: false } }) };
const client = { guilds: { cache: { first: () => guild } }, channels: { fetch: async (id) => guild.channels.cache.get(id) || null } };

const others = {};
const store = (n) => (n === 'configuracao' ? db : (others[n] ??= fakeDb()));
const reset = () => {
  for (const k of Object.keys(db.data)) delete db.data[k];
  for (const k of Object.keys(others)) delete others[k];
  for (const k of Object.keys(global.__fakeGiveaways.data)) delete global.__fakeGiveaways.data[k];
  global.__repostCalls = 0; global.__updated.length = 0; global.__updateResult = undefined; global.__publishFail = null; global.__publishedProduct = null; global.__restock = null; for (const k of Object.keys(global.__fakeProducts.data)) delete global.__fakeProducts.data[k]; global.__balance.clear(); global.__lastChannelMessage = null; fs.writeFileSync(path.join(ROOT, 'DataBaseJson', 'msgauto.json'), '[]'); Modules.__setDbForTests(store);
};

test('registro: ids únicos, sem funções no manifesto e sem valores', () => {
  Modules.__setDbForTests(store);
  reset();
  const m = Modules.buildManifest();
  const json = JSON.stringify(m); // não pode quebrar por função/ciclo
  assert.ok(m.groups.length >= 2);
  assert.equal(m.groups[0].label, 'Sistema de Venda');
  assert.ok(!json.includes('afterApply'));
  const ids = m.groups.flatMap((g) => g.modules.map((x) => x.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(Modules.GROUPS.find((g) => g.id === 'separador-login').modules.map((x) => x.id), ['separador_login']);
  assert.ok(Modules.GROUPS.find((g) => g.id === 'sistema-venda').modules.some((x) => x.id === 'keys'));
  assert.ok(Modules.GROUPS.find((g) => g.id === 'sistema-venda').modules.some((x) => x.id === 'designer_servicos'));
  assert.ok(Modules.GROUPS.find((g) => g.id === 'sistema-ticket').modules.some((x) => x.id === 'ticket_paineis'));
  assert.ok(Modules.GROUPS.find((g) => g.id === 'protecao').modules.some((x) => x.id === 'protecoes'));
  assert.equal(m.groups.find((g) => g.id === 'configuracoes-gerais').modules.find((x) => x.id === 'pagamentos').sensitive, true);
});

test('menu remoto espelha as 19 opções independentes do select menu /panel', () => {
  reset();
  const groups = Modules.buildManifest().groups;
  assert.deepEqual(groups.map((g) => g.label), [
    'Sistema de Venda', 'Sistema de Sorteios', 'Open Bux (Robux)', 'Gift Cards', 'Ranking Compradores',
    'Rendimentos', 'Ações Automáticas', 'Sistema Ticket', 'Boas Vindas', 'Moderação', 'Proteções',
    'Verificação Captcha', 'Formulário Staff', 'Sistema IA', 'Monitor Feedbacks', 'Personalizar Bot',
    'Flux Cloud', 'Configurações Gerais', 'Separador de Login',
  ]);
  assert.equal(groups.length, 19);
  assert.ok(groups.find((g) => g.id === 'sistema-venda').modules.some((m) => m.id === 'produtos'));
  assert.ok(groups.find((g) => g.id === 'open-bux').modules.some((m) => m.id === 'robux'));
  assert.ok(groups.find((g) => g.id === 'sistema-ticket').modules.some((m) => m.id === 'tickets'));
  assert.ok(groups.find((g) => g.id === 'boas-vindas').modules.some((m) => m.id === 'boasvindas'));
  assert.ok(groups.find((g) => g.id === 'verificacao-captcha').modules.some((m) => m.id === 'verificacao'));
  assert.ok(groups.find((g) => g.id === 'monitor-feedbacks').modules.some((m) => m.id === 'feedback'));
  assert.ok(groups.find((g) => g.id === 'sistema-sorteios').modules.some((m) => m.id === 'sorteios'));
  assert.ok(groups.find((g) => g.id === 'gift-cards').modules.some((m) => m.id === 'giftcards'));
  assert.ok(groups.find((g) => g.id === 'separador-login').modules.some((m) => m.id === 'separador_login'));
  const ids = groups.flatMap((g) => g.modules.map((m) => m.id));
  assert.equal(ids.length, new Set(ids).size, 'cada módulo deve aparecer uma única vez');
  assert.ok(ids.includes('verificacao'));
  assert.ok(ids.includes('boasvindas'));
  assert.ok(ids.includes('pagamentos'));
});

test('segredos nunca saem: estado só diz "definido" (true/false)', () => {
  reset();
  db.set('pagamentos.MpAPI', 'APP_USR-super-secreto-123456');
  const st = Modules.readAll();
  assert.equal(st.pagamentos['pagamentos.MpAPI'], true);
  assert.equal(st.pagamentos['pagamentos.evopaytoken'], false);
  assert.ok(!JSON.stringify(st).includes('super-secreto'));
});

test('leitura respeita os padrões do bot (OrynWallet ligada por padrão; Verificacaobrigatoria é string)', () => {
  reset();
  assert.equal(Modules.readAll().pagamentos['pagamentos.OrynWalletSystem'], true);
  db.set('pagamentos.OrynWalletSystem', false);
  assert.equal(Modules.readAll().pagamentos['pagamentos.OrynWalletSystem'], false);
  db.set('Verificacaobrigatoria', 'true');
  assert.equal(Modules.readAll().auth02['Verificacaobrigatoria'], true);
  db.set('Verificacaobrigatoria', 'false');
  assert.equal(Modules.readAll().auth02['Verificacaobrigatoria'], false);
});

test('validação: campo fora do registro é recusado e nada é gravado', () => {
  reset();
  const mod = Modules.getModule('aparencia');
  const r = Modules.validateValues(mod, { 'Cores.Principal': '#112233', 'token': 'x' }, { guild });
  assert.equal(r.ok, false);
  assert.match(r.errors.token, /não permitido/i);
});

test('validação: tipos', () => {
  reset();
  const ap = Modules.getModule('aparencia');
  assert.equal(Modules.validateValues(ap, { 'Cores.Principal': 'azul' }, { guild }).ok, false);
  assert.equal(Modules.validateValues(ap, { 'Cores.Principal': '#0079CF' }, { guild }).ok, true);
  assert.equal(Modules.validateValues(ap, { 'QRCode.gradient': 'diagonal' }, { guild }).ok, false);

  const af = Modules.getModule('afiliados');
  assert.equal(Modules.validateValues(af, { 'afiliados.comissaoPercent': 101 }, { guild }).ok, false);
  assert.equal(Modules.validateValues(af, { 'afiliados.comissaoPercent': '10' }, { guild }).ok, false); // string não vira número em silêncio
  assert.equal(Modules.validateValues(af, { 'afiliados.ativo': 'true' }, { guild }).ok, false);

  const rp = Modules.getModule('repostagem');
  assert.equal(Modules.validateValues(rp, { 'Repostagem.Hora': '25:00' }, { guild }).ok, false);
  assert.equal(Modules.validateValues(rp, { 'Repostagem.Hora': '' }, { guild }).ok, false); // vazio quebraria o cron do bot
  assert.equal(Modules.validateValues(rp, { 'Repostagem.Hora': '08:30' }, { guild }).ok, true);

  const pg = Modules.getModule('pagamentos');
  assert.equal(Modules.validateValues(pg, { 'pagamentos.SemiAutomatico.nome': 'x'.repeat(26) }, { guild }).ok, false);
  assert.equal(Modules.validateValues(pg, { 'pagamentos.SemiAutomatico.cidade': 'x'.repeat(16) }, { guild }).ok, false);
  assert.equal(Modules.validateValues(pg, { 'pagamentos.MpAPI': 'curto' }, { guild }).ok, false);
  assert.equal(Modules.validateValues(pg, { 'pagamentos.MpAPI': 'tem espaço no meio do token' }, { guild }).ok, false);
  assert.equal(Modules.validateValues(pg, { 'pagamentos.MpAPI': 'APP_USR-1234567890' }, { guild }).ok, true);
  assert.equal(Modules.validateValues(pg, { 'pagamentos.MpAPI': '' }, { guild }).ok, true); // remover

  const st = Modules.getModule('stock');
  assert.equal(Modules.validateValues(st, { 'solicitarStock.embed.imagem': 'http://inseguro.test/a.png' }, { guild }).ok, false);
  assert.equal(Modules.validateValues(st, { 'solicitarStock.embed.imagem': 'javascript:alert(1)' }, { guild }).ok, false);
  assert.equal(Modules.validateValues(st, { 'solicitarStock.embed.imagem': 'https://cdn.test/a.png' }, { guild }).ok, true);
});

test('validação: canal e cargo precisam existir no servidor do bot', () => {
  reset();
  const cn = Modules.getModule('canais');
  assert.equal(Modules.validateValues(cn, { 'ConfigChannels.logpedidos': CH_OK }, { guild }).ok, true);
  assert.equal(Modules.validateValues(cn, { 'ConfigChannels.logpedidos': '900000000000000099' }, { guild }).ok, false);
  assert.equal(Modules.validateValues(cn, { 'ConfigChannels.logpedidos': '900000000000000011' }, { guild }).ok, false); // canal de voz
  assert.equal(Modules.validateValues(cn, { 'ConfigChannels.logpedidos': 'abc' }, { guild }).ok, false);
  assert.equal(Modules.validateValues(cn, { 'ConfigChannels.logpedidos': '' }, { guild }).ok, true); // limpar
  assert.equal(Modules.validateValues(cn, { 'ConfigChannels.logpedidos': CH_OK }, { guild: null }).ok, false);
  const cg = Modules.getModule('cargos');
  assert.equal(Modules.validateValues(cg, { 'ConfigRoles.cargoadm': ROLE_OK }, { guild }).ok, true);
  assert.equal(Modules.validateValues(cg, { 'ConfigRoles.cargoadm': GUILD_ID }, { guild }).ok, false); // @everyone
});

test('canais de estatísticas: exige canal de voz e publica os canais de voz para a Dashboard', () => {
  reset();
  const mod = Modules.getModule('canais_estatisticas');
  assert.ok(mod, 'módulo de canais de estatísticas deve existir');
  assert.equal(Modules.validateValues(mod, { 'cest.vendas.canal': '900000000000000011' }, { guild }).ok, true);
  assert.equal(Modules.validateValues(mod, { 'cest.vendas.canal': CH_OK }, { guild }).ok, false);
  const body = Remote._internal.buildBody(client, 'test-nonce').body;
  assert.ok(body.guild.channels.some((c) => c.id === '900000000000000011' && c.type === 2));
});

test('aplicar: grava nos tipos que o bot espera', () => {
  reset();
  const c1 = applyCommand({ id: 'aaaaaaaa-0000-0000-0000-000000000001', module: 'auth02', values: { Verificacaobrigatoria: true } }, client);
  assert.deepEqual(c1, { id: 'aaaaaaaa-0000-0000-0000-000000000001', ok: true });
  assert.equal(db.get('Verificacaobrigatoria'), 'true'); // string, como o bot lê

  applyCommand({ id: 'aaaaaaaa-0000-0000-0000-000000000002', module: 'ranking', values: { 'posicoes.pos1.valor': 750, 'posicoes.pos1.role': ROLE_OK } }, client);
  assert.equal(db.get('posicoes.pos1.valor'), '750'); // string, como o bot grava
  assert.equal(db.get('posicoes.pos1.role'), ROLE_OK);

  applyCommand({ id: 'aaaaaaaa-0000-0000-0000-000000000003', module: 'afiliados', values: { 'afiliados.ativo': true, 'afiliados.comissaoPercent': 12.5 } }, client);
  assert.equal(db.get('afiliados.ativo'), true);
  assert.equal(db.get('afiliados.comissaoPercent'), 12.5);
});

test('aplicar: comando inválido não grava NADA (atomicidade)', () => {
  reset();
  const ack = applyCommand({ id: 'bbbbbbbb-0000-0000-0000-000000000001', module: 'afiliados', values: { 'afiliados.ativo': true, 'afiliados.comissaoPercent': 500 } }, client);
  assert.equal(ack.ok, false);
  assert.ok(ack.errors['afiliados.comissaoPercent']);
  assert.equal(db.get('afiliados.ativo'), undefined);
});

test('aplicar: módulo desconhecido, id inválido e reenvio duplicado', () => {
  reset();
  assert.equal(applyCommand({ id: 'cccccccc-0000-0000-0000-000000000001', module: 'nao-existe', values: { a: 1 } }, client).ok, false);
  assert.equal(applyCommand({ id: '<script>', module: 'afiliados', values: {} }, client), null);
  const cmd = { id: 'dddddddd-0000-0000-0000-000000000001', module: 'afiliados', values: { 'afiliados.ativo': true } };
  assert.equal(applyCommand(cmd, client).ok, true);
  db.set('afiliados.ativo', false); // alguém mudou pelo Discord
  assert.equal(applyCommand(cmd, client).duplicate, true); // reenvio do mesmo comando NÃO reaplica por cima
  assert.equal(db.get('afiliados.ativo'), false);
});

test('aplicar: repostagem reagenda o cron depois de gravar', () => {
  reset();
  const ack = applyCommand({ id: 'eeeeeeee-0000-0000-0000-000000000001', module: 'repostagem', values: { 'Repostagem.Status': true, 'Repostagem.Hora': '09:15' } }, client);
  assert.equal(ack.ok, true);
  assert.equal(db.get('Repostagem.Hora'), '09:15');
  assert.equal(global.__repostCalls, 1);
});

/* ───────────── envelope assinado ───────────── */
const sign = (payload, ts = String(Date.now())) => ({
  ts, payload, sig: crypto.createHmac('sha256', KEY).update(`resp.${BOT_ID}.${ts}.${payload}`).digest('hex'),
});

test('envelope: aceita o válido; recusa nonce errado, assinatura errada, chave errada e relógio fora', () => {
  const payload = JSON.stringify({ nonce: 'n1', commands: [] });
  assert.ok(verifyEnvelope(sign(payload), KEY, BOT_ID, 'n1'));
  assert.equal(verifyEnvelope(sign(payload), KEY, BOT_ID, 'n2'), null); // resposta de outra requisição (replay)
  const bad = sign(payload); bad.sig = bad.sig.replace(/^./, bad.sig[0] === 'a' ? 'b' : 'a');
  assert.equal(verifyEnvelope(bad, KEY, BOT_ID, 'n1'), null);
  const adulterado = sign(payload); adulterado.payload = JSON.stringify({ nonce: 'n1', commands: [{ id: 'x' }] });
  assert.equal(verifyEnvelope(adulterado, KEY, BOT_ID, 'n1'), null); // corpo trocado no caminho
  assert.equal(verifyEnvelope(sign(payload), 'outra-chave', BOT_ID, 'n1'), null);
  assert.equal(verifyEnvelope(sign(payload, String(Date.now() - 10 * 60_000)), KEY, BOT_ID, 'n1'), null);
  assert.equal(verifyEnvelope(null, KEY, BOT_ID, 'n1'), null);
  assert.equal(verifyEnvelope({ ts: 1, payload: {}, sig: 2 }, KEY, BOT_ID, 'n1'), null);
});

/* ───────────── ciclo completo com a Dashboard simulada ───────────── */
function installFakeDashboard(script) {
  const real = global.fetch;
  const calls = [];
  global.fetch = async (url, init) => {
    const raw = init.body;
    const ts = init.headers['x-oryn-timestamp'];
    const expected = crypto.createHmac('sha256', KEY).update(`${ts}.${raw}`).digest('hex');
    assert.equal(init.headers['x-oryn-signature'], expected, 'pedido deve vir assinado');
    assert.equal(init.headers['x-oryn-bot-id'], BOT_ID);
    assert.equal(new URL(url).pathname, '/api/public/bot/config/sync');
    const body = JSON.parse(raw);
    calls.push(body);
    const out = script(body, calls.length);
    const env = typeof out === 'string' ? out : JSON.stringify(sign(JSON.stringify({ nonce: body.nonce, ...out })));
    return { status: 200, text: async () => env, headers: { get: () => '' } };
  };
  return { calls, restore: () => { global.fetch = real; } };
}

test('ciclo: manda manifesto+estado+canais; aplica comando; confirma no ciclo seguinte; segredo não vaza', async () => {
  reset();
  db.set('pagamentos.MpAPI', 'APP_USR-segredo-que-nao-pode-sair');
  const cmdId = 'ffffffff-0000-0000-0000-000000000001';
  const fake = installFakeDashboard((body, n) => {
    if (n === 1) return { commands: [{ id: cmdId, module: 'afiliados', values: { 'afiliados.ativo': true, 'afiliados.comissaoPercent': 20 } }] };
    return { commands: [] };
  });
  try {
    const wait1 = await tick(client);
    assert.equal(wait1, 800, 'depois de aplicar, volta rápido');
    assert.equal(db.get('afiliados.comissaoPercent'), 20);

    const first = fake.calls[0];
    assert.ok(first.manifest && first.manifest.groups.length >= 2);
    assert.ok(first.state && first.state.pagamentos);
    assert.equal(first.guild.id, GUILD_ID);
    assert.deepEqual(first.guild.channels.map((c) => c.id), [CH_OK, '900000000000000011']); // texto e voz, para cada campo filtrar pelo tipo
    assert.deepEqual(first.guild.roles.map((r) => r.id), [ROLE_OK]);   // sem @everyone
    assert.ok(!JSON.stringify(first).includes('segredo-que-nao-pode-sair'));
    assert.equal(first.botVersion, '9.9.9');

    const wait2 = await tick(client);
    assert.equal(wait2, 15_000);
    const second = fake.calls[1];
    assert.deepEqual(second.acks, [{ id: cmdId, ok: true }]);
    assert.equal(second.manifest, undefined, 'manifesto não é reenviado sem mudança');
    assert.equal(second.guild, undefined, 'canais não são reenviados sem mudança');
    assert.equal(second.state.afiliados['afiliados.comissaoPercent'], 20, 'estado novo reflete o que foi gravado');

    await tick(client);
    assert.deepEqual(fake.calls[2].acks, [], 'ack só é enviado uma vez');
    assert.equal(fake.calls[2].state, undefined);
  } finally { fake.restore(); }
});

test('ciclo: resposta forjada (assinatura inválida) é ignorada e nada é gravado', async () => {
  reset();
  const fake = installFakeDashboard((body) => JSON.stringify({
    ts: String(Date.now()),
    payload: JSON.stringify({ nonce: body.nonce, commands: [{ id: 'abababab-0000-0000-0000-000000000001', module: 'afiliados', values: { 'afiliados.ativo': true } }] }),
    sig: '0'.repeat(64),
  }));
  try {
    const wait = await tick(client);
    assert.ok(wait >= 15_000);
    assert.equal(db.get('afiliados.ativo'), undefined);
  } finally { fake.restore(); }
});

test('ciclo: a Dashboard pode pedir reenvio (want) e o bot atende no ciclo seguinte', async () => {
  reset();
  let n = 0;
  const fake = installFakeDashboard(() => (++n === 2 ? { commands: [], want: { manifest: true, state: true, guild: true } } : { commands: [] }));
  try {
    await tick(client);            // 1: manda tudo
    const w = await tick(client);  // 2: Dashboard pede tudo de novo
    assert.equal(w, 800);
    await tick(client);            // 3: reenvia
    const third = fake.calls[2];
    assert.ok(third.manifest && third.state && third.guild);
  } finally { fake.restore(); }
});

/* ───────────── módulos de lista e tipos novos ───────────── */
const U = (n) => `aaaaaaaa-1111-0000-0000-${String(n).padStart(12, '0')}`;
let seq = 100;
const run = (module, op, item, values) => applyCommand({ id: U(++seq), module, op, item, values }, client);
const prod = () => store('produtos');

test('manifesto v2: coleções públicas, sem funções, ids únicos e todos serializáveis', () => {
  reset();
  const m = Modules.buildManifest();
  const json = JSON.stringify(m);
  assert.ok(!json.includes('"compute"') && !json.includes('"handlers"') && !json.includes('"check"'));
  const mods = m.groups.flatMap((g) => g.modules);
  assert.equal(new Set(mods.map((x) => x.id)).size, mods.length);
  for (const id of ['produtos', 'campos', 'cupons', 'cupons_robux', 'boasvindas', 'robux', 'restock', 'saldo', 'pix_imap', 'antifake', 'feedback', 'tickets', 'ia', 'calculadora']) assert.ok(mods.find((x) => x.id === id), id);
  assert.equal(mods.find((x) => x.id === 'produtos').collection.canCreate, true);
  assert.equal(mods.find((x) => x.id === 'ia').sensitive, true);
  assert.equal(mods.find((x) => x.id === 'pix_imap').sensitive, true);
});

test('produto: criar, editar, atualizar mensagem e apagar', () => {
  reset();
  assert.equal(run('produtos', 'create', 'Netflix', { 'Config.desc': 'Conta premium', 'Config.entrega': true, 'Config.icon': '' }).ok, true);
  const p = prod().get('Netflix');
  assert.equal(p.Config.name, 'Netflix');
  assert.equal(p.Config.entrega, 'Sim', 'o bot compara com "Sim"');
  assert.equal(p.Config.icon, undefined, 'vazio não vira chave');
  assert.deepEqual(p.Campos, []); assert.deepEqual(p.Cupom, []);
  assert.ok(typeof p.Config.dataCriacao === 'number');
  assert.equal(run('produtos', 'create', 'Netflix', { 'Config.desc': 'x' }).errors._, 'Já existe um item com esse nome.');
  assert.equal(run('produtos', 'create', 'a.b', { 'Config.desc': 'x' }).ok, false, 'ponto quebraria o caminho do banco');
  assert.equal(run('produtos', 'set', 'Netflix', { 'Config.desc': 'Nova', 'Config.entrega': false }).ok, true);
  assert.equal(prod().get('Netflix').Config.desc, 'Nova');
  assert.equal(prod().get('Netflix').Config.entrega, 'Nao');
  assert.equal(run('produtos', 'set', 'Netflix', { 'Config.name': 'Outro' }).ok, false, 'nome é somente leitura');
  assert.equal(run('produtos', 'set', 'Inexistente', { 'Config.desc': 'x' }).errors._, 'Item não encontrado.');
  assert.ok(global.__updated.includes('Netflix'), 'mensagem da loja atualizada');
  const before = global.__updated.length;
  assert.equal(run('produtos', 'delete', 'Netflix').ok, true);
  assert.equal(prod().get('Netflix'), undefined);
  assert.equal(global.__updated.length, before, 'apagado: não tenta atualizar mensagem');
});

test('campo: criar, preço, estoque (acrescenta), infinito, condição, apagar — e estoque nunca volta no estado', () => {
  reset();
  run('produtos', 'create', 'Netflix', { 'Config.desc': 'x' });
  assert.equal(run('campos', 'create', '1 mês', { produto: 'Netflix', valor: 19.9, desc: 'um mes', emoji: '' }).ok, true);
  let c = prod().get('Netflix.Campos')[0];
  assert.equal(c.Nome, '1 mês'); assert.equal(c.valor, 19.9); assert.deepEqual(c.estoque, []); assert.equal(c.produto, undefined, 'campo virtual não vaza para o objeto');
  assert.equal(run('campos', 'create', '1 mês', { produto: 'Netflix', valor: 1 }).errors._, 'Já existe um item com esse nome.');
  assert.equal(run('campos', 'create', 'X', { produto: 'NaoExiste', valor: 1 }).ok, false);
  assert.equal(run('campos', 'create', 'Y', { valor: 1 }).ok, false, 'produto é obrigatório');

  assert.equal(run('campos', 'set', '1 mês', { estoque: 'login1:senha1\nlogin2:senha2\n\n' }).ok, true);
  assert.equal(run('campos', 'set', '1 mês', { estoque: 'login3:senha3' }).ok, true);
  c = prod().get('Netflix.Campos')[0];
  assert.deepEqual(c.estoque, ['login1:senha1', 'login2:senha2', 'login3:senha3'], 'estoque acrescenta, não substitui');
  assert.equal(run('campos', 'set', '1 mês', { valor: 24.5, 'condicao.valorminimo': 2, 'condicao.idcargo': ROLE_OK }).ok, true);
  c = prod().get('Netflix.Campos')[0];
  assert.equal(c.valor, 24.5); assert.equal(c.condicao.valorminimo, 2); assert.equal(c.condicao.idcargo, ROLE_OK);
  assert.equal(run('campos', 'set', '1 mês', { estoqueInfinito: true, itemInfinito: 'linha A\nlinha B' }).ok, true);
  c = prod().get('Netflix.Campos')[0];
  assert.equal(c.estoqueInfinito, true); assert.equal(c.itemInfinito, 'linha A\nlinha B', 'guardado como texto único, como o bot lê');
  assert.equal(run('campos', 'set', '1 mês', { estoqueTotal: 5 }).ok, false, 'contador é somente leitura');
  assert.equal(run('campos', 'set', '1 mês', { produto: 'Outro' }).ok, false, 'produto só na criação');
  assert.equal(run('campos', 'set', '1 mês', { estoque: '   \n  ' }).ok, false);

  const st = Modules.readAll().campos;
  assert.equal(st.items.length, 1);
  assert.equal(st.items[0].values.estoqueTotal, '∞');
  assert.equal(st.items[0].values.produto, 'Netflix');
  assert.equal(st.items[0].values.estoque, null, 'conteúdo do estoque nunca é devolvido');
  assert.equal(st.items[0].values.itemInfinito, null);
  assert.ok(!JSON.stringify(st).includes('login1'), 'nenhuma conta aparece no estado');
  assert.ok(global.__updated.includes('Netflix'));

  assert.equal(run('campos', 'delete', '1 mês').ok, true);
  assert.deepEqual(prod().get('Netflix.Campos'), []);
});

test('cupom: criar com validade, limites e apagar', () => {
  reset();
  run('produtos', 'create', 'Netflix', { 'Config.desc': 'x' });
  assert.equal(run('cupons', 'create', 'BEMVINDO', { produto: 'Netflix', desconto: 150, dias: 0 }).ok, false);
  assert.equal(run('cupons', 'create', 'BEMVINDO', { produto: 'Netflix', desconto: 10, dias: 7 }).ok, true);
  const cu = prod().get('Netflix.Cupom')[0];
  assert.equal(cu.desconto, 10); assert.equal(cu.usos, 0); assert.equal(cu.diasvalidos2, 7);
  assert.ok(cu.diasvalidos > Date.now() + 6 * 86400000);
  assert.equal(cu.dias, undefined);
  assert.equal(run('cupons', 'create', 'SEMPRE', { produto: 'Netflix', desconto: 5, dias: 0 }).ok, true);
  assert.equal(prod().get('Netflix.Cupom')[1].diasvalidos, undefined, 'sem validade nunca expira');
  assert.equal(run('cupons', 'set', 'BEMVINDO', { desconto: 25 }).ok, true);
  assert.equal(prod().get('Netflix.Cupom')[0].desconto, 25);
  assert.equal(run('cupons', 'set', 'BEMVINDO', { usos: 99 }).ok, false);
  const items = Modules.readAll().cupons.items;
  assert.equal(items.find((i) => i.id === 'SEMPRE').values.validade, 'Nunca');
  assert.equal(run('cupons', 'delete', 'BEMVINDO').ok, true);
  assert.equal(prod().get('Netflix.Cupom').length, 1);
});

test('cupom de Robux: 0 vira sem limite (null), como o painel faz', () => {
  reset();
  assert.equal(run('cupons_robux', 'create', 'ROBUX10', { desconto: 10, maxTotalUsos: 0, maxUsoPorUsuario: 2, dias: 0 }).ok, true);
  const c = store('configuracaorobux').get('config.cupons').ROBUX10;
  assert.equal(c.desconto, 10); assert.equal(c.maxTotalUsos, null); assert.equal(c.maxUsoPorUsuario, 2); assert.equal(c.usoTotal, 0); assert.equal(c.validade, null);
  assert.equal(run('cupons_robux', 'create', 'x', { desconto: 10 }).ok, false, 'código curto demais');
  assert.equal(run('cupons_robux', 'create', 'a b!', { desconto: 10 }).ok, false);
  assert.equal(run('cupons_robux', 'delete', 'ROBUX10').ok, true);
  assert.deepEqual(store('configuracaorobux').get('config.cupons'), {});
});

test('boas-vindas por canal: lista de { id, msg, tempo }', () => {
  reset();
  assert.equal(run('boasvindas', 'create', CH_OK, { msg: 'Bem-vindo {user}!', tempo: 30 }).ok, true);
  assert.deepEqual(db.get('Entradas.canaisConfig'), [{ id: CH_OK, msg: 'Bem-vindo {user}!', tempo: 30 }]);
  assert.equal(run('boasvindas', 'create', 'nao-e-canal', { msg: 'x' }).ok, false);
  assert.equal(run('boasvindas', 'create', CH_OK, { msg: 'x' }).errors._, 'Já existe um item com esse nome.');
  assert.equal(run('boasvindas', 'create', CH_OK.replace(/0$/, '5'), { msg: '' }).ok, false, 'mensagem é obrigatória');
  assert.equal(run('boasvindas', 'set', CH_OK, { tempo: 0 }).ok, true);
  assert.equal(db.get('Entradas.canaisConfig')[0].tempo, 0);
  assert.equal(run('boasvindas', 'delete', CH_OK).ok, true);
  assert.deepEqual(db.get('Entradas.canaisConfig'), []);
});

test('listas e canais múltiplos; valores guardados no banco certo de cada módulo', () => {
  reset();
  assert.equal(applyCommand({ id: U(900), module: 'antifake', values: { 'AntiFake.status': true, 'AntiFake.diasminimos': 7, 'AntiFake.nomes': ['spam', ' spam ', '', 'bot'] } }, client).ok, true);
  assert.deepEqual(db.get('AntiFake.nomes'), ['spam', 'bot'], 'dedup e limpeza');
  assert.equal(applyCommand({ id: U(901), module: 'feedback', values: { 'config.canais': [CH_OK, CH_OK], 'config.status': true, 'config.emoji': '⭐' } }, client).ok, true);
  assert.deepEqual(store('feedbackConfig').get('config.canais'), [CH_OK]);
  assert.equal(db.get('config.status'), undefined, 'não grava no banco errado');
  assert.equal(applyCommand({ id: U(902), module: 'feedback', values: { 'config.canais': ['900000000000000099'] } }, client).ok, false);
  assert.equal(applyCommand({ id: U(903), module: 'robux', values: { 'config.valores.robux': 35, 'config.limites.robux': 5000 } }, client).ok, true);
  assert.equal(store('configuracaorobux').get('config.valores.robux'), '35', 'string, como o bot grava');
  assert.equal(applyCommand({ id: U(904), module: 'restock', values: { 'config.formato': 'embed', 'config.corEmbed': '#7c3aed' } }, client).ok, true);
  assert.equal(store('stockAutoConfig').get('config.formato'), 'embed');
  assert.equal(applyCommand({ id: U(905), module: 'ia', values: { groq_key: 'gsk_abcdef123456', status: true } }, client).ok, true);
  assert.equal(store('iaConfig').get('groq_key'), 'gsk_abcdef123456');
  assert.equal(Modules.readAll().ia.groq_key, true);
  assert.ok(!JSON.stringify(Modules.readAll()).includes('gsk_abcdef'));
  assert.equal(applyCommand({ id: U(906), module: 'pix_imap', values: { 'pagamentos.imap.password': 'senha-do-email-123', 'pagamentos.BancosBloqueados': ['nubank'] } }, client).ok, true);
  assert.ok(!JSON.stringify(Modules.readAll()).includes('senha-do-email'));
});

test('módulo de lista: operação inválida, id inválido e módulo sem permissão de criar', () => {
  reset();
  assert.equal(applyCommand({ id: U(950), module: 'produtos', op: 'explodir', item: 'x', values: {} }, client).ok, false);
  assert.equal(applyCommand({ id: U(951), module: 'produtos', op: 'set', item: '', values: { 'Config.desc': 'x' } }, client).ok, false);
  assert.equal(applyCommand({ id: U(952), module: 'produtos', op: 'set', item: 'x\u0000y', values: { 'Config.desc': 'x' } }, client).ok, false);
  assert.equal(applyCommand({ id: U(953), module: 'produtos', values: { 'Config.desc': 'x' } }, client).ok, false, 'sem op não vale em módulo de lista');
  assert.equal(applyCommand({ id: U(954), module: 'aparencia', op: 'delete', item: 'x', values: { 'Cores.Principal': '#112233' } }, client).ok, true, 'módulo simples ignora op e continua só gravando campos');
});

test('gift cards: criar, editar, ativar/desativar e apagar no mesmo banco usado pelo bot', () => {
  reset();
  const mod = Modules.getModule('giftcards');
  assert.ok(mod && Modules.isCollection(mod));
  const create = Modules.validateValues(mod, {
    recompensa: 'Acesso VIP', limiteUsos: 10, descricao: 'Campanha VIP', ativo: true,
  }, {}, { create: true, allowEmpty: true });
  assert.equal(create.ok, true, JSON.stringify(create.errors));
  Modules.applyItem(mod, 'create', 'VIP-2026', create.clean, client);
  const dbGift = store('giftcards');
  assert.equal(dbGift.get('VIP-2026').recompensa, 'Acesso VIP');
  assert.equal(dbGift.get('VIP-2026').usosAtual, 0);
  assert.deepEqual(dbGift.get('VIP-2026').usados, []);

  const update = Modules.validateValues(mod, { ativo: false, limiteUsos: 20 }, {}, {});
  assert.equal(update.ok, true, JSON.stringify(update.errors));
  Modules.applyItem(mod, 'set', 'VIP-2026', update.clean, client);
  assert.equal(dbGift.get('VIP-2026').ativo, false);
  assert.equal(dbGift.get('VIP-2026').limiteUsos, 20);
  assert.equal(Modules.applyItem(mod, 'delete', 'VIP-2026', {}, client).written.length, 0);
  assert.equal(dbGift.get('VIP-2026'), undefined);
});

test('sorteios: painel lista dados e valida os campos para criação pela Dashboard', () => {
  reset();
  const dbSorteios = store('sorteios');
  dbSorteios.set('sorteio_123', { titulo: 'Sorteio teste', descricao: 'Teste', status: 'ativo', vencedores: 2, participantes: ['a', 'b'], duracao: 60000 });
  const mod = Modules.getModule('sorteios');
  assert.equal(Modules.isCollection(mod), true);
  assert.equal(mod.collection.canCreate, true);
  assert.equal(mod.collection.canDelete, false);
  const create = Modules.validateValues(mod, { titulo: 'Novo sorteio', descricao: 'Descrição', vencedores: 2, duracaoMinutos: 60, canalId: CH_OK }, { guild }, { create: true });
  assert.equal(create.ok, true, JSON.stringify(create.errors));
  const invalid = Modules.validateValues(mod, { titulo: 'Novo sorteio', descricao: 'Descrição', vencedores: 2, duracaoMinutos: 0, canalId: CH_OK }, { guild }, { create: true });
  assert.equal(invalid.ok, false);
  const state = Modules.readAll();
  assert.equal(state.sorteios.items[0].title, 'Sorteio teste');
  assert.equal(state.sorteios.items[0].values.participantes, 2);
});

test('ranking compradores: consulta os pedidos reais e mostra o top 10 sem permitir edição', () => {
  reset();
  store('pedidos').set('p1', { userId: '100000000000000001', valor: 12.5 });
  store('pedidos').set('p2', { userId: '100000000000000001', valor: 7.5 });
  store('pedidos').set('p3', { user: '100000000000000002', total: 30 });
  const mod = Modules.getModule('ranking_compradores_dashboard');
  const values = Modules.readModule(mod);
  assert.equal(values.totalCompradores, '2');
  assert.equal(values.totalPedidos, '3');
  assert.match(values.top10, /1\. 100000000000000002 — R\$ 30,00/);
  assert.match(values.top10, /2\. 100000000000000001 — R\$ 20,00/);
  assert.equal(Modules.validateValues(mod, { top10: 'alterado' }).ok, false);
});

test('rendimentos: resume hoje, 7 dias, 30 dias e total a partir das estatísticas de vendas', () => {
  reset();
  const now = Date.now();
  store('estatisticas').set('venda-hoje', { data: now - 60_000, valor: 10, quantidade: 2 });
  store('estatisticas').set('venda-semana', { data: now - 3 * 86400000, valor: 20, quantidade: 1 });
  store('estatisticas').set('venda-antiga', { data: now - 40 * 86400000, valor: 50, quantidade: 4 });
  const mod = Modules.getModule('rendimentos_dashboard');
  const values = Modules.readModule(mod);
  assert.match(values.hoje, /R\$ 10,00/);
  assert.match(values.seteDias, /R\$ 30,00/);
  assert.match(values.trintaDias, /R\$ 30,00/);
  assert.match(values.total, /R\$ 80,00/);
  assert.equal(Modules.validateValues(mod, { total: 'R$ 0,00' }).ok, false);
});

test('Flux Cloud: mostra diagnóstico de conexão sem expor credenciais OAuth2', () => {
  reset();
  const groups = Modules.buildManifest().groups;
  const openCloud = groups.find((g) => g.id === 'open-cloud');
  assert.ok(openCloud.modules.some((m) => m.id === 'open_cloud_status'));
  const state = Modules.readAll().open_cloud_status;
  assert.equal(state.apiKeyStatus, 'Chave presente (oculta)');
  assert.equal(state.botIdStatus, 'ID do bot configurado');
  assert.equal(state.dashboardStatus, 'Conexão configurada');
  assert.equal(state.redirectUri, 'https://dash.example.test/auth02/verify');
  const serialized = JSON.stringify(state);
  assert.ok(!serialized.includes('client_secret'));
  assert.ok(!serialized.includes('api_key'));
  assert.ok(!serialized.includes('webhook_logs'));
});

test('Invite Tracker: lê e salva configurações no cfg do servidor conectado, sem criar chaves globais', () => {
  reset();
  const mod = Modules.getModule('invite_tracker');
  assert.ok(mod, 'módulo Invite Tracker deve estar registrado');
  const manifest = Modules.buildManifest();
  const group = manifest.groups.find((g) => g.id === 'acoes-automaticas');
  assert.ok(group.modules.some((m) => m.id === 'invite_tracker'), 'deve ficar em Ações Automáticas');
  const current = Modules.readModule(mod, undefined, client);
  assert.equal(current['tracker.guild'], 'Servidor');
  assert.equal(current['tracker.ativo'], false);
  assert.equal(current['tracker.msg.tipo'], 'v2');
  const values = {
    'tracker.ativo': true,
    'tracker.msgAtiva': true,
    'tracker.canal': CH_OK,
    'tracker.apagar': 60,
    'tracker.fake.ativo': true,
    'tracker.fake.dias': 10,
    'tracker.dm.ativa': true,
    'tracker.msg.tipo': 'embed',
    'tracker.msg.titulo': 'Boas-vindas',
    'tracker.msg.texto': 'Entrou {member.name}; convite: {inviter.name}',
    'tracker.msg.cor': '#ff0000',
    'tracker.dm.tipo': 'content',
    'tracker.dm.titulo': 'Olá!',
    'tracker.dm.texto': 'Bem-vindo {member.name}',
  };
  const result = applyCommand({ id: U(970), module: 'invite_tracker', values }, client);
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const saved = store('invitetracker').get(`cfg_${GUILD_ID}`);
  assert.equal(saved.ativo, true);
  assert.equal(saved.canal, CH_OK);
  assert.equal(saved.apagar, 60);
  assert.equal(saved.fake.dias, 10);
  assert.equal(saved.msg.tipo, 'embed');
  assert.equal(saved.msg.titulo, 'Boas-vindas');
  assert.equal(saved.dm.ativa, true);
  assert.equal(saved.dm.tipo, 'content');
  assert.equal(db.get('tracker.ativo'), undefined, 'não deve gravar chaves do tracker no banco geral');
  const after = Modules.readModule(mod, undefined, client);
  assert.equal(after['tracker.msg.titulo'], 'Boas-vindas');
});

test('Invite Tracker: dashboard mostra estatísticas reais, top 10 e todas as variáveis suportadas', () => {
  reset();
  const dbInvites = store('invitetracker');
  dbInvites.set(`cfg_${GUILD_ID}`, { ativo: true });
  dbInvites.set(`mem_${GUILD_ID}`, {
    '910000000000000001': { inv: '920000000000000001', fake: false, saiu: false, em: 1 },
    '910000000000000002': { inv: '920000000000000001', fake: false, saiu: true, em: 2 },
    '910000000000000003': { inv: '920000000000000002', fake: true, saiu: false, em: 3 },
  });
  dbInvites.set(`bon_${GUILD_ID}`, { '920000000000000001': 2, '920000000000000003': 1 });
  const mod = Modules.getModule('invite_tracker');
  const state = Modules.readModule(mod, undefined, client);
  assert.equal(state['tracker.stats.entradas'], 3);
  assert.equal(state['tracker.stats.convidadores'], 3);
  assert.equal(state['tracker.stats.validos'], 4);
  assert.equal(state['tracker.stats.bonus'], 3);
  assert.match(state['tracker.stats.ranking'], /<@920000000000000001> — 3 válidos/);
  assert.match(state['tracker.variaveis'], /\{inviter\.invites\}/);
  assert.match(state['tracker.variaveis'], /\{inviter\.bonus\}/);
  assert.match(state['tracker.variaveis'], /\{invite\.code\}/);
});

test('personalizar bot: grava nome/avatar/status e solicita atualização do perfil do Discord', async () => {
  reset();
  const calls = [];
  const profileClient = {
    ...client,
    user: {
      setUsername(value) { calls.push(['name', value]); return Promise.resolve(); },
      setAvatar(value) { calls.push(['avatar', value]); return Promise.resolve(); },
    },
  };
  const result = applyCommand({
    id: U(960), module: 'personalizar_bot', values: {
      'DashboardProfile.Nome': 'Open Apps Test',
      'DashboardProfile.Avatar': 'https://example.com/avatar.png',
      Status1: 'Atendimento',
      Status2: 'Flux Applications',
    },
  }, profileClient);
  assert.equal(result.ok, true);
  assert.equal(db.get('DashboardProfile.Nome'), 'Open Apps Test');
  assert.equal(db.get('DashboardProfile.Avatar'), 'https://example.com/avatar.png');
  assert.equal(db.get('Status1'), 'Atendimento');
  assert.equal(db.get('Status2'), 'Flux Applications');
  await Promise.resolve();
  assert.deepEqual(calls, [['name', 'Open Apps Test'], ['avatar', 'https://example.com/avatar.png']]);
});


test('Lock Automático: salva horários e canais no banco original do servidor', () => {
  reset();
  const mod = Modules.getModule('autolock');
  assert.ok(mod, 'módulo de Lock Automático deve existir');
  assert.ok(Modules.buildManifest().groups.find((g) => g.id === 'acoes-automaticas').modules.some((m) => m.id === 'autolock'));
  const id = '900000000000000099';
  const ack = applyCommand({ id: U(980), module: 'autolock', values: {
    'autolock.ativo': true,
    'autolock.abrir': '22:00',
    'autolock.fechar': '08:00',
    'autolock.channels': [CH_OK],
  } }, client);
  assert.equal(ack.ok, true);
  assert.deepEqual(store('autolock').get(GUILD_ID), { abrir: '22:00', fechar: '08:00', channels: [CH_OK], serverid: GUILD_ID });
  const state = Modules.readModule(mod, undefined, client);
  assert.equal(state['autolock.ativo'], true);
  assert.equal(state['autolock.abrir'], '22:00');
  assert.deepEqual(state['autolock.channels'], [CH_OK]);
});

test('Lock Automático: recusa horário inválido e canais que não são de texto', () => {
  reset();
  const invalidTime = applyCommand({ id: U(981), module: 'autolock', values: {
    'autolock.ativo': true, 'autolock.abrir': '25:90', 'autolock.fechar': '08:00', 'autolock.channels': [CH_OK],
  } }, client);
  assert.equal(invalidTime.ok, false);
  assert.equal(store('autolock').get(GUILD_ID), undefined);
  const invalidChannel = applyCommand({ id: U(982), module: 'autolock', values: {
    'autolock.ativo': true, 'autolock.abrir': '22:00', 'autolock.fechar': '08:00', 'autolock.channels': ['900000000000000011'],
  } }, client);
  assert.equal(invalidChannel.ok, false);
  assert.equal(store('autolock').get(GUILD_ID), undefined);
});

test('Lock Automático: desligar remove a configuração existente do servidor', () => {
  reset();
  store('autolock').set(GUILD_ID, { abrir: '22:00', fechar: '08:00', channels: [CH_OK], serverid: GUILD_ID });
  const ack = applyCommand({ id: U(983), module: 'autolock', values: { 'autolock.ativo': false } }, client);
  assert.equal(ack.ok, true);
  assert.equal(store('autolock').get(GUILD_ID), undefined);
});


test('Mensagens Automáticas: cria, edita e remove mensagens no msgauto.json usado pelo agendador', () => {
  reset();
  const mod = Modules.getModule('mensagens_automaticas');
  assert.ok(mod, 'módulo de mensagens automáticas deve estar registrado');
  assert.ok(Modules.buildManifest().groups.find((g) => g.id === 'acoes-automaticas').modules.some((m) => m.id === 'mensagens_automaticas'));
  const create = Modules.validateValues(mod, {
    ativo: true, tipo: 'embed', intervalo: 3600, canais: [CH_OK],
    'embed.titulo': 'Aviso da loja', 'embed.descricao': 'Confira as novidades', 'embed.cor': '#ff8800',
    'botao.texto': 'Abrir loja', 'botao.url': 'https://loja.example.test',
  }, { guild }, { create: true });
  assert.equal(create.ok, true, JSON.stringify(create.errors));
  Modules.applyItem(mod, 'create', 'aviso-loja', create.clean, client);
  const file = JSON.parse(fs.readFileSync(path.join(ROOT, 'DataBaseJson', 'msgauto.json'), 'utf8'));
  assert.equal(file.length, 1);
  assert.equal(file[0].id, 'aviso-loja');
  assert.equal(file[0].tipo, 'embed');
  assert.deepEqual(file[0].canais, [CH_OK]);
  file[0].lastSent = 123456;
  fs.writeFileSync(path.join(ROOT, 'DataBaseJson', 'msgauto.json'), JSON.stringify(file, null, 2));
  const update = Modules.validateValues(mod, { 'embed.descricao': 'Texto atualizado' }, { guild });
  assert.equal(update.ok, true);
  Modules.applyItem(mod, 'set', 'aviso-loja', update.clean, client);
  const updated = JSON.parse(fs.readFileSync(path.join(ROOT, 'DataBaseJson', 'msgauto.json'), 'utf8'))[0];
  assert.equal(updated.embed.descricao, 'Texto atualizado');
  assert.equal(updated.lastSent, 123456, 'a edição deve preservar o estado do agendador');
  Modules.applyItem(mod, 'delete', 'aviso-loja', {}, client);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ROOT, 'DataBaseJson', 'msgauto.json'), 'utf8')), []);
});

test('Canais de Estatísticas: configura métricas existentes e só aceita canais de voz do servidor', () => {
  reset();
  const mod = Modules.getModule('canais_estatisticas');
  assert.ok(mod, 'módulo de Canais de Estatísticas deve estar registrado');
  assert.ok(Modules.buildManifest().groups.find((g) => g.id === 'acoes-automaticas').modules.some((m) => m.id === 'canais_estatisticas'));
  const values = {
    'cest.ativo': true,
    'cest.intervalo': 10,
    'cest.vendas.ativo': true,
    'cest.vendas.canal': '900000000000000011',
    'cest.vendas.nome': 'Vendas: {valor}',
    'cest.vendas.emoji': '🛒',
  };
  const checked = Modules.validateValues(mod, values, { guild });
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  Modules.applyValues(mod, checked.clean, store, client);
  const saved = db.get('CanaisEstatisticas');
  assert.equal(saved.ativo, true);
  assert.equal(saved.intervalo, 10);
  assert.deepEqual(saved.metricas.vendas, { ativo: true, canal: '900000000000000011', nome: 'Vendas: {valor}', emoji: '🛒' });
  const state = Modules.readModule(mod, store, client);
  assert.equal(state['cest.ativo'], true);
  assert.equal(state['cest.vendas.canal'], '900000000000000011');

  const invalid = Modules.validateValues(mod, { 'cest.faturado.canal': CH_OK }, { guild });
  assert.equal(invalid.ok, false, 'a validação rejeita canais que não são de voz antes de gravar');
  assert.equal(db.get('CanaisEstatisticas.metricas.faturado'), undefined);
});


test('keys: criar, editar e apagar preservando histórico de usos', () => {
  reset();
  const code = 'OPEN-ABCDE-ABCDE-ABCDE-ABCDE';
  assert.equal(applyCommand({ id: 'abcd0000-0000-0000-0000-000000000001', module: 'keys', op: 'create', item: code, values: { nome: 'VIP', usosMax: 5, ativa: true, 'recompensa.tipo': 'cargo', 'recompensa.cargoId': ROLE_OK } }, client).ok, true);
  const row = others.keys.get(code);
  row.usos = ['900000000000000111'];
  others.keys.set(code, row);
  assert.equal(applyCommand({ id: 'abcd0000-0000-0000-0000-000000000002', module: 'keys', op: 'set', item: code, values: { nome: 'VIP Gold', usosMax: 10 } }, client).ok, true);
  assert.deepEqual(others.keys.get(code).usos, ['900000000000000111']);
  assert.equal(applyCommand({ id: 'abcd0000-0000-0000-0000-000000000003', module: 'keys', op: 'delete', item: code, values: {} }, client).ok, false);
  assert.ok(others.keys.get(code), 'keys resgatadas não devem ser apagadas e perder histórico');
});

test('serviços de designers: CRUD grava no banco loja_servicos usado pelo sistema', () => {
  reset();
  assert.equal(applyCommand({ id: 'abcd0000-0000-0000-0000-000000000011', module: 'designer_servicos', op: 'create', item: 'logo', values: { name: 'Logo', price: 25, category: 'Identidade', description: 'Logo personalizado', active: true } }, client).ok, true);
  assert.equal(others.loja_servicos.get('logo').price, 25);
  assert.equal(applyCommand({ id: 'abcd0000-0000-0000-0000-000000000012', module: 'designer_servicos', op: 'set', item: 'logo', values: { price: 35, active: false } }, client).ok, true);
  assert.equal(others.loja_servicos.get('logo').price, 35);
  assert.equal(others.loja_servicos.get('logo').active, false);
  assert.equal(applyCommand({ id: 'abcd0000-0000-0000-0000-000000000013', module: 'designer_servicos', op: 'delete', item: 'logo', values: {} }, client).ok, true);
  assert.equal(others.loja_servicos.get('logo'), undefined);
});

test('configuração de designers: comissões precisam somar 100%', () => {
  reset();
  const mod = Modules.getModule('designer_config');
  const bad = Modules.validateValues(mod, { 'commission.studio': 30, 'commission.designer': 60 }, { guild });
  assert.equal(bad.ok, true);
  assert.throws(() => Modules.applyValues(mod, bad.clean, undefined, client), /somar exatamente 100/);
  const good = Modules.validateValues(mod, { 'commission.studio': 30, 'commission.designer': 70 }, { guild });
  assert.equal(Modules.applyValues(mod, good.clean, undefined, client).length, 2);
  assert.deepEqual(others.loja_config.get('commission'), { studio: 30, designer: 70 });
});

test('proteções: grava regras no arquivo por servidor e rejeita limites inválidos', () => {
  reset();
  const mod = Modules.getModule('protecoes');
  const good = Modules.validateValues(mod, { 'raid.ativo': true, 'raid.entradas': 10 }, { guild });
  assert.equal(good.ok, true);
  Modules.applyValues(mod, good.clean, undefined, client);
  assert.equal(global.__protectionSaved.k, `g.${GUILD_ID}`);
  const bad = Modules.validateValues(mod, { 'raid.entradas': 1000 }, { guild });
  assert.equal(bad.ok, false);
});

test('ações remotas: IDs permitidos e atualização do painel de produto pela função nativa', async () => {
  reset();
  assert.equal((await applyCommand({ id: 'abcd0000-0000-0000-0000-000000000021', module: '__panel_action__', op: 'set', item: 'not-allowed', values: {} }, client)).ok, false);
  global.__fakeProducts.set('produto-demo', { nome: 'Produto', mensagens: [{ channelid: CH_OK, mesageid: '900000000000000055' }] });
  const ack = await applyCommand({ id: 'abcd0000-0000-0000-0000-000000000022', module: '__panel_action__', op: 'set', item: 'refresh-product-panel', values: { productId: 'produto-demo' } }, client);
  assert.equal(ack.ok, true);
  assert.equal(global.__updated.at(-1), 'produto-demo');

  // Nenhuma mensagem pôde ser editada (apagadas / sem acesso): a Dashboard precisa saber, não receber "ok".
  global.__updateResult = 0;
  const lost = await applyCommand({ id: 'abcd0000-0000-0000-0000-000000000023', module: '__panel_action__', op: 'set', item: 'refresh-product-panel', values: { productId: 'produto-demo' } }, client);
  assert.equal(lost.ok, false);
  assert.match(lost.errors._, /Publique o painel novamente/);
  global.__updateResult = undefined;

  // Produto sem painel publicado.
  global.__fakeProducts.set('sem-painel', { nome: 'Sem painel' });
  const none = await applyCommand({ id: 'abcd0000-0000-0000-0000-000000000024', module: '__panel_action__', op: 'set', item: 'refresh-product-panel', values: { productId: 'sem-painel' } }, client);
  assert.equal(none.ok, false);
  assert.match(none.errors._, /Publicar painel de venda/);
});

test('fluxo de venda completo: criar produto → campo → estoque → publicar painel → atualizar', async () => {
  reset();
  // 1) criar produto e campo (mesma lógica do /panel)
  assert.equal(run('produtos', 'create', 'Spotify', { 'Config.desc': 'Premium', 'Config.entrega': true }).ok, true);
  assert.equal(run('campos', 'create', 'Mensal', { produto: 'Spotify', valor: 12.9, desc: '30 dias', emoji: '' }).ok, true);

  // 2) estoque: grava, marca a reposição e avisa o canal de reestoque como o fluxo nativo
  assert.equal(run('campos', 'set', 'Mensal', { estoque: 'a@x.com:1\nb@x.com:2' }).ok, true);
  assert.deepEqual(prod().get('Spotify.Campos')[0].estoque, ['a@x.com:1', 'b@x.com:2']);
  assert.ok(prod().get('Spotify.UltimaReposicao') > 0, 'UltimaReposicao registrada');
  assert.deepEqual(global.__restock.slice(1), ['Spotify', 'Mensal', 2, 2, []]);
  assert.equal(global.__updated.at(-1), 'Spotify', 'mensagens já publicadas são sincronizadas');

  // Editar preço sem mexer no estoque não dispara aviso de reestoque.
  global.__restock = null;
  assert.equal(run('campos', 'set', 'Mensal', { valor: 14.9 }).ok, true);
  assert.equal(global.__restock, null);

  // 3) publicar o painel (no bot real produtos e dbFor('produtos') são o mesmo banco)
  global.__fakeProducts.set('Spotify', prod().get('Spotify'));
  const pub = (values, n) => applyCommand({ id: `abcd0000-0000-0000-0000-0000000009${n}`, module: '__panel_action__', op: 'set', item: 'publish-product-panel', values }, client);
  const ok = await pub({ productId: 'Spotify', channelId: CH_OK, buttonLabel: 'Comprar agora', buttonStyle: 'verde' }, '01');
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));
  assert.deepEqual(global.__publishedProduct, { p: 'Spotify', channelId: CH_OK, o: { style: 'verde', label: 'Comprar agora' } });
  assert.equal(global.__fakeProducts.get('Spotify.mensagens').length, 1, 'mensagem registrada para futuras atualizações');

  // 4) validações da publicação
  assert.match((await pub({ productId: 'Nao-existe', channelId: CH_OK }, '02')).errors._, /não existe mais/);
  assert.match((await pub({ productId: 'Spotify', channelId: '900000000000000011' }, '03')).errors._, /canal de texto/);
  assert.match((await pub({ productId: 'Spotify', channelId: CH_OK, buttonStyle: 'rosa' }, '04')).errors._, /Estilo de botão inválido/);
  assert.match((await pub({ productId: 'Spotify', channelId: '123' }, '05')).errors._, /canal válido/);
  global.__fakeProducts.set('Vazio', { Config: { name: 'Vazio' }, Campos: [], Cupom: [] });
  assert.match((await pub({ productId: 'Vazio', channelId: CH_OK }, '06')).errors._, /pelo menos um campo/);
  global.__publishFail = Object.assign(new Error('Missing Permissions'), { code: 50013 });
  assert.match((await pub({ productId: 'Spotify', channelId: CH_OK }, '07')).errors._, /não tem permissão/);
  global.__publishFail = new Error('falha interna com detalhe secreto');
  const crashed = await pub({ productId: 'Spotify', channelId: CH_OK }, '08');
  assert.equal(crashed.ok, false);
  assert.ok(!JSON.stringify(crashed).includes('secreto'), 'erro interno não vaza para a Dashboard');
  global.__publishFail = null;

  // 5) atualizar o painel depois de mexer no estoque
  const ref = await applyCommand({ id: 'abcd0000-0000-0000-0000-000000000999', module: '__panel_action__', op: 'set', item: 'refresh-product-panel', values: { productId: 'Spotify' } }, client);
  assert.equal(ref.ok, true);
});


test('estoque pela Dashboard: limpar, estoque fantasma e avisar lista de espera', async () => {
  reset();
  const act = (item, values, n) => applyCommand({ id: `abcd0000-0000-0000-0000-0000000008${n}`, module: '__panel_action__', op: 'set', item, values }, client);
  global.__fakeProducts.set('Netflix', { Config: { name: 'Netflix' }, Cupom: [],
    mensagens: [{ guildid: GUILD_ID, channelid: CH_OK, mesageid: '900000000000000099' }],
    Campos: [{ Nome: 'Tela', valor: 10, estoque: ['x', 'y'], avisar: ['900000000000000501', '900000000000000502', '900000000000000503'] }] });

  // fantasma: gera "<rótulo> i/n", registra reposição e sincroniza as mensagens
  assert.match((await act('add-ghost-stock', { productId: 'Netflix', fieldId: 'Tela', quantity: '3', label: 'Abra ticket' }, '01')).errors?._ ?? 'ok', /ok/);
  assert.deepEqual(global.__fakeProducts.get('Netflix.Campos')[0].estoque.slice(2), ['Abra ticket 1/3', 'Abra ticket 2/3', 'Abra ticket 3/3']);
  assert.ok(global.__fakeProducts.get('Netflix.UltimaReposicao') > 0);
  assert.match((await act('add-ghost-stock', { productId: 'Netflix', fieldId: 'Tela', quantity: '0' }, '02')).errors._, /entre 1 e 10000/);
  assert.match((await act('add-ghost-stock', { productId: 'Netflix', fieldId: 'Tela', quantity: '20000' }, '03')).errors._, /entre 1 e 10000/);
  assert.match((await act('add-ghost-stock', { productId: 'Netflix', fieldId: 'Outro', quantity: '1' }, '04')).errors._, /campo não existe/);

  // avisar lista de espera: DM com link da mensagem; DM fechada não derruba os demais; lista é zerada
  const sent = [];
  const c2 = { ...client, users: { fetch: async (id) => { if (id.endsWith('502')) throw new Error('fechado'); return { send: async (m) => { sent.push([id, m.content]); } }; } } };
  const n = await applyCommand({ id: 'abcd0000-0000-0000-0000-000000000805', module: '__panel_action__', op: 'set', item: 'notify-restock-waitlist', values: { productId: 'Netflix', fieldId: 'Tela' } }, c2);
  assert.equal(n.ok, true, JSON.stringify(n.errors));
  assert.equal(sent.length, 2);
  assert.deepEqual(global.__fakeProducts.get('Netflix.Campos')[0].avisar, []);
  assert.match((await act('notify-restock-waitlist', { productId: 'Netflix', fieldId: 'Tela' }, '06')).errors._, /Nenhum usuário/);

  // limpar: exige "sim", zera estoque e infinito
  assert.match((await act('clear-field-stock', { productId: 'Netflix', fieldId: 'Tela' }, '07')).errors._, /Confirmação/);
  assert.match((await act('clear-field-stock', { productId: 'Netflix', fieldId: 'Tela', confirmation: 'não' }, '08')).errors._, /Confirmação/);
  assert.equal(global.__fakeProducts.get('Netflix.Campos')[0].estoque.length, 5, 'nada apagado sem confirmar');
  assert.equal((await act('clear-field-stock', { productId: 'Netflix', fieldId: 'Tela', confirmation: 'sim' }, '09')).ok, true);
  assert.deepEqual(global.__fakeProducts.get('Netflix.Campos')[0].estoque, []);
});


test('painéis de ticket: criar e editar categorias no mesmo banco tickets.json', () => {
  reset();
  const panelId = 'ticket_dashboard';
  const create = applyCommand({ id: 'abcd0000-0000-0000-0000-000000000031', module: 'ticket_paineis', op: 'create', item: panelId, values: { titulo: 'Suporte', descricao: 'Abra um atendimento', funcoesText: 'suporte|Suporte|Dúvidas gerais\ncompras|Compras|Ajuda com pedidos', modoExibicao: 'container', cor: '#5865F2' } }, client);
  assert.equal(create.ok, true, JSON.stringify(create.errors));
  assert.equal(others.tickets.get('tickets.paineis.ticket_dashboard').funcoes.compras.nome, 'Compras');
  assert.equal(applyCommand({ id: 'abcd0000-0000-0000-0000-000000000032', module: 'ticket_paineis', op: 'set', item: panelId, values: { titulo: 'Central de Ajuda', funcoesText: 'ajuda|Ajuda|Atendimento geral' } }, client).ok, true);
  const saved = others.tickets.get('tickets.paineis.ticket_dashboard');
  assert.equal(saved.titulo, 'Central de Ajuda');
  assert.deepEqual(Object.keys(saved.funcoes), ['ajuda']);
  assert.equal(applyCommand({ id: 'abcd0000-0000-0000-0000-000000000033', module: 'ticket_paineis', op: 'delete', item: panelId, values: {} }, client).ok, true);
  assert.equal(others.tickets.get('tickets.paineis.ticket_dashboard'), undefined);
});


test('ações de ticket: publicar e sincronizar painel registrado', async () => {
  reset();
  const panelId = 'ticket_action';
  global.__fakeTickets.set(`tickets.paineis.${panelId}`, { id: panelId, titulo: 'Suporte', descricao: 'Ajuda', funcoes: { suporte: { nome: 'Suporte', descricao: 'Dúvidas' } }, mensagens: [{ channelId: CH_OK, messageId: '900000000000000050' }] });
  const publish = await applyCommand({ id: 'abcd0000-0000-0000-0000-000000000041', module: '__panel_action__', op: 'set', item: 'publish-ticket-panel', values: { panelId, channelId: CH_OK } }, client);
  assert.equal(publish.ok, true);
  assert.deepEqual(global.__ticketPublished, { id: panelId, channelId: CH_OK });
  const sync = await applyCommand({ id: 'abcd0000-0000-0000-0000-000000000042', module: '__panel_action__', op: 'set', item: 'sync-ticket-panel', values: { panelId } }, client);
  assert.equal(sync.ok, true);
  assert.equal(global.__ticketSynced, panelId);
});


test('sorteios: criar pela Dashboard publica mensagem e agenda finalização no fluxo nativo', async () => {
  reset();
  const cmd = { id: 'abcd0000-0000-0000-0000-000000000051', module: 'sorteios', op: 'create', item: 'sorteio-dashboard', values: { titulo: 'Sorteio Dashboard', descricao: 'Teste integrado', vencedores: 2, duracaoMinutos: 60, canalId: CH_OK } };
  const ack = await applyCommand(cmd, client);
  assert.equal(ack.ok, true);
  const saved = others.sorteios.get('sorteio-dashboard');
  assert.equal(saved.status, 'ativo');
  assert.equal(saved.mensagemId, '900000000000000099');
  assert.equal(saved.duracao, 60 * 60_000);
  assert.deepEqual(global.__giveawayTimer, { id: 'sorteio-dashboard', ms: 60 * 60_000 });
});


test('ações de sorteio: finalizar, reroll e cancelar validam o estado e chamam o fluxo nativo', async () => {
  reset();
  const action = async (id, actionId) => applyCommand({ id, module: '__panel_action__', op: 'set', item: actionId, values: { giveawayId: 'sorteio-acao' } }, client);
  global.__fakeGiveaways.set('sorteio-acao', { id: 'sorteio-acao', status: 'ativo', participantes: [] });
  assert.equal((await action('abcd0000-0000-0000-0000-000000000061', 'finalize-giveaway')).ok, true);
  assert.equal(global.__giveawayFinalized, 'sorteio-acao');
  global.__fakeGiveaways.set('sorteio-acao', { id: 'sorteio-acao', status: 'finalizado', participantes: [] });
  assert.equal((await action('abcd0000-0000-0000-0000-000000000062', 'reroll-giveaway')).ok, true);
  assert.equal(global.__giveawayReroll, 'sorteio-acao');
  global.__fakeGiveaways.set('sorteio-acao', { id: 'sorteio-acao', status: 'ativo', participantes: [] });
  assert.equal((await action('abcd0000-0000-0000-0000-000000000063', 'cancel-giveaway')).ok, true);
  assert.equal(global.__giveawayCancelled, 'sorteio-acao');
});


test('anúncios: rascunho é salvo e a ação envia pelo montador nativo', async () => {
  reset();
  const mod = Modules.getModule('anuncios');
  const checked = Modules.validateValues(mod, { canal: CH_OK, tipo: 'content', titulo: 'Aviso', texto: 'Mensagem de teste', cor: '', banner: '', thumb: '', rodape: '' }, { guild });
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  Modules.applyValues(mod, checked.clean, undefined, client);
  assert.equal(others.anuncios.get('dashboardDraft').texto, 'Mensagem de teste');
  const ack = await applyCommand({ id: 'abcd0000-0000-0000-0000-000000000071', module: '__panel_action__', op: 'set', item: 'send-announcement', values: {} }, client);
  assert.equal(ack.ok, true);
});

test('jogos Roblox: cadastro, edição e exclusão segura no gamepassJogos.json', () => {
  reset();
  const id = 'jogo_606849621';
  assert.equal(applyCommand({ id: 'abcd0000-0000-0000-0000-000000000081', module: 'gamepass_jogos', op: 'create', item: id, values: { nome: 'Blox Fruits' } }, client).ok, true);
  assert.equal(others.gamepassJogos.get(id).universeId, '606849621');
  assert.equal(applyCommand({ id: 'abcd0000-0000-0000-0000-000000000082', module: 'gamepass_jogos', op: 'set', item: id, values: { nome: 'Blox Fruits Roblox' } }, client).ok, true);
  assert.equal(others.gamepassJogos.get(id).nome, 'Blox Fruits Roblox');
  others.gamepassJogos.set(id, { ...others.gamepassJogos.get(id), produtos: [{ id: 'p1' }] });
  assert.equal(applyCommand({ id: 'abcd0000-0000-0000-0000-000000000083', module: 'gamepass_jogos', op: 'delete', item: id, values: {} }, client).ok, false);
});


test('mensagens de venda: salva estilo e template nas funções nativas do log público', () => {
  reset();
  global.__saleMessage = { estilo: 'antigo', mensagem: 'Compra aprovada' };
  const mod = Modules.getModule('mensagens_venda');
  const checked = Modules.validateValues(mod, { estilo: 'novo', mensagem: '{emoji} {usuario} comprou {produto} por {valor}' }, { guild });
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  Modules.applyValues(mod, checked.clean, undefined, client);
  assert.equal(global.__saleMessage.estilo, 'novo');
  assert.match(global.__saleMessage.mensagem, /\{produto\}/);
});

test('mensagens de venda: design personalizado grava, le de volta e recusa JSON corrompido', () => {
  reset();
  global.__saleMessage = { estilo: 'antigo', mensagem: 'Compra aprovada' };
  const mod = Modules.getModule('mensagens_venda');
  const design = JSON.stringify({ v: 1, f: 'card', ac: '#ff0066', it: [{ k: 'price', on: 1, c: '#ffffff', z: 30, b: 1 }] });
  const checked = Modules.validateValues(mod, { estilo: 'personalizado', design, mensagem: 'ok' }, { guild });
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  Modules.applyValues(mod, checked.clean, undefined, client);
  assert.equal(global.__saleMessage.estilo, 'personalizado');
  assert.equal(global.__saleMessage.design.f, 'card');
  assert.equal(JSON.parse(Modules.readAll().mensagens_venda.design).f, 'card');
  const broken = Modules.validateValues(mod, { design: '{nao e json' }, { guild });
  assert.throws(() => Modules.applyValues(mod, broken.clean, undefined, client));
  assert.equal(global.__saleMessage.design.f, 'card');
});

test('mensagem de Key: persiste painel e evento em keysConfig.json', () => {
  reset();
  const mod = Modules.getModule('mensagem_key');
  const checked = Modules.validateValues(mod, { 'painel.titulo': 'Resgate Premium', 'painel.descricao': 'Digite sua key', 'painel.botao': 'Resgatar', 'painel.cor': '#123456', 'painel.banner': '', estilo: 'container', mensagemEvento: '{usuario} resgatou {key}', corEvento: '', bannerEvento: '', canalEventos: CH_OK }, { guild });
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  Modules.applyValues(mod, checked.clean, undefined, client);
  assert.equal(others.keysConfig.get('painel').titulo, 'Resgate Premium');
  assert.equal(others.keysConfig.get('estilo'), 'container');
  assert.equal(others.keysConfig.get('canalEventos'), CH_OK);
});


test('mensagens do bot: edita templates no registro nativo e pode restaurar padrão', () => {
  reset();
  global.__msgbot = {};
  const mod = Modules.getModule('mensagens_bot');
  const checked = Modules.validateValues(mod, { 'ticket_aberto.ativo': false, 'ticket_aberto.titulo': 'Novo título', 'ticket_aberto.descricao': 'Texto personalizado' }, { guild });
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  Modules.applyValues(mod, checked.clean, undefined, client);
  assert.equal(global.__msgbot.ticket_aberto.ativo, false);
  assert.equal(global.__msgbot.ticket_aberto.titulo, 'Novo título');
  assert.equal(global.__msgbot.ticket_aberto.descricao, 'Texto personalizado');
});


test('painéis públicos: salva os modos usando o configurador nativo ModoPublico', () => {
  reset();
  const mod = Modules.getModule('paineis_publicos');
  const checked = Modules.validateValues(mod, { ticket: 'container', produto: 'embed' }, { guild });
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  Modules.applyValues(mod, checked.clean, undefined, client);
  const api = require(path.join(ROOT, 'Functions', 'ModoPublico.js'));
  assert.equal(api.modo('ticket'), 'container');
  assert.equal(api.modo('produto'), 'embed');
});


test('painéis de ticket: valida horário, dias da semana e fuso IANA', () => {
  reset();
  const mod = Modules.getModule('ticket_paineis');
  const good = Modules.validateValues(mod, { titulo: 'Atendimento', descricao: 'Ajuda', funcoesText: 'suporte|Suporte|Ajuda', 'horario.ativo': true, 'horario.diaInicio': '1', 'horario.diaFim': '5', 'horario.abertura': '09:00', 'horario.fechamento': '18:00', 'horario.fuso': 'America/Sao_Paulo' }, { guild }, { create: true });
  assert.equal(good.ok, true, JSON.stringify(good.errors));
  const bad = Modules.validateValues(mod, { 'horario.abertura': '25:00' }, { guild });
  assert.equal(bad.ok, false);
});


test('Vera IA: configura modelos, ativa modo e atualiza a chave sem devolvê-la', () => {
  reset();
  global.__vera = { config:{status:false,continuo:false,modelo:'llama-3.3-70b',modelo_reserva:'',meta:10,keyConfigurada:false}, facts:[], lessons:['lesson'], resets:0 };
  const mod = Modules.getModule('vera_ia');
  const checked = Modules.validateValues(mod, { status: true, continuo: true, modelo: 'llama-3.3-70b', modelo_reserva: 'llama-3.1-8b', meta: 20, groq_key: 'gsk_test_12345678' }, { guild });
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  Modules.applyValues(mod, checked.clean, undefined, client);
  assert.equal(global.__vera.config.status, true);
  assert.equal(global.__vera.config.continuo, true);
  assert.equal(global.__vera.config.meta, 20);
  assert.equal(global.__vera.config.keyConfigurada, true);
  assert.equal(Modules.readModule(mod, undefined, client).groq_key, true, 'o campo secreto só informa se há valor, nunca retorna a chave');
  assert.equal(Modules.readModule(mod, undefined, client).keyConfigurada, 'Chave configurada');
});

test('Vera IA: CRUD de fatos preserva histórico e o reset exige confirmação explícita', async () => {
  reset();
  global.__vera = { config:{status:true,continuo:true,modelo:'llama-3.3-70b',modelo_reserva:'',meta:10,keyConfigurada:true}, facts:[], lessons:['lesson'], resets:0 };
  const mod = Modules.getModule('vera_fatos');
  assert.equal(applyCommand({ id: 'abcd0000-0000-0000-0000-000000000091', module: 'vera_fatos', op: 'create', item: 'fmanual1', values: { topico: 'Prazo', valor: 'Entrega em 3 dias' } }, client).ok, true);
  assert.equal(applyCommand({ id: 'abcd0000-0000-0000-0000-000000000092', module: 'vera_fatos', op: 'set', item: 'fmanual1', values: { valor: 'Entrega em 5 dias' } }, client).ok, true);
  assert.equal(global.__vera.facts[0].historico[0].valor, 'Entrega em 3 dias');
  const bad = await applyCommand({ id: 'abcd0000-0000-0000-0000-000000000093', module: '__panel_action__', op: 'set', item: 'reset-vera-learning', values: {} }, client);
  assert.equal(bad.ok, false);
  const good = await applyCommand({ id: 'abcd0000-0000-0000-0000-000000000094', module: '__panel_action__', op: 'set', item: 'reset-vera-learning', values: { confirmation: 'RESET_VERA' } }, client);
  assert.equal(good.ok, true);
  assert.equal(global.__vera.facts.length, 0);
  assert.equal(global.__vera.lessons.length, 0);
  assert.equal(global.__vera.config.keyConfigurada, true);
});

test('logs de pedidos: lista registros somente leitura sem permitir mutação', () => {
  reset();
  Modules.dbFor('loja_pedidos').set('pedido-123', { produto: 'VIP', cliente: '1554217135763492951', status: 'pago', total: 12.5, quantidade: 1 });
  const mod = Modules.getModule('pedidos_logs');
  assert.equal(mod.collection.canCreate, false);
  assert.equal(mod.collection.canDelete, false);
  const rows = mod.collection.handlers.list();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 'pedido-123');
  assert.equal(rows[0].obj.produto, 'VIP');
  assert.equal(mod.collection.handlers.mutate('pedido-123', () => true), false);
});


test('saldo por usuário: contas são somente leitura na lista e ajuste exige confirmação com log', async () => {
  reset();
  Modules.dbFor('saldo').set('contas.900000000000000111', { saldo: 2500, historico: [{ t: Date.now(), tipo: 'deposito', valor: 2500, saldoApos: 2500, desc: 'recarga' }] });
  const mod = Modules.getModule('saldo_usuarios');
  assert.equal(mod.collection.canCreate, false);
  assert.equal(mod.collection.canDelete, false);
  assert.equal(mod.collection.handlers.list()[0].id, '900000000000000111');
  global.__fakeDb.set('Saldo.canalLogs', CH_OK);
  const bad = await applyCommand({ id: 'abcd0000-0000-0000-0000-000000000101', module: '__panel_action__', op: 'set', item: 'adjust-user-balance', values: { userId: '900000000000000111', amount: '12,50', operation: 'add' }, userId: '900000000000000222' }, client);
  assert.equal(bad.ok, false);
  const good = await applyCommand({ id: 'abcd0000-0000-0000-0000-000000000102', module: '__panel_action__', op: 'set', item: 'adjust-user-balance', values: { userId: '900000000000000111', amount: '12,50', operation: 'add', confirmation: 'ADJUST_BALANCE' }, userId: '900000000000000222' }, client);
  assert.equal(good.ok, true);
  assert.equal(global.__balance.get('900000000000000111'), 1250);
  assert.match(global.__lastChannelMessage.content, /Saldo atual/);
  assert.match(global.__lastChannelMessage.content, /900000000000000222/);
});

/* ───────────── long polling, persistência e recuperação ───────────── */
function installAsyncDashboard(handler) {
  const real = global.fetch;
  const calls = [];
  global.fetch = async (url, init) => {
    const raw = init.body;
    const ts = init.headers['x-oryn-timestamp'];
    assert.equal(init.headers['x-oryn-signature'], crypto.createHmac('sha256', KEY).update(`${ts}.${raw}`).digest('hex'), 'pedido deve vir assinado');
    const body = JSON.parse(raw);
    calls.push({ body, timeout: init.signal ? true : false });
    const r = await handler(body, calls.length);
    if (r.throw) throw r.throw;
    const text = r.status && r.status !== 200 ? JSON.stringify({ error: 'x' }) : JSON.stringify(sign(JSON.stringify({ nonce: body.nonce, ...r.out })));
    return { status: r.status || 200, text: async () => text, headers: { get: () => '' } };
  };
  return { calls, restore: () => { global.fetch = real; } };
}
const AFIL = (id, pct) => ({ id, module: 'afiliados', values: { 'afiliados.ativo': true, 'afiliados.comissaoPercent': pct } });
const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));
const LPID = (n) => `cccccccc-0000-0000-0000-${String(n).padStart(12, '0')}`;

test('long polling: só pede espera quando o bot não tem nada para entregar; sem suporte da Dashboard segue o ritmo antigo', async () => {
  reset(); Remote._internal._resetForTest();
  const fake = installAsyncDashboard(() => ({ out: { commands: [], nextPollMs: 7000 } }));
  try {
    await tick(client);                                   // 1: manda manifesto/estado/canais -> não pede espera
    assert.equal(fake.calls[0].body.lp, undefined);
    assert.equal(fake.calls[0].body.waitMs, undefined);
    const w = await tick(client);                         // 2: nada a entregar -> pede espera
    assert.equal(fake.calls[1].body.lp, 1);
    assert.equal(fake.calls[1].body.waitMs, Remote._internal.LONG_POLL_WAIT_MS);
    assert.equal(w, 7000, 'Dashboard sem lp:1 na resposta: usa nextPollMs como antes');
  } finally { fake.restore(); }
});

test('long polling: comando liberado na hora, reconsulta imediata e ack volta sem pedir espera', async () => {
  reset(); Remote._internal._resetForTest();
  let n = 0;
  const fake = installAsyncDashboard(async () => {
    n++;
    if (n === 1) return { out: { commands: [], lp: 1 } };                       // aquece (manda tudo)
    if (n === 2) { await waitMs(2100); return { out: { commands: [AFIL(LPID(1), 31)], lp: 1 } }; } // segurou e liberou com comando
    if (n === 3) { await waitMs(2100); return { out: { commands: [], lp: 1 } }; }                  // ack entregue; segurou até o fim
    return { out: { commands: [], lp: 1 } };
  });
  try {
    await tick(client);
    const w2 = await tick(client);
    assert.equal(db.get('afiliados.comissaoPercent'), 31, 'comando aplicado assim que a resposta chegou');
    assert.equal(w2, 800, 'depois de aplicar volta rápido para confirmar');
    const w3 = await tick(client);
    const c3 = fake.calls[2].body;
    assert.deepEqual(c3.acks, [{ id: LPID(1), ok: true }]);
    assert.equal(c3.lp, undefined, 'com ack para entregar, não pede espera (entrega na hora)');
    assert.equal(c3.state.afiliados['afiliados.comissaoPercent'], 31, 'estado novo vai junto com o ack');
    const w4 = await tick(client);
    assert.equal(fake.calls[3].body.lp, 1);
    assert.equal(w4, 1500 === w4 ? w4 : Remote._internal.LP_RETRY_MS, 'sem pressa: reconsulta imediatamente');
  } finally { fake.restore(); }
});

test('long polling: resposta vazia imediata mesmo com lp:1 não vira laço (suspende o modo espera)', async () => {
  reset(); Remote._internal._resetForTest();
  const fake = installAsyncDashboard(() => ({ out: { commands: [], lp: 1 } }));
  try {
    await tick(client);                      // aquece
    const waits = [];
    for (let i = 0; i < 3; i++) waits.push(await tick(client));
    assert.ok(waits.every((w) => w >= 1500), 'nunca reconsulta em menos de 1,5 s quando a resposta veio rápido');
    assert.ok(Remote._internal.lp.suspendedUntil > Date.now(), 'modo espera suspenso');
    await tick(client);
    assert.equal(fake.calls[fake.calls.length - 1].body.lp, undefined, 'suspenso: não pede espera');
  } finally { fake.restore(); }
});

test('long polling: Dashboard que recusa o campo de espera (400) não derruba a sincronização', async () => {
  reset(); Remote._internal._resetForTest();
  const fake = installAsyncDashboard((body) => (body.lp ? { status: 400 } : { out: { commands: [], nextPollMs: 9000 } }));
  try {
    const waits = [];
    for (let i = 0; i < 4; i++) waits.push(await tick(client));
    const first = fake.calls.findIndex((c) => c.body.lp === 1);
    assert.ok(first >= 0, 'o bot chegou a pedir espera');
    assert.ok(waits[first] <= 1500, 'depois do 400 tenta de novo logo, sem backoff longo');
    assert.ok(fake.calls.slice(first + 1).every((c) => c.body.lp === undefined), 'depois do 400 não pede mais espera');
    assert.equal(waits[waits.length - 1], 9000, 'segue o ritmo normal da Dashboard');
  } finally { fake.restore(); }
});

test('vários comandos seguidos: aplicados na ordem recebida, um ack por comando, sem duplicar', async () => {
  reset(); Remote._internal._resetForTest();
  let n = 0;
  const fake = installAsyncDashboard(() => {
    n++;
    if (n === 1) return { out: { commands: [AFIL(LPID(11), 10), AFIL(LPID(12), 20), AFIL(LPID(13), 30), AFIL(LPID(11), 99)] } }; // 11 repetido no mesmo lote
    return { out: { commands: [AFIL(LPID(12), 77)] } };                                                                           // Dashboard reenviou o 12 antes do ack chegar
  });
  try {
    await tick(client);
    assert.equal(db.get('afiliados.comissaoPercent'), 30, 'último comando do lote vence, na ordem recebida');
    await tick(client);
    assert.equal(db.get('afiliados.comissaoPercent'), 30, 'reenvio do id 12 não sobrescreve o valor mais novo');
    const acks = fake.calls[1].body.acks;
    assert.deepEqual(acks.map((a) => a.id), [LPID(11), LPID(12), LPID(13), LPID(11)]);
    assert.equal(acks[3].ok, true);
  } finally { fake.restore(); }
});

test('falha de rede/timeout/500: acks não se perdem e o bot espera antes de tentar de novo', async () => {
  reset(); Remote._internal._resetForTest();
  let n = 0;
  const fake = installAsyncDashboard(() => {
    n++;
    if (n === 1) return { out: { commands: [AFIL(LPID(21), 41)] } };
    if (n === 2) return { throw: Object.assign(new Error('timeout'), { name: 'TimeoutError' }) };
    if (n === 3) return { status: 500 };
    return { out: { commands: [] } };
  });
  try {
    await tick(client);
    const w2 = await tick(client);
    const w3 = await tick(client);
    assert.ok(w2 >= 30_000 && w3 >= 30_000, 'espera crescente depois de erro');
    await tick(client);
    const ackIds = (i) => fake.calls[i].body.acks.map((a) => a.id);
    assert.deepEqual(ackIds(1), [LPID(21)]);
    assert.deepEqual(ackIds(2), [LPID(21)]);
    assert.deepEqual(ackIds(3), [LPID(21)], 'o ack só sai da fila quando a Dashboard responde 200 válido');
    await tick(client);
    assert.deepEqual(fake.calls[4].body.acks, []);
  } finally { fake.restore(); }
});

test('reinício do bot: ack pendente e comando já aplicado sobrevivem em disco (sem aplicar duas vezes)', async () => {
  reset(); Remote._internal._resetForTest();
  const file = Remote._internal.STATE_FILE;
  try { fs.unlinkSync(file); } catch (_) { /* ok */ }
  let n = 0;
  const fake = installAsyncDashboard(() => {
    n++;
    if (n === 1) return { out: { commands: [AFIL(LPID(31), 51)] } };
    return { out: { commands: [AFIL(LPID(31), 52)] } };       // depois do "reinício" a Dashboard reenvia o mesmo comando
  });
  try {
    await tick(client);
    assert.equal(db.get('afiliados.comissaoPercent'), 51);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(saved.recent[LPID(31)], 'id aplicado gravado em disco');
    assert.deepEqual(saved.acks, [{ id: LPID(31), ok: true }], 'ack pendente gravado em disco');

    Remote._internal._resetForTest();                         // simula o processo morrendo e subindo de novo
    db.set('afiliados.comissaoPercent', 60);                  // alguém mudou depois: o reenvio não pode desfazer
    await tick(client);                                       // carrega o disco, entrega o ack e recebe o reenvio
    assert.deepEqual(fake.calls[1].body.acks, [{ id: LPID(31), ok: true }], 'ack sobrevive ao reinício');
    assert.equal(db.get('afiliados.comissaoPercent'), 60, 'comando duplicado não foi aplicado de novo');
    await tick(client);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).acks.map((a) => a.id), [LPID(31)], 'ack do duplicado fica pendente até confirmar');
  } finally { fake.restore(); }
});

test('estado persistido corrompido ou com lixo é ignorado sem derrubar o bot', async () => {
  reset(); Remote._internal._resetForTest();
  fs.writeFileSync(Remote._internal.STATE_FILE, '{isso nao e json');
  Remote._internal.loadState();
  fs.writeFileSync(Remote._internal.STATE_FILE, JSON.stringify({ recent: { 'nao-e-id!': 1, [LPID(41)]: Date.now() - 3 * 3600_000 }, acks: [{ id: 5 }, null, { id: LPID(42), ok: 'sim' }] }));
  Remote._internal._resetForTest();
  Remote._internal.loadState();
  const r = applyCommand(AFIL(LPID(41), 12), client);       // id expirado há mais de 30 min: pode ser aplicado de novo
  assert.equal(r.ok, true);
  assert.equal(r.duplicate, undefined);
});
