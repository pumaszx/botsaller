// Botao "Entrega concluida" do carrinho (entrega NAO automatica).
// A equipe entrega o produto no proprio carrinho e clica no botao. Aqui o bot:
//   1) gera o transcript da conversa do carrinho;
//   2) avisa o cliente na DM (mensagem "entrega_dm") com o transcript anexado;
//   3) manda o transcript + resumo no canal de logs de pedidos;
//   4) encerra o carrinho (apaga o topico e limpa os registros).
const { AttachmentBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder } = require("discord.js");
const { carrinhos, pagamentos, configuracao, Emojis } = require("../../DataBaseJson");
const { getPermissions } = require("../../Functions/PermissionsCache.js");
const { isStaff } = require("../../Functions/TicketFechar");
const { createHtmlTranscript } = require("../../Functions/Transcript");
const { varsDoPedido } = require("../../Functions/AprovarPagamento");
const MensagensBot = require("../../Functions/MensagensBot");
const { enviarTranscript } = require("../../Lib/DashboardTranscript");

const PREFIXO = "entregamanual_concluir_";
const emAndamento = new Set(); // evita clique duplo gerando DM/transcript em dobro

const neg = (t) => ({ content: `${Emojis.get("negative") || "⚠️"} | ${t}`, ephemeral: true });

