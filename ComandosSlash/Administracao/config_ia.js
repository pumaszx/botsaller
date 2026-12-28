const { EmojisHelper: Emojis } = require("../../DataBaseJson");
const { eAuto } = require("../../Functions/EmojiAuto");
const { ApplicationCommandType } = require("discord.js");
const { painelIA } = require("../../Functions/SistemaIA");
const { getPermissions } = require("../../Functions/PermissionsCache.js");

module.exports = {
    name: "config-ia",
    description: "[👑 | Admin] Configure o sistema de IA (Groq) do servidor",
    type: ApplicationCommandType.ChatInput,

    run: async (client, interaction) => {
        const perm = await getPermissions(client.user.id);
        if (perm === null || !perm.includes(interaction.user.id)) {
            return interaction.reply({ content: `${Emojis.get('negative') || ''} | Voce nao possui permissao para usar esse comando.`, ephemeral: true });
        }

        // Simular update para o painelIA funcionar a partir do reply
        const containerContent = await getPainelIAContent(interaction);
        await interaction.reply(containerContent);
    }
};

async function getPainelIAContent(interaction) {
    const { JsonDatabase } = require("wio.db");
    const { res } = require("../../res");
    const { ButtonBuilder, ActionRowBuilder } = require("discord.js");
    const emojisDb = require("../../DataBaseJson/emojis.json");
    const Emojis = { get: (name) => emojisDb[name] || "" };

    const iaConfig = new JsonDatabase({ databasePath: "./DataBaseJson/iaConfig.json" });
    const canalIA = iaConfig.get('canal');
    const status = iaConfig.get('status') || false;
    const temApiKey = !!(iaConfig.get('groq_key') || String(iaConfig.get('openai_key') || '').startsWith('gsk_'));

    return res.main(
        { type: 10, content: `-# Painel > Sistema de IA (Groq)` },
        { type: 14 },
        { type: 10, content: `**Sistema de Inteligencia Artificial**\nConfigure um canal onde a IA respondera automaticamente as mensagens dos usuarios.` },
        { type: 14 },
        { type: 10, content: `**Status:** ${status ? `${Emojis.get(`checker`) || `${Emojis.get('checker') || ''}`} Ativo` : `${Emojis.get(`negative`) || `${Emojis.get('negative') || ''}`} Inativo`}\n**Canal:** ${canalIA ? `<#${canalIA}>` : 'Nao configurado'}\n**API Key:** ${temApiKey ? `${Emojis.get(`checker`) || `${Emojis.get('checker') || ''}`} Configurada` : `${Emojis.get(`negative`) || ''} Nao configurada`}` },
        { type: 14 },
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: "ia_status_select",
                placeholder: "Ativar/Desativar sistema de IA",
                options: [
                    { label: "Ativar IA", value: "ativar_ia", emoji: eAuto("ligado") },
                    { label: "Desativar IA", value: "desativar_ia", emoji: eAuto("desligado") }
                ]
            }]
        },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Configurar Canal", custom_id: "ia_config_canal", emoji: eAuto("logss") },
                { type: 2, style: 2, label: "Definir API Key", custom_id: "ia_config_apikey", emoji: eAuto("codigo") },
                { type: 2, style: 2, label: "Personalizar Prompt", custom_id: "ia_config_prompt", emoji: eAuto("_pincel_emoji") }
            ]
        }
    ).with({ flags: [64] });
}
