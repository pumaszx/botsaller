const { ButtonBuilder, ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js")
const { eAuto } = require("./EmojiAuto");
const { tickets } = require("../DataBaseJson")
const { res } = require("../res")
const TicketVisual = require("./TicketVisual")
const emojis = require("../DataBaseJson/emojis.json")

const Emojis = {
    get: (name) => emojis[name] || ""
};


async function painelTicket(interaction) {
    const paineis = tickets.get(`tickets.paineis`) || {};
    const paineisArray = Object.keys(paineis);
    const totalPaineis = paineisArray.length;

    let totalPostados = 0;
    for (const painelId of paineisArray) {
        const mensagens = paineis[painelId]?.mensagens || [];
        totalPostados += mensagens.length;
    }

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("voltar00").setLabel('Voltar').setEmoji(eAuto("_back_emoji")).setStyle(2)
    );

    const selectOptions = paineisArray.length > 0 
        ? paineisArray.slice(0, 25).map(painelId => {
            const painel = paineis[painelId];
            return {
                label: painel.titulo || "Sem titulo",
                description: `Categorias: ${Object.keys(painel.funcoes || {}).length}`,
                value: painelId,
                emoji: eAuto("codigo")
            };
        })
        : [{ label: "Nenhum painel criado", value: "none", emoji: eAuto("ticketpanel") }];

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Ticket` },
        { type: 14 },
        { type: 10, content: `## Gerenciar Tickets` },
        { type: 14 },
        { type: 10, content: `> Utilize este painel para gerenciar o sistema de Ticket no seu servidor.` },
        { type: 14 },
        { type: 10, content: `### Detalhes` },
        { type: 10, content: `**Informacoes**\n> \`|\` Total Paineis Criados: **${totalPaineis}**\n> \`|\` Total de Paineis Postados no Servidor: **${totalPostados}**` },
        { type: 14 },
        { type: 1, components: [{ type: 3, custom_id: "ticket_selecionar_painel", placeholder: "Selecione um Ticket para gerenciar", options: selectOptions, disabled: paineisArray.length === 0 }] },
        { type: 1, components: [
            { type: 2, style: 2, label: 'Criar Ticket', custom_id: 'ticket_criar_painel', emoji: eAuto("ticketpanel") }
        ] }
    ).with({ components: [rowVoltar], flags: [64] });

    try {
        if (interaction.message == undefined) {
            await interaction.reply(containerContent);
        } else {
            if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate().catch(() => {});
            await interaction.editReply(containerContent);
        }
    } catch (e) {
        try { await interaction.followUp({ content: `${Emojis.get('negative') || ''} Erro ao abrir painel de tickets.`, ephemeral: true }); } catch {}
    }
}



async function ModalCriarPainelTicket(interaction) {
    const modal = new ModalBuilder()
        .setCustomId('modal_criar_painel_ticket')
        .setTitle('Criar Ticket')
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('ticket_titulo').setLabel('Titulo')
                    .setPlaceholder('Digite o titulo do painel').setStyle(TextInputStyle.Short).setMaxLength(256).setRequired(true)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('ticket_descricao').setLabel('Descricao')
                    .setPlaceholder('Digite a descricao do painel').setStyle(TextInputStyle.Paragraph).setMaxLength(4000).setRequired(true)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('ticket_banner').setLabel('Banner (opcional)')
                    .setPlaceholder('Coloque a URL do banner').setStyle(TextInputStyle.Short).setRequired(false)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('ticket_cor').setLabel('Cor do embed/container (opcional)')
                    .setPlaceholder('Ex: #FF5555 (vazio = cor padrao)').setStyle(TextInputStyle.Short).setMinLength(0).setMaxLength(7).setRequired(false)
            )
        );
    await interaction.showModal(modal);
}


async function HandleCriarPainelTicket(interaction) {
    const titulo = interaction.fields.getTextInputValue('ticket_titulo');
    const descricao = interaction.fields.getTextInputValue('ticket_descricao');
    const banner = interaction.fields.getTextInputValue(`ticket_banner`);
    let corTexto = "";
    try { corTexto = interaction.fields.getTextInputValue('ticket_cor').trim(); } catch { corTexto = ""; }

    const urlRegex = /^(https?:\/\/[^\s]+)$/;
    
    if (banner && !urlRegex.test(banner)) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | URL do banner invalida!`, ephemeral: true });
    }
    if (corTexto && !TicketVisual.corValida(corTexto)) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Cor invalida! Use o formato hexadecimal, por exemplo **#FF5555**.`, ephemeral: true });
    }

    const painelId = `ticket_${Date.now()}`;
    const painelData = {
        id: painelId, titulo, descricao,
        cor: corTexto ? TicketVisual.normalizarCor(corTexto) : "#5865F2", corDefinida: !!corTexto, funcoes: {}, mensagens: [], modoExibicao: require("./ModoPublico").modo("ticket"),
        criadoEm: Date.now(), criadoPor: interaction.user.id
    };
    
    
    if (banner) {
        painelData.banner = banner;
    }
    
    tickets.set(`tickets.paineis.${painelId}`, painelData);

    await painelTicket(interaction);
    await interaction.followUp({ content: `${Emojis.get(`checker`)} | Painel **${titulo}** criado com sucesso!`, ephemeral: true });
}



