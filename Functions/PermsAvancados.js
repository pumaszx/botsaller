const { ApplicationCommandType, EmbedBuilder, Webhook, StringSelectMenuBuilder, ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const fs = require("fs");
const path = require("path");
const client = require("discord.js")
const { produtos, configuracao } = require("../DataBaseJson");
const startTime = Date.now();
const maxMemory = 100;
const usedMemory = process.memoryUsage().heapUsed / 1024 / 1024;
const memoryUsagePercentage = (usedMemory / maxMemory) * 100;
const roundedPercentage = Math.min(100, Math.round(memoryUsagePercentage));

function getSaudacao() {
  const brazilTime = new Date().toLocaleString("en-US", {timeZone: "America/Sao_Paulo"});
  const hora = new Date(brazilTime).getHours();

  if (hora < 12) {
      return 'Bom dia';
  } else if (hora < 18) {
      return 'Boa tarde';
  } else {
      return 'Boa noite';
  }
}


async function PermsAvancados24(interaction, client) {

    const embed = new EmbedBuilder()
    .setColor("Aqua")
    .setAuthor({ name: "Sistema de permissao avancada", iconURL: 'https://cdn.discordapp.com/emojis/1238672086164049930.png?size=2048' })
    .setDescription("> ** Gerencie Permissoes avancadas de usuarios especificos**")
    .setFooter({ text: "Sistema de permissao avancada", iconURL: 'https://cdn.discordapp.com/emojis/1250223548019245099.gif?size=2048' })
    .setTimestamp();

const selectMenu = new StringSelectMenuBuilder()
    .setCustomId('selectmenuperm24')
    .setPlaceholder('Configuracao de permissao avancada')
    .addOptions([
        {
            label: 'Configuracoes De Perm de pagamento',
            description: 'Adicionar permissao para um usuario conseguir acessar a configuracao de pagamento',
            emoji: '1259713258395537418',
            value: 'pagamentoperm24',
        },
        {
            label: 'Remover Permissao',
            description: 'Retirar permissao de um usuario ( Ira tirar todas as perms avancadas dele )',
            emoji: '1269773207544664084',
            value: 'removerperm24',
        },
        {
            label: 'Lista de permissoes',
            description: 'Ver Todos os usuarios com permissoes Avancadas',
            emoji: '1231917967441264740',
            value: 'listaperm24',
        },
    ]);

const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
        .setCustomId("permissaoadm")
        .setLabel('Voltar')
        .setEmoji(eAuto("_back_emoji"))
        .setStyle(2)
        .setDisabled(false)
);

const row2 = new ActionRowBuilder().addComponents(selectMenu)

await interaction.update({ embeds: [embed], content: `${getSaudacao()} Senhor ${interaction.user}`, components: [row2, row], ephemeral: true });


}


module.exports = {
    PermsAvancados24
}
