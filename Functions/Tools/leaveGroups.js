const {
  ContainerBuilder,
  TextDisplayBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');
const { getState, leaveGroupSessions, formatConnectionDate } = require('./state');
const { ephemeralPayload, textContainer } = require('./ui');
const config = require('./acesso');
const Emojis = require('./emojis');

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

function buildLeaveGroupsContainer(done, total) {
  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# Saindo De Grupos ${done}/${total}`)
    )
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('tools_btn_stop_leave_groups')
          .setEmoji(Emojis.clonerban)
          .setLabel('Parar')
          .setStyle(ButtonStyle.Danger)
      )
    );
}

function buildLeaveGroupsSuccessContainer(total) {
  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# Ferramenta Ultilizada Com Sucesso! Sai De ${total} Grupos`)
    );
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

async function handleSelectLeaveGroups(client, interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const state = getState(interaction.user.id);
  if (!state.connectedToken) {
    return interaction.reply(ephemeralPayload('Configure Seu Token Primeiro!'));
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const token = sanitizeToken(state.connectedToken);

  try {
    const check = await fetch('https://discord.com/api/v9/users/@me', {
      headers: { Authorization: token, 'User-Agent': randomUserAgent() },
    });
    if (!check.ok) {
      console.error(`[LeaveGroups] Token inválido — HTTP ${check.status}`);
      return interaction.editReply(ephemeralPayload('Token inválido ou expirado. Reconecte sua conta.'));
    }
  } catch (err) {
    console.error('[LeaveGroups] Erro ao validar token:', err);
    return interaction.editReply(ephemeralPayload('Erro de conexão ao validar o token.'));
  }

  let channels;
  try {
    const res = await fetch('https://discord.com/api/v9/users/@me/channels', {
      headers: {
        Authorization: token,
        'Content-Type': 'application/json',
        'User-Agent': randomUserAgent(),
      },
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      console.error(`[LeaveGroups] Erro HTTP ${res.status}:`, body);
      return interaction.editReply(ephemeralPayload(`Erro ao obter grupos (HTTP ${res.status}).`));
    }

    channels = await res.json();
  } catch (err) {
    console.error('[LeaveGroups] Erro no fetch de canais:', err);
    return interaction.editReply(ephemeralPayload('Erro de conexão ao acessar a API do Discord.'));
  }

  const groups = Array.isArray(channels) ? channels.filter(c => c.type === 3) : [];
  const total  = groups.length;

  if (total === 0) {
    return interaction.editReply(ephemeralPayload('Nenhum grupo encontrado na conta.'));
  }

  await interaction.editReply({
    components: [buildLeaveGroupsContainer(0, total)],
    flags: MessageFlags.IsComponentsV2,
  });

  leaveGroupSessions.set(interaction.user.id, { active: true, total, done: 0 });

  await sendLog(client, state, [
    `# Ferramenta - Sair Grupos`,
    `> Usuário: ${interaction.user}`,
    `> Data: ${formatConnectionDate()}`,
  ]);

  (async () => {
    const session = leaveGroupSessions.get(interaction.user.id);
    for (const group of groups) {
      if (!session || !session.active) break;
      try {
        await fetch(`https://discord.com/api/v9/channels/${group.id}`, {
          method: 'DELETE',
          headers: {
            Authorization: token,
            'Content-Type': 'application/json',
            'User-Agent': randomUserAgent(),
          },
        });
      } catch (err) {
        console.error(`[LeaveGroups] Erro ao sair do grupo ${group.id}:`, err);
      }
      session.done += 1;
      try {
        await interaction.editReply({
          components: [buildLeaveGroupsContainer(session.done, session.total)],
          flags: MessageFlags.IsComponentsV2,
        });
      } catch {}
      await randomDelay(700, 1500);
    }

    const finalCount = session ? session.done : total;
    leaveGroupSessions.delete(interaction.user.id);

    try {
      await interaction.editReply({
        components: [buildLeaveGroupsSuccessContainer(finalCount)],
        flags: MessageFlags.IsComponentsV2,
      });
    } catch {}
  })();
}

async function handleButtonStopLeaveGroups(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const session = leaveGroupSessions.get(interaction.user.id);
  if (!session || !session.active) {
    return interaction.reply(ephemeralPayload('Nenhuma operação em andamento.'));
  }

  session.active = false;
  leaveGroupSessions.delete(interaction.user.id);
  return interaction.reply(ephemeralPayload('Operação interrompida.'));
}

module.exports = { handleSelectLeaveGroups, handleButtonStopLeaveGroups };
