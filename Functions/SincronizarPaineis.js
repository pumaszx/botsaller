// Sincroniza (re-desenha) as mensagens ja postadas dos paineis do bot.
//   vendas  -> mensagens de venda de cada produto (UpdateMessageProduto)
//   tickets -> paineis de ticket novos + painel de ticket classico
//   tudo    -> vendas + tickets + mensagem de autenticacao (Auth02)
// Usado por /sincronizar e /sincronizar_all.
const { produtos, tickets } = require("../DataBaseJson");
const { UpdateMessageProduto } = require("./SenderMessagesOrUpdates");
const UI = require("./ComandosUI");

const SOMA = (a, b) => ({ total: a.total + b.total, atualizadas: a.atualizadas + b.atualizadas, falhas: a.falhas + b.falhas });
const ZERO = () => ({ total: 0, atualizadas: 0, falhas: 0 });

async function listarProdutos() {
    let todos = [];
    try { todos = await produtos.all(); } catch { todos = []; }
    return (Array.isArray(todos) ? todos : []).filter((p) => p && p.ID && p.data);
}

function nomeDoProduto(p) {
    return p?.data?.Config?.name || p?.ID || "Produto";
}

function listarPaineisTicket() {
    const paineis = tickets.get("tickets.paineis") || {};
    return Object.entries(paineis).map(([id, p]) => ({
        id, titulo: p?.titulo || id, mensagens: (p?.mensagens || []).length,
    }));
}

async function sincronizarVenda(client, produtoId) {
    const r = await UpdateMessageProduto(client, produtoId);
    return { total: r.total, atualizadas: r.atualizadas, falhas: r.falhas };
}

async function sincronizarVendas(client, aoProgredir) {
    const lista = await listarProdutos();
    let soma = ZERO();
    let produtosComMensagem = 0;
    for (let i = 0; i < lista.length; i++) {
        const p = lista[i];
        try {
            const r = await sincronizarVenda(client, p.ID);
            if (r.total > 0) produtosComMensagem++;
            soma = SOMA(soma, r);
        } catch { soma.falhas++; }
        if (aoProgredir) await aoProgredir(i + 1, lista.length, nomeDoProduto(p));
    }
    return { ...soma, itens: lista.length, itensComMensagem: produtosComMensagem };
}

async function sincronizarTicketPainel(client, painelId) {
    const { AtualizarPainelTicket } = require("./TicketAcoes");
    const r = await AtualizarPainelTicket(client, painelId);
    return { total: r.total, atualizadas: r.atualizadas, falhas: r.erros, encontrado: r.encontrado };
}

async function sincronizarTickets(client) {
    let soma = ZERO();
    const paineis = listarPaineisTicket();
    for (const p of paineis) {
        try { soma = SOMA(soma, await sincronizarTicketPainel(client, p.id)); } catch { soma.falhas++; }
    }

    // Painel de ticket classico (tickets.funcoes / tickets.messageid)
    let classicas = 0;
    try {
        const msgs = tickets.get("tickets.messageid") || [];
        const funcoes = tickets.get("tickets.funcoes") || {};
        if (msgs.length && Object.keys(funcoes).length) {
            const { Checkarmensagensticket } = require("./CreateMensagemTicket");
            await Checkarmensagensticket(client);
            classicas = msgs.length;
        }
    } catch (e) { soma.falhas++; console.error("[Sincronizar] Painel de ticket classico:", e.message); }

    return { ...soma, itens: paineis.length, classicas };
}

async function sincronizarAutenticacao(client, guild) {
    try {
        const Auth = require("./Auth02Mensagem");
        if (!guild) return { atualizadas: 0, falhas: 0, total: 0 };
        const r = await Auth.atualizarEnviadas(client, guild);
        if (r.erro) return { atualizadas: 0, falhas: 0, total: 0, motivo: r.erro };
        const falhas = (r.falhas || 0) + (r.reenviar || 0);
        return { atualizadas: r.atualizadas || 0, falhas, total: (r.atualizadas || 0) + falhas };
    } catch (e) {
        return { atualizadas: 0, falhas: 1, total: 1 };
    }
}

// ───────────── visual ─────────────
const E = {
    sync: () => UI.emojiTexto("atualizacoes"),
    ok: () => UI.emojiTexto("checker"),
    erro: () => UI.emojiTexto("negative"),
    loja: () => UI.emojiTexto("loja"),
    ticket: () => UI.emojiTexto("ticketpanel"),
    bot: () => UI.emojiTexto("automatizar"),
    relogio: () => UI.emojiTexto("clock_emoji"),
};

function barra(feito, total, tamanho = 12) {
    const cheio = total > 0 ? Math.round((feito / total) * tamanho) : 0;
    return "▰".repeat(cheio) + "▱".repeat(Math.max(0, tamanho - cheio));
}

function cartaoProgresso(titulo, feito, total, atual) {
    return UI.mensagem(UI.COR.info, [
        UI.texto(`### ${E.sync() ? `${E.sync()} ` : ""}${titulo}`),
        UI.divisor(true, 1),
        UI.texto(`${barra(feito, total)}  **${feito}/${total}**${atual ? `\n-# Agora: ${UI.cortar(atual, 60)}` : ""}`),
    ]);
}

function linhaResultado(emoji, rotulo, r, extra) {
    const falhou = r.falhas > 0;
    const detalhe = r.total === 0
        ? "nenhuma mensagem postada"
        : `**${r.atualizadas}** atualizada(s)${falhou ? ` • **${r.falhas}** com erro` : ""}`;
    return `${emoji} **${rotulo}:** ${detalhe}${extra ? ` ${extra}` : ""}`;
}

function cartaoResultado({ titulo, linhas, rodape, cor }) {
    const agora = Math.floor(Date.now() / 1000);
    return UI.mensagem(cor, [
        UI.texto(`### ${E.sync() ? `${E.sync()} ` : ""}${titulo}`),
        UI.divisor(true, 1),
        UI.texto(linhas.map((l) => `> ${l}`).join("\n")),
        UI.divisor(false, 1),
        UI.texto(`-# ${rodape ? `${rodape} • ` : ""}${E.relogio()} <t:${agora}:R>`),
    ]);
}

module.exports = {
    listarProdutos, nomeDoProduto, listarPaineisTicket,
    sincronizarVenda, sincronizarVendas, sincronizarTicketPainel, sincronizarTickets, sincronizarAutenticacao,
    cartaoProgresso, cartaoResultado, linhaResultado, E,
};
