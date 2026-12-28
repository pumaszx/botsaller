// ─────────────────────────────────────────────────────────────────────────────
// CUSTOS E MARGEM
//
// /panel > Extras > Custos e Margem
//   1. Registrar compra: escolhe o produto e o campo, informa quantas unidades comprou e
//      quanto pagou (por unidade OU o total). O bot calcula o resto.
//   2. Lucro: compara o que foi investido com o que as vendas do bot já faturaram
//      (usa o mesmo registro de vendas do "Rendimentos"), com custo médio, margem,
//      % do investimento recuperado e projeção do estoque que sobrou.
//   3. Sugerir preço: a IA do bot (Groq/ChatGPT, a mesma do Sistema IA) olha como o dono
//      precifica os outros produtos e sugere um preço. Sem chave de IA, usa um cálculo
//      automático. O preço só muda no produto se o dono clicar em "Aplicar".
//   4. Histórico (com exclusão de registros) e Configurações (taxa do pagamento e margem mínima).
//
// Importante: as unidades registradas aqui NÃO entram no estoque de entrega do bot. É só controle
// de custo. O estoque que o cliente recebe continua sendo adicionado em Gerenciar Estoque.
//
// Cálculos puros (testados) ficam em Lib/CustosCalculo.js. Cliques chegam por
// Eventos/Sistema De Configuracao/custosMargem.js (ids "painelcustos" e "custo_*").
// ─────────────────────────────────────────────────────────────────────────────
const fs = require("fs");
const path = require("path");
const { JsonDatabase } = require("wio.db");
const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, MessageFlags } = require("discord.js");
const { produtos, estatisticas, EmojisHelper } = require("../DataBaseJson");
const { res } = require("../res");
const { getPermissions } = require("./PermissionsCache.js");
const { isInfinito } = require("./EstoqueInfinito");
const IA = require("./IAProvider");
const L = require("../Lib/CustosCalculo");

// ── Banco próprio (DataBaseJson/custos.json), criado sozinho se não existir ──────────────────
const DB_PATH = "./DataBaseJson/custos.json";
function abrirDb() {
    try { if (!fs.existsSync(DB_PATH)) fs.writeFileSync(DB_PATH, "{}", "utf8"); } catch {}
    return new JsonDatabase({ databasePath: DB_PATH });
}
const db = abrirDb();

// ── Constantes ───────────────────────────────────────────────────────────────
const ID_MENU_EXTRAS = "painelcustos"; // value da opção no menu "Extras"
const TITULO = "-# Painel > Extras > Custos e Margem";
const POR_PAGINA = 25;
const TTL_SESSAO = 30 * 60 * 1000;
const MAX_TEXTO = 3000; // Components V2: 4000 caracteres de texto no total por mensagem (sobra para título e rodapé)
const MAX_HISTORICO = 10;

const sessoes = new Map(); // userId -> { modo, etapa, page, prod, campo, sug, del, ts }

