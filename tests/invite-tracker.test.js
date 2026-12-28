// Rodar:  node tests/invite-tracker.test.js   (sem Discord e sem rede)
const assert = require('assert');
const C = require('../Lib/InviteTrackerCore.js');

let n = 0;
const ok = (nome, fn) => { fn(); n++; };

/* ---------- emoji livre ---------- */
ok('emoji: unicode, custom, animado e id', () => {
    for (const e of ['\u{1F525}', '\u2764\uFE0F', '\u{1F44D}\u{1F3FD}', '\u{1F1E7}\u{1F1F7}', '\u{1F468}\u200D\u{1F4BB}', '1\uFE0F\u20E3']) {
        assert.equal(C.lerEmoji(e).ok, true, `unicode ${e}`);
        assert.ok(C.emojiParaObjeto(C.lerEmoji(e).valor).name, `obj ${e}`);
    }
    assert.deepEqual(C.emojiParaObjeto(C.lerEmoji('<:ok:123456789012345678>').valor), { id: '123456789012345678', name: 'ok', animated: false });
    assert.deepEqual(C.emojiParaObjeto(C.lerEmoji('<a:dance:123456789012345678>').valor), { id: '123456789012345678', name: 'dance', animated: true });
    assert.deepEqual(C.emojiParaObjeto(C.lerEmoji('123456789012345678').valor), { id: '123456789012345678' });
    assert.deepEqual(C.lerEmoji('  '), { ok: true, valor: '' });
    assert.equal(C.emojiParaObjeto(''), undefined);
});
ok('emoji: lixo e recusado', () => {
    for (const e of [':smile:', 'abc', 'oi \u{1F525}', '12345', '\u{1F525}\u{1F525}', '<:x:1>', 'https://x.com']) assert.equal(C.lerEmoji(e).ok, false, e);
});

/* ---------- duracao ---------- */
ok('duracao', () => {
    assert.deepEqual(C.lerDuracao('30s'), { ok: true, valor: 30 });
    assert.deepEqual(C.lerDuracao('5m'), { ok: true, valor: 300 });
    assert.deepEqual(C.lerDuracao('1h30m'), { ok: true, valor: 5400 });
    assert.deepEqual(C.lerDuracao('2 h'), { ok: true, valor: 7200 });
    assert.deepEqual(C.lerDuracao('45'), { ok: true, valor: 45 });
    assert.deepEqual(C.lerDuracao('1d'), { ok: true, valor: 86400 });
    assert.deepEqual(C.lerDuracao('nunca'), { ok: true, valor: 0 });
    assert.deepEqual(C.lerDuracao('0'), { ok: true, valor: 0 });
    for (const x of ['', 'abc', '2s', '8d', '5x', '1h abc', 'h']) assert.equal(C.lerDuracao(x).ok, false, x);
    assert.match(C.formatarDuracao(0), /Nunca/);
    assert.equal(C.formatarDuracao(5400), 'Apaga apos 1h 30min');
});

/* ---------- variaveis ---------- */
const dados = () => ({
    membro: { id: '111111111111111111', username: 'zeca', nome: '**Zeca**', avatar: 'https://cdn/x.png', criadoEm: Date.now() - 3 * 86400000 },
    guild: { id: '999999999999999999', nome: 'Loja_Top', icone: 'https://cdn/i.png', membros: 1500 },
    convidador: { id: '222222222222222222', username: 'ana', nome: 'Ana', avatar: 'https://cdn/a.png' },
    origem: 'convite', convite: { codigo: 'abc123', usos: 7 }, stats: { validos: 12, entradas: 15, saiu: 2, fake: 1, bonus: 0 },
});
ok('variaveis', () => {
    const v = C.montarVars(dados());
    const t = C.aplicarVars('{member} entrou. {Inviter.Invites} convites por {inviter} ({invite.url}) #{membercount} {member.age}d {desconhecida} {separator}', v);
    assert.equal(t, '<@111111111111111111> entrou. 12 convites por <@222222222222222222> (https://discord.gg/abc123) #1500 3d {desconhecida} {separator}');
    assert.equal(v['member.name'], '\\*\\*Zeca\\*\\*');
    assert.equal(v.server, 'Loja\\_Top');
    assert.equal(C.montarVars(Object.assign(dados(), { cru: true }))['member.name'], '**Zeca**');
});
ok('variaveis: sem convidador', () => {
    const d = dados(); d.convidador = null; d.origem = 'desconhecido'; d.convite = null; d.stats = null;
    const v = C.montarVars(d);
    assert.equal(v.inviter, 'Desconhecido'); assert.equal(v['inviter.invites'], '0'); assert.equal(v.origin, 'Origem desconhecida');
    d.origem = 'vanity';
    assert.equal(C.montarVars(d).inviter, 'URL personalizada');
});
ok('variaveis: nao quebra com @everyone no nome', () => {
    const d = dados(); d.membro.nome = '@everyone';
    assert.ok(!C.montarVars(d)['member.name'].includes('@everyone'));
});

