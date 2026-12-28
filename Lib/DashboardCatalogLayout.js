'use strict';
// Catalogo: personalizacao do layout da mensagem de venda e do carrinho (motor em Lib/LayoutVenda.js).
// Tres modulos simples, um por "lugar". A Dashboard pode usar o formulario gerado do manifesto OU montar um editor visual
// com o catalogo que vem em `meta.layoutEditor` do modulo (blocos, botoes, variaveis, limites e modelos prontos).
// Contrato de gravacao (comando "set" no modulo): { ativo?, modelo?, layout?, restaurar? }  — ver LayoutVenda.normalizar.
const L = require('./LayoutVenda');

const MODULOS = {
  layout_produto: { slot: 'produto', icon: 'layout-template' },
  layout_carrinho_revisao: { slot: 'carrinho_revisao', icon: 'shopping-cart' },
  layout_carrinho_pagamento: { slot: 'carrinho_pagamento', icon: 'credit-card' },
};

// Atualiza em segundo plano as mensagens de venda ja publicadas (sem travar o comando da Dashboard e sem estourar rate limit).
let refreshing = false, again = false;
function atualizarMensagensPublicadas(client) {
  if (refreshing) { again = true; return; }
  refreshing = true;
  setImmediate(async () => {
    try {
      do {
        again = false;
        const { produtos } = require('../DataBaseJson');
        const { UpdateMessageProduto } = require('../Functions/SenderMessagesOrUpdates');
        const ids = (produtos.all() || [])
          .filter((e) => e && typeof e.ID === 'string' && !e.ID.includes('.') && e.data && Array.isArray(e.data.mensagens) && e.data.mensagens.length)
          .map((e) => e.ID).slice(0, 200);
        for (const id of ids) { await UpdateMessageProduto(client, id).catch(() => {}); await new Promise((r) => setTimeout(r, 400)); }
      } while (again);
    } catch (e) { console.error('[Layout] nao consegui atualizar as mensagens publicadas:', e && e.message); }
    finally { refreshing = false; }
  });
}

module.exports = (b, { UserError }) => {
  const { toggle, select, area } = b;
  const modulo = (id, { slot, icon }) => {
    const cat = L.catalogo(slot);
    return {
      id, label: cat.label, description: cat.description, icon,
      meta: { layoutEditor: cat },
      read() {
        return { ativo: L.ativo(slot), modelo: 'manter', layout: JSON.stringify(L.paraEditor(slot)), restaurar: false };
      },
      apply(client, values) {
        const has = (k) => Object.prototype.hasOwnProperty.call(values, k);
        const fail = (e) => { throw (e instanceof L.LayoutError ? new UserError(e.message) : e); };
        try {
          if (values.restaurar === true) L.restaurar(slot);
          else {
            if (has('modelo') && values.modelo !== 'manter') L.aplicarModelo(slot, values.modelo);
            else if (has('layout') && String(values.layout || '').trim()) {
              let parsed;
              try { parsed = JSON.parse(values.layout); } catch (_) { throw new UserError('O layout enviado esta corrompido. Salve de novo pelo editor.'); }
              if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new UserError('Layout invalido.');
              if (has('ativo')) parsed.enabled = values.ativo === true;
              L.salvar(slot, parsed);
            } else if (has('ativo')) L.ligar(slot, values.ativo === true);
            if (has('modelo') && values.modelo !== 'manter' && has('ativo')) L.ligar(slot, values.ativo === true);
          }
        } catch (e) { fail(e); }
        if (slot === 'produto') atualizarMensagensPublicadas(client);
        return Object.keys(values);
      },
      sections: [{
        title: cat.label,
        description: cat.description,
        fields: [
          toggle('ativo', 'Usar o layout personalizado', { help: 'Desligado: o bot usa o visual original, mas o layout fica salvo.' }),
          select('modelo', 'Aplicar um modelo pronto', [{ value: 'manter', label: 'Manter o atual' }, ...cat.presets.map((p) => ({ value: p.id, label: p.label }))], { default: 'manter', help: 'Substitui os blocos pelo modelo escolhido.' }),
          area('layout', 'Layout (JSON do editor visual)', { maxLength: 20000, help: 'Gerado pelo editor visual da dashboard. A ordem dos blocos e a ordem na mensagem.' }),
          toggle('restaurar', 'Voltar ao visual original', { help: 'Apaga o layout salvo deste lugar.' }),
        ],
      }],
    };
  };
  return [{
    id: 'layout-venda',
    label: 'Layout de venda e carrinho',
    description: 'Posicao do banner, dos botoes e da descricao na mensagem de venda e nas etapas do carrinho.',
    icon: 'layout-template',
    modules: Object.entries(MODULOS).map(([id, def]) => modulo(id, def)),
  }];
};
module.exports.MODULOS = MODULOS;
