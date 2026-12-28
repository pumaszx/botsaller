'use strict';
// Rodar:  node --test tests/layout-venda.test.js   (sem Discord, sem rede)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.LAYOUT_VENDA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'layout-')), 'layout_venda.json');
const L = require('../Lib/LayoutVenda');

const btn = (id, extra = {}) => ({ type: 2, style: 2, label: id, custom_id: id, ...extra });
const ctxRev = () => ({
  vars: { usuario: 'Ana', produto: 'VIP', campo: '30d', descricao: 'Acesso total', quantidade: 2, valor: 'R$ 20,00', info: 'INFO', servidor: 'Loja', data: '01/01' },
  banner: 'https://x.com/b.png', icone: 'https://x.com/i.png',
  buttons: { irparapagamento: btn('irparapagamento', { style: 3 }), editarquantidade: btn('editarquantidade'), usarcupom: btn('usarcupom'), deletchannel: btn('deletchannel', { style: 4 }) },
});

test('todos os modelos prontos passam na validacao e renderizam', () => {
  for (const slot of L.SLOT_IDS) for (const nome of Object.keys(L.PRESETS[slot])) {
    L.restaurar(slot);
    const salvo = L.aplicarModelo(slot, nome);
    assert.equal(salvo.v, 1);
    const r = L.renderizar(slot, slot === 'produto'
      ? { vars: { produto: 'P', descricao: 'D', valor: 'R$ 1,00', info: 'I', servidor: 'S', data: 'd' }, banner: 'https://x.com/b.png', icone: 'https://x.com/i.png', buttons: { comprar: btn('comprar') }, multi: false }
      : slot === 'carrinho_revisao' ? ctxRev()
      : { vars: { carrinho_resumo: '1x P | R$ 1', valor: 'R$ 1' }, buttons: { pagarpix: btn('pagarpix'), pagarcrypto: btn('pagarcrypto'), voltarcarrinho: btn('voltarcarrinho') } });
    assert.ok(r && r.items.length, `${slot}/${nome}`);
  }
});

test('a ordem dos blocos e a ordem na mensagem (banner embaixo)', () => {
  L.restaurar('carrinho_revisao');
  L.salvar('carrinho_revisao', { blocks: [{ type: 'titulo', text: 'Oi {usuario}', nivel: 1 }, { type: 'botoes', itens: [{ id: 'irparapagamento', label: 'Pagar agora', style: 'azul', emoji: '💳' }, { id: 'editarquantidade' }, { id: 'usarcupom' }, { id: 'deletchannel' }], porLinha: 2 }, { type: 'banner' }] });
  const { items } = L.renderizar('carrinho_revisao', ctxRev());
  assert.equal(items[0].content, '# Oi Ana');
  assert.equal(items[1].components.length, 2);
  assert.equal(items[1].components[0].label, 'Pagar agora');
  assert.equal(items[1].components[0].style, 1);
  assert.deepEqual(items[1].components[0].emoji, { name: '💳' });
  assert.equal(items[1].components[0].custom_id, 'irparapagamento'); // custom_id nunca muda
  assert.equal(items[3].type, 12); // banner por ultimo
});

test('botao obrigatorio nao pode sumir nem ficar escondido', () => {
  assert.throws(() => L.normalizar('carrinho_revisao', { blocks: [{ type: 'botoes', itens: [{ id: 'usarcupom' }] }] }), /obrigatorio/);
  assert.throws(() => L.normalizar('carrinho_revisao', { blocks: [{ type: 'botoes', itens: [{ id: 'irparapagamento', visible: false }] }] }), /obrigatorio/);
  assert.throws(() => L.normalizar('produto', { blocks: [{ type: 'titulo', text: 'x' }] }), /compra/);
});

test('rede de seguranca: botao obrigatorio que ficou fora do layout salvo entra no final', () => {
  fs.writeFileSync(process.env.LAYOUT_VENDA_FILE, JSON.stringify({ carrinho_revisao: { v: 1, enabled: true, blocks: [{ type: 'titulo', text: 'x', nivel: 2 }] } }));
  L.restaurar('produto'); // forca releitura
  fs.writeFileSync(process.env.LAYOUT_VENDA_FILE, JSON.stringify({ carrinho_revisao: { v: 1, enabled: true, blocks: [{ type: 'titulo', text: 'x', nivel: 2 }] } }));
  const { items } = L.renderizar('carrinho_revisao', ctxRev());
  assert.ok(items.some((i) => i.type === 1 && i.components.some((c) => c.custom_id === 'irparapagamento')));
});

