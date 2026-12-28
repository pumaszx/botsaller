const {
  ContainerBuilder,
  TextDisplayBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const { getState, leaveServerSessions, formatConnectionDate } = require('./state');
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

function buildLeaveProgressContainer(done, total) {
  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`Saindo Dos Servidores **${done}/${total}**`)
    )
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('tools_btn_stop_leave')
          .setEmoji(Emojis.clonerban)
          .setLabel('Parar')
          .setStyle(ButtonStyle.Danger)
      )
    );
}

function buildLeaveSuccessContainer(total) {
  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# Ferramenta Ultilizada Com Sucesso! Sai De ${total} Servidores`)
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

async function handleSelectLeaveServers(client, interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const state = getState(interaction.user.id);
  if (!state.connectedToken) {
    return interaction.reply(ephemeralPayload('Configure Seu Token Primeiro!'));
  }

  const modal = new ModalBuilder()
    .setCustomId('tools_modal_leave_servers')
    .setTitle('Sair De Servidores');

  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('keep_server_ids')
        .setLabel('IDs dos servidores para ficar (opcional)')
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder('Cole os IDs separados por vírgula ou espaço. Deixe vazio para sair de todos.')
        .setRequired(false)
    )
  );

  return interaction.showModal(modal);
}

async function handleModalLeaveServers(client, interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const state = getState(interaction.user.id);
  if (!state.connectedToken) {
    return interaction.reply(ephemeralPayload('Configure Seu Token Primeiro!'));
  }

  const raw = interaction.fields.getTextInputValue('keep_server_ids').trim();
  const keepIds = raw.length > 0
    ? [...new Set(raw.split(/[,\s]+/).map(s => s.trim()).filter(s => /^\d{17,20}$/.test(s)))]
    : [];

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  let guilds;
  try {
    const res = await fetch('https://discord.com/api/v9/users/@me/guilds?with_counts=false', {
      headers: { Authorization: state.connectedToken, 'User-Agent': randomUserAgent() },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    guilds = await res.json();
  } catch (err) {
    console.error('[Tools] Erro ao buscar guilds:', err);
    return interaction.editReply(ephemeralPayload('Não foi possível obter os servidores da conta. Verifique o token.'));
  }

  const toolsGuildId = interaction.guild?.id ?? null;
  const toLeave = guilds.filter(g => {
    if (g.owner) return false;
    if (toolsGuildId && g.id === toolsGuildId) return false;
    if (keepIds.includes(g.id)) return false;
    return true;
  });

  const total = toLeave.length;
  if (total === 0) {
    return interaction.editReply(ephemeralPayload('Nenhum servidor para sair.'));
  }

  await interaction.editReply({
    components: [buildLeaveProgressContainer(0, total)],
    flags: MessageFlags.IsComponentsV2,
  });

  leaveServerSessions.set(interaction.user.id, { active: true, total, done: 0 });

  await sendLog(client, state, [
    `# Ferramenta - Sair De Servidores`,
    `> Usuário: ${interaction.user}`,
    `> Data: ${formatConnectionDate()}`,
  ]);

  (async () => {
    const session = leaveServerSessions.get(interaction.user.id);
    for (const guild of toLeave) {
      if (!session.active) break;
      try {
        await fetch(`https://discord.com/api/v9/users/@me/guilds/${guild.id}`, {
          method: 'DELETE',
          headers: { Authorization: state.connectedToken, 'User-Agent': randomUserAgent() },
        });
      } catch (err) {
        console.error(`[Tools] Erro ao sair do servidor ${guild.id}:`, err);
      }
      session.done += 1;
      try {
        await interaction.editReply({
          components: [buildLeaveProgressContainer(session.done, session.total)],
          flags: MessageFlags.IsComponentsV2,
        });
      } catch {}
      await randomDelay(700, 1500);
    }

    const finalCount = session.done;
    leaveServerSessions.delete(interaction.user.id);

    try {
      await interaction.editReply({
        components: [buildLeaveSuccessContainer(finalCount)],
        flags: MessageFlags.IsComponentsV2,
      });
    } catch {}
  })();
}

async function handleButtonStopLeave(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const session = leaveServerSessions.get(interaction.user.id);
  if (!session || !session.active) {
    return interaction.reply(ephemeralPayload('Nenhuma operação em andamento.'));
  }

  session.active = false;
  leaveServerSessions.delete(interaction.user.id);
  return interaction.reply(ephemeralPayload('Operação interrompida.'));
}

module.exports = { handleSelectLeaveServers, handleModalLeaveServers, handleButtonStopLeave };
