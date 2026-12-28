'use strict';
// Transcript ONLINE: o bot envia o transcript do atendimento para a Dashboard, que o guarda por 30 MINUTOS e o serve em
// /transcript/<token> (pagina com busca de palavras, filtros por participante, contagem regressiva, download em .txt e impressao).
// - Mesma autenticacao HMAC das vendas (DashboardConfig + DashboardHttp). Sem DASHBOARD_API_URL/KEY: retorna null.
// - Nunca lanca erro: se falhar, retorna null e o chamador segue sem o link (o .html anexado continua valendo).
// - Usado por: fechar ticket, "Gerar HTML" (painel do ticket / extras), sair do ticket, pedidos de design, entrega manual
//   do carrinho e !logs (tickets antigos). Veja Functions/Transcript.js (helper `online`) para o uso mais simples.
const { postSigned } = require('./DashboardHttp');
const { readDashboardConfig } = require('./DashboardConfig');

const MAX_MESSAGES = 1500;
const MAX_BYTES = 2_800_000; // a Dashboard recusa acima de 3 MB
const MAX_BYTES_HISTORICO = 1_500_000; // copia guardada em disco para o !logs

const corHex = (c) => (c && c !== '#000000' ? c : undefined);
const tentar = (fn, padrao) => { try { return fn(); } catch (e) { return padrao; } };

