const { ApplicationCommandType, ApplicationCommandOptionType } = require("discord.js");
const UI = require("../../Functions/ComandosUI");
const SP = require("../../Functions/SincronizarPaineis");

module.exports = {
    name: "sincronizar_all",
    description: "[Painéis] Sincroniza todos os painéis de venda, de ticket ou todos os do bot.",
    type: ApplicationCommandType.ChatInput,
    options: [
        {
            type: ApplicationCommandOptionType.String, name: "tipo", description: "Quais painéis sincronizar (padrão: todos os do bot).", required: false,
            choices: [
                { name: "Todos os painéis do bot", value: "tudo" },
                { name: "Somente painéis de venda", value: "vendas" },
                { name: "Somente painéis de ticket", value: "tickets" },
            ],
        },
    ],

    run: async (client, interaction) => {
        if (!await UI.temPermissao(client, interaction)) {
            return interaction.reply(UI.efemera(UI.aviso("erro", "Sem permissão", "Você não possui permissão para usar esse comando.")));
        }

        const tipo = interaction.options.getString("tipo") || "tudo";
        const querVendas = tipo === "tudo" || tipo === "vendas";
        const querTickets = tipo === "tudo" || tipo === "tickets";
        const querAuth = tipo === "tudo";

        await interaction.deferReply({ flags: [64] });
        const inicio = Date.now();
        await interaction.editReply(UI.paraEdicao(SP.cartaoProgresso("Sincronizando painéis...", 0, 1, "Preparando")));

        try {
            const linhas = [];
            let falhasTotais = 0;
            let ultimaAtualizacao = 0;

            if (querVendas) {
                const r = await SP.sincronizarVendas(client, async (feito, total, atual) => {
                    // limita as edicoes da mensagem de progresso (1 a cada ~1,5s)
                    if (Date.now() - ultimaAtualizacao < 1500 && feito < total) return;
                    ultimaAtualizacao = Date.now();
                    await interaction.editReply(UI.paraEdicao(SP.cartaoProgresso("Sincronizando painéis de venda...", feito, total, atual))).catch(() => {});
                });
                falhasTotais += r.falhas;
                linhas.push(r.itens === 0
                    ? `${SP.E.loja()} **Vendas:** nenhum produto cadastrado`
                    : SP.linhaResultado(SP.E.loja(), "Vendas", r, `• ${r.itensComMensagem}/${r.itens} produto(s) postado(s)`));
            }

            if (querTickets) {
                await interaction.editReply(UI.paraEdicao(SP.cartaoProgresso("Sincronizando painéis de ticket...", 0, 1))).catch(() => {});
                const r = await SP.sincronizarTickets(client);
                falhasTotais += r.falhas;
                const extra = r.classicas ? `• painel clássico: ${r.classicas} mensagem(ns) atualizada(s)` : "";
                linhas.push(r.itens === 0 && !r.classicas
                    ? `${SP.E.ticket()} **Tickets:** nenhum painel postado`
                    : SP.linhaResultado(SP.E.ticket(), "Tickets", r, extra));
            }

            if (querAuth) {
                const r = await SP.sincronizarAutenticacao(client, interaction.guild);
                falhasTotais += r.falhas;
                linhas.push(r.total === 0
                    ? `${SP.E.bot()} **Autenticação:** nenhuma mensagem postada`
                    : SP.linhaResultado(SP.E.bot(), "Autenticação", r));
            }

            const segundos = Math.max(1, Math.round((Date.now() - inicio) / 1000));
            const nomes = { tudo: "Todos os painéis do bot", vendas: "Painéis de venda", tickets: "Painéis de ticket" };
            return interaction.editReply(UI.paraEdicao(SP.cartaoResultado({
                titulo: "Sincronização concluída",
                cor: falhasTotais ? UI.COR.aviso : UI.COR.sucesso,
                linhas: [`${SP.E.sync()} **Escopo:** ${nomes[tipo]}`, ...linhas],
                rodape: `Concluído em ${segundos}s • por ${interaction.user.username}`,
            })));
        } catch (e) {
            console.error("[sincronizar_all]", e);
            return interaction.editReply(UI.paraEdicao(UI.aviso("erro", "Erro ao sincronizar", `\`${UI.cortar(e.message, 150)}\``)));
        }
    },
};
