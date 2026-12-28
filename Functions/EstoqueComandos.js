// Logica e visual do /addstock: adiciona estoque (texto, arquivo, fantasma ou infinito)
// reaproveitando as mesmas regras do gerenciamento de estoque do painel (campo.estoque,
// UltimaReposicao, sincronizacao das mensagens de venda e notificacao automatica de stock).
const { produtos } = require("../DataBaseJson");
const { UpdateMessageProduto } = require("./SenderMessagesOrUpdates");
const { notificarStockAdicionado } = require("./StockAutoNotify");
const { isInfinito, MAX_QTD_INFINITO } = require("./EstoqueInfinito");
const UI = require("./ComandosUI");

const MAX_ITENS_POR_ADICAO = 100000;

const TIPOS = {
    texto: { rotulo: "Texto (itens colados)", emoji: () => UI.emojiTexto("_text_emoji", "📝") },
    arquivo: { rotulo: "Arquivo .txt", emoji: () => UI.emojiTexto("arquivos", "🗂️") },
    fantasma: { rotulo: "Estoque fantasma", emoji: () => UI.emojiTexto("caixa", "👻") },
    infinito: { rotulo: "Estoque infinito", emoji: () => UI.emojiTexto("infinity", "♾️") },
};

function localizar(produtoId, campoNome) {
    const dados = produtos.get(produtoId);
    if (!dados) return { erro: "produto" };
    const campos = Array.isArray(dados.Campos) ? dados.Campos : [];
    const campo = campos.find((c) => c.Nome === campoNome)
        || campos.find((c) => String(c.Nome).toLowerCase() === String(campoNome).toLowerCase());
    if (!campo) return { erro: "campo", dados };
    return { dados, campos, campo };
}

function nomeProduto(dados, produtoId) {
    return dados?.Config?.name || produtoId;
}

// Texto -> lista de itens (um por linha, ou separados por delimitador)
function dividirItens(bruto, delimitador) {
    const base = String(bruto || "");
    const partes = delimitador ? base.split(delimitador) : base.split(/\r?\n/);
    return partes.map((i) => i.trim()).filter(Boolean);
}

function linkDaVenda(dados) {
    const m = (dados?.mensagens || [])[0];
    return m?.guildid && m?.channelid && m?.mesageid
        ? `https://discord.com/channels/${m.guildid}/${m.channelid}/${m.mesageid}` : null;
}

async function finalizar(client, produtoId, campoNome, adicionados) {
    produtos.set(`${produtoId}.UltimaReposicao`, Date.now());

    let sync = { total: 0, atualizadas: 0, falhas: 0 };
    try { sync = await UpdateMessageProduto(client, produtoId); } catch (e) { console.error("[addstock] sync:", e.message); }

    const { dados, campo } = localizar(produtoId, campoNome);
    const totalAgora = campo ? (Array.isArray(campo.estoque) ? campo.estoque.length : 0) : 0;

    if (adicionados > 0) {
        try {
            notificarStockAdicionado(client, nomeProduto(dados, produtoId), campo.Nome, adicionados, totalAgora, dados?.mensagens || []).catch(() => {});
        } catch {}
    }
    return { sync, totalAgora, dados, campo };
}

async function adicionarItens(client, produtoId, campoNome, itens) {
    if (!itens.length) return { erro: "vazio" };
    if (itens.length > MAX_ITENS_POR_ADICAO) return { erro: "limite" };
    const loc = localizar(produtoId, campoNome);
    if (loc.erro) return loc;
    if (!Array.isArray(loc.campo.estoque)) loc.campo.estoque = [];
    loc.campo.estoque = loc.campo.estoque.concat(itens);
    produtos.set(`${produtoId}.Campos`, loc.campos);
    const fim = await finalizar(client, produtoId, loc.campo.Nome, itens.length);
    return { ok: true, adicionados: itens.length, infinito: isInfinito(loc.campo), ...fim };
}

async function adicionarFantasma(client, produtoId, campoNome, qtd, valor) {
    if (!Number.isInteger(qtd) || qtd <= 0 || qtd > MAX_ITENS_POR_ADICAO) return { erro: "limite" };
    const itens = Array.from({ length: qtd }, (_, i) => `${valor ? valor : "Item fantasma"} ${i + 1}/${qtd}`);
    return adicionarItens(client, produtoId, campoNome, itens);
}

async function alternarInfinito(client, produtoId, campoNome, conteudo) {
    const loc = localizar(produtoId, campoNome);
    if (loc.erro) return loc;
    const ligar = conteudo !== undefined;
    loc.campo.estoqueInfinito = ligar;
    if (ligar) loc.campo.itemInfinito = String(conteudo || "").trim();
    produtos.set(`${produtoId}.Campos`, loc.campos);
    const fim = await finalizar(client, produtoId, loc.campo.Nome, 0);
    return { ok: true, adicionados: 0, infinitoLigado: ligar, ...fim };
}

function infinitoLigado(produtoId, campoNome) {
    const loc = localizar(produtoId, campoNome);
    return !loc.erro && isInfinito(loc.campo);
}

// ───────────── visual ─────────────
function cartaoErro(erro) {
    const textos = {
        produto: ["Produto não encontrado", "Esse produto não existe mais. Escolha um da lista de sugestões."],
        campo: ["Campo não encontrado", "Esse campo não existe nesse produto. Escolha um da lista de sugestões."],
        vazio: ["Nenhum item encontrado", "Não achei itens válidos para adicionar. Envie um item por linha."],
        limite: ["Quantidade inválida", `Use um número inteiro entre **1** e **${MAX_ITENS_POR_ADICAO.toLocaleString("pt-BR")}**.`],
    };
    const [t, d] = textos[erro] || ["Não foi possível adicionar", "Tente novamente em instantes."];
    return UI.aviso("erro", t, d);
}

