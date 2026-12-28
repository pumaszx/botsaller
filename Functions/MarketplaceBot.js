'use strict';
/**
 * Marketplace no bot — /panel > Sistema de Vendas > Marketplace
 *
 * Cada usuário cadastra, edita e exclui os próprios produtos, controla o estoque (entrega automática), acompanha vendas e atende pedidos.
 * O bot é só a interface: dinheiro, taxa da Open Wallet, estoque e entrega são decididos pela Dashboard (Lib/Marketplace.js).
 * Todos os customId começam com "mkt:" (roteados por Eventos/Sistema De Configuracao/marketplace.js).
 * Visual no padrão dos demais painéis (Components V2 via res.main).
 */
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { eAuto } = require("./EmojiAuto");
const { res } = require('../res');
const { Emojis, EmojisHelper } = require('../DataBaseJson');
const { api, actorOf, brl, dashboardOrigin } = require('../Lib/Marketplace');

const DELIVERY = {
    AUTO_STOCK: { label: 'Entrega automatica (itens)', desc: 'Cada linha do estoque e entregue a uma compra' },
    STATIC: { label: 'Entrega automatica (conteudo fixo)', desc: 'O mesmo conteudo e entregue em toda compra' },
    MANUAL: { label: 'Entrega manual (servico)', desc: 'Voce entrega pelo atendimento do pedido' },
};
const STATUS_PT = {
    PENDING_PAYMENT: 'Aguardando pagamento', PAID: 'Pago - aguardando entrega', DELIVERED: 'Entregue', COMPLETED: 'Concluido', DISPUTED: 'Em disputa',
    REFUND_PENDING: 'Reembolso pendente', REFUNDED: 'Reembolsado', EXPIRED: 'Expirado', CANCELLED: 'Cancelado',
};
const PRODUCT_STATUS_NAME = { ACTIVE: 'Ativo', PAUSED: 'Pausado', BLOCKED: 'Bloqueado', REMOVED: 'Removido' };

