// ─────────────────────────────────────────────────────────────────────────────
// TICKET - BOTOES DO NOVO LAYOUT (ids com prefixo tk_)
//
// Mensagem do ticket: Assumir / Fechar / Painel do Atendente / Painel do Usuario / Informacoes
// Painel do Atendente: assumir-liberar, renomear, add/remover usuario, lembrar usuario,
//                      resposta rapida, abrir call, gerar HTML, fechar com motivo
// Painel do Usuario:   solicitar call, chamar atendente, adicionar/remover pessoa,
//                      gerar HTML, sair do ticket
//
// O desenho (embed/container) fica em Functions/TicketUI.js
// ─────────────────────────────────────────────────────────────────────────────
const { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, StringSelectMenuBuilder, EmbedBuilder, MessageFlags } = require("discord.js");
const { eAuto } = require("../../Functions/EmojiAuto");
const { configuracao, Temporario } = require("../../DataBaseJson");
const { fecharTicket, isStaff, isAdmin, getTicketOwnerId, motivoAtivo } = require("../../Functions/TicketFechar");
const { createHtmlTranscript } = require("../../Functions/Transcript");
const { linhaLink } = require("../../Lib/DashboardTranscript");
const UI = require("../../Functions/TicketUI");
const MB = require("../../Functions/MensagensBot.js");
const TicketNome = require("../../Functions/TicketNome");
const { HandleSelecaoProdutoTicket, HandleNaoEhProdutoTicket, CUSTOM_ID_NAO: ID_NAO_PRODUTO } = require("../../Functions/TicketSelecaoProduto");

const { ID } = UI;
const EPH = MessageFlags.Ephemeral;

const COOLDOWN_CHAMAR_MS = 10 * 60 * 1000;
const COOLDOWN_CALL_MS = 5 * 60 * 1000;
const COOLDOWN_LEMBRAR_MS = 2 * 60 * 1000;
const COOLDOWN_HTML_MS = 30 * 1000;

// ───────────────────────────── contexto / utilidades ─────────────────────────────

function contexto(interaction) {
    const ch = interaction.channel;
    if (!ch) return null;
    const uiRegistro = Temporario.get(`ticket_ui_${ch.id}`);
    const ehThread = typeof ch.isThread === "function" && ch.isThread();
    if (!ehThread && !uiRegistro) return null;
    const ownerId = getTicketOwnerId(ch);
    if (!ownerId) return null;
    return {
        channel: ch,
        ticketId: ch.id,
        ownerId,
        staff: isStaff(interaction.member),
        isOwner: interaction.user.id === ownerId,
        modo: UI.modoDoTicket(ch.id),
    };
}

function categoriaDe(c) {
    return Temporario.get(`ticket_categoria_${c.ticketId}`) || c.channel.name.split("・")[0] || "Ticket";
}

function alvoStaff(c) {
    const assumido = Temporario.get(`ticket_assumido_${c.ticketId}`);
    if (assumido) return `<@${assumido}>`;
    const sup = configuracao.get("ConfigRoles.cargosup");
    return sup ? `<@&${sup}>` : "";
}

function segundosRestantes(chave, ms) {
    const ultimo = Number(Temporario.get(chave)) || 0;
    return Math.max(0, ms - (Date.now() - ultimo));
}

function idDe(texto) {
    const m = String(texto || "").match(/\d{15,25}/);
    return m ? m[0] : null;
}

function modalSimples({ id, titulo, campoId, label, placeholder, estilo = TextInputStyle.Short, obrigatorio = true, valor, max }) {
    const input = new TextInputBuilder().setCustomId(campoId).setLabel(label).setStyle(estilo).setRequired(obrigatorio);
    if (placeholder) input.setPlaceholder(placeholder);
    if (valor) input.setValue(String(valor).slice(0, max || 4000));
    if (max) input.setMaxLength(max);
    return new ModalBuilder().setCustomId(id).setTitle(titulo).addComponents(new ActionRowBuilder().addComponents(input));
}

async function transcricao(interaction, c) {
    // Alem do .html, gera a versao ONLINE (pagina da Dashboard, valida por 30 min). Sem Dashboard: `link` vem null.
    const nomeDono = c.ownerId
        ? (interaction.guild.members.cache.get(c.ownerId)?.displayName || interaction.client.users.cache.get(c.ownerId)?.username || undefined)
        : undefined;
    const { attachment, messageCount, link } = await createHtmlTranscript(c.channel, categoriaDe(c), interaction.user.tag, {
        rotulo: "Gerado por",
        online: {
            kind: "ticket",
            title: `Ticket · ${categoriaDe(c)}`,
            buyer: c.ownerId ? { id: String(c.ownerId), name: nomeDono } : undefined,
            closedBy: { id: interaction.user.id, name: interaction.member?.displayName || interaction.user.username },
        },
    });
    return { attachment, messageCount, link };
}

