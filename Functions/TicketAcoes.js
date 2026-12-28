const { ButtonBuilder, ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, EmbedBuilder, MessageFlags } = require("discord.js")
const { eAuto } = require("./EmojiAuto");
const { tickets } = require("../DataBaseJson")
const { container, containerEphemeral } = require("../res")
const emojis = require("../DataBaseJson/emojis.json")
const TicketVisual = require("./TicketVisual");

const Emojis = { get: (name) => emojis[name] || "" };

// ─────────────────────────────────────────────────────────────────────────────
// MENSAGEM PUBLICA DO PAINEL (usada por Preview, Postar e Sincronizar - antes eram 3 copias do mesmo codigo)
//   - modo "embed":     embed com a cor do painel (painel.cor)
//   - modo "container": container (Components V2) com a faixa lateral na cor do painel; sem cor escolhida
//                       usa a cor padrao do bot (/panel > Personalizar > Cores)
//   - emoji da categoria: botao (1 categoria) ou opcao do menu (varias categorias)
// opts.preview: versao efemera e desabilitada | opts.semEmoji: sem emojis das categorias (plano B)
// ─────────────────────────────────────────────────────────────────────────────
function montarPainelPublico(painelId, painel, opts = {}) {
    const { preview = false, semEmoji = false } = opts;
    const funcoes = painel.funcoes || {};
    const ids = Object.keys(funcoes);
    const modo = painel.modoExibicao === "container" ? "container" : "embed";
    const usarBotao = ids.length === 1;
    // semEmoji: false = tudo | "personalizados" = tira so os emojis personalizados das categorias (Unicode fica) | true = tira todos
    const tirar = (f) => semEmoji === true || (semEmoji === "personalizados" && TicketVisual.ehPersonalizado(f.emoji));
    const emojiBotao = (f) => (semEmoji === true ? undefined : tirar(f) ? eAuto("ticketpanel") : TicketVisual.paraComponente(f.emoji, eAuto("ticketpanel")));
    const emojiOpcao = (f) => (tirar(f) ? undefined : TicketVisual.paraComponente(f.emoji));

    let linha;
    if (usarBotao) {
        const f = funcoes[ids[0]];
        const botao = {
            type: 2, style: 2,
            label: String(f.nome || "Abrir ticket").slice(0, 80),
            custom_id: preview ? "preview_disabled" : `AbrirTicket::${painelId}::${ids[0]}`,
        };
        const em = emojiBotao(f);
        if (em) botao.emoji = em;
        if (preview) botao.disabled = true;
        linha = { type: 1, components: [botao] };
    } else {
        const opcoes = ids.slice(0, 25).map((id) => {
            const f = funcoes[id];
            const op = {
                label: String(f.nome || id).slice(0, 100),
                description: String(f.descricao || "").substring(0, 50) || "Abrir ticket",
                value: `abrirticket::${painelId}::${id}`,
            };
            const em = emojiOpcao(f);
            if (em) op.emoji = em;
            return op;
        });
        const menu = { type: 3, custom_id: `ticket_abrir_select_${painelId}`, placeholder: "Selecione uma opcao para abrir ticket", options: opcoes };
        if (preview) menu.disabled = true;
        linha = { type: 1, components: [menu] };
    }

    if (modo === "container") {
        const components = [
            { type: 10, content: `# ${painel.titulo}` },
            { type: 14 },
            { type: 10, content: painel.descricao || "Sem descricao" },
            { type: 14 },
        ];
        if (painel.banner && String(painel.banner).startsWith("http")) {
            components.push({ type: 12, items: [{ media: { url: String(painel.banner).trim() }, spoiler: false }] });
            components.push({ type: 14 });
        }
        components.push(linha);
        const cor = TicketVisual.corPersonalizada(painel); // null = cor padrao do bot
        return preview ? containerEphemeral(cor, ...components) : container(cor, ...components);
    }

    const embed = new EmbedBuilder()
        .setTitle(painel.titulo)
        .setDescription(painel.descricao)
        .setColor(TicketVisual.corValida(painel.cor) ? TicketVisual.normalizarCor(painel.cor) : TicketVisual.COR_PADRAO);
    if (painel.banner) embed.setImage(painel.banner);
    if (painel.icone) embed.setThumbnail(painel.icone);
    const payload = { embeds: [embed], components: [linha] };
    if (preview) payload.flags = MessageFlags.Ephemeral;
    return payload;
}

