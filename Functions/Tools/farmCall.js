const { MessageFlags } = require('discord.js');
const { getState, accountGateways, farmCallConnections, formatConnectionDate, formatDuration } = require('./state');
const { AccountGateway } = require('./accountGateway');
const { ephemeralPayload, textContainer } = require('./ui');
const config = require('./acesso');

// User-agents rotativos para reduzir fingerprint
const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
];

function randomUserAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

// Delay aleatório entre min e max ms
function randomDelay(min = 700, max = 1500) {
  return new Promise(r => setTimeout(r, Math.floor(Math.random() * (max - min + 1)) + min));
}

function isOwner(interaction) {
  return config.isStaff(interaction.user.id);
}

async function denyPermission(interaction) {
  const payload = ephemeralPayload('Você não tem permissão para usar isso.');
  if (interaction.replied || interaction.deferred) return interaction.followUp(payload);
  return interaction.reply(payload);
}

function sanitizeToken(token) {
  return token.replace(/[\r\n\t\u200B\uFEFF]/g, '').trim();
}

async function sendLog(client, state, lines) {
  if (!state.logsChannelId) return;
  try {
    const ch = await client.channels.fetch(state.logsChannelId);
    if (!ch) return;
    await ch.send({
      components: [textContainer(lines.join('\n'))],
      flags: MessageFlags.IsComponentsV2,
    });
  } catch {}
}

async function handleButtonFarmCall(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const state = getState(interaction.user.id);
  if (!state.connectedToken) {
    return interaction.reply(ephemeralPayload('Configure Seu Token Primeiro.'));
  }

  const { ModalBuilder, ActionRowBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');

  const modal = new ModalBuilder()
    .setCustomId('tools_modal_farm_call')
    .setTitle('Farm Call');

  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('farm_guild_id')
        .setLabel('ID do servidor')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Cole o ID do servidor')
        .setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('farm_channel_id')
        .setLabel('ID da Call')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Cole o ID do canal de voz')
        .setRequired(true)
    )
  );

  return interaction.showModal(modal);
}

async function handleButtonLeaveCall(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const activeCall = farmCallConnections.get(interaction.user.id);
  if (!activeCall) {
    return interaction.reply(ephemeralPayload('Você não está em uma Call pelo Farm Call.'));
  }

  const gateway = accountGateways.get(interaction.user.id);
  if (gateway) gateway.leaveVoice(activeCall.guildId);

  const duration = activeCall.joinedAt ? formatDuration(Date.now() - activeCall.joinedAt) : '0 segundos';
  farmCallConnections.delete(interaction.user.id);

  const state = getState(interaction.user.id);
  await sendLog(interaction.client, state, [
    `# Ferramenta - Sair Call`,
    `> Usuário: ${interaction.user}`,
    `> Data: ${formatConnectionDate()}`,
    `> Tempo: ${duration}`,
  ]);

  return interaction.reply(ephemeralPayload('Você saiu da Call.'));
}

async function handleModalFarmCall(client, interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const state = getState(interaction.user.id);
  if (!state.connectedToken) {
    return interaction.reply(ephemeralPayload('Configure Seu Token Primeiro.'));
  }

  const guildId   = interaction.fields.getTextInputValue('farm_guild_id').trim();
  const channelId = interaction.fields.getTextInputValue('farm_channel_id').trim();

  if (!/^\d{17,20}$/.test(guildId) || !/^\d{17,20}$/.test(channelId)) {
    return interaction.reply(ephemeralPayload('Informe IDs válidos do servidor e da Call.'));
  }

  if (farmCallConnections.has(interaction.user.id)) {
    return interaction.reply(ephemeralPayload('Você já está em uma Call pelo Farm Call.'));
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const token = sanitizeToken(state.connectedToken);

  try {
    const check = await fetch('https://discord.com/api/v9/users/@me', {
      headers: { Authorization: token, 'User-Agent': randomUserAgent() },
    });
    if (!check.ok) {
      console.error(`[FarmCall] Token inválido — HTTP ${check.status}`);
      return interaction.editReply(ephemeralPayload('Token inválido ou expirado. Reconecte sua conta.'));
    }
  } catch (err) {
    console.error('[FarmCall] Erro ao validar token:', err);
    return interaction.editReply(ephemeralPayload('Erro de conexão ao validar o token.'));
  }

  try {
    let gateway = accountGateways.get(interaction.user.id);
    if (!gateway || !gateway.ready) {
      gateway = new AccountGateway(token);
      accountGateways.set(interaction.user.id, gateway);
      await Promise.race([
        gateway.connect(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 15000)),
      ]);
    }

    gateway.joinVoice(guildId, channelId);
    farmCallConnections.set(interaction.user.id, { guildId, channelId, joinedAt: Date.now() });

    await sendLog(client, state, [
      `# Ferramenta - Farm Call`,
      `> Usuário: ${interaction.user}`,
      `> Data: ${formatConnectionDate()}`,
    ]);

    return interaction.editReply(ephemeralPayload('Conectado na Call. Para sair, clique em Sair da Call.'));
  } catch (error) {
    farmCallConnections.delete(interaction.user.id);
    console.error('[Tools] Erro ao conectar no Farm Call:', error);
    return interaction.editReply(ephemeralPayload('Não foi possível conectar nessa Call. Verifique o token e as permissões da conta.'));
  }
}

module.exports = { handleButtonFarmCall, handleButtonLeaveCall, handleModalFarmCall };
