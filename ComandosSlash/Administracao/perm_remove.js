const { EmojisHelper: Emojis } = require("../../DataBaseJson");
const Discord = require("discord.js");
const fs = require("fs");
const path = require("path");

module.exports = {
  name: "perm_remove",
  description: "[👑 | Owner] Use este comando para remover a permissao de um usuario para gerenciar meu sistema.",
  type: Discord.ApplicationCommandType.ChatInput,
  options: [
    {
      name: "user",
      description: "Usuario que tera a permissao removida",
      type: Discord.ApplicationCommandOptionType.User,
      required: true,
    },
  ],

  run: async (client, interaction, message) => {
    const user = interaction.options.getUser('user');
    const config = require("../../config.json");

    const permsFilePath = path.join(__dirname, '..', '..', 'DataBaseJson', 'perms.json');
    if (!fs.existsSync(permsFilePath)) {
      return interaction.reply({ content: `${Emojis.get('negative') || ''} O arquivo de permissoes nao existe.`, ephemeral: true });
    }

    if (config.owner !== interaction.user.id) {
      return interaction.reply({ content: `${Emojis.get('negative') || ''} Voce nao possui permissao para remover um usuario da lista de permissoes.`, ephemeral: true });
    }

    let perms;
    try {
      perms = require(permsFilePath);
    } catch (error) {
      console.error("Erro ao carregar o arquivo de permissoes:", error);
      return interaction.reply({ content: `${Emojis.get('negative') || ''} O arquivo de permissoes nao pode ser carregado.`, ephemeral: true });
    }

    if (!perms[user.id]) {
      return interaction.reply({ content: `${Emojis.get('negative') || ''} O usuario ${user} nao esta na lista de permissoes do BOT.`, ephemeral: true });
    }

    delete perms[user.id];
    try {
      fs.writeFileSync(permsFilePath, JSON.stringify(perms, null, 2));
      interaction.reply({ content: `${Emojis.get('checker') || ''} O usuario ${user} foi removido da lista de permissoes do BOT.`, ephemeral: true });
    } catch (error) {
      console.error("Erro ao salvar o arquivo de permissoes:", error);
      interaction.reply({ content: `${Emojis.get('negative') || ''} Houve um erro ao salvar o arquivo de permissoes.`, ephemeral: true });
    }
  }
}