// ── Helpers ──────────────────────────────────────────────────────────────────
const E = (n) => { try { const v = EmojisHelper.get(n); return v && String(v).trim() ? String(v).trim() : ""; } catch { return ""; } };
const ico = (n) => (E(n) ? `${E(n)} ` : "");
const cortar = (s, n) => { s = String(s ?? ""); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const code = (s) => String(s ?? "").replace(/`/g, "'");

function emo(nome) {
    const v = E(nome);
    const m = /^<(a?):([^:>]+):(\d+)>$/.exec(v);
    if (m) return { id: m[3], name: m[2], animated: m[1] === "a" };
    if (v && !v.startsWith("<")) return { name: v };
    return undefined;
}
function botao(style, label, custom_id, emoji, extra = {}) {
    const b = { type: 2, style, label: cortar(label, 80), custom_id, ...extra };
    const e = emoji ? emo(emoji) : undefined;
    if (e) b.emoji = e;
    return b;
}
const linha = (...comps) => ({ type: 1, components: comps });
const texto = (content) => ({ type: 10, content: cortar(content, 3900) });
const sep = { type: 14 };
const voltarHome = () => botao(2, "Voltar", "custo_home", "_back_emoji");

function tela(...itens) {
    return res.main(...itens).with({ flags: [64] });
}
function aviso(msg, comBotao = true) {
    return tela(texto(TITULO), sep, texto(msg), ...(comBotao ? [sep, linha(voltarHome())] : []));
}

// editReply de mensagem Components V2: mantém só a flag V2 (a flag ephemeral já vale desde a resposta original).
const paraEdicao = (payload) => ({ ...payload, flags: [MessageFlags.IsComponentsV2] });

async function ehAdmin(userId) {
    try { const p = await getPermissions(); return Array.isArray(p) && p.includes(userId); } catch { return false; }
}

function sess(uid) {
    const agora = Date.now();
    for (const [k, v] of sessoes) if (agora - v.ts > TTL_SESSAO) sessoes.delete(k);
    let s = sessoes.get(uid);
    if (!s) { s = { modo: "compra", etapa: "produto", page: 0, ts: agora }; sessoes.set(uid, s); }
    s.ts = agora;
    return s;
}

// Responde com update (clique em botão/menu ou modal vindo de mensagem) ou reply (caso contrário).
async function mostrar(interaction, payload) {
    try {
        if (interaction.isModalSubmit?.() && !interaction.isFromMessage?.()) return await interaction.reply(payload);
        if (interaction.deferred || interaction.replied) return await interaction.editReply(paraEdicao(payload));
        return await interaction.update(payload);
    } catch (e) {
        console.error("[CustosMargem] Erro ao responder:", e.message);
        try { await interaction.reply(aviso(`${ico("negative")}Não consegui atualizar o painel. Abra de novo em **Extras > Custos e Margem**.`, false)); } catch {}
    }
}

// ── Dados ────────────────────────────────────────────────────────────────────
function getCfg() {
    const c = db.get("config") || {};
    const taxa = Number(c.taxa);
    const margemMin = Number(c.margemMin);
    return {
        taxa: Number.isFinite(taxa) && taxa >= 0 && taxa < 100 ? taxa : L.CFG_PADRAO.taxa,
        margemMin: Number.isFinite(margemMin) && margemMin >= 0 ? margemMin : L.CFG_PADRAO.margemMin,
    };
}

function listarCompras() {
    const o = db.get("compras");
    return o && typeof o === "object" ? Object.values(o).filter((c) => c && c.id) : [];
}
const chaveCampo = (prod, campo) => `${prod}\u0001${campo}`;

function comprasPorCampo() {
    const m = new Map();
    for (const c of listarCompras()) {
        const k = chaveCampo(c.produto, c.campo);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(c);
    }
    return m;
}

function vendasPorCampo() {
    const m = new Map();
    let todas = [];
    try { todas = estatisticas.fetchAll() || []; } catch { todas = []; }
    for (const e of todas) {
        const d = e && e.data;
        if (!d || d.produto === undefined || d.campo === undefined) continue;
        const k = chaveCampo(d.produto, d.campo);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push({ quantidade: d.quantidade, valor: d.valor, data: d.data });
    }
    return m;
}

function listarProdutos() {
    let todos = [];
    try { todos = produtos.fetchAll() || []; } catch { todos = []; }
    return todos
        .filter((p) => p && p.data && Array.isArray(p.data.Campos))
        .map((p) => ({ id: String(p.ID), nome: String(p.data?.Config?.name || p.ID), campos: p.data.Campos }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

const camposDe = (prodId) => {
    try { const c = produtos.get(`${prodId}.Campos`); return Array.isArray(c) ? c : null; } catch { return null; }
};
const nomeProduto = (prodId) => {
    try { return String(produtos.get(`${prodId}.Config.name`) || prodId); } catch { return String(prodId); }
};
const estoqueDe = (campo) => (isInfinito(campo) ? "∞" : String(Array.isArray(campo?.estoque) ? campo.estoque.length : 0));

// Lucro de um campo (existente ou não) a partir do que está salvo.
function lucroDoCampo(prodId, campoNome, comprasMap, vendasMap, cfg) {
    const compras = comprasMap.get(chaveCampo(prodId, campoNome));
    if (!compras || !compras.length) return null;
    const campos = camposDe(prodId);
    const campo = campos ? campos.find((c) => c.Nome === campoNome) : null;
    return L.calcularLucro({
        compras,
        vendas: vendasMap.get(chaveCampo(prodId, campoNome)) || [],
        precoAtual: campo ? Number(campo.valor) : 0,
        taxa: cfg.taxa,
        ignorarRestante: !campo,
    });
}

// ── Telas ────────────────────────────────────────────────────────────────────
function telaHome() {
    const cfg = getCfg();
    const comprasMap = comprasPorCampo();
    const vendasMap = vendasPorCampo();

    const lucros = [];
    for (const [k] of comprasMap) {
        const [prod, campo] = k.split("\u0001");
        lucros.push(lucroDoCampo(prod, campo, comprasMap, vendasMap, cfg));
    }
    const t = L.somarLucros(lucros);
    const temDados = t.campos > 0;

    const resumo = temDados
        ? `> ${ico("caixa")}**Investido em estoque:** \`${L.brl(t.investido)}\` (${t.comprado} un. em ${t.campos} campo(s))\n` +
          `> ${ico("rendimento")}**Faturado com esses itens:** \`${L.brl(t.receitaCoberta)}\` (${t.vendidas} un. vendidas)\n` +
          `> ${ico("dinheiro")}**Lucro:** \`${L.brl(t.lucro)}\`${t.margem === null ? "" : ` (margem ${L.pct(t.margem * 100)})`}\n` +
          `> ${ico("checker")}**Do investimento recuperado:** \`${L.pct(t.recuperado * 100)}\`\n` +
          `> ${ico("ranking")}**Projeção** (vendendo o que sobrou do comprado): \`${L.brl(t.projecao)}\``
        : `> Nenhuma compra registrada ainda.\n> Clique em **Registrar Compra**, escolha o produto e informe quanto pagou pelo estoque. O bot passa a mostrar o lucro conforme as vendas acontecem.`;

    return tela(
        texto(TITULO),
        sep,
        texto(`### ${ico("dinheiro")}Custos e Margem\nRegistre quanto você pagou no estoque e acompanhe o lucro. A IA sugere o preço de venda com base no seu jeito de vender.`),
        sep,
        texto(resumo),
        sep,
        texto(`-# Taxa do pagamento: ${L.pctCfg(cfg.taxa)} • Margem mínima: ${L.pctCfg(cfg.margemMin)}. O faturamento vem do mesmo registro de vendas do Rendimentos.`),
        sep,
        linha(
            botao(3, "Registrar Compra", "custo_registrar", "_add_emoji"),
            botao(2, "Lucro por Produto", "custo_lucro", "rendimento"),
            botao(1, "Sugerir Preço (IA)", "custo_preco", "robotemoji"),
        ),
        linha(
            botao(2, "Histórico", "custo_hist", "relogio"),
            botao(2, "Configurações", "custo_cfg", "_settings_emoji"),
            botao(2, "Voltar", "voltar00", "_back_emoji"),
        ),
    );
}

const TITULO_MODO = {
    compra: "Registrar compra de estoque",
    lucro: "Lucro por produto",
    preco: "Sugerir preço",
};

function paginacao(page, total) {
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    if (paginas <= 1) return null;
    return linha(
        botao(2, "Anterior", "custo_pg:-1", null, { disabled: page <= 0 }),
        botao(2, `Página ${page + 1}/${paginas}`, "custo_pg_info", null, { disabled: true }),
        botao(2, "Próxima", "custo_pg:1", null, { disabled: page >= paginas - 1 }),
    );
}

function telaPickerProduto(uid) {
    const s = sess(uid);
    const lista = listarProdutos();
    if (!lista.length) return aviso(`${ico("negative")}Você ainda não tem produtos criados. Crie um produto em **Sistema de Venda** primeiro.`);

    const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
    s.page = Math.min(Math.max(s.page, 0), paginas - 1);
    const grupo = lista.slice(s.page * POR_PAGINA, (s.page + 1) * POR_PAGINA);

    const opcoes = grupo.map((p) => ({
        label: cortar(p.nome, 100),
        description: cortar(`${p.campos.length} campo(s) • estoque ${p.campos.some(isInfinito) ? "∞" : p.campos.reduce((a, c) => a + (Array.isArray(c.estoque) ? c.estoque.length : 0), 0)}`, 100),
        value: cortar(p.id, 100),
    }));

    const pg = paginacao(s.page, lista.length);
    return tela(
        texto(`${TITULO} > ${TITULO_MODO[s.modo]}`),
        sep,
        texto(`### ${TITULO_MODO[s.modo]}\nEscolha o **produto**.`),
        linha({ type: 3, custom_id: "custo_sel_prod", placeholder: "Selecione o produto...", options: opcoes }),
        ...(pg ? [pg] : []),
        sep,
        linha(voltarHome()),
    );
}

function telaPickerCampo(uid) {
    const s = sess(uid);
    const campos = camposDe(s.prod);
    if (!campos || !campos.length) return aviso(`${ico("negative")}Esse produto não tem campos. Crie um campo (opção) com preço antes.`);

    const comprasMap = comprasPorCampo();
    const paginas = Math.max(1, Math.ceil(campos.length / POR_PAGINA));
    s.page = Math.min(Math.max(s.page, 0), paginas - 1);
    const ini = s.page * POR_PAGINA;
    const grupo = campos.slice(ini, ini + POR_PAGINA);

    const opcoes = grupo.map((c, i) => {
        const r = L.resumoCompras(comprasMap.get(chaveCampo(s.prod, c.Nome)));
        return {
            label: cortar(c.Nome, 100),
            description: cortar(`Preço ${L.brl(c.valor)} • estoque ${estoqueDe(c)} • ${r ? `custo médio ${L.brl(r.custoMedio)}` : "sem custo registrado"}`, 100),
            value: String(ini + i),
        };
    });

    const pg = paginacao(s.page, campos.length);
    return tela(
        texto(`${TITULO} > ${TITULO_MODO[s.modo]}`),
        sep,
        texto(`### ${TITULO_MODO[s.modo]}\n**Produto:** \`${code(nomeProduto(s.prod))}\`\nAgora escolha o **campo** (opção).`),
        linha({ type: 3, custom_id: "custo_sel_campo", placeholder: "Selecione o campo...", options: opcoes }),
        ...(pg ? [pg] : []),
        sep,
        linha(botao(2, "Trocar produto", "custo_trocar_prod", "_back_emoji"), voltarHome()),
    );
}

function modalCompra(prodNome, campo) {
    const campoTexto = (id, label, placeholder, obrigatorio) =>
        new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setMaxLength(20).setRequired(obrigatorio).setPlaceholder(placeholder),
        );
    return new ModalBuilder()
        .setCustomId("custo_modal_compra")
        .setTitle(cortar(`Compra: ${campo.Nome}`, 45))
        .addComponents(
            campoTexto("qtd", "Quantas unidades você comprou?", "Ex.: 50", true),
            campoTexto("unit", "Custo por unidade (R$)", "Ex.: 2 ou 2,50", false),
            campoTexto("total", "OU custo total pago (R$)", "Ex.: 100 (deixe a unidade vazia)", false),
        );
}

