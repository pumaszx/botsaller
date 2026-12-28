const { ActionRowBuilder, ButtonBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { configuracao, Emojis } = require("../DataBaseJson");
const { res } = require("../res");

function getEmojiObject(emojiStr) {
    if (!emojiStr || emojiStr === "") { const _id = String(Emojis.get('_settings_emoji') || '').match(/\d+/)?.[0]; return _id ? { id: _id } : undefined; }
    if (/^\d+$/.test(emojiStr)) return { id: emojiStr };
    const match = emojiStr.match(/<a?:\w+:(\d+)>/);
    if (match) return { id: match[1] };
    return { name: emojiStr };
}

async function automatico(interaction, client) {
    const rowVoltar = new ActionRowBuilder().addComponents(
        (() => { const b = new ButtonBuilder().setCustomId("voltar1").setLabel('Voltar').setStyle(2); const e = Emojis.get('_back_emoji'); if (e) b.setEmoji(e); return b; })()
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Acoes Automaticas` },
        { type: 14 },
        { type: 10, content: `**Sistemas Automaticos**\n> Configure funcionalidades inteligentes que tornarao seu bot mais eficiente.` },
        { type: 14 },
        { type: 10, content: `**Opcoes Disponiveis**\n>  **Repostagem Automatica** - Republique produtos automaticamente\n>  **Configurar Mensagens Automaticas** - Envie mensagens em intervalos\n>  **Lock Automatico** - Bloqueie/desbloqueie canais por horario\n>  **Monitorador de Feedbacks** - Bloqueie palavras proibidas nos feedbacks\n>  **Canais de Estatisticas** - Canais de voz com vendas, membros, tickets e mais\n>  **Invite Tracker** - Quem convidou quem, contagem de convites e boas-vindas\n>  **Notificacao de Reestock** - Avisa no canal quando um produto receber estoque` },
        { type: 14 },
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: "select_acoes_automaticas",
                placeholder: "Selecione uma acao automatica",
                options: [
                    {
                        label: "Repostagem Automatica",
                        value: "automaticRepostar",
                        description: "Republique produtos automaticamente",
                        emoji: eAuto("automatizar")
                    },
                    {
                        label: "Configurar Mensagens Automaticas",
                        value: "configMensagensAuto",
                        description: "Envie mensagens em intervalos",
                        emoji: eAuto("automatizar")
                    },
                    {
                        label: "Lock Automatico",
                        value: "configlock",
                        description: "Bloqueie/desbloqueie canais por horario",
                        emoji: eAuto("bloqueado")
                    },
                    {
                        label: "Monitorador de Feedbacks",
                        value: "monitorfeedbacks",
                        description: "Bloqueie palavras proibidas nos feedbacks",
                        emoji: (Emojis.get('_ban_emoji') ? { id: Emojis.get('_ban_emoji').match(/\d+/)?.[0] } : undefined)
                    },
                    {
                        label: "Sistema de Sugestoes",
                        value: "sistemasugestoes",
                        description: "Configure o sistema de sugestoes",
                        emoji: eAuto("feedback")
                    },
                    {
                        label: "Sistema de Verificacao",
                        value: "sistemaverificacao",
                        description: "Verificacao por captcha de imagem",
                        emoji: (Emojis.get('defense_emoji') ? { id: Emojis.get('defense_emoji').match(/\d+/)?.[0] } : undefined)
                    },
                    {
                        label: "Formulario Staff",
                        value: "sistemaformulario",
                        description: "Formulario de inscricao para staff",
                        emoji: (Emojis.get('codigocopia') ? { id: Emojis.get('codigocopia').match(/\d+/)?.[0] } : undefined)
                    },
                    {
                        label: "Invite Tracker",
                        value: "invitetracker",
                        description: "Rastreie convites e envie boas-vindas de entrada",
                        emoji: (String(Emojis.get('_people_emoji') || '').match(/:(\d+)>/) ? { id: String(Emojis.get('_people_emoji')).match(/:(\d+)>/)[1] } : undefined)
                    },
                    {
                        label: "Notificacao de Reestock",
                        value: "notificacaoreestock",
                        description: "Avise no canal quando um produto receber estoque",
                        emoji: eAuto("sino")
                    },
                    {
                        label: "Canais de Estatisticas",
                        value: "canaisestatisticas",
                        description: "Canais de voz com vendas, membros, tickets e mais",
                        emoji: (String(Emojis.get('financepanel') || '').match(/:(\d+)>/) ? { id: String(Emojis.get('financepanel')).match(/:(\d+)>/)[1] } : undefined)
                    }
                ]
            }]
        }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    try {
        if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate().catch(() => {});
        await interaction.editReply(containerContent);
    } catch (e) {
        try { await interaction.followUp({ content: `${Emojis.get('negative') || ''} Erro ao abrir painel de acoes automaticas.`, ephemeral: true }); } catch {}
    }
}

module.exports = {
    automatico
};
