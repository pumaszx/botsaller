const {
  ContainerBuilder,
  TextDisplayBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');
const { getState, closeDMSessions, formatConnectionDate } = require('./state');
const { ephemeralPayload, textContainer } = require('./ui');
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

function sanitizeToken(token) {
  return token.replace(/[\r\n\t\u200B\uFEFF]/g, '').trim();
}

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
];

function randomUserAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

function randomDelay(min = 700, max = 1500) {
  return new Promise(r => setTimeout(r, Math.floor(Math.random() * (max - min + 1)) + min));
}

function buildClosingContainer(done, total) {
  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# Fechando DMs ${done}/${total}`)
    )
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('tools_btn_stop_close_dms')
          .setEmoji(Emojis.clonerban)
          .setLabel('Parar')
          .setStyle(ButtonStyle.Danger)
      )
    );
}

function buildStoppedContainer() {
  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent('-# Você Parou De Fechar Suas DMs Abertas')
    );
}

function buildSuccessContainer(total) {
  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# Ferramenta Ultilizada Com Sucesso! Fechou ${total} DMs`)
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

async function handleSelectCloseDMs(client, interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const state = getState(interaction.user.id);
  if (!state.connectedToken) {
    return interaction.reply(ephemeralPayload('Configure Seu Token Primeiro.'));
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const token = sanitizeToken(state.connectedToken);

  // Valida token
  try {
    const check = await fetch('https://discord.com/api/v9/users/@me', {
      headers: {
        Authorization: token,
        'User-Agent': randomUserAgent(),
      },
    });
    if (!check.ok) {
      return interaction.editReply(ephemeralPayload('Token inválido ou expirado. Reconecte sua conta.'));
    }
  } catch {
    return interaction.editReply(ephemeralPayload('Erro de conexão ao validar o token.'));
  }

  // Busca canais (type 1 = DM aberta)
  let dms;
  try {
    const res = await fetch('https://discord.com/api/v9/users/@me/channels', {
      headers: {
        Authorization: token,
        'User-Agent': randomUserAgent(),
      },
    });
    if (!res.ok) {
      return interaction.editReply(ephemeralPayload(`Erro ao obter DMs (HTTP ${res.status}).`));
    }
    const all = await res.json();
    dms = Array.isArray(all) ? all.filter(c => c.type === 1) : [];
  } catch {
    return interaction.editReply(ephemeralPayload('Erro de conexão ao acessar a API do Discord.'));
  }

  const total = dms.length;
  if (total === 0) {
    return interaction.editReply(ephemeralPayload('Nenhuma DM aberta encontrada na conta.'));
  }

  await interaction.editReply({
    components: [buildClosingContainer(0, total)],
    flags: MessageFlags.IsComponentsV2,
  });

  closeDMSessions.set(interaction.user.id, { active: true, total, done: 0 });

  await sendLog(client, state, [
    `# Ferramenta - Fechar DMs`,
    `> Usuário: ${interaction.user}`,
    `> Data: ${formatConnectionDate()}`,
  ]);

  (async () => {
    const session = closeDMSessions.get(interaction.user.id);
    for (const dm of dms) {
      if (!session || !session.active) break;
      try {
        await fetch(`https://discord.com/api/v9/channels/${dm.id}`, {
          method: 'DELETE',
          headers: {
            Authorization: token,
            'User-Agent': randomUserAgent(),
          },
        });
      } catch (err) {
        console.error(`[CloseDMs] Erro ao fechar DM ${dm.id}:`, err);
      }
      session.done += 1;
      try {
        await interaction.editReply({
          components: [buildClosingContainer(session.done, session.total)],
          flags: MessageFlags.IsComponentsV2,
        });
      } catch {}
      await randomDelay(700, 1500);
    }

    const stopped = session && !session.active;
    const finalCount = session ? session.done : total;
    closeDMSessions.delete(interaction.user.id);

    try {
      await interaction.editReply({
        components: [stopped ? buildStoppedContainer() : buildSuccessContainer(finalCount)],
        flags: MessageFlags.IsComponentsV2,
      });
    } catch {}
  })();
}

async function handleButtonStopCloseDMs(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const session = closeDMSessions.get(interaction.user.id);
  if (!session || !session.active) {
    return interaction.reply(ephemeralPayload('Nenhuma operação em andamento.'));
  }

  session.active = false;
  return interaction.deferUpdate().catch(() => {});
}

module.exports = { handleSelectCloseDMs, handleButtonStopCloseDMs };