// ───────────────────────────── acoes compartilhadas ─────────────────────────────

async function acaoAssumir(interaction, c) {
    if (!c.staff) return { erro: "Apenas a equipe de atendimento pode assumir tickets." };
    const atual = Temporario.get(`ticket_assumido_${c.ticketId}`);
    if (atual) return { erro: `Este ticket já foi assumido por <@${atual}>.` };

    Temporario.set(`ticket_assumido_${c.ticketId}`, interaction.user.id);
    await UI.atualizarAbertura(c.channel).catch((e) => console.error("[TicketV2] atualizar abertura:", e.message));

    await c.channel.send(UI.aviso(c.modo, {
        titulo: '✔ Ticket assumido',
        texto: `**Atendente:** ${interaction.user}\n**Ticket:** ${categoriaDe(c)}\n<@${c.ownerId}> Agora o atendimento está em andamento.`,
    })).catch(() => {});

    // DM para o cliente (se as DMs estiverem abertas)
    try {
        const owner = await interaction.client.users.fetch(c.ownerId);
        await owner.send(require('../../Functions/TicketFluxLayout').dmAssumido({
            ownerId:c.ownerId,staffId:interaction.user.id,category:categoriaDe(c),guildId:interaction.guild.id,channelId:c.ticketId
        }));
    } catch {}
    return { ok: true };
}

async function acaoLiberar(interaction, c) {
    const atual = Temporario.get(`ticket_assumido_${c.ticketId}`);
    if (!atual) return { erro: "Este ticket não foi assumido por ninguém." };
    if (!c.staff) return { erro: "Apenas a equipe de atendimento pode liberar tickets." };
    if (atual !== interaction.user.id && !isAdmin(interaction.member)) {
        return { erro: `Apenas <@${atual}> ou um administrador pode liberar este ticket.` };
    }
    Temporario.delete(`ticket_assumido_${c.ticketId}`);
    await UI.atualizarAbertura(c.channel).catch((e) => console.error("[TicketV2] atualizar abertura:", e.message));
    await c.channel.send(UI.aviso(c.modo, {
        texto: `${UI.Eany("unlock", "desbloqueado")} ${interaction.user} liberou o ticket. Ele voltou para a fila de atendimento.`.trim(),
        mencoes: alvoStaff(c),
    })).catch(() => {});
    return { ok: true };
}

// Marcar como resolvido: NAO fecha o ticket, so troca o nome do topico (✅ ・resolvido・...) e o botao vira "Reabrir".
async function acaoResolver(interaction, c) {
    if (!c.staff) return { erro: "Apenas o suporte ou cargos acima podem marcar o ticket como resolvido." };
    if (Temporario.get(`ticket_resolvido_${c.ticketId}`)) return { erro: "Este ticket já está marcado como resolvido." };

    // Guarda o nome atual (ex: o do produto) para voltar a ele se o ticket for reaberto.
    if (!Temporario.get(`ticket_nome_base_${c.ticketId}`)) Temporario.set(`ticket_nome_base_${c.ticketId}`, c.channel.name);
    Temporario.set(`ticket_resolvido_${c.ticketId}`, { por: interaction.user.id, em: Date.now() });

    await UI.atualizarAbertura(c.channel).catch((e) => console.error("[TicketV2] atualizar abertura:", e.message));

    const dono = await TicketNome.dadosDono(c.channel, c.ownerId);
    const r = await TicketNome.renomear(c.channel, TicketNome.nomeResolvido(dono));
    if (!r.ok && !r.agendado) console.error("[TicketV2] Não foi possível renomear o ticket para resolvido:", r.erro?.message || r.erro);

    const nota = r.agendado
        ? `\n-# O nome do tópico será atualizado <t:${r.quando}:R> (limite do Discord: 2 renomeações a cada 10 minutos).`
        : (!r.ok ? "\n-# Não consegui renomear o tópico. Verifique se o bot tem a permissão **Gerenciar Tópicos**." : "");

    await c.channel.send(UI.aviso(c.modo, {
        titulo: "Ticket Resolvido",
        texto: `${UI.Eany("checker", "concluido", "sucesso")} ${interaction.user} marcou este ticket como resolvido.\n> Se o problema voltar, clique em **Reabrir Ticket**. Se estiver tudo certo, a equipe poderá fechá-lo.${nota}`.trim(),
        mencoes: interaction.user.id !== c.ownerId ? `<@${c.ownerId}>` : "",
    })).catch(() => {});
    return { ok: true };
}

