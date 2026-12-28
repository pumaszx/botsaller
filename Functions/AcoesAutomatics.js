const { EmbedBuilder, ApplicationCommandType, ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { produtos, configuracao, Emojis } = require("../DataBaseJson");

async function AcoesAutomaticsConfigs(interaction, client) {

  const embed = new EmbedBuilder()
    .setAuthor({ name: `Flux Applications`, iconURL: "https://i.ibb.co/J3rR09C/Gif-Bot-Cyans.gif" })
    .setColor(`${configuracao.get(`Cores.Principal`) == null ? '0cd4cc' : configuracao.get('Cores.Principal')}`)
    .setTitle(`Moderacao`)
    .setDescription(`- Ola **${interaction.user.displayName ? interaction.user.displayName : interaction.user.username}**, Voce esta no painel de configuracao de moderacao.`)
    .setFooter(
      { text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) ? interaction.guild.iconURL({ dynamic: true }) : null }
    )
    .setTimestamp()


  const select = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`select_AcoesAutomaticsConfigs`)
      .setPlaceholder(`Clique aqui para selecionar`)
      .addOptions(
        new StringSelectMenuOptionBuilder()
          .setLabel(`Limpar Canal`)
          .setValue(`LimpezaAutomatica`)
          .setDescription(`Limpeza Automatica de Mensagens`)
          .setEmoji(`1238300628225228961`),
        new StringSelectMenuOptionBuilder()
          .setLabel(`Gerenciar Canais`)
          .setValue(`GerenciarCanais`)
          .setDescription(`Abertura e Fechamento de Canais`)
          .setEmoji(`1244438113368150061`),
        new StringSelectMenuOptionBuilder()
          .setLabel(`Nukar Canal`)
          .setValue(`SistemaNukar`)
          .setDescription(`Nukar Canal`)
          .setEmoji(`1229787813046915092`),
        new StringSelectMenuOptionBuilder()
          .setLabel(`Boas Vindas`)
          .setValue(`msgbemvindo`)
          .setDescription(`Mensagem de Boas Vindas`)
          .setEmoji(`1243254225799217172`),
        new StringSelectMenuOptionBuilder()
          .setLabel(`Anti-Fake`)
          .setValue(`SistemaAntiFake`)
          .setDescription(`Sistema Anti-Fake`)
          .setEmoji(`1286081797297279091`),
        new StringSelectMenuOptionBuilder()
          .setLabel(`Sistema de Filtro`)
          .setValue(`SistemadeFiltro`)
          .setDescription(`Sistema de Filtro`)
          .setEmoji(`1286078168855478446`),
        new StringSelectMenuOptionBuilder()
          .setLabel(`Repostagem`)
          .setValue(`automaticRepostar`)
          .setDescription(`Repostagem de Mensagens`)
          .setEmoji(`1238303687248576544`),
        new StringSelectMenuOptionBuilder()
          .setLabel(`Mensagens Automaticas`)
          .setValue(`MsgsAutoConfig`)
          .setDescription(`Mensagens Automaticas`)
          .setEmoji(`1238709839685746758`),
      )
  )


  const botoesvoltar = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("voltar1")
      .setLabel(`Voltar`)
      .setEmoji(eAuto("_back_emoji"))
      .setStyle(2),
  )

  await interaction.update({ content: `Configuracoes de moderacao.`, components: [select, botoesvoltar], embeds: [], ephemeral: true })
}
async function SistemaAntiFake(interaction, client) {

  const embed = new EmbedBuilder()
    .setAuthor({ name: `Flux Applications`, iconURL: "https://i.ibb.co/J3rR09C/Gif-Bot-Cyans.gif" })
    .setTitle(`Anti-Fake`)
    .setColor(`${configuracao.get(`Cores.Principal`) == null ? `0cd4cc` : configuracao.get(`Cores.Principal`)}`)
    .setDescription(`- Gerencie o sistema de Anti-Fake do seu servidor.`)

  let AntiFake = configuracao.get(`AntiFake`);

  if (AntiFake) {
    embed.addFields(
      {
        name: `Sistema AntiFake`,
        value: `Dias Minimos: \`${AntiFake?.diasminimos ? AntiFake?.diasminimos : `Nao Definido`}\`\nStatus Bloqueados: \`${AntiFake?.status.length > 0 ? AntiFake?.status.join(`,`).replace(/\s*,\s*$/, ``) : `Nenhum Salvo`}\`\nNomes Bloqueados: \`${AntiFake?.nomes.length > 0 ? AntiFake?.nomes.join(`,`).replace(/\s*,\s*$/, '') : `Nenhum Salvo`}\``
      },
    )
  }

  const botao = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("personalizarantifake")
      .setLabel('Anti-Fake')
      .setEmoji(eAuto("defense_emoji"))
      .setStyle(2),
  )

  const botoesvoltar = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("voltar_AcoesAutomaticsConfigs")
      .setLabel(`Voltar`)
      .setEmoji(eAuto("_back_emoji"))
      .setStyle(2),
  )

  await interaction.update({ content: ``, components: [botao, botoesvoltar], embeds: [embed], ephemeral: true })
}
async function sistemaAntiRaid(interaction, client) {

  let AntiRaid = configuracao.get(`AutomaticSettings.sistemaAntiRaid`);
  let metodopunicao = AntiRaid?.punicao == `RemoverCargos` ? `Remover Todos os Cargos` : AntiRaid?.punicao?.charAt(0).toUpperCase() + AntiRaid?.punicao?.slice(1);

  const embed = new EmbedBuilder()
    .setAuthor({ name: `Flux Applications`, iconURL: "https://i.ibb.co/J3rR09C/Gif-Bot-Cyans.gif" })
    .setTitle(`Anti-Raid - ${AntiRaid?.status ? `HABILITADO` : `DESABILITADO`}`)
    .setColor(`${configuracao.get(`Cores.Principal`) == null ? `0cd4cc` : configuracao.get(`Cores.Principal`)}`)
    .setDescription(`- Gerencie o sistema de Anti-Raid do seu servidor.`)
    .setFields(
      { name: `Canal de Logs:`, value: `${AntiRaid?.canallogs ? `<#${AntiRaid?.canallogs}>` : `\`Nao Definido\``}`, inline: true },
      { name: `Protecao de Convite:`, value: `\`${AntiRaid?.convitepersonalizado ? `Sua URL esta Protegida` : `Sua URL NAO esta Protegida`}\``, inline: true },
      { name: `Metodo de Punicao:`, value: `\`${AntiRaid?.punicao ? metodopunicao : `Remover Todos os Cargos`}\``, inline: true },
    )

  if (AntiRaid?.cargos?.length > 0) {
    let cargos = "";
    AntiRaid?.cargos.forEach((cargo) => {
      cargos += `<@&${cargo}>\n`;
    });
    embed.addFields({ name: `Cargos Imunes`, value: cargos });
  }

  embed.addFields(
    { name: `Protecao de Cargos Deletados [\`${AntiRaid?.ExclusaoCargos?.status ? `${Emojis.get(`checker`)||``}` : `${Emojis.get(`negative`)||``}`}\`]:`, value: `- O usuario podera excluir \`${AntiRaid?.ExclusaoCargos?.quantidadeporminuto || 0}\` Cargos por minutos e \`${AntiRaid?.ExclusaoCargos?.quantidadeporhora || 0}\` por hora.`, inline: false },
    { name: `Protecao de Canais Deletados [\`${AntiRaid?.ExclusaoCanais?.status ? `${Emojis.get(`checker`)||``}` : `${Emojis.get(`negative`)||``}`}\`]:`, value: `- O usuario podera excluir \`${AntiRaid?.ExclusaoCanais?.quantidadeporminuto || 0}\` Canais por minutos e \`${AntiRaid?.ExclusaoCanais?.quantidadeporhora || 0}\` por hora.`, inline: false },
    { name: `Protecao de Banimentos [\`${AntiRaid?.Banimento?.status ? `${Emojis.get(`checker`)||``}` : `${Emojis.get(`negative`)||``}`}\`]:`, value: `- O usuario podera banir \`${AntiRaid?.Banimento?.quantidadeporminuto || 0}\` membros por minutos e \`${AntiRaid?.Banimento?.quantidadeporhora || 0}\` por hora.`, inline: false },
    { name: `Protecao de Expulsoes [\`${AntiRaid?.Expulsao?.status ? `${Emojis.get(`checker`)||``}` : `${Emojis.get(`negative`)||''}`}\`]:`, value: `- O usuario podera expulsar \`${AntiRaid?.Expulsao?.quantidadeporminuto || 0}\` membros por minutos e \`${AntiRaid?.Expulsao?.quantidadeporhora || 0}\` por hora.`, inline: false },
  )



  const botao = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`statusantiraid`)
      .setLabel(`${AntiRaid?.status ? `Desativar` : `Ativar`} Sistema`)
      .setEmoji(eAuto("_settings_emoji"))
      .setStyle(AntiRaid?.status ? 4 : 3),
    new ButtonBuilder()
      .setCustomId(`statusconvitepersonalizado`)
      .setLabel(`${AntiRaid?.convitepersonalizado ? `Desativar` : `Ativar`} Protecao de Convite`)
      .setEmoji(eAuto("_settings_emoji"))
      .setStyle(AntiRaid?.convitepersonalizado ? 4 : 3),
  )
  const botao2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`canallogsantiraid`)
      .setLabel(`Canal de Logs`)
      .setEmoji(eAuto("logs"))
      .setStyle(2),
    new ButtonBuilder()
      .setCustomId(`cargosimunesantiraid`)
      .setLabel(`Cargos Imunes`)
      .setEmoji(eAuto("cargovery"))
      .setStyle(2),
    new ButtonBuilder()
      .setCustomId(`metodopunicao`)
      .setLabel(`Metodo de Punicao`)
      .setEmoji(eAuto("_ban_emoji"))
      .setStyle(2),
  )

  const select = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`metodopunicaoantiraid`)
      .setPlaceholder(`Selecione um metodo de punicao`)
      .addOptions(
        new StringSelectMenuOptionBuilder()
          .setLabel(`Exclusao de Cargos`)
          .setValue(`ExclusaoCargos`)
          .setDescription(`Puna quem ultrapassar o limite de exclusao por Minuto/Hora`)
          .setEmoji(`1232782650385629299`),
        new StringSelectMenuOptionBuilder()
          .setLabel(`Exclusao de Canais`)
          .setValue(`ExclusaoCanais`)
          .setDescription(`Puna quem ultrapassar o limite de exclusao por Minuto/Hora`)
          .setEmoji(`1232782650385629299`),
        new StringSelectMenuOptionBuilder()
          .setLabel(`Banimento`)
          .setValue(`Banimento`)
          .setDescription(`Puna quem ultrapassar o limite de banimentos por Minuto/Hora`)
          .setEmoji(`1232782650385629299`),
        new StringSelectMenuOptionBuilder()
          .setLabel(`Expulsao`)
          .setValue(`Expulsao`)
          .setDescription(`Puna quem ultrapassar o limite de expulsoes por Minuto/Hora`)
          .setEmoji(`1232782650385629299`)
      )
  )

  const botoesvoltar = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("voltarProtect")
      .setLabel(`Voltar`)
      .setEmoji(eAuto("_back_emoji"))
      .setStyle(2),
  )

  await interaction.update({ content: ``, components: [botao, botao2, select, botoesvoltar], embeds: [embed], ephemeral: true })
}
async function LimpezaAutomatica(interaction, client) {

  let canais = configuracao.get(`AutomaticSettings.LimpezaAutomatica.canais`)

  const embed = new EmbedBuilder()
    .setAuthor({ name: `Flux Applications`, iconURL: "https://i.ibb.co/J3rR09C/Gif-Bot-Cyans.gif" })
    .setColor(`${configuracao.get(`Cores.Principal`) == null ? `0cd4cc` : configuracao.get('Cores.Principal')}`)
    .setTitle(`Limpeza Automatica`)
    .setDescription(`- Seu Bot realizara a limpeza automatica das mensagens nos canais selecionados por voce, conforme o horario estabelecido.`)
    .setFooter(
      { text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) ? interaction.guild.iconURL({ dynamic: true }) : null }
    )
    .setTimestamp()

  if (configuracao.get(`AutomaticSettings.LimpezaAutomatica.primeira`) && configuracao.get(`AutomaticSettings.LimpezaAutomatica.segunda`)) {
    let execucoes = configuracao.get(`AutomaticSettings.LimpezaAutomatica`);

    const toTimestamp = hora => {
      let [h, m] = hora.split(`:`);
      let agora = new Date();
      agora.setHours(h, m, 0, 0);

      if (agora < new Date()) {
        agora.setDate(agora.getDate() + 1);
      }

      return Math.floor(agora.getTime() / 1000);
    };

    embed.addFields({
      name: `Horarios de execucao (${execucoes.status ? `Ativo` : 'Inativo'})`,
      value: `\`${execucoes.primeira}\` (Proxima execucao em <t:${toTimestamp(execucoes.primeira)}:R>)\n`
        + `\`${execucoes.segunda}\` (Proxima execucao em <t:${toTimestamp(execucoes.segunda)}:R>)`
    });
  }

  if (canais?.length > 0) {
    let canaismsg = "";
    canais.forEach((canal) => {
      canaismsg += `<#${canal}>\n`;
    });
    embed.addFields({ name: `Canais`, value: canaismsg });
  }


  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("configurarLimpeza")
      .setLabel('Definir Regras')
      .setEmoji(eAuto("_settings_emoji"))
      .setStyle(2),
    new ButtonBuilder()
      .setCustomId("adicionarcanal_LimpezaAutomatica")
      .setLabel('Adicionar Canal')
      .setEmoji(eAuto("_add_emoji"))
      .setStyle(2),
    new ButtonBuilder()
      .setCustomId("removercanal_LimpezaAutomatica")
      .setLabel('Remover Canal')
      .setEmoji(eAuto("_trash_emoji"))
      .setStyle(2)
  )

  const botoesvoltar = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("voltar_AcoesAutomaticsConfigs")
      .setLabel(`Voltar`)
      .setEmoji(eAuto("_back_emoji"))
      .setStyle(2),
  )


  await interaction.update({ content: ``, components: [row1, botoesvoltar], embeds: [embed], ephemeral: true })
}
async function GerenciarCanais(interaction, client) {

  let canais = configuracao.get(`AutomaticSettings.GerenciarCanais.canais`)

  const embed = new EmbedBuilder()
    .setAuthor({ name: `Flux Applications`, iconURL: "https://i.ibb.co/J3rR09C/Gif-Bot-Cyans.gif" })
    .setColor(`${configuracao.get(`Cores.Principal`) == null ? `0cd4cc` : configuracao.get('Cores.Principal')}`)
    .setTitle(`Gerenciar Canais`)
    .setDescription(`- Aqui voce pode gerenciar os canais que o bot ira atuar.`)
    .setFooter(
      { text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) ? interaction.guild.iconURL({ dynamic: true }) : null }
    )
    .setTimestamp()

  if (configuracao.get(`AutomaticSettings.GerenciarCanais.abertura`) && configuracao.get(`AutomaticSettings.GerenciarCanais.fechamento`)) {
    let execucoes = configuracao.get(`AutomaticSettings.GerenciarCanais`);

    const toTimestamp = hora => {
      let [h, m] = hora.split(`:`);
      let agora = new Date();
      agora.setHours(h, m, 0, 0);

      if (agora < new Date()) {
        agora.setDate(agora.getDate() + 1);
      }

      return Math.floor(agora.getTime() / 1000);
    };

    embed.addFields({
      name: `Horarios de execucao (${execucoes.status ? `Ativo` : 'Inativo'})`,
      value: `\`${execucoes.abertura}\` (Abertura em <t:${toTimestamp(execucoes.abertura)}:R>)\n`
        + `\`${execucoes.fechamento}\` (Fechamento em <t:${toTimestamp(execucoes.fechamento)}:R>)`
    });
  }

  if (canais?.length > 0) {
    let canaismsg = "";
    canais.forEach((canal) => {
      canaismsg += `<#${canal}>\n`;
    });
    embed.addFields({ name: `Canais`, value: canaismsg });
  }

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("configurarCanais")
      .setLabel('Definir Regras')
      .setEmoji(eAuto("_settings_emoji"))
      .setStyle(2),
    new ButtonBuilder()
      .setCustomId("adicionarcanal_GerenciarCanais")
      .setLabel('Adicionar Canal')
      .setEmoji(eAuto("_add_emoji"))
      .setStyle(2),
    new ButtonBuilder()
      .setCustomId("removercanal_GerenciarCanais")
      .setLabel('Remover Canal')
      .setEmoji(eAuto("_trash_emoji"))
      .setDisabled(canais?.length == 0)
      .setStyle(2),
  )

  const botoesvoltar = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("voltar_AcoesAutomaticsConfigs")
      .setLabel(`Voltar`)
      .setEmoji(eAuto("_back_emoji"))
      .setStyle(2),
  )

  await interaction.update({ content: ``, components: [row1, botoesvoltar], embeds: [embed], ephemeral: true })
}
async function SistemaNukar(interaction, client) {

  let canais = configuracao.get(`AutomaticSettings.SistemaNukar.canais`)

  const embed = new EmbedBuilder()
    .setAuthor({ name: `Flux Applications`, iconURL: "https://i.ibb.co/J3rR09C/Gif-Bot-Cyans.gif" })
    .setColor(`${configuracao.get(`Cores.Principal`) == null ? `0cd4cc` : configuracao.get('Cores.Principal')}`)
    .setTitle(`Nukar Canal`)
    .setDescription(`- Aqui voce pode configurar o sistema de nukar.`)
    .setFooter(
      { text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) ? interaction.guild.iconURL({ dynamic: true }) : null }
    )
    .setTimestamp()

  if (configuracao.get(`AutomaticSettings.SistemaNukar.horario`)) {
    let execucoes = configuracao.get(`AutomaticSettings.SistemaNukar`);

    const toTimestamp = hora => {
      let [h, m] = hora.split(`:`);
      let agora = new Date();
      agora.setHours(h, m, 0, 0);

      if (agora < new Date()) {
        agora.setDate(agora.getDate() + 1);
      }

      return Math.floor(agora.getTime() / 1000);
    };

    embed.addFields({
      name: `Horario de execucao (${execucoes.status ? `Ativo` : 'Inativo'})`,
      value: `\`${execucoes.horario}\` (Proxima execucao em <t:${toTimestamp(execucoes.horario)}:R>)`
    });
  }

  if (canais?.length > 0) {
    let canaismsg = "";
    canais.forEach((canal) => {
      canaismsg += `<#${canal}>\n`;
    });
    embed.addFields({ name: `Canais`, value: canaismsg });
  }

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("configurarNukar")
      .setLabel('Definir Regras')
      .setEmoji(eAuto("_settings_emoji"))
      .setStyle(2),
    new ButtonBuilder()
      .setCustomId("adicionarcanal_SistemaNukar")
      .setLabel('Adicionar Canal')
      .setEmoji(eAuto("_add_emoji"))
      .setStyle(2),
    new ButtonBuilder()
      .setCustomId("removercanal_SistemaNukar")
      .setLabel('Remover Canal')
      .setEmoji(eAuto("_trash_emoji"))
      .setDisabled(canais?.length == 0)
      .setStyle(2),
  )

  const botoesvoltar = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("voltar_AcoesAutomaticsConfigs")
      .setLabel(`Voltar`)
      .setEmoji(eAuto("_back_emoji"))
      .setStyle(2),
  )

  await interaction.update({ content: ``, components: [row1, botoesvoltar], embeds: [embed], ephemeral: true })
}
async function SistemadeFiltro(interaction, client) {

  let info = configuracao.get(`AutomaticSettings.SistemadeFiltro`);

  const embed = new EmbedBuilder()
    .setAuthor({ name: `Flux Applications`, iconURL: "https://i.ibb.co/J3rR09C/Gif-Bot-Cyans.gif" })
    .setColor(`${configuracao.get(`Cores.Principal`) == null ? `0cd4cc` : configuracao.get('Cores.Principal')}`)
    .setTitle(`Sistema de Filtro`)
    .setDescription(`- Aqui voce pode configurar o sistema de filtro.`)
    .setFooter(
      { text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) ? interaction.guild.iconURL({ dynamic: true }) : null }
    )
    .setTimestamp()

  if (info) {
    const ms = require('ms');
    let tempo = info?.tempo == `permanente` ? `Punicao permantente.` : info?.tempo != undefined ? `${ms(info?.tempo)}` : `Nao Definido`;
    embed.addFields(
      { name: `Regras de Execucao (${info?.status ? `Ativo` : `Inativo`})`, value: `Punicao: \`${info?.punicao ? info?.punicao?.charAt(0).toUpperCase() + info?.punicao?.slice(1) : `Sem Punicao`}\`\nTempo: \`${info?.tempo == `permanente` ? `Punicao permantente.` : `${tempo}`}\`` },
    )
  }

  if (info?.cargos?.length > 0) {
    let cargos = "";
    info.cargos.forEach((cargo) => {
      cargos += `<@&${cargo}>\n`;
    });

    embed.addFields({ name: `Cargos Imunes`, value: cargos });
  }

  if (info?.categoria?.length > 0) {
    let categorias = "";
    info.categoria.forEach((categoria) => {
      categorias += `<#${categoria}>\n`;
    });

    embed.addFields({ name: `Categorias Imunes`, value: categorias });
  }

  if (info?.links?.length > 0 || info?.palavras?.length > 0) {
    let links = "";
    let palavras = "";

    info?.links.forEach((link) => {
      links += `${link.trim()}, `;
    });

    info?.palavras.forEach((palavra) => {
      palavras += `${palavra.trim()}, `;
    });

    if (links.length > 0) {
      links = links.slice(0, -2);
    }

    if (palavras.length > 0) {
      palavras = palavras.slice(0, -2);
    }

    let stringsalva = "";
    if (links.length > 0) {
      stringsalva += `Links: \`${links}\`\n`;
    }

    if (palavras.length > 0) {
      stringsalva += `Palavras: \`${palavras}\`\n`;
    }

    embed.addFields({
      name: `Informacoes de Filtros`,
      value: `Filtrar Convites: \`${info?.convites ? `Ativo` : 'Inativo'}\`\n${stringsalva}`
    });

  }

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("configurarFiltro")
      .setLabel('Definir Regras')
      .setEmoji(eAuto("_settings_emoji"))
      .setStyle(2),
    new ButtonBuilder()
      .setCustomId("configuracaoexcecao")
      .setLabel('Definir Excecoes')
      .setEmoji(eAuto("_settings_emoji"))
      .setStyle(2),
    new ButtonBuilder()
      .setCustomId("adicionarFiltro")
      .setLabel('Gerenciar Filtro')
      .setEmoji(eAuto("_add_emoji"))
      .setStyle(2),
  )

  const botoesvoltar = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("voltar_AcoesAutomaticsConfigs")
      .setLabel('Voltar')
      .setEmoji(eAuto("_back_emoji"))
      .setStyle(2),
  )

  await interaction.update({ content: ``, components: [row1, botoesvoltar], embeds: [embed], ephemeral: true })
}
async function msgbemvindo(interaction, client) {
  let msg = configuracao.get(`Entradas.msg`) || "Nao definido";

  const mapeamentoSubstituicao = {
    "{member}": `<@${interaction.user.id}>`,
    "{guildname}": `${interaction.guild.name}`
  };

  const substituirPalavras = (match) => mapeamentoSubstituicao[match] || match;
  const stringNova = msg.replace(/{member}|{guildname}/g, substituirPalavras);

  const embed = new EmbedBuilder()
    .setAuthor({ name: `Flux Applications`, iconURL: "https://i.ibb.co/J3rR09C/Gif-Bot-Cyans.gif" })
    .setColor(`${configuracao.get(`Cores.Principal`) == null ? "0cd4cc" : configuracao.get("Cores.Principal")}`)
    .setTitle("Configurar Boas vindas")
    .setDescription(`- Aqui voce pode configurar a mensagem de boas vindas.`)
    .setFields(
      { name: `Mensagem`, value: `${configuracao.get("Entradas.msg") == null ? "Nao definido" : stringNova}` }
    )
    .setFooter({ text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) ? interaction.guild.iconURL({ dynamic: true }) : null })
    .setTimestamp();

  if (configuracao.get(`Entradas.tempo`)) {
    embed.addFields({ name: `Tempo`, value: `\`${configuracao.get(`Entradas.tempo`)} segundos\`` });
  }

  if (configuracao.get(`Entradas.canais`)?.length > 0) {
    let canais = "";
    configuracao.get(`Entradas.canais`).forEach((canal) => {
      canais += `<#${canal}>\n`;
    });
    embed.addFields({ name: `Canais`, value: canais });
  }

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("editarmensagemboasvindas").setLabel("Editar").setEmoji(eAuto("_lapis_emoji")).setStyle(2),
    new ButtonBuilder().setCustomId('canaisboasvindas').setLabel('Canais').setEmoji(eAuto("logss")).setStyle(2),
  );

  const botoesvoltar = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("voltar_AcoesAutomaticsConfigs")
      .setLabel('Voltar')
      .setEmoji(eAuto("_back_emoji"))
      .setStyle(2),
  )

  await interaction.update({ components: [row2, botoesvoltar], content: ``, embeds: [embed], ephemeral: true });
}
async function msgbemvindocanais(interaction, client) {
  let msg = configuracao.get(`Entradas.msg`);
  const mapeamentoSubstituicao = {
    "{member}": `<@${interaction.user.id}>`,
    "{guildname}": `${interaction.guild.name}`
  };

  const substituirPalavras = (match) => mapeamentoSubstituicao[match] || match;
  const stringNova = msg ? msg?.replace(/{member}|{guildname}/g, substituirPalavras) : "Nao definido";

  const embed = new EmbedBuilder()
    .setAuthor({ name: `Flux Applications`, iconURL: "https://i.ibb.co/J3rR09C/Gif-Bot-Cyans.gif" })
    .setColor(`${configuracao.get(`Cores.Principal`) == null ? "0cd4cc" : configuracao.get("Cores.Principal")}`)
    .setTitle("Configurar Boas vindas")
    .setDescription(`- Aqui voce pode configurar a mensagem de boas vindas.`)
    .setFields(
      { name: `Mensagem`, value: `${configuracao.get("Entradas.msg") == null ? "Nao definido" : stringNova}` }
    )
    .setFooter({ text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) ? interaction.guild.iconURL({ dynamic: true }) : null })
    .setTimestamp();

  if (configuracao.get(`Entradas.tempo`)) {
    embed.addFields({ name: `Tempo`, value: `\`${configuracao.get(`Entradas.tempo`)} segundos\`` });
  }

  if (configuracao.get(`Entradas.canais`)?.length > 0) {
    let canais = "";
    configuracao.get(`Entradas.canais`).forEach((canal) => {
      canais += `<#${canal}>\n`;
    });
    embed.addFields({ name: `Canais`, value: canais });
  }

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("adicionarcanal_msgbemvindocanais").setLabel("Adicionar Canais").setEmoji(eAuto("_add_emoji")).setStyle(2),
    new ButtonBuilder().setCustomId("removercanalboasvindas").setLabel("Remover Canais").setEmoji(eAuto("_trash_emoji")).setStyle(2).setDisabled(configuracao.get(`Entradas.canais`)?.length == 0)
  );

  const botoesvoltar = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("voltar_msgbemvindo")
      .setLabel('Voltar')
      .setEmoji(eAuto("_back_emoji"))
      .setStyle(2),
  )

  await interaction.update({ content: ``, embeds: [embed], components: [row1, botoesvoltar], ephemeral: true });
}


module.exports = {
  AcoesAutomaticsConfigs,
  LimpezaAutomatica,
  msgbemvindo,
  msgbemvindocanais,
  GerenciarCanais,
  SistemaNukar,
  sistemaAntiRaid,
  SistemadeFiltro,
  SistemaAntiFake
}
