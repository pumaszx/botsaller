const {
    ApplicationCommandType, ApplicationCommandOptionType, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionsBitField,
} = require("discord.js");
const { eAuto } = require("../../Functions/EmojiAuto");
const { Emojis } = require("../../DataBaseJson");
const { fecharTicket, isAdmin, ehTicket, motivoAtivo } = require("../../Functions/TicketFechar");

// Evita dois fechamentos em massa ao mesmo tempo no mesmo servidor
const emAndamento = new Set();

module.exports = {
    name: "fechar_todos_tickets",
    description: "[🎫 | Ticket] Fecha todos os tickets abertos (com transcript, log e DM)",
    type: ApplicationCommandType.ChatInput,
    options: [
        {
            name: "motivo",
            description: "Motivo do fechamento em massa (opcional)",
            type: ApplicationCommandOptionType.String,
            required: false,
            maxLength: 500,
        },
    ],

    run: async (client, interaction) => {
        const neg = Emojis.get("negative") || "";
        const ok = Emojis.get("checker") || "";
        const guild = interaction.guild;

        const permitido = interaction.member.permissions.has(PermissionsBitField.Flags.Administrator) || isAdmin(interaction.member);
        if (!permitido) {
            return interaction.reply({ content: `${neg} | Apenas administradores podem fechar todos os tickets.`, ephemeral: true });
        }
        if (emAndamento.has(guild.id)) {
            return interaction.reply({ content: `${neg} | Ja existe um fechamento em massa em andamento neste servidor.`, ephemeral: true });
        }

        await interaction.deferReply({ ephemeral: true });

        const ativos = await guild.channels.fetchActiveThreads().catch(() => null);
        const lista = ativos ? [...ativos.threads.values()].filter(ehTicket) : [];
        if (!lista.length) {
            return interaction.editReply({ content: `${neg} | Nao ha tickets abertos para fechar.` });
        }

        const motivoBase = (interaction.options.getString("motivo") || "").trim() || "Fechamento em massa pela equipe.";

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setEmoji(eAuto("bloqueado")).setCustomId("fechartodos_confirmar").setLabel("Fechar todos").setStyle(ButtonStyle.Danger),
            new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId("fechartodos_cancelar").setLabel("Cancelar").setStyle(ButtonStyle.Secondary)
        );

        const resposta = await interaction.editReply({
            content: `Encontrei **${lista.length}** ticket(s) aberto(s). Deseja fechar todos?\n-# Cada ticket gera transcript, log e DM ao cliente, e o canal e apagado.`,
            components: [row],
        });

        const collector = resposta.createMessageComponentCollector({
            filter: i => i.user.id === interaction.user.id && ["fechartodos_confirmar", "fechartodos_cancelar"].includes(i.customId),
            time: 60000,
            max: 1,
        });

        collector.on("collect", async i => {
            if (i.customId === "fechartodos_cancelar") {
                return i.update({ content: `${ok} Acao cancelada.`, components: [] });
            }

            await i.update({ content: `${Emojis.get("loading") || ""} Fechando tickets... 0/${lista.length}`, components: [] });
            emAndamento.add(guild.id);

            let fechados = 0;
            let falhas = 0;
            try {
                for (let n = 0; n < lista.length; n++) {
                    const thread = lista[n];
                    // fecharTicket usa so canal, servidor, usuario e client da interacao
                    const executor = {
                        channel: thread,
                        guild,
                        user: interaction.user,
                        client: interaction.client,
                        followUp: async () => {},
                    };
                    const r = await fecharTicket(executor, { motivo: motivoAtivo(thread) ? motivoBase : undefined }).catch(() => ({ ok: false }));
                    if (r && r.ok) fechados++; else falhas++;

                    if ((n + 1) % 3 === 0 && n + 1 < lista.length) {
                        await interaction.editReply({ content: `${Emojis.get("loading") || ""} Fechando tickets... ${n + 1}/${lista.length}` }).catch(() => {});
                    }
                }
            } finally {
                emAndamento.delete(guild.id);
            }

            await interaction.editReply({
                content: `${ok} Fechamento concluido: **${fechados}** ticket(s) fechado(s)${falhas ? ` e **${falhas}** com falha` : ""}.`,
            }).catch(() => {});
        });

        collector.on("end", (coletados) => {
            if (coletados.size === 0) {
                interaction.editReply({ content: `${Emojis.get("clock_emoji") || ""} | Tempo esgotado. Acao cancelada.`, components: [] }).catch(() => {});
            }
        });
    },
};
