const { ApplicationCommandType, ApplicationCommandOptionType, ModalBuilder, TextInputBuilder, ActionRowBuilder, TextInputStyle } = require("discord.js");
const axios = require("axios");
const UI = require("../../Functions/ComandosUI");
const EC = require("../../Functions/EstoqueComandos");

const MAX_BYTES_ARQUIVO = 8 * 1024 * 1024;

function modal(id, titulo, ...inputs) {
    return new ModalBuilder().setCustomId(id).setTitle(titulo.slice(0, 45))
        .addComponents(...inputs.map((i) => new ActionRowBuilder().addComponents(i)));
}

module.exports = {
    name: "addstock",
    description: "[📦 | Estoque] Adiciona estoque em um campo de produto (texto, arquivo, fantasma ou infinito).",
    type: ApplicationCommandType.ChatInput,
    options: [
        { type: ApplicationCommandOptionType.String, name: "produto", description: "Produto que vai receber o estoque.", required: true, autocomplete: true },
        { type: ApplicationCommandOptionType.String, name: "campo", description: "Campo (variação) do produto.", required: true, autocomplete: true },
        {
            type: ApplicationCommandOptionType.String, name: "tipo", description: "Como o estoque será adicionado.", required: true,
            choices: [
                { name: "Texto - colar os itens", value: "texto" },
                { name: "Arquivo .txt - enviar um arquivo", value: "arquivo" },
                { name: "Fantasma - itens sem conteúdo real", value: "fantasma" },
                { name: "Infinito - ligar/desligar", value: "infinito" },
            ],
        },
        { type: ApplicationCommandOptionType.Attachment, name: "arquivo", description: "Arquivo .txt com os itens (só para o tipo Arquivo).", required: false },
    ],

    run: async (client, interaction) => {
        if (!await UI.temPermissao(client, interaction)) {
            return interaction.reply(UI.efemera(UI.aviso("erro", "Sem permissão", "Você não possui permissão para usar esse comando.")));
        }

        const produtoId = interaction.options.getString("produto");
        const campoNome = interaction.options.getString("campo");
        const tipo = interaction.options.getString("tipo");

        const loc = EC.localizar(produtoId, campoNome);
        if (loc.erro) return interaction.reply(UI.efemera(EC.cartaoErro(loc.erro)));

        const token = UI.criarSessao({ userId: interaction.user.id, produtoId, campoNome: loc.campo.Nome, tipo });
        const nomeProduto = EC.nomeProduto(loc.dados, produtoId);

        // ── Texto: modal para colar os itens ──
        if (tipo === "texto") {
            return interaction.showModal(modal(`addstock:txt:${token}`, `Estoque: ${loc.campo.Nome}`,
                new TextInputBuilder().setCustomId("itens").setLabel("Itens (um por linha)").setStyle(TextInputStyle.Paragraph)
                    .setPlaceholder("Cole aqui o estoque, um item abaixo do outro.").setRequired(true).setMaxLength(4000),
                new TextInputBuilder().setCustomId("delimitador").setLabel("Delimitador (opcional)").setStyle(TextInputStyle.Short)
                    .setPlaceholder("Ex: ; ou | — vazio = um item por linha").setRequired(false).setMaxLength(20),
            ));
        }

        // ── Fantasma: quantidade + valor ──
        if (tipo === "fantasma") {
            return interaction.showModal(modal(`addstock:fan:${token}`, `Fantasma: ${loc.campo.Nome}`,
                new TextInputBuilder().setCustomId("qtd").setLabel("Quantidade").setStyle(TextInputStyle.Short)
                    .setPlaceholder("Quantos itens fantasma adicionar").setRequired(true).setMaxLength(6),
                new TextInputBuilder().setCustomId("valor").setLabel("Valor fantasma (opcional)").setStyle(TextInputStyle.Short)
                    .setPlaceholder("Ex: abra ticket para resgatar").setRequired(false).setMaxLength(100),
            ));
        }

        // ── Infinito: desliga direto, ou pede o conteudo para ligar ──
        if (tipo === "infinito") {
            if (EC.infinitoLigado(produtoId, loc.campo.Nome)) {
                await interaction.deferReply({ flags: [64] });
                const r = await EC.alternarInfinito(client, produtoId, loc.campo.Nome, undefined);
                if (r.erro) return interaction.editReply(UI.paraEdicao(EC.cartaoErro(r.erro)));
                return interaction.editReply(UI.paraEdicao(EC.cartaoSucesso({ tipo, produtoId, usuario: `${interaction.user}`, resultado: r })));
            }
            return interaction.showModal(modal(`addstock:inf:${token}`, `Infinito: ${loc.campo.Nome}`,
                new TextInputBuilder().setCustomId("conteudo").setLabel("Conteúdo entregue por unidade (opcional)").setStyle(TextInputStyle.Paragraph)
                    .setPlaceholder('Ex: link, chave ou instrução. Vazio = "Item infinito 1/N"').setRequired(false).setMaxLength(1800),
            ));
        }

        // ── Arquivo .txt (anexado no proprio comando) ──
        const anexo = interaction.options.getAttachment("arquivo");
        if (!anexo) {
            return interaction.reply(UI.efemera(UI.aviso("aviso", "Falta o arquivo",
                "Para o tipo **Arquivo**, anexe um `.txt` na opção **arquivo** do comando (um item por linha).")));
        }
        if (anexo.size > MAX_BYTES_ARQUIVO) {
            return interaction.reply(UI.efemera(UI.aviso("erro", "Arquivo muito grande", "O limite é de **8 MB** por arquivo.")));
        }

        await interaction.deferReply({ flags: [64] });
        try {
            const resp = await axios.get(anexo.url, { responseType: "text", transformResponse: [(d) => d], timeout: 30000, maxContentLength: MAX_BYTES_ARQUIVO });
            const itens = EC.dividirItens(resp.data);
            const r = await EC.adicionarItens(client, produtoId, loc.campo.Nome, itens);
            if (r.erro) return interaction.editReply(UI.paraEdicao(EC.cartaoErro(r.erro)));
            const tokenAvisar = UI.criarSessao({ userId: interaction.user.id, produtoId, campoNome: loc.campo.Nome, nome: nomeProduto });
            return interaction.editReply(UI.paraEdicao(EC.cartaoSucesso({ tipo, produtoId, usuario: `${interaction.user}`, resultado: r, tokenAvisar })));
        } catch (e) {
            console.error("[addstock] arquivo:", e.message);
            return interaction.editReply(UI.paraEdicao(UI.aviso("erro", "Não consegui ler o arquivo", "Envie um arquivo `.txt` válido e tente novamente.")));
        }
    },
};