function telaCompraSalva(compra) {
    const campos = camposDe(compra.produto) || [];
    const campo = campos.find((c) => c.Nome === compra.campo);
    const r = L.resumoCompras(listarCompras().filter((c) => c.produto === compra.produto && c.campo === compra.campo));
    const preco = campo ? Number(campo.valor) : null;
    const cfg = getCfg();

    let analise = "";
    if (preco && r) {
        const lucroUn = preco * (1 - cfg.taxa / 100) - r.custoMedio;
        analise =
            `\n> **Preço atual de venda:** \`${L.brl(preco)}\` → lucro de \`${L.brl(lucroUn)}\` por unidade` +
            `\n> **Se vender todas as ${compra.qtd} un.:** faturamento \`${L.brl(preco * compra.qtd)}\`, lucro \`${L.brl(lucroUn * compra.qtd)}\``;
    }

    return tela(
        texto(`${TITULO} > Compra registrada`),
        sep,
        texto(
            `### ${ico("checker")}Compra registrada\n` +
            `> **Produto:** \`${code(nomeProduto(compra.produto))}\` > \`${code(compra.campo)}\`\n` +
            `> **Quantidade:** \`${compra.qtd}\` un. a \`${L.brl(compra.total / compra.qtd)}\`\n` +
            `> **Total pago:** \`${L.brl(compra.total)}\`` +
            (r && r.n > 1 ? `\n> **Custo médio do campo (${r.n} compras):** \`${L.brl(r.custoMedio)}\` • \`${r.qtd}\` un. no total` : "") +
            analise,
        ),
        sep,
        texto("-# Isto é só controle de custo: não adiciona itens ao estoque de entrega. Use **Gerenciar Estoque** do produto para isso."),
        sep,
        linha(
            botao(1, "Sugerir preço de venda", "custo_preco_ja", "robotemoji"),
            botao(2, "Registrar outra", "custo_registrar", "_add_emoji"),
        ),
        linha(botao(2, "Ver lucro do produto", "custo_lucro_ja", "rendimento"), voltarHome()),
    );
}

