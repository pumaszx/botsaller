const { ButtonBuilder, ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js")
const { eAuto } = require("./EmojiAuto");
const { tickets } = require("../DataBaseJson")
const { res } = require("../res")
const emojis = require("../DataBaseJson/emojis.json")
const TicketVisual = require("./TicketVisual");

const Emojis = { get: (name) => emojis[name] || "" };

// ─────────────────────────────────────────────────────────────────────────────
// TICKET > CATEGORIAS
//   Adicionar / Editar (nome, descricao e EMOJI) / Remover
//   Cliques do "Editar" tratados em Eventos/Sistema De Configuracao/ticketCategorias.js
// ─────────────────────────────────────────────────────────────────────────────

function linhaCategoria(f) {
    const em = TicketVisual.paraTexto(TicketVisual.parse(f.emoji));
    return `> ${em ? `${em} ` : ""}**${f.nome}** - ${f.descricao?.substring(0, 30) || "Sem desc"}...`;
}

// Tela de categorias (reaproveitada por listar / adicionar / editar / remover).
function paginaCategoriasPayload(painelId, aviso) {
    const painel = tickets.get(`tickets.paineis.${painelId}`);
    const funcoes = painel?.funcoes || {};
    const funcoesArray = Object.keys(funcoes);

    const funcoesText = funcoesArray.length > 0
        ? funcoesArray.map(f => linhaCategoria(funcoes[f])).join("\n")
        : "> *Nenhuma categoria criada*";

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`ticket_gerenciar_${painelId}`).setLabel('Voltar').setEmoji(eAuto("_back_emoji")).setStyle(2)
    );

    const comps = [
        { type: 10, content: `-# Painel > Ticket > ${painel?.titulo || "Painel"} > Categorias` },
        { type: 14 },
    ];
    if (aviso) comps.push({ type: 10, content: aviso }, { type: 14 });
    comps.push(
        { type: 10, content: `## Categorias` },
        { type: 14 },
        { type: 10, content: `**Categorias (${funcoesArray.length}):**\n${funcoesText}` },
        { type: 14 },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: `Adicionar`, custom_id: `ticket_addfuncao_${painelId}`, emoji: eAuto("_add_emoji") },
                { type: 2, style: 2, label: `Editar`, custom_id: `ticket_editfuncao_${painelId}`, emoji: eAuto("_lapis_emoji"), disabled: funcoesArray.length === 0 },
                { type: 2, style: 2, label: `Remover`, custom_id: `ticket_remfuncao_${painelId}`, emoji: eAuto("_trash_emoji"), disabled: funcoesArray.length === 0 }
            ]
        }
    );

    return res.main(...comps).with({ components: [rowVoltar], flags: [64] });
}

async function PaginaCategorias(interaction, painelId) {
    await interaction.update(paginaCategoriasPayload(painelId));
}


async function ModalAddFuncaoTicket(interaction, painelId) {
    const modal = new ModalBuilder()
        .setCustomId(`modal_addfuncao_${painelId}`)
        .setTitle('Adicionar Categoria')
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('funcao_nome').setLabel('Nome da Categoria')
                    .setPlaceholder('Ex: Suporte, Duvidas, Compras').setStyle(TextInputStyle.Short).setMaxLength(32).setRequired(true)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('funcao_desc').setLabel('Descricao')
                    .setPlaceholder('Descricao que aparece ao abrir ticket').setStyle(TextInputStyle.Paragraph).setMaxLength(1024).setRequired(true)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('funcao_emoji').setLabel('Emoji (Unicode, personalizado ou ID)')
                    .setPlaceholder('Ex: 🎫  ou  <:nome:123456789012345678>  ou só o ID do emoji').setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(false)
            )
        );
    await interaction.showModal(modal);
}



async function HandleAddFuncaoTicket(interaction, painelId) {
    const nome = interaction.fields.getTextInputValue('funcao_nome').trim();
    const desc = interaction.fields.getTextInputValue('funcao_desc');
    const emojiBruto = interaction.fields.getTextInputValue('funcao_emoji');

    // O Discord so da 3s para responder o formulario e a validacao do emoji pode consultar a rede: responde antes.
    await interaction.deferUpdate();
    const emoji = await TicketVisual.resolver(emojiBruto, { guild: interaction.guild, client: interaction.client });
    if (!emoji.ok) {
        return interaction.followUp({ content: `${Emojis.get('negative')} | ${emoji.erro}`, ephemeral: true });
    }

    const existentes = tickets.get(`tickets.paineis.${painelId}.funcoes`) || {};
    const funcaoId = TicketVisual.gerarChaveCategoria(nome, existentes);

    tickets.set(`tickets.paineis.${painelId}.funcoes.${funcaoId}`, { nome, descricao: desc, emoji: emoji.salvo });

    await interaction.editReply(paginaCategoriasPayload(painelId, `${Emojis.get(`checker`)} | Categoria **${nome}** adicionada!`));
}


// ───────────────────────────── editar categoria (nome, descricao, emoji) ─────────────────────────────

