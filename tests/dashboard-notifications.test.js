'use strict';
// Rodar:  node --test tests/dashboard-notifications.test.js   (sem rede, sem Discord)
// Copia Lib/ para uma pasta temporária e simula a Dashboard trocando global.fetch.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const BOT_ID = '1464755747429679299';
const KEY = crypto.createHash('sha256').update('chave-de-teste').digest('hex');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'dashnotif-'));
fs.mkdirSync(path.join(ROOT, 'Lib'));
fs.mkdirSync(path.join(ROOT, 'DataBaseJson'));
for (const f of ['DashboardNotifications.js', 'DashboardHttp.js', 'DashboardConfig.js']) fs.copyFileSync(path.join(__dirname, '..', 'Lib', f), path.join(ROOT, 'Lib', f));
fs.writeFileSync(path.join(ROOT, 'link.json'), JSON.stringify({ dashboardUrl: 'https://dash.example.test' }));
fs.writeFileSync(path.join(ROOT, 'api_key.json'), JSON.stringify({ apiKey: KEY }));
fs.writeFileSync(path.join(ROOT, 'config.json'), JSON.stringify({ CLIENT_ID: BOT_ID }));

const calls = [];
let nextStatus = 201;
global.fetch = async (url, opts) => {
  calls.push({ url, headers: opts.headers, body: opts.body });
  return new Response(JSON.stringify({ ok: nextStatus < 300 }), { status: nextStatus, headers: { 'content-type': 'application/json' } });
};
const N = require(path.join(ROOT, 'Lib', 'DashboardNotifications.js'));
const OUTBOX = path.join(ROOT, 'DataBaseJson', 'dashboard_notifications_outbox.json');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const base = { client: { user: { id: BOT_ID } }, category: 'sales', type: 'sale.approved', title: 'Venda aprovada', status: 'PAID' };

test('eventId gera ids válidos (8..100, só [A-Za-z0-9:_-])', () => {
  assert.match(N.eventId('sale', 'x y/z'), /^[A-Za-z0-9:_-]{8,100}$/);
  assert.equal(N.eventId('a').length, 8);
  assert.equal(N.eventId('x'.repeat(300)).length, 100);
});

test('cleanMetadata remove chaves sensíveis (mesma regra da Dashboard) e limita profundidade', () => {
  const m = N.cleanMetadata({ ok: 1, token: 'x', nested: { email: 'a@b', fine: true }, Customer_Name: 'z', list: [{ cpf: '1', y: 2 }] });
  assert.deepEqual(m, { ok: 1, nested: { fine: true }, list: [{ y: 2 }] });
});

test('envia para /api/public/bot/notification-event com HMAC válido e payload no formato da Dashboard', async () => {
  assert.equal(N.notify({ ...base, eventId: N.eventId('sale', 'order-1'), entityType: 'order', entityId: 'order-1', metadata: { amount_cents: 1250, token: 'nao' } }), true);
  await wait(150);
  assert.equal(calls.length, 1);
  const c = calls[0];
  assert.equal(c.url, 'https://dash.example.test/api/public/bot/notification-event');
  const ts = c.headers['x-oryn-timestamp'];
  assert.equal(c.headers['x-oryn-signature'], crypto.createHmac('sha256', KEY).update(`${ts}.${c.body}`).digest('hex'));
  assert.equal(c.headers['x-oryn-bot-id'], BOT_ID);
  const p = JSON.parse(c.body);
  assert.equal(p.bot_id, BOT_ID);
  assert.equal(p.event_id, 'sale:order-1');
  assert.equal(p.category, 'sales');
  assert.equal(p.entity_type, 'order');
  assert.deepEqual(p.metadata, { amount_cents: 1250 });
  assert.match(p.occurred_at, /^\d{4}-\d\d-\d\dT/);
  assert.equal(JSON.parse(fs.readFileSync(OUTBOX, 'utf8')).length, 0, 'fila esvaziada após 201');
});

test('mesmo event_id não é enfileirado duas vezes', async () => {
  const before = calls.length;
  assert.equal(N.notify({ ...base, eventId: N.eventId('sale', 'order-1') }), false);
  await wait(50);
  assert.equal(calls.length, before);
});

test('categoria inválida ou dados incompletos são ignorados (não lança)', () => {
  assert.equal(N.notify({ ...base, eventId: 'abcdefgh1', category: 'nope' }), false);
  assert.equal(N.notify({ ...base, eventId: 'abcdefgh2', title: '' }), false);
  assert.equal(N.notify({ client: { user: { id: 'x' } }, category: 'sales', type: 't', title: 't', eventId: 'abcdefgh3' }), false);
});

test('Dashboard fora do ar (503): evento fica na fila para reenvio; 400 descarta', async () => {
  nextStatus = 503;
  N.notify({ ...base, eventId: N.eventId('delivery', 'fail', 1), category: 'delivery', type: 'delivery.failed', status: 'FAILED' });
  await wait(150);
  const q = JSON.parse(fs.readFileSync(OUTBOX, 'utf8'));
  assert.equal(q.length, 1);
  assert.equal(q[0].attempts, 1);
  assert.ok(q[0].nextAt > Date.now());
  nextStatus = 400;
  q[0].nextAt = 0; fs.writeFileSync(OUTBOX, JSON.stringify(q));
  await N.flush();
  assert.equal(JSON.parse(fs.readFileSync(OUTBOX, 'utf8')).length, 0, '400 é permanente: descartado');
});
