// Flux Applications: sincroniza emojis locais com os emojis da aplicacao.
// Nao requer permissoes de criar emojis no servidor; apenas administradores do bot.
const { ApplicationCommandType, ApplicationCommandOptionType, MessageFlags } = require('discord.js');
const { getPermissions } = require('../../Functions/PermissionsCache');
const { UploadEmojis } = require('../../FunctionEmojis/EmojisFunction');
const config = require('../../config.json');
let ocupado = false;
module.exports = {
 name: 'add_emojis', description: 'Sincroniza os emojis do bot Flux em lotes', type: ApplicationCommandType.ChatInput,
 options: [{ name:'quantidade', description:'Maximo por execucao (1 a 100; padrao 25)', type:ApplicationCommandOptionType.Integer, min_value:1, max_value:100, required:false }],
 run: async (client, interaction) => {
   const autorizados = await getPermissions(client.user.id).catch(() => []);
   const donos = [config.owner, ...(Array.isArray(config.owners) ? config.owners : [])].filter(Boolean).map(String);
   if (!donos.includes(interaction.user.id) && !(Array.isArray(autorizados) && autorizados.includes(interaction.user.id))) {
     return interaction.reply({content:'⛔ Apenas administradores autorizados do bot podem executar este comando.',flags:MessageFlags.Ephemeral});
   }
   if (ocupado) return interaction.reply({content:'⏳ Uma sincronizacao de emojis ja esta em andamento.',flags:MessageFlags.Ephemeral});
   ocupado = true;
   await interaction.deferReply({flags:MessageFlags.Ephemeral});
   try {
     const quantidade = interaction.options.getInteger('quantidade') || 25;
     const r = await UploadEmojis(client,{limit:quantidade});
     await interaction.editReply(`✅ Sincronizacao finalizada. Emojis registrados nesta execucao: **${r.registrados}**. Atualmente na aplicacao: **${r.disponiveis}**. Imagens locais: **${r.total}**.\nSe ainda faltarem emojis, execute novamente /add_emojis. O Discord pode limitar a quantidade de emojis por aplicacao ou as requisicoes de criacao.`);
   } catch(e) { console.error('[add_emojis]',e); await interaction.editReply('❌ Nao foi possivel sincronizar: '+String(e.message).slice(0,150)); }
   finally { ocupado = false; }
 }
};