function linhasCampoLucro(nome, l) {
    const partes = [
        `**${code(cortar(nome, 60))}** • comprou \`${l.comprado}\` un. por \`${L.brl(l.investido)}\` (custo médio \`${L.brl(l.custoMedio)}\`)`,
        `> Vendidas: \`${l.vendidas}\` • Faturado: \`${L.brl(l.receitaCoberta)}\` • Lucro: \`${L.brl(l.lucro)}\`${l.margem === null ? "" : ` (${L.pct(l.margem * 100)})`}`,
        `> Recuperou \`${L.pct(l.recuperado * 100)}\` do investimento • Projeção do restante: \`${L.brl(l.projecao)}\``,
    ];
    if (l.semCusto > 0) partes.push(`> ${ico("negative")}\`${l.semCusto}\` un. vendidas além do que foi registrado: ficaram fora do lucro.`);
    return partes.join("\n");
}

function telaLucroProduto(uid) {
    const s = sess(uid);
    const campos = camposDe(s.prod);
    if (!campos) return aviso(`${ico("negative")}Produto não encontrado.`);

    const cfg = getCfg();
    const comprasMap = comprasPorCampo();
    const vendasMap = vendasPorCampo();

    const comLucro = [];
    const semCusto = [];
    for (const c of campos) {
        const l = lucroDoCampo(s.prod, c.Nome, comprasMap, vendasMap, cfg);
        if (l) comLucro.push({ nome: c.Nome, l }); else semCusto.push(c.Nome);
    }
    comLucro.sort((a, b) => b.l.investido - a.l.investido);

    let corpo;
    if (!comLucro.length) {
        corpo = `> Nenhum campo deste produto tem compra registrada ainda.\n> Use **Registrar compra** para começar.`;
    } else {
        const tot = L.somarLucros(comLucro.map((x) => x.l));
        const MOSTRAR = 5;
        const detalhes = comLucro.slice(0, MOSTRAR).map((x) => linhasCampoLucro(x.nome, x.l)).join("\n\n");
        const extra = comLucro.length > MOSTRAR ? `\n\n-# +${comLucro.length - MOSTRAR} campo(s) com custo não listados aqui.` : "";
        corpo =
            `> ${ico("caixa")}**Investido:** \`${L.brl(tot.investido)}\` • ${ico("rendimento")}**Faturado:** \`${L.brl(tot.receitaCoberta)}\`\n` +
            `> ${ico("dinheiro")}**Lucro do produto:** \`${L.brl(tot.lucro)}\`${tot.margem === null ? "" : ` (margem ${L.pct(tot.margem * 100)})`}\n\n` +
            detalhes + extra;
    }
    if (semCusto.length) corpo += `\n\n-# Sem custo registrado: ${cortar(semCusto.map(code).join(", "), 300)}`;
    corpo = cortar(corpo, MAX_TEXTO);

    return tela(
        texto(`${TITULO} > Lucro > ${cortar(code(nomeProduto(s.prod)), 60)}`),
        sep,
        texto(`### ${ico("rendimento")}Lucro de ${code(cortar(nomeProduto(s.prod), 60))}`),
        sep,
        texto(corpo),
        sep,
        texto(`-# Conta só vendas feitas depois da 1ª compra registrada do campo. Taxa do pagamento considerada: ${L.pctCfg(cfg.taxa)}.`),
        sep,
        linha(
            botao(3, "Registrar compra", "custo_reg_prod", "_add_emoji"),
            botao(1, "Sugerir preço", "custo_preco_prod", "robotemoji"),
        ),
        linha(botao(2, "Outro produto", "custo_lucro", null), voltarHome()),
    );
}

