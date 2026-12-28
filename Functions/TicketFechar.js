const { EmbedBuilder, AttachmentBuilder } = require("discord.js");
const { configuracao, Temporario, tickets } = require("../DataBaseJson");
const { res } = require("../res");
const MensagensBot = require("./MensagensBot");
const emojis = require("../DataBaseJson/emojis.json");

const Emojis = { get: (name) => emojis[name] || "" };

// Staff = cargo de suporte ou cargo de admin configurados no bot.
function isStaff(member) {
    if (!member || !member.roles) return false;
    const adm = configuracao.get("ConfigRoles.cargoadm");
    const sup = configuracao.get("ConfigRoles.cargosup");
    return (!!adm && member.roles.cache.has(adm)) || (!!sup && member.roles.cache.has(sup));
}

function isAdmin(member) {
    if (!member || !member.roles) return false;
    const adm = configuracao.get("ConfigRoles.cargoadm");
    return !!adm && member.roles.cache.has(adm);
}

// Dono do ticket: primeiro pelo registro temporario, depois pelo nome do topico.
function getTicketOwnerId(channel) {
    let ownerId = Temporario.get(`ticket_owner_${channel.id}`);
    if (!ownerId) {
        // O id do dono e sempre o ultimo trecho do nome (<categoria|produto|✅ ・resolvido>・<usuario>・<id>).
        const partes = String(channel.name || "").split("・");
        ownerId = partes[partes.length - 1];
    }
    return ownerId && /^\d+$/.test(String(ownerId)) ? String(ownerId) : null;
}

// O topico e um ticket (e nao um carrinho)? Usa o registro interno e, sem ele, o padrao do nome.
function ehTicket(channel) {
    if (!channel) return false;
    if (String(channel.name || "").includes("🛒")) return false;
    if (Temporario.get(`ticket_owner_${channel.id}`) && Temporario.get(`ticket_ui_${channel.id}`)) return true;
    if (typeof channel.isThread !== "function" || !channel.isThread()) return false;
    if (Temporario.get(`ticket_owner_${channel.id}`)) return true;
    return !!getTicketOwnerId(channel);
}

// Painel de ticket (/panel > Ticket) que originou este ticket.
// Tickets novos guardam o id; tickets antigos sao achados pelo nome da categoria.
function getPainelIdDoTicket(channel) {
    const salvo = Temporario.get(`ticket_painel_${channel.id}`);
    if (salvo && tickets.get(`tickets.paineis.${salvo}`)) return salvo;
    const categoria = Temporario.get(`ticket_categoria_${channel.id}`) || String(channel.name || "").split("・")[0];
    const paineis = tickets.get("tickets.paineis") || {};
    for (const [id, p] of Object.entries(paineis)) {
        if (Object.values(p?.funcoes || {}).some(f => f?.nome === categoria)) return id;
    }
    return null;
}

// Sistema de motivo ao fechar: ligado por padrao. Desligado em /panel > Ticket > (ticket) > Motivo ao Fechar.
function motivoAtivo(channel) {
    const painelId = getPainelIdDoTicket(channel);
    if (!painelId) return true;
    return tickets.get(`tickets.paineis.${painelId}.motivoFechar`) !== false;
}

function limparRegistrosTicket(ticketId) {
    Temporario.delete(`ticket_painel_${ticketId}`);
    Temporario.delete(`ticket_motivo_abrir_${ticketId}`);
    Temporario.delete(`ticket_produto_escolhido_${ticketId}`);
    Temporario.delete(`ticket_produtos_opcoes_${ticketId}`);
    Temporario.delete(`ticket_owner_${ticketId}`);
    Temporario.delete(`ticket_categoria_${ticketId}`);
    Temporario.delete(`ticket_assumido_${ticketId}`);
    Temporario.delete(`ticket_chamar_${ticketId}`);
    Temporario.delete(`ticket_ui_${ticketId}`);
    Temporario.delete(`ticket_saiu_${ticketId}`);
    Temporario.delete(`ticket_call_${ticketId}`);
    Temporario.delete(`ticket_callreq_${ticketId}`);
    Temporario.delete(`ticket_lembrar_${ticketId}`);
    Temporario.delete(`ticket_html_${ticketId}`);
    Temporario.delete(`vera_humano_${ticketId}`);
    Temporario.delete(`vera_escalou_${ticketId}`);
    Temporario.delete(`vera_msgs_${ticketId}`);
    // marcar como resolvido / nome do topico (Functions/TicketNome.js)
    try { require("./TicketNome").limpar(ticketId); } catch {}
}