function cartaoSucesso({ tipo, produtoId, usuario, resultado, tokenAvisar }) {
    const { dados, campo, sync, totalAgora } = resultado;
    const T = TIPOS[tipo];
    const agora = Math.floor(Date.now() / 1000);
    const infinitoAtivo = isInfinito(campo);

    let titulo = "Reposição concluída";
    if (tipo === "infinito") titulo = resultado.infinitoLigado ? "Estoque infinito ativado" : "Estoque infinito desativado";

    const linhas = [
        `${UI.emojiTexto("loja", "🏷️")} **Produto:** ${nomeProduto(dados, produtoId)}`,
        `${UI.emojiTexto("_folder_emoji", "🗂️")} **Campo:** ${campo.Nome}`,
        `${T.emoji()} **Tipo:** ${T.rotulo}`,
    ];
    if (tipo === "infinito") {
        linhas.push(`${UI.emojiTexto("infinity", "♾️")} **Estado:** ${resultado.infinitoLigado ? `ativado (limite de **${MAX_QTD_INFINITO}** por compra)` : "desativado (volta a usar o estoque normal)"}`);
    } else {
        linhas.push(`${UI.emojiTexto("_add_emoji", "➕")} **Adicionados:** ${resultado.adicionados.toLocaleString("pt-BR")}`);
    }
    linhas.push(`${UI.emojiTexto("rendimento", "📊")} **Estoque agora:** ${infinitoAtivo ? "∞" : totalAgora.toLocaleString("pt-BR")}`);
    if (infinitoAtivo && tipo !== "infinito") {
        linhas.push(`${UI.emojiTexto("alerta", "⚠️")} Este campo está em **modo infinito**: os itens ficam guardados, mas só serão usados quando o modo for desligado.`);
    }

    const sinc = sync.total === 0
        ? "nenhuma mensagem de venda postada"
        : `**${sync.atualizadas}/${sync.total}** mensagem(ns) de venda${sync.falhas ? ` • ${sync.falhas} com erro` : ""}`;

    const dentro = [
        UI.texto(`### ${UI.emojiTexto("caixagrande", "📦")} Sistema - Estoque\n-# ${titulo}`),
        UI.divisor(true, 1),
        UI.texto(linhas.map((l) => `> ${l}`).join("\n")),
        UI.divisor(false, 1),
        UI.texto(`${UI.emojiTexto("atualizacoes", "🔄")} **Sincronização:** ${sinc}`),
        UI.divisor(false, 1),
        UI.texto(`-# por ${usuario} • ${UI.emojiTexto("clock_emoji", "🕒")} <t:${agora}:R>`),
    ];

    const botoes = [];
    const link = linkDaVenda(dados);
    if (link) botoes.push({ type: 2, style: 5, label: "Ir para a venda", url: link, emoji: UI.emojiBotao("loja", "🏪") });
    const aguardando = Array.isArray(campo.avisar) ? campo.avisar.length : 0;
    if (aguardando > 0 && tipo !== "infinito" && tokenAvisar) {
        botoes.push({
            type: 2, style: 2, label: `Avisar ${aguardando} usuário(s)`,
            custom_id: `addstock:avisar:${tokenAvisar}`, emoji: UI.emojiBotao("sino", "🔔"),
        });
    }

    const fora = botoes.length ? [UI.divisor(true, 1), UI.linhaBotoes(...botoes)] : [];
    return UI.mensagem(UI.COR.estoque, dentro, fora);
}

// Avisa quem pediu aviso de reposicao do campo (mesmo comportamento do botao do painel)
async function avisarInteressados(client, produtoId, campoNome, quemAvisou) {
    const loc = localizar(produtoId, campoNome);
    if (loc.erro) return { erro: loc.erro, avisados: 0 };
    const lista = Array.isArray(loc.campo.avisar) ? [...loc.campo.avisar] : [];
    if (!lista.length) return { avisados: 0, falhas: 0 };

    const msg = (loc.dados.mensagens || [])[0];
    const url = linkDaVenda(loc.dados);
    let avisados = 0, falhas = 0;

    for (const id of lista) {
        try {
            const membro = await client.users.fetch(id);
            const payload = {
                content: `# ${loc.campo.Nome} foi reabastecido!\n- Olá <@${id}>, graças a \`${quemAvisou}\`, o produto **${nomeProduto(loc.dados, produtoId)}** voltou ao estoque.`,
            };
            if (url && msg) {
                payload.components = [{ type: 1, components: [{ type: 2, style: 5, label: "Comprar Produto", url, emoji: UI.emojiBotao("caixagrande", "📦") }] }];
            }
            await membro.send(payload);
            avisados++;
        } catch { falhas++; }
        await new Promise((r) => setTimeout(r, 400));
    }

    // limpa a lista de espera
    const atual = localizar(produtoId, campoNome);
    if (!atual.erro) {
        atual.campo.avisar = [];
        produtos.set(`${produtoId}.Campos`, atual.campos);
    }
    return { avisados, falhas };
}

module.exports = {
    TIPOS, MAX_ITENS_POR_ADICAO,
    localizar, nomeProduto, dividirItens, infinitoLigado,
    adicionarItens, adicionarFantasma, alternarInfinito, avisarInteressados,
    cartaoSucesso, cartaoErro,
};
