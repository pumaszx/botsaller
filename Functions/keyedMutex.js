"use strict";
// Fila de execução por chave: ações da MESMA chave (ex.: a mesma fila) rodam uma de cada vez, na ordem de chegada;
// chaves diferentes rodam em paralelo. Evita duas pessoas pegarem a mesma vaga quando clicam no mesmo instante.
const tails = new Map();

async function withMutex(key, fn) {
  const prev = tails.get(key) || Promise.resolve();
  let release;
  const gate = new Promise((r) => { release = r; });
  const tail = prev.then(() => gate);
  tails.set(key, tail);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (tails.get(key) === tail) tails.delete(key);
  }
}

module.exports = { withMutex };