async function acaoReabrir(interaction, c) {
    if (!c.staff && !c.isOwner) return { erro: "Apenas quem abriu o ticket ou a equipe pode reabrir o ticket." };
    if (!Temporario.get(`ticket_resolvido_${c.ticketId}`)) return { erro: "Este ticket não está marcado como resolvido." };

    Temporario.delete(`ticket_resolvido_${c.ticketId}`);
    await UI.atualizarAbertura(c.channel).catch((e) => console.error("[TicketV2] atualizar abertura:", e.message));

    // Volta ao nome de antes (produto escolhido ou nome original do ticket).
    let nomeBase = Temporario.get(`ticket_nome_base_${c.ticketId}`);
    if (!nomeBase) {
        const dono = await TicketNome.dadosDono(c.channel, c.ownerId);
        nomeBase = TicketNome.nomeProduto(categoriaDe(c), dono);
    }
    const r = await TicketNome.renomear(c.channel, nomeBase);
    if (!r.ok && !r.agendado) console.error("[TicketV2] Não foi possível restaurar o nome do ticket:", r.erro?.message || r.erro);

    const nota = r.agendado ? `\n-# O nome do tópico será restaurado <t:${r.quando}:R> (limite do Discord: 2 renomeações a cada 10 minutos).` : "";
    await c.channel.send(UI.aviso(c.modo, {
        titulo: "Ticket Reaberto",
        texto: `${UI.Eany("unlock", "desbloqueado")} ${interaction.user} reabriu este ticket.${nota}`.trim(),
        mencoes: alvoStaff(c),
    })).catch(() => {});
    return { ok: true };
}

async function acaoChamar(interaction, c) {
    const restante = segundosRestantes(`ticket_chamar_${c.ticketId}`, COOLDOWN_CHAMAR_MS);
    if (restante > 0) {
        const quando = Math.floor((Date.now() + restante) / 1000);
        return { erro: `A equipe já foi chamada recentemente. Você poderá chamar novamente <t:${quando}:R>.` };
    }
    Temporario.set(`ticket_chamar_${c.ticketId}`, Date.now());
    // Mensagem personalizavel em /panel > Personalizar > Mensagens do Bot
    await c.channel.send(MB.montar("ticket_chamar_staff", {
        ...MB.varsBase({ guild: interaction.guild, user: interaction.user }),
        alvo: alvoStaff(c),
    })).catch(() => {});
    return { ok: true };
}

async function acaoLembrar(interaction, c) {
    const restante = segundosRestantes(`ticket_lembrar_${c.ticketId}`, COOLDOWN_LEMBRAR_MS);
    if (restante > 0) return { erro: `Aguarde ${Math.ceil(restante / 1000)}s para lembrar o usuário novamente.` };

    const user = await interaction.client.users.fetch(c.ownerId).catch(() => null);
    if (!user) return { erro: "Não foi possível encontrar o dono do ticket." };

    const hora = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" })).getHours();
    const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
    try {
        await user.send(require('../../Functions/TicketFluxLayout').dmNotificado({
            category: categoriaDe(c), guildId:interaction.guild.id, channelId:c.ticketId
        }));
    } catch {
        return { erro: "Não foi possível enviar a mensagem, o usuário provavelmente bloqueou mensagens privadas." };
    }
    Temporario.set(`ticket_lembrar_${c.ticketId}`, Date.now());
    return { ok: true };
}

async function acaoGerarHtml(interaction, c, { cooldown = false } = {}) {
    if (cooldown) {
        const restante = segundosRestantes(`ticket_html_${c.ticketId}`, COOLDOWN_HTML_MS);
        if (restante > 0) return interaction.reply(UI.neg(`Aguarde ${Math.ceil(restante / 1000)}s para gerar o HTML novamente.`));
        Temporario.set(`ticket_html_${c.ticketId}`, Date.now());
    }
    await interaction.deferReply({ flags: EPH });
    try {
        const { attachment, messageCount, link } = await transcricao(interaction, c);
        const e = UI.Eany("checker", "concluido", "sucesso");
        await interaction.editReply({
            content: `${e ? `${e} | ` : ""}HTML gerado com \`${messageCount}\` mensagens. Só você está vendo este arquivo.${link ? "\nA versão online, com busca de palavras, expira em **30 minutos**." : ""}`,
            files: [attachment],
            components: link ? [linhaLink(link)] : [],
        });
    } catch (e) {
        console.error("[TicketV2] Erro ao gerar HTML:", e);
        await interaction.editReply({ content: `Erro ao gerar o HTML: ${e.message}` }).catch(() => {});
    }
}