// Executa fn(opts) e, se o Discord recusar por causa de emoji, tenta de novo em dois passos:
//   1) sem os emojis PERSONALIZADOS das categorias (os Unicode continuam);
//   2) se ainda assim recusar, sem nenhum emoji de categoria.
// Antes, um unico emoji personalizado ruim fazia o painel perder TODOS os emojis (inclusive os Unicode).
// Retorna { resultado, semEmoji } (semEmoji: false | "personalizados" | true).
async function comPlanoB(fn) {
    try {
        return { resultado: await fn({ semEmoji: false }), semEmoji: false };
    } catch (err) {
        if (!TicketVisual.ehErroEmoji(err)) throw err;
        console.warn("[Ticket] Emoji de categoria recusado pelo Discord:", err && err.message, JSON.stringify((err && err.rawError && err.rawError.errors) || {}));
    }
    try {
        return { resultado: await fn({ semEmoji: "personalizados" }), semEmoji: "personalizados" };
    } catch (err) {
        if (!TicketVisual.ehErroEmoji(err)) throw err;
        console.warn("[Ticket] Ainda recusado sem os personalizados, tentando sem nenhum emoji:", err && err.message);
        return { resultado: await fn({ semEmoji: true }), semEmoji: true };
    }
}

const AVISO_SEM_EMOJI = "\n> -# Algum emoji de categoria não pôde ser usado pelo bot e foi omitido. Troque-o em Categorias > Editar.";

async function PreviewTicket(interaction, painelId) {
    const painel = tickets.get(`tickets.paineis.${painelId}`);
    if (!painel) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Painel nao encontrado!`, ephemeral: true });
    }

    if (Object.keys(painel.funcoes || {}).length === 0) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Adicione pelo menos uma categoria antes de ver o preview!`, ephemeral: true });
    }

    const { semEmoji } = await comPlanoB(async (o) => interaction.reply(montarPainelPublico(painelId, painel, { preview: true, ...o })));
    if (semEmoji) await interaction.followUp({ content: `${Emojis.get(`negative`)} | Algum emoji de categoria nao pode ser usado pelo bot (esta no preview sem ele). Troque em Categorias > Editar.`, ephemeral: true }).catch(() => {});
}


async function AlternarExibicao(interaction, painelId) {
    const painel = tickets.get(`tickets.paineis.${painelId}`);
    if (!painel) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Painel nao encontrado!`, ephemeral: true });
    }

    const modoAtual = painel.modoExibicao || "embed";
    const novoModo = modoAtual === "embed" ? "container" : "embed";

    tickets.set(`tickets.paineis.${painelId}.modoExibicao`, novoModo);

    await interaction.deferUpdate();

    const { PaginaGerenciarPainel } = require("./PainelTickets.js");
    await interaction.followUp({ content: `${Emojis.get(`checker`)} | Modo de exibicao alterado para **${novoModo === "embed" ? "Embed" : "Component V2"}**!`, ephemeral: true });

    // Redesenha a pagina do painel (a mesma tela de sempre, com "Sistemas do Ticket" e tudo) via editReply.
    await PaginaGerenciarPainel(interaction, painelId);
}


async function HandleDeletarPainel(interaction, painelId) {
    const painel = tickets.get(`tickets.paineis.${painelId}`);
    if (!painel) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Painel nao encontrado!`, ephemeral: true });
    }

    const titulo = painel.titulo;
    tickets.delete(`tickets.paineis.${painelId}`);

    await interaction.deferUpdate();
    
    const { painelTicket } = require("./PainelTickets.js");
    await interaction.followUp({ content: `${Emojis.get(`checker`)} | Painel **${titulo}** deletado com sucesso!`, ephemeral: true });
    await painelTicket(interaction);
}


