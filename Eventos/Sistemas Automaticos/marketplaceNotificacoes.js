'use strict';
// Avisos do Marketplace por DM (venda, entrega, mensagem, disputa). A Dashboard guarda a fila; o bot de origem do produto
// busca a cada 30 s, envia a DM e confirma. DM fechada não trava a fila: depois de 5 tentativas o aviso é descartado pela Dashboard.
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { eAuto } = require("../../Functions/EmojiAuto");
const { api, brl, dashboardOrigin, isConfigured } = require('../../Lib/Marketplace');
const { Emojis, EmojisHelper } = require('../../DataBaseJson');

// Somente emojis do bot (nada de Unicode, nada de botao sem emoji).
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
const BTN_ICON = {
    'Painel do vendedor': ['store_emoji', '_cart_emoji'], 'Ver meu produto': ['caixa', 'entrega'],
    'Abrir pedido': ['_search_emoji'], 'Responder': ['_messages_emoji'], 'Abrir': ['_rigth_emoji'],
};

const EVERY_MS = 30_000;

function build(n) {
    const o = dashboardOrigin();
    const p = n.payload || {};
    const orderUrl = p.order_id && o ? `${o}/marketplace-pedido/${p.order_id}` : null;
    const sellerUrl = o ? `${o}/marketplace-vendedor` : null;
    const e = new EmbedBuilder().setColor(0xE0301E).setFooter({ text: 'Marketplace Flux Applications' });
    let link = null, label = 'Abrir';
    switch (n.kind) {
        case 'sale':
            e.setTitle(`${E('_money_emoji', 'dinheiro')} Nova venda!`).setDescription(`**#${p.number}** — ${p.product} ×${p.quantity}\nVocê recebe **${brl(p.seller_amount_cents)}** (já sem taxas).` + (p.manual ? '\n\n' + E('warn_emoji') + ' Este produto é de **entrega manual**: use o atendimento do pedido para entregar.' : '\n\nO produto já foi entregue automaticamente. O valor fica retido até a confirmação/prazo.'));
            link = sellerUrl; label = 'Painel do vendedor'; break;
        case 'delivered':
            e.setTitle(`${E('checker')} Seu pedido foi entregue`).setDescription(`**#${p.number}** — ${p.product}\nAbra o pedido para ver o produto e confirmar o recebimento.`);
            link = orderUrl; label = 'Ver meu produto'; break;
        case 'paid_manual':
            e.setTitle(`${E('checker')} Pagamento confirmado`).setDescription(`**#${p.number}** — ${p.product}\nO vendedor foi avisado e vai entregar pelo atendimento do pedido.`);
            link = orderUrl; label = 'Abrir pedido'; break;
        case 'message':
            e.setTitle(`${E('_messages_emoji')} Nova mensagem no pedido`).setDescription(`**#${p.number}** — ${p.product}\nVocê recebeu uma mensagem de ${p.from === 'BUYER' ? 'o comprador' : p.from === 'SELLER' ? 'o vendedor' : 'a administração'}.`);
            link = orderUrl; label = 'Responder'; break;
        case 'refund_pending':
            e.setTitle(`${E('_change_emoji')} Reembolso em andamento`).setDescription(`**#${p.number}** — ${p.product}\nSeu pagamento chegou depois do prazo e o produto acabou. A administração vai estornar o Pix.`);
            link = orderUrl; break;
        case 'dispute_resolved':
            e.setTitle(`${E('sucesso', 'checker')} Disputa resolvida`).setDescription(`**#${p.number}**: decisão a favor ${p.resolution === 'REFUND_BUYER' ? 'do comprador (reembolso)' : 'do vendedor'}.`);
            link = orderUrl; break;
        default:
            return null;
    }
    const linkBtn = link ? new ButtonBuilder().setEmoji(eAuto("links")).setLabel(label).setStyle(ButtonStyle.Link).setURL(link) : null;
    if (linkBtn) { const em = emojiObj(E(...(BTN_ICON[label] || ['_rigth_emoji', '_fixe_emoji']))); if (em) linkBtn.setEmoji(em); }
    const comps = linkBtn ? [new ActionRowBuilder().addComponents(linkBtn)] : [];
    return { embeds: [e], components: comps };
}

async function tick(client) {
    const r = await api('notifications.pull', null, { limit: 20 });
    if (!r.ok || !Array.isArray(r.data) || r.data.length === 0) return;
    const done = [], failed = [];
    for (const n of r.data) {
        const payload = build(n);
        if (!payload) { done.push(n.id); continue; } // tipo desconhecido: descarta
        try {
            const user = await client.users.fetch(n.target_discord_id);
            await user.send(payload);
            done.push(n.id);
        } catch (e) {
            failed.push(n.id); // DM fechada / usuário não encontrado: conta uma tentativa
        }
    }
    await api('notifications.ack', null, { done, failed });
}

module.exports = {
    tick, // exportado para teste
    name: 'ready',
    once: true,
    run: async (client) => {
        if (!isConfigured()) return;
        let running = false;
        const loop = async () => {
            if (running) return;
            running = true;
            try { await tick(client); } catch (e) { console.error('[Marketplace] notificações:', e && e.message); } finally { running = false; }
        };
        setInterval(loop, EVERY_MS).unref?.();
        setTimeout(loop, 10_000).unref?.();
    },
};
