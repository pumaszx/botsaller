// Eventos de /addstock, /sincronizar e /sincronizar_all:
//   - autocomplete de produto, campo e painel
//   - envio dos modais do /addstock (texto, fantasma, infinito)
//   - botao "Avisar usuarios" depois da reposicao
const UI = require("../../Functions/ComandosUI");
const EC = require("../../Functions/EstoqueComandos");
const SP = require("../../Functions/SincronizarPaineis");

const norm = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const opcao = (name, value) => ({ name: UI.cortar(name, 100), value: UI.cortar(value, 100) });

async function autocompletar(interaction) {
    const focado = interaction.options.getFocused(true);
    const busca = norm(focado.value);
    let respostas = [];

    // /addstock -> produto
    if (interaction.commandName === "addstock" && focado.name === "produto") {
        const lista = await SP.listarProdutos();
        respostas = lista
            .filter((p) => norm(p.ID).includes(busca) || norm(SP.nomeDoProduto(p)).includes(busca))
            .map((p) => {
                const qtdCampos = Array.isArray(p.data.Campos) ? p.data.Campos.length : 0;
                return opcao(`${SP.nomeDoProduto(p)} • ${qtdCampos} campo(s)`, p.ID);
            });
    }

    // /addstock -> campo (depende do produto escolhido)
    if (interaction.commandName === "addstock" && focado.name === "campo") {
        const produtoId = interaction.options.getString("produto");
        const dados = produtoId ? require("../../DataBaseJson").produtos.get(produtoId) : null;
        const campos = Array.isArray(dados?.Campos) ? dados.Campos : [];
        respostas = campos
            .filter((c) => norm(c.Nome).includes(busca))
            .map((c) => {
                const estoque = c.estoqueInfinito === true ? "∞" : (Array.isArray(c.estoque) ? c.estoque.length : 0);
                return opcao(`${c.Nome} • estoque: ${estoque}`, c.Nome);
            });
        if (!produtoId) respostas = [opcao("Escolha o produto primeiro", "nada")];
    }

    // /sincronizar -> painel (vendas + tickets)
    if (interaction.commandName === "sincronizar" && focado.name === "painel") {
        const lista = await SP.listarProdutos();
        const vendas = lista
            .filter((p) => norm(p.ID).includes(busca) || norm(SP.nomeDoProduto(p)).includes(busca))
            .map((p) => opcao(`🛒 ${SP.nomeDoProduto(p)} • ${(p.data.mensagens || []).length} msg`, `venda:${p.ID}`));
        const tickets = SP.listarPaineisTicket()
            .filter((p) => norm(p.id).includes(busca) || norm(p.titulo).includes(busca))
            .map((p) => opcao(`🎫 ${p.titulo} • ${p.mensagens} msg`, `ticket:${p.id}`));
        respostas = [...vendas, ...tickets];
        if (!respostas.length) respostas = [opcao("Nenhum painel encontrado", "nada")];
    }

    return interaction.respond(respostas.slice(0, 25));
}

async function resultadoModal(client, interaction, sessao, executar, tipo) {
    await interaction.deferReply({ flags: [64] });
    try {
        const r = await executar();
        if (r.erro) return interaction.editReply(UI.paraEdicao(EC.cartaoErro(r.erro)));
        const tokenAvisar = UI.criarSessao({ userId: interaction.user.id, produtoId: sessao.produtoId, campoNome: sessao.campoNome });
        return interaction.editReply(UI.paraEdicao(EC.cartaoSucesso({
            tipo, produtoId: sessao.produtoId, usuario: `${interaction.user}`, resultado: r, tokenAvisar,
        })));
    } catch (e) {
        console.error("[addstock] modal:", e);
        return interaction.editReply(UI.paraEdicao(UI.aviso("erro", "Erro ao adicionar estoque", `\`${UI.cortar(e.message, 150)}\``)));
    }
}