async function ModalEditarPainel(interaction, painelId) {
    const painel = tickets.get(`tickets.paineis.${painelId}`);
    if (!painel) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Painel nao encontrado!`, ephemeral: true });
    }

    const modal = new ModalBuilder()
        .setCustomId(`modal_editar_${painelId}`)
        .setTitle('Editar Ticket')
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('ticket_titulo').setLabel('Titulo')
                    .setPlaceholder('Digite o titulo do painel').setStyle(TextInputStyle.Short).setMaxLength(256).setRequired(true).setValue(painel.titulo || "")
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('ticket_descricao').setLabel('Descricao')
                    .setPlaceholder('Digite a descricao do painel').setStyle(TextInputStyle.Paragraph).setMaxLength(4000).setRequired(true).setValue(painel.descricao || "")
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('ticket_banner').setLabel('Banner (opcional, vazio remove)')
                    .setPlaceholder('Coloque a URL do banner').setStyle(TextInputStyle.Short).setRequired(false).setValue(painel.banner || "")
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('ticket_cor').setLabel('Cor do embed/container (hex)')
                    .setPlaceholder('Ex: #FF5555 (vazio = cor padrao)').setStyle(TextInputStyle.Short).setMinLength(0).setMaxLength(7).setRequired(false)
                    .setValue(painel.corDefinida && TicketVisual.corValida(painel.cor) ? TicketVisual.normalizarCor(painel.cor) : "")
            )
        );
    await interaction.showModal(modal);
}


async function HandleEditarPainel(interaction, painelId) {
    try {
        const titulo = interaction.fields.getTextInputValue('ticket_titulo');
        const descricao = interaction.fields.getTextInputValue('ticket_descricao');
        const banner = interaction.fields.getTextInputValue(`ticket_banner`).trim();
        // modal antigo (aberto antes da atualizacao) nao tem o campo de cor: nesse caso a cor nao muda
        let corTexto = null;
        try { corTexto = interaction.fields.getTextInputValue('ticket_cor').trim(); } catch { corTexto = null; }

        const urlRegex = /^(https?:\/\/[^\s]+)$/;

        if (banner && !urlRegex.test(banner)) {
            return interaction.reply({ content: `${Emojis.get(`negative`)} | URL do banner invalida!`, ephemeral: true });
        }
        if (corTexto && !TicketVisual.corValida(corTexto)) {
            return interaction.reply({ content: `${Emojis.get(`negative`)} | Cor invalida! Use o formato hexadecimal, por exemplo **#FF5555**. Deixe vazio para usar a cor padrao.`, ephemeral: true });
        }

        tickets.set(`tickets.paineis.${painelId}.titulo`, titulo);
        tickets.set(`tickets.paineis.${painelId}.descricao`, descricao);

        if (banner) tickets.set(`tickets.paineis.${painelId}.banner`, banner);
        else tickets.delete(`tickets.paineis.${painelId}.banner`);

        if (corTexto !== null) {
            if (corTexto) {
                tickets.set(`tickets.paineis.${painelId}.cor`, TicketVisual.normalizarCor(corTexto));
                tickets.set(`tickets.paineis.${painelId}.corDefinida`, true);
            } else {
                tickets.set(`tickets.paineis.${painelId}.cor`, TicketVisual.COR_PADRAO);
                tickets.set(`tickets.paineis.${painelId}.corDefinida`, false);
            }
        }

        await interaction.reply({ content: `${Emojis.get(`checker`)} | Painel atualizado com sucesso!\n> -# Para refletir nas mensagens ja postadas, use **Sincronizar**.`, ephemeral: true });
    } catch (error) {
        console.error("Erro no HandleEditarPainel:", error);
        try {
            await interaction.reply({ content: `${Emojis.get(`negative`)} | Erro ao atualizar painel!`, ephemeral: true });
        } catch {}
    }
}


