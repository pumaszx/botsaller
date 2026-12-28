const {
  ContainerBuilder,
  TextDisplayBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');
const { getState, removeFriendSessions, formatConnectionDate } = require('./state');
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

// Delay aleatório entre min e max ms para evitar padrão fixo
function randomDelay(min = 800, max = 1800) {
  return new Promise(r => setTimeout(r, Math.floor(Math.random() * (max - min + 1)) + min));
}

function buildRemovingContainer(done, total) {
  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# Removendo Amizades ${done}/${total}`)
    )
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('tools_btn_stop_remove_friends')
          .setEmoji(Emojis.clonerban)
          .setLabel('Parar')
          .setStyle(ButtonStyle.Danger)
      )
    );
}

function buildStoppedContainer() {
  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent('-# Você Parou De Remover As Amizades')
    );
}

function buildSuccessContainer(total) {
  return new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# Ferramenta Ultilizada Com Sucesso! Removeu ${total} Amizades`)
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

async function handleSelectRemoveFriends(client, interaction) {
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
        'X-Super-Properties': Buffer.from(JSON.stringify({ os: 'Windows', browser: 'Chrome', device: '' })).toString('base64'),
      },
    });
    if (!check.ok) {
      return interaction.editReply(ephemeralPayload('Token inválido ou expirado. Reconecte sua conta.'));
    }
  } catch {
    return interaction.editReply(ephemeralPayload('Erro de conexão ao validar o token.'));
  }

  // Busca lista de amigos
  let friends;
  try {
    const res = await fetch('https://discord.com/api/v9/users/@me/relationships', {
      headers: {
        Authorization: token,
        'User-Agent': randomUserAgent(),
      },
    });
    if (!res.ok) {
      return interaction.editReply(ephemeralPayload(`Erro ao obter amizades (HTTP ${res.status}).`));
    }
    const all = await res.json();
    // type 1 = amigo, ignora pendentes (type 3/4) e bloqueados (type 2)
    friends = Array.isArray(all) ? all.filter(r => r.type === 1) : [];
  } catch {
    return interaction.editReply(ephemeralPayload('Erro de conexão ao acessar a API do Discord.'));
  }

  const total = friends.length;
  if (total === 0) {
    return interaction.editReply(ephemeralPayload('Nenhuma amizade encontrada na conta.'));
  }

  await interaction.editReply({
    components: [buildRemovingContainer(0, total)],
    flags: MessageFlags.IsComponentsV2,
  });

  removeFriendSessions.set(interaction.user.id, { active: true, total, done: 0 });

  await sendLog(client, state, [
    `# Ferramenta - Remover Amizades`,
    `> Usuário: ${interaction.user}`,
    `> Data: ${formatConnectionDate()}`,
  ]);

  (async () => {
    const session = removeFriendSessions.get(interaction.user.id);
    for (const friend of friends) {
      if (!session || !session.active) break;
      try {
        await fetch(`https://discord.com/api/v9/users/@me/relationships/${friend.id}`, {
          method: 'DELETE',
          headers: {
            Authorization: token,
            'User-Agent': randomUserAgent(),
          },
        });
      } catch (err) {
        console.error(`[RemoveFriends] Erro ao remover amigo ${friend.id}:`, err);
      }
      session.done += 1;
      try {
        await interaction.editReply({
          components: [buildRemovingContainer(session.done, session.total)],
          flags: MessageFlags.IsComponentsV2,
        });
      } catch {}
      await randomDelay(800, 1800);
    }

    const stopped = session && !session.active;
    const finalCount = session ? session.done : total;
    removeFriendSessions.delete(interaction.user.id);

    try {
      await interaction.editReply({
        components: [stopped ? buildStoppedContainer() : buildSuccessContainer(finalCount)],
        flags: MessageFlags.IsComponentsV2,
      });
    } catch {}
  })();
}

async function handleButtonStopRemoveFriends(interaction) {
  if (!isOwner(interaction)) return denyPermission(interaction);

  const session = removeFriendSessions.get(interaction.user.id);
  if (!session || !session.active) {
    return interaction.reply(ephemeralPayload('Nenhuma operação em andamento.'));
  }

  session.active = false;
  return interaction.deferUpdate().catch(() => {});
}

module.exports = { handleSelectRemoveFriends, handleButtonStopRemoveFriends };
