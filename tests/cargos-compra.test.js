// Rodar:  node tests/cargos-compra.test.js   (sem Discord e sem rede; usa mocks)
const Module = require('module'); const path = require('path'); const assert = require('assert');
const orig = Module._load;
const sent = [];
Module._load = function (req, parent, ...r) { if (/DataBaseJson$/.test(req)) return { configuracao: { get: (k) => (k === 'ConfigChannels.systemlogs' ? 'LOG' : null) } }; return orig.call(this, req, parent, ...r); };
const { alterarCargo } = require('../Functions/CargosCompra.js');
const mk = ({ roleExists = true, botPos = 10, rolePos = 5, manage = true, member = true, managed = false } = {}) => {
  const added = [];
  const role = roleExists ? { id: 'R', managed, } : null;
  const guild = {
    roles: { cache: { get: () => role }, fetch: async () => role },
    members: { me: { permissions: { has: () => manage }, roles: { highest: { comparePositionTo: () => botPos - rolePos } } }, fetch: async () => member ? { roles: { cache: { has: () => false }, add: async (id) => added.push(id) } } : Promise.reject(new Error('x')) },
  };
  const client = { guilds: { cache: { get: () => guild }, fetch: async () => guild }, channels: { fetch: async () => ({ send: async (m) => sent.push(m.content) }) } };
  return { client, added };
};
(async () => {
  let t = mk(); let r = await alterarCargo(t.client, { guildId: 'G', userId: 'U', roleId: 'R' }); assert.equal(r.ok, true); assert.deepEqual(t.added, ['R']);
  t = mk({ botPos: 3 }); r = await alterarCargo(t.client, { guildId: 'G', userId: 'U1', roleId: 'R' }); assert.equal(r.ok, false); assert.match(r.reason, /ACIMA/);
  t = mk({ roleExists: false }); r = await alterarCargo(t.client, { guildId: 'G', userId: 'U2', roleId: 'R' }); assert.match(r.reason, /nao existe/);
  t = mk({ manage: false }); r = await alterarCargo(t.client, { guildId: 'G', userId: 'U3', roleId: 'R' }); assert.match(r.reason, /Gerenciar/);
  t = mk({ member: false }); r = await alterarCargo(t.client, { guildId: 'G', userId: 'U4', roleId: 'R' }); assert.match(r.reason, /nao esta mais/);
  t = mk({ managed: true }); r = await alterarCargo(t.client, { guildId: 'G', userId: 'U5', roleId: 'R' }); assert.match(r.reason, /gerenciado/);
  assert.equal(sent.length, 5);
  // aviso nao repete para o mesmo cargo/usuario na janela
  t = mk({ botPos: 3 }); await alterarCargo(t.client, { guildId: 'G', userId: 'U1', roleId: 'R' }); assert.equal(sent.length, 5);
  console.log('cargos: 7 cenarios OK');
})().catch((e) => { console.error('FALHOU', e); process.exit(1); });
