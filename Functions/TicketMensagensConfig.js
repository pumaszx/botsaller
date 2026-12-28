const { ActionRowBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ButtonBuilder } = require("discord.js");
const { tickets } = require("../DataBaseJson");
const { res } = require("../res");
const { eAuto } = require("./EmojiAuto");

const MENSAGENS = [
  ["painel", "Mensagem do painel de abertura", "Texto apresentado no painel público para abrir ticket."],
  ["abertura", "Mensagem de abertura", "Mensagem inicial dentro do ticket."],
  ["assumir", "Mensagem ao assumir", "Aviso quando um atendente assume o ticket."],
  ["liberar", "Mensagem ao liberar", "Aviso quando o ticket volta para a fila."],
  ["fechar", "Mensagem ao fechar", "Aviso de encerramento do ticket."],
  ["notificar", "Mensagem de notificação", "Avisos enviados ao cliente ou à equipe."],
  ["adicionar", "Mensagem ao adicionar usuário", "Confirmação ao adicionar uma pessoa."],
  ["remover", "Mensagem ao remover usuário", "Confirmação ao remover uma pessoa."],
  ["call", "Mensagem de call", "Avisos de criação, solicitação e encerramento de call."],
  ["transcript", "Mensagem de transcript", "Mensagem relacionada à geração do transcript."],
  ["resolver", "Mensagem ao resolver", "Aviso de ticket marcado como resolvido."],
  ["reabrir", "Mensagem ao reabrir", "Aviso de ticket reaberto."],
  ["chamar_staff", "Mensagem ao chamar atendente", "Aviso quando o cliente chama a equipe."],
  ["sair", "Mensagem ao sair", "Aviso quando o cliente sai do ticket."],
];
const getPainel = id => tickets.get(`tickets.paineis.${id}`);
const getSaved = (id,key) => tickets.get(`tickets.paineis.${id}.mensagens.${key}`) || "";
function menuMensagens(id) {
  const menu = new StringSelectMenuBuilder().setCustomId(`tkmsg_select:${id}`).setPlaceholder("Selecione a mensagem que deseja editar");
  menu.addOptions(MENSAGENS.map(([key,label,desc])=>({label,description:desc,value:key})));
  return menu;
}
async function paginaMensagensTicket(interaction,id) {
  if (!getPainel(id)) return interaction.reply({content:"Painel de ticket não encontrado.",ephemeral:true});
  const rows=[new ActionRowBuilder().addComponents(menuMensagens(id)),new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`ticket_gerenciar_${id}`).setLabel("Voltar").setEmoji(eAuto("_back_emoji")).setStyle(2))];
  const payload=res.main({type:10,content:`-# Painel > Ticket > ${getPainel(id).titulo}`},{type:14},{type:10,content:"## Personalizar mensagens do ticket"},{type:10,content:"Selecione uma mensagem para editar o texto. As variáveis disponíveis incluem `{usuario}`, `{servidor}`, `{categoria}` e `{staff}`. Deixe o campo vazio para restaurar o padrão."}).with({components:rows,flags:[64]});
  return interaction.update(payload).catch(()=>interaction.reply(payload));
}
async function abrirEditorMensagem(interaction) {
  const [,id]=interaction.customId.split(":"); const key=interaction.values[0];
  const item=MENSAGENS.find(x=>x[0]===key); if(!item || !getPainel(id)) return interaction.reply({content:"Configuração inválida.",ephemeral:true});
  const modal=new ModalBuilder().setCustomId(`tkmsg_modal:${id}:${key}`).setTitle(item[1].slice(0,45));
  const input=new TextInputBuilder().setCustomId("texto").setLabel("Texto da mensagem").setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(4000).setPlaceholder("Digite o texto ou deixe vazio para restaurar o padrão.");
  const saved=getSaved(id,key); if(saved) input.setValue(saved.slice(0,4000));
  modal.addComponents(new ActionRowBuilder().addComponents(input));
  return interaction.showModal(modal);
}
async function salvarMensagemTicket(interaction) {
  const [,id,key]=interaction.customId.split(":"); const item=MENSAGENS.find(x=>x[0]===key);
  if(!item || !getPainel(id)) return interaction.reply({content:"Configuração inválida.",ephemeral:true});
  const value=interaction.fields.getTextInputValue("texto").trim();
  if(value) tickets.set(`tickets.paineis.${id}.mensagens.${key}`,value); else tickets.delete(`tickets.paineis.${id}.mensagens.${key}`);
  await interaction.reply({content:`Mensagem **${item[1]}** ${value?"atualizada":"restaurada para o padrão"}.`,ephemeral:true});
}
async function paginaModoTicket(interaction,id) {
  const painel=getPainel(id); if(!painel) return interaction.reply({content:"Painel de ticket não encontrado.",ephemeral:true});
  const menu=new StringSelectMenuBuilder().setCustomId(`tkmodo_select:${id}`).setPlaceholder("Escolha como os tickets serão criados").addOptions(
    {label:"Tópico privado",description:"Cria uma thread privada no canal do painel.",value:"thread",default:(painel.modoTicket||"thread")==="thread"},
    {label:"Canal privado",description:"Cria um canal separado com permissões privadas.",value:"channel",default:painel.modoTicket==="channel"}
  );
  const payload=res.main({type:10,content:`## Modo de criação do ticket`},{type:10,content:`Modo atual: **${painel.modoTicket==="channel"?"Canal privado":"Tópico privado"}**\nA alteração vale para os próximos tickets criados.`}).with({components:[new ActionRowBuilder().addComponents(menu),new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`ticket_gerenciar_${id}`).setLabel("Voltar").setEmoji(eAuto("_back_emoji")).setStyle(2))],flags:[64]});
  return interaction.update(payload).catch(()=>interaction.reply(payload));
}
async function salvarModoTicket(interaction) {
  const [,id]=interaction.customId.split(":"); const modo=interaction.values[0];
  if(!getPainel(id)||!['thread','channel'].includes(modo)) return interaction.reply({content:"Configuração inválida.",ephemeral:true});
  tickets.set(`tickets.paineis.${id}.modoTicket`,modo);
  await interaction.update({content:`Modo do ticket atualizado para **${modo==="channel"?"Canal privado":"Tópico privado"}**. A mudança vale para os próximos tickets.`,components:[]});
}
module.exports={paginaMensagensTicket,abrirEditorMensagem,salvarMensagemTicket,paginaModoTicket,salvarModoTicket,MENSAGENS};