module.exports = {
    name: "interactionCreate",

    async run(interaction, client) {
        if (!interaction.isButton() || !interaction.customId.startsWith(PREFIXO)) return;

        const canalId = interaction.customId.slice(PREFIXO.length);
        const channel = interaction.channel;
        if (!channel || channel.id !== canalId) {
            return interaction.reply(neg("Esse botao nao pertence a este canal.")).catch(() => {});
        }

        // So equipe: quem tem permissao no bot (mesma lista do /entregar) ou cargo de admin/suporte.
        let autorizado = false;
        try {
            const perm = await getPermissions(client.user.id);
            autorizado = !!perm && perm.includes(interaction.user.id);
        } catch (e) {}
        if (!autorizado) autorizado = isStaff(interaction.member);
        if (!autorizado) {
            return interaction.reply(neg("Apenas a equipe pode confirmar a entrega.")).catch(() => {});
        }

        const cart = carrinhos.get(channel.id);
        const dados = cart && cart.entregaManual;
        if (!cart || !cart.infos || !cart.user || !dados) {
            return interaction.reply(neg("Nao encontrei os dados deste pedido (o carrinho pode ja ter sido encerrado).")).catch(() => {});
        }
        if (emAndamento.has(channel.id) || dados.concluida) {
            return interaction.reply(neg("A entrega deste pedido ja esta sendo concluida.")).catch(() => {});
        }
        emAndamento.add(channel.id);

        try {
            await interaction.deferReply({ ephemeral: true });
            await carrinhos.set(`${channel.id}.entregaManual.concluida`, true);

            const pedidoId = String(dados.pedidoId);
            const vars = {
                ...varsDoPedido(client, cart, { data: { id: dados.pedidoId } }, dados.valor, !!dados.jogo),
                entregue_por: `${interaction.user}`,
            };

            // 1) Transcript (se falhar, a entrega continua sem ele)
            let transcript = null;
            try {
                transcript = await createHtmlTranscript(channel, `Pedido #${pedidoId}`, interaction.user.tag, { rotulo: "Entregue por" });
            } catch (e) {
                console.error(`[EntregaManual] falha ao gerar transcript (${channel.id}):`, e.message);
            }
            // Versao online (pagina da Dashboard, valida por 30 min). Sem Dashboard configurada: so o .html anexado.
            let linkOnline = null;
            if (transcript) {
                linkOnline = await enviarTranscript(client, interaction.guild, transcript.messages, {
                    kind: "pedido",
                    closedLabel: "Entregue por",
                    channelId: channel.id,
                    channelName: channel.name,
                    category: "Entrega manual",
                    orderId: pedidoId,
                    title: `Pedido #${pedidoId}`,
                    buyer: { id: cart.user.id, name: cart.user.username },
                    closedBy: { id: interaction.user.id, name: interaction.member?.displayName || interaction.user.username },
                    item: vars.item,
                    value: vars.valor,
                });
            }
            const rowOnline = linkOnline
                ? [new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(5).setLabel("Ver transcript online (30 min)").setURL(linkOnline)).toJSON()]
                : [];
            const nomeArq = transcript ? (transcript.attachment.name || `transcript_${pedidoId}.html`) : null;
            const copiaArq = () => new AttachmentBuilder(transcript.attachment.attachment, { name: nomeArq });

            // 2) DM do cliente
            let dmOk = false;
            try {
                const cliente = await client.users.fetch(cart.user.id);
                try {
                    await cliente.send(MensagensBot.montar("entrega_dm", vars, transcript ? {
                        extras: [
                            { type: 10, content: `**Segue abaixo o transcript do seu atendimento:**${linkOnline ? "\nTambem da para ler online pelo botao abaixo. O link expira em **30 minutos**." : ""}` },
                            { type: 13, file: { url: `attachment://${nomeArq}` } },
                        ],
                        files: [copiaArq()],
                        rows: rowOnline,
                    } : {}));
                    dmOk = true;
                } catch (e) {
                    console.error(`[EntregaManual] DM personalizada falhou (pedido ${pedidoId}): ${e.message}`);
                    // Sem codigo = erro ao MONTAR a mensagem; tenta uma mensagem simples.
                    if (e?.code === undefined) {
                        await cliente.send({
                            content: `**Pedido #${pedidoId}** - ${vars.item}\nSeu pedido foi entregue com sucesso, obrigado pela compra!${linkOnline ? `\nTranscript online (expira em 30 minutos): ${linkOnline}` : ""}`,
                            files: transcript ? [copiaArq()] : [],
                        });
                        dmOk = true;
                    }
                }
                if (dmOk) {
                    // Pedido de feedback 1 min depois (igual a entrega automatica)
                    setTimeout(async () => {
                        try {
                            const dd = configuracao.get("ConfigChannels.feedback");
                            if (dd && MensagensBot.ativa("feedback_dm")) {
                                const rowFeedback = MensagensBot.linhaBotaoLink("feedback_dm", `https://discord.com/channels/${interaction.guild.id}/${dd}`, vars);
                                await cliente.send(MensagensBot.montar("feedback_dm", vars, { rows: rowFeedback ? [rowFeedback] : [] })).catch(() => {});
                            }
                        } catch (e) {}
                    }, 60000);
                }
            } catch (e) {
                console.error(`[EntregaManual] nao foi possivel enviar DM (pedido ${pedidoId}): ${e.message}`);
            }

            // 3) Log de pedidos (responde na mensagem do pedido, se existir)
            let logOk = false;
            try {
                const embed = new EmbedBuilder()
                    .setColor(configuracao.get("Cores.Sucesso") || "#7464fc")
                    .setAuthor({ name: `Pedido #${pedidoId}` })
                    .setDescription(`Entrega manual concluida por ${interaction.user} para <@${cart.user.id}>.`)
                    .addFields({ name: "**Detalhes**", value: `\`${vars.item} | R$ ${vars.valor}\`` })
                    .setFooter({ text: interaction.guild.name, iconURL: interaction.guild.iconURL() })
                    .setTimestamp();
                // O botao do transcript online tambem vai no log (a equipe le por 30 min, com busca de palavras).
                const payload = { embeds: [embed], files: transcript ? [copiaArq()] : [], components: rowOnline };

                const lk = cart.replys;
                let enviado = false;
                if (lk) {
                    const canalLog = await client.channels.fetch(lk.channelid).catch(() => null);
                    const msgLog = canalLog ? await canalLog.messages.fetch(lk.idmsg).catch(() => null) : null;
                    if (msgLog) { await msgLog.reply(payload); enviado = true; }
                }
                if (!enviado) {
                    const idLog = configuracao.get("ConfigChannels.logpedidos");
                    const canalLog = idLog ? await client.channels.fetch(idLog).catch(() => null) : null;
                    if (canalLog) { await canalLog.send(payload); enviado = true; }
                }
                logOk = enviado;
            } catch (e) {
                console.error(`[EntregaManual] falha ao enviar log (pedido ${pedidoId}):`, e.message);
            }

            // 4) Encerra o carrinho
            try { carrinhos.delete(channel.id); } catch (e) {}
            try { pagamentos.delete(channel.id); } catch (e) {}

            const avisos = [];
            if (!transcript) avisos.push("nao consegui gerar o transcript");
            if (transcript && !linkOnline) avisos.push("o transcript online nao foi gerado (Dashboard fora do ar ou nao configurada); o cliente recebeu so o .html");
            if (!dmOk) avisos.push("nao consegui enviar a DM (cliente com DM fechada?)");
            if (!logOk) avisos.push("nao consegui enviar o log de pedidos");
            await interaction.editReply({
                content: `${Emojis.get("checker") || "✅"} | Entrega do pedido #${pedidoId} concluida. Fechando o carrinho em 5 segundos...` +
                    (avisos.length ? `\n${Emojis.get("negative") || "⚠️"} Atencao: ${avisos.join("; ")}.` : ""),
            }).catch(() => {});

            setTimeout(() => channel.delete().catch((e) => console.error(`[EntregaManual] erro ao apagar carrinho ${channel.id}:`, e.message)), 5000);
        } catch (error) {
            console.error("[EntregaManual] erro ao concluir entrega:", error);
            // Libera de novo: se nada foi apagado, a equipe pode tentar outra vez.
            try { if (carrinhos.has(channel.id)) await carrinhos.set(`${channel.id}.entregaManual.concluida`, false); } catch (e) {}
            const msg = neg("Ocorreu um erro ao concluir a entrega. Tente novamente.");
            if (interaction.deferred || interaction.replied) interaction.editReply({ content: msg.content }).catch(() => {});
            else interaction.reply(msg).catch(() => {});
        } finally {
            emAndamento.delete(channel.id);
        }
    },
};
