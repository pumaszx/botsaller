// ─────────────────────────────────────────────────────────────────────────────
// EXCLUIR PRODUTOS EM MASSA
//
// Caminho: /panel > Sistema de Venda > menu "Excluir Produtos em Massa".
//   1. Lista os produtos (25 por pagina). O menu marca varios de uma vez e a selecao
//      continua guardada ao trocar de pagina.
//   2. "Selecionar todos" marca todos os produtos de todas as paginas; "Limpar" desmarca.
//   3. "Excluir selecionados" abre uma tela de confirmacao com os nomes. So exclui depois de confirmar.
//
// A exclusao e a mesma do botao "Apagar" de cada produto: produtos.delete(<id>) remove o produto
// inteiro (campos, estoque e cupons ficam dentro dele).
//
// Todos os cliques chegam por Eventos/Sistema De Configuracao/painel.js (prefixo "pdm:").
// ─────────────────────────────────────────────────────────────────────────────
const { produtos, EmojisHelper: Emojis } = require("../DataBaseJson");
const { eAuto } = require("./EmojiAuto");
const { res } = require("../res");
const { getPermissions } = require("./PermissionsCache.js");

const POR_PAGINA = 25;
const sessoes = new Map(); // userId -> { sel: Set<idProduto>, page: number }

const e = (nome) => { try { return Emojis.get(nome) || ""; } catch { return ""; } };
const cortar = (s, n) => { s = String(s ?? ""); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const code = (s) => String(s ?? "").replace(/`/g, "'");

function sessao(userId) {
    let s = sessoes.get(userId);
    if (!s) { s = { sel: new Set(), page: 0 }; sessoes.set(userId, s); }
    return s;
}

function listaProdutos() {
    let todos = [];
    try { todos = produtos.fetchAll() || []; } catch { todos = []; }
    return todos.map((p) => ({
        id: String(p.ID),
        nome: String(p.data?.Config?.name || p.ID),
        desc: String(p.data?.Config?.desc || "").trim(),
    }));
}

function botaoVoltar(id, label = "Voltar") {
    const b = { type: 2, style: 2, label, custom_id: id };
    const em = e("_back_emoji");
    const m = /^<(a?):([^:>]+):(\d+)>$/.exec(em);
    if (m) b.emoji = { id: m[3], name: m[2], animated: m[1] === "a" };
    return b;
}

function aviso(texto) {
    return res.main(
        { type: 10, content: `-# Painel > Sistema de Vendas > Excluir Produtos em Massa` },
        { type: 14 },
        { type: 10, content: texto }
    ).with({ components: [{ type: 1, components: [botaoVoltar("pdm:list")] }], flags: [64] });
}

// ───────────────────────────── telas ─────────────────────────────

function telaLista(userId) {
    const s = sessao(userId);
    const lista = listaProdutos();
    const ids = new Set(lista.map((p) => p.id));
    for (const id of [...s.sel]) if (!ids.has(id)) s.sel.delete(id); // limpa ids que nao existem mais

    if (lista.length === 0) {
        return res.main(
            { type: 10, content: `-# Painel > Sistema de Vendas > Excluir Produtos em Massa` },
            { type: 14 },
            { type: 10, content: `${e("negative")} Nenhum produto cadastrado ainda.` }
        ).with({ components: [{ type: 1, components: [botaoVoltar("pdm:back")] }], flags: [64] });
    }

    const totalPages = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
    if (s.page >= totalPages) s.page = totalPages - 1;
    if (s.page < 0) s.page = 0;
    const grupo = lista.slice(s.page * POR_PAGINA, (s.page + 1) * POR_PAGINA);

    const opcoes = grupo.map((p) => ({
        label: cortar(p.nome, 100) || "—",
        description: cortar(p.desc || "Sem descricao", 100),
        value: p.id,
        ...(s.sel.has(p.id) ? { default: true } : {}),
    }));

    const nSel = s.sel.size;
    const botoesPagina = [
        { emoji: eAuto("_left_emoji"), type: 2, style: 2, custom_id: "pdm:prev", label: "Anterior", disabled: s.page === 0 },
        { emoji: eAuto("hashtag"), type: 2, style: 2, custom_id: "pdm:noop", label: `${s.page + 1}/${totalPages}`, disabled: true },
        { emoji: eAuto("_rigth_emoji"), type: 2, style: 2, custom_id: "pdm:next", label: "Proxima", disabled: s.page >= totalPages - 1 },
    ];
    const botoesAcao = [
        { emoji: eAuto("_confirm_emoji"), type: 2, style: 2, custom_id: "pdm:all", label: `Selecionar todos (${lista.length})` },
        { emoji: eAuto("_clean_emoji"), type: 2, style: 2, custom_id: "pdm:clear", label: "Limpar selecao", disabled: nSel === 0 },
        { emoji: eAuto("_trash_emoji"), type: 2, style: 2, custom_id: "pdm:ask", label: `Excluir selecionados (${nSel})`, disabled: nSel === 0 },
    ];

    return res.main(
        { type: 10, content: `-# Painel > Sistema de Vendas > Excluir Produtos em Massa` },
        { type: 14 },
        { type: 10, content: `**Excluir Produtos em Massa**\nMarque no menu os produtos que deseja excluir e clique em **Excluir selecionados**. A selecao continua guardada ao trocar de pagina.` },
        { type: 14 },
        { type: 10, content: `> **Produtos cadastrados:** \`${lista.length}\`\n> **Selecionados:** \`${nSel}\`` },
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: "pdm:sel",
                placeholder: `Marque os produtos desta pagina (Pagina ${s.page + 1}/${totalPages})`,
                min_values: 0,
                max_values: opcoes.length,
                options: opcoes,
            }],
        },
        { type: 1, components: botoesPagina },
        { type: 1, components: botoesAcao }
    ).with({ components: [{ type: 1, components: [botaoVoltar("pdm:back")] }], flags: [64] });
}

