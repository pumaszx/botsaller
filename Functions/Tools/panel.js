const {
  ModalBuilder,
  ActionRowBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
} = require('discord.js');
const { getState, getConnectedAccountsCount, formatConnectionDate } = require('./state');
const { isBlacklisted, addToBlacklist, removeFromBlacklist, getBlacklist, BLACKLIST_FILE } = require('./blacklist');
const { ALL_TOOLS, isGlobalOn, toggleGlobal, toggleTool, getMaintenanceCount, loadState } = require('./maintenance');
const {
  ephemeralPayload,
  buildManagementContainer,
  buildInitialPanel,
  buildSentPanelComponents,
  buildBanlistContainer,
  buildSistemaContainer,
  textContainer,
  imageGallery,
} = require('./ui');
const config = require('./acesso');
const Emojis = require('./emojis');

function isOwner(interaction) {
  return config.isStaff(interaction.user.id);
}

async function denyPermission(interaction) {
  const payload = ephemeralPayload('Você não tem permissão para usar isso.');
  if (interaction.replied || interaction.deferred) return interaction.followUp(payload);
  return interaction.reply(payload);
}

function getCurrentPing(client, interaction) {
  if (Number.isFinite(client.ws.ping) && client.ws.ping >= 0) return Math.round(client.ws.ping);
  if (interaction?.createdTimestamp) return Math.max(0, Date.now() - interaction.createdTimestamp);
  return 0;
}

// ── Botões ───────────────────────────────────

async function handleButtonToolsOpen(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);
  const state = getState(interaction.user.id);
  return interaction.update({ components: [buildManagementContainer(interaction.user, state)] });
}

async function handleButtonEmbed(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const state = getState(interaction.user.id);

  // Salva o messageId e channelId da mensagem do painel para poder editar depois sem abrir nova embed
  state._embedPanelMessageId  = interaction.message?.id ?? null;
  state._embedPanelChannelId  = interaction.channelId ?? null;

  const titleInput = new TextInputBuilder()
    .setCustomId('embed_title')
    .setLabel('TÍTULO (opcional)')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Título da embed...')
    .setRequired(false);

  const descInput = new TextInputBuilder()
    .setCustomId('embed_desc')
    .setLabel('DESCRIÇÃO')
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder('Descrição da embed...')
    .setRequired(true);

  const urlInput = new TextInputBuilder()
    .setCustomId('embed_url')
    .setLabel('URL Embed (opcional)')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('https://...')
    .setRequired(false);

  if (state.embedTitle) titleInput.setValue(state.embedTitle);
  if (state.embedDesc)  descInput.setValue(state.embedDesc);
  if (state.embedUrl)   urlInput.setValue(state.embedUrl);

  const modal = new ModalBuilder()
    .setCustomId('tools_modal_embed')
    .setTitle('Configurar Embed')
    .addComponents(
      new ActionRowBuilder().addComponents(titleInput),
      new ActionRowBuilder().addComponents(descInput),
      new ActionRowBuilder().addComponents(urlInput)
    );

  return interaction.showModal(modal);
}

async function handleButtonSendPanel(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const state = getState(interaction.user.id);

  if (!state.panelChannelId) {
    return interaction.reply(ephemeralPayload('Selecione um canal para o painel antes de enviar.'));
  }
  if (!state.embedDesc) {
    return interaction.reply(ephemeralPayload('Configure a embed clicando no botão **Embed** antes de enviar.'));
  }

  const channel = await interaction.guild.channels.fetch(state.panelChannelId).catch(() => null);
  if (!channel) {
    return interaction.reply(ephemeralPayload('Canal selecionado não encontrado.'));
  }

  const panelText = [
    state.embedTitle ? `# ${state.embedTitle}` : '',
    state.embedDesc,
  ].filter(Boolean).join('\n\n');

  const panelContainer = textContainer(panelText);
  const gallery = state.embedUrl ? imageGallery(state.embedUrl) : null;
  if (gallery) panelContainer.addMediaGalleryComponents(gallery);

  for (const row of buildSentPanelComponents(loadState().tools)) {
    panelContainer.addActionRowComponents(row);
  }

  await channel.send({ components: [panelContainer], flags: MessageFlags.IsComponentsV2 });
  return interaction.reply(ephemeralPayload(`Painel enviado com sucesso para <#${state.panelChannelId}>!`));
}

