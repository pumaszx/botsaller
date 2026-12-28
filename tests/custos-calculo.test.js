const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../Lib/CustosCalculo');

test('parseDinheiro / parseQuantidade / parsePercentual: formatos brasileiros e lixo', () => {
  assert.equal(L.parseDinheiro('R$ 2,50'), 2.5);
  assert.equal(L.parseDinheiro('1.234,56'), 1234.56);
  assert.equal(L.parseDinheiro('2'), 2);
  for (const ruim of [0, -1, 'abc', '', null, 'R$', 1e9]) assert.equal(L.parseDinheiro(ruim), null);
  assert.equal(L.parseQuantidade('50'), 50);
  for (const ruim of ['0', '-3', '2,5', 'abc', '', '99999999']) assert.equal(L.parseQuantidade(ruim), null);
  assert.equal(L.parsePercentual('3,5%'), 3.5);
  assert.equal(L.parsePercentual('0'), 0);
  assert.equal(L.parsePercentual('100'), null);
  assert.equal(L.parsePercentual('x'), null);
});

test('calcularCompra: por unidade, por total e erros', () => {
  const a = L.calcularCompra({ qtd: '50', custoUnit: '2', custoTotal: '' });
  assert.equal(a.total, 100); assert.equal(a.custoUnit, 2);
  const b = L.calcularCompra({ qtd: '30', custoUnit: '', custoTotal: '100' });
  assert.equal(b.total, 100); assert.equal(b.custoUnit, 3.33);
  assert.ok(L.calcularCompra({ qtd: '0', custoUnit: '2' }).erro);
  assert.ok(L.calcularCompra({ qtd: '5', custoUnit: '', custoTotal: '' }).erro);
  assert.ok(L.calcularCompra({ qtd: '5', custoUnit: 'abc' }).erro);
});

test('resumoCompras: custo médio ponderado', () => {
  const r = L.resumoCompras([{ qtd: 50, total: 100, data: 10 }, { qtd: 50, total: 150, data: 20 }]);
  assert.equal(r.qtd, 100); assert.equal(r.investido, 250); assert.equal(r.custoMedio, 2.5); assert.equal(r.primeira, 10);
  assert.equal(L.resumoCompras([]), null);
});

test('calcularLucro: caso do Netflix (50 un. a R$ 2, vendidas a R$ 5)', () => {
  const compras = [{ qtd: 50, total: 100, data: 1000 }];
  const vendas = [{ quantidade: 10, valor: 50, data: 2000 }, { quantidade: 5, valor: 25, data: 3000 }];
  const l = L.calcularLucro({ compras, vendas, precoAtual: 5, taxa: 0 });
  assert.equal(l.vendidas, 15); assert.equal(l.receita, 75); assert.equal(l.custoVendido, 30);
  assert.equal(l.lucro, 45); assert.equal(l.restantes, 35);
  assert.equal(l.projecao, 45 + 35 * 3); // 150
  assert.equal(l.semCusto, 0);
  assert.ok(Math.abs(l.margem - 0.6) < 1e-9);
});

test('calcularLucro: taxa do pagamento reduz o lucro', () => {
  const l = L.calcularLucro({ compras: [{ qtd: 10, total: 20, data: 1 }], vendas: [{ quantidade: 10, valor: 100, data: 2 }], precoAtual: 10, taxa: 10 });
  assert.equal(l.taxaValor, 10); assert.equal(l.lucro, 100 - 10 - 20);
});

test('calcularLucro: ignora vendas anteriores à 1ª compra e avisa unidades sem custo', () => {
  const compras = [{ qtd: 10, total: 20, data: 1000 }];
  const vendas = [{ quantidade: 99, valor: 999, data: 500 }, { quantidade: 15, valor: 150, data: 2000 }];
  const l = L.calcularLucro({ compras, vendas, precoAtual: 10 });
  assert.equal(l.vendidas, 15); assert.equal(l.semCusto, 5);
  assert.equal(l.receitaCoberta, 100);       // só 10 das 15 unidades têm custo
  assert.equal(l.lucro, 100 - 20);
  assert.equal(l.restantes, 0);
  assert.equal(L.calcularLucro({ compras: [], vendas: [] }), null);
});