/* ------------------------------------------------------------------ emojis (somente os do bot: nada de Unicode, nada de botao sem emoji) */
/** Primeiro emoji do bot registrado entre os nomes ("<:nome:id>"), ou "" se nenhum existir. */
const E = (...names) => {
    for (const n of names) {
        let v = '';
        try { v = EmojisHelper.get(n) || Emojis.get(n) || ''; } catch (e) { v = ''; }
        if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return '';
};
const emojiObj = (str) => {
    const m = /^<(a?):(\w{2,32}):(\d{17,20})>$/.exec(String(str || '').trim());
    return m ? { id: m[3], name: m[2], animated: !!m[1] } : undefined;
};
const STATUS_ICON = { ACTIVE: ['ligado'], PAUSED: ['clock_emoji'], BLOCKED: ['negative'] };
const statusIcon = (s) => E(...(STATUS_ICON[s] || []));
const statusProd = (s) => { const e = statusIcon(s); return `${e ? e + ' ' : ''}${PRODUCT_STATUS_NAME[s] || s}`; };
// Emoji de cada botao, pelo texto dele. Todo botao do Marketplace sai com emoji (se o texto nao estiver aqui, usa o padrao).
const BTN_ICON = {
    'Novo produto': ['_add_emoji'], 'Meus produtos': ['caixa', 'caixagrande'], 'Minhas vendas': ['_money_emoji', 'dinheiro'],
    'Atendimento': ['_support_emoji', 'suporte'], 'Voltar': ['_back_emoji'], 'Continuar': ['_rigth_emoji'], 'Editar': ['_lapis_emoji'],
    'Adicionar estoque': ['_add_emoji'], 'Limpar disponiveis': ['_clean_emoji'], 'Pausar': ['clock_emoji'], 'Ativar': ['ligado'],
    'Excluir': ['_trash_emoji'], 'Sim, excluir': ['_trash_emoji'], 'Cancelar': ['negative'], 'Sim, limpar': ['_clean_emoji'],
    'Menu': ['store_emoji', '_cart_emoji'], 'Tentar de novo': ['_change_emoji'], 'Responder': ['_messages_emoji'],
    'Entregar': ['entrega'], 'Atualizar': ['_change_emoji'], 'Pedidos': ['_back_emoji'],
    'Abrir Marketplace': ['_cart_emoji', 'store_emoji'], 'Painel do vendedor': ['store_emoji', '_cart_emoji'],
    'Ver no site': ['_search_emoji'], 'Sacar / Painel': ['_money_emoji', 'dinheiro'],
};
const comEmoji = (b, label) => { const e = emojiObj(E(...(BTN_ICON[label] || ['_fixe_emoji', 'checker']))); if (e) b.setEmoji(e); return b; };

/* ------------------------------------------------------------------ estado em memória (por usuário, expira em 15 min) */
const drafts = new Map();     // novo produto: categoria + tipo escolhidos nos menus
const panelUsers = new Map(); // quem abriu pelo /panel (mostra o botão "Voltar" ao painel)
const TTL = 15 * 60_000;
function sweep(map) { const now = Date.now(); for (const [k, v] of map) if (now - v.at > TTL) map.delete(k); }
function setDraft(uid, patch) { sweep(drafts); drafts.set(uid, { ...(drafts.get(uid) || {}), ...patch, at: Date.now() }); }
function getDraft(uid) { const d = drafts.get(uid); return d && Date.now() - d.at <= TTL ? d : null; }
const fromPanel = (uid) => { const v = panelUsers.get(uid); return !!v && Date.now() - v.at <= TTL; };

/* ------------------------------------------------------------------ helpers de interface */
const cut = (s, n) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const texto = (content) => ({ type: 10, content: cut(content, 3500) });
const SEP = { type: 14 };
const url = (p) => { const o = dashboardOrigin(); return o ? `${o}${p}` : null; };
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const btn = (id, label, style = ButtonStyle.Secondary) => comEmoji(new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style), label);
const linkBtn = (label, href) => comEmoji(new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(href), label);
const input = (id, label, style, o = {}) => {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(o.required !== false);
    if (o.min) t.setMinLength(o.min);
    if (o.max) t.setMaxLength(o.max);
    if (o.placeholder) t.setPlaceholder(o.placeholder);
    if (o.value) t.setValue(cut(o.value, o.max || 4000));
    return new ActionRowBuilder().addComponents(t);
};