module.exports = {
    name: "interactionCreate",

    async run(interaction, client) {
        try {
            if (interaction.isAutocomplete()) {
                if (!["addstock", "sincronizar"].includes(interaction.commandName)) return;
                return await autocompletar(interaction);
            }

            // ── Modais do /addstock ──
            if (interaction.isModalSubmit() && interaction.customId.startsWith("addstock:")) {
                const [, acao, token] = interaction.customId.split(":");
                const sessao = UI.lerSessao(token);
                if (!sessao || sessao.userId !== interaction.user.id) {
                    return interaction.reply(UI.efemera(UI.aviso("aviso", "Sessão expirada", "Use o comando `/addstock` novamente.")));
                }
                if (!await UI.temPermissao(client, interaction)) {
                    return interaction.reply(UI.efemera(UI.aviso("erro", "Sem permissão", "Você não possui permissão para isso.")));
                }

                if (acao === "txt") {
                    const itens = EC.dividirItens(
                        interaction.fields.getTextInputValue("itens"),
                        (interaction.fields.getTextInputValue("delimitador") || "").trim() || null,
                    );
                    return resultadoModal(client, interaction, sessao, () => EC.adicionarItens(client, sessao.produtoId, sessao.campoNome, itens), "texto");
                }

                if (acao === "fan") {
                    const bruto = interaction.fields.getTextInputValue("qtd").trim();
                    const qtd = /^\d+$/.test(bruto) ? parseInt(bruto, 10) : NaN;
                    const valor = (interaction.fields.getTextInputValue("valor") || "").trim();
                    return resultadoModal(client, interaction, sessao, () => EC.adicionarFantasma(client, sessao.produtoId, sessao.campoNome, qtd, valor), "fantasma");
                }

                if (acao === "inf") {
                    const conteudo = (interaction.fields.getTextInputValue("conteudo") || "").trim();
                    return resultadoModal(client, interaction, sessao, () => EC.alternarInfinito(client, sessao.produtoId, sessao.campoNome, conteudo), "infinito");
                }
                return;
            }

            // ── Botao "Avisar X usuario(s)" ──
            if (interaction.isButton() && interaction.customId.startsWith("addstock:avisar:")) {
                const token = interaction.customId.split(":")[2];
                const sessao = UI.lerSessao(token);
                if (!sessao) {
                    return interaction.reply(UI.efemera(UI.aviso("aviso", "Botão expirado", "Use `/addstock` novamente ou o painel de estoque para avisar os usuários.")));
                }
                if (!await UI.temPermissao(client, interaction)) {
                    return interaction.reply(UI.efemera(UI.aviso("erro", "Sem permissão", "Você não possui permissão para isso.")));
                }

                await interaction.update(UI.paraEdicao(UI.aviso("carregando", "Avisando usuários...", "Enviando as mensagens, isso pode levar alguns segundos.")));
                const r = await EC.avisarInteressados(client, sessao.produtoId, sessao.campoNome, interaction.user.username);
                const texto = r.erro
                    ? UI.aviso("erro", "Não foi possível avisar", "O produto ou campo não existe mais.")
                    : r.avisados === 0 && !r.falhas
                        ? UI.aviso("aviso", "Ninguém para avisar", "Ninguém está esperando a reposição deste campo.")
                        : UI.aviso(r.falhas ? "aviso" : "sucesso", `${r.avisados} usuário(s) avisado(s)`, r.falhas ? `${r.falhas} não puderam receber a mensagem (DM fechada).` : "Todos foram avisados que o produto foi reabastecido.");
                return interaction.editReply(UI.paraEdicao(texto));
            }
        } catch (e) {
            console.error("[addstockEventos]", e);
            try {
                if (interaction.isAutocomplete?.()) return;
                const payload = UI.efemera(UI.aviso("erro", "Erro inesperado", `\`${UI.cortar(e.message, 150)}\``));
                if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
                else await interaction.reply(payload);
            } catch {}
        }
    },
};