async function handleButtonVoltar(client, interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);
  // Volta para o menu Extras do /panel do bot
  const { Extras } = require('../Painel');
  return Extras(interaction, client);
}

// ── Selects de canal ─────────────────────────

async function handleSelectLogsChannel(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);
  const state = getState(interaction.user.id);
  state.logsChannelId = interaction.values[0];
  return interaction.update({ components: [buildManagementContainer(interaction.user, state)] });
}

async function handleSelectPanelChannel(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);
  const state = getState(interaction.user.id);
  state.panelChannelId = interaction.values[0];
  return interaction.update({ components: [buildManagementContainer(interaction.user, state)] });
}

// ── Modals ───────────────────────────────────

async function handleModalEmbed(client, interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const state = getState(interaction.user.id);
  const rawTitle = interaction.fields.getTextInputValue('embed_title').trim();
  const rawDesc  = interaction.fields.getTextInputValue('embed_desc').trim();
  const rawUrl   = interaction.fields.getTextInputValue('embed_url').trim();

  state.embedTitle = rawTitle.length > 0 ? rawTitle : null;
  state.embedDesc  = rawDesc.length  > 0 ? rawDesc  : null;
  state.embedUrl   = rawUrl.length   > 0 ? rawUrl   : null;

  // Tenta editar a mensagem original do painel (sem abrir nova embed)
  const msgId = state._embedPanelMessageId;
  const chId  = state._embedPanelChannelId;

  if (msgId && chId) {
    try {
      const ch  = await client.channels.fetch(chId);
      const msg = await ch.messages.fetch(msgId);
      await msg.edit({
        components: [buildManagementContainer(interaction.user, state)],
        flags: MessageFlags.IsComponentsV2,
      });
      // Confirma ao modal sem abrir nova mensagem
      return interaction.deferUpdate();
    } catch (err) {
      console.error('[handleModalEmbed] Erro ao editar mensagem original:', err);
    }
  }

  // Fallback: se não conseguiu editar, apenas confirma o modal sem abrir nova embed
  return interaction.deferUpdate().catch(() => {});
}

async function handleModalConnectAccount(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const raw   = interaction.fields.getTextInputValue('account_token');
  const token = raw.replace(/[\r\n\t\u200B\uFEFF]/g, '').trim();
  if (!token) return interaction.reply(ephemeralPayload('Token inválido.'));

  const state = getState(interaction.user.id);
  state.connectedToken = token;
  state.connectedAt = Date.now();

  if (state.logsChannelId) {
    const logsChannel = await interaction.guild.channels.fetch(state.logsChannelId).catch(() => null);
    if (logsChannel) {
      await logsChannel.send({
        components: [textContainer([
          `# Conta Conectada`,
          `> Usuário: ${interaction.user}`,
          `> Data: ${formatConnectionDate(new Date(state.connectedAt))}`,
          `> Contas Vinculadas: ${getConnectedAccountsCount()}`,
        ].join('\n'))],
        flags: MessageFlags.IsComponentsV2,
      }).catch(() => null);
    }
  }

  return interaction.reply(ephemeralPayload('Conta conectada com sucesso! O token ficará ativo até expirar.'));
}

// ── Sistema / Manutenção ─────────────────────

async function handleButtonSistemaOpen(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);
  const mState = loadState();
  return interaction.update({
    components: [buildSistemaContainer(interaction.user, mState.globalOn, mState.tools, ALL_TOOLS)],
  });
}

async function handleButtonMaintenanceToggle(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);
  const globalOn = toggleGlobal();
  const mState   = loadState();
  return interaction.update({
    components: [buildSistemaContainer(interaction.user, globalOn, mState.tools, ALL_TOOLS)],
  });
}

