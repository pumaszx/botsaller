const WebSocket = require('ws');

// Intents para conta de usuário via gateway:
// 1 << 0  = GUILDS
// 1 << 9  = GUILD_VOICE_STATES
// Conta de usuário não usa intents privilegiados da mesma forma que bot,
// mas enviar o valor correto garante que os eventos cheguem.
const INTENTS = (1 << 0) | (1 << 9);

class AccountGateway {
  constructor(token) {
    this.token = token;
    this.ws = null;
    this.heartbeatInterval = null;
    this.sequence = null;
    this.ready = false;
    this._readyResolve = null;
    this._readyPromise = new Promise((res) => { this._readyResolve = res; });
    /** @type {((data: object) => void)[]} */
    this._voiceStateListeners = [];
  }

  onVoiceStateUpdate(fn) {
    this._voiceStateListeners.push(fn);
  }

  connect() {
    this.ws = new WebSocket('wss://gateway.discord.gg/?v=10&encoding=json');

    this.ws.on('message', (data) => {
      const payload = JSON.parse(data);
      const { op, d, s, t } = payload;

      if (s) this.sequence = s;

      if (op === 10) {
        const baseInterval = d.heartbeat_interval;
        // Jitter: 85-115% do heartbeat_interval para evitar fingerprint de timing fixo
        const jitter = () => baseInterval * (0.85 + Math.random() * 0.30);
        const scheduleHeartbeat = () => {
          this.heartbeatInterval = setTimeout(() => {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
              this.ws.send(JSON.stringify({ op: 1, d: this.sequence ?? null }));
            }
            scheduleHeartbeat();
          }, jitter());
        };
        scheduleHeartbeat();

        this.ws.send(JSON.stringify({
          op: 2,
          d: {
            token: this.token,
            properties: { os: 'Windows', browser: 'Chrome', device: '' },
            intents: INTENTS,
          },
        }));
      }

      if (op === 0 && t === 'READY') {
        this.ready = true;
        this._readyResolve();
      }

      if (op === 0 && t === 'VOICE_STATE_UPDATE') {
        // Garantir que user_id sempre exista no payload normalizado
        const normalized = {
          ...d,
          user_id: d.user_id ?? d.member?.user?.id ?? null,
          // username com fallbacks em cascata
          _username: d.member?.user?.global_name
            ?? d.member?.user?.username
            ?? d.user_id
            ?? 'Desconhecido',
        };
        for (const fn of this._voiceStateListeners) {
          try { fn(normalized); } catch {}
        }
      }
    });

    this.ws.on('close', (code, reason) => {
      clearTimeout(this.heartbeatInterval);
      this.ready = false;
      console.warn(`[AccountGateway] Conexão fechada: ${code} ${reason}`);
    });

    this.ws.on('error', (err) => {
      console.error('[AccountGateway] WS error:', err.message);
    });

    return this._readyPromise;
  }

  joinVoice(guildId, channelId) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({
      op: 4,
      d: { guild_id: guildId, channel_id: channelId, self_mute: false, self_deaf: false },
    }));
  }

  leaveVoice(guildId) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({
      op: 4,
      d: { guild_id: guildId, channel_id: null, self_mute: false, self_deaf: false },
    }));
  }

  destroy() {
    clearTimeout(this.heartbeatInterval);
    if (this.ws) this.ws.close();
  }
}

module.exports = { AccountGateway };
