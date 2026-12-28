// ─────────────────────────────────────────────────────────────────────────────
// SISTEMA DE LOCK / UNLOCK
//
// Tudo que desenha e aplica o bloqueio de canal fica aqui. Quem usa:
//   - /lock e /unlock                               (ComandosSlash/Moderacao)
//   - botoes "Desbloquear canal" / "Bloquear canal"  (Eventos/Sistema De Configuracao/lockButtons.js)
//   - bloqueio automatico por horario               (Eventos/Sistemas Automaticos/autolock.js)
//
// O botao carrega o estado no proprio custom_id (nada fica salvo em banco):
//   lockui:unlock:<canalId>:<estadoAnterior>:<bloqueadoEm>
//   lockui:lock:<canalId>
// estadoAnterior = t (everyone tinha "enviar mensagens" liberado de forma explicita), n (neutro).
// Assim, ao desbloquear, o canal volta exatamente como estava antes do lock.
// ─────────────────────────────────────────────────────────────────────────────
const { PermissionFlagsBits, MessageFlags } = require("discord.js");
const { EmojisHelper, configuracao } = require("../DataBaseJson");

const PREFIXO = "lockui";

// ── cor: os containers nascem SEM cor. So ganham faixa colorida se a pessoa configurou em
//    Personalizar bot > Cores (Cores.Principal / Cores.Sucesso / Cores.Erro). Cinza padrao = sem cor. ──
const CINZAS_PADRAO = new Set([0x2f3136, 0x2b2d31]);
function corParaInt(c) {
    if (typeof c === "number" && Number.isFinite(c)) return c;
    if (typeof c === "string" && /^#?[0-9a-fA-F]{6}$/.test(c.trim())) return parseInt(c.trim().replace("#", ""), 16);
    return null;
}
function corConfigurada(chave) {
    try {
        const n = corParaInt(configuracao.get(`Cores.${chave}`));
        return n === null || CINZAS_PADRAO.has(n) ? null : n;
    } catch { return null; }
}
function container(chaveCor, components) {
    const c = { type: 17, components };
    const cor = corConfigurada(chaveCor);
    if (cor !== null) c.accent_color = cor;
    return c;
}
// qual cor do Personalizar cada tipo usa (mantido como mapa para quem importar)
const COR = { lock: "Principal", unlock: "Principal" };

// ── emojis: apenas os do pacote do bot (nunca unicode). Tenta os nomes na ordem; se nenhum existir, nao mostra nada ──
const NOMES_EMOJI = {
    lock: ["lock_emoji", "bloqueado"],
    unlock: ["unlock_emoji", "desbloqueado"],
    ok: ["checker", "concluido", "sucesso"],
    erro: ["negative", "erro"],
    aviso: ["alerta", "aviso", "warn_emoji"],
};
function emojiTexto(nome) {
    const candidatos = NOMES_EMOJI[nome] || [nome];
    for (const n of candidatos) {
        try {
            const v = EmojisHelper.get(n);
            if (v && String(v).trim()) return String(v).trim();
        } catch {}
    }
    return "";
}

function emojiBotao(nome) {
    const m = /^<(a?):([^:>]+):(\d+)>$/.exec(emojiTexto(nome));
    return m ? { id: m[3], name: m[2], animated: m[1] === "a" } : undefined;
}

// junta partes ignorando as vazias (evita espaco sobrando quando nao ha emoji)
const juntar = (...p) => p.filter(Boolean).join(" ");

// ── estado das permissoes do @everyone no canal ──
function estadoEveryone(canal) {
    const ow = canal.permissionOverwrites?.cache?.get(canal.guild.roles.everyone.id);
    if (!ow) return "n";
    if (ow.deny.has(PermissionFlagsBits.SendMessages)) return "f"; // bloqueado
    if (ow.allow.has(PermissionFlagsBits.SendMessages)) return "t"; // liberado explicitamente
    return "n";
}

function estaBloqueado(canal) {
    return estadoEveryone(canal) === "f";
}

async function bloquear(canal, { motivo = "Sem motivo", autor = "Sistema" } = {}) {
    const anterior = estadoEveryone(canal);
    if (anterior === "f") return { jaEstava: true, anterior };
    await canal.permissionOverwrites.edit(canal.guild.roles.everyone, {
        SendMessages: false,
        SendMessagesInThreads: false,
    }, { reason: `[Lock] ${motivo} - por ${autor}` });
    return { jaEstava: false, anterior };
}

async function desbloquear(canal, { anterior = "n", motivo = "Sem motivo", autor = "Sistema" } = {}) {
    if (estadoEveryone(canal) !== "f") return { jaEstava: true };
    const valor = anterior === "t" ? true : null;
    await canal.permissionOverwrites.edit(canal.guild.roles.everyone, {
        SendMessages: valor,
        SendMessagesInThreads: valor,
    }, { reason: `[Unlock] ${motivo} - por ${autor}` });
    return { jaEstava: false };
}

function formatarDuracao(segundos) {
    segundos = Math.max(0, Math.floor(segundos));
    if (segundos < 60) return `${segundos}s`;
    const d = Math.floor(segundos / 86400);
    const h = Math.floor((segundos % 86400) / 3600);
    const m = Math.floor((segundos % 3600) / 60);
    const partes = [];
    if (d) partes.push(`${d}d`);
    if (h) partes.push(`${h}h`);
    if (m && !d) partes.push(`${m}min`);
    return partes.join(" ");
}

function agora() { return Math.floor(Date.now() / 1000); }

// ── componentes (Components V2, JSON puro) ──
const texto = (content) => ({ type: 10, content });
const divisor = (divider = true, spacing = 1) => ({ type: 14, divider, spacing });

function botaoAlternar(tipo, canal, anterior, bloqueadoEm) {
    const lock = tipo === "lock";
    const botao = lock
        ? { type: 2, style: 2, label: "Desbloquear canal", custom_id: `${PREFIXO}:unlock:${canal.id}:${anterior || "n"}:${bloqueadoEm || agora()}` }
        : { type: 2, style: 2, label: "Bloquear canal", custom_id: `${PREFIXO}:lock:${canal.id}` };
    const emoji = emojiBotao(lock ? "unlock" : "lock");
    if (emoji) botao.emoji = emoji;
    return botao;
}

/**
 * Monta a mensagem publica de lock/unlock.
 * @param {object} o
 * @param {'lock'|'unlock'} o.tipo
 * @param {object} o.canal       canal (precisa de id, guild)
 * @param {string} o.moderador   mencao ou nome de quem fez (ex.: "<@123>" ou "Sistema")
 * @param {string} [o.motivo]
 * @param {string} [o.anterior]  estado anterior do @everyone (t/n) — usado no botao de desbloquear
 * @param {number} [o.bloqueadoEm]  timestamp (s) do lock — usado para mostrar quanto tempo ficou bloqueado
 * @param {string} [o.extra]     linha extra (ex.: "Reabre automaticamente as 08:00")
 * @param {boolean} [o.semBotao]
 */
function montarMensagem({ tipo, canal, moderador, motivo, anterior = "n", bloqueadoEm, extra, semBotao = false }) {
    const bloqueio = tipo === "lock";
    const titulo = bloqueio ? "Sistema - Lock" : "Sistema - Unlock";

    const emojiCorpo = emojiTexto(bloqueio ? "lock" : "unlock");
    let corpo = `${emojiCorpo ? `${emojiCorpo} - ` : ""}O canal ${canal} foi **${bloqueio ? "bloqueado." : "desbloqueado."}**`;

    // detalhes discretos, so o que importa
    const detalhes = [`Por ${moderador}`];
    if (motivo && motivo !== "Sem motivo") detalhes.push(motivo);
    if (!bloqueio && bloqueadoEm) detalhes.push(`ficou ${formatarDuracao(agora() - Number(bloqueadoEm))} bloqueado`);
    if (extra) detalhes.push(extra);
    corpo += `\n-# ${detalhes.join(" • ")}`;

    const componentes = [container(COR[tipo], [texto(`### ${titulo}`), divisor(true, 1), texto(corpo)])];
    if (!semBotao) {
        componentes.push(divisor(true, 1));
        componentes.push({ type: 1, components: [botaoAlternar(tipo, canal, anterior, bloqueadoEm)] });
    }

    return { flags: MessageFlags.IsComponentsV2, components: componentes, embeds: [], content: null, allowedMentions: { parse: [] } };
}

// Resposta curta so para quem usou o comando / botao (efemera)
function respostaEfemera(emoji, mensagem, chaveCor = "Principal") {
    return {
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
        components: [container(chaveCor, [texto(juntar(emoji, mensagem))])],
    };
}

// Para editReply: a flag Ephemeral nao pode ser reenviada numa edicao, so a IsComponentsV2.
const paraEdicao = (payload) => ({ ...payload, flags: MessageFlags.IsComponentsV2 });

const ok = (m) => respostaEfemera(emojiTexto("ok"), m, "Sucesso");
const erro = (m) => respostaEfemera(emojiTexto("erro"), m, "Erro");
const aviso = (m) => respostaEfemera(emojiTexto("aviso"), m, "Principal");

// Registro compacto no canal de logs de moderacao (uma linha)
function montarLog({ tipo, canal, moderador, motivo }) {
    const bloqueio = tipo === "lock";
    const motivoTxt = motivo && motivo !== "Sem motivo" ? ` • ${motivo}` : "";
    return {
        flags: MessageFlags.IsComponentsV2,
        components: [container(COR[tipo], [
            texto(`${juntar(emojiTexto(bloqueio ? "lock" : "unlock"), `**${bloqueio ? "Lock" : "Unlock"}** ${canal}`)}\n-# ${moderador}${motivoTxt}`),
        ])],
    };
}

function checarPermissoesDoBot(canal) {
    const eu = canal.guild.members.me;
    if (!eu) return false;
    return canal.permissionsFor(eu)?.has(PermissionFlagsBits.ManageChannels) ?? false;
}

module.exports = {
    PREFIXO, COR,
    estadoEveryone, estaBloqueado, bloquear, desbloquear,
    montarMensagem, montarLog, respostaEfemera, paraEdicao, ok, erro, aviso,
    checarPermissoesDoBot, formatarDuracao, emojiTexto, emojiBotao,
};
