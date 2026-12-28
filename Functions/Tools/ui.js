const {
  ContainerBuilder,
  TextDisplayBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  StringSelectMenuBuilder,
  ChannelType,
  MessageFlags,
} = require('discord.js');
const Emojis = require('./emojis');

// ── Primitivos ───────────────────────────────

function textContainer(text) {
  return new ContainerBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent(text)
  );
}

function imageGallery(url) {
  try {
    const parsedUrl = new URL(url);
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) return null;
    return new MediaGalleryBuilder().addItems(
      new MediaGalleryItemBuilder().setURL(parsedUrl.toString())
    );
  } catch {
    return null;
  }
}

function ephemeralPayload(text, components = []) {
  return {
    components: [textContainer(text), ...components],
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
  };
}

function publicPayload(text, components = []) {
  return {
    components: [textContainer(text), ...components],
    flags: MessageFlags.IsComponentsV2,
  };
}

// ── Painel de gerenciamento ──────────────────

function buildPanelContainer(user, state) {
  const lines = [
    '# Configurações Do Tools',
    '',
    `**Canal de Logs:** ${state.logsChannelId ? `<#${state.logsChannelId}>` : '`Não configurado`'}`,
    `**Canal do Painel:** ${state.panelChannelId ? `<#${state.panelChannelId}>` : '`Não configurado`'}`,
  ];

  if (state.embedDesc) {
    lines.push(
      '',
      '## Embed Configurada',
      `**Título:** ${state.embedTitle || '`Sem título`'}`,
      `**Descrição:** ${state.embedDesc.length > 60 ? state.embedDesc.substring(0, 60) + '...' : state.embedDesc}`,
      `**Imagem:** ${state.embedUrl ? 'Configurada' : '`Sem imagem`'}`
    );
  }

  return new ContainerBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent(lines.join('\n'))
  );
}

function buildPanelComponents(state) {
  const logsSelect = new ActionRowBuilder().addComponents(
    new ChannelSelectMenuBuilder()
      .setCustomId('tools_select_logs_channel')
      .setPlaceholder(state.logsChannelId ? 'Canal de logs selecionado' : 'Selecionar Canal de Logs')
      .addChannelTypes(ChannelType.GuildText)
  );

  const panelSelect = new ActionRowBuilder().addComponents(
    new ChannelSelectMenuBuilder()
      .setCustomId('tools_select_panel_channel')
      .setPlaceholder(state.panelChannelId ? 'Canal do painel selecionado' : 'Selecionar Canal do Painel')
      .addChannelTypes(ChannelType.GuildText)
  );

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('tools_btn_embed').setEmoji(Emojis.embed).setLabel('Embed').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tools_btn_send_panel').setEmoji(Emojis.play).setLabel('Enviar Painel').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tools_btn_banlist_open').setEmoji(Emojis.ban).setLabel('Banlist').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tools_btn_sistema_open').setEmoji(Emojis.flag).setLabel('Sistema').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tools_btn_voltar').setEmoji(Emojis.back).setLabel('Voltar').setStyle(ButtonStyle.Secondary)
  );

  return [logsSelect, panelSelect, buttons];
}

function buildManagementContainer(user, state) {
  const container = buildPanelContainer(user, state);
  for (const row of buildPanelComponents(state)) {
    container.addActionRowComponents(row);
  }
  return container;
}

// ── Painel enviado ao canal ──────────────────

function buildSentPanelComponents(maintenanceTools = {}) {
  const BASE_TOOLS = [
    { value: 'connect_account', label: 'Conectar Conta',     description: 'Conectar Sua Conta Para Usar As Ferramentas', emoji: Emojis.member           },
    { value: 'farm_call',       label: 'Farm Call',          description: 'Mantenha Sua Conta Em Call',                  emoji: Emojis.headset          },
    { value: 'leave_call',      label: 'Sair Call',          description: 'Saia Da Call',                                emoji: Emojis.headset          },
    { value: 'leave_servers',   label: 'Sair De Servidores', description: 'Saia Dos Servidores Que Você Está',           emoji: Emojis.trabalhoemequipe },
    { value: 'leave_groups',    label: 'Sair Grupos',        description: 'Saia De Todos Grupos',                        emoji: Emojis.trabalhoemequipe },
    { value: 'remove_friends',  label: 'Remover Amizades',   description: 'Remova Suas Amizades De Forma Rápida',        emoji: Emojis.removerusuario   },
    { value: 'close_dms',       label: 'Fechar DMs',         description: 'Feche Todas Suas DMs Abertas',                emoji: Emojis.balaodefala      },
    { value: 'clear_dms',       label: 'Limpar DMs',         description: 'Apague Todas Mensagens Na DM',                emoji: Emojis.balaodefala      },
  ];

  const options = BASE_TOOLS.map(t => ({
    label:       t.label,
    description: maintenanceTools[t.value] ? 'Em Manutenção' : t.description,
    value:       t.value,
    emoji:       t.emoji,
  }));

  const optionsRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('tools_select_tools_option')
      .setPlaceholder('Opções do Tools')
      .addOptions(options)
  );
  return [optionsRow];
}