// ── Sugestão de preço ────────────────────────────────────────────────────────
// Perfil do vendedor = os OUTROS campos dele (preço, custo médio quando registrado e unidades vendidas).
function montarPerfil(prodId, campoNome, comprasMap, vendasMap) {
    const perfil = [];
    for (const p of listarProdutos()) {
        for (const c of p.campos) {
            if (p.id === prodId && c.Nome === campoNome) continue;
            const preco = Number(c.valor);
            if (!(preco > 0)) continue;
            const k = chaveCampo(p.id, c.Nome);
            const r = L.resumoCompras(comprasMap.get(k));
            const vendidas = (vendasMap.get(k) || []).reduce((a, v) => a + (Number(v.quantidade) || 0), 0);
            perfil.push({ nome: cortar(code(c.Nome), 60), produto: cortar(code(p.nome), 60), preco, custo: r ? L.round2(r.custoMedio) : null, vendidas });
        }
    }
    // Mais relevantes primeiro: com custo registrado, depois os mais vendidos.
    perfil.sort((a, b) => (b.custo ? 1 : 0) - (a.custo ? 1 : 0) || b.vendidas - a.vendidas);
    return perfil;
}

async function consultarIA({ prodNome, campoNome, custo, cfg, base, perfil }) {
    if (!IA.temKeyAtual()) return { falha: "A IA do bot ainda não tem API key configurada (painel **Sistema IA**)." };

    const precos = perfil.map((p) => p.preco);
    const margens = perfil.filter((p) => p.custo).map((p) => L.round2(p.preco / p.custo));
    const dados = {
        produto: prodNome,
        campo: campoNome,
        custo_unitario: L.round2(custo),
        taxa_pagamento_pct: cfg.taxa,
        preco_minimo_permitido: base.piso,
        preco_maximo_permitido: base.teto,
        preco_base_calculado: base.preco,
        resumo_do_catalogo_do_vendedor: {
            qtd_campos: perfil.length,
            preco_mediano: precos.length ? L.round2(L.mediana(precos)) : null,
            preco_minimo: precos.length ? Math.min(...precos) : null,
            preco_maximo: precos.length ? Math.max(...precos) : null,
            multiplicador_mediano_preco_sobre_custo: margens.length ? L.round2(L.mediana(margens)) : null,
        },
        outros_campos_do_vendedor: perfil.slice(0, 25),
    };

    const sistema =
        "Você ajuda donos de lojas de produtos digitais (contas, keys, assinaturas) no Discord a definir o preço de venda em reais. " +
        "Você NÃO tem acesso a preços atuais de mercado nem de concorrentes: use SOMENTE os dados enviados. " +
        "Responda APENAS com um JSON válido, sem texto fora dele.";
    const pedido =
        `Dados:\n${JSON.stringify(dados)}\n\n` +
        "Sugira o preço de venda para o campo informado. Regras:\n" +
        "- O preço deve ficar entre preco_minimo_permitido e preco_maximo_permitido.\n" +
        "- Siga o jeito de precificar do vendedor: se os produtos dele costumam ser mais baratos que o normal, fique na faixa de baixo; se costumam ser mais caros, fique na faixa de cima. Compare com preços e multiplicadores dos outros campos, principalmente os de custo parecido.\n" +
        "- Não seja exagerado nem barato demais; nunca dê prejuízo considerando a taxa do pagamento.\n" +
        '- Formato: {"preco_sugerido": número, "preco_min": número, "preco_max": número, "justificativa": "até 200 caracteres, português do Brasil, sem emoji, citando como se baseou nos outros produtos dele"}';

    try {
        const r = await IA.chat({
            messages: [{ role: "system", content: sistema }, { role: "user", content: pedido }],
            maxTokens: 600, temperature: 0.3, timeout: 45000,
        });
        const json = L.extrairJson(r?.choices?.[0]?.message?.content);
        const norm = L.normalizarRespostaIA(json, base);
        if (!norm) return { falha: "A IA devolveu uma resposta que não consegui ler." };
        return { ...norm, provedor: IA.nomeProvedor() };
    } catch (e) {
        if (e.keyInvalida) return { falha: "A API key da IA foi recusada. Atualize a chave no painel **Sistema IA**." };
        if (e.limite) return { falha: "O limite de uso da IA foi atingido. Tente de novo em alguns minutos." };
        return { falha: `Falha ao consultar a IA: ${cortar(e.message, 120)}` };
    }
}

function telaAnalisando(nome) {
    return tela(
        texto(`${TITULO} > Sugestão de preço`),
        sep,
        texto(`### ${ico("robotemoji")}Analisando...\n> Olhando como você precifica os outros produtos para sugerir o preço de \`${code(cortar(nome, 60))}\`.\n> Pode levar alguns segundos.`),
    );
}