/* ---------- config ---------- */
ok('config: padrao e normalizacao', () => {
    const p = C.configPadrao();
    assert.equal(p.ativo, false); assert.equal(p.msg.tipo, 'v2'); assert.equal(p.dm.ativa, false);
    const n1 = C.normalizarCfg(undefined);
    assert.deepEqual(n1, C.normalizarCfg(n1));
    const n2 = C.normalizarCfg({ ativo: 1, canal: 5, apagar: '30', msg: { tipo: 'x', botoes: 'oi' }, fake: { dias: 9999 }, dm: { ativa: true } });
    assert.equal(n2.ativo, true); assert.equal(n2.canal, null); assert.equal(n2.apagar, 30);
    assert.equal(n2.msg.tipo, 'v2'); assert.deepEqual(n2.msg.botoes, []); assert.equal(n2.fake.dias, 365); assert.equal(n2.dm.ativa, true);
    assert.equal(C.normalizarCfg({ apagar: 99999999 }).apagar, C.MAX_APAGAR);
    assert.equal(C.normalizarCfg({ msgAtiva: false }).msgAtiva, false);
});

/* ---------- descobrir o convite ---------- */
const foto = (invites, vanity = null) => ({ invites, vanity, vanityCodigo: vanity == null ? null : 'loja' });
const inv = (uses, o = {}) => Object.assign({ uses, max: 0, inviter: 'A' }, o);
const T = 1000000;

ok('convite: uso simples', () => {
    const r = C.resolverEntrada(foto({ x: inv(3), y: inv(1, { inviter: 'B' }) }), foto({ x: inv(3), y: inv(2, { inviter: 'B' }) }), [], T);
    assert.deepEqual(r.resultado, { origem: 'convite', codigo: 'y', inviter: 'B', usos: 2 });
    assert.deepEqual(r.pendentes, []);
});
ok('convite: criado e usado antes de entrar no cache', () => {
    const r = C.resolverEntrada(foto({}), foto({ novo: inv(1, { inviter: 'C' }) }), [], T);
    assert.equal(r.resultado.codigo, 'novo'); assert.equal(r.resultado.inviter, 'C');
});
ok('convite: vanity', () => {
    const r = C.resolverEntrada(foto({ x: inv(1) }, 10), foto({ x: inv(1) }, 11), [], T);
    assert.deepEqual(r.resultado, { origem: 'vanity', codigo: 'loja', inviter: null, usos: 11 });
});
ok('convite: uso unico apagado ao ser usado', () => {
    const r = C.resolverEntrada(foto({ u: inv(0, { max: 1 }), z: inv(5) }), foto({ z: inv(5) }), [], T);
    assert.equal(r.resultado.codigo, 'u'); assert.equal(r.resultado.inviter, 'A');
});
ok('convite: convite limitado que sumiu mas nao estava na ultima vez NAO e atribuido', () => {
    const r = C.resolverEntrada(foto({ u: inv(0, { max: 5 }) }), foto({}), [], T);
    assert.equal(r.resultado.origem, 'desconhecido');
});
ok('convite: dois limitados sumindo = ambiguo = desconhecido', () => {
    const r = C.resolverEntrada(foto({ a: inv(0, { max: 1 }), b: inv(0, { max: 1 }) }), foto({}), [], T);
    assert.equal(r.resultado.origem, 'desconhecido');
});
ok('convite: sem mudanca = desconhecido; sem cache = desconhecido', () => {
    assert.equal(C.resolverEntrada(foto({ x: inv(3) }), foto({ x: inv(3) }), [], T).resultado.origem, 'desconhecido');
    assert.equal(C.resolverEntrada(null, foto({ x: inv(3) }), [], T).resultado.origem, 'desconhecido');
    assert.equal(C.resolverEntrada(foto({ x: inv(3) }), null, [], T).resultado.origem, 'desconhecido');
});
ok('convite: entradas simultaneas no mesmo convite (credito pendente)', () => {
    const a = C.resolverEntrada(foto({ x: inv(3) }), foto({ x: inv(5) }), [], T);      // duas entradas na mesma foto
    assert.equal(a.resultado.codigo, 'x'); assert.equal(a.pendentes.length, 1);
    const b = C.resolverEntrada(foto({ x: inv(5) }), foto({ x: inv(5) }), a.pendentes, T + 500);  // segunda entrada, sem mudanca
    assert.equal(b.resultado.codigo, 'x'); assert.equal(b.resultado.usos, 5); assert.equal(b.pendentes.length, 0);
});
ok('convite: entradas simultaneas em convites diferentes', () => {
    const a = C.resolverEntrada(foto({ x: inv(1), y: inv(1, { inviter: 'B' }) }), foto({ x: inv(2), y: inv(2, { inviter: 'B' }) }), [], T);
    const b = C.resolverEntrada(foto({ x: inv(2), y: inv(2) }), foto({ x: inv(2), y: inv(2) }), a.pendentes, T + 100);
    assert.deepEqual([a.resultado.codigo, b.resultado.codigo].sort(), ['x', 'y']);
});
ok('convite: credito pendente vencido e descartado', () => {
    const a = C.resolverEntrada(foto({ x: inv(0) }), foto({ x: inv(2) }), [], T);
    const b = C.resolverEntrada(foto({ x: inv(2) }), foto({ x: inv(2) }), a.pendentes, T + 120000);
    assert.equal(b.resultado.origem, 'desconhecido');
});