async function PaginaEditarFuncao(interaction, painelId) {
    const painel = tickets.get(`tickets.paineis.${painelId}`);
    const funcoes = painel?.funcoes || {};
    const funcoesArray = Object.keys(funcoes);

    if (funcoesArray.length === 0) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Este painel nao tem categorias para editar!`, ephemeral: true });
    }

    // sem o emoji da categoria nas opcoes do painel de admin: um emoji ruim aqui derrubaria a propria tela de edicao
    const selectOptions = funcoesArray.slice(0, 25).map(f => ({
        label: String(funcoes[f].nome || f).slice(0, 100),
        description: String(funcoes[f].descricao || "").substring(0, 50) || "Editar categoria",
        value: `${painelId}::${f}`,
        emoji: eAuto("_lapis_emoji")
    }));

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`ticket_categorias_${painelId}`).setLabel(`Voltar`).setEmoji(eAuto("_back_emoji")).setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Ticket > ${painel.titulo} > Categorias > Editar` },
        { type: 14 },
        { type: 10, content: `## Editar Categoria` },
        { type: 10, content: `> Selecione a categoria que deseja editar (nome, descricao e emoji):` },
        { type: 14 },
        { type: 1, components: [{ type: 3, custom_id: "ticket_select_editfuncao", placeholder: "Selecione uma categoria", options: selectOptions }] }
    ).with({ components: [rowVoltar], flags: [64] });

    await interaction.update(containerContent);
}


async function ModalEditarFuncao(interaction, painelId, funcaoId) {
    const funcao = tickets.get(`tickets.paineis.${painelId}.funcoes.${funcaoId}`);
    if (!funcao) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Categoria nao encontrada!`, ephemeral: true });
    }

    const modal = new ModalBuilder()
        .setCustomId(`modal_editfuncao::${painelId}::${funcaoId}`)
        .setTitle('Editar Categoria')
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('funcao_nome').setLabel('Nome da Categoria')
                    .setStyle(TextInputStyle.Short).setMaxLength(32).setRequired(true).setValue(String(funcao.nome || "").slice(0, 32))
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('funcao_desc').setLabel('Descricao')
                    .setStyle(TextInputStyle.Paragraph).setMaxLength(1024).setRequired(true).setValue(String(funcao.descricao || "").slice(0, 1024))
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('funcao_emoji').setLabel('Emoji (vazio = sem emoji)')
                    .setPlaceholder('Ex: 🎫  ou  <:nome:123456789012345678>  ou só o ID do emoji').setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(false)
                    .setValue(TicketVisual.paraTexto(TicketVisual.parse(funcao.emoji)).slice(0, 100))
            )
        );
    await interaction.showModal(modal);
}


async function HandleEditarFuncao(interaction, painelId, funcaoId) {
    const atual = tickets.get(`tickets.paineis.${painelId}.funcoes.${funcaoId}`);
    if (!atual) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Categoria nao encontrada!`, ephemeral: true });
    }

    const nome = interaction.fields.getTextInputValue('funcao_nome').trim();
    const desc = interaction.fields.getTextInputValue('funcao_desc');
    const emojiBruto = interaction.fields.getTextInputValue('funcao_emoji');

    await interaction.deferUpdate();
    const emoji = await TicketVisual.resolver(emojiBruto, { guild: interaction.guild, client: interaction.client });
    if (!emoji.ok) {
        return interaction.followUp({ content: `${Emojis.get('negative')} | ${emoji.erro}`, ephemeral: true });
    }

    // a chave interna (funcaoId) nao muda: os botoes/menus ja postados continuam funcionando
    tickets.set(`tickets.paineis.${painelId}.funcoes.${funcaoId}`, { ...atual, nome, descricao: desc, emoji: emoji.salvo });

    await interaction.editReply(paginaCategoriasPayload(
        painelId,
        `${Emojis.get(`checker`)} | Categoria **${nome}** atualizada!\n> -# Use **Sincronizar** no painel para atualizar as mensagens ja postadas.`
    ));
}


// ───────────────────────────── remover categoria ─────────────────────────────

async function PaginaRemoverFuncao(interaction, painelId) {
    const painel = tickets.get(`tickets.paineis.${painelId}`);
    const funcoes = painel?.funcoes || {};
    const funcoesArray = Object.keys(funcoes);

    if (funcoesArray.length === 0) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Este painel nao tem categorias para remover!`, ephemeral: true });
    }

    // separador "::" (antes era "_": categoria com mais de uma palavra, ex. suporte_tecnico, nao era removida)
    const selectOptions = funcoesArray.slice(0, 25).map(f => ({
        label: String(funcoes[f].nome || f).slice(0, 100),
        value: `${painelId}::${f}`,
        emoji: eAuto("ticketpanel")
    }));

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`ticket_categorias_${painelId}`).setLabel(`Voltar`).setEmoji(eAuto("_back_emoji")).setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Ticket > Remover Categoria` },
        { type: 14 },
        { type: 10, content: `## Remover Categoria` },
        { type: 10, content: `> Selecione a categoria que deseja remover:` },
        { type: 14 },
        { type: 1, components: [{ type: 3, custom_id: "ticket_select_remfuncao", placeholder: "Selecione uma categoria", options: selectOptions }] }
    ).with({ components: [rowVoltar], flags: [64] });

    await interaction.update(containerContent);
}



async function HandleRemoverFuncao(interaction, painelId, funcaoId) {
    tickets.delete(`tickets.paineis.${painelId}.funcoes.${funcaoId}`);

    await interaction.deferUpdate();
    await interaction.editReply(paginaCategoriasPayload(painelId, `${Emojis.get(`checker`)} | Categoria removida com sucesso!`));
}

module.exports = {
    PaginaCategorias, ModalAddFuncaoTicket, HandleAddFuncaoTicket, PaginaRemoverFuncao, HandleRemoverFuncao,
    PaginaEditarFuncao, ModalEditarFuncao, HandleEditarFuncao,
};
