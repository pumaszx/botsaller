const { ApplicationCommandType, ApplicationCommandOptionType } = require("discord.js");
const UI = require("../../Functions/ComandosUI");
const SP = require("../../Functions/SincronizarPaineis");
const { produtos } = require("../../DataBaseJson");

module.exports = {
    name: "sincronizar",
    description: "[Painéis] Sincroniza as mensagens de um painel de venda (ou ticket) à sua escolha.",
    type: ApplicationCommandType.ChatInput,
    options: [
        { type: ApplicationCommandOptionType.String, name: "painel", description: "Painel que será sincronizado.", required: true, autocomplete: true },
    ],

    run: async (client, interaction) => {
        if (!await UI.temPermissao(client, interaction)) {
            return interaction.reply(UI.efemera(UI.aviso("erro", "Sem permissão", "Você não possui permissão para usar esse comando.")));
        }

        const escolha = interaction.options.getString("painel");
        const [tipo, ...resto] = String(escolha).split(":");
        const id = resto.join(":");

        await interaction.deferReply({ flags: [64] });
        await interaction.editReply(UI.paraEdicao(SP.cartaoProgresso("Sincronizando painel...", 0, 1)));

        try {
            if (tipo === "venda") {
                const dados = produtos.get(id);
                if (!dados) return interaction.editReply(UI.paraEdicao(UI.aviso("erro", "Painel não encontrado", "Esse produto não existe mais.")));
                const r = await SP.sincronizarVenda(client, id);
                return interaction.editReply(UI.paraEdicao(SP.cartaoResultado({
                    titulo: "Painel de venda sincronizado",
                    cor: r.falhas ? UI.COR.aviso : UI.COR.sucesso,
                    linhas: [
                        `${SP.E.loja()} **Painel:** ${dados?.Config?.name || id}`,
                        SP.linhaResultado(SP.E.sync(), "Mensagens", r),
                    ],
                    rodape: r.total === 0 ? "Este produto ainda não foi postado em nenhum canal" : `por ${interaction.user.username}`,
                })));
            }

            if (tipo === "ticket") {
                const r = await SP.sincronizarTicketPainel(client, id);
                if (!r.encontrado) return interaction.editReply(UI.paraEdicao(UI.aviso("erro", "Painel não encontrado", "Esse painel de ticket não existe mais.")));
                const nome = SP.listarPaineisTicket().find((p) => p.id === id)?.titulo || id;
                return interaction.editReply(UI.paraEdicao(SP.cartaoResultado({
                    titulo: "Painel de ticket sincronizado",
                    cor: r.falhas ? UI.COR.aviso : UI.COR.sucesso,
                    linhas: [
                        `${SP.E.ticket()} **Painel:** ${nome}`,
                        SP.linhaResultado(SP.E.sync(), "Mensagens", r),
                    ],
                    rodape: r.total === 0 ? "Este painel ainda não foi postado em nenhum canal" : `por ${interaction.user.username}`,
                })));
            }

            return interaction.editReply(UI.paraEdicao(UI.aviso("erro", "Painel inválido", "Escolha um painel da lista de sugestões.")));
        } catch (e) {
            console.error("[sincronizar]", e);
            return interaction.editReply(UI.paraEdicao(UI.aviso("erro", "Erro ao sincronizar", `\`${UI.cortar(e.message, 150)}\``)));
        }
    },
};
