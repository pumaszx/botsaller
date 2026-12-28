// Lógica pura do "Custos e Margem" (sem Discord, sem banco): custo médio, lucro por campo,
// preço sugerido e leitura da resposta da IA. Fica separado de Functions/CustosMargem.js
// para poder ser testado sozinho (tests/custos-calculo.test.js).

const PRECO_MAX = 100000;
const QTD_MAX = 1000000;

const CFG_PADRAO = { taxa: 0, margemMin: 20 }; // taxa do meio de pagamento (%) e margem mínima sobre o custo (%)

const round2 = (n) => Math.round(Number(n) * 100) / 100;

// "R$ 2,50" | "1.234,56" | "2.5" | 2.5 -> número com 2 casas, ou null
function parseDinheiro(v) {
    let n;
    if (typeof v === "number") n = v;
    else {
        let s = String(v ?? "").replace(/R\$|\s/gi, "");
        if (!s) return null;
        if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
        else if (s.includes(",")) s = s.replace(",", ".");
        else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
        if (!/^\d+(\.\d+)?$/.test(s)) return null;
        n = Number(s);
    }
    if (!Number.isFinite(n) || n <= 0 || n > PRECO_MAX) return null;
    return round2(n);
}

// "50" -> 50 (inteiro 1..QTD_MAX), senão null
function parseQuantidade(v) {
    const s = String(v ?? "").replace(/\s/g, "");
    if (!/^\d+$/.test(s)) return null;
    const n = Number(s);
    return n >= 1 && n <= QTD_MAX ? n : null;
}

// "3", "3,5", "3%" -> número entre 0 e max, ou null
function parsePercentual(v, max = 99) {
    const s = String(v ?? "").replace(/%|\s/g, "").replace(",", ".");
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const n = Number(s);
    return n >= 0 && n <= max ? round2(n) : null;
}