// Fecha o ticket: gera transcript, manda log, avisa o dono por DM e apaga o topico.
// O chamador ja deve ter feito deferUpdate/deferReply na interacao.
// opts.motivo: texto opcional exibido no log e na DM.
async function fecharTicket(interaction, opts = {}) {
    const motivo = opts.motivo ? String(opts.motivo).slice(0, 500) : null;

    try {
        const { createHtmlTranscript } = require("./Transcript");
        const channel = interaction.channel;
        const ticketId = channel.id;

        let threadOwnerId = Temporario.get(`ticket_owner_${ticketId}`);
        let categoria = Temporario.get(`ticket_categoria_${ticketId}`);

        if (!threadOwnerId || !categoria) {
            const partes = channel.name.split("・");
            if (!categoria) categoria = partes[0] || "Ticket";
            if (!threadOwnerId) threadOwnerId = partes[partes.length - 1];
        }

        const fechadoPorTag = interaction.user.tag;
        const agora = Math.floor(Date.now() / 1000);

        // Vera (IA): aprende com o atendimento da equipe antes do canal ser apagado.
        // A coleta e rapida; a analise pela IA continua em segundo plano.
        try {
            const Vera = require("./VeraIA");
            await Promise.race([
                Vera.aprenderComTicket(channel, { categoria, ownerId: threadOwnerId, fechadoPorId: interaction.user.id }),
                new Promise(resolve => setTimeout(resolve, 20000))
            ]);
        } catch (veraError) {
            console.error("[Vera] Nao foi possivel registrar aprendizado:", veraError.message);
        }

        // Versao ONLINE (pagina da Dashboard, valida por 30 min). Sem Dashboard configurada/fora do ar: so o .html anexado.
        const nomeDono = threadOwnerId
            ? (interaction.guild.members.cache.get(threadOwnerId)?.displayName || interaction.client.users.cache.get(threadOwnerId)?.username || undefined)
            : undefined;
        const { attachment, messageCount, link: linkOnline, dados: dadosOnline } = await createHtmlTranscript(channel, categoria, fechadoPorTag, {
            online: {
                kind: "ticket",
                title: `Ticket · ${categoria}`,
                buyer: threadOwnerId ? { id: String(threadOwnerId), name: nomeDono } : undefined,
                closedBy: { id: interaction.user.id, name: interaction.member?.displayName || interaction.user.username },
                reason: motivo || undefined,
            }
        });
        const { linhaLink } = require("../Lib/DashboardTranscript");
        const rowOnline = linkOnline ? [linhaLink(linkOnline)] : [];
        const avisoOnline = linkOnline ? { type: 10, content: "-# Também dá para ler online, com busca de palavras. O link expira em **30 minutos**." } : null;

        // Histórico do usuário (comando !logs): guarda os dados do ticket e o transcript compactado.
        // Nunca atrapalha o fechamento: se falhar, só registra o erro.
        try {
            require("./TicketHistorico").registrar({
                channel,
                ownerId: threadOwnerId,
                categoria,
                produto: Temporario.get(`ticket_produto_escolhido_${ticketId}`),
                motivoAbrir: Temporario.get(`ticket_motivo_abrir_${ticketId}`),
                motivoFechar: motivo,
                fechadoPorId: interaction.user.id,
                fechadoPorTag,
                mensagens: messageCount,
                html: attachment.attachment,
                json: dadosOnline,
            });
        } catch (histError) {
            console.error("[Ticket] Não foi possível salvar o histórico:", histError.message);
        }

        const logsChannelId = configuracao.get("ConfigChannels.logsticket");
        const logsChannel = interaction.guild.channels.cache.get(logsChannelId);

        // Mensagens personalizaveis em /panel > Personalizar > Mensagens do Bot (Components V2)
        const nomeArquivo = attachment.name || `transcript_${ticketId}.html`;
        const varsFechamento = {
            ...MensagensBot.varsBase({ guild: interaction.guild }),
            categoria,
            fechado_por: fechadoPorTag,
            data: `<t:${agora}:f>`,
            motivo: motivo || "",
            motivo_bloco: motivo ? `\n\n**Motivo**\n${motivo}` : "",
            usuario: threadOwnerId ? `<@${threadOwnerId}>` : "",
        };

        if (logsChannel && MensagensBot.ativa("ticket_fechado_log")) {
            const varsLog = {
                ...varsFechamento,
                fechado_por: `${interaction.user}`,
                fechado_por_id: interaction.user.id,
                canal: channel.name,
                mensagens: String(messageCount),
                motivo_linha: motivo ? `\n**Motivo:** ${motivo}` : "",
            };
            const arquivoLog = new AttachmentBuilder(attachment.attachment, { name: nomeArquivo });
            await logsChannel.send(MensagensBot.montar("ticket_fechado_log", varsLog, {
                extras: [{ type: 13, file: { url: `attachment://${nomeArquivo}` } }],
                files: [arquivoLog],
                rows: rowOnline
            })).catch(e => {
                console.error("[Ticket] Erro ao enviar transcript ao canal de logs:", e.message);
            });
        }

        if (threadOwnerId && MensagensBot.ativa("ticket_fechado_dm")) {
            try {
                const owner = await interaction.client.users.fetch(threadOwnerId);

                if (messageCount > 0) {
                    const attachCopy = new AttachmentBuilder(attachment.attachment, { name: nomeArquivo });
                    await owner.send(MensagensBot.montar("ticket_fechado_dm", varsFechamento, {
                        extras: [{ type: 13, file: { url: `attachment://${nomeArquivo}` } }, ...(avisoOnline ? [avisoOnline] : [])],
                        files: [attachCopy],
                        rows: rowOnline
                    }));
                } else {
                    await owner.send(MensagensBot.montar("ticket_fechado_dm", varsFechamento));
                }
            } catch (dmError) {
                console.error("[Ticket] Nao foi possivel enviar DM ao usuario:", dmError.message);
            }
        }

        // Apaga a call do atendimento (canal de voz), se existir
        try {
            await require("./TicketUI").encerrarCall(channel);
        } catch (callError) {
            console.error("[Ticket] Erro ao encerrar call:", callError.message);
        }

        // Canais de Estatisticas: conta o ticket como resolvido
        try { configuracao.add("CanaisEstatisticas.contadores.ticketsResolvidos", 1); } catch {}

        limparRegistrosTicket(ticketId);

        await channel.delete().catch(e => {
            console.error("[Ticket] Erro ao deletar canal:", e.message);
        });
        return { ok: true };
    } catch (error) {
        console.error("[Ticket] Erro ao fechar ticket:", error);
        interaction.followUp({ content: `${Emojis.get("negative") || '⚠️'} | Ocorreu um erro da nossa parte ao fechar o ticket. Acesse https://discord.gg/fluxpps e fale com a equipe.`, ephemeral: true }).catch(() => {});
        return { ok: false, error };
    }
}

module.exports = { fecharTicket, isStaff, isAdmin, getTicketOwnerId, limparRegistrosTicket, ehTicket, getPainelIdDoTicket, motivoAtivo };
