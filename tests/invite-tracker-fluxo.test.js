// Rodar:  node tests/invite-tracker-fluxo.test.js   (sem Discord e sem rede; discord.js e banco sao simulados)
const Module = require('module'); const assert = require('assert');
const orig = Module._load;
const mem = {};
function Fake(nome) { return class { constructor() { this.nome = nome; this.calls = []; this.components = []; return new Proxy(this, { get: (t, k, rcv) => (k in t ? t[k] : (...a) => { t.calls.push([k, a]); if (k === 'addComponents') t.components.push(...a); return rcv; }) }); } }; }
const dj = {
    ActionRowBuilder: Fake('row'), ButtonBuilder: Fake('btn'), ModalBuilder: Fake('modal'), TextInputBuilder: Fake('ti'), StringSelectMenuBuilder: Fake('ss'),
    ChannelSelectMenuBuilder: Fake('cs'), UserSelectMenuBuilder: Fake('us'), ContainerBuilder: Fake('cont'), TextDisplayBuilder: Fake('td'), SeparatorBuilder: Fake('sep'),
    MediaGalleryBuilder: Fake('mg'), MediaGalleryItemBuilder: Fake('mgi'), SectionBuilder: Fake('sec'), ThumbnailBuilder: Fake('th'), EmbedBuilder: Fake('emb'),
    ButtonStyle: { Primary: 1, Secondary: 2, Success: 3, Danger: 4, Link: 5 }, TextInputStyle: { Short: 1, Paragraph: 2 }, ChannelType: { GuildText: 0, GuildAnnouncement: 5 },
    PermissionFlagsBits: new Proxy({}, { get: (_, k) => String(k) }), MessageFlags: { IsComponentsV2: 32768, Ephemeral: 64 }, SeparatorSpacingSize: { Small: 1 },
};
class DB { get(k) { return mem[k] === undefined ? null : JSON.parse(JSON.stringify(mem[k])); } set(k, v) { mem[k] = JSON.parse(JSON.stringify(v)); } delete(k) { delete mem[k]; } }
const res = { main: (...c) => ({ comps: c, with: (o) => Object.assign({ comps: c }, o) }) };
Module._load = function (req, parent, ...r) {
    if (req === 'discord.js') return dj;
    if (req === 'wio.db') return { JsonDatabase: DB };
    if (/DataBaseJson$/.test(req)) return { EmojisHelper: { get: (n) => `<:${n.replace(/\W/g, '')}:123456789012345678>` } };
    if (/\/res$/.test(req)) return { res };
    if (/PermissionsCache/.test(req)) return { getPermissions: async () => ['700000000000000001'] };
    if (/MensagemBot$/.test(req)) return {
        TIPOS: { v2: 'Componentes V2', embed: 'Embed', content: 'Texto puro' },
        parseCor: (x) => (!x ? { ok: true, valor: null } : /^#?[0-9a-f]{6}$/i.test(x) ? { ok: true, valor: 1 } : { ok: false }),
        parseUrl: (x) => { x = String(x || '').trim(); if (!x) return { ok: true, valor: null }; try { const u = new URL(x); return /^https?:$/.test(u.protocol) ? { ok: true, valor: u.toString() } : { ok: false }; } catch { return { ok: false }; } },
        dividirSeparador: (t) => String(t).split(/[\(\{\[]\s*(?:separator|separador)\s*[\)\}\]]/gi).map((x) => x.trim()).filter(Boolean),
        checarCanal: (c) => (c.semPerm ? 'sem permissao' : null),
    };
    return orig.call(this, req, parent, ...r);
};
const IT = require('../Functions/InviteTracker.js'); const T = IT._test;
const mkUser = (id, nome, criado = Date.now() - 400 * 86400000) => ({ id, username: nome, globalName: nome, displayName: nome, createdTimestamp: criado, displayAvatarURL: () => `https://cdn/${id}.png` });
const enviadas = []; const dms = [];
const canal = { id: 'C1', semPerm: false, send: async (p) => { enviadas.push(p); return { id: 'MSG' + enviadas.length }; }, messages: { delete: async () => {} } };
let convites = [];
const guild = {
    id: '900000000000000001', name: 'Loja', memberCount: 50, vanityURLCode: null, iconURL: () => 'https://cdn/icon.png',
    members: { me: { permissions: { has: () => true } }, cache: new Map(), fetchMe: async () => null, fetch: async () => new Map() },
    channels: { cache: new Map([['C1', canal]]), fetch: async () => canal },
    invites: { fetch: async () => new Map(convites.map((c) => [c.code, c])) },
};
const client = { user: { id: 'BOT' }, users: { cache: new Map(), fetch: async (id) => mkUser(id, 'Ana') }, guilds: { cache: new Map([[guild.id, guild]]) }, channels: { cache: new Map([['C1', canal]]), fetch: async () => canal } };
const mkMember = (id, nome, criado) => ({ id, guild, user: mkUser(id, nome, criado), send: async (p) => { dms.push(p); } });
const inv = (code, uses, inviter, max = 0) => ({ code, uses, maxUses: max, inviter: { id: inviter } });

(async () => {
    const adm = mkUser('700000000000000001', 'Admin');
    // --- telas do painel montam sem erro
    for (const v of [T.homeView(guild), T.editorView(guild, 'w'), T.editorView(guild, 'd'), T.botoesView(guild, 'w'), T.perfilView(guild, adm), T.listaView(guild, adm.id, 0), T.rankingView(guild, 0)]) assert.ok(v.comps && v.comps.length);

    // --- liga o sistema pelo handler (botao invt:p:sis)
    const logs = [];
    const mkI = (customId, extra = {}) => Object.assign({
        customId, guild, guildId: guild.id, user: adm, inGuild: () => true, isModalSubmit: () => false, isAnySelectMenu: () => false, isButton: () => true,
        deferUpdate: async () => {}, editReply: async (p) => { logs.push(p); }, reply: async (p) => { logs.push(p); }, followUp: async (p) => { logs.push(p); },
        showModal: async (m) => { logs.push({ modal: m }); }, deferReply: async () => {},
    }, extra);
    convites = [inv('abc', 0, '700000000000000001')];
    await IT.handle(mkI('invt:p:sis'), client);
    assert.equal(T.lerCfg(guild.id).ativo, true); assert.ok(T.estados.get(guild.id));
    // canal via select
    await IT.handle(mkI('invt:p:canal', { isButton: () => false, isAnySelectMenu: () => true, values: ['C1'] }), client);
    assert.equal(T.lerCfg(guild.id).canal, 'C1');
    // apagar apos 30s via select
    await IT.handle(mkI('invt:p:apgsel', { isButton: () => false, isAnySelectMenu: () => true, values: ['30'] }), client);
    assert.equal(T.lerCfg(guild.id).apagar, 30);
    // adicionar botao de link com emoji Unicode e botao "meus convites" com emoji id (modal)
    const modal = (id, campos) => mkI(id, { isButton: () => false, isModalSubmit: () => true, isFromMessage: () => true, fields: { getTextInputValue: (k) => campos[k] || '' } });
    await IT.handle(modal('invt:m:add:w:link', { label: 'Regras', url: 'https://x.com/r', emoji: '\u{1F525}' }), client);
    await IT.handle(modal('invt:m:add:w:invites', { label: '', emoji: '123456789012345678', cor: 'verde' }), client);
    await IT.handle(modal('invt:m:add:w:resposta', { label: 'Oi', resposta: 'Voce tem {inviter.invites} convites', emoji: ':x:' }), client);   // emoji invalido
    let cfg = T.lerCfg(guild.id);
    assert.equal(cfg.msg.botoes.length, 2); assert.equal(cfg.msg.botoes[0].emoji, '\u{1F525}'); assert.equal(cfg.msg.botoes[1].label, 'Meus convites'); assert.equal(cfg.msg.botoes[1].estilo, 'success');
    await IT.handle(modal('invt:m:add:d:cargo', { label: 'x', cargo: '123456789012345678' }), client);     // cargo nao existe na DM
    assert.equal(T.lerCfg(guild.id).dm.botoes.length, 0);
    // DM ligada
    await IT.handle(mkI('invt:p:dm'), client);
    assert.equal(T.lerCfg(guild.id).dm.ativa, true);
    // duracao invalida
    await IT.handle(modal('invt:m:apg', { tempo: 'abc' }), client); assert.equal(T.lerCfg(guild.id).apagar, 30);
    await IT.handle(modal('invt:m:apg', { tempo: '2h' }), client); assert.equal(T.lerCfg(guild.id).apagar, 7200);
    await IT.handle(modal('invt:m:apg', { tempo: '30s' }), client);

    // --- entradas
    const A = '700000000000000001';
    convites = [inv('abc', 1, A)];
    await IT.aoEntrar(mkMember('800000000000000001', 'Zeca'), client);
    assert.equal(enviadas.length, 1); assert.equal(dms.length, 1);
    assert.equal(T.lerLivro(guild.id)['800000000000000001'].inv, A);
    assert.ok(enviadas[0].components[0].calls.some(([k]) => k === 'addActionRowComponents'), 'botoes dentro do container V2');
    assert.ok(T.db.get('pend')['MSG1'], 'apagar agendado');
    // segunda pessoa
    convites = [inv('abc', 2, A)];
    await IT.aoEntrar(mkMember('800000000000000002', 'Bia'), client);
    // conta nova com anti-fake
    await IT.handle(mkI('invt:p:fakesw'), client);
    convites = [inv('abc', 3, A)];
    await IT.aoEntrar(mkMember('800000000000000003', 'Nova', Date.now() - 86400000), client);
    assert.equal(T.lerLivro(guild.id)['800000000000000003'].fake, true);
    // sai e volta (nao soma de novo)
    IT.aoSair({ id: '800000000000000001', guild });
    assert.equal(T.lerLivro(guild.id)['800000000000000001'].saiu, true);
    convites = [inv('abc', 4, A)];
    await IT.aoEntrar(mkMember('800000000000000001', 'Zeca'), client);
    const livro = T.lerLivro(guild.id); assert.equal(livro['800000000000000001'].saiu, false);
    const Core = require('../Lib/InviteTrackerCore.js');
    assert.deepEqual(Core.estatisticasDe(livro, {}, A), { entradas: 3, saiu: 0, fake: 1, ativos: 2, bonus: 0, validos: 2 });
    // convite de uso unico apagado ao ser usado
    convites = [inv('abc', 4, A), inv('uni', 0, '700000000000000002', 1)];
    await IT.aoCriarConvite({ guild, code: 'uni', uses: 0, maxUses: 1, inviter: { id: '700000000000000002' } });
    convites = [inv('abc', 4, A)];
    await IT.aoEntrar(mkMember('800000000000000004', 'Duda'), client);
    assert.equal(T.lerLivro(guild.id)['800000000000000004'].inv, '700000000000000002');
    // sem permissao: nao quebra e nao atribui
    guild.members.me.permissions.has = () => false;
    await IT.aoEntrar(mkMember('800000000000000005', 'Sem'), client);
    assert.equal(T.lerLivro(guild.id)['800000000000000005'], undefined); guild.members.me.permissions.has = () => true;
    // bot e sistema desligado sao ignorados
    const antes = enviadas.length; const b = mkMember('800000000000000006', 'Bot'); b.user.bot = true; await IT.aoEntrar(b, client); assert.equal(enviadas.length, antes);

    // --- montagem dos 3 formatos
    for (const tipo of ['v2', 'embed', 'content']) {
        const c = T.lerCfg(guild.id); c.msg.tipo = tipo; T.salvarCfg(guild.id, c);
        assert.equal(T.validarMsg(c.msg, T.varsExemplo(guild, adm)), null, tipo);
        const p = T.montarPayload(c.msg, T.varsExemplo(guild, adm), T.varsExemplo(guild, adm, true), { guildId: guild.id });
        assert.ok(p.components || p.embeds || p.content, tipo);
        if (tipo === 'content') assert.ok(p.content.includes('<@700000000000000001>'));
    }
    // limites
    assert.match(T.validarMsg({ tipo: 'content', texto: 'x'.repeat(2100), titulo: '', rodape: '', botoes: [] }, {}), /2000/);
    assert.match(T.validarMsg({ tipo: 'v2', texto: '', botoes: [] }, {}), /Defina o texto/);

    // --- botoes das mensagens enviadas
    logs.length = 0;
    const btnInv = T.lerCfg(guild.id).msg.botoes[1];
    await IT.handle(mkI(`invt:b:${guild.id}:${btnInv.id}`), client); assert.ok(logs.length);
    logs.length = 0; await IT.handle(mkI(`invt:b:${guild.id}:naoexiste`), client); assert.ok(logs[0].comps[0].content.includes('nao esta mais ativo'));
    // /invites e telas publicas
    logs.length = 0;
    await IT.comandoInvites(mkI('x', { options: { getUser: () => null }, user: mkUser(A, 'Ana') }));
    assert.ok(JSON.stringify(logs[0].comps).includes('Convites validos'));
    logs.length = 0; await IT.handle(mkI(`invt:l:${A}:0`, { message: { flags: { has: () => false } } }), client); assert.ok(JSON.stringify(logs[0].comps).includes('<@800000000000000001>'));
    logs.length = 0; await IT.handle(mkI('invt:r:0', { message: { flags: { has: () => true } } }), client); assert.ok(JSON.stringify(logs[0].comps).includes('Ranking'));
    // bonus e reset
    await IT.handle(modal(`invt:m:bonus:${A}`, { qtd: '+5' }), client); assert.equal(T.db.get(`bon_${guild.id}`)[A], 5);
    await IT.handle(mkI(`invt:p:rstuc:${A}`), client); assert.equal(Object.values(T.lerLivro(guild.id)).filter((r) => r.inv === A).length, 0); assert.equal(T.db.get(`bon_${guild.id}`)[A], undefined);
    await IT.handle(mkI('invt:p:rstac'), client); assert.equal(Object.keys(T.lerLivro(guild.id)).length, 0);
    // quem nao e admin nao mexe no painel
    const client2 = Object.assign({}, client); Module._load('../Functions/PermissionsCache');
    const naoAdm = mkI('invt:p:sis', { user: mkUser('999', 'Intruso') }); logs.length = 0;
    const antesAtivo = T.lerCfg(guild.id).ativo; await IT.handle(naoAdm, client);
    assert.equal(T.lerCfg(guild.id).ativo, antesAtivo); assert.ok(JSON.stringify(logs[0].comps).includes('Faltam permissoes'));
    // varredura apaga o pendente vencido
    T.db.set('pend', { MSGX: { c: 'C1', q: Date.now() - 1000, t: 0 } }); await T.varrerApagar(client); assert.equal(T.db.get('pend').MSGX, undefined);
    console.log('invite-tracker fluxo: OK');
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