async function PaginaGerenciarPainel(interaction, painelId) {
    const painel = tickets.get(`tickets.paineis.${painelId}`);
    if (!painel) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Painel nao encontrado!`, ephemeral: true });
    }

    const funcoes = painel.funcoes || {};
    const funcoesArray = Object.keys(funcoes);
    const modoExibicao = painel.modoExibicao || "embed";
    const mensagensPostadas = painel.mensagens?.length || 0;
    const sis = require("./TicketConfig").estado(painelId);
    let veraOn = false;
    try { veraOn = !!require("./VeraIA").ligada(); } catch {}
    const st = (b) => b ? "Ativado" : "Desativado";
    const corAtual = modoExibicao === "embed"
        ? (TicketVisual.corValida(painel.cor) ? TicketVisual.normalizarCor(painel.cor) : TicketVisual.COR_PADRAO)
        : TicketVisual.corPersonalizada(painel);

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("ticket_voltar_lista").setLabel('Voltar').setEmoji(eAuto("_back_emoji")).setStyle(2)
    );

    const selectOptions = [
        { label: "Editar", value: `editar_${painelId}`, emoji: eAuto("_lapis_emoji"), description: "Editar titulo, descricao, banner e cor" },
        { label: "Categorias", value: `categorias_${painelId}`, emoji: eAuto("_folder_emoji"), description: "Gerenciar funcoes do ticket" },
        { label: "Horario de Atendimento", value: `horario_${painelId}`, emoji: eAuto("relogio"), description: "Dias, horas e abertura fora do horario" },
        { label: "Sistemas do Ticket", value: `sistemas_${painelId}`, emoji: eAuto("ticketpanel"), description: "Verificação, motivo ao abrir/fechar e Vera (IA)" },
        { label: "Mensagens do Ticket", value: `mensagens_${painelId}`, emoji: eAuto("receipt"), description: "Personalizar mensagens de abertura, atendimento e fechamento" },
        { label: "Alterar modo de exibicao", value: `exibicao_${painelId}`, emoji: eAuto("_lapis_emoji"), description: `Atual: ${modoExibicao === "embed" ? "Embed" : "Component V2"}` },
        { label: "Apagar", value: `apagar_${painelId}`, emoji: eAuto("_trash_emoji"), description: "Deletar este painel" },
        { label: "Enviar", value: `enviar_${painelId}`, emoji: eAuto("_send_emoji"), description: "Postar ticket em um canal" },
        { label: "Sincronizar", value: `sincronizar_${painelId}`, emoji: eAuto("atualizacoes"), description: "Atualizar mensagens postadas" }
    ];

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Ticket > ${painel.titulo}` },
        { type: 14 },
        { type: 10, content: `## Gerenciar: ${painel.titulo}` },
        { type: 14 },
        { type: 10, content: `### Informacoes Gerais` },
        { type: 10, content: `> **Categorias Criadas:** \`${funcoesArray.length}\`\n> **Modo de Exibicao:** \`${modoExibicao === "embed" ? "Embed" : "Component V2"}\`\n> **Mensagens Postadas:** \`${mensagensPostadas}\`\n> **Cor:** ${corAtual ? `\`${corAtual}\`` : "`Padrao do bot`"}` },
        { type: 10, content: `### Sistemas\n> **Verificação Obrigatória:** \`${st(sis.verif)}\`\n> **Motivo ao Abrir:** \`${st(sis.abrir)}\`\n> **Motivo ao Fechar:** \`${st(sis.fechar)}\`\n> **Vera (IA):** \`${veraOn ? "Ligada" : "Desligada"}\`` },
        { type: 14 },
        { type: 1, components: [{ type: 3, custom_id: "ticket_acoes_select", placeholder: "Selecione uma opcao...", options: selectOptions }] },
        { type: 1, components: [{ type: 2, style: 2, label: `Ver Preview`, custom_id: `ticket_preview_${painelId}`, emoji: eAuto("visivel") }] }
    ).with({ components: [rowVoltar], flags: [64] });

    try {
        await interaction.update(containerContent);
    } catch {
        try { await interaction.editReply(containerContent); } catch { await interaction.reply(containerContent); }
    }
}


module.exports = { painelTicket, ModalCriarPainelTicket, HandleCriarPainelTicket, PaginaGerenciarPainel };
