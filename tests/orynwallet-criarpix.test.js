// Rodar: node tests/orynwallet-criarpix.test.js  (sem rede; mocks de DashboardConfig/DashboardHttp)
const Module = require('module'); const assert = require('assert');
const orig = Module._load; let respostas = []; let chamadas = 0;
Module._load = function (req, parent, ...r) {
  if (/DashboardConfig$/.test(req)) return { readDashboardConfig: () => ({ url: 'https://x.test/api/public/bot/sales', key: 'a'.repeat(64), botId: '123456789012345678' }) };
  if (/DashboardHttp$/.test(req)) return { postSigned: async () => { chamadas++; const x = respostas.shift(); return { status: x[0], text: JSON.stringify(x[1]), server: '' }; } };
  return orig.call(this, req, parent, ...r);
};
const W = require('../Lib/OrynWallet');
const base = { orderId: 'manual-1', customerId: '1', product: 'x', quantity: 1, amountCents: 500 };
(async () => {
  const origSet = global.setTimeout; global.setTimeout = (f) => origSet(f, 0); // sem esperar de verdade
  respostas = [[502, { error: 'gateway_unavailable' }], [502, { error: 'gateway_unavailable' }], [201, { payment: { id: 'p1', copia_e_cola: '000' } }]]; chamadas = 0;
  let r = await W.criarPix(base); assert.equal(r.ok, true); assert.equal(chamadas, 3);
  respostas = [[502, { error: 'gateway_unavailable' }], [502, { error: 'gateway_unavailable' }], [502, { error: 'gateway_unavailable' }]]; chamadas = 0;
  r = await W.criarPix(base); assert.equal(r.ok, false); assert.equal(r.error, 'gateway_unavailable'); assert.equal(chamadas, 3);
  respostas = [[422, { error: 'rejected', code: 'valor_menor_que_a_taxa' }]]; chamadas = 0;
  r = await W.criarPix(base); assert.equal(r.error, 'rejected'); assert.equal(chamadas, 1); // recusa definitiva NAO repete
  respostas = [[409, { error: 'amount_conflict' }]]; chamadas = 0;
  r = await W.criarPix(base); assert.equal(chamadas, 1);
  console.log('criarPix: 4 cenarios OK');
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
