const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../Lib/ImportadorProdutos');

test('parsePreco: formatos brasileiros e lixo', () => {
  assert.equal(L.parsePreco('R$ 9,90'), 9.9);
  assert.equal(L.parsePreco('1.234,56'), 1234.56);
  assert.equal(L.parsePreco('9.90'), 9.9);
  assert.equal(L.parsePreco('1.500'), 1500);
  assert.equal(L.parsePreco(12), 12);
  for (const ruim of [0, -3, 'abc', '', null, 'R$', 1e9]) assert.equal(L.parsePreco(ruim), null);
});

test('extrairJson: tira think, cercas e texto em volta', () => {
  assert.deepEqual(L.extrairJson('<think>x</think>```json\n{"produtos":[]}\n```'), { produtos: [] });
  assert.deepEqual(L.extrairJson('Aqui: {"produtos":[]} fim'), { produtos: [] });
  assert.equal(L.extrairJson('sem json'), null);
  assert.equal(L.extrairJson('{quebrado'), null);
});

test('normalizar: limpa nome, remove ponto/emoji, descarta sem preco, junta duplicados', () => {
  const r = L.normalizar({ produtos: [
    { nome: 'Cheat v2.0 🔥', descricao: ' Bom ', campos: [{ nome: 'Diario', preco: 'R$ 5,00' }, { nome: 'Semanal', preco: null }, { nome: 'diario', preco: 7 }] },
    { nome: 'cheat v20', campos: [{ nome: 'Mensal', preco: 30 }] },
    { nome: '', campos: [{ nome: 'x', preco: 1 }] },
    { nome: '__proto__', campos: [{ nome: 'x', preco: 1 }] },
    { nome: 'Vazio', campos: [] }
  ] });
  assert.equal(r.produtos.length, 1);
  assert.equal(r.produtos[0].nome, 'Cheat v20');
  assert.deepEqual(r.produtos[0].campos.map((c) => [c.nome, c.preco]), [['Diario', 5], ['Mensal', 30]]);
  assert.ok(r.avisos.length >= 1);
});

test('normalizar: limites de campos e entrada invalida', () => {
  const campos = Array.from({ length: 40 }, (_, i) => ({ nome: 'C' + i, preco: i + 1 }));
  assert.equal(L.normalizar({ produtos: [{ nome: 'P', campos }] }).produtos[0].campos.length, L.MAX_CAMPOS);
  assert.deepEqual(L.normalizar(null).produtos, []);
  assert.deepEqual(L.normalizar({ produtos: 'x' }).produtos, []);
});

test('planejar: ignora produto existente e renomeia campo repetido (nome de campo e global no bot)', () => {
  const prods = [
    { nome: 'A', descricao: '', campos: [{ nome: 'Mensal', preco: 10 }, { nome: 'Livre', preco: 1 }] },
    { nome: 'B', descricao: '', campos: [{ nome: 'Mensal', preco: 20 }] },
    { nome: 'Velho', descricao: '', campos: [{ nome: 'Z', preco: 3 }] }
  ];
  const p = L.planejar(prods, { produtos: new Set(['velho']), campos: new Set(['mensal']) });
  assert.deepEqual(p.ignorados, ['Velho']);
  const todos = p.criar.flatMap((x) => x.campos.map((c) => c.nome.toLowerCase()));
  assert.equal(new Set(todos).size, todos.length);
  assert.ok(!todos.includes('mensal'));
  assert.equal(p.renomeados.length, 2);
});

test('montarProduto: mesmo formato do bot e estoque vazio', () => {
  const o = L.montarProduto({ nome: 'A', descricao: '', campos: [{ nome: 'M', preco: 9.9, descricao: 'x' }] }, 123);
  assert.deepEqual(o, {
    Config: { name: 'A', desc: 'Nao definido', entrega: 'Sim', icon: '', banner: '', dataCriacao: 123 },
    Campos: [{ estoque: [], valor: 9.9, Nome: 'M', desc: 'x', emoji: '', criado: 123 }],
    Cupom: []
  });
});

test('textoPreview: respeita o limite de caracteres', () => {
  const muitos = Array.from({ length: 50 }, (_, i) => ({ nome: 'Produto ' + i, descricao: '', campos: Array.from({ length: 10 }, (_, j) => ({ nome: 'Campo ' + j, preco: 10 })) }));
  const t = L.textoPreview(muitos, 2400);
  assert.ok(t.length < 2900);
  assert.match(t, /todos serao criados/);
});