test('entradas perigosas sao recusadas', () => {
  const ok = (extra) => ({ blocks: [{ type: 'botoes', itens: [{ id: 'irparapagamento' }, { id: 'editarquantidade' }], ...extra }] });
  assert.throws(() => L.normalizar('carrinho_revisao', { blocks: [{ type: 'banner', url: 'http://x.com/a.png' }, ...ok().blocks] }), /https/);
  assert.throws(() => L.normalizar('carrinho_revisao', { blocks: [{ type: 'banner', url: 'javascript:alert(1)' }, ...ok().blocks] }), /link/);
  assert.throws(() => L.normalizar('carrinho_revisao', { blocks: [{ type: 'script' }, ...ok().blocks] }), /nao existe/);
  assert.throws(() => L.normalizar('carrinho_revisao', { blocks: [{ type: 'botoes', itens: [{ id: 'irparapagamento' }, { id: 'irparapagamento' }] }] }), /mais de uma vez/);
  assert.throws(() => L.normalizar('carrinho_revisao', { blocks: [{ type: 'botoes', itens: [{ id: 'hack_custom_id' }] }] }), /nao existe/);
  assert.throws(() => L.normalizar('carrinho_revisao', { blocks: [{ type: 'botoes', itens: [{ id: 'irparapagamento', emoji: 'abc' }] }] }), /emoji/);
  assert.throws(() => L.normalizar('carrinho_revisao', { blocks: [{ type: 'botoes', itens: [{ id: 'irparapagamento', style: 'roxo' }] }] }), /cor/);
  assert.throws(() => L.normalizar('carrinho_revisao', { accent: 'red', blocks: ok().blocks }), /#RRGGBB/);
  assert.throws(() => L.normalizar('carrinho_revisao', { blocks: [{ type: 'texto', text: 'a'.repeat(1600) }, ...ok().blocks] }), /maximo/);
  assert.throws(() => L.normalizar('carrinho_revisao', { blocks: [{ type: 'texto', text: 'a'.repeat(1400) }, { type: 'texto', text: 'a'.repeat(1400) }, { type: 'texto', text: 'a'.repeat(400) }, ...ok().blocks] }), /Texto demais/);
  assert.throws(() => L.normalizar('carrinho_revisao', { blocks: Array(21).fill({ type: 'separador' }) }), /No maximo/);
  assert.throws(() => L.normalizar('inexistente', { blocks: [] }), /desconhecido/);
});

test('variaveis desconhecidas ficam como estao e layout ativo respeita enabled', () => {
  assert.equal(L.aplicarVars('{produto} {naoexiste}', { produto: 'X' }), 'X {naoexiste}');
  L.salvar('carrinho_pagamento', L.paraEditor('carrinho_pagamento'));
  L.ligar('carrinho_pagamento', false);
  assert.equal(L.ativo('carrinho_pagamento'), false);
  assert.equal(L.renderizar('carrinho_pagamento', { buttons: {} }), null);
});

test('texto estourando o limite do Discord ao renderizar cai no visual antigo (null)', () => {
  L.restaurar('produto');
  L.salvar('produto', { blocks: [{ type: 'descricao', text: '{descricao}' }, { type: 'compra' }] });
  const r = L.renderizar('produto', { vars: { descricao: 'x'.repeat(5000) }, buttons: { comprar: btn('comprar') }, multi: false });
  assert.ok(r === null || r.items[0].content.length <= 3000);
});

test('produto com varias opcoes: compra mostra o menu ou o Ver opcoes', () => {
  L.restaurar('produto');
  L.aplicarModelo('produto', 'padrao');
  const sel = { type: 1, components: [{ type: 3, custom_id: 'comprarid', options: [] }] };
  let r = L.renderizar('produto', { vars: { produto: 'P', descricao: 'D', valor: 'v', info: 'I' }, buttons: { verop: btn('verop_1') }, multi: true, select: sel });
  assert.ok(r.items.includes(sel));
  r = L.renderizar('produto', { vars: { produto: 'P', descricao: 'D', valor: 'v', info: 'I' }, buttons: { verop: btn('verop_1') }, multi: true, select: null });
  assert.ok(r.items.some((i) => i.type === 1 && i.components[0].custom_id === 'verop_1'));
});

test('catalogo para o editor traz blocos, botoes, variaveis, limites e modelos', () => {
  for (const slot of L.SLOT_IDS) {
    const c = L.catalogo(slot);
    assert.ok(c.blocks.length && c.buttons.length && Object.keys(c.variables).length && c.presets.length && c.limits.maxBlocks === 20);
    for (const p of c.presets) assert.doesNotThrow(() => L.normalizar(slot, p.layout));
  }
});

test('modulos da Dashboard: ler, aplicar modelo, salvar JSON, ligar/desligar, restaurar e erros claros', () => {
  const builders = {};
  const mk = (type, base) => (key, label, o = {}) => ({ key, label, type, ...base, ...o });
  builders.toggle = mk('toggle'); builders.select = (key, label, options, o = {}) => ({ key, label, type: 'select', options, ...o }); builders.area = mk('textarea', { maxLength: 1500 });
  class UserError extends Error {}
  const [g] = require('../Lib/DashboardCatalogLayout')(builders, { UserError });
  assert.deepEqual(g.modules.map((m) => m.id), ['layout_produto', 'layout_carrinho_revisao', 'layout_carrinho_pagamento']);
  const m = g.modules.find((x) => x.id === 'layout_carrinho_revisao');
  assert.ok(m.meta.layoutEditor.presets.length);
  L.restaurar('carrinho_revisao');
  assert.equal(m.read().ativo, false);
  m.apply({}, { modelo: 'banner_topo', ativo: true });
  assert.equal(L.ativo('carrinho_revisao'), true);
  const lay = JSON.parse(m.read().layout);
  lay.blocks.reverse();
  m.apply({}, { layout: JSON.stringify(lay), ativo: true });
  assert.equal(L.obter('carrinho_revisao').blocks[0].type, 'botoes');
  m.apply({}, { ativo: false });
  assert.equal(L.ativo('carrinho_revisao'), false);
  assert.throws(() => m.apply({}, { layout: '{nao e json' }), UserError);
  assert.throws(() => m.apply({}, { layout: JSON.stringify({ blocks: [{ type: 'texto', text: 'x' }] }) }), (e) => e instanceof UserError && /obrigatorio/.test(e.message));
  m.apply({}, { restaurar: true });
  assert.equal(L.obter('carrinho_revisao'), null);
});
