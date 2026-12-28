const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { configuracao, perms } = require("../DataBaseJson");

async function gerenciarPerms(interaction, client) {

    const permsusers = perms.all().map((entry, index) => `**${index + 1}** - (<@${entry.ID}> | \`${entry.ID}\`)`).join('\n')

    const embedInfoUsersPerm = new EmbedBuilder()
        .setColor(`${configuracao.get(`Cores.Principal`) == null ? "0cd4cc" : configuracao.get("Cores.Principal")}`)
        .setTitle(`Permissoes`)
        .setDescription(`${perms.all().length == 0 ? `\n\n- Senhor(a) ${interaction.user}, nenhum usuario possui permissao de gerenciar seu ${client.user.username}.` : `- Senhor(a) ${interaction.user}, abaixo voce pode gerenciar as pessoas que podem gerenciar o seu ${client.user.username}.\n\n**Usuarios com permissao:**\n${permsusers}`}`)
        .setFooter({ text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) })
        .setTimestamp();

    const rowConfigUsers = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
        .setCustomId(`selectAdd&RemPerm`)
        .addOptions(
            {
                value: `addPermUser`,
                label: `Adicionar`,
                description: `Adicionar um usuario que ainda nao tem permissao`,
                emoji: `1238417761554927617`
            },
            {
                value: `remPermUser`,
                label: `Remover`,
                description: `Remover um usuario que tem permissao`,
                emoji: `1237188370116120606`
            }
        )
        .setPlaceholder('Clique aqui para redefinir as permissoes')
        .setMaxValues(1)
    );

    const rowConfigUsers2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("resetPerms").setLabel(`Resetar`).setEmoji(eAuto("desfazer")).setStyle(2).setDisabled(false),
        new ButtonBuilder().setCustomId("voltarProtect").setLabel("Voltar").setEmoji(eAuto("_back_emoji")).setStyle(2)
    );

    interaction.editReply({ content: ``, components: [rowConfigUsers, rowConfigUsers2], embeds: [embedInfoUsersPerm] });
}

module.exports = {
    gerenciarPerms,
};