/** Converte as mensagens do discord.js no formato lido pela pagina /transcript/<token>. */
function montarTranscript(client, guild, messages, info = {}) {
    const cfg = require('../DataBaseJson').configuracao;
    const cargoAdm = cfg.get('ConfigRoles.cargoadm');
    const cargoSup = cfg.get('ConfigRoles.cargosup');
    const lista = messages.slice(-MAX_MESSAGES);
    const porId = new Map(lista.map((m) => [m.id, m]));
    const nomeDe = (m) => m.member?.displayName || m.author?.globalName || m.author?.username || 'Desconhecido';

    const msgs = lista.map((m) => ({
        id: m.id,
        ts: m.createdTimestamp,
        edited: !!m.editedTimestamp,
        author: {
            id: m.author?.id,
            name: nomeDe(m),
            avatar: tentar(() => m.author.displayAvatarURL({ extension: 'png', size: 64 })),
            bot: !!m.author?.bot,
            color: corHex(m.member?.displayHexColor),
            staff: !!(m.member && ((cargoAdm && m.member.roles.cache.has(cargoAdm)) || (cargoSup && m.member.roles.cache.has(cargoSup)))),
        },
        content: String(m.content || '').slice(0, 4000),
        reply_to: m.reference?.messageId ? (() => {
            const o = porId.get(m.reference.messageId);
            return { id: m.reference.messageId, author: o ? nomeDe(o) : undefined, content: o ? String(o.content || '').slice(0, 80) : undefined };
        })() : undefined,
        embeds: tentar(() => m.embeds.map((e) => e.toJSON()), []),
        components: tentar(() => m.components.map((c) => c.toJSON()), []),
        attachments: tentar(() => [...m.attachments.values()].map((a) => ({ name: a.name, url: a.url, type: a.contentType || undefined, size: a.size })), []),
        stickers: tentar(() => [...m.stickers.values()].map((s) => ({ name: s.name, url: s.url })), []),
        reactions: tentar(() => [...m.reactions.cache.values()].map((r) => ({ emoji: { name: r.emoji.name, id: r.emoji.id || undefined, animated: !!r.emoji.animated }, count: r.count })), []),
    }));

    // Nomes de mencoes (<@id>, <@&id>, <#id>) usadas em qualquer lugar das mensagens.
    const texto = JSON.stringify(msgs);
    const mentions = { users: {}, roles: {}, channels: {} };
    for (const [, id] of texto.matchAll(/<@!?(\d{15,25})>/g)) {
        const u = client.users.cache.get(id);
        mentions.users[id] = guild?.members.cache.get(id)?.displayName || u?.globalName || u?.username || undefined;
    }
    for (const [, id] of texto.matchAll(/<@&(\d{15,25})>/g)) {
        const r = guild?.roles.cache.get(id);
        if (r) mentions.roles[id] = { name: r.name, color: corHex(r.hexColor) };
    }
    for (const [, id] of texto.matchAll(/<#(\d{15,25})>/g)) {
        const c = guild?.channels.cache.get(id);
        if (c) mentions.channels[id] = c.name;
    }

    return {
        version: 2,
        kind: info.kind,
        title: info.title,
        category: info.category,
        channel: info.channelName,
        guild: { name: guild?.name, icon: tentar(() => guild.iconURL({ extension: 'png', size: 128 })) },
        buyer: info.buyer,
        closed_by: info.closedBy,
        closed_label: info.closedLabel,
        reason: info.reason,
        item: info.item,
        value: info.value,
        closed_at: Date.now(),
        generated_at: Date.now(),
        mentions,
        messages: msgs,
    };
}

/** Deixa o transcript dentro do limite: tira primeiro os componentes (so visuais) e depois as mensagens mais antigas. */
function reduzir(transcript, max = MAX_BYTES, extra = {}) {
    const tam = () => Buffer.byteLength(JSON.stringify({ ...extra, transcript }));
    if (tam() > max) transcript.messages.forEach((m) => { m.components = []; });
    while (tam() > max && transcript.messages.length > 50) transcript.messages.splice(0, Math.ceil(transcript.messages.length / 4));
    return transcript;
}

function idUnico(info, prefixo) {
    return String(info.orderId || `${info.kind || prefixo || 'atendimento'}-${info.channelId || 'x'}-${Date.now().toString(36)}`).slice(0, 110);
}

/** Envia o transcript ja montado. @returns {Promise<string|null>} link publico (valido por 30 min) ou null. */
async function postar(client, transcript, orderId, buyerId) {
    try {
        const c = readDashboardConfig();
        if (!c.url || !/^[0-9a-f]{64}$/i.test(c.key)) return null;
        const url = c.url.replace(/\/api\/public\/bot\/sales\/?$/i, '/api/public/bot/transcript');
        if (!/\/api\/public\/bot\/transcript$/.test(url)) return null;
        const botId = String(client.user?.id || c.botId);

        const corpo = { bot_id: botId, order_id: String(orderId), buyer_id: buyerId, transcript };
        reduzir(transcript, MAX_BYTES, { bot_id: botId, order_id: String(orderId), buyer_id: buyerId });
        const raw = JSON.stringify(corpo);

        const res = await postSigned({ url, key: c.key, botId, raw, timeoutMs: 25_000 });
        if (res.status !== 200 && res.status !== 201) {
            console.error(`[DashboardTranscript] recusado (HTTP ${res.status}): ${String(res.text).slice(0, 200)}`);
            return null;
        }
        const j = JSON.parse(res.text);
        return j && j.ok && j.path ? new URL(url).origin + j.path : null;
    } catch (e) {
        console.error('[DashboardTranscript] falhou:', e.message);
        return null;
    }
}

/**
 * Monta e envia o transcript de um canal/topico.
 * info: { kind, orderId?, channelId?, channelName?, title, category?, buyer:{id,name}, closedBy:{id,name}, closedLabel?, reason?, item?, value? }
 * @returns {Promise<{link: string|null, dados: object|null}>} link publico (valido por 30 min) + o transcript montado
 *          (o chamador pode guardar `dados` em disco, ex.: historico do !logs).
 */
async function criarOnline(client, guild, messages, info = {}) {
    let dados = null;
    try {
        dados = montarTranscript(client, guild, messages, info);
    } catch (e) {
        console.error('[DashboardTranscript] nao consegui montar:', e.message);
        return { link: null, dados: null };
    }
    const link = await postar(client, dados, idUnico(info), info.buyer?.id);
    return { link, dados };
}

/** Igual a criarOnline, mas devolve so o link (ou null). */
async function enviarTranscript(client, guild, messages, info = {}) {
    return (await criarOnline(client, guild, messages, info)).link;
}

/** Reenvia um transcript GUARDADO (ex.: ticket antigo do !logs) para gerar um link novo de 30 min. */
async function enviarTranscriptSalvo(client, transcript, info = {}) {
    try {
        const t = { ...transcript, generated_at: Date.now() };
        return await postar(client, t, idUnico({ ...info, kind: info.kind || 'historico' }), info.buyer?.id || transcript?.buyer?.id);
    } catch (e) {
        console.error('[DashboardTranscript] falhou:', e.message);
        return null;
    }
}

/** Linha com o botao de link (JSON cru: serve em mensagens normais e em Components V2). */
function linhaLink(link, label = 'Ver transcript online (30 min)') {
    if (!link) return null;
    let emoji;
    try { const { eAuto } = require('../Functions/EmojiAuto'); emoji = eAuto('transcricao') || eAuto('codigocopia'); } catch (e) { /* sem emoji */ }
    const botao = { type: 2, style: 5, label: String(label).slice(0, 80), url: link };
    if (emoji) botao.emoji = emoji;
    return { type: 1, components: [botao] };
}

module.exports = { criarOnline, enviarTranscript, enviarTranscriptSalvo, montarTranscript, reduzir, linhaLink, MAX_BYTES_HISTORICO };