function telaConfirmar(userId) {
    const s = sessao(userId);
    const lista = listaProdutos();
    const porId = new Map(lista.map((p) => [p.id, p]));
    const alvo = [...s.sel].filter((id) => porId.has(id));
    if (alvo.length === 0) return telaLista(userId);

    const MAX_NOMES = 20;
    const nomes = alvo.slice(0, MAX_NOMES).map((id) => `> • \`${cortar(code(porId.get(id).nome), 60)}\``).join("\n");
    const resto = alvo.length > MAX_NOMES ? `\n> … e mais \`${alvo.length - MAX_NOMES}\` produto(s)` : "";

    return res.main(
        { type: 10, content: `-# Painel > Sistema de Vendas > Excluir Produtos em Massa > Confirmar` },
        { type: 14 },
        { type: 10, content: `${e("negative")} **Confirmar exclusao de ${alvo.length} produto(s)**\nEsta acao **nao pode ser desfeita**. Cada produto e removido por inteiro, com seus campos, estoque e cupons.` },
        { type: 14 },
        { type: 10, content: `${nomes}${resto}` },
        {
            type: 1,
            components: [
                { emoji: eAuto("_trash_emoji"), type: 2, style: 2, custom_id: "pdm:do", label: `Sim, excluir ${alvo.length}` },
                { emoji: eAuto("erro"), type: 2, style: 2, custom_id: "pdm:cancel", label: "Cancelar" },
            ],
        }
    ).with({ components: [], flags: [64] });
}

// ───────────────────────────── entrada pelo menu do painel ─────────────────────────────

async function temPermissao(client, interaction) {
    try {
        const perm = await getPermissions(client.user.id);
        return perm !== null && perm.includes(interaction.user.id);
    } catch { return false; }
}

async function abrir(interaction, client) {
    if (!(await temPermissao(client, interaction))) {
        return interaction.reply({ content: `${e("negative")} Voce nao possui permissao para usar esta opcao.`, flags: [64] });
    }
    const s = sessao(interaction.user.id);
    s.sel.clear(); s.page = 0;
    return interaction.update(telaLista(interaction.user.id));
}

// ───────────────────────────── cliques (prefixo "pdm:") ─────────────────────────────

async function handle(interaction, client) {
    if (!(await temPermissao(client, interaction))) {
        return interaction.reply({ content: `${e("negative")} Voce nao possui permissao para usar esta opcao.`, flags: [64] });
    }
    const id = interaction.customId;
    const userId = interaction.user.id;
    const s = sessao(userId);

    if (id === "pdm:noop") return interaction.deferUpdate().catch(() => {});

    if (id === "pdm:back") {
        sessoes.delete(userId);
        const { Gerenciar2 } = require("./Painel");
        return Gerenciar2(interaction, client);
    }

    if (id === "pdm:list" || id === "pdm:cancel") return interaction.update(telaLista(userId));

    if (id === "pdm:prev") { s.page = Math.max(0, s.page - 1); return interaction.update(telaLista(userId)); }
    if (id === "pdm:next") { s.page += 1; return interaction.update(telaLista(userId)); }

    if (id === "pdm:all") {
        s.sel = new Set(listaProdutos().map((p) => p.id));
        return interaction.update(telaLista(userId));
    }
    if (id === "pdm:clear") { s.sel.clear(); return interaction.update(telaLista(userId)); }

    if (id === "pdm:sel") {
        // O menu mostra so a pagina atual: a escolha substitui apenas os produtos desta pagina.
        const lista = listaProdutos();
        const grupo = lista.slice(s.page * POR_PAGINA, (s.page + 1) * POR_PAGINA).map((p) => p.id);
        const noGrupo = new Set(grupo);
        for (const gid of grupo) s.sel.delete(gid);
        for (const v of interaction.values || []) if (noGrupo.has(v)) s.sel.add(v);
        return interaction.update(telaLista(userId));
    }

    if (id === "pdm:ask") {
        if (s.sel.size === 0) {
            return interaction.reply({ content: `${e("negative")} Selecione pelo menos um produto.`, flags: [64] });
        }
        return interaction.update(telaConfirmar(userId));
    }

    if (id === "pdm:do") {
        const existentes = new Set(listaProdutos().map((p) => p.id));
        const alvo = [...s.sel].filter((pid) => existentes.has(pid));
        let apagados = 0;
        const falhas = [];
        for (const pid of alvo) {
            try { await produtos.delete(pid); apagados++; } catch (err) { falhas.push(pid); console.error("[ExcluirProdutosMassa]", pid, err.message); }
        }
        s.sel.clear(); s.page = 0;
        const linhas = [`${e("checker")} **${apagados} produto(s) excluido(s) com sucesso!**`];
        if (falhas.length) linhas.push(`${e("negative")} Nao consegui excluir \`${falhas.length}\` produto(s): ${falhas.slice(0, 10).map((f) => `\`${cortar(code(f), 40)}\``).join(", ")}`);
        return interaction.update(aviso(linhas.join("\n")));
    }
}

module.exports = { abrir, handle };