async function abrirCallPeloStaff(interaction, c) {
    if (UI.callAtual(c.channel)) {
        const atual = UI.callAtual(c.channel);
        return interaction.reply(UI.neg(`Já existe uma call aberta para este ticket: <#${atual.id}>`));
    }
    await interaction.deferReply({ flags: EPH });
    try {
        const owner = await interaction.client.users.fetch(c.ownerId);
        const canal = await UI.criarCall(c.channel, owner, interaction.member);
        const link = UI.linkCanal(interaction.guild.id, canal.id);
        await c.channel.send(UI.aviso(c.modo, {
            titulo: "Call Aberta",
            texto: `${interaction.user} abriu uma call de atendimento para <@${c.ownerId}>.\n> **Canal:** <#${canal.id}>`,
            mencoes: `<@${c.ownerId}>`,
            rows: [UI.row(
                UI.btn({ label: "Entrar na Call", url: link }),
                UI.btn({ id: ID.callEncerrar, label: "Encerrar Call", estilo: 4, emoji: ["_trash_emoji", "lixeira"] })
            )],
        })).catch(() => {});
        await interaction.editReply({ content: `Call criada: <#${canal.id}>` });
    } catch (e) {
        console.error("[TicketV2] Erro ao criar call:", e);
        await interaction.editReply({ content: `Não foi possível criar a call: ${e.message}. Verifique se o bot tem a permissão **Gerenciar Canais**.` }).catch(() => {});
    }
}

// ───────────────────────────── botoes ─────────────────────────────