/* ---------- livro, contagem e rejoin ---------- */
ok('registrar: novo, volta, troca, desconhecido', () => {
    const r1 = C.registrarEntrada(undefined, 'M', { origem: 'convite', codigo: 'x', inviter: 'A' }, { agora: 100, fake: false });
    assert.equal(r1.tipo, 'novo'); assert.equal(r1.registro.inv, 'A'); assert.equal(r1.registro.saiu, false);
    const sai = Object.assign({}, r1.registro, { saiu: true });
    const r2 = C.registrarEntrada(sai, 'M', { origem: 'convite', codigo: 'x', inviter: 'A' }, { agora: 200, fake: false });
    assert.equal(r2.tipo, 'voltou'); assert.equal(r2.registro.em, 100); assert.equal(r2.registro.voltou, 1); assert.equal(r2.registro.saiu, false);
    const r3 = C.registrarEntrada(sai, 'M', { origem: 'convite', codigo: 'y', inviter: 'B' }, { agora: 300, fake: false });
    assert.equal(r3.tipo, 'trocou'); assert.equal(r3.registro.inv, 'B');
    const r4 = C.registrarEntrada(sai, 'M', { origem: 'desconhecido' }, { agora: 400 });
    assert.equal(r4.tipo, 'voltou'); assert.equal(r4.registro.inv, 'A'); assert.equal(r4.origem, 'convite');
    const r5 = C.registrarEntrada(undefined, 'M', { origem: 'desconhecido' }, { agora: 400 });
    assert.equal(r5.registro, null);
});
ok('registrar: ninguem convida a si mesmo; fake nao muda ao voltar', () => {
    assert.equal(C.registrarEntrada(undefined, 'M', { origem: 'convite', codigo: 'x', inviter: 'M' }, { agora: 1 }).registro.inv, null);
    const f = C.registrarEntrada(undefined, 'M', { origem: 'convite', codigo: 'x', inviter: 'A' }, { agora: 1, fake: false }).registro;
    assert.equal(C.registrarEntrada(Object.assign({}, f, { saiu: true }), 'M', { origem: 'convite', codigo: 'x', inviter: 'A' }, { agora: 2, fake: true }).registro.fake, false);
});

const livro = () => ({
    m1: { inv: 'A', em: 10, saiu: false, fake: false },
    m2: { inv: 'A', em: 30, saiu: true, fake: false },
    m3: { inv: 'A', em: 20, saiu: false, fake: true },
    m4: { inv: 'B', em: 40, saiu: false, fake: false },
    m5: { inv: 'B', em: 50, saiu: false, fake: false },
    m6: { inv: null, em: 60, saiu: false, fake: false },   // vanity: nao conta para ninguem
});
ok('contagem: por convidador, bonus e ranking', () => {
    const e = C.estatisticasDe(livro(), { A: 2, C: 5, Z: 0 }, 'A');
    assert.deepEqual(e, { entradas: 3, saiu: 1, fake: 1, ativos: 1, bonus: 2, validos: 3 });
    assert.deepEqual(C.estatisticasDe(livro(), {}, 'B'), { entradas: 2, saiu: 0, fake: 0, ativos: 2, bonus: 0, validos: 2 });
    assert.deepEqual(C.estatisticasDe(livro(), {}, 'ninguem'), { entradas: 0, saiu: 0, fake: 0, ativos: 0, bonus: 0, validos: 0 });
    assert.deepEqual(C.estatisticasDe(livro(), { A: -5 }, 'A').validos, -4);
    const r = C.ranking(livro(), { A: 2, C: 5 });
    assert.deepEqual(r.map((x) => x.id), ['C', 'A', 'B']);     // C=5, A=1+2=3, B=2
    assert.equal(C.posicaoNoRanking(r, 'A'), 2); assert.equal(C.posicaoNoRanking(r, 'zzz'), null);
});
ok('convidados: ordem e status', () => {
    const l = C.convidadosDe(livro(), 'A');
    assert.deepEqual(l.map((x) => x.id), ['m2', 'm3', 'm1']);
    assert.deepEqual(l.map(C.statusDoConvidado), ['saiu', 'fake', 'no servidor']);
});
ok('paginar', () => {
    const lista = Array.from({ length: 23 }, (_, i) => i);
    assert.deepEqual(C.paginar(lista, 0, 10), { pagina: 0, total: 3, itens: lista.slice(0, 10) });
    assert.equal(C.paginar(lista, 99, 10).pagina, 2); assert.equal(C.paginar(lista, -4, 10).pagina, 0);
    assert.deepEqual(C.paginar([], 3, 10), { pagina: 0, total: 1, itens: [] });
});

console.log(`invite-tracker core: ${n} grupos de teste OK`);
