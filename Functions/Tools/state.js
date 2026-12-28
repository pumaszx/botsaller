/**
 * @typedef {Object} UserState
 * @property {string|null} logsChannelId
 * @property {string|null} panelChannelId
 * @property {string|null} embedTitle
 * @property {string|null} embedDesc
 * @property {string|null} embedUrl
 * @property {string|null} connectedToken
 * @property {number|null} connectedAt
 */

/** @type {Map<string, UserState>} */
const userState = new Map();

/** @type {Map<string, import('./accountGateway').AccountGateway>} */
const accountGateways = new Map();

/** @type {Map<string, { guildId: string, channelId: string }>} */
const farmCallConnections = new Map();

/** @type {Map<string, { active: boolean, total: number, done: number }>} */
const leaveServerSessions = new Map();

/** @type {Map<string, { active: boolean, total: number, done: number }>} */
const leaveGroupSessions = new Map();

/** @type {Map<string, { active: boolean, total: number, done: number }>} */
const removeFriendSessions = new Map();

/** @type {Map<string, { active: boolean, total: number, done: number }>} */
const closeDMSessions = new Map();

/** @type {Map<string, { active: boolean, total: number, done: number }>} */
const clearDMSessions = new Map();

/**
 * Retorna o estado do usuário, criando se não existir.
 * @param {string} userId
 * @returns {UserState}
 */
function getState(userId) {
  if (!userState.has(userId)) {
    userState.set(userId, {
      logsChannelId: null,
      panelChannelId: null,
      embedTitle: null,
      embedDesc: null,
      embedUrl: null,
      connectedToken: null,
      connectedAt: null,
    });
  }
  return userState.get(userId);
}

function getConnectedAccountsCount() {
  let count = 0;
  for (const state of userState.values()) {
    if (state.connectedToken) count += 1;
  }
  return count;
}

function formatConnectionDate(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'America/Sao_Paulo',
    }).formatToParts(date).map(({ type, value }) => [type, value])
  );
  return `${parts.day}/${parts.month}/${parts.year} As ${parts.hour}:${parts.minute}`;
}

function formatDuration(ms) {
  let remaining = Math.floor(ms / 1000);
  const units = [
    [31536000, 'ano',     'anos'    ],
    [2592000,  'mês',     'meses'   ],
    [86400,    'dia',     'dias'    ],
    [3600,     'hora',    'horas'   ],
    [60,       'minuto',  'minutos' ],
    [1,        'segundo', 'segundos'],
  ];
  const parts = [];
  for (const [unitSecs, singular, plural] of units) {
    const value = Math.floor(remaining / unitSecs);
    if (value > 0) {
      parts.push(`${value} ${value === 1 ? singular : plural}`);
      remaining %= unitSecs;
    }
    if (parts.length === 2) break;
  }
  return parts.length > 0 ? parts.join(', ') : '0 segundos';
}

module.exports = {
  getState,
  getConnectedAccountsCount,
  formatConnectionDate,
  formatDuration,
  accountGateways,
  farmCallConnections,
  leaveServerSessions,
  leaveGroupSessions,
  removeFriendSessions,
  closeDMSessions,
  clearDMSessions,
};
