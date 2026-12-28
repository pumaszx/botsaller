// Calculos do painel de Rendimentos (sem Discord e sem banco, para poder ser testado sozinho).
// Entrada: registros do banco "estatisticas": { valor, quantidade, data (ms), produto, campo, userid }.
// Os dias seguem o horario de Brasilia (UTC-3, sem horario de verao).

const FUSO_MS = -3 * 3600 * 1000;
const DIA_MS = 24 * 3600 * 1000;

const PERIODOS = {
    hoje: { label: "Hoje", dias: 1 },
    "7d": { label: "Últimos 7 dias", dias: 7 },
    "30d": { label: "Últimos 30 dias", dias: 30 },
    total: { label: "Total", dias: null },
};

const brl = (n) => `R$ ${Number(n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Ignora registros quebrados em vez de derrubar a tela inteira.
function limpar(lista) {
    const out = [];
    for (const r of Array.isArray(lista) ? lista : []) {
        const d = r && typeof r === "object" ? r : null;
        if (!d) continue;
        const valor = Number(d.valor);
        const data = Number(d.data);
        if (!Number.isFinite(valor) || valor < 0 || !Number.isFinite(data) || data <= 0) continue;
        const q = Number(d.quantidade);
        out.push({
            valor,
            data,
            quantidade: Number.isFinite(q) && q > 0 ? q : 1,
            produto: String(d.produto ?? "Sem nome").slice(0, 80) || "Sem nome",
            userid: d.userid ? String(d.userid) : null,
        });
    }
    return out;
}

// Meia-noite (Brasilia) do dia de "ts", em ms UTC.
function inicioDoDia(ts) {
    return Math.floor((ts + FUSO_MS) / DIA_MS) * DIA_MS - FUSO_MS;
}

// { inicio, fim } do periodo (fim = agora). null para "total".
function janela(periodo, agora = Date.now()) {
    const p = PERIODOS[periodo];
    if (!p || p.dias === null) return null;
    return { inicio: inicioDoDia(agora) - (p.dias - 1) * DIA_MS, fim: agora };
}

function janelaAnterior(periodo, agora = Date.now()) {
    const j = janela(periodo, agora);
    if (!j) return null;
    const dias = PERIODOS[periodo].dias;
    return { inicio: j.inicio - dias * DIA_MS, fim: j.inicio - 1 };
}

const dentro = (regs, j) => (j ? regs.filter((r) => r.data >= j.inicio && r.data <= j.fim) : regs);

function filtrar(regs, periodo, agora = Date.now()) {
    return dentro(regs, janela(periodo, agora));
}

function resumo(regs) {
    const receita = regs.reduce((a, r) => a + r.valor, 0);
    const itens = regs.reduce((a, r) => a + r.quantidade, 0);
    const clientes = new Set(regs.map((r) => r.userid).filter(Boolean)).size;
    return {
        receita: Math.round(receita * 100) / 100,
        pedidos: regs.length,
        itens,
        clientes,
        ticketMedio: regs.length ? Math.round((receita / regs.length) * 100) / 100 : 0,
    };
}

// { pct, texto } comparando com o periodo anterior. pct = null quando nao ha base de comparacao.
function variacao(atual, anterior) {
    if (anterior === null || anterior === undefined) return { pct: null, texto: "sem comparação" };
    if (!anterior) return atual > 0 ? { pct: null, texto: "novo (sem vendas antes)" } : { pct: 0, texto: "0%" };
    const pct = Math.round(((atual - anterior) / anterior) * 1000) / 10;
    return { pct, texto: `${pct > 0 ? "+" : ""}${pct.toLocaleString("pt-BR")}%` };
}

const dd = (ts) => {
    const d = new Date(ts + FUSO_MS);
    return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const hh = (h) => `${String(h).padStart(2, "0")}h`;

// Serie para o grafico: hoje = blocos de 3h; 7d = por dia; 30d = 5 blocos de 6 dias; total = ate 6 meses.
function serie(regs, periodo, agora = Date.now()) {
    const base = [];
    if (periodo === "hoje") {
        const ini = inicioDoDia(agora);
        for (let b = 0; b < 8; b++) base.push({ label: `${hh(b * 3)}-${hh(b * 3 + 3)}`, de: ini + b * 3 * 3600000, ate: ini + (b + 1) * 3 * 3600000 - 1, total: 0 });
    } else if (periodo === "7d" || periodo === "30d") {
        const j = janela(periodo, agora);
        const passo = periodo === "7d" ? 1 : 6;
        const n = periodo === "7d" ? 7 : 5;
        for (let b = 0; b < n; b++) {
            const de = j.inicio + b * passo * DIA_MS;
            const ate = de + passo * DIA_MS - 1;
            base.push({ label: passo === 1 ? dd(de) : `${dd(de)}-${dd(ate)}`, de, ate, total: 0 });
        }
    } else {
        const ref = new Date(agora + FUSO_MS);
        for (let m = 5; m >= 0; m--) {
            const ini = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() - m, 1) - FUSO_MS;
            const fim = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() - m + 1, 1) - FUSO_MS - 1;
            const d = new Date(ini + FUSO_MS);
            base.push({ label: `${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`, de: ini, ate: fim, total: 0 });
        }
    }
    for (const r of regs) {
        const b = base.find((x) => r.data >= x.de && r.data <= x.ate);
        if (b) b.total += r.valor;
    }
    return base.map((b) => ({ label: b.label, total: Math.round(b.total * 100) / 100 }));
}

function topProdutos(regs, n = 5) {
    const mapa = new Map();
    for (const r of regs) {
        const m = mapa.get(r.produto) || { produto: r.produto, receita: 0, pedidos: 0, itens: 0 };
        m.receita += r.valor; m.pedidos += 1; m.itens += r.quantidade;
        mapa.set(r.produto, m);
    }
    return [...mapa.values()]
        .map((m) => ({ ...m, receita: Math.round(m.receita * 100) / 100 }))
        .sort((a, b) => b.receita - a.receita || b.pedidos - a.pedidos)
        .slice(0, n);
}

function barra(valor, max, largura = 12) {
    if (!max || valor <= 0) return "░".repeat(largura);
    const cheio = Math.max(1, Math.round((valor / max) * largura));
    return "█".repeat(cheio) + "░".repeat(largura - cheio);
}

// Grafico em texto (bloco de codigo) para a serie.
function graficoTexto(linhas, largura = 12) {
    if (!linhas.length) return "";
    const max = Math.max(...linhas.map((l) => l.total));
    const w = Math.max(...linhas.map((l) => l.label.length));
    return linhas.map((l) => `${l.label.padEnd(w)} ${barra(l.total, max, largura)} ${brl(l.total)}`).join("\n");
}

function graficoProdutos(top, largura = 10) {
    if (!top.length) return "";
    const max = Math.max(...top.map((t) => t.receita));
    return top.map((t, i) => `${i + 1}. ${t.produto.slice(0, 22).padEnd(22)} ${barra(t.receita, max, largura)} ${brl(t.receita)}`).join("\n");
}

// Tudo que a tela precisa, calculado de uma vez.
function calcular(lista, periodo, agora = Date.now()) {
    const todos = limpar(lista);
    const atualRegs = filtrar(todos, periodo, agora);
    const atual = resumo(atualRegs);
    const ja = janelaAnterior(periodo, agora);
    const anterior = ja ? resumo(dentro(todos, ja)) : null;
    return {
        periodo,
        label: (PERIODOS[periodo] || PERIODOS.total).label,
        vazio: atualRegs.length === 0,
        totalRegistros: todos.length,
        atual,
        anterior,
        varReceita: variacao(atual.receita, anterior ? anterior.receita : null),
        varPedidos: variacao(atual.pedidos, anterior ? anterior.pedidos : null),
        serie: serie(atualRegs, periodo, agora),
        top: topProdutos(atualRegs, 5),
    };
}

module.exports = { PERIODOS, brl, limpar, inicioDoDia, janela, janelaAnterior, filtrar, resumo, variacao, serie, topProdutos, barra, graficoTexto, graficoProdutos, calcular };