// Calcula (IA ou automático), guarda na sessão e devolve a tela.
async function gerarSugestao(uid) {
    const s = sess(uid);
    const campos = camposDe(s.prod);
    const campo = campos ? campos.find((c) => c.Nome === s.campo) : null;
    if (!campo) return aviso(`${ico("negative")}Campo não encontrado. Ele pode ter sido renomeado ou apagado.`);

    const cfg = getCfg();
    const comprasMap = comprasPorCampo();
    const vendasMap = vendasPorCampo();
    const r = L.resumoCompras(comprasMap.get(chaveCampo(s.prod, campo.Nome)));
    if (!r) {
        return tela(
            texto(`${TITULO} > Sugestão de preço`),
            sep,
            texto(`### ${ico("negative")}Falta o custo\nPara sugerir um preço eu preciso saber **quanto você paga** em \`${code(campo.Nome)}\`. Registre a compra do estoque primeiro.`),
            sep,
            linha(botao(3, "Registrar compra", "custo_reg_campo", "_add_emoji"), voltarHome()),
        );
    }

    const custo = r.custoMedio;
    const perfil = montarPerfil(s.prod, campo.Nome, comprasMap, vendasMap);
    const base = L.sugestaoBase({ custo, taxa: cfg.taxa, margemMin: cfg.margemMin, perfil });
    const ia = await consultarIA({ prodNome: nomeProduto(s.prod), campoNome: campo.Nome, custo, cfg, base, perfil });

    const sug = ia.falha
        ? { preco: base.preco, min: L.arredondarPreco(Math.max(base.piso, base.preco * 0.9), base.piso), max: L.arredondarPreco(Math.min(base.teto, base.preco * 1.15), base.piso), justificativa: "", automatico: true }
        : ia;
    sug.motivoFalha = ia.falha || null;
    sug.origemBase = base.origem;
    sug.piso = base.piso;
    sug.equilibrio = base.equilibrio;
    sug.custo = custo;
    sug.precoAnterior = Number(campo.valor);
    sug.prod = s.prod;
    sug.campo = campo.Nome;
    s.sug = sug;

    return telaSugestao(uid);
}

function telaSugestao(uid) {
    const s = sess(uid);
    const sug = s.sug;
    if (!sug) return aviso(`${ico("negative")}Sugestão expirou. Gere de novo.`);
    const cfg = getCfg();

    const lucroUn = sug.preco * (1 - cfg.taxa / 100) - sug.custo;
    const margemPreco = sug.preco > 0 ? lucroUn / sug.preco : 0;
    const atualLucro = sug.precoAnterior * (1 - cfg.taxa / 100) - sug.custo;
    const igual = Math.abs(sug.precoAnterior - sug.preco) < 0.005;

    const fonte = sug.automatico
        ? `Cálculo automático: ${sug.origemBase}.${sug.motivoFalha ? `\n-# ${sug.motivoFalha}` : ""}`
        : `IA (${sug.provedor}) com base nos seus outros produtos.`;
    const explica = sug.justificativa ? `\n**Por quê:** ${sug.justificativa}` : "";
    const ajuste = !sug.automatico && sug.ajustado ? `\n-# O valor da IA foi ajustado para respeitar o seu piso/teto.` : "";

    const corpo =
        `> **Custo médio:** \`${L.brl(sug.custo)}\`\n` +
        `> **Preço atual:** \`${L.brl(sug.precoAnterior)}\` (lucro de \`${L.brl(atualLucro)}\` por un.)\n` +
        `> **Faixa recomendada:** \`${L.brl(sug.min)}\` a \`${L.brl(sug.max)}\`\n` +
        `> **Piso (abaixo disso o lucro fica menor que a sua margem mínima):** \`${L.brl(sug.piso)}\`\n` +
        `> **Ponto de equilíbrio:** \`${L.brl(sug.equilibrio)}\``;

    return tela(
        texto(`${TITULO} > Sugestão de preço`),
        sep,
        texto(`### ${ico("robotemoji")}${code(cortar(`${nomeProduto(sug.prod)} > ${sug.campo}`, 80))}`),
        sep,
        texto(`## Sugestão: ${L.brl(sug.preco)}\nLucro de \`${L.brl(lucroUn)}\` por unidade (${L.pct(margemPreco * 100)} do preço).${explica}${ajuste}`),
        sep,
        texto(corpo),
        sep,
        texto(`-# Fonte: ${fonte}\n-# A sugestão usa só os seus próprios preços e custos. Ela não conhece o preço dos concorrentes: confira o mercado antes de aplicar.`),
        sep,
        linha(
            botao(3, igual ? "Preço já é esse" : `Aplicar ${L.brl(sug.preco)}`, "custo_aplicar", "checker", { disabled: igual }),
            botao(2, "Recalcular", "custo_recalcular", "automatizar"),
            voltarHome(),
        ),
    );
}

async function aplicarPreco(interaction, client) {
    const s = sess(interaction.user.id);
    const sug = s.sug;
    if (!sug) return mostrar(interaction, aviso(`${ico("negative")}Sugestão expirou. Gere de novo.`));

    const campos = camposDe(sug.prod);
    const campo = campos ? campos.find((c) => c.Nome === sug.campo) : null;
    if (!campo) return mostrar(interaction, aviso(`${ico("negative")}Campo não encontrado. Ele pode ter sido renomeado ou apagado.`));

    const antes = Number(campo.valor);
    campo.valor = sug.preco;
    await produtos.set(`${sug.prod}.Campos`, campos);

    let atualizadas = null;
    try {
        const { UpdateMessageProduto } = require("./SenderMessagesOrUpdates");
        atualizadas = await UpdateMessageProduto(client, sug.prod);
    } catch (e) { console.error("[CustosMargem] Erro ao atualizar mensagens de venda:", e.message); }

    sug.precoAnterior = sug.preco;
    const nota = atualizadas && atualizadas.total
        ? `Mensagens de venda atualizadas: \`${atualizadas.atualizadas}/${atualizadas.total}\`.`
        : "Nenhuma mensagem de venda publicada para atualizar.";

    return mostrar(interaction, tela(
        texto(`${TITULO} > Preço aplicado`),
        sep,
        texto(`### ${ico("checker")}Preço atualizado\n> **Campo:** \`${code(sug.campo)}\`\n> **De:** \`${L.brl(antes)}\` **para** \`${L.brl(sug.preco)}\`\n> ${nota}`),
        sep,
        linha(botao(2, "Ver lucro do produto", "custo_lucro_ja", "rendimento"), voltarHome()),
    ));
}

