const Discord = require("discord.js");
const { eAuto } = require("../../Functions/EmojiAuto");
const { ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, StringSelectMenuBuilder } = require("discord.js");
const { configuracao, Temporario } = require("../../DataBaseJson");
const { fecharTicket, isStaff, isAdmin, getTicketOwnerId, motivoAtivo } = require("../../Functions/TicketFechar");
const emojis = require("../../DataBaseJson/emojis.json");

const Emojis = { get: (name) => emojis[name] || "" };

// Tempo minimo entre dois "Chamar Staff" no mesmo ticket.
const COOLDOWN_CHAMAR_MS = 10 * 60 * 1000;

const RESPOSTAS_RAPIDAS = {
    aguarde: {
        label: "Aguarde um momento",
        texto: "Estamos verificando o seu caso, aguarde um momento por favor."
    },
    comprovante: {
        label: "Pedir comprovante",
        texto: "Por favor, envie aqui o comprovante de pagamento para darmos continuidade."
    },
    informacoes: {
        label: "Pedir mais informacoes",
        texto: "Precisamos de mais informacoes para te ajudar. Explique com detalhes o que aconteceu."
    },
    inatividade: {
        label: "Aviso de inatividade",
        texto: "Ainda esta por ai? Se nao houver resposta, este ticket podera ser fechado por inatividade."
    }
};