/** Tela padrão do painel: trilha, título, corpo, imagem opcional, rodapé e linhas de botões. */
function view({ crumb = '', title, body = '', image = null, footer = '', rows = [] }) {
    const parts = [texto(`-# Painel > Sistema de Vendas > Marketplace${crumb ? ` > ${crumb}` : ''}`), SEP, texto(`### ${title}${body ? `\n${body}` : ''}`)];
    if (image && /^https:\/\//.test(image)) parts.push({ type: 12, items: [{ media: { url: image } }] });
    if (footer) parts.push(SEP, texto(`-# ${footer}`));
    return res.main(...parts).with({ components: rows.slice(0, 5), flags: [64] });
}
const errView = (message, rows = []) => view({ title: 'Nao foi possivel concluir', body: `${E('negative')} ${cut(message, 1500)}`, rows });
const backRow = (id = 'mkt:hub', label = 'Voltar') => row(btn(id, label));

/* ------------------------------------------------------------------ telas */
function hubView(uid) {
    const rows = [row(btn('mkt:new', 'Novo produto', ButtonStyle.Success), btn('mkt:list', 'Meus produtos', ButtonStyle.Primary), btn('mkt:sales', 'Minhas vendas'), btn('mkt:orders', 'Atendimento'))];
    const links = [];
    if (url('/marketplace')) links.push(linkBtn('Abrir Marketplace', url('/marketplace')));
    if (url('/marketplace-vendedor')) links.push(linkBtn('Painel do vendedor', url('/marketplace-vendedor')));
    if (fromPanel(uid)) links.unshift(btn('painelconfigvendas', 'Voltar'));
    if (links.length) rows.push(row(...links));
    return view({
        title: `${E('_cart_emoji', 'store_emoji')} Marketplace`,
        body: 'Venda produtos e servicos com **Pix pela Open Wallet** e entrega automatica.\n\n' +
            '> • Cadastre, edite e exclua seus produtos\n> • Controle o estoque (entrega automatica)\n> • Acompanhe vendas e saldo\n> • Atenda seus compradores',
        footer: 'A taxa da Open Wallet e aplicada automaticamente em cada venda e nao pode ser alterada.',
        rows,
    });
}

async function showHub(i) {
    const r = await api('seller.sync', actorOf(i.user));
    // Vendedor suspenso/bloqueado vê o motivo; falha de rede não impede de abrir o menu.
    if (!r.ok && (r.error === 'seller_suspended' || r.error === 'user_banned')) return i.editReply(errView(r.message, fromPanel(i.user.id) ? [backRow('painelconfigvendas')] : []));
    return i.editReply(hubView(i.user.id));
}

async function newProductStep1(i) {
    const cats = await api('categories', null);
    if (!cats.ok) return i.editReply(errView(cats.message, [backRow()]));
    const d = getDraft(i.user.id) || {};
    const catSel = new StringSelectMenuBuilder().setCustomId('mkt:s:cat').setPlaceholder('1) Escolha a categoria')
        .addOptions(cats.data.slice(0, 25).map((c) => ({ label: cut(c.name, 100), emoji: eAuto("_folder_emoji"), value: c.slug, default: d.category === c.slug })));
    const delSel = new StringSelectMenuBuilder().setCustomId('mkt:s:del').setPlaceholder('2) Escolha o tipo de entrega')
        .addOptions(Object.entries(DELIVERY).map(([k, v]) => ({ label: v.label, emoji: eAuto("caixa"), description: v.desc, value: k, default: d.delivery === k })));
    const ready = !!(d.category && d.delivery);
    return i.editReply(view({
        crumb: 'Novo produto', title: `${E('_add_emoji')} Novo produto`,
        body: 'Escolha a categoria e o tipo de entrega. Depois voce preenche nome, preco, descricao e imagens.',
        footer: 'O tipo de entrega nao pode ser mudado depois de criado.',
        rows: [row(catSel), row(delSel), row(btn('mkt:s:go', 'Continuar', ButtonStyle.Success).setDisabled(!ready), btn('mkt:hub', 'Voltar'))],
    }));
}

function newProductModal(delivery, category) {
    const m = new ModalBuilder().setCustomId(`mkt:m:new:${delivery}:${category}`).setTitle('Novo produto');
    const comps = [
        input('name', 'Nome do produto', TextInputStyle.Short, { min: 3, max: 80 }),
        input('price', 'Preco (R$)', TextInputStyle.Short, { max: 12, placeholder: '19,90' }),
        input('description', 'Descricao', TextInputStyle.Paragraph, { min: 10, max: 1500 }),
        input('images', 'Imagens (links https, um por linha)', TextInputStyle.Paragraph, { required: false, max: 900, placeholder: 'https://i.imgur.com/...' }),
    ];
    if (delivery === 'AUTO_STOCK') comps.push(input('items', 'Itens do estoque (um por linha, opcional)', TextInputStyle.Paragraph, { required: false, max: 4000 }));
    else if (delivery === 'STATIC') comps.push(input('static_content', 'Conteudo entregue em cada compra', TextInputStyle.Paragraph, { max: 1800 }));
    else comps.push(input('stock', 'Estoque (numero ou "ilimitado")', TextInputStyle.Short, { required: false, max: 10, placeholder: 'ilimitado' }));
    m.addComponents(...comps);
    return m;
}

function stockFromText(v) {
    const t = String(v ?? '').trim().toLowerCase();
    if (!t || t === 'ilimitado' || t === 'ilimitada') return { unlimited: true };
    if (/^\d{1,7}$/.test(t)) return { unlimited: false, stock: Number(t) };
    return null;
}

async function productView(i, id, notice) {
    const r = await api('product.get', actorOf(i.user), { product_id: id });
    if (!r.ok) return i.editReply(errView(r.message, [backRow('mkt:list', 'Meus produtos')]));
    const p = r.data;
    const lines = [
        cut(p.description, 700), '',
        `> **Preco:** \`${brl(p.priceCents)}\``,
        `> **Estoque:** \`${p.unlimitedStock ? 'Ilimitado' : p.stock}${p.reserved ? ` (+${p.reserved} reservado)` : ''}\``,
        `> **Vendidos:** \`${p.sold}\``,
        `> **Categoria:** \`${p.category ? p.category.name : '-'}\``,
        `> **Entrega:** \`${(DELIVERY[p.deliveryType] || {}).label || p.deliveryType}\``,
        `> **Status:** ${statusProd(p.status)}`,
    ];
    if (p.blockedReason) lines.push(`> **Motivo do bloqueio:** ${cut(p.blockedReason, 300)}`);
    const blocked = p.status === 'BLOCKED';
    const r1 = [btn(`mkt:p:edit:${id}`, 'Editar', ButtonStyle.Primary).setDisabled(blocked)];
    if (p.deliveryType === 'AUTO_STOCK') r1.push(btn(`mkt:p:stock:${id}`, 'Adicionar estoque').setDisabled(blocked), btn(`mkt:p:clr:${id}`, 'Limpar disponiveis'));
    const r2 = [btn(`mkt:p:toggle:${id}`, p.status === 'ACTIVE' ? 'Pausar' : 'Ativar').setDisabled(blocked), btn(`mkt:p:del:${id}`, 'Excluir', ButtonStyle.Danger), btn('mkt:list', 'Voltar')];
    if (url(`/marketplace/produto/${id}`)) r2.push(linkBtn('Ver no site', url(`/marketplace/produto/${id}`)));
    return i.editReply(view({ crumb: 'Produto', title: cut(p.name, 200), body: lines.join('\n'), image: p.images && p.images[0], footer: notice || '', rows: [row(...r1), row(...r2)] }));
}

async function listProducts(i) {
    const r = await api('product.list', actorOf(i.user));
    if (!r.ok) return i.editReply(errView(r.message, [backRow()]));
    if (!r.data.length) return i.editReply(view({ crumb: 'Meus produtos', title: `${E('caixa', 'caixagrande')} Meus produtos`, body: 'Voce ainda nao tem produtos. Clique em **Novo produto** para comecar.', rows: [row(btn('mkt:new', 'Novo produto', ButtonStyle.Success), btn('mkt:hub', 'Voltar'))] }));
    const shown = r.data.slice(0, 25);
    const lines = shown.map((p) => `${statusIcon(p.status)} **${cut(p.name, 50)}** - \`${brl(p.priceCents)}\` · ${p.unlimitedStock ? 'estoque ilimitado' : p.stock + ' em estoque'} · ${p.sold} vendido(s)`);
    const sel = new StringSelectMenuBuilder().setCustomId('mkt:p:pick').setPlaceholder('Escolha um produto para gerenciar')
        .addOptions(shown.map((p) => ({ label: cut(p.name, 100), description: cut(`${brl(p.priceCents)} - ${p.unlimitedStock ? 'ilimitado' : p.stock + ' em estoque'}`, 100), value: p.id })));
    return i.editReply(view({
        crumb: 'Meus produtos', title: `${E('caixa', 'caixagrande')} Meus produtos`, body: lines.join('\n'),
        footer: r.data.length > 25 ? `Mostrando 25 de ${r.data.length}` : `${r.data.length} produto(s)`,
        rows: [row(sel), row(btn('mkt:new', 'Novo produto', ButtonStyle.Success), btn('mkt:hub', 'Voltar'))],
    }));
}

async function salesView(i) {
    const r = await api('sales.summary', actorOf(i.user));
    if (!r.ok) {
        if (r.error === 'not_seller') return i.editReply(view({ crumb: 'Vendas', title: `${E('_money_emoji', 'dinheiro')} Minhas vendas`, body: 'Voce ainda nao vendeu nada. Cadastre um produto e divulgue o link do Marketplace.', rows: [backRow()] }));
        return i.editReply(errView(r.message, [backRow()]));
    }
    const s = r.data;
    const recent = s.recent.slice(0, 8).map((o) => `**#${o.number}** ${cut(o.product_name, 32)} ×${o.quantity} - \`${brl(o.seller_amount_cents)}\` · ${STATUS_PT[o.status] || o.status}`);
    const body = [
        `> **Disponivel para saque:** \`${brl(s.balance.availableCents)}\``,
        `> **Retido (libera apos entrega):** \`${brl(s.balance.pendingCents)}\``,
        `> **Vendas:** \`${s.totals.orders}\` · **Liquido total:** \`${brl(s.totals.netCents)}\``,
        `> **Aguardando entrega:** \`${s.totals.awaitingDelivery}\` · **Em disputa:** \`${s.totals.disputed}\``,
        '', recent.length ? `**Ultimos pedidos**\n${recent.join('\n')}` : 'Nenhum pedido pago ainda.',
    ].join('\n');
    const comps = [btn('mkt:orders', 'Atendimento'), btn('mkt:hub', 'Voltar')];
    if (url('/marketplace-vendedor')) comps.push(linkBtn('Sacar / Painel', url('/marketplace-vendedor')));
    return i.editReply(view({ crumb: 'Vendas', title: `${E('_money_emoji', 'dinheiro')} Minhas vendas`, body, footer: 'Valores ja descontam a taxa da Open Wallet. Saques: painel do vendedor no site.', rows: [row(...comps)] }));
}

async function ordersView(i) {
    const r = await api('orders.list', actorOf(i.user), { limit: 20 });
    if (!r.ok) return i.editReply(errView(r.message, [backRow()]));
    if (!r.data.length) return i.editReply(view({ crumb: 'Atendimento', title: `${E('_support_emoji', 'suporte')} Atendimento`, body: 'Nenhum pedido pago ainda.', rows: [backRow()] }));
    const lines = r.data.map((o) => `**#${o.number}** ${cut(o.product_name, 36)} ×${o.quantity} - ${STATUS_PT[o.status] || o.status}`);
    const sel = new StringSelectMenuBuilder().setCustomId('mkt:o:pick').setPlaceholder('Escolha um pedido para atender')
        .addOptions(r.data.slice(0, 25).map((o) => ({ label: cut(`#${o.number} - ${o.product_name}`, 100), description: cut(STATUS_PT[o.status] || o.status, 100), value: o.id })));
    return i.editReply(view({ crumb: 'Atendimento', title: `${E('_support_emoji', 'suporte')} Atendimento`, body: lines.join('\n'), rows: [row(sel), backRow()] }));
}

async function orderView(i, id, notice) {
    const r = await api('order.messages', actorOf(i.user), { order_id: id });
    if (!r.ok) return i.editReply(errView(r.message, [backRow('mkt:orders', 'Pedidos')]));
    const o = r.data.order;
    const ROLE = { BUYER: 'Comprador', SELLER: 'Voce', ADMIN: 'Administracao', SYSTEM: 'Sistema' };
    const msgs = r.data.messages.slice(-8).map((m) => `**${ROLE[m.role] || m.role}:** ${cut(m.body, 300)}`);
    const comps = [btn(`mkt:o:reply:${id}`, 'Responder', ButtonStyle.Primary).setDisabled(['PENDING_PAYMENT', 'EXPIRED', 'CANCELLED'].includes(o.status))];
    // Só pedido pago e de serviço aceita entrega manual (a Dashboard recusa o resto).
    if (o.status === 'PAID') comps.push(btn(`mkt:o:deliver:${id}`, 'Entregar', ButtonStyle.Success));
    comps.push(btn(`mkt:o:view:${id}`, 'Atualizar'), btn('mkt:orders', 'Voltar'));
    return i.editReply(view({
        crumb: `Pedido #${o.number}`, title: `Pedido #${o.number}`,
        body: `${cut(o.productName, 100)}\nStatus: **${STATUS_PT[o.status] || o.status}**\n\n${msgs.length ? msgs.join('\n') : '_Sem mensagens ainda._'}`,
        footer: notice || '', rows: [row(...comps)],
    }));
}

/* ------------------------------------------------------------------ roteador */
/** @returns {Promise<boolean>} true se a interação era do Marketplace */
async function handle(i) {
    const id = i.customId;
    if (typeof id !== 'string' || !id.startsWith('mkt:')) return false;
    const parts = id.split(':');
    try {
        if (i.isModalSubmit()) { await onModal(i, parts, actorOf(i.user)); return true; }
        if (i.isStringSelectMenu()) { await onSelect(i, parts); return true; }
        if (i.isButton()) { await onButton(i, parts); return true; }
    } catch (e) {
        console.error('[Marketplace] erro:', e && e.message);
        try {
            const p = errView('Algo deu errado. Tente novamente.', [backRow()]);
            if (i.deferred || i.replied) await i.editReply(p); else await i.reply(p);
        } catch (x) { /* interação expirou */ }
    }
    return true;
}

async function onSelect(i, p) {
    const key = `${p[1]}:${p[2]}`;
    if (key === 's:cat') { setDraft(i.user.id, { category: i.values[0] }); await i.deferUpdate(); return newProductStep1(i); }
    if (key === 's:del') { setDraft(i.user.id, { delivery: i.values[0] }); await i.deferUpdate(); return newProductStep1(i); }
    if (key === 'p:pick') { await i.deferUpdate(); return productView(i, i.values[0]); }
    if (key === 'o:pick') { await i.deferUpdate(); return orderView(i, i.values[0]); }
}

async function onButton(i, p) {
    const [, a, b, arg] = p;
    // Botões que abrem formulário precisam responder na hora (sem defer).
    if (a === 's' && b === 'go') {
        const d = getDraft(i.user.id);
        if (!d || !d.category || !d.delivery) { await i.deferUpdate(); return newProductStep1(i); }
        return i.showModal(newProductModal(d.delivery, d.category));
    }
    if (a === 'p' && b === 'edit') {
        const r = await api('product.get', actorOf(i.user), { product_id: arg });
        if (!r.ok) return i.reply(errView(r.message));
        const pr = r.data;
        const m = new ModalBuilder().setCustomId(`mkt:m:edit:${arg}`).setTitle('Editar produto');
        const comps = [
            input('name', 'Nome do produto', TextInputStyle.Short, { min: 3, max: 80, value: pr.name }),
            input('price', 'Preco (R$)', TextInputStyle.Short, { max: 12, value: (pr.priceCents / 100).toFixed(2).replace('.', ',') }),
            input('description', 'Descricao', TextInputStyle.Paragraph, { min: 10, max: 1500, value: pr.description }),
            input('images', 'Imagens (links https, um por linha)', TextInputStyle.Paragraph, { required: false, max: 900, value: (pr.images || []).join('\n') }),
        ];
        if (pr.deliveryType !== 'AUTO_STOCK') comps.push(input('stock', 'Estoque (numero ou "ilimitado")', TextInputStyle.Short, { required: false, max: 10, value: pr.unlimitedStock ? 'ilimitado' : String(pr.stock) }));
        m.addComponents(...comps);
        return i.showModal(m);
    }
    if (a === 'p' && b === 'stock') {
        const m = new ModalBuilder().setCustomId(`mkt:m:stock:${arg}`).setTitle('Adicionar ao estoque');
        m.addComponents(input('items', 'Itens (um por linha)', TextInputStyle.Paragraph, { max: 4000, placeholder: 'email@exemplo.com:senha\noutro-item' }));
        return i.showModal(m);
    }
    if (a === 'o' && b === 'reply') {
        const m = new ModalBuilder().setCustomId(`mkt:m:reply:${arg}`).setTitle('Responder ao comprador');
        m.addComponents(input('body', 'Mensagem', TextInputStyle.Paragraph, { max: 1800 }));
        return i.showModal(m);
    }
    if (a === 'o' && b === 'deliver') {
        const m = new ModalBuilder().setCustomId(`mkt:m:deliver:${arg}`).setTitle('Entregar ao comprador');
        m.addComponents(input('content', 'O que esta sendo entregue', TextInputStyle.Paragraph, { max: 1800, placeholder: 'Acesso, link, instrucoes...' }));
        return i.showModal(m);
    }

    await i.deferUpdate();
    const actor = actorOf(i.user);
    if (p[1] === 'hub') return showHub(i);
    if (p[1] === 'new') { drafts.delete(i.user.id); return newProductStep1(i); }
    if (p[1] === 'list') return listProducts(i);
    if (p[1] === 'sales') return salesView(i);
    if (p[1] === 'orders') return ordersView(i);
    if (a === 'p' && b === 'view') return productView(i, arg);
    if (a === 'o' && b === 'view') return orderView(i, arg);
    if (a === 'p' && b === 'toggle') {
        const cur = await api('product.get', actor, { product_id: arg });
        if (!cur.ok) return i.editReply(errView(cur.message, [backRow('mkt:list', 'Meus produtos')]));
        const r = await api('product.status', actor, { product_id: arg, status: cur.data.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE' });
        return r.ok ? productView(i, arg, r.data.status === 'ACTIVE' ? 'Produto ativado.' : 'Produto pausado.') : i.editReply(errView(r.message, [backRow(`mkt:p:view:${arg}`)]));
    }
    if (a === 'p' && b === 'del') {
        return i.editReply(view({ crumb: 'Excluir', title: `${E('warn_emoji')} Excluir produto?`, body: 'Ele sai do Marketplace e os itens **nao vendidos** do estoque sao apagados. O historico de vendas continua salvo.',
            rows: [row(btn(`mkt:p:delok:${arg}`, 'Sim, excluir', ButtonStyle.Danger), btn(`mkt:p:view:${arg}`, 'Cancelar'))] }));
    }
    if (a === 'p' && b === 'delok') {
        const r = await api('product.delete', actor, { product_id: arg });
        if (!r.ok) return i.editReply(errView(r.message, [backRow('mkt:list', 'Meus produtos')]));
        return i.editReply(view({ crumb: 'Excluir', title: `${E('checker')} Produto excluido`, rows: [row(btn('mkt:list', 'Meus produtos'), btn('mkt:hub', 'Menu'))] }));
    }
    if (a === 'p' && b === 'clr') {
        return i.editReply(view({ crumb: 'Estoque', title: `${E('warn_emoji')} Limpar estoque?`, body: 'Remover **todos** os itens disponiveis deste produto? Itens ja vendidos nao sao afetados.',
            rows: [row(btn(`mkt:p:clrok:${arg}`, 'Sim, limpar', ButtonStyle.Danger), btn(`mkt:p:view:${arg}`, 'Cancelar'))] }));
    }
    if (a === 'p' && b === 'clrok') {
        const r = await api('stock.clear', actor, { product_id: arg });
        return r.ok ? productView(i, arg, `${r.data.removed} item(ns) removido(s).`) : i.editReply(errView(r.message, [backRow(`mkt:p:view:${arg}`)]));
    }
}

async function onModal(i, p, actor) {
    const [, , kind, arg1, arg2] = p;
    const f = (k) => { try { return i.fields.getTextInputValue(k); } catch (e) { return ''; } };
    // Formulário aberto a partir de uma mensagem do painel: edita a mesma mensagem (sem abrir outra).
    if (typeof i.isFromMessage === 'function' && i.isFromMessage()) await i.deferUpdate(); else await i.deferReply({ flags: [64] });

    if (kind === 'new') {
        const delivery = arg1, category = arg2;
        const body = { name: f('name'), price: f('price'), description: f('description'), category, delivery_type: delivery, images: f('images') };
        if (delivery === 'STATIC') { body.static_content = f('static_content'); body.unlimited_stock = true; }
        if (delivery === 'MANUAL') {
            const s = stockFromText(f('stock'));
            if (!s) return i.editReply(errView('Estoque invalido. Use um numero ou "ilimitado".', [backRow('mkt:new', 'Tentar de novo')]));
            if (s.unlimited) body.unlimited_stock = true; else body.stock = s.stock;
        }
        const r = await api('product.create', actor, body);
        if (!r.ok) return i.editReply(errView(r.message, [row(btn('mkt:new', 'Tentar de novo'), btn('mkt:hub', 'Menu'))]));
        let note = 'Produto criado e ja visivel no Marketplace.';
        if (delivery === 'AUTO_STOCK' && f('items').trim()) {
            const s = await api('stock.add', actor, { product_id: r.data.id, items: f('items') });
            note = s.ok ? `Produto criado com ${s.data.added} item(ns) no estoque.` : `Produto criado, mas o estoque nao foi adicionado: ${s.message}`;
        }
        drafts.delete(i.user.id);
        return productView(i, r.data.id, note);
    }
    if (kind === 'edit') {
        const body = { product_id: arg1, name: f('name'), price: f('price'), description: f('description'), images: f('images') };
        const cur = await api('product.get', actor, { product_id: arg1 });
        if (cur.ok && cur.data.deliveryType !== 'AUTO_STOCK') {
            const s = stockFromText(f('stock'));
            if (!s) return i.editReply(errView('Estoque invalido. Use um numero ou "ilimitado".', [backRow(`mkt:p:view:${arg1}`)]));
            if (s.unlimited) body.unlimited_stock = true; else { body.unlimited_stock = false; body.stock = s.stock; }
        }
        const r = await api('product.update', actor, body);
        return r.ok ? productView(i, arg1, 'Produto atualizado.') : i.editReply(errView(r.message, [backRow(`mkt:p:view:${arg1}`)]));
    }
    if (kind === 'stock') {
        const r = await api('stock.add', actor, { product_id: arg1, items: f('items') });
        if (!r.ok) return i.editReply(errView(r.message, [backRow(`mkt:p:view:${arg1}`)]));
        const extra = [r.data.duplicates ? `${r.data.duplicates} repetido(s) ignorado(s)` : '', r.data.tooLong ? `${r.data.tooLong} linha(s) longa(s) ignorada(s)` : '', r.data.truncated ? 'limite de 500 por vez' : ''].filter(Boolean).join(' · ');
        return productView(i, arg1, `${r.data.added} item(ns) adicionado(s). Estoque: ${r.data.stock}.${extra ? ' ' + extra : ''}`);
    }
    if (kind === 'reply') {
        const r = await api('order.reply', actor, { order_id: arg1, body: f('body') });
        return r.ok ? orderView(i, arg1, 'Mensagem enviada.') : i.editReply(errView(r.message, [backRow(`mkt:o:view:${arg1}`)]));
    }
    if (kind === 'deliver') {
        const r = await api('order.deliver', actor, { order_id: arg1, content: f('content') });
        return r.ok ? orderView(i, arg1, 'Entrega registrada. O comprador foi avisado.') : i.editReply(errView(r.message, [backRow(`mkt:o:view:${arg1}`)]));
    }
}

/** Entrada pelo /panel > Sistema de Vendas > Marketplace (menu de seleção do painel de vendas). */
async function openFromPanel(interaction) {
    panelUsers.set(interaction.user.id, { at: Date.now() });
    if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate().catch(() => {});
    return showHub(interaction);
}

/** Entrada pelo comando /marketplace (qualquer usuário, fora do painel administrativo). */
async function open(interaction) {
    panelUsers.delete(interaction.user.id);
    await interaction.deferReply({ flags: [64] });
    return showHub(interaction);
}

module.exports = { handle, open, openFromPanel, hubView, _test: { stockFromText, drafts, panelUsers, cut } };
