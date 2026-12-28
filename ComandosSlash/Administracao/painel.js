const { EmojisHelper: Emojis } = require("../../DataBaseJson");
const { EmbedBuilder, ApplicationCommandType, ActionRowBuilder,ButtonBuilder } = require("discord.js");
const startTime = Date.now();
const maxMemory = 100;
const usedMemory = process.memoryUsage().heapUsed / 1024 / 1024;
const memoryUsagePercentage = (usedMemory / maxMemory) * 100;
const roundedPercentage = Math.min(100, Math.round(memoryUsagePercentage));
const { Painel } = require("../../Functions/Painel");
const { getPermissions } = require("../../Functions/PermissionsCache.js");


module.exports = {
  name: "panel",
  description: "[👑 | Owner] Use para configurar minhas funcoes",
  type: ApplicationCommandType.ChatInput,

  run: async (client, interaction, message) => {
    const perm = await getPermissions(client.user.id)
    if (perm === null || !perm.includes(interaction.user.id)) {
      return interaction.reply({ content: `${Emojis.get('negative') || ''} | Voce nao possui permissao para usar esse comando.`, ephemeral: true });
    }

    Painel(interaction, client)
  }
}
