const { MessageFlags } = require("discord.js");
const { estatisticas, Temporario } = require("../DataBaseJson");
const { res } = require("../res");
const emojis = require("../DataBaseJson/emojis.json");
const TicketNome = require("./TicketNome");
const { isStaff, getTicketOwnerId } = require("./TicketFechar");

const Emojis = { get: (name) => emojis[name] || "" };

const MAX_OPCOES = 10;

// O select usa o prefixo tk_ para ser tratado em Eventos/Sistema De Configuracao/ticketPainelV2.js
// (mesmo roteador dos botoes do ticket). O id antigo (ticket_select_produto) continua funcionando
// nas mensagens que ja estavam abertas, via painel.js.
const CUSTOM_ID = "tk_sel_produto";
// Botao "Nao e sobre um produto": apaga a mensagem do select (tratado em ticketPainelV2.js, prefixo tk_)
const CUSTOM_ID_NAO = "tk_sel_produto_nao";

/**
 * Uma categoria de ticket "pede produto" quando o staff marcou explicitamente
 * `funcao.mostrarProdutos = true` na configuracao, ou quando o nome da categoria
 * contem a palavra "produto" (ex: "Receber Produto", "Problema com Produto").
 * Isso evita ter que criar uma tela nova de configuracao so pra esse toggle.
 */
function categoriaPedeProduto(funcao) {
    if (!funcao) return false;
    if (funcao.mostrarProdutos === true) return true;
    if (funcao.mostrarProdutos === false) return false;
    return /produto/i.test(funcao.nome || "");
}

function buscarUltimosProdutos(userId) {
    let registros = [];
    try {
        registros = estatisticas.fetchAll() || [];
    } catch (e) {
        return [];
    }

    const doUsuario = registros
        .map(r => r.data || r)
        .filter(r => r && r.userid === userId && r.produto)
        .sort((a, b) => (b.data || 0) - (a.data || 0));

    const vistos = new Set();
    const unicos = [];
    for (const compra of doUsuario) {
        if (vistos.has(compra.produto)) continue;
        vistos.add(compra.produto);
        unicos.push(compra);
        if (unicos.length >= MAX_OPCOES) break;
    }
    return unicos;
}

/**
 * Chamar logo depois de criar a thread do ticket (dentro de CreateTicket),
 * quando a categoria aberta pede selecao de produto.
 */
async function enviarSelectProdutosTicket(thread, userId, { obrigatorio = true } = {}) {
    const ultimasCompras = buscarUltimosProdutos(userId);
    // Categoria que NAO e de produto: so mostra o select se o cliente tiver compras; sem compras, nao envia nada.
    if (!obrigatorio && ultimasCompras.length === 0) return;
    const iconProduto = Emojis.get('robux') || Emojis.get('gift') || '';

    if (ultimasCompras.length === 0) {
        const containerContent = res.main(
            { type: 10, content: `**${iconProduto} Produto do Ticket**` },
            { type: 14 },
            { type: 10, content: `> Nao encontramos nenhuma compra recente vinculada a essa conta.\n> Por favor, descreva o produto/pedido diretamente aqui no ticket.` }
        ).with({});

        return thread.send(containerContent).catch(() => {});
    }

    Temporario.set(`ticket_produtos_opcoes_${thread.id}`, ultimasCompras.map(c => c.produto));

    const options = ultimasCompras.map((compra, index) => ({
        label: compra.produto.slice(0, 100),
        value: `${index}`,
        description: compra.data ? `Comprado em ${new Date(compra.data).toLocaleDateString('pt-BR')}` : undefined
    }));

    const containerContent = res.main(
        { type: 10, content: `**${iconProduto} Produto do Ticket**` },
        { type: 14 },
        { type: 10, content: obrigatorio
            ? `> Voce esta abrindo esse ticket para qual produto?\n> Selecione abaixo um dos seus ultimos pedidos.`
            : `> Esse ticket foi aberto por causa de algum produto que voce comprou?\n> Se sim, selecione abaixo o pedido. Se nao, clique em "Nao e sobre um produto".` },
        { type: 14 },
        { type: 1, components: [{ type: 3, custom_id: CUSTOM_ID, placeholder: `Selecione o produto`, options }] },
        { type: 1, components: [{ type: 2, style: 2, custom_id: CUSTOM_ID_NAO, label: `Nao e sobre um produto` }] }
    ).with({});

    return thread.send(containerContent).catch(() => {});
}

// Fallback: se o registro temporario sumiu (reinicio/limpeza), le o nome da opcao no proprio select.
function rotuloDaOpcao(interaction, valor) {
    try {
        const op = interaction.component?.options?.find(o => o.value === valor);
        return op?.label || null;
    } catch {
        return null;
    }
}

function containerProduto(titulo, texto) {
    return res.main(
        { type: 10, content: `**${titulo}**` },
        { type: 14 },
        { type: 10, content: texto }
    ).with({});
}

/**
 * Chamado quando o cliente escolhe o produto no select (tk_sel_produto ou o id antigo ticket_select_produto).
 * Salva o produto, renomeia o topico para "<produto>・<usuario>・<id>" e atualiza a mensagem.
 */