async function botao(interaction, id) {
    // Botao "Nao e sobre um produto" (Functions/TicketSelecaoProduto.js): apaga a mensagem do select
    if (id === ID_NAO_PRODUTO) return HandleNaoEhProdutoTicket(interaction);

    const c = contexto(interaction);
    if (!c) return interaction.reply(UI.neg("Esta ação só funciona dentro de um ticket."));

    switch (id) {
        // ── mensagem principal ──
        case ID.assumir: {
            if (!c.staff) return interaction.reply(UI.neg("Apenas a equipe de atendimento pode assumir tickets."));
            await interaction.deferUpdate();
            const r = await acaoAssumir(interaction, c);
            if (r.erro) await interaction.followUp(UI.neg(r.erro)).catch(() => {});
            return;
        }
        case ID.liberar: {
            if (!c.staff) return interaction.reply(UI.neg("Apenas a equipe de atendimento pode liberar tickets."));
            await interaction.deferUpdate();
            const r = await acaoLiberar(interaction, c);
            if (r.erro) await interaction.followUp(UI.neg(r.erro)).catch(() => {});
            return;
        }
        case ID.fechar:
        case ID.aFechar: {
            if (c.staff) {
                // Sistema de motivo desligado (/panel > Ticket > ticket > Motivo ao Fechar): fecha direto
                if (!motivoAtivo(c.channel)) {
                    await interaction.deferReply({ flags: EPH }).catch(() => {});
                    await fecharTicket(interaction, {});
                    return;
                }
                return interaction.showModal(modalSimples({
                    id: ID.mFechar,
                    titulo: "Fechar Ticket",
                    campoId: "motivo",
                    label: "Motivo do fechamento (opcional)",
                    placeholder: "Ex: Problema resolvido / Sem resposta do cliente",
                    estilo: TextInputStyle.Paragraph,
                    obrigatorio: false,
                    max: 500,
                }));
            }
            if (c.isOwner && id === ID.fechar) {
                return interaction.reply({
                    content: "Tem certeza que deseja encerrar este ticket? Essa ação não pode ser desfeita. Você receberá o HTML do atendimento por DM.",
                    components: [UI.row(
                        UI.btn({ id: ID.fecharSim, label: "Sim, encerrar", estilo: 4 }),
                        UI.btn({ id: ID.fecharNao, label: "Cancelar", estilo: 2 })
                    )],
                    flags: EPH,
                });
            }
            return interaction.reply(UI.neg("Apenas quem abriu o ticket ou a equipe pode fechá-lo."));
        }
        case ID.fecharNao:
            return interaction.update({ content: "Encerramento cancelado.", components: [] });
        case ID.fecharSim: {
            if (!c.isOwner && !c.staff) return interaction.update({ content: "Apenas quem abriu o ticket pode encerrá-lo.", components: [] });
            await interaction.update({ content: "Encerrando ticket...", components: [] }).catch(() => {});
            await fecharTicket(interaction, { motivo: c.staff && !c.isOwner ? undefined : "Encerrado pelo próprio cliente." });
            return;
        }
        case ID.resolvido: {
            if (!c.staff) return interaction.reply(UI.neg("Apenas o suporte ou cargos acima podem marcar o ticket como resolvido."));
            await interaction.deferUpdate();
            const r = await acaoResolver(interaction, c);
            if (r.erro) await interaction.followUp(UI.neg(r.erro)).catch(() => {});
            return;
        }
        case ID.reabrir: {
            if (!c.staff && !c.isOwner) return interaction.reply(UI.neg("Apenas quem abriu o ticket ou a equipe pode reabrir o ticket."));
            await interaction.deferUpdate();
            const r = await acaoReabrir(interaction, c);
            if (r.erro) await interaction.followUp(UI.neg(r.erro)).catch(() => {});
            return;
        }
        case ID.painelStaff: {
            if (!c.staff) return interaction.reply(UI.neg("Você não tem permissão para acessar o Painel do Atendente."));
            return interaction.reply(UI.painelAtendente({ channel: c.channel, ownerId: c.ownerId }));
        }
        case ID.painelUser: {
            if (!c.isOwner) return interaction.reply(UI.neg("Apenas quem abriu o ticket pode usar o Painel do Usuário."));
            return interaction.reply(UI.painelUsuario({ channel: c.channel }));
        }
        case ID.info:
            return interaction.reply(UI.painelInfo({ channel: c.channel, ownerId: c.ownerId }));
    }

    // ── painel do atendente ──
    if (id.startsWith("tk_a_")) {
        if (!c.staff) return interaction.reply(UI.neg("Você não tem permissão para fazer isso."));
        switch (id) {
            case ID.aAssumir: {
                await interaction.deferUpdate();
                const assumido = Temporario.get(`ticket_assumido_${c.ticketId}`);
                const r = assumido ? await acaoLiberar(interaction, c) : await acaoAssumir(interaction, c);
                if (r.erro) await interaction.followUp(UI.neg(r.erro)).catch(() => {});
                await interaction.editReply(UI.painelAtendente({ channel: c.channel, ownerId: c.ownerId })).catch(() => {});
                return;
            }
            case ID.aRenomear:
                return interaction.showModal(modalSimples({
                    id: ID.mRenomear, titulo: "Renomear Ticket", campoId: "nome", label: "Novo nome do ticket",
                    placeholder: "Digite o novo nome...", valor: c.channel.name, max: 100,
                }));
            case ID.aAdd:
                return interaction.showModal(modalSimples({
                    id: ID.mAAdd, titulo: "Adicionar Usuário", campoId: "usuario", label: "ID do usuário",
                    placeholder: "Digite o ID do usuário para adicionar...",
                }));
            case ID.aRem:
                return interaction.showModal(modalSimples({
                    id: ID.mARem, titulo: "Remover Usuário", campoId: "usuario", label: "ID do usuário",
                    placeholder: "Digite o ID do usuário para remover...",
                }));
            case ID.aLembrar: {
                const r = await acaoLembrar(interaction, c);
                return interaction.reply(r.erro ? UI.neg(r.erro) : UI.ok("Notificação enviada por DM ao criador do ticket."));
            }
            case ID.aResposta: {
                const menu = new StringSelectMenuBuilder()
                    .setCustomId(ID.selResposta)
                    .setPlaceholder("Escolha a mensagem para enviar ao cliente...")
                    .addOptions(Object.entries(UI.RESPOSTAS_RAPIDAS).map(([valor, r]) => ({
                        label: r.label, emoji: eAuto("_messages_emoji"), description: r.texto.slice(0, 90), value: valor,
                    })));
                return interaction.reply({
                    content: "**Resposta rápida**\n> A mensagem será enviada no ticket mencionando o cliente.",
                    components: [new ActionRowBuilder().addComponents(menu)],
                    flags: EPH,
                });
            }
            case ID.aCall:
                return abrirCallPeloStaff(interaction, c);
            case ID.aTranscript:
                return acaoGerarHtml(interaction, c);
        }
        return;
    }

    // ── painel do usuario ──
    if (id.startsWith("tk_u_")) {
        if (!c.isOwner) return interaction.reply(UI.neg("Apenas quem abriu o ticket pode usar o Painel do Usuário."));
        switch (id) {
            case ID.uCall: {
                const existente = UI.callAtual(c.channel);
                if (existente) return interaction.reply(UI.neg(`Já existe uma call aberta para este ticket: <#${existente.id}>`));
                const restante = segundosRestantes(`ticket_callreq_${c.ticketId}`, COOLDOWN_CALL_MS);
                if (restante > 0) {
                    const quando = Math.floor((Date.now() + restante) / 1000);
                    return interaction.reply(UI.neg(`Você já solicitou uma call recentemente. Tente novamente <t:${quando}:R>.`));
                }
                Temporario.set(`ticket_callreq_${c.ticketId}`, Date.now());
                await c.channel.send(UI.aviso(c.modo, {
                    titulo: "Solicitação de Call",
                    texto: `${interaction.user} solicitou uma call de atendimento.\nUm membro da equipe pode aceitar ou recusar abaixo.`,
                    mencoes: alvoStaff(c),
                    rows: [UI.row(
                        UI.btn({ id: ID.callAceitar, label: "Aceitar Call", estilo: 3, emoji: ["checker", "concluido", "sucesso"] }),
                        UI.btn({ id: ID.callRecusar, label: "Recusar", estilo: 4, emoji: ["negative", "erro"] })
                    )],
                }));
                return interaction.reply(UI.ok("Solicitação enviada! Aguarde a equipe aceitar a call."));
            }
            case ID.uChamar: {
                const r = await acaoChamar(interaction, c);
                return interaction.reply(r.erro ? UI.neg(r.erro) : UI.ok("A equipe foi avisada, aguarde o atendimento."));
            }
            case ID.uAdd:
                return interaction.showModal(modalSimples({
                    id: ID.mUAdd, titulo: "Adicionar Pessoa", campoId: "usuario", label: "ID do usuário",
                    placeholder: "Quem você quer adicionar ao ticket?",
                }));
            case ID.uRem:
                return interaction.showModal(modalSimples({
                    id: ID.mURem, titulo: "Remover Pessoa", campoId: "usuario", label: "ID do usuário",
                    placeholder: "Quem você quer remover do ticket?",
                }));
            case ID.uHtml:
                return acaoGerarHtml(interaction, c, { cooldown: true });
            case ID.uSair:
                return interaction.reply({
                    content: "Tem certeza que deseja **sair do ticket**? Você receberá o HTML do atendimento por DM e a equipe será avisada. Você poderá abrir um novo ticket depois.",
                    components: [UI.row(
                        UI.btn({ id: ID.uSairSim, label: "Sim, sair", estilo: 4 }),
                        UI.btn({ id: ID.uSairNao, label: "Cancelar", estilo: 2 })
                    )],
                    flags: EPH,
                });
            case ID.uSairNao:
                return interaction.update({ content: "Você continua no ticket.", components: [] });
            case ID.uSairSim: {
                await interaction.update({ content: "Saindo do ticket...", components: [] }).catch(() => {});
                // 1) HTML por DM (melhor esforco)
                let enviouDm = false;
                try {
                    const { attachment, messageCount, link } = await transcricao(interaction, c);
                    await interaction.user.send({
                        content: `Você saiu do ticket **${categoriaDe(c)}** em **${interaction.guild.name}**. Segue o HTML do atendimento (${messageCount} mensagens).${link ? "\nVersão online (com busca de palavras), válida por **30 minutos**:" : ""}`,
                        files: [attachment],
                        components: link ? [linhaLink(link)] : [],
                    });
                    enviouDm = true;
                } catch {}
                // 2) avisa a equipe
                Temporario.set(`ticket_saiu_${c.ticketId}`, true);
                await c.channel.send(UI.aviso(c.modo, {
                    titulo: "Cliente saiu do ticket",
                    texto: `${interaction.user} saiu deste ticket.\n> Use o **Painel do Atendente** para readicioná-lo ou clique em **Fechar Ticket** para encerrar.`,
                    mencoes: alvoStaff(c),
                })).catch(() => {});
                // 3) encerra a call, se houver
                await UI.encerrarCall(c.channel).catch(() => {});
                // 4) remove o cliente do topico (por ultimo)
                await c.channel.members.remove(c.ownerId).catch(() => {});
                await interaction.editReply({
                    content: `Você saiu do ticket.${enviouDm ? " O HTML foi enviado por DM." : " Não consegui enviar o HTML por DM (suas mensagens privadas estão fechadas)."}`,
                    components: [],
                }).catch(() => {});
                return;
            }
        }
        return;
    }

    // ── call ──
    if (id === ID.callAceitar) {
        if (!c.staff) return interaction.reply(UI.neg("Apenas a equipe de atendimento pode aceitar a call."));
        await interaction.deferUpdate();
        try {
            let canal = UI.callAtual(c.channel);
            if (!canal) {
                const owner = await interaction.client.users.fetch(c.ownerId);
                canal = await UI.criarCall(c.channel, owner, interaction.member);
            }
            const link = UI.linkCanal(interaction.guild.id, canal.id);
            await interaction.editReply(UI.aviso(c.modo, {
                titulo: "Call Aberta",
                texto: `${interaction.user} aceitou a solicitação de call.\n> **Canal:** <#${canal.id}>`,
                rows: [UI.row(
                    UI.btn({ label: "Entrar na Call", url: link }),
                    UI.btn({ id: ID.callEncerrar, label: "Encerrar Call", estilo: 4, emoji: ["_trash_emoji", "lixeira"] })
                )],
            }));
            await c.channel.send({ content: `<@${c.ownerId}> sua call está pronta: <#${canal.id}>` }).catch(() => {});
        } catch (e) {
            console.error("[TicketV2] Erro ao criar call:", e);
            await interaction.followUp(UI.neg(`Não foi possível criar a call: ${e.message}. Verifique se o bot tem a permissão **Gerenciar Canais**.`)).catch(() => {});
        }
        return;
    }
    if (id === ID.callRecusar) {
        if (!c.staff) return interaction.reply(UI.neg("Apenas a equipe de atendimento pode recusar a call."));
        return interaction.update(UI.aviso(c.modo, {
            titulo: "Call Recusada",
            texto: `${interaction.user} recusou a solicitação de call.`,
        }));
    }
    if (id === ID.callEncerrar) {
        if (!c.staff && !c.isOwner) return interaction.reply(UI.neg("Apenas a equipe ou o dono do ticket pode encerrar a call."));
        await interaction.deferUpdate();
        await UI.encerrarCall(c.channel).catch(() => {});
        await interaction.editReply(UI.aviso(c.modo, {
            titulo: "Call Encerrada",
            texto: `${interaction.user} encerrou a call.`,
        })).catch(() => {});
        return;
    }
}