// ── Histórico ────────────────────────────────────────────────────────────────
function telaHistorico() {
    const todas = listarCompras().sort((a, b) => Number(b.data) - Number(a.data));
    if (!todas.length) return aviso(`${ico("negative")}Nenhuma compra registrada ainda.`);

    const recentes = todas.slice(0, MAX_HISTORICO);
    const linhas = recentes.map((c) =>
        `<t:${Math.floor(Number(c.data) / 1000)}:d> • \`${code(cortar(c.produtoNome || nomeProduto(c.produto), 30))}\` > \`${code(cortar(c.campo, 30))}\` • ${c.qtd} un. × ${L.brl(c.total / c.qtd)} = **${L.brl(c.total)}**`,
    );
    const opcoes = recentes.map((c) => ({
        label: cortar(`${c.campo} • ${c.qtd} un. • ${L.brl(c.total)}`, 100),
        description: cortar(`${c.produtoNome || nomeProduto(c.produto)} • ${new Date(Number(c.data)).toLocaleDateString("pt-BR")}`, 100),
        value: cortar(String(c.id), 100),
    }));

    return tela(
        texto(`${TITULO} > Histórico`),
        sep,
        texto(`### ${ico("relogio")}Últimas compras registradas\n${linhas.join("\n")}${todas.length > MAX_HISTORICO ? `\n-# Mostrando as ${MAX_HISTORICO} mais recentes de ${todas.length}.` : ""}`),
        sep,
        texto("Errou um registro? Escolha abaixo para **excluir** (o lucro é recalculado)."),
        linha({ type: 3, custom_id: "custo_sel_del", placeholder: "Excluir um registro...", options: opcoes }),
        sep,
        linha(voltarHome()),
    );
}

function telaConfirmarExcluir(uid) {
    const s = sess(uid);
    const c = s.del ? (db.get("compras") || {})[s.del] : null;
    if (!c) return aviso(`${ico("negative")}Registro não encontrado (talvez já tenha sido excluído).`);
    return tela(
        texto(`${TITULO} > Excluir registro`),
        sep,
        texto(`### ${ico("negative")}Excluir esta compra?\n> **Produto:** \`${code(c.produtoNome || nomeProduto(c.produto))}\` > \`${code(c.campo)}\`\n> **Quantidade:** \`${c.qtd}\` un. • **Total:** \`${L.brl(c.total)}\`\n> **Data:** <t:${Math.floor(Number(c.data) / 1000)}:f>`),
        sep,
        linha(botao(4, "Excluir", "custo_del_ok", "_trash_emoji"), botao(2, "Cancelar", "custo_hist", null)),
    );
}

function modalConfig() {
    const cfg = getCfg();
    const campo = (id, label, valor, placeholder) =>
        new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setMaxLength(6).setRequired(true).setValue(String(valor).replace(".", ",")).setPlaceholder(placeholder),
        );
    return new ModalBuilder()
        .setCustomId("custo_modal_cfg")
        .setTitle("Configurações de custos")
        .addComponents(
            campo("taxa", "Taxa do meio de pagamento (%)", cfg.taxa, "Ex.: 0,99 (0 = ignorar)"),
            campo("margem", "Margem mínima sobre o custo (%)", cfg.margemMin, "Ex.: 20"),
        );
}