async function PostarTicket(interaction, painelId, channel) {
    try {
        const painel = tickets.get(`tickets.paineis.${painelId}`);
        if (!painel) {
            return interaction.editReply({ content: `${Emojis.get(`negative`)} | Painel nao encontrado!` });
        }

        if (Object.keys(painel.funcoes || {}).length === 0) {
            return interaction.editReply({ content: `${Emojis.get(`negative`)} | Adicione pelo menos uma categoria antes de postar!` });
        }

        const { resultado: mensagem, semEmoji } = await comPlanoB(async (o) => channel.send(montarPainelPublico(painelId, painel, o)));

        const mensagens = painel.mensagens || [];
        mensagens.push({ messageId: mensagem.id, channelId: channel.id });
        tickets.set(`tickets.paineis.${painelId}.mensagens`, mensagens);

        await interaction.editReply({ content: `${Emojis.get(`checker`)} | Ticket postado com sucesso no canal <#${channel.id}>!${semEmoji ? AVISO_SEM_EMOJI : ""}` });
    } catch (error) {
        console.error("Erro ao postar:", error);
        await interaction.editReply({ content: `${Emojis.get(`negative`) || '⚠️'} | Ocorreu um erro da nossa parte ao publicar o painel. Acesse https://discord.gg/fluxpps e fale com a equipe.` });
    }
}


// Atualiza as mensagens ja postadas de um painel de ticket. Nao depende de interacao
// (usada pelo botao "Sincronizar" do painel e pelos comandos /sincronizar e /sincronizar_all).
async function AtualizarPainelTicket(client, painelId) {
    const painel = tickets.get(`tickets.paineis.${painelId}`);
    if (!painel) return { encontrado: false, atualizadas: 0, erros: 0, total: 0, semEmoji: 0 };

    const mensagens = painel.mensagens || [];
    if (mensagens.length === 0) return { encontrado: true, atualizadas: 0, erros: 0, total: 0, semEmoji: 0 };

    let atualizadas = 0;
    let erros = 0;
    let semEmojiTotal = 0;
    const mensagensValidas = [];

    for (const msg of mensagens) {
        try {
            const channel = await client.channels.fetch(msg.channelId);
            const message = await channel.messages.fetch(msg.messageId);

            const { semEmoji } = await comPlanoB(async (o) => message.edit(montarPainelPublico(painelId, painel, o)));
            if (semEmoji) semEmojiTotal++;

            mensagensValidas.push(msg);
            atualizadas++;
        } catch (err) {
            erros++;
        }
    }

    tickets.set(`tickets.paineis.${painelId}.mensagens`, mensagensValidas);

    return { encontrado: true, atualizadas, erros, total: mensagens.length, semEmoji: semEmojiTotal };
}

async function SincronizarTicket(interaction, painelId, client) {
    try {
        const painel = tickets.get(`tickets.paineis.${painelId}`);
        if (!painel) {
            return interaction.reply({ content: `${Emojis.get(`negative`)} | Painel nao encontrado!`, ephemeral: true });
        }

        const mensagens = painel.mensagens || [];
        if (mensagens.length === 0) {
            return interaction.reply({ content: `${Emojis.get(`negative`)} | Este painel nao tem mensagens postadas para sincronizar!`, ephemeral: true });
        }

        await interaction.deferUpdate();

        const { atualizadas, erros, semEmoji } = await AtualizarPainelTicket(client, painelId);

        await interaction.followUp({ content: `${Emojis.get(`checker`)} | Sincronizacao concluida!\n> Atualizadas: **${atualizadas}**\n> Erros/Removidas: **${erros}**${semEmoji ? AVISO_SEM_EMOJI : ""}`, ephemeral: true });
    } catch (error) {
        console.error("Erro ao sincronizar:", error);
        await interaction.followUp({ content: `${Emojis.get(`negative`) || '⚠️'} | Ocorreu um erro da nossa parte ao sincronizar. Acesse https://discord.gg/fluxpps e fale com a equipe.`, ephemeral: true });
    }
}

module.exports = { PreviewTicket, AlternarExibicao, HandleDeletarPainel, ModalEditarPainel, HandleEditarPainel, PostarTicket, SincronizarTicket, AtualizarPainelTicket, montarPainelPublico };
