const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizarDesign, serializarDesign, DEFAULT_DESIGN, MAX_JSON, MAX_EL } = require('../Functions/BannerPersonalizado');

test('design: lixo ou vazio volta ao padrao', () => {
  assert.deepEqual(normalizarDesign('nao-json'), DEFAULT_DESIGN);
  assert.deepEqual(normalizarDesign(null), DEFAULT_DESIGN);
});

test('design: normalizar e serializar duas vezes da o mesmo resultado', () => {
  assert.deepEqual(normalizarDesign(normalizarDesign(DEFAULT_DESIGN)), DEFAULT_DESIGN);
  assert.deepEqual(normalizarDesign(serializarDesign(DEFAULT_DESIGN)), DEFAULT_DESIGN);
});

test('design antigo (v1) vira elementos livres', () => {
  const d = normalizarDesign({ f: 'card', ac: '#fff', it: [{ k: 'price', z: 999 }, { k: 'price' }, { k: 'hack' }, { k: 'text', t: 'a'.repeat(500) }] });
  assert.equal(d.v, 2); assert.equal(d.f, 'card'); assert.equal(d.ac, '#ffffff');
  const textos = d.el.filter((e) => e.t === 'text');
  assert.deepEqual(textos.map((e) => e.s.slice(0, 7)), ['{valor}', 'aaaaaaa']);
  assert.equal(textos[0].z, 64); assert.equal(textos[1].s.length, 80);
});

test('design: limita tamanhos, descarta URL ruim, fonte invalida e pai invalido', () => {
  const d = normalizarDesign({ v: 2, f: 'xxx', r: 999, bg: { u: 'javascript:alert(1)' }, el: [
    { t: 'text', id: 'a', s: 'x'.repeat(900), z: 9999, ft: 'nao-existe' }, { t: 'hack' },
    { t: 'img', id: 'i', src: 'url', u: 'http://x.com/a.png' }, { t: 'text', id: 'c', pid: 'a' }, { t: 'text', id: 'd', pid: 'd' }] });
  assert.equal(d.f, 'wide'); assert.equal(d.r, 80); assert.equal(d.bg.u, '');
  assert.equal(d.el.length, 4); assert.equal(d.el[0].s.length, 300); assert.equal(d.el[0].z, 300); assert.equal(d.el[0].ft, '');
  assert.equal(d.el[1].u, ''); assert.equal(d.el[2].pid, ''); assert.equal(d.el[3].pid, '');
});

test('design: elemento dentro de forma e mantido; maximo de elementos', () => {
  const d = normalizarDesign({ v: 2, el: [{ t: 'shape', id: 'box' }, { t: 'text', id: 't', pid: 'box' }] });
  assert.equal(d.el[1].pid, 'box');
  assert.equal(normalizarDesign({ v: 2, el: Array.from({ length: 90 }, () => ({ t: 'text' })) }).el.length, MAX_EL);
});

test('design: o padrao e o maximo cabem com folga no limite do campo', () => {
  assert.ok(serializarDesign(DEFAULT_DESIGN).length < MAX_JSON / 10);
  const cheio = normalizarDesign({ v: 2, el: Array.from({ length: MAX_EL }, (_, i) => ({ t: 'text', s: 'x'.repeat(300), ft: 'poppins', c: '#123456', sc: '#000000', sw: 3, sh: 1, rot: 5, id: 'k' + i })) });
  assert.ok(serializarDesign(cheio).length < MAX_JSON);
});