// ── Roteador de interações ───────────────────────────────────────────────────
async function HandleCustos(interaction, client) {
    const cid = interaction.customId;
    if (!cid) return false;
    const ehNosso = cid === ID_MENU_EXTRAS || cid.startsWith("custo_");
    if (!ehNosso) return false;

    const uid = interaction.user.id;
    if (!(await ehAdmin(uid))) {
        try { await interaction.reply({ ...aviso(`${ico("negative")}Você não possui permissão para usar esse painel.`, false) }); } catch {}
        return true;
    }

    // ── Botões ──
    if (interaction.isButton()) {
        if (cid === ID_MENU_EXTRAS || cid === "custo_home") { sessoes.delete(uid); await mostrar(interaction, telaHome()); return true; }

        if (cid === "custo_registrar" || cid === "custo_lucro" || cid === "custo_preco" || cid === "custo_trocar_prod") {
            const s = sess(uid);
            if (cid !== "custo_trocar_prod") s.modo = cid === "custo_registrar" ? "compra" : cid === "custo_lucro" ? "lucro" : "preco";
            s.etapa = "produto"; s.page = 0; s.prod = null; s.campo = null; s.sug = null;
            await mostrar(interaction, telaPickerProduto(uid));
            return true;
        }

        // Atalhos que já partem de um produto/campo escolhido
        if (cid === "custo_reg_prod" || cid === "custo_preco_prod") {
            const s = sess(uid);
            if (!s.prod) { await mostrar(interaction, telaPickerProduto(uid)); return true; }
            s.modo = cid === "custo_reg_prod" ? "compra" : "preco"; s.etapa = "campo"; s.page = 0; s.campo = null;
            await mostrar(interaction, telaPickerCampo(uid));
            return true;
        }
        if (cid === "custo_reg_campo") {
            const s = sess(uid);
            const campos = camposDe(s.prod);
            const campo = campos ? campos.find((c) => c.Nome === s.campo) : null;
            if (!campo) { await mostrar(interaction, telaHome()); return true; }
            s.modo = "compra";
            await interaction.showModal(modalCompra(nomeProduto(s.prod), campo));
            return true;
        }
        if (cid === "custo_lucro_ja") {
            const s = sess(uid);
            if (!s.prod) { await mostrar(interaction, telaHome()); return true; }
            s.modo = "lucro";
            await mostrar(interaction, telaLucroProduto(uid));
            return true;
        }

        if (cid === "custo_preco_ja" || cid === "custo_recalcular") {
            const s = sess(uid);
            if (!s.prod || !s.campo) { await mostrar(interaction, telaHome()); return true; }
            s.modo = "preco";
            await interaction.update(telaAnalisando(s.campo));
            const t = await gerarSugestao(uid);
            await interaction.editReply(paraEdicao(t)).catch((e) => console.error("[CustosMargem]", e.message));
            return true;
        }
        if (cid === "custo_aplicar") { await aplicarPreco(interaction, client); return true; }

        if (cid.startsWith("custo_pg:")) {
            const s = sess(uid);
            s.page += Number(cid.split(":")[1]) || 0;
            await mostrar(interaction, s.etapa === "campo" ? telaPickerCampo(uid) : telaPickerProduto(uid));
            return true;
        }
        if (cid === "custo_hist") { await mostrar(interaction, telaHistorico()); return true; }
        if (cid === "custo_del_ok") {
            const s = sess(uid);
            if (s.del) { try { await db.delete(`compras.${s.del}`); } catch (e) { console.error("[CustosMargem] Erro ao excluir:", e.message); } }
            s.del = null;
            await mostrar(interaction, listarCompras().length ? telaHistorico() : telaHome());
            return true;
        }
        if (cid === "custo_cfg") { await interaction.showModal(modalConfig()); return true; }
        return false;
    }

    // ── Menus de seleção ──
    if (interaction.isAnySelectMenu?.()) {
        const valor = interaction.values?.[0];
        const s = sess(uid);

        if (cid === "custo_sel_prod") {
            if (!camposDe(valor)) { await mostrar(interaction, aviso(`${ico("negative")}Produto não encontrado.`)); return true; }
            s.prod = valor; s.campo = null; s.sug = null; s.page = 0;
            if (s.modo === "lucro") { s.etapa = "produto"; await mostrar(interaction, telaLucroProduto(uid)); return true; }
            s.etapa = "campo";
            await mostrar(interaction, telaPickerCampo(uid));
            return true;
        }

        if (cid === "custo_sel_campo") {
            const campos = camposDe(s.prod);
            const campo = campos ? campos[Number(valor)] : null;
            if (!campo) { await mostrar(interaction, aviso(`${ico("negative")}Campo não encontrado. Comece de novo.`)); return true; }
            s.campo = campo.Nome;
            if (s.modo === "compra") { await interaction.showModal(modalCompra(nomeProduto(s.prod), campo)); return true; }
            await interaction.update(telaAnalisando(campo.Nome));
            const t = await gerarSugestao(uid);
            await interaction.editReply(paraEdicao(t)).catch((e) => console.error("[CustosMargem]", e.message));
            return true;
        }

        if (cid === "custo_sel_del") {
            s.del = valor;
            await mostrar(interaction, telaConfirmarExcluir(uid));
            return true;
        }
        return false;
    }

    // ── Modais ──
    if (interaction.isModalSubmit()) {
        const f = (id) => interaction.fields.getTextInputValue(id).trim();

        if (cid === "custo_modal_compra") {
            const s = sess(uid);
            const campos = camposDe(s.prod);
            const campo = campos ? campos.find((c) => c.Nome === s.campo) : null;
            if (!campo) { await mostrar(interaction, aviso(`${ico("negative")}Sessão expirada ou campo não existe mais. Comece de novo em **Registrar Compra**.`)); return true; }

            const calc = L.calcularCompra({ qtd: f("qtd"), custoUnit: f("unit"), custoTotal: f("total") });
            if (calc.erro) {
                await mostrar(interaction, tela(
                    texto(`${TITULO} > Registrar compra`),
                    sep,
                    texto(`${ico("negative")}${calc.erro}`),
                    sep,
                    linha(botao(1, "Tentar de novo", "custo_reg_campo", "_add_emoji"), voltarHome()),
                ));
                return true;
            }
            const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            const compra = { id, produto: s.prod, produtoNome: nomeProduto(s.prod), campo: campo.Nome, qtd: calc.qtd, total: calc.total, data: Date.now(), user: uid };
            await db.set(`compras.${id}`, compra);
            await mostrar(interaction, telaCompraSalva(compra));
            return true;
        }

        if (cid === "custo_modal_cfg") {
            const taxa = L.parsePercentual(f("taxa"), 99);
            const margem = L.parsePercentual(f("margem"), 1000);
            if (taxa === null || margem === null) {
                await mostrar(interaction, aviso(`${ico("negative")}Valores inválidos. Use números como \`0,99\` (taxa, de 0 a 99) e \`20\` (margem).`));
                return true;
            }
            await db.set("config", { taxa, margemMin: margem });
            await mostrar(interaction, telaHome());
            return true;
        }
        return false;
    }

    return false;
}

module.exports = {
    HandleCustos,
    telaHome,
    ID_MENU_EXTRAS,
};
