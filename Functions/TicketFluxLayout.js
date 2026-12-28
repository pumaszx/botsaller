// Flux Applications - fluxo de tickets inspirado nos paineis fornecidos.
// Reaproveita as acoes originais tk_a_* e tk_u_* para manter permissoes e funcionalidades.
const { EmbedBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');
const { Temporario } = require('../DataBaseJson');
const UI = require('./TicketUI');
const { isStaff, getTicketOwnerId } = require('./TicketFechar');
const { eAuto } = require('./EmojiAuto');
const EPH = MessageFlags.Ephemeral;
function icon(...keys) { for(const k of keys){ const e = eAuto(k); if(e) return e; } return undefined; }
function button(id,label,style=2,keys=[],disabled=false){return {type:2,custom_id:id,label,style,disabled,...(icon(...keys)?{emoji:icon(...keys)}:{})};}
function option(label,value,description,keys){ return {label,value,description,...(icon(...keys)?{emoji:icon(...keys)}:{})}; }
function select(id,placeholder,options) {return {type:1,components:[{type:3,custom_id:id,placeholder,options}]};}
function cor(){return 0x37334e;}
function url(guild,id){return `https://discord.com/channels/${guild}/${id}`;}
function abertura({guild,owner,categoria,descricao,staffId}) {
 const e = new EmbedBuilder().setColor(cor()).setAuthor({name:owner.username||'Cliente',iconURL:owner.displayAvatarURL({size:128})})
 .setTitle(categoria || 'Suporte').setDescription('Evite menções.')
 .setFooter({text:`Flux Applications • ${guild.name}`});
 const assumido = !!staffId;
 return {embeds:[e],components:[
  select('tk_flux_painel','📋 Selecione um painel de opções',[
   option('Painel Staff','staff','Ferramentas exclusivas para a equipe',['_staff_emoji','ticketpanel']),
   option('Painel Membro','member','Opções disponíveis para você',['perfil','_people_emoji'])
  ]),
  {type:1,components:[
   button('tk_flux_notify','Notificar',1,['_notify_emoji','relogio']),
   button('tk_assumir',assumido?'Ticket assumido':'Assumir Ticket',2,['ticketpanel','checker'],assumido),
   button('tk_fechar','Deletar e Salvar',4,['_trash_emoji','lixeira'])
  ]}
 ]};
}
function painel(tipo,channel) {
 const staff = tipo==='staff';
 const desc = staff ? [
  '**Adicionar Membro** — Adicione um usuário ao ticket',
  '**Criar Call** — Crie um canal de voz para o atendimento',
  '**Pedir Gank** — Solicite ajuda de outros staffs',
  '**Renomear Ticket** — Altere o nome do ticket',
  '**Definir Prioridade** — Defina a prioridade e o assunto'
 ] : [
  '**Adicionar Participante** — Convide alguém para o ticket',
  '**Chamar Atendente** — Notifique o staff que assumiu seu ticket'
 ];
 const embed=new EmbedBuilder().setColor(cor()).setTitle(staff?'🛡️ Painel Staff':'👤 Painel do Membro')
  .setDescription('Selecione uma ação abaixo para gerenciar o ticket:\n\n'+desc.join('\n'))
  .setFooter({text:staff?'Painel exclusivo para equipe de suporte':'Opções disponíveis para membros'});
 const opts=staff?[
  option('Adicionar Membro','tk_a_add','Adicionar um usuário ao ticket',['_add_emoji']),
  option('Criar Call','tk_a_call','Criar canal de voz temporário',['audio']),
  option('Pedir Gank','flux_gank','Solicitar ajuda de outros staffs',['sino']),
  option('Renomear Ticket','tk_a_renomear','Alterar o nome do ticket',['_lapis_emoji']),
  option('Definir Prioridade','flux_priority','Prioridade e assunto do atendimento',['alerta'])
 ]:[
  option('Adicionar Participante','tk_u_add','Convidar alguém para o ticket',['_add_emoji']),
  option('Chamar Atendente','tk_u_chamar','Notificar a equipe responsável',['sino'])
 ];
 return {embeds:[embed],components:[select('tk_flux_acao','🛡️ Escolha uma ação',opts)],flags:EPH};
}
function dmAssumido({ownerId,staffId,category,guildId,channelId}) {
 const embed = new EmbedBuilder().setColor(0x20d76d).setTitle('Seu Ticket foi Assumido!')
 .setDescription(`Olá <@${ownerId}>! Seu ticket foi assumido por um membro da nossa equipe.\n\n**Atendente**\n<@${staffId}>\n\n**Assumido**\n<t:${Math.floor(Date.now()/1000)}:R>\n\n**Ticket**\n${category||'Suporte'}`)
 .setFooter({text:'Equipe de Suporte • Flux Applications'});
 return {embeds:[embed],components:[{type:1,components:[{type:2,style:5,label:'Ir para o Ticket',url:url(guildId,channelId),...(icon('ticketpanel')?{emoji:icon('ticketpanel')}:{})}]}]};
}
function dmNotificado({category,guildId,channelId}){
 const ticketIcon = UI.Eany('ticketpanel','_ticket_emoji','_folder_emoji') || '🎟️';
 const embed=new EmbedBuilder().setColor(0xf3c833).setTitle(`${ticketIcon} Notificação do Staff no Ticket`)
 .setDescription('Olá! O staff responsável pelo seu ticket notificou você!\n\n**Status**\nAguardando sua resposta...\n\n**Ticket**\n'+(category||'Suporte')+'\n\n**Última atualização**\n<t:'+Math.floor(Date.now()/1000)+':R>')
 .setFooter({text:'Equipe de Suporte • Flux Applications'});
 return {embeds:[embed],components:[{type:1,components:[{type:2,style:5,label:'Ir para o Ticket',url:url(guildId,channelId),...(icon('ticketpanel')?{emoji:icon('ticketpanel')}:{})}]}]};
}
async function handle(interaction, dispatch){
 const id=interaction.customId;
 const channel=interaction.channel;
 const ownerId=channel&&getTicketOwnerId(channel);
 if(!ownerId) return interaction.reply({content:'❌ Esta opção só funciona em um ticket.',flags:EPH});
 const staff=isStaff(interaction.member);
 const owner=interaction.user.id===ownerId;
 const category=Temporario.get(`ticket_categoria_${channel.id}`)||'Suporte';
 if(id==='tk_flux_painel'){
  const chosen=interaction.values[0];
  if(chosen==='staff'&&!staff) return interaction.reply({content:'⛔ Apenas a equipe pode acessar o Painel Staff.',flags:EPH});
  if(chosen==='member'&&!owner) return interaction.reply({content:'⛔ Apenas quem abriu o ticket pode usar o Painel Membro.',flags:EPH});
  return interaction.reply(painel(chosen,channel));
 }
 if(id==='tk_flux_acao'){
  const selected=interaction.values[0];
  if(selected.startsWith('tk_a_')&&!staff || selected.startsWith('tk_u_')&&!owner) return interaction.reply({content:'⛔ Você não tem permissão.',flags:EPH});
  if(selected.startsWith('tk_')) return dispatch(interaction,selected);
  if(selected==='flux_gank'){
   if(!staff) return interaction.reply({content:'⛔ Apenas staffs.',flags:EPH});
   const {configuracao}=require('../DataBaseJson');
   const role=configuracao.get('ConfigRoles.cargosup');
   await channel.send({content:`📣 **Pedido de ajuda da equipe**\n${interaction.user} solicitou apoio para este ticket. ${role?`<@&${role}>`:''}`});
   return interaction.reply({content:'✅ Equipe notificada.',flags:EPH});
  }
  if(selected==='flux_priority'){
    if(!staff) return interaction.reply({content:'⛔ Apenas staffs.',flags:EPH});
    return interaction.reply({content:'**Definir prioridade**',components:[select('tk_flux_prioridade','Escolha a prioridade',[
      option('Baixa','baixa','Atendimento sem urgência',['checker']),
      option('Média','media','Atendimento normal',['relogio']),
      option('Alta','alta','Atendimento prioritário',['alerta'])
    ])],flags:EPH});
  }
 }
 if(id==='tk_flux_prioridade'){
  if(!staff) return interaction.reply({content:'⛔ Apenas staffs.',flags:EPH});
  const nivel=interaction.values[0];
  if(!['baixa','media','alta'].includes(nivel)) return interaction.reply({content:'Prioridade inválida.',flags:EPH});
  const modal=new ModalBuilder().setCustomId(`tk_flux_priority_save_${nivel}`).setTitle('Prioridade do Ticket');
  modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
    .setCustomId('assunto').setLabel('Assunto (opcional)').setStyle(TextInputStyle.Short)
    .setMaxLength(100).setRequired(false).setPlaceholder('Descreva o assunto do atendimento')));
  return interaction.showModal(modal);
 }
 if(id.startsWith('tk_flux_priority_save_')){
  if(!staff) return interaction.reply({content:'⛔ Apenas staffs.',flags:EPH});
  const nivel=id.slice('tk_flux_priority_save_'.length);
  if(!['baixa','media','alta'].includes(nivel)) return interaction.reply({content:'Prioridade inválida.',flags:EPH});
  const assunto=String(interaction.fields.getTextInputValue('assunto')||'').trim();
  Temporario.set(`ticket_prioridade_${channel.id}`,{nivel,assunto,por:interaction.user.id});
  await channel.send({content:`🚦 **Prioridade ${nivel.toUpperCase()}** definida por ${interaction.user}.${assunto?`\n**Assunto:** ${assunto.replace(/@/g,'＠')}`:''}`,allowedMentions:{parse:[]}});
  return interaction.reply({content:`✅ Prioridade alterada para **${nivel}**${assunto?` — ${assunto}`:''}.`,flags:EPH});
 }
 if(id==='tk_flux_notify'){
  if(!staff) return interaction.reply({content:'⛔ Apenas staffs podem notificar.',flags:EPH});
  const key=`ticket_flux_notify_${channel.id}`;
  const last=Number(Temporario.get(key)||0);
  if(Date.now()-last<120000) return interaction.reply({content:'⏳ Aguarde 2 minutos antes de notificar novamente.',flags:EPH});
  const user=await interaction.client.users.fetch(ownerId).catch(()=>null);
  if(!user) return interaction.reply({content:'❌ Usuário não encontrado.',flags:EPH});
  try{await user.send(dmNotificado({category,guildId:interaction.guildId,channelId:channel.id}));}
  catch {return interaction.reply({content:'❌ Não consegui enviar DM. O usuário pode estar com mensagens privadas fechadas.',flags:EPH});}
  Temporario.set(key,Date.now());
  return interaction.reply({content:`✅ | Notificação enviada com sucesso para ${user.username}!`,flags:EPH});
 }
}
module.exports={abertura,painel,dmAssumido,dmNotificado,handle};
