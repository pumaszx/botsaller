const { EmojisHelper: Emojis } = require("../../DataBaseJson");
const { 
    EmbedBuilder, 
    ApplicationCommandType, 
    ActionRowBuilder, 
    ButtonBuilder, 
    ChannelType,
    PermissionFlagsBits 
} = require("discord.js");
const { getPermissions } = require("../../Functions/PermissionsCache.js");

module.exports = {
    name: "webhook",
    description: "[👑 | Owner] Cria um webhook e envia a URL na sua DM",
    type: ApplicationCommandType.ChatInput,
    options: [
        {
            name: "canal",
            description: "O canal onde o webhook sera criado",
            type: 7, 
            channel_types: [ChannelType.GuildText],
            required: true
        },
        {
            name: "nome",
            description: "Nome do Webhook",
            type: 3, 
            required: false
        }
    ],

    run: async (client, interaction) => {
        
        const perm = await getPermissions(client.user.id);
        if (perm === null || !perm.includes(interaction.user.id)) {
            return interaction.reply({ 
                content: `${Emojis.get('negative') || ''} | Voce nao possui permissao para usar esse comando.`, 
                ephemeral: true 
            });
        }

        
        await interaction.deferReply({ ephemeral: true });

        const canal = interaction.options.getChannel("canal");
        const nomeWebhook = interaction.options.getString("nome") || "Ilusion Webhook";

        try {
            
            const webhook = await canal.createWebhook({
                name: nomeWebhook,
                avatar: client.user.displayAvatarURL(),
                reason: `Gerado por ${interaction.user.tag} via comando /webhook`
            });

            
            const embedDM = new EmbedBuilder()
                .setTitle(`${Emojis.get('invite_emoji') || ''} Webhook Gerado com Sucesso`)
                .setColor("#7c3aed")
                .setDescription(`Voce criou um novo webhook no servidor **${interaction.guild.name}**.`)
                .addFields(
                    { name: `${Emojis.get('_fixe_emoji') || ''} Canal`, value: `${canal}`, inline: true },
                    { name: `${Emojis.get('preco') || ''} Nome`, value: `\`${webhook.name}\``, inline: true },
                    { name: `${Emojis.get('rocket') || ''} URL do Webhook`, value: `\`\`\`${webhook.url}\`\`\``, inline: false }
                )
                .setFooter({ text: "Flux Applications • Nao compartilhe esta URL!" })
                .setTimestamp();

            
            let dmEnviada = true;
            await interaction.user.send({ embeds: [embedDM] }).catch(() => {
                dmEnviada = false;
            });

            
            if (dmEnviada) {
                await interaction.editReply({ 
                    content: `${Emojis.get('checker') || ''} **Sucesso!** Webhook criado em ${canal}. Confira sua **DM** para pegar a URL.` 
                });
            } else {
                await interaction.editReply({ 
                    content: `${Emojis.get('warn_emoji') || ''} **Sua DM esta fechada!** Como nao consegui enviar no privado, aqui esta a URL: \n\`\`\`${webhook.url}\`\`\``,
                    embeds: [embedDM]
                });
            }

        } catch (error) {
            console.error("[WEBHOOK ERRO]", error);
            await interaction.editReply({ 
                content: `${Emojis.get('negative') || ''} Erro ao criar o webhook. Verifique minhas permissoes de \`Gerenciar Webhooks\` no canal.` 
            });
        }
    }
};