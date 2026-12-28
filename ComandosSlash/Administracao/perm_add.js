const Discord = require("discord.js");
const fs = require("fs");
const path = require("path");
const config = require("../../config.json"); 
const { Emojis } = require("../../DataBaseJson");

module.exports = {
  name: "perm_add",
  description: "[👑 | Owner] Use este comando para conceder permissao a um usuario para gerenciar meu sistema.",
  type: Discord.ApplicationCommandType.ChatInput,
  options: [
    {
      name: "user",
      description: "Usuario que vai receber a permissao",
      type: Discord.ApplicationCommandOptionType.User,
      required: true,
    },
  ],

  run: async (client, interaction, message) => {
    const user = interaction.options.getUser(`user`);

    
    if (interaction.user.id !== config.owner) {
      return interaction.reply({
        content: `${Emojis.get(`negative`)} Apenas o Titular da Compra pode usar Esse Comando`,
        ephemeral: true,
      });
    }

    let perms;
    const filePath = path.join(__dirname, '..', '..', 'DataBaseJson', `perms.json`);
    try {
      if (fs.existsSync(filePath)) {
        perms = require(filePath);
      } else {
        perms = {};
      }
    } catch (error) {
      console.error("Erro ao carregar o arquivo de permissoes:", error);
      return interaction.reply({
        content: `${Emojis.get(`negative`)} O arquivo de permissoes nao pode ser carregado.`,
        ephemeral: true,
      });
    }

    if (!perms[user.id]) {
      perms[user.id] = user.id;
      try {
        fs.writeFileSync(filePath, JSON.stringify(perms, null, 2));
        interaction.reply({
          content: `${Emojis.get(`checker`)} O usuario ${user} foi adicionado a lista de permissoes do BOT.`,
          ephemeral: true,
        });
      } catch (error) {
        console.error("Erro ao salvar o arquivo de permissoes:", error);
        interaction.reply({
          content: `${Emojis.get(`negative`)} Houve um erro ao salvar o arquivo de permissoes.`,
          ephemeral: true,
        });
      }
    } else {
      return interaction.reply({
        content: `${Emojis.get(`negative`)} O usuario ja possui permissao no BOT.`,
        ephemeral: true,
      });
    }
  }
};