function ticketThreadOk(interaction) {
    return interaction.channel && typeof interaction.channel.isThread === "function" && interaction.channel.isThread();
}

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        try {
            // ---------------- BOTOES ----------------
            if (interaction.isButton()) {
                const id = interaction.customId;

                // Cliente: chamar a staff (com cooldown)
                if (id === "ticket_chamar_staff") {
                    if (!ticketThreadOk(interaction)) return;

                    const chave = `ticket_chamar_${interaction.channel.id}`;
                    const ultimo = Number(Temporario.get(chave)) || 0;
                    const restante = COOLDOWN_CHAMAR_MS - (Date.now() - ultimo);
                    if (restante > 0) {
                        const quando = Math.floor((Date.now() + restante) / 1000);
                        return interaction.reply({
                            content: `${Emojis.get("negative")} | A staff ja foi chamada recentemente. Voce podera chamar novamente <t:${quando}:R>.`,
                            ephemeral: true
                        });
                    }

                    const supRole = configuracao.get("ConfigRoles.cargosup");
                    const assumidoPor = Temporario.get(`ticket_assumido_${interaction.channel.id}`);
                    const alvo = assumidoPor ? `<@${assumidoPor}>` : (supRole ? `<@&${supRole}>` : "");

                    await Temporario.set(chave, Date.now());
                    // Mensagem personalizavel em /panel > Personalizar > Mensagens do Bot
                    const MensagensBot = require("../../Functions/MensagensBot.js");
                    await interaction.channel.send(MensagensBot.montar('ticket_chamar_staff', {
                        ...MensagensBot.varsBase({ guild: interaction.guild, user: interaction.user }),
                        alvo
                    }));
                    return interaction.reply({ content: `${Emojis.get("checker")} | A staff foi avisada, aguarde o atendimento.`, ephemeral: true });
                }

                // Cliente: pedir para encerrar o proprio ticket (pede confirmacao)
                if (id === "ticket_cliente_fechar") {
                    if (!ticketThreadOk(interaction)) return;

                    const ownerId = getTicketOwnerId(interaction.channel);
                    if (interaction.user.id !== ownerId && !isStaff(interaction.member)) {
                        return interaction.reply({ content: `${Emojis.get("negative")} | Apenas quem abriu o ticket pode encerra-lo.`, ephemeral: true });
                    }

                    const row = new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setEmoji(eAuto("bloqueado")).setCustomId("ticket_cliente_fechar_sim").setLabel("Sim, encerrar").setStyle(2),
                        new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId("ticket_cliente_fechar_nao").setLabel("Cancelar").setStyle(2)
                    );
                    return interaction.reply({
                        content: `${Emojis.get('warn_emoji') || ''} Tem certeza que deseja encerrar este ticket? Essa acao nao pode ser desfeita. Voce recebera o transcript por DM.`,
                        components: [row],
                        ephemeral: true
                    });
                }

                if (id === "ticket_cliente_fechar_nao") {
                    return interaction.update({ content: `${Emojis.get("checker")} | Encerramento cancelado.`, components: [] });
                }

                if (id === "ticket_cliente_fechar_sim") {
                    if (!ticketThreadOk(interaction)) return;

                    const ownerId = getTicketOwnerId(interaction.channel);
                    if (interaction.user.id !== ownerId && !isStaff(interaction.member)) {
                        return interaction.update({ content: `${Emojis.get("negative")} | Apenas quem abriu o ticket pode encerra-lo.`, components: [] });
                    }

                    await interaction.update({ content: `${Emojis.get("loading")} | Encerrando ticket...`, components: [] }).catch(() => {});
                    await fecharTicket(interaction, { motivo: "Encerrado pelo proprio cliente." });
                    return;
                }
            }

            // ---------------- MENU DA STAFF ----------------
            if (interaction.isStringSelectMenu() && interaction.customId === "staff_acoes_ticket") {
                const acao = interaction.values[0];
                const minhas = ["liberar_ticket", "fechar_motivo", "gerar_transcript", "resposta_rapida"];
                if (!minhas.includes(acao)) return;

                if (!isStaff(interaction.member)) {
                    return interaction.update({ content: `${Emojis.get("negative")} | Voce nao tem permissao para fazer isso!`, components: [] });
                }
                if (!ticketThreadOk(interaction)) return;

                const ticketId = interaction.channel.id;

                if (acao === "liberar_ticket") {
                    const assumidoPor = Temporario.get(`ticket_assumido_${ticketId}`);
                    if (!assumidoPor) {
                        return interaction.update({ content: `${Emojis.get("negative")} | Este ticket nao foi assumido por ninguem.`, components: [] });
                    }
                    if (assumidoPor !== interaction.user.id && !isAdmin(interaction.member)) {
                        return interaction.update({ content: `${Emojis.get("negative")} | Apenas <@${assumidoPor}> ou um administrador pode liberar este ticket.`, components: [] });
                    }
                    await Temporario.delete(`ticket_assumido_${ticketId}`);
                    await interaction.update({ content: `${Emojis.get("checker")} | Ticket liberado.`, components: [] });
                    await interaction.channel.send({ content: `${Emojis.get('unlock') || ''} ${interaction.user} liberou o ticket. Ele voltou para a fila de atendimento.` });
                    return;
                }

                if (acao === "fechar_motivo") {
                    // Sistema de motivo desligado no painel deste ticket: fecha direto
                    if (!motivoAtivo(interaction.channel)) {
                        await interaction.update({ content: `${Emojis.get("loading")} | Encerrando ticket...`, components: [] }).catch(() => {});
                        await fecharTicket(interaction, {});
                        return;
                    }
                    const modal = new ModalBuilder()
                        .setCustomId("modal_fechar_motivo_ticket")
                        .setTitle("Fechar Ticket")
                        .addComponents(
                            new ActionRowBuilder().addComponents(
                                new TextInputBuilder()
                                    .setCustomId("motivo_fechar_ticket")
                                    .setLabel("Motivo do fechamento")
                                    .setPlaceholder("Ex: Problema resolvido / Sem resposta do cliente")
                                    .setStyle(TextInputStyle.Paragraph)
                                    .setMaxLength(500)
                                    .setRequired(true)
                            )
                        );
                    return interaction.showModal(modal);
                }

                if (acao === "gerar_transcript") {
                    await interaction.update({ content: `${Emojis.get("loading")} | Gerando transcript...`, components: [] });
                    try {
                        const { createHtmlTranscript } = require("../../Functions/Transcript");
                        const categoria = Temporario.get(`ticket_categoria_${ticketId}`) || interaction.channel.name.split("・")[0] || "Ticket";
                        const donoId = Temporario.get(`ticket_owner_${ticketId}`);
                        const { linhaLink } = require("../../Lib/DashboardTranscript");
                        const { attachment, messageCount, link } = await createHtmlTranscript(interaction.channel, categoria, interaction.user.tag, {
                            online: {
                                kind: "ticket",
                                title: `Ticket · ${categoria}`,
                                buyer: donoId ? { id: String(donoId), name: interaction.guild.members.cache.get(donoId)?.displayName || interaction.client.users.cache.get(donoId)?.username || undefined } : undefined,
                                closedBy: { id: interaction.user.id, name: interaction.member?.displayName || interaction.user.username },
                                closedLabel: "Gerado por",
                            }
                        });
                        await interaction.editReply({
                            content: `${Emojis.get("checker")} | Transcript gerado com \`${messageCount}\` mensagens. So voce esta vendo este arquivo.${link ? "\nA versao online, com busca de palavras, expira em **30 minutos**." : ""}`,
                            files: [attachment],
                            components: link ? [linhaLink(link)] : []
                        });
                    } catch (e) {
                        console.error("[Ticket] Erro ao gerar transcript:", e);
                        await interaction.editReply({ content: `${Emojis.get("negative")} | Erro ao gerar o transcript: ${e.message}` }).catch(() => {});
                    }
                    return;
                }

                if (acao === "resposta_rapida") {
                    const menu = new StringSelectMenuBuilder()
                        .setCustomId("staff_resposta_rapida")
                        .setPlaceholder("Escolha a mensagem para enviar ao cliente...")
                        .addOptions(Object.entries(RESPOSTAS_RAPIDAS).map(([valor, r]) => ({
                            label: r.label,
                            emoji: eAuto("_messages_emoji"),
                            description: r.texto.slice(0, 90),
                            value: valor
                        })));
                    return interaction.update({
                        content: `${Emojis.get('_messages_emoji') || ''} **Resposta rapida**\n> A mensagem sera enviada no ticket mencionando o cliente.`,
                        components: [new ActionRowBuilder().addComponents(menu)]
                    });
                }
            }

            // ---------------- RESPOSTA RAPIDA ----------------
            if (interaction.isStringSelectMenu() && interaction.customId === "staff_resposta_rapida") {
                if (!isStaff(interaction.member)) {
                    return interaction.update({ content: `${Emojis.get("negative")} | Voce nao tem permissao para fazer isso!`, components: [] });
                }
                if (!ticketThreadOk(interaction)) return;

                const resposta = RESPOSTAS_RAPIDAS[interaction.values[0]];
                if (!resposta) return interaction.update({ content: `${Emojis.get("negative")} | Resposta invalida.`, components: [] });

                const ownerId = getTicketOwnerId(interaction.channel);
                await interaction.channel.send({ content: `${ownerId ? `<@${ownerId}> ` : ""}${resposta.texto}\n-# Enviado por ${interaction.user}` });
                await interaction.update({ content: `${Emojis.get("checker")} | Mensagem enviada.`, components: [] });
                return;
            }

            // ---------------- MODAL: FECHAR COM MOTIVO ----------------
            if (interaction.type === Discord.InteractionType.ModalSubmit && interaction.customId === "modal_fechar_motivo_ticket") {
                if (!isStaff(interaction.member)) {
                    return interaction.reply({ content: `${Emojis.get("negative")} | Voce nao tem permissao para fazer isso!`, ephemeral: true });
                }
                if (!ticketThreadOk(interaction)) return;

                const motivo = interaction.fields.getTextInputValue("motivo_fechar_ticket").trim();
                await interaction.deferReply({ ephemeral: true }).catch(() => {});
                await fecharTicket(interaction, { motivo });
                return;
            }
        } catch (error) {
            console.error("[TicketExtras] Erro:", error);
            const payload = { content: `${Emojis.get("negative")} | Ocorreu um erro nessa acao do ticket.`, ephemeral: true };
            if (interaction.deferred || interaction.replied) interaction.followUp(payload).catch(() => {});
            else interaction.reply(payload).catch(() => {});
        }
    }
};