// ───────────────────────────── select menu ─────────────────────────────

async function menu(interaction, id) {
    // Select "Voce esta abrindo esse ticket para qual produto?" (Functions/TicketSelecaoProduto.js)
    if (id === ID.selProduto) return HandleSelecaoProdutoTicket(interaction);
    if (id !== ID.selResposta) return;
    const c = contexto(interaction);
    if (!c) return interaction.update({ content: "Esta ação só funciona dentro de um ticket.", components: [] });
    if (!c.staff) return interaction.update({ content: "Você não tem permissão para fazer isso.", components: [] });

    const resposta = UI.RESPOSTAS_RAPIDAS[interaction.values[0]];
    if (!resposta) return interaction.update({ content: "Resposta inválida.", components: [] });

    await c.channel.send(UI.aviso(c.modo, {
        texto: `${resposta.texto}\n-# Enviado por ${interaction.user}`,
        mencoes: `<@${c.ownerId}>`,
    }));
    return interaction.update({ content: "Mensagem enviada.", components: [] });
}

// ───────────────────────────── modais ─────────────────────────────

async function modal(interaction, id) {
    const c = contexto(interaction);
    if (!c) return interaction.reply(UI.neg("Esta ação só funciona dentro de um ticket."));

    // fechar com motivo (staff)
    if (id === ID.mFechar) {
        if (!c.staff) return interaction.reply(UI.neg("Você não tem permissão para fazer isso."));
        const motivo = interaction.fields.getTextInputValue("motivo").trim();
        await interaction.deferReply({ flags: EPH }).catch(() => {});
        await fecharTicket(interaction, { motivo: motivo || undefined });
        return;
    }

    // ── staff ──
    if (id === ID.mRenomear) {
        if (!c.staff) return interaction.reply(UI.neg("Você não tem permissão para fazer isso."));
        const nome = interaction.fields.getTextInputValue("nome").trim().slice(0, 100);
        // Passa pelo helper para respeitar (e contar) o limite do Discord: 2 renomeações a cada 10 minutos.
        const r = await TicketNome.renomear(c.channel, nome);
        // O nome manual passa a ser o nome "de ticket aberto" (usado ao reabrir um ticket resolvido).
        if (r.ok || r.agendado) Temporario.set(`ticket_nome_base_${c.ticketId}`, nome);
        if (r.ok) return interaction.reply(UI.ok(`Ticket renomeado para **${nome}**.`));
        if (r.agendado) return interaction.reply(UI.ok(`O Discord limita a renomeação a 2 vezes a cada 10 minutos. O ticket será renomeado para **${nome}** <t:${r.quando}:R>.`));
        return interaction.reply(UI.neg("Não foi possível renomear o ticket."));
    }

    if (id === ID.mAAdd || id === ID.mUAdd) {
        const porStaff = id === ID.mAAdd;
        if (porStaff && !c.staff) return interaction.reply(UI.neg("Você não tem permissão para fazer isso."));
        if (!porStaff && !c.isOwner) return interaction.reply(UI.neg("Apenas quem abriu o ticket pode fazer isso."));
        const alvoId = idDe(interaction.fields.getTextInputValue("usuario"));
        if (!alvoId) return interaction.reply(UI.neg("ID de usuário inválido."));
        const membro = await interaction.guild.members.fetch(alvoId).catch(() => null);
        if (!membro || membro.user.bot) return interaction.reply(UI.neg("Usuário não encontrado neste servidor."));
        try {
            await c.channel.members.add(membro.id);
        } catch {
            return interaction.reply(UI.neg("Não foi possível adicionar este usuário ao ticket."));
        }
        if (membro.id === c.ownerId) Temporario.delete(`ticket_saiu_${c.ticketId}`);
        await c.channel.send(UI.aviso(c.modo, { texto: `${membro} foi adicionado ao ticket por ${interaction.user}.` })).catch(() => {});
        return interaction.reply(UI.ok(`${membro} foi adicionado ao ticket.`));
    }

    if (id === ID.mARem || id === ID.mURem) {
        const porStaff = id === ID.mARem;
        if (porStaff && !c.staff) return interaction.reply(UI.neg("Você não tem permissão para fazer isso."));
        if (!porStaff && !c.isOwner) return interaction.reply(UI.neg("Apenas quem abriu o ticket pode fazer isso."));
        const alvoId = idDe(interaction.fields.getTextInputValue("usuario"));
        if (!alvoId) return interaction.reply(UI.neg("ID de usuário inválido."));
        if (!porStaff && alvoId === c.ownerId) return interaction.reply(UI.neg("Para sair do ticket use o botão **Sair do Ticket**."));
        const membro = await interaction.guild.members.fetch(alvoId).catch(() => null);
        if (!membro) return interaction.reply(UI.neg("Usuário não encontrado neste servidor."));
        if (!porStaff && isStaff(membro)) return interaction.reply(UI.neg("Você não pode remover um membro da equipe."));
        if (membro.id === interaction.client.user.id) return interaction.reply(UI.neg("Não é possível remover o bot."));
        try {
            await c.channel.members.remove(membro.id);
        } catch {
            return interaction.reply(UI.neg("Não foi possível remover este usuário do ticket."));
        }
        if (membro.id === c.ownerId) Temporario.set(`ticket_saiu_${c.ticketId}`, true);
        await c.channel.send(UI.aviso(c.modo, { texto: `${membro} foi removido do ticket por ${interaction.user}.` })).catch(() => {});
        return interaction.reply(UI.ok(`${membro} foi removido do ticket.`));
    }
}

// ───────────────────────────── evento ─────────────────────────────

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        const id = interaction.customId;
        if (typeof id === "string" && id.startsWith("tk_flux_")) {
            try { return await require("../../Functions/TicketFluxLayout").handle(interaction, botao); }
            catch(e){console.error("[FluxTicket]",e); if(!interaction.replied&&!interaction.deferred) return interaction.reply(UI.neg("Erro ao abrir painel Flux."));}
            return;
        }
        if (typeof id !== "string" || !id.startsWith("tk_")) return;

        try {
            if (interaction.isButton()) return await botao(interaction, id);
            if (interaction.isStringSelectMenu()) return await menu(interaction, id);
            if (interaction.isModalSubmit()) return await modal(interaction, id);
        } catch (error) {
            console.error("[TicketV2] Erro:", error);
            const payload = UI.neg("Ocorreu um erro nessa ação do ticket.");
            if (interaction.deferred || interaction.replied) interaction.followUp(payload).catch(() => {});
            else interaction.reply(payload).catch(() => {});
        }
    },
};