test('somarLucros soma campos e ignora nulos', () => {
  const a = L.calcularLucro({ compras: [{ qtd: 10, total: 20, data: 1 }], vendas: [{ quantidade: 10, valor: 50, data: 2 }], precoAtual: 5 });
  const t = L.somarLucros([a, null, a]);
  assert.equal(t.campos, 2); assert.equal(t.investido, 40); assert.equal(t.lucro, 60);
});

test('sugestaoBase: sem histórico usa faixa padrão; nunca abaixo do piso', () => {
  const s = L.sugestaoBase({ custo: 2, taxa: 0, margemMin: 20, perfil: [] });
  assert.equal(s.markupBase, 3); assert.equal(s.preco, 6);
  assert.ok(s.preco >= s.piso && s.preco <= s.teto);
  // taxa alta + margem mínima alta: piso manda
  const t = L.sugestaoBase({ custo: 10, taxa: 50, margemMin: 100, perfil: [{ nome: 'x', preco: 11, custo: 10 }] });
  assert.ok(t.preco >= t.piso); assert.equal(t.piso, 40);
});

test('sugestaoBase: usa a margem dos produtos de custo mais parecido', () => {
  const perfil = [
    { nome: 'A', preco: 6, custo: 2 },     // x3, custo parecido
    { nome: 'B', preco: 5, custo: 2.5 },   // x2, custo parecido
    { nome: 'C', preco: 7, custo: 2 },     // x3.5
    { nome: 'D', preco: 220, custo: 200 }, // x1.1, escala bem diferente: fica de fora
    { nome: 'E', preco: 9, custo: null },  // sem custo: ignorado
  ];
  const s = L.sugestaoBase({ custo: 2, perfil });
  assert.deepEqual(s.baseadoEm.sort(), ['A', 'B', 'C']);
  assert.equal(s.markupBase, 3);
});

test('normalizarRespostaIA: limita ao piso/teto e arredonda', () => {
  const lim = { piso: 2.4, teto: 9 };
  const ok = L.normalizarRespostaIA({ preco_sugerido: '5,03', preco_min: 4, preco_max: 7, justificativa: 'Ok 🔥' }, lim);
  assert.equal(ok.preco, 5); assert.equal(ok.min, 4); assert.equal(ok.max, 7); assert.equal(ok.justificativa, 'Ok');
  assert.equal(ok.ajustado, false); // só arredondou
  const baixo = L.normalizarRespostaIA({ preco_sugerido: 1 }, lim);
  assert.ok(baixo.preco >= 2.4); assert.equal(baixo.ajustado, true);
  const alto = L.normalizarRespostaIA({ preco_sugerido: 500 }, lim);
  assert.ok(alto.preco <= 9);
  assert.equal(L.normalizarRespostaIA({ foo: 1 }, lim), null);
  assert.equal(L.normalizarRespostaIA(null, lim), null);
});

test('extrairJson: tira think, cercas e texto em volta', () => {
  assert.deepEqual(L.extrairJson('<think>x</think>```json\n{"a":1}\n```'), { a: 1 });
  assert.equal(L.extrairJson('sem json'), null);
});

test('arredondarPreco: nunca fica abaixo do piso', () => {
  assert.equal(L.arredondarPreco(2.43, 2.4), 2.4);
  assert.ok(L.arredondarPreco(2.31, 2.34) >= 2.34);
  assert.equal(L.arredondarPreco(23.2, 0), 23);
});

test('calcularLucro: campo apagado não projeta lucro do restante', () => {
  const l = L.calcularLucro({ compras: [{ qtd: 10, total: 20, data: 1 }], vendas: [{ quantidade: 4, valor: 40, data: 2 }], precoAtual: 0, ignorarRestante: true });
  assert.equal(l.restantes, 0); assert.equal(l.projecao, l.lucro);
});

test('pctCfg: não arredonda 0,99% para 1%', () => {
  assert.equal(L.pctCfg(0.99), '0,99%'); assert.equal(L.pctCfg(20), '20%'); assert.equal(L.pctCfg(0), '0%');
});