const brl = (n) => `R$ ${Number(n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (n) => `${Number(n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
// Para taxas/margens digitadas pelo dono (0,99% não pode virar 1,0%).
const pctCfg = (n) => `${Number(n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%`;

// Compra: informe o custo por unidade OU o total (o outro é calculado).
function calcularCompra({ qtd, custoUnit, custoTotal }) {
    const q = parseQuantidade(qtd);
    if (!q) return { erro: "Quantidade inválida. Use um número inteiro, ex.: `50`." };
    const u = custoUnit === undefined || custoUnit === null || String(custoUnit).trim() === "" ? null : parseDinheiro(custoUnit);
    const t = custoTotal === undefined || custoTotal === null || String(custoTotal).trim() === "" ? null : parseDinheiro(custoTotal);
    if (String(custoUnit ?? "").trim() !== "" && u === null) return { erro: "Custo por unidade inválido. Use algo como `2` ou `2,50`." };
    if (String(custoTotal ?? "").trim() !== "" && t === null) return { erro: "Custo total inválido. Use algo como `100` ou `100,00`." };
    if (u === null && t === null) return { erro: "Informe o **custo por unidade** ou o **custo total**." };
    const unit = u !== null ? u : t / q;
    const total = u !== null ? round2(u * q) : t;
    // Só aceita se o custo por unidade não zerar ao arredondar (ex.: R$ 0,001 por unidade).
    if (!(unit > 0)) return { erro: "O custo por unidade ficou zerado. Confira os valores." };
    return { qtd: q, custoUnit: round2(unit), custoUnitExato: unit, total: round2(total) };
}

// Agrupa as compras de um campo. Custo médio ponderado (total investido / unidades compradas).
function resumoCompras(compras) {
    const lista = (compras || []).filter((c) => c && Number(c.qtd) > 0 && Number(c.total) > 0);
    if (!lista.length) return null;
    const qtd = lista.reduce((s, c) => s + Number(c.qtd), 0);
    const investido = lista.reduce((s, c) => s + Number(c.total), 0);
    const primeira = Math.min(...lista.map((c) => Number(c.data) || Date.now()));
    return { qtd, investido: round2(investido), custoMedio: investido / qtd, primeira, n: lista.length };
}

// Lucro de um campo. `vendas` = [{ quantidade, valor, data }] já filtradas para o produto/campo.
// Só entram vendas feitas desde a primeira compra registrada; unidades vendidas além do que foi
// comprado não têm custo conhecido, então ficam de fora do lucro (e são avisadas).
function calcularLucro({ compras, vendas, precoAtual, taxa = 0, ignorarRestante = false }) {
    const r = resumoCompras(compras);
    if (!r) return null;
    const t = Math.min(Math.max(Number(taxa) || 0, 0), 99) / 100;

    const vs = (vendas || []).filter((v) => Number(v.data) >= r.primeira);
    const vendidas = vs.reduce((s, v) => s + (Number(v.quantidade) || 0), 0);
    const receita = vs.reduce((s, v) => s + (Number(v.valor) || 0), 0);

    const cobertas = Math.min(vendidas, r.qtd);
    const fracao = vendidas > 0 ? cobertas / vendidas : 0;
    const receitaCoberta = receita * fracao;
    const taxaValor = receitaCoberta * t;
    const custoVendido = cobertas * r.custoMedio;
    const lucro = receitaCoberta - taxaValor - custoVendido;

    // Comprado e ainda não vendido. Se o campo/produto não existe mais, não há o que projetar.
    const restantes = ignorarRestante ? 0 : Math.max(0, r.qtd - vendidas);
    const preco = Number(precoAtual) || 0;
    const lucroPorUnidade = preco * (1 - t) - r.custoMedio;
    const projecao = lucro + restantes * lucroPorUnidade;

    return {
        comprado: r.qtd,
        investido: r.investido,
        custoMedio: r.custoMedio,
        compras: r.n,
        primeira: r.primeira,
        vendidas,
        semCusto: Math.max(0, vendidas - r.qtd),
        receita: round2(receita),
        receitaCoberta: round2(receitaCoberta),
        taxaValor: round2(taxaValor),
        custoVendido: round2(custoVendido),
        lucro: round2(lucro),
        margem: receitaCoberta > 0 ? lucro / receitaCoberta : null,
        recuperado: r.investido > 0 ? (receitaCoberta - taxaValor) / r.investido : 0,
        restantes,
        lucroPorUnidade: round2(lucroPorUnidade),
        projecao: round2(projecao),
    };
}

function somarLucros(lista) {
    const ok = (lista || []).filter(Boolean);
    const s = (k) => ok.reduce((a, x) => a + (Number(x[k]) || 0), 0);
    const receitaCoberta = s("receitaCoberta");
    const lucro = s("lucro");
    const investido = s("investido");
    return {
        campos: ok.length,
        investido: round2(investido),
        receita: round2(s("receita")),
        receitaCoberta: round2(receitaCoberta),
        taxaValor: round2(s("taxaValor")),
        custoVendido: round2(s("custoVendido")),
        lucro: round2(lucro),
        margem: receitaCoberta > 0 ? lucro / receitaCoberta : null,
        vendidas: s("vendidas"),
        comprado: s("comprado"),
        projecao: round2(s("projecao")),
        recuperado: investido > 0 ? (receitaCoberta - s("taxaValor")) / investido : 0,
    };
}

// ── Preço sugerido ───────────────────────────────────────────────────────────

function mediana(arr) {
    const a = arr.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
    if (!a.length) return null;
    const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// Sem nenhum histórico do vendedor, usa uma margem padrão por faixa de custo.
// (É só um ponto de partida, não um preço de mercado.)
function markupPadrao(custo) {
    if (custo < 3) return 3.0;
    if (custo < 10) return 2.5;
    if (custo < 30) return 2.0;
    if (custo < 100) return 1.7;
    return 1.4;
}

// Piso = ponto de equilíbrio (já com a taxa do pagamento) + margem mínima.
function limitesDePreco({ custo, taxa = 0, margemMin = CFG_PADRAO.margemMin, markupBase }) {
    const t = Math.min(Math.max(Number(taxa) || 0, 0), 99) / 100;
    const equilibrio = custo / (1 - t);
    const piso = equilibrio * (1 + Math.max(Number(margemMin) || 0, 0) / 100);
    const teto = Math.max(piso * 1.5, custo * markupBase * 1.6);
    return { equilibrio: round2(equilibrio), piso: round2(piso), teto: round2(teto) };
}

// Arredonda para um preço "de vitrine": R$ 0,10 abaixo de 20 e R$ 0,50 acima.
function arredondarPreco(p, piso = 0) {
    const passo = p < 20 ? 0.1 : 0.5;
    let r = Math.round(p / passo) * passo;
    if (r < piso) r = Math.ceil(piso / passo) * passo; // nunca abaixo do piso
    return round2(r);
}

function limitar(p, piso, teto) {
    return Math.min(Math.max(p, piso), teto);
}

// perfil = [{ nome, preco, custo|null, vendidas }] dos OUTROS campos do vendedor.
// A base usa a margem dos 3 campos com custo registrado mais parecido (em escala) com este.
function sugestaoBase({ custo, taxa = 0, margemMin = CFG_PADRAO.margemMin, perfil = [] }) {
    const comCusto = perfil
        .filter((p) => p.custo > 0 && p.preco > 0)
        .map((p) => ({ ...p, markup: p.preco / p.custo, dist: Math.abs(Math.log(p.custo / custo)) }))
        .sort((a, b) => a.dist - b.dist)
        .slice(0, 3);

    let markupBase;
    let origem;
    if (comCusto.length) {
        markupBase = mediana(comCusto.map((p) => p.markup));
        origem = comCusto.length === 1 ? "margem de 1 produto seu com custo registrado" : `mediana da margem de ${comCusto.length} produtos seus com custo registrado`;
    } else {
        markupBase = markupPadrao(custo);
        origem = "margem padrão por faixa de custo, porque você ainda não tem outros produtos com custo registrado";
    }
    // Margem histórica abaixo do piso (ex.: promoção antiga) não pode puxar a sugestão para o prejuízo.
    const lim = limitesDePreco({ custo, taxa, margemMin, markupBase });
    const bruto = custo * markupBase;
    const preco = arredondarPreco(limitar(bruto, lim.piso, lim.teto), lim.piso);
    return { preco, markupBase, origem, ...lim, baseadoEm: comCusto.map((p) => p.nome) };
}

// Aplica os limites à resposta da IA. Se vier inválida, devolve null (quem chamou usa a base).
function normalizarRespostaIA(json, { piso, teto }) {
    if (!json || typeof json !== "object") return null;
    const num = (v) => { const n = parseDinheiro(v); return n === null ? null : n; };
    const sug = num(json.preco_sugerido ?? json.preco ?? json.sugerido);
    if (sug === null) return null;
    const preco = arredondarPreco(limitar(sug, piso, teto), piso);
    const foraDosLimites = sug < piso || sug > teto; // arredondar para R$ 0,10 não conta como ajuste
    let min = num(json.preco_min ?? json.minimo);
    let max = num(json.preco_max ?? json.maximo);
    min = min === null ? Math.max(piso, preco * 0.9) : limitar(min, piso, preco);
    max = max === null ? Math.min(teto, preco * 1.15) : limitar(max, preco, teto);
    const just = String(json.justificativa ?? json.motivo ?? "")
        .replace(/<a?:\w+:\d+>/g, "")
        .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 300);
    return { preco, min: round2(min), max: round2(max), justificativa: just, ajustado: foraDosLimites };
}

function extrairJson(texto) {
    let s = String(texto ?? "");
    s = s.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```(?:json)?/gi, "").trim();
    const a = s.indexOf("{");
    const b = s.lastIndexOf("}");
    if (a === -1 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

module.exports = {
    PRECO_MAX, QTD_MAX, CFG_PADRAO,
    round2, brl, pct, pctCfg,
    parseDinheiro, parseQuantidade, parsePercentual,
    calcularCompra, resumoCompras, calcularLucro, somarLucros,
    mediana, markupPadrao, limitesDePreco, arredondarPreco, sugestaoBase, normalizarRespostaIA, extrairJson,
};