// ── Painel inicial (/painel) ─────────────────

function formatUptime(totalSeconds) {
  let remaining = Math.max(0, Math.floor(totalSeconds));
  const units = [
    [31536000, 'ano', 'anos'],
    [86400, 'dia', 'dias'],
    [3600, 'hora', 'horas'],
    [60, 'minuto', 'minutos'],
    [1, 'segundo', 'segundos'],
  ];
  const parts = [];
  for (const [unitSeconds, singular, plural] of units) {
    const value = Math.floor(remaining / unitSeconds);
    if (value > 0) {
      parts.push(`${value} ${value === 1 ? singular : plural}`);
      remaining %= unitSeconds;
    }
    if (parts.length === 2) break;
  }
  return parts.length > 0 ? parts.join(', ') : '0 segundos';
}

function buildInitialPanel(user, ping = 0) {
  const container = new ContainerBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent([
      '## Painel De Controle',
      `> **Ping:** \`${ping}ms\``,
      `> **Tempo Online:** \`${formatUptime(process.uptime())}\``,
    ].join('\n'))
  );

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('tools_open')
      .setEmoji(Emojis.ferramentas)
      .setLabel('Tools')
      .setStyle(ButtonStyle.Secondary)
  );

  return container.addActionRowComponents(row);
}

// ── Painel Sistema (Manutenção) ─────────────

function buildSistemaContainer(user, globalOn, maintenanceTools, allTools) {
  const maintenanceCount = Object.values(maintenanceTools).filter(Boolean).length;
  const totalTools = allTools.length;

  const lines = [
    `-# Olá **${user.username}**, Você Abriu O Sistema De Manutenção Do Tools.`,
    `> Manutenção: ${globalOn ? '`Ativa`' : '`Desligada`'}`,
    `> Tools: \`${totalTools}\``,
    `> Em manutenção: \`${maintenanceCount}/${totalTools}\``,
  ];

  const options = allTools.map(t => ({
    label:       t.label,
    description: maintenanceTools[t.value] ? 'Em Manutenção' : t.description,
    value:       t.value,
  }));

  const toggleLabel = globalOn ? 'Desligar Manutenção' : 'Ligar Manutenção';
  const toggleStyle = globalOn ? ButtonStyle.Secondary : ButtonStyle.Success;

  const container = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')))
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('tools_btn_maintenance_toggle')
          .setEmoji(Emojis.verificar)
          .setLabel(toggleLabel)
          .setStyle(toggleStyle),
        new ButtonBuilder()
          .setCustomId('tools_btn_voltar_tools')
          .setEmoji(Emojis.back)
          .setLabel('Voltar')
          .setStyle(ButtonStyle.Secondary)
      )
    )
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('tools_select_maintenance_tool')
          .setPlaceholder('Tool para manutenção...')
          .addOptions(options)
      )
    );

  return container;
}

// ── Painel Banlist ───────────────────────────

function buildBanlistContainer(ids) {
  const lines = ['# Banlist - Tools', ''];
  if (ids.length === 0) {
    lines.push('Nenhum usuário banido no momento.');
  } else {
    lines.push(`Total de banidos: **${ids.length}**`, '');
    for (const id of ids) {
      lines.push(`> \`${id}\``);
    }
  }

  const container = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')))
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('tools_btn_banlist_add')
          .setEmoji(Emojis.plus)
          .setLabel('Adicionar')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('tools_btn_banlist_remove')
          .setEmoji(Emojis.xx)
          .setLabel('Remover')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('tools_btn_banlist_list')
          .setEmoji(Emojis.folder)
          .setLabel('Listar')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('tools_btn_voltar')
          .setEmoji(Emojis.back)
          .setLabel('Voltar')
          .setStyle(ButtonStyle.Secondary)
      )
    );

  return container;
}

module.exports = {
  textContainer,
  imageGallery,
  ephemeralPayload,
  publicPayload,
  buildPanelContainer,
  buildPanelComponents,
  buildManagementContainer,
  buildSentPanelComponents,
  buildInitialPanel,
  formatUptime,
  buildBanlistContainer,
  buildSistemaContainer,
};