async function HandleSelecaoProdutoTicket(interaction) {
    const thread = interaction.channel;
    const iconOk = Emojis.get('checker') || '';
    const iconErro = Emojis.get('negative') || '';

    try {
        const ownerId = getTicketOwnerId(thread);
        const ehDono = !!ownerId && interaction.user.id === ownerId;
        if (!ehDono && !isStaff(interaction.member)) {
            return await interaction.reply({
                content: `${iconErro ? `${iconErro} | ` : ""}Apenas quem abriu o ticket pode escolher o produto.`,
                flags: MessageFlags.Ephemeral
            });
        }

        // Responde na hora (o resto envolve renomear o topico, que pode demorar).
        await interaction.deferUpdate();

        const valor = interaction.values?.[0];
        const opcoes = Temporario.get(`ticket_produtos_opcoes_${thread.id}`) || [];
        const escolhido = opcoes[parseInt(valor, 10)] || rotuloDaOpcao(interaction, valor);

        if (!escolhido) {
            return await interaction.editReply(containerProduto(
                `${iconErro} Produto do Ticket`.trim(),
                `> Nao foi possivel identificar o produto selecionado. Descreva o pedido aqui no ticket.`
            ));
        }

        Temporario.set(`ticket_produto_escolhido_${thread.id}`, escolhido);

        // Nome do topico: <produto>・<usuario>・<id>
        let avisoNome = "";
        if (ownerId) {
            const dono = await TicketNome.dadosDono(thread, ownerId);
            const nome = TicketNome.nomeProduto(escolhido, dono);
            // Nome "de ticket aberto": e o que volta se o ticket for resolvido e depois reaberto.
            Temporario.set(`ticket_nome_base_${thread.id}`, nome);

            // Se o ticket ja foi marcado como resolvido, o nome so muda quando for reaberto.
            if (!Temporario.get(`ticket_resolvido_${thread.id}`)) {
                const r = await TicketNome.renomear(thread, nome);
                if (r.agendado) {
                    avisoNome = `\n-# O nome do topico sera atualizado <t:${r.quando}:R> (limite do Discord: 2 renomeacoes a cada 10 minutos).`;
                } else if (!r.ok) {
                    console.error("[TicketProduto] Nao foi possivel renomear o topico:", r.erro?.message || r.erro);
                    avisoNome = `\n-# Nao foi possivel renomear o topico. Verifique se o bot tem a permissao **Gerenciar Topicos**.`;
                }
            }
        }

        await interaction.editReply(containerProduto(
            `${iconOk} Produto do Ticket`.trim(),
            `> Produto selecionado: **${escolhido}**\n> Nossa equipe ja foi avisada e vai lhe atender sobre esse pedido.${avisoNome}`
        ));
    } catch (error) {
        console.error("[TicketProduto] Erro ao processar a selecao de produto:", error);
        const payload = {
            content: `${iconErro ? `${iconErro} | ` : ""}Ocorreu um erro ao selecionar o produto. Descreva o pedido aqui no ticket.`,
            flags: MessageFlags.Ephemeral
        };
        if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
        else await interaction.reply(payload).catch(() => {});
    }
}

/**
 * Chamado quando o cliente (ou a staff) clica em "Nao e sobre um produto".
 * Apaga a mensagem do select e limpa o que tinha sido guardado para ela.
 */
async function HandleNaoEhProdutoTicket(interaction) {
    const thread = interaction.channel;
    const iconErro = Emojis.get('negative') || '';

    try {
        const ownerId = getTicketOwnerId(thread);
        const ehDono = !!ownerId && interaction.user.id === ownerId;
        if (!ehDono && !isStaff(interaction.member)) {
            return await interaction.reply({
                content: `${iconErro ? `${iconErro} | ` : ""}Apenas quem abriu o ticket pode usar esse botao.`,
                flags: MessageFlags.Ephemeral
            });
        }

        await interaction.deferUpdate();
        try { Temporario.delete(`ticket_produtos_opcoes_${thread.id}`); } catch {}
        await interaction.message.delete().catch(async () => {
            // Sem permissao pra apagar: pelo menos tira o select e o botao da mensagem.
            await interaction.editReply({ components: [] }).catch(() => {});
        });
    } catch (error) {
        console.error("[TicketProduto] Erro ao processar 'nao e sobre um produto':", error);
        const payload = {
            content: `${iconErro ? `${iconErro} | ` : ""}Ocorreu um erro ao remover a mensagem.`,
            flags: MessageFlags.Ephemeral
        };
        if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
        else await interaction.reply(payload).catch(() => {});
    }
}

/** Qualquer categoria mostra o select (se o cliente tiver compras), exceto quando o staff desligou com mostrarProdutos = false. */
function categoriaMostraSelectProduto(funcao) {
    return !!funcao && funcao.mostrarProdutos !== false;
}

module.exports = { CUSTOM_ID, CUSTOM_ID_NAO, HandleNaoEhProdutoTicket, categoriaPedeProduto, categoriaMostraSelectProduto, enviarSelectProdutosTicket, HandleSelecaoProdutoTicket };