async function handleSelectMaintenanceTool(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);
  const value = interaction.values[0];
  toggleTool(value);
  const mState = loadState();
  return interaction.update({
    components: [buildSistemaContainer(interaction.user, mState.globalOn, mState.tools, ALL_TOOLS)],
  });
}

async function handleButtonVoltarTools(client, interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);
  const state = getState(interaction.user.id);
  return interaction.update({ components: [buildManagementContainer(interaction.user, state)] });
}

// ── Banlist ──────────────────────────────────

async function handleButtonBanlistOpen(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);
  const ids = getBlacklist();
  return interaction.update({ components: [buildBanlistContainer(ids)] });
}

async function handleButtonBanlistAdd(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const modal = new ModalBuilder()
    .setCustomId('tools_modal_banlist_add')
    .setTitle('Adicionar à Banlist')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('banlist_user_id')
          .setLabel('ID do Usuário')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('Ex: 123456789012345678')
          .setRequired(true)
      )
    );

  return interaction.showModal(modal);
}

async function handleButtonBanlistRemove(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const modal = new ModalBuilder()
    .setCustomId('tools_modal_banlist_remove')
    .setTitle('Remover da Banlist')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('banlist_user_id')
          .setLabel('ID do Usuário')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('Ex: 123456789012345678')
          .setRequired(true)
      )
    );

  return interaction.showModal(modal);
}

async function handleButtonBanlistList(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const ids = getBlacklist();

  if (ids.length === 0) {
    return interaction.reply(ephemeralPayload('Nenhum usuário banido no momento.'));
  }

  const { AttachmentBuilder } = require('discord.js');
  const fileContent = ids.join('\n');
  const attachment = new AttachmentBuilder(
    Buffer.from(fileContent, 'utf8'),
    { name: 'Blacklist Tools.txt' }
  );

  return interaction.reply({
    files: [attachment],
    flags: require('discord.js').MessageFlags.Ephemeral,
  });
}

async function handleModalBanlistAdd(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const rawId = interaction.fields.getTextInputValue('banlist_user_id').trim();
  if (!/^\d{17,20}$/.test(rawId)) {
    return interaction.reply(ephemeralPayload('ID inválido. Use apenas números (17-20 dígitos).'));
  }

  if (isBlacklisted(rawId)) {
    return interaction.reply(ephemeralPayload(`O ID \`${rawId}\` já está na Banlist.`));
  }

  addToBlacklist(rawId);
  return interaction.reply(ephemeralPayload(`ID \`${rawId}\` adicionado à Banlist com sucesso.`));
}

async function handleModalBanlistRemove(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const rawId = interaction.fields.getTextInputValue('banlist_user_id').trim();
  if (!/^\d{17,20}$/.test(rawId)) {
    return interaction.reply(ephemeralPayload('ID inválido. Use apenas números (17-20 dígitos).'));
  }

  const removed = removeFromBlacklist(rawId);
  if (!removed) {
    return interaction.reply(ephemeralPayload(`O ID \`${rawId}\` não está na Banlist.`));
  }

  return interaction.reply(ephemeralPayload(`ID \`${rawId}\` removido da Banlist com sucesso.`));
}

module.exports = {
  getCurrentPing,
  handleButtonToolsOpen,
  handleButtonEmbed,
  handleButtonSendPanel,
  handleButtonVoltar,
  handleSelectLogsChannel,
  handleSelectPanelChannel,
  handleModalEmbed,
  handleModalConnectAccount,
  handleButtonBanlistOpen,
  handleButtonBanlistAdd,
  handleButtonBanlistRemove,
  handleButtonBanlistList,
  handleModalBanlistAdd,
  handleModalBanlistRemove,
  handleButtonSistemaOpen,
  handleButtonMaintenanceToggle,
  handleSelectMaintenanceTool,
  handleButtonVoltarTools,
};
