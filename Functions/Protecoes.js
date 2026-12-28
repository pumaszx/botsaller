'use strict';
/**
 * Protecoes do servidor (/panel > Servidor e Sistemas > Protecoes).
 *
 *  - Anti-Selfbot : (1) canal armadilha: quem mandar mensagem la tem a mensagem apagada e recebe a punicao escolhida;
 *                   (2) mensagem repetida: o mesmo texto em varios canais em poucos segundos -> apaga tudo e pune.
 *                   (3) mencao em massa: muitos usuarios/cargos marcados numa so mensagem.
 *  - Anti-Link    : apaga convites de Discord e/ou links (com dominios e canais liberados) e pune se escolhido.
 *  - Anti-Flood   : muitas mensagens em poucos segundos -> apaga o spam e pune.
 *  - Anti-Raid    : muitas entradas em poucos segundos -> "modo raid": pune quem entrou na onda e quem entrar enquanto durar.
 *  - Anti-Nuke    : alguem cria/apaga/renomeia canais, cria/apaga/edita cargos, cria webhooks, bane ou expulsa acima do limite
 *                   de CADA regra (X acoes em X segundos) -> pune o executor e DESFAZ o estrago: apaga o que ele criou, RECRIA
 *                   os canais/cargos que ele apagou e volta os nomes (e permissoes de cargos) que ele mudou. Le o registro de auditoria em TEMPO REAL
 *                   (evento guildAuditLogEntryCreate, exige a intent GuildModeration): sem polling, sem atraso.
 *
 * Punicoes (escolhidas no painel, por modulo): silenciar (10 min, 1 h, 1 dia, 7 dias), expulsar, banir ou remover cargos.
 * Nada aqui usa emoji Unicode: so emojis do proprio bot (E()).
 * customIds: "painelprotecoes" (entrada vinda do menu do /panel), "prot:p:*" (painel), "prot:m:*" (formularios).
 * Configuracao em DataBaseJson/protecoes.json (por servidor). Contadores (flood/raid/nuke) ficam so em memoria.
 */
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle,
    StringSelectMenuBuilder, ChannelSelectMenuBuilder, UserSelectMenuBuilder, RoleSelectMenuBuilder,
    ChannelType, PermissionFlagsBits, AuditLogEvent, MessageFlags,
    ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
} = require('discord.js');
const { eAutoBotao, eAuto } = require("./EmojiAuto");
const { JsonDatabase } = require('wio.db');
const { Emojis, EmojisHelper } = require('../DataBaseJson');
const { res } = require('../res');
const { getPermissions } = require('./PermissionsCache');
const config = require('../config.json');

const db = new JsonDatabase({ databasePath: './DataBaseJson/protecoes.json' });

/* ------------------------------------------------------------------ emojis (somente os do bot) */
const E = (...names) => {
    for (const n of names) {
        let v = '';
        try { v = EmojisHelper.get(n) || Emojis.get(n) || ''; } catch { v = ''; }
        if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return '';
};
const emojiObj = (str) => {
    const m = /^<(a?):(\w{2,32}):(\d{17,20})>$/.exec(String(str || '').trim());
    return m ? { id: m[3], name: m[2], animated: !!m[1] } : undefined;
};
const icone = (b, ...names) => { const e = emojiObj(E(...names)); if (e) b.setEmoji(e); else b.setEmoji(eAutoBotao(b)); return b; };
const ICO = {
    escudo: ['sucesso', 'permissions_emoji'], selfbot: ['robotemoji', 'robot', 'permissions_emoji', '_staff_emoji'],
    flood: ['_messages_emoji'], raid: ['_people_emoji'], nuke: ['_staff_emoji', '_flag_emoji'],
    log: ['hashtag', '_folder_emoji'], aviso: ['warn_emoji'], link: ['_link_emoji', 'link_emoji', 'hashtag'],
};

/* ------------------------------------------------------------------ padroes e configuracao */
// Regras do Anti-Nuke: cada uma tem o seu proprio limite. "limite" = MAXIMO permitido na janela; a acao seguinte dispara.
const REGRAS = [
    { k: 'canaisCriar', nome: 'Canais criados', verbo: 'criar canais', acao: AuditLogEvent.ChannelCreate, criacao: 'canal' },
    { k: 'canaisApagar', nome: 'Canais apagados', verbo: 'apagar canais', acao: AuditLogEvent.ChannelDelete, restaura: 'canal' },
    { k: 'canaisRenomear', nome: 'Canais renomeados', verbo: 'renomear canais', acao: AuditLogEvent.ChannelUpdate, filtro: ['name'], reverte: 'canal' },
    { k: 'cargosCriar', nome: 'Cargos criados', verbo: 'criar cargos', acao: AuditLogEvent.RoleCreate, criacao: 'cargo' },
    { k: 'cargosApagar', nome: 'Cargos apagados', verbo: 'apagar cargos', acao: AuditLogEvent.RoleDelete, restaura: 'cargo' },
    { k: 'cargosEditar', nome: 'Cargos editados (nome/permissoes)', verbo: 'editar cargos', acao: AuditLogEvent.RoleUpdate, filtro: ['name', 'permissions'], reverte: 'cargo' },
    { k: 'webhooksCriar', nome: 'Webhooks criados', verbo: 'criar webhooks', acao: AuditLogEvent.WebhookCreate, criacao: 'webhook' },
    { k: 'bans', nome: 'Banimentos', verbo: 'banir membros', acao: AuditLogEvent.MemberBanAdd },
    { k: 'kicks', nome: 'Expulsoes', verbo: 'expulsar membros', acao: AuditLogEvent.MemberKick },
];
const REGRA_POR_ACAO = new Map(REGRAS.map((r) => [r.acao, r]));
REGRA_POR_ACAO.set(AuditLogEvent.MemberPrune, REGRAS.find((r) => r.k === 'kicks'));   // prune conta como expulsoes
const regraPadrao = (limite, segundos) => ({ ativo: true, limite, segundos });

const PADRAO = () => ({
    log: null,
    imunes: { usuarios: [], cargos: [] },
    selfbot: { ativo: false, canal: null, msg: null, punicao: { tipo: 'timeout', minutos: 60 }, dupAtivo: true, dupCanais: 3, dupSegundos: 30, massMencao: true, mencoes: 6 },
    antilink: { ativo: false, convites: true, links: true, dominios: [], canais: [], aviso: true, punicao: { tipo: 'apagar', minutos: 0 } },
    flood: { ativo: false, msgs: 6, segundos: 5, punicao: { tipo: 'timeout', minutos: 10 } },
    raid: { ativo: false, entradas: 8, segundos: 20, duracao: 10, idadeMinDias: 0, punicao: { tipo: 'kick', minutos: 0 } },
    // Padrao do nuke: remover cargos (reversivel). Banir por engano um staff legitimo nao tem volta.
    nuke: {
        ativo: false, punicao: { tipo: 'cargos', minutos: 0 }, desfazer: true,
        regras: {
            canaisCriar: regraPadrao(3, 10), canaisApagar: regraPadrao(2, 10), canaisRenomear: regraPadrao(3, 10),
            cargosCriar: regraPadrao(3, 10), cargosApagar: regraPadrao(2, 10), cargosEditar: regraPadrao(4, 10),
            webhooksCriar: regraPadrao(3, 10),
            bans: regraPadrao(3, 15), kicks: regraPadrao(3, 15),
        },
    },
});
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
function mesclar(base, extra) {
    if (!isObj(extra)) return base;
    for (const k of Object.keys(base)) {
        if (isObj(base[k])) base[k] = mesclar(base[k], extra[k]);
        else if (extra[k] !== undefined) base[k] = extra[k];
    }
    return base;
}
const cache = new Map();
function cfg(gid) {
    let c = cache.get(gid);
    if (!c) {
        const salvo = db.get(`g.${gid}`);
        c = mesclar(PADRAO(), salvo);
        // migracao: formato antigo do Anti-Nuke (um unico limite para tudo)
        if (isObj(salvo) && isObj(salvo.nuke) && !isObj(salvo.nuke.regras) && Number(salvo.nuke.limite) > 0) {
            const lim = Math.min(50, Math.max(1, Number(salvo.nuke.limite) - 1));
            const seg = Math.min(300, Math.max(3, Number(salvo.nuke.segundos) || 30));
            const a = isObj(salvo.nuke.acoes) ? salvo.nuke.acoes : {};
            for (const [k, grupo] of [['canaisCriar', 'canais'], ['canaisApagar', 'canais'], ['cargosCriar', 'cargos'], ['cargosApagar', 'cargos'], ['bans', 'bans'], ['kicks', 'kicks']]) {
                c.nuke.regras[k] = { ativo: a[grupo] !== false, limite: lim, segundos: seg };
            }
        }
        cache.set(gid, c);
    }
    return c;
}
function salvar(gid) { db.set(`g.${gid}`, cfg(gid)); }

const MODULOS = {
    selfbot: { nome: 'Anti-Selfbot', ico: ICO.selfbot },
    antilink: { nome: 'Anti-Link', ico: ICO.link },
    flood: { nome: 'Anti-Flood', ico: ICO.flood },
    raid: { nome: 'Anti-Raid', ico: ICO.raid },
    nuke: { nome: 'Anti-Nuke', ico: ICO.nuke },
};
const PUNICOES = [
    { v: 'timeout:10', label: 'Silenciar por 10 minutos', desc: 'Timeout de 10 minutos', ico: ['clock_emoji'] },
    { v: 'timeout:60', label: 'Silenciar por 1 hora', desc: 'Timeout de 60 minutos', ico: ['clock_emoji'] },
    { v: 'timeout:1440', label: 'Silenciar por 1 dia', desc: 'Timeout de 1 dia', ico: ['clock_emoji'] },
    { v: 'timeout:10080', label: 'Silenciar por 7 dias', desc: 'Timeout de 7 dias', ico: ['clock_emoji'] },
    { v: 'kick', label: 'Expulsar', desc: 'Expulsa do servidor', ico: ['_back_emoji', 'negative'] },
    { v: 'ban', label: 'Banir', desc: 'Banimento permanente', ico: ['negative'] },
    { v: 'apagar', label: 'Apenas apagar e avisar', desc: 'Sem punicao: so apaga a mensagem', ico: ['_trash_emoji'] },
    { v: 'cargos', label: 'Remover cargos', desc: 'Tira todos os cargos que o bot consegue remover', ico: ['_trash_emoji'] },
];
const punKey = (p) => (p.tipo === 'timeout' ? `timeout:${p.minutos}` : p.tipo);
function descPun(p) {
    if (p.tipo === 'timeout') {
        const m = p.minutos;
        const t = m % 1440 === 0 ? `${m / 1440} dia(s)` : m % 60 === 0 ? `${m / 60} hora(s)` : `${m} min`;
        return `Silenciar por ${t}`;
    }
    return { kick: 'Expulsao', ban: 'Banimento', cargos: 'Remocao de cargos', apagar: 'Apenas apagar a mensagem' }[p.tipo] || p.tipo;
}

/* ------------------------------------------------------------------ utilitarios */
const cut = (s, n) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n - 3) + '...' : t; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const texto = (content) => ({ type: 10, content: cut(content, 3500) });
const SEP = { type: 14 };
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const btn = (id, label, style, ...icons) => icone(new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style), ...icons);
const ok = (m) => `${E('checker')} ${m}`;
const nok = (m) => `${E('negative')} ${m}`;
const estado = (on) => `${on ? E('ligado') : E('desligado')} ${on ? 'Ativo' : 'Inativo'}`;
const aviso = (msg) => res.main(texto(msg)).with({ flags: [64], allowedMentions: { parse: [] } });

async function ehDonoDoBot(client, uid) {
    if (config.owner && String(config.owner) === String(uid)) return true;   // perms.json so e lido no boot: o dono do config nunca fica de fora
    const perm = await getPermissions(client.user.id);
    return !!perm && perm.includes(uid);
}
/** Quem nunca e punido pelas protecoes: o bot, o dono do servidor, donos do bot e a lista de imunes (usuarios e cargos). */
async function ehImune(guild, member, uid, { aceitaStaff = false } = {}) {
    if (!uid) return true;
    const me = guild.members.me;
    if (me && uid === me.id) return true;
    if (uid === guild.ownerId) return true;
    if (config.owner && String(config.owner) === String(uid)) return true;
    try { const perm = await getPermissions(); if (perm && perm.includes(uid)) return true; } catch { /* sem lista */ }
    const c = cfg(guild.id);
    if (c.imunes.usuarios.includes(uid)) return true;
    if (member && c.imunes.cargos.length && member.roles?.cache?.some((r) => c.imunes.cargos.includes(r.id))) return true;
    if (aceitaStaff && member?.permissions?.has(PermissionFlagsBits.Administrator)) return true;
    if (aceitaStaff && member?.permissions?.has(PermissionFlagsBits.ManageMessages)) return true;
    return false;
}

/* ------------------------------------------------------------------ log e punicao */
async function logar(guild, titulo, linhas) {
    const id = cfg(guild.id).log;
    if (!id) return;
    try {
        const canal = guild.channels.cache.get(id) || await guild.channels.fetch(id).catch(() => null);
        if (!canal || !canal.isTextBased()) return;
        const c = new ContainerBuilder()
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ${E(...ICO.aviso)} ${titulo}`))
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(cut(linhas.join('\n'), 3500)));
        await canal.send({ components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
    } catch (e) { console.error('[Protecoes] log:', e && e.message); }
}

/** Aplica UMA punicao. Retorna { ok, texto, gone }. Nunca lanca erro. */
async function aplicarPunicao(guild, uid, punicao, motivo, apagarMsgsSeg = 0) {
    try {
        if (punicao.tipo === 'apagar') return { ok: true, texto: 'Mensagem apagada (sem punicao).' };
        const member = guild.members.cache.get(uid) || await guild.members.fetch(uid).catch(() => null);
        if (!member) {
            if (punicao.tipo === 'ban') {
                await guild.members.ban(uid, { reason: motivo, deleteMessageSeconds: apagarMsgsSeg });
                return { ok: true, texto: 'Banido (ja nao estava no servidor).' };
            }
            return { ok: false, gone: true, texto: 'Nao esta mais no servidor.' };
        }
        if (punicao.tipo === 'timeout') {
            if (member.permissions.has(PermissionFlagsBits.Administrator)) return { ok: false, texto: 'O Discord nao permite silenciar quem tem Administrador.' };
            if (!member.moderatable) return { ok: false, texto: 'Nao consegui silenciar (cargo dele acima do meu ou falta "Silenciar membros").' };
            const min = Math.min(Math.max(1, Number(punicao.minutos) || 10), 40320);
            await member.timeout(min * 60_000, motivo);
            return { ok: true, texto: `Silenciado por ${min} minuto(s).` };
        }
        if (punicao.tipo === 'kick') {
            if (!member.kickable) return { ok: false, texto: 'Nao consegui expulsar (cargo dele acima do meu ou falta "Expulsar membros").' };
            await member.kick(motivo);
            return { ok: true, texto: 'Expulso.' };
        }
        if (punicao.tipo === 'ban') {
            if (!member.bannable) return { ok: false, texto: 'Nao consegui banir (cargo dele acima do meu ou falta "Banir membros").' };
            await member.ban({ reason: motivo, deleteMessageSeconds: apagarMsgsSeg });
            return { ok: true, texto: 'Banido.' };
        }
        if (punicao.tipo === 'cargos') {
            const tira = member.roles.cache.filter((r) => r.id !== guild.id && !r.managed && r.editable);
            if (!tira.size) return { ok: false, texto: 'Nao ha cargos que eu consiga remover dele (estao acima do meu cargo ou ele nao tem).' };
            await member.roles.remove(tira, motivo);
            return { ok: true, texto: `${tira.size} cargo(s) removido(s).` };
        }
        return { ok: false, texto: 'Punicao desconhecida.' };
    } catch (e) {
        console.error('[Protecoes] punir:', e && e.message);
        return { ok: false, texto: `Falha ao punir: ${cut(e && e.message, 120)}` };
    }
}
/**
 * Aplica a punicao escolhida. Com fallback:true, se ela falhar (ex.: silenciar um Administrador, que o Discord nao
 * permite) tenta o "plano B": remover cargos e depois expulsar. Assim o atacante nunca escapa so por ser admin.
 * Retorna { ok, texto } (texto vai para o log). Nunca lanca erro.
 */
async function punir(guild, uid, punicao, motivo, { apagarMsgsSeg = 0, fallback = false } = {}) {
    const r = await aplicarPunicao(guild, uid, punicao, motivo, apagarMsgsSeg);
    if (r && r.ok) {
        try { // no máx. 1 aviso por servidor a cada 10 min (raids geram dezenas de punições); sem dados do usuário punido
            require('../Lib/DashboardNotifications').notify({
                client: guild.client, eventId: `security:punish:${guild.id}:${Math.floor(Date.now() / 600000)}`,
                category: 'security', type: 'security.protection', status: 'ANOMALY', priority: 'high',
                title: 'Proteção do servidor acionada', message: String(motivo || 'Uma proteção aplicou uma punição.').slice(0, 300),
                entityType: 'guild', entityId: guild.id,
            });
        } catch (e) {}
    }
    if (r.ok || r.gone || !fallback) return r;
    for (const tipo of ['cargos', 'kick']) {
        if (tipo === punicao.tipo) continue;
        const r2 = await aplicarPunicao(guild, uid, { tipo, minutos: 0 }, motivo, 0);
        if (r2.ok) return { ok: true, texto: `${r.texto} Plano B: ${r2.texto}` };
    }
    return r;
}

/* ------------------------------------------------------------------ anti-selfbot (canal armadilha) */
function montarAviso(c) {
    const cont = new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${E('negative')} Nao envie mensagens neste canal`))
        .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            `${E(...ICO.selfbot)} Este canal e uma **armadilha para selfbots**.\n` +
            `Qualquer mensagem enviada aqui e apagada e o autor recebe: **${descPun(c.selfbot.punicao)}**.`))
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${E('info')} Se voce e humano, simplesmente ignore este canal.`));
    return { components: [cont], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}
async function canalArmadilha(guild) {
    const id = cfg(guild.id).selfbot.canal;
    if (!id) return null;
    return guild.channels.cache.get(id) || await guild.channels.fetch(id).catch(() => null);
}
/** Edita o aviso fixado (ou envia um novo e fixa). */
async function atualizarAviso(guild) {
    const c = cfg(guild.id);
    const canal = await canalArmadilha(guild);
    if (!canal) return false;
    const payload = montarAviso(c);
    try {
        if (c.selfbot.msg) {
            const m = await canal.messages.fetch(c.selfbot.msg).catch(() => null);
            if (m) { await m.edit(payload); return true; }
        }
        const nova = await canal.send(payload);
        await nova.pin().catch(() => {});
        c.selfbot.msg = nova.id; salvar(guild.id);
        return true;
    } catch (e) { console.error('[Protecoes] aviso:', e && e.message); return false; }
}
async function criarArmadilha(guild) {
    const me = guild.members.me;
    const canal = await guild.channels.create({
        name: 'armadilha', type: ChannelType.GuildText, position: 0,
        topic: 'Canal armadilha anti-selfbot. Nao envie mensagens aqui.',
        permissionOverwrites: [
            { id: guild.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.AddReactions] },
            { id: me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory] },
        ],
        reason: 'Protecoes: canal armadilha anti-selfbot',
    });
    const c = cfg(guild.id);
    c.selfbot.canal = canal.id; c.selfbot.msg = null; salvar(guild.id);
    await atualizarAviso(guild);
    return canal;
}

/* ------------------------------------------------------------------ mensagens: armadilha + repetidas + flood */
const recentes = new Map();       // "gid:uid" -> [{ id, ch, t, h }]  (ultimas mensagens do usuario; h = texto normalizado)
const cooldownMsg = new Map();    // "gid:uid:tipo" -> timestamp (evita punir duas vezes a mesma rajada)
const RETENCAO_MS = 120_000;
const MAX_POR_USUARIO = 40;
const normalizar = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Apaga as mensagens registradas (agrupadas por canal). Retorna quantas foram apagadas. Nunca lanca erro. */
async function apagarRegistradas(guild, lista) {
    const porCanal = new Map();
    for (const m of lista) { if (!porCanal.has(m.ch)) porCanal.set(m.ch, []); porCanal.get(m.ch).push(m.id); }
    let n = 0;
    await Promise.all([...porCanal].map(async ([chId, ids]) => {
        const ch = guild.channels.cache.get(chId);
        if (!ch || typeof ch.bulkDelete !== 'function') return;
        try { const r = await ch.bulkDelete(ids, true); n += r.size; } catch { /* sem permissao ou mensagens antigas */ }
    }));
    return n;
}
const emCooldown = (k, ms = 15_000) => Date.now() - (cooldownMsg.get(k) || 0) < ms;

/* ------------------------------------------------------------------ anti-link */
const INVITE_RE = /(?:discord(?:app)?\.com\/invite|discord\.gg|discord\.me|discord\.io|discord\.li|dsc\.gg|invite\.gg)\/[\w-]+/i;
const LINK_RE = /(?:https?:\/\/|www\.)[^\s<>()]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|gg|xyz|me|br|app|link|ly|co|tv|ru|shop|store|site|online|top|cc|info|dev|gl|to|club|click|live|fun|vip|bio)\b(?:\/[^\s<>()]*)?/i;
const LINK_RE_G = new RegExp(LINK_RE.source, 'gi');
const DOMINIOS_LIVRES = ['tenor.com', 'giphy.com', 'cdn.discordapp.com', 'media.discordapp.net'];   // gifs e anexos do Discord
const limparTexto = (t) => String(t || '').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').replace(/\[\.\]|\(\.\)|\{\.\}/g, '.').replace(/\bhxxp/gi, 'http');
const hostDe = (l) => String(l).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[\/?#:]/)[0];
const dominioOk = (host, lista) => lista.some((d) => host === d || host.endsWith(`.${d}`));
/** Retorna os links proibidos da mensagem conforme a configuracao do Anti-Link. */
function linksProibidos(texto, al) {
    const t = limparTexto(texto); const achados = [];
    if (al.convites) { const m = t.match(new RegExp(INVITE_RE.source, 'gi')); if (m) achados.push(...m); }
    if (al.links) {
        for (const l of (t.match(LINK_RE_G) || [])) {
            if (INVITE_RE.test(l) && al.convites) continue;
            if (!dominioOk(hostDe(l), [...DOMINIOS_LIVRES, ...al.dominios])) achados.push(l);
        }
    }
    return achados;
}
/** true = mensagem tratada (apagada). Staff (Administrador/Gerenciar Mensagens) e imunes passam. Nunca lanca erro. */
async function verificarLink(message, c, guild, uid, k) {
    try {
        const al = c.antilink;
        const ch = message.channel;
        if (al.canais.includes(message.channelId) || (ch && ch.parentId && al.canais.includes(ch.parentId))) return false;
        const texto = [message.content, ...(message.embeds || []).map((e) => e.url || '')].join(' ');
        const achados = linksProibidos(texto, al);
        if (!achados.length) return false;
        const member = message.member || await guild.members.fetch(uid).catch(() => null);
        if (await ehImune(guild, member, uid, { aceitaStaff: true })) return false;
        await message.delete().catch(() => {});
        let r = { texto: 'Mensagem apagada (sem punicao).' };
        if (al.punicao.tipo !== 'apagar' && !emCooldown(`${k}:link`)) {
            cooldownMsg.set(`${k}:link`, Date.now());
            r = await punir(guild, uid, al.punicao, 'Protecoes: link proibido (Anti-Link)', { fallback: false });
        }
        if (al.aviso && !emCooldown(`${k}:linkaviso`, 6_000)) {
            cooldownMsg.set(`${k}:linkaviso`, Date.now());
            const av = await ch.send({ content: `${E('negative')} <@${uid}>, links${al.convites ? ' e convites' : ''} nao sao permitidos aqui.`, allowedMentions: { users: [uid] } }).catch(() => null);
            if (av) setTimeout(() => av.delete().catch(() => {}), 6_000);
        }
        await logar(guild, 'Anti-Link: link bloqueado', [
            `**Usuario:** <@${uid}> (${message.author.username})`, `**Canal:** <#${message.channelId}>`,
            `**Acao:** ${descPun(al.punicao)} - ${r.texto}`, `**Link:** ${cut(achados.slice(0, 3).join(' , ').replace(/\./g, '[.]'), 300)}`,
        ]);
        return true;
    } catch (e) { console.error('[Protecoes] antilink:', e && e.message); return false; }
}

async function onMessage(message) {
    try {
        if (!message.guild || !message.author || message.author.bot || message.webhookId || message.system) return;
        const guild = message.guild;
        const c = cfg(guild.id);
        const sb = c.selfbot;
        const uid = message.author.id;
        const naArmadilha = !!(sb.ativo && sb.canal && message.channelId === sb.canal);
        const vigiaRepetida = !!(sb.ativo && sb.dupAtivo);
        const vigiaMencao = !!(sb.ativo && sb.massMencao);
        if (!naArmadilha && !vigiaRepetida && !vigiaMencao && !c.flood.ativo && !c.antilink.ativo) return;   // nada ligado: custo zero

        // historico recente do usuario (so memoria)
        const agora = Date.now();
        const k = `${guild.id}:${uid}`;
        const h = normalizar(message.content);
        const anexos = [...(message.attachments?.values?.() || [])].map((a) => `${a.name}:${a.size}`).join('|');
        const assinatura = (h.length >= 10 || (h.length >= 5 && LINK_RE.test(h))) ? h : (anexos ? `anexo:${anexos}` : null);
        const lista = (recentes.get(k) || []).filter((m) => agora - m.t <= RETENCAO_MS);
        lista.push({ id: message.id, ch: message.channelId, t: agora, h: assinatura });
        if (lista.length > MAX_POR_USUARIO) lista.splice(0, lista.length - MAX_POR_USUARIO);
        recentes.set(k, lista);

        // 1) armadilha: qualquer mensagem aqui apaga + pune + limpa o resto do que o usuario mandou
        if (naArmadilha) {
            const member = message.member || await guild.members.fetch(uid).catch(() => null);
            const imune = await ehImune(guild, member, uid);
            const apagou = await message.delete().then(() => true).catch(() => false);
            if (!apagou) console.error('[Protecoes] armadilha: nao consegui apagar a mensagem (falta Gerenciar mensagens neste canal?)');
            if (imune) {   // dono/admin do bot/imune: nunca punido, mas agora o bot RESPONDE (antes ficava mudo e parecia quebrado)
                if (!emCooldown(`${k}:sbteste`, 10_000)) {
                    cooldownMsg.set(`${k}:sbteste`, Date.now());
                    const av = await message.channel.send({ content: `${E('info')} <@${uid}>, a armadilha funcionou: sua mensagem foi apagada. Voce e **imune** (dono, dono do bot ou lista de imunes), entao nao foi punido. Use outra conta sem imunidade para testar a punicao.`, allowedMentions: { users: [uid] } }).catch(() => null);
                    if (av) setTimeout(() => av.delete().catch(() => {}), 12_000);
                    await logar(guild, 'Anti-Selfbot: armadilha acionada por imune (teste)', [`**Usuario:** <@${uid}> (${message.author.username})`, `**Canal:** <#${message.channelId}>`, `**Resultado:** mensagem apagada, sem punicao (imune)`]);
                }
                return;
            }
            if (emCooldown(`${k}:sb`)) return;           // rajada: ja punido pela primeira mensagem
            cooldownMsg.set(`${k}:sb`, Date.now());
            const ban = sb.punicao.tipo === 'ban';
            const r = await punir(guild, uid, sb.punicao, 'Protecoes: mensagem no canal armadilha anti-selfbot', { apagarMsgsSeg: ban ? 3600 : 0, fallback: true });
            const apagadas = await apagarRegistradas(guild, lista.filter((m) => m.id !== message.id));
            recentes.delete(k);
            await logar(guild, 'Anti-Selfbot: armadilha acionada', [
                `**Usuario:** <@${uid}> (${message.author.username})`, `**Canal:** <#${message.channelId}>`,
                `**Punicao:** ${descPun(sb.punicao)} - ${r.texto}`, `**Outras mensagens apagadas:** ${apagadas}`,
                `**Mensagem:** ${cut(message.content || '(sem texto)', 200)}`,
            ]);
            return;
        }

        // 1b) anti-link
        if (c.antilink.ativo && await verificarLink(message, c, guild, uid, k)) return;

        // 1c) mencao em massa (selfbot/raid de ping)
        if (vigiaMencao) {
            const marcados = message.mentions.users.filter((u) => !u.bot && u.id !== uid).size + message.mentions.roles.size;
            if (marcados >= sb.mencoes && !emCooldown(`${k}:men`)) {
                const member = message.member || await guild.members.fetch(uid).catch(() => null);
                if (!(await ehImune(guild, member, uid, { aceitaStaff: true }))) {
                    cooldownMsg.set(`${k}:men`, Date.now());
                    await message.delete().catch(() => {});
                    const ban = sb.punicao.tipo === 'ban';
                    const r = await punir(guild, uid, sb.punicao, 'Protecoes: mencao em massa (selfbot/spam)', { apagarMsgsSeg: ban ? 3600 : 0, fallback: true });
                    await logar(guild, 'Anti-Selfbot: mencao em massa', [
                        `**Usuario:** <@${uid}> (${message.author.username})`, `**Marcados:** ${marcados} (limite ${sb.mencoes})`,
                        `**Punicao:** ${descPun(sb.punicao)} - ${r.texto}`, `**Canal:** <#${message.channelId}>`,
                    ]);
                    return;
                }
            }
        }

        // 2) mesma mensagem em varios canais em poucos segundos (padrao tipico de selfbot/spam)
        if (vigiaRepetida && h.length >= 10) {
            const iguais = lista.filter((m) => m.h === h && agora - m.t <= sb.dupSegundos * 1000);
            const canais = new Set(iguais.map((m) => m.ch));
            if (canais.size >= sb.dupCanais && !emCooldown(`${k}:dup`)) {
                cooldownMsg.set(`${k}:dup`, Date.now());
                const member = message.member || await guild.members.fetch(uid).catch(() => null);
                if (!(await ehImune(guild, member, uid, { aceitaStaff: true }))) {
                    recentes.delete(k);
                    const apagadas = await apagarRegistradas(guild, iguais);
                    const ban = sb.punicao.tipo === 'ban';
                    const r = await punir(guild, uid, sb.punicao, 'Protecoes: mesma mensagem em varios canais (selfbot/spam)', { apagarMsgsSeg: ban ? 3600 : 0, fallback: true });
                    await logar(guild, 'Anti-Selfbot: mensagem repetida em varios canais', [
                        `**Usuario:** <@${uid}> (${message.author.username})`, `**Canais:** ${canais.size} em ate ${sb.dupSegundos}s (limite ${sb.dupCanais})`,
                        `**Punicao:** ${descPun(sb.punicao)} - ${r.texto}`, `**Mensagens apagadas:** ${apagadas}`, `**Texto:** ${cut(message.content || '(sem texto)', 200)}`,
                    ]);
                    return;
                }
            }
        }

        // 3) flood
        if (c.flood.ativo) {
            const doFlood = lista.filter((m) => agora - m.t <= c.flood.segundos * 1000);
            if (doFlood.length >= c.flood.msgs && !emCooldown(`${k}:flood`)) {
                cooldownMsg.set(`${k}:flood`, Date.now());
                const member = message.member || await guild.members.fetch(uid).catch(() => null);
                if (!(await ehImune(guild, member, uid, { aceitaStaff: true }))) {
                    recentes.delete(k);
                    const apagadas = await apagarRegistradas(guild, doFlood);
                    const r = await punir(guild, uid, c.flood.punicao, 'Protecoes: flood de mensagens');
                    await logar(guild, 'Anti-Flood: spam detectado', [
                        `**Usuario:** <@${uid}> (${message.author.username})`, `**Mensagens:** ${doFlood.length} em ate ${c.flood.segundos}s (limite ${c.flood.msgs})`,
                        `**Punicao:** ${descPun(c.flood.punicao)} - ${r.texto}`, `**Mensagens apagadas:** ${apagadas}`,
                    ]);
                }
            }
        }
    } catch (e) { console.error('[Protecoes] onMessage:', e && e.message); }
}

/* ------------------------------------------------------------------ anti-raid */
const entradas = new Map();   // gid -> [{ id, t }]
const modoRaid = new Map();   // gid -> { ate, timer }

function raidAtivo(gid) { const m = modoRaid.get(gid); return !!m && m.ate > Date.now(); }
function encerrarRaid(guild, motivo) {
    const m = modoRaid.get(guild.id);
    if (!m) return;
    clearTimeout(m.timer); modoRaid.delete(guild.id);
    logar(guild, 'Anti-Raid: modo raid encerrado', [motivo]).catch(() => {});
}
async function onMemberAdd(member) {
    try {
        const guild = member.guild;
        const c = cfg(guild.id);
        if (!c.raid.ativo || member.user.bot) return;
        const uid = member.id;
        if (await ehImune(guild, member, uid)) return;
        const motivo = 'Protecoes: anti-raid';

        // conta nova demais
        if (c.raid.idadeMinDias > 0) {
            const dias = (Date.now() - member.user.createdTimestamp) / 86_400_000;
            if (dias < c.raid.idadeMinDias) {
                const r = await punir(guild, uid, c.raid.punicao, `${motivo} (conta com ${Math.floor(dias)} dia(s))`);
                await logar(guild, 'Anti-Raid: conta muito nova', [`**Usuario:** <@${uid}> (${member.user.username})`, `**Idade da conta:** ${Math.floor(dias)} dia(s) (minimo ${c.raid.idadeMinDias})`, `**Punicao:** ${descPun(c.raid.punicao)} - ${r.texto}`]);
                return;
            }
        }

        // modo raid ja em andamento: pune quem entrar
        if (raidAtivo(guild.id)) {
            const r = await punir(guild, uid, c.raid.punicao, `${motivo} (modo raid)`);
            await logar(guild, 'Anti-Raid: entrada durante o modo raid', [`**Usuario:** <@${uid}> (${member.user.username})`, `**Punicao:** ${descPun(c.raid.punicao)} - ${r.texto}`]);
            return;
        }

        // detecta a onda
        const agora = Date.now();
        const lista = (entradas.get(guild.id) || []).filter((e) => agora - e.t <= c.raid.segundos * 1000);
        lista.push({ id: uid, t: agora });
        entradas.set(guild.id, lista);
        if (lista.length < c.raid.entradas) return;

        entradas.delete(guild.id);
        const ate = agora + c.raid.duracao * 60_000;
        const timer = setTimeout(() => encerrarRaid(guild, 'O tempo do modo raid acabou.'), c.raid.duracao * 60_000);
        if (timer.unref) timer.unref();
        modoRaid.set(guild.id, { ate, timer });

        let okN = 0; let falhaN = 0;
        for (const e of lista) {
            const m = guild.members.cache.get(e.id);
            if (m && await ehImune(guild, m, e.id)) continue;
            const r = await punir(guild, e.id, c.raid.punicao, `${motivo} (onda de entradas)`);
            if (r.ok) okN++; else falhaN++;
        }
        await logar(guild, 'Anti-Raid: RAID DETECTADO', [
            `**Entradas:** ${lista.length} em ate ${c.raid.segundos}s (limite ${c.raid.entradas})`,
            `**Punicao:** ${descPun(c.raid.punicao)} - ${okN} aplicada(s), ${falhaN} falha(s)`,
            `**Modo raid:** ativo por ${c.raid.duracao} min (quem entrar sera punido igual)`,
        ]);
    } catch (e) { console.error('[Protecoes] onMemberAdd:', e && e.message); }
}

/* ------------------------------------------------------------------ anti-nuke */
// Cada regra (REGRAS) tem o seu limite: "mais de X acoes em Y segundos" -> pune o executor e desfaz o que ele criou.
// Fonte dos dados: evento guildAuditLogEntryCreate (tempo real, sem consultar a auditoria a cada acao).
const janelasNuke = new Map();    // "gid:uid:regra" -> [timestamps]
const criacoesNuke = new Map();   // "gid:uid" -> [{ tipo, id, t }]  (para desfazer)
const punidosNuke = new Map();    // "gid:uid" -> { t, ok }
const imuneCache = new Map();     // "gid:uid" -> { v, t }

async function imuneNuke(guild, uid) {
    if (uid === guild.ownerId) return true;
    const k = `${guild.id}:${uid}`;
    const hit = imuneCache.get(k);
    if (hit && Date.now() - hit.t < 30_000) return hit.v;
    const member = guild.members.cache.get(uid) || await guild.members.fetch(uid).catch(() => null);
    const v = await ehImune(guild, member, uid);
    imuneCache.set(k, { v, t: Date.now() });
    return v;
}
const MOTIVO_DESFAZER = 'Protecoes: anti-nuke desfez o estrago';
const toBig = (v) => {
    try { if (v == null) return 0n; if (typeof v === 'bigint') return v; if (typeof v === 'object' && 'bitfield' in v) return BigInt(v.bitfield); return BigInt(v); } catch { return 0n; }
};
const mudancas = (entry) => (entry.changes || []).map((c) => ({ key: c.key, old: c.old }));
const velho = (x) => Object.fromEntries((x.dados || []).map((c) => [c.key, c.old]));

/** Apaga UM canal/cargo/webhook criado pelo atacante. Retorna true se apagou. Nunca lanca erro. */
async function removerCriacao(guild, x) {
    try {
        if (x.tipo === 'canal') {
            const ch = guild.channels.cache.get(x.id);
            if (ch && ch.deletable) { await ch.delete(MOTIVO_DESFAZER); return true; }
        } else if (x.tipo === 'webhook') {
            const wh = (await guild.fetchWebhooks()).get(x.id);
            if (wh) { await wh.delete(MOTIVO_DESFAZER); return true; }
        } else {
            const r = guild.roles.cache.get(x.id);
            if (r && !r.managed && r.editable) { await r.delete(MOTIVO_DESFAZER); return true; }
        }
    } catch (e) { console.error('[Protecoes] desfazer:', e && e.message); }
    return false;
}
/** Recria um cargo apagado (nome, cor, permissoes, destaque). Os membros que tinham o cargo nao voltam. */
async function recriarCargo(guild, x, mapa) {
    try {
        const d = velho(x);
        if (!d.name || guild.roles.cache.has(x.id)) return false;
        const r = await guild.roles.create({ name: d.name, color: d.color || 0, hoist: !!d.hoist, mentionable: !!d.mentionable, permissions: toBig(d.permissions), reason: MOTIVO_DESFAZER });
        mapa.set(x.id, r.id);
        return true;
    } catch (e) { console.error('[Protecoes] recriar cargo:', e && e.message); return false; }
}
/** Recria um canal/categoria apagado (nome, tipo, topico, categoria, permissoes). As mensagens nao voltam. */
async function recriarCanal(guild, x, mapa) {
    try {
        const d = velho(x);
        if (!d.name || d.type === undefined || guild.channels.cache.has(x.id)) return false;
        const opts = { name: d.name, type: d.type, reason: MOTIVO_DESFAZER };
        if (d.topic) opts.topic = d.topic;
        if (d.nsfw !== undefined) opts.nsfw = !!d.nsfw;
        if (d.bitrate) opts.bitrate = d.bitrate;
        if (d.user_limit) opts.userLimit = d.user_limit;
        if (d.rate_limit_per_user) opts.rateLimitPerUser = d.rate_limit_per_user;
        if (typeof d.position === 'number') opts.position = d.position;
        const pai = mapa.get(d.parent_id) || (d.parent_id && guild.channels.cache.has(d.parent_id) ? d.parent_id : null);
        if (pai) opts.parent = pai;
        if (Array.isArray(d.permission_overwrites)) {
            opts.permissionOverwrites = d.permission_overwrites
                .map((o) => ({ id: mapa.get(o.id) || o.id, type: o.type, allow: toBig(o.allow), deny: toBig(o.deny) }))
                .filter((o) => o.id === guild.id || guild.roles.cache.has(o.id) || guild.members.cache.has(o.id));
        }
        const c = await guild.channels.create(opts);
        mapa.set(x.id, c.id);
        return true;
    } catch (e) { console.error('[Protecoes] recriar canal:', e && e.message); return false; }
}
/** Volta o nome do canal, ou o nome/permissoes do cargo, para o valor de antes do atacante. */
async function reverterAlteracao(guild, x) {
    try {
        const d = velho(x);
        if (x.tipo === 'canal') {
            const ch = guild.channels.cache.get(x.id);
            if (!ch || d.name === undefined || ch.name === d.name || ch.manageable === false) return false;
            await ch.setName(d.name, MOTIVO_DESFAZER);
            return true;
        }
        const r = guild.roles.cache.get(x.id);
        if (!r || r.managed || !r.editable) return false;
        const patch = {};
        if (d.name !== undefined && r.name !== d.name) patch.name = d.name;
        if (d.permissions !== undefined) patch.permissions = toBig(d.permissions);
        if (!Object.keys(patch).length) return false;
        await r.edit({ ...patch, reason: MOTIVO_DESFAZER });
        return true;
    } catch (e) { console.error('[Protecoes] reverter:', e && e.message); return false; }
}
// id antigo -> id novo dos canais/cargos recriados (vale 10 min): um canal recriado depois acha a categoria que ja voltou
const mapasRestauro = new Map();
function mapaRestauro(gid) {
    let m = mapasRestauro.get(gid);
    if (!m) { m = new Map(); mapasRestauro.set(gid, m); const t = setTimeout(() => mapasRestauro.delete(gid), 600_000); if (t.unref) t.unref(); }
    return m;
}
async function desfazerUm(guild, x, mapa = mapaRestauro(guild.id)) {
    if (x.acao === 'apagado') return x.tipo === 'canal' ? recriarCanal(guild, x, mapa) : recriarCargo(guild, x, mapa);
    if (x.acao === 'alterado') return reverterAlteracao(guild, x);
    return removerCriacao(guild, x);
}
/** Desfaz tudo que o atacante fez desde `desde`: cargos recriados -> categorias -> canais -> criacoes apagadas -> nomes revertidos. */
async function desfazerEstragos(guild, uid, desde) {
    const k = `${guild.id}:${uid}`;
    const todas = criacoesNuke.get(k) || [];
    const alvo = todas.filter((x) => x.t >= desde);
    criacoesNuke.set(k, todas.filter((x) => x.t < desde));
    const ordem = (x) => (x.acao === 'apagado' ? (x.tipo === 'cargo' ? 0 : (velho(x).type === 4 ? 1 : 2)) : x.acao === 'alterado' ? 4 : 3);
    // alteracoes em ordem inversa: a mais antiga e a ultima a ser aplicada (o nome volta ao ORIGINAL)
    alvo.sort((a, b) => ordem(a) - ordem(b) || (ordem(a) === 4 ? b.t - a.t : a.t - b.t));
    const mapa = mapaRestauro(guild.id);
    const out = { removidos: 0, recriados: 0, revertidos: 0 };
    for (const x of alvo) {
        if (!(await desfazerUm(guild, x, mapa))) continue;
        if (x.acao === 'apagado') out.recriados++; else if (x.acao === 'alterado') out.revertidos++; else out.removidos++;
    }
    return out;
}

async function onAuditEntry(entry, guild) {
    try {
        if (!entry || !guild) return;
        const regra = REGRA_POR_ACAO.get(entry.action);
        if (!regra) return;
        // renomear canal / editar cargo: so conta quando mudou o que a regra vigia (nome, permissoes)
        if (regra.filtro && !(entry.changes || []).some((ch) => regra.filtro.includes(ch.key))) return;
        const c = cfg(guild.id);
        const n = c.nuke;
        if (!n.ativo) return;
        const r = n.regras[regra.k];
        if (!r || !r.ativo) return;
        const uid = entry.executorId || (entry.executor && entry.executor.id);
        if (!uid) return;
        const me = guild.members.me;
        if (me && uid === me.id) return;           // acoes do proprio bot (tickets, carrinhos, etc.) nunca contam
        if (uid === guild.ownerId) return;

        // conta na janela (prune de membros conta como varias expulsoes)
        const agora = Date.now();
        const peso = entry.action === AuditLogEvent.MemberPrune ? Math.min(100, Math.max(1, Number(entry.extra && entry.extra.removed) || 1)) : 1;
        const k = `${guild.id}:${uid}`;
        const kr = `${k}:${regra.k}`;
        const lista = (janelasNuke.get(kr) || []).filter((t) => agora - t <= r.segundos * 1000);
        for (let i = 0; i < peso; i++) lista.push(agora);
        janelasNuke.set(kr, lista);

        // guarda o que precisa para desfazer: criacoes (para apagar), apagados e alterados (valores ANTIGOS do registro de auditoria)
        let novo = null;
        const tipoAlvo = regra.criacao || regra.restaura || regra.reverte;
        if (tipoAlvo && entry.targetId) {
            novo = { regra: regra.k, tipo: tipoAlvo, acao: regra.criacao ? 'criado' : regra.restaura ? 'apagado' : 'alterado', id: entry.targetId, t: agora };
            if (!regra.criacao) novo.dados = mudancas(entry);
            const cr = criacoesNuke.get(k) || [];
            cr.push(novo);
            criacoesNuke.set(k, cr.slice(-100));
        }

        // atacante ja punido: nao pune de novo, mas desfaz na hora o que ele ainda conseguir fazer
        const pun = punidosNuke.get(k);
        if (pun && agora - pun.t < (pun.ok ? 60_000 : 5_000)) {
            if (n.desfazer && novo) {
                await desfazerUm(guild, novo);
                criacoesNuke.set(k, (criacoesNuke.get(k) || []).filter((x) => x !== novo));
            }
            return;
        }
        if (lista.length <= r.limite) return;      // dentro do permitido

        punidosNuke.set(k, { t: agora, ok: false });   // reserva sincrona: evita punir duas vezes em eventos simultaneos
        if (await imuneNuke(guild, uid)) { punidosNuke.delete(k); return; }

        const motivo = `Protecoes: anti-nuke (${regra.nome} em massa)`;
        const res2 = await punir(guild, uid, n.punicao, motivo, { fallback: true });
        punidosNuke.set(k, { t: Date.now(), ok: res2.ok });
        for (const rg of REGRAS) janelasNuke.delete(`${k}:${rg.k}`);

        // desfaz TUDO que ele fez nos ultimos instantes (qualquer regra), nao so a que disparou
        let rs = null;
        if (n.desfazer) rs = await desfazerEstragos(guild, uid, agora - Math.max(60_000, (r.segundos + 5) * 1000));

        const ex = entry.executor;
        await logar(guild, 'Anti-Nuke: acao em massa detectada', [
            `**Executor:** <@${uid}>${ex && ex.username ? ` (${ex.username})` : ''}${ex && ex.bot ? ' - bot' : ''}`,
            `**Regra:** ${regra.nome} - ${lista.length} em ate ${r.segundos}s (maximo ${r.limite})`,
            `**Punicao:** ${descPun(n.punicao)} - ${res2.texto}`,
            ...(rs ? [`**Desfeito:** ${rs.removidos} criacao(oes) apagada(s), ${rs.recriados} canal(is)/cargo(s) recriado(s), ${rs.revertidos} nome(s)/permissao(oes) revertido(s)`] : ['**Desfazer estragos:** desligado (nada foi revertido)']),
            ...(res2.ok ? [] : ['**ATENCAO:** a punicao falhou. Suba o cargo do bot acima do cargo do atacante e confira as permissoes.']),
        ]);
    } catch (e) { console.error('[Protecoes] nuke:', e && e.message); }
}
// Eventos antigos (canal/cargo/saida): a deteccao agora vem toda do registro de auditoria em tempo real (onAuditEntry).
const inerte = () => {};
const onChannelCreate = inerte;
const onRoleCreate = inerte;
const onRoleDelete = inerte;
const onMemberRemove = inerte;
async function onChannelDelete(ch) {
    try {
        if (!ch.guild) return;
        const c = cfg(ch.guild.id);
        // canal armadilha apagado: esquece o canal (as outras deteccoes do Anti-Selfbot continuam funcionando)
        if (c.selfbot.canal && ch.id === c.selfbot.canal) { c.selfbot.canal = null; c.selfbot.msg = null; salvar(ch.guild.id); }
    } catch (e) { console.error('[Protecoes] channelDelete:', e && e.message); }
}

// Limpeza periodica da memoria (nada fica acumulado para sempre).
const faxina = setInterval(() => {
    const agora = Date.now();
    for (const [k, l] of recentes) { const nl = l.filter((m) => agora - m.t <= RETENCAO_MS); if (nl.length) recentes.set(k, nl); else recentes.delete(k); }
    for (const [k, t] of cooldownMsg) if (agora - t > 60_000) cooldownMsg.delete(k);
    for (const [k, l] of janelasNuke) { const nl = l.filter((t) => agora - t <= 300_000); if (nl.length) janelasNuke.set(k, nl); else janelasNuke.delete(k); }
    for (const [k, l] of criacoesNuke) { const nl = l.filter((x) => agora - x.t <= 300_000); if (nl.length) criacoesNuke.set(k, nl); else criacoesNuke.delete(k); }
    for (const [k, v] of punidosNuke) if (agora - v.t > 300_000) punidosNuke.delete(k);
    for (const [k, v] of imuneCache) if (agora - v.t > 60_000) imuneCache.delete(k);
}, 60_000);
if (faxina.unref) faxina.unref();

/* ------------------------------------------------------------------ painel: telas */
function view({ crumb = '', title, body = '', notice = '', rows = [] }) {
    const parts = [texto(`-# Painel > Protecoes${crumb ? ` > ${crumb}` : ''}`), SEP, texto(`### ${title}${body ? `\n${body}` : ''}`)];
    if (notice) parts.push(SEP, texto(notice));
    return res.main(...parts).with({ components: rows.slice(0, 5), flags: [64], allowedMentions: { parse: [] } });
}
const PERMS_BOT = [
    [PermissionFlagsBits.ModerateMembers, 'Silenciar membros'], [PermissionFlagsBits.KickMembers, 'Expulsar membros'],
    [PermissionFlagsBits.BanMembers, 'Banir membros'], [PermissionFlagsBits.ManageMessages, 'Gerenciar mensagens'],
    [PermissionFlagsBits.ManageChannels, 'Gerenciar canais'], [PermissionFlagsBits.ViewAuditLog, 'Ver registro de auditoria'],
    [PermissionFlagsBits.ManageRoles, 'Gerenciar cargos'], [PermissionFlagsBits.ManageWebhooks, 'Gerenciar webhooks'],
];
const permsFaltando = (guild) => PERMS_BOT.filter(([f]) => !guild.members.me.permissions.has(f)).map(([, n]) => n);

function resumoModulo(guild, k) {
    const c = cfg(guild.id); const m = c[k];
    const base = `${estado(m.ativo)} **${MODULOS[k].nome}**`;
    if (k === 'antilink') return `${base} - ${[m.convites ? 'convites' : '', m.links ? 'links' : ''].filter(Boolean).join(' + ') || 'nada bloqueado'} - ${m.canais.length} canal(is) liberado(s) - ${descPun(m.punicao)}`;
    if (k === 'selfbot') return `${base} - ${m.canal ? `<#${m.canal}>` : 'sem canal armadilha'} - repetidas: ${m.dupAtivo ? `${m.dupCanais} canais em ${m.dupSegundos}s` : 'desligado'} - ${descPun(m.punicao)}`;
    if (k === 'flood') return `${base} - ${m.msgs} msgs em ${m.segundos}s - ${descPun(m.punicao)}`;
    if (k === 'raid') return `${base} - ${m.entradas} entradas em ${m.segundos}s${raidAtivo(guild.id) ? ' - **MODO RAID ATIVO**' : ''} - ${descPun(m.punicao)}`;
    return `${base} - ${REGRAS.filter((r) => m.regras[r.k].ativo).length}/${REGRAS.length} regras - ${descPun(m.punicao)}`;
}
function homeView(guild, notice = '') {
    const c = cfg(guild.id);
    const falta = permsFaltando(guild);
    const linhas = ['selfbot', 'antilink', 'flood', 'raid', 'nuke'].map((k) => `${E(...MODULOS[k].ico)} ${resumoModulo(guild, k)}`);
    linhas.push(`${E(...ICO.log)} **Logs:** ${c.log ? `<#${c.log}>` : 'nao definido'} - **Imunes:** ${c.imunes.usuarios.length} usuario(s), ${c.imunes.cargos.length} cargo(s)`);
    if (falta.length) linhas.push(`${E(...ICO.aviso)} **Faltam permissoes ao bot:** ${falta.join(', ')}`);
    try {
        const topo = guild.members.me.roles.highest.position;
        const acima = guild.roles.cache.filter((r) => !r.managed && r.id !== guild.id && r.position > topo).size;
        if (acima > 0) linhas.push(`${E(...ICO.aviso)} **${acima} cargo(s) estao acima do cargo do bot:** quem tem esses cargos nao pode ser punido. Arraste o cargo do bot para o topo da lista de cargos.`);
    } catch { /* sem dados de cargos */ }
    return view({
        title: `${E(...ICO.escudo)} Protecoes do servidor`,
        body: `Escolha um modulo para ativar e configurar. Donos do bot, dono do servidor e imunes nunca sao punidos.\n\n${linhas.join('\n')}`,
        notice,
        rows: [
            row(new StringSelectMenuBuilder().setCustomId('prot:p:mod').setPlaceholder('Selecione uma proteção para configurar').addOptions(
                { label: 'Anti-Selfbot', description: 'Detecte selfbots e mensagens repetidas', value: 'selfbot', emoji: emojiObj(E(...ICO.selfbot)) },
                { label: 'Anti-Link', description: 'Bloqueie convites e links', value: 'antilink', emoji: emojiObj(E(...ICO.link)) },
                { label: 'Anti-Flood', description: 'Controle spam e excesso de mensagens', value: 'flood', emoji: emojiObj(E(...ICO.flood)) },
                { label: 'Anti-Raid', description: 'Proteja contra entradas em massa', value: 'raid', emoji: emojiObj(E(...ICO.raid)) },
                { label: 'Anti-Nuke', description: 'Detecte e reverta ações destrutivas', value: 'nuke', emoji: emojiObj(E(...ICO.nuke)) },
                { label: 'Logs e imunes', description: 'Configure canal de logs e membros imunes', value: 'geral', emoji: emojiObj(E('_settings_emoji')) },
            )),
            row(btn('voltar00', 'Voltar', ButtonStyle.Secondary, '_back_emoji')),
        ],
    });
}

function selectPunicao(k, atual) {
    const opts = PUNICOES.filter((p) => p.v !== 'apagar' || k === 'antilink').map((p) => {
        const o = { label: p.label, description: p.desc, value: p.v, default: p.v === punKey(atual) };
        const e = emojiObj(E(...p.ico)); if (e) o.emoji = e; else o.emoji = eAuto("_ban_emoji");
        return o;
    });
    return row(new StringSelectMenuBuilder().setCustomId(`prot:p:pun:${k}`).setPlaceholder('Punicao aplicada').addOptions(opts));
}
const botaoToggle = (k, on) => btn(`prot:p:tog:${k}`, on ? 'Desativar' : 'Ativar', on ? ButtonStyle.Danger : ButtonStyle.Success, on ? 'desligado' : 'ligado');
const botaoVoltar = () => btn('prot:p:home', 'Voltar', ButtonStyle.Secondary, '_back_emoji');

async function modView(guild, k, notice = '') {
    const c = cfg(guild.id); const m = c[k];
    const crumb = MODULOS[k].nome;
    const title = `${E(...MODULOS[k].ico)} ${MODULOS[k].nome} - ${estado(m.ativo)}`;
    if (k === 'selfbot') {
        const canal = await canalArmadilha(guild);
        if (m.canal && !canal) { m.canal = null; m.msg = null; salvar(guild.id); }
        const extra = canal
            ? [btn('prot:p:sb_aviso', 'Reenviar aviso', ButtonStyle.Secondary, '_change_emoji'), btn('prot:p:sb_remover', 'Remover canal', ButtonStyle.Danger, '_trash_emoji')]
            : [btn('prot:p:sb_criar', 'Criar canal armadilha', ButtonStyle.Primary, '_add_emoji')];
        return view({
            crumb, title, notice,
            body: `Dois detectores contra selfbots e spam em massa:\n` +
                `**1. Canal armadilha:** fica no topo da lista. Selfbots que mandam mensagem em todos os canais caem nele: a mensagem e apagada, o resto do que ele mandou tambem, e o autor recebe a punicao.\n` +
                `**2. Mensagem repetida:** o mesmo texto (ou anexo) em ${m.dupCanais} canais diferentes em ${m.dupSegundos}s e apagado e punido. Quem tem Administrador ou Gerenciar Mensagens nao entra nessa.\n` +
                `**3. Mencao em massa:** ${m.massMencao ? `${m.mencoes}+ usuarios/cargos marcados numa so mensagem` : 'desligado'}.\n` +
                `Quem for **imune** (dono, dono do bot, lista de imunes) tem a mensagem apagada na armadilha, mas nao e punido.\n\n` +
                `${E(...ICO.log)} **Canal:** ${canal ? `<#${canal.id}>` : 'ainda nao criado (opcional)'}\n` +
                `${E(...ICO.selfbot)} **Mensagem repetida:** ${m.dupAtivo ? `${estado(true)} - ${m.dupCanais} canais em ${m.dupSegundos}s` : estado(false)}\n${E(...ICO.aviso)} **Punicao:** ${descPun(m.punicao)}`,
            rows: [
                row(botaoToggle('selfbot', m.ativo), ...extra),
                selectPunicao('selfbot', m.punicao),
                row(btn('prot:p:sb_dup', m.dupAtivo ? 'Repetidas: desativar' : 'Repetidas: ativar', m.dupAtivo ? ButtonStyle.Danger : ButtonStyle.Success, m.dupAtivo ? 'desligado' : 'ligado'),
                    btn('prot:p:sb_men', m.massMencao ? 'Mencoes: desativar' : 'Mencoes: ativar', m.massMencao ? ButtonStyle.Danger : ButtonStyle.Success, m.massMencao ? 'desligado' : 'ligado'),
                    btn('prot:p:cfg:selfbot', 'Ajustar limites', ButtonStyle.Secondary, '_lapis_emoji'), botaoVoltar()),
            ],
        });
    }
    if (k === 'antilink') {
        const doms = m.dominios.length ? m.dominios.map((d) => `\`${d}\``).join(' ') : 'nenhum extra';
        const livres = m.canais.length ? m.canais.map((x) => `<#${x}>`).join(' ') : 'nenhum';
        return view({
            crumb, title, notice,
            body: `Apaga mensagens com convites de Discord e/ou links. Quem tem Administrador ou Gerenciar Mensagens, imunes e canais liberados nao sao afetados. Gifs (Tenor/Giphy) e anexos do Discord sao sempre permitidos.\n\n` +
                `${E(...ICO.link)} **Convites de Discord:** ${m.convites ? estado(true) : estado(false)}\n${E(...ICO.link)} **Outros links:** ${m.links ? estado(true) : estado(false)}\n` +
                `${E('_messages_emoji')} **Aviso no canal:** ${m.aviso ? 'ligado' : 'desligado'}\n${E('_search_emoji')} **Dominios liberados:** ${doms}\n${E(...ICO.log)} **Canais/categorias liberados:** ${livres}\n${E(...ICO.aviso)} **Acao:** ${descPun(m.punicao)}`,
            rows: [
                row(botaoToggle('antilink', m.ativo), btn('prot:p:al_conv', m.convites ? 'Convites: on' : 'Convites: off', m.convites ? ButtonStyle.Success : ButtonStyle.Secondary, '_link_emoji'),
                    btn('prot:p:al_links', m.links ? 'Links: on' : 'Links: off', m.links ? ButtonStyle.Success : ButtonStyle.Secondary, '_link_emoji'),
                    btn('prot:p:al_aviso', m.aviso ? 'Aviso: on' : 'Aviso: off', m.aviso ? ButtonStyle.Success : ButtonStyle.Secondary, '_messages_emoji')),
                selectPunicao('antilink', m.punicao),
                row(new ChannelSelectMenuBuilder().setCustomId('prot:p:al_canais').setPlaceholder('Canais/categorias onde links sao liberados').setMinValues(0).setMaxValues(25)
                    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildCategory)),
                row(btn('prot:p:al_dom', 'Dominios liberados', ButtonStyle.Secondary, '_lapis_emoji'), botaoVoltar()),
            ],
        });
    }
    if (k === 'flood') {
        return view({
            crumb, title, notice,
            body: `Apaga o spam e pune quem mandar mensagens demais em pouco tempo. Quem tem Administrador ou Gerenciar Mensagens nao e punido.\n\n` +
                `${E(...ICO.flood)} **Limite:** ${m.msgs} mensagens em ${m.segundos} segundos\n${E(...ICO.aviso)} **Punicao:** ${descPun(m.punicao)}`,
            rows: [row(botaoToggle('flood', m.ativo), btn('prot:p:cfg:flood', 'Ajustar limites', ButtonStyle.Secondary, '_lapis_emoji')), selectPunicao('flood', m.punicao), row(botaoVoltar())],
        });
    }
    if (k === 'raid') {
        const extra = raidAtivo(guild.id) ? [btn('prot:p:raid_fim', 'Encerrar modo raid', ButtonStyle.Danger, 'negative')] : [];
        return view({
            crumb, title, notice,
            body: `Se muita gente entrar em pouco tempo, o bot entra em **modo raid**: pune quem entrou na onda e quem entrar enquanto durar.\n\n` +
                `${E(...ICO.raid)} **Limite:** ${m.entradas} entradas em ${m.segundos} segundos\n${E('clock_emoji')} **Modo raid dura:** ${m.duracao} min${raidAtivo(guild.id) ? ' - **ATIVO AGORA**' : ''}\n` +
                `${E('_search_emoji')} **Conta minima:** ${m.idadeMinDias > 0 ? `${m.idadeMinDias} dia(s)` : 'desligado'}\n${E(...ICO.aviso)} **Punicao:** ${descPun(m.punicao)}`,
            rows: [row(botaoToggle('raid', m.ativo), btn('prot:p:cfg:raid', 'Ajustar limites', ButtonStyle.Secondary, '_lapis_emoji'), ...extra), selectPunicao('raid', m.punicao), row(botaoVoltar())],
        });
    }
    const linhasRegras = REGRAS.map((r) => { const x = m.regras[r.k]; return `${x.ativo ? E('ligado') : E('desligado')} **${r.nome}:** maximo ${x.limite} em ${x.segundos}s`; }).join('\n');
    const opts = REGRAS.map((r) => { const x = m.regras[r.k]; return { label: r.nome, description: cut(`${x.ativo ? 'Ativa' : 'Desligada'} - maximo ${x.limite} em ${x.segundos}s`, 100), value: r.k }; });
    return view({
        crumb, title, notice,
        body: `Cada regra tem o seu limite: quem passar do **maximo** de acoes na janela de tempo e punido na hora (le o registro de auditoria em tempo real). ` +
            `Nem administradores escapam; so o dono do servidor, donos do bot, imunes e o proprio bot.\n\n${linhasRegras}\n\n` +
            `${E(...ICO.aviso)} **Punicao:** ${descPun(m.punicao)}\n${E('_trash_emoji')} **Desfazer estragos do atacante:** ${m.desfazer ? 'ligado - apaga o que ele criou, recria canais/cargos apagados e volta nomes/permissoes' : 'desligado'}`,
        rows: [
            row(botaoToggle('nuke', m.ativo), btn('prot:p:desf', m.desfazer ? 'Desfazer estragos: ligado' : 'Desfazer estragos: desligado', m.desfazer ? ButtonStyle.Success : ButtonStyle.Secondary, '_trash_emoji')),
            selectPunicao('nuke', m.punicao),
            row(new StringSelectMenuBuilder().setCustomId('prot:p:regra').setPlaceholder('Ajustar uma regra (limite, tempo, ligar/desligar)').addOptions(opts)),
            row(botaoVoltar()),
        ],
    });
}
function regraView(guild, key, notice = '') {
    const r = REGRAS.find((x) => x.k === key);
    const x = cfg(guild.id).nuke.regras[key];
    return view({
        crumb: `Anti-Nuke > ${r.nome}`, title: `${E(...ICO.nuke)} Regra: ${r.nome} - ${estado(x.ativo)}`, notice,
        body: `Quem **${r.verbo}** mais de **${x.limite}** vez(es) em **${x.segundos} segundos** recebe: **${descPun(cfg(guild.id).nuke.punicao)}**.\n\n` +
            `${E('_search_emoji')} **Maximo permitido:** ${x.limite}\n${E('clock_emoji')} **Janela de tempo:** ${x.segundos}s` +
            (r.criacao || r.restaura || r.reverte ? `\n${E('_trash_emoji')} **Ao disparar:** ${cfg(guild.id).nuke.desfazer
                ? (r.criacao ? `os ${{ canal: 'canais', cargo: 'cargos', webhook: 'webhooks' }[r.criacao]} que ele criou sao apagados`
                    : r.restaura ? `os ${r.restaura === 'canal' ? 'canais' : 'cargos'} que ele apagou sao recriados (mensagens${r.restaura === 'cargo' ? ' e membros dos cargos' : ''} nao voltam)`
                        : `${r.reverte === 'canal' ? 'o nome dos canais volta' : 'o nome e as permissoes dos cargos voltam'} ao valor de antes`)
                : 'nada e desfeito (desfazer desligado)'}` : ''),
        rows: [
            row(btn(`prot:p:rtog:${key}`, x.ativo ? 'Desativar regra' : 'Ativar regra', x.ativo ? ButtonStyle.Danger : ButtonStyle.Success, x.ativo ? 'desligado' : 'ligado'),
                btn(`prot:p:rcfg:${key}`, 'Ajustar limite', ButtonStyle.Secondary, '_lapis_emoji')),
            row(btn('prot:p:mod:nuke', 'Voltar', ButtonStyle.Secondary, '_back_emoji')),
        ],
    });
}

function geralView(guild, notice = '') {
    const c = cfg(guild.id);
    const us = c.imunes.usuarios.length ? c.imunes.usuarios.map((u) => `<@${u}>`).join(' ') : 'nenhum';
    const rs = c.imunes.cargos.length ? c.imunes.cargos.map((r) => `<@&${r}>`).join(' ') : 'nenhum';
    return view({
        crumb: 'Logs e imunes', title: `${E('_settings_emoji')} Logs e imunes`, notice,
        body: `Os avisos das protecoes vao para o canal de logs. Imunes nunca sao punidos (a selecao abaixo **substitui** a lista).\n\n` +
            `${E(...ICO.log)} **Canal de logs:** ${c.log ? `<#${c.log}>` : 'nao definido'}\n${E('_people_emoji')} **Usuarios imunes:** ${us}\n${E('permissions_emoji', '_staff_emoji')} **Cargos imunes:** ${rs}`,
        rows: [
            row(new ChannelSelectMenuBuilder().setCustomId('prot:p:log').setPlaceholder('Canal de logs').setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
            row(new UserSelectMenuBuilder().setCustomId('prot:p:imu_u').setPlaceholder('Usuarios imunes').setMinValues(0).setMaxValues(25)),
            row(new RoleSelectMenuBuilder().setCustomId('prot:p:imu_r').setPlaceholder('Cargos imunes').setMinValues(0).setMaxValues(25)),
            row(botaoVoltar(), ...(c.log ? [btn('prot:p:log_limpar', 'Remover logs', ButtonStyle.Danger, '_trash_emoji')] : [])),
        ],
    });
}

/* ------------------------------------------------------------------ formularios */
const campo = (id, label, valor, placeholder) => new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(cut(label, 45)).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(4)
        .setValue(String(valor)).setPlaceholder(cut(placeholder, 100)));
const LIMITES = {
    flood: [['msgs', 'Mensagens (3 a 30)', 3, 30], ['segundos', 'Em quantos segundos (2 a 60)', 2, 60]],
    raid: [['entradas', 'Entradas (3 a 50)', 3, 50], ['segundos', 'Em quantos segundos (5 a 300)', 5, 300], ['duracao', 'Duracao do modo raid, min (1 a 120)', 1, 120], ['idadeMinDias', 'Idade minima da conta, dias (0 = off)', 0, 365]],
    selfbot: [['dupCanais', 'Canais diferentes (2 a 10)', 2, 10], ['dupSegundos', 'Em quantos segundos (5 a 120)', 5, 120], ['mencoes', 'Mencoes p/ punir (3 a 30)', 3, 30]],
};
const LIMITES_REGRA = [['limite', 'Maximo permitido (1 a 50)', 1, 50], ['segundos', 'Janela em segundos (3 a 300)', 3, 300]];
function modalRegra(guild, key) {
    const r = REGRAS.find((x) => x.k === key);
    const x = cfg(guild.id).nuke.regras[key];
    const md = new ModalBuilder().setCustomId(`prot:m:r:${key}`).setTitle(cut(`Regra - ${r.nome}`, 45));
    md.addComponents(...LIMITES_REGRA.map(([id, label, min, max]) => campo(id, label, x[id], `${min} a ${max}`)));
    return md;
}
function modalDominios(guild) {
    const md = new ModalBuilder().setCustomId('prot:m:al').setTitle('Anti-Link: dominios liberados');
    md.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('dominios').setLabel('Dominios (separe por virgula ou linha)')
        .setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1000).setValue(cut(cfg(guild.id).antilink.dominios.join(', '), 1000)).setPlaceholder('youtube.com, github.com')));
    return md;
}
function modalLimites(guild, k) {
    const m = cfg(guild.id)[k];
    const md = new ModalBuilder().setCustomId(`prot:m:${k}`).setTitle(cut(`Limites - ${MODULOS[k].nome}`, 45));
    md.addComponents(...LIMITES[k].map(([id, label, min, max]) => campo(id, label, m[id], `${min} a ${max}`)));
    return md;
}

/* ------------------------------------------------------------------ roteamento do painel */
async function onButton(i, parts) {
    const a = parts[2]; const guild = i.guild; const c = cfg(guild.id);
    if (a === 'cfg') return i.showModal(modalLimites(guild, parts[3]));
    if (a === 'al_dom') return i.showModal(modalDominios(guild));
    if (a === 'rcfg') { if (!REGRAS.some((x) => x.k === parts[3])) return; return i.showModal(modalRegra(guild, parts[3])); }
    await i.deferUpdate().catch(() => {});
    if (a === 'home') return i.editReply(homeView(guild));
    if (a === 'geral') return i.editReply(geralView(guild));
    if (a === 'mod') return i.editReply(await modView(guild, parts[3]));
    if (a === 'log_limpar') { c.log = null; salvar(guild.id); return i.editReply(geralView(guild, ok('Canal de logs removido.'))); }
    if (a === 'raid_fim') { encerrarRaid(guild, 'Encerrado manualmente pelo painel.'); return i.editReply(await modView(guild, 'raid', ok('Modo raid encerrado.'))); }

    if (a === 'tog') {
        const k = parts[3]; const m = c[k];
        if (!m.ativo) {
            const me = guild.members.me;
            if (k === 'selfbot' && !me.permissions.has(PermissionFlagsBits.ManageMessages)) return i.editReply(await modView(guild, k, nok('O bot precisa da permissao **Gerenciar mensagens** para apagar as mensagens do selfbot.')));
            if (k === 'nuke' && !me.permissions.has(PermissionFlagsBits.ViewAuditLog)) return i.editReply(await modView(guild, k, nok('O bot precisa da permissao **Ver registro de auditoria** para o Anti-Nuke funcionar.')));
            if (k === 'antilink' && !me.permissions.has(PermissionFlagsBits.ManageMessages)) return i.editReply(await modView(guild, k, nok('O bot precisa da permissao **Gerenciar mensagens** para apagar os links.')));
            if (k === 'flood' && !me.permissions.has(PermissionFlagsBits.ManageMessages)) return i.editReply(await modView(guild, k, nok('O bot precisa da permissao **Gerenciar mensagens** para apagar o spam.')));
        }
        m.ativo = !m.ativo; salvar(guild.id);
        return i.editReply(await modView(guild, k, ok(`${MODULOS[k].nome} ${m.ativo ? 'ativado' : 'desativado'}.`)));
    }
    if (a === 'sb_dup') { c.selfbot.dupAtivo = !c.selfbot.dupAtivo; salvar(guild.id); return i.editReply(await modView(guild, 'selfbot', ok(`Deteccao de mensagem repetida ${c.selfbot.dupAtivo ? 'ativada' : 'desativada'}.`))); }
    if (a === 'sb_men') { c.selfbot.massMencao = !c.selfbot.massMencao; salvar(guild.id); return i.editReply(await modView(guild, 'selfbot', ok(`Deteccao de mencao em massa ${c.selfbot.massMencao ? 'ativada' : 'desativada'}.`))); }
    if (a === 'al_conv' || a === 'al_links' || a === 'al_aviso') {
        const campoAl = { al_conv: 'convites', al_links: 'links', al_aviso: 'aviso' }[a];
        c.antilink[campoAl] = !c.antilink[campoAl]; salvar(guild.id);
        return i.editReply(await modView(guild, 'antilink', ok('Anti-Link atualizado.')));
    }
    if (a === 'desf') { c.nuke.desfazer = !c.nuke.desfazer; salvar(guild.id); return i.editReply(await modView(guild, 'nuke', ok(`Desfazer estragos ${c.nuke.desfazer ? 'ligado' : 'desligado'}.`))); }
    if (a === 'rtog') {
        const key = parts[3]; const x = c.nuke.regras[key];
        if (!x) return i.editReply(await modView(guild, 'nuke', nok('Regra invalida.')));
        x.ativo = !x.ativo; salvar(guild.id);
        return i.editReply(regraView(guild, key, ok(`Regra ${x.ativo ? 'ativada' : 'desativada'}.`)));
    }
    if (a === 'sb_criar') {
        try { await criarArmadilha(guild); } catch (e) {
            console.error('[Protecoes] criar armadilha:', e && e.message);
            return i.editReply(await modView(guild, 'selfbot', nok('Nao consegui criar o canal. Confira se o bot tem **Gerenciar canais**.')));
        }
        return i.editReply(await modView(guild, 'selfbot', ok('Canal armadilha criado. Agora e so ativar o modulo.')));
    }
    if (a === 'sb_aviso') {
        const feito = await atualizarAviso(guild);
        return i.editReply(await modView(guild, 'selfbot', feito ? ok('Aviso atualizado no canal.') : nok('Nao consegui atualizar o aviso. Confira as permissoes do bot no canal.')));
    }
    if (a === 'sb_remover') {
        const canal = await canalArmadilha(guild);
        if (canal) await canal.delete('Protecoes: remover canal armadilha').catch(() => {});
        c.selfbot.canal = null; c.selfbot.msg = null; c.selfbot.ativo = false; salvar(guild.id);
        return i.editReply(await modView(guild, 'selfbot', ok('Canal armadilha removido e modulo desativado.')));
    }
}

async function onSelect(i, parts) {
    const a = parts[2]; const guild = i.guild; const c = cfg(guild.id);
    await i.deferUpdate().catch(() => {});
    if (a === 'mod') { const k = String(i.values[0] || ''); if (k === 'geral') return i.editReply(geralView(guild)); if (MODULOS[k]) return i.editReply(await modView(guild, k)); return i.editReply(homeView(guild, nok('Opção inválida.'))); }
    if (a === 'pun') {
        const k = parts[3]; const v = String(i.values[0] || '');
        const p = PUNICOES.find((x) => x.v === v);
        if (!c[k] || !p || (v === 'apagar' && k !== 'antilink')) return i.editReply(homeView(guild, nok('Punicao invalida.')));
        const [tipo, min] = v.split(':');
        c[k].punicao = { tipo, minutos: tipo === 'timeout' ? Number(min) : 0 }; salvar(guild.id);
        if (k === 'selfbot') await atualizarAviso(guild);   // o aviso do canal cita a punicao
        return i.editReply(await modView(guild, k, ok(`Punicao definida: ${descPun(c[k].punicao)}.`)));
    }
    if (a === 'al_canais') { c.antilink.canais = [...i.values]; salvar(guild.id); return i.editReply(await modView(guild, 'antilink', ok('Canais liberados atualizados.'))); }
    if (a === 'regra') {
        const key = String(i.values[0] || '');
        if (!REGRAS.some((x) => x.k === key)) return i.editReply(await modView(guild, 'nuke', nok('Regra invalida.')));
        return i.editReply(regraView(guild, key));
    }
    if (a === 'log') { c.log = i.values[0] || null; salvar(guild.id); return i.editReply(geralView(guild, ok('Canal de logs definido.'))); }
    if (a === 'imu_u') { c.imunes.usuarios = [...i.values]; salvar(guild.id); imuneCache.clear(); return i.editReply(geralView(guild, ok('Usuarios imunes atualizados.'))); }
    if (a === 'imu_r') { c.imunes.cargos = [...i.values]; salvar(guild.id); imuneCache.clear(); return i.editReply(geralView(guild, ok('Cargos imunes atualizados.'))); }
}

async function onModal(i, parts) {
    const k = parts[2]; const guild = i.guild; const c = cfg(guild.id);
    if (typeof i.isFromMessage === 'function' && i.isFromMessage()) await i.deferUpdate().catch(() => {}); else await i.deferReply({ flags: [64] }).catch(() => {});
    if (k === 'r') {
        const key = parts[3]; const x = c.nuke.regras[key];
        if (!x) return i.editReply(homeView(guild, nok('Formulario invalido.')));
        const novos = {};
        for (const [id, label, min, max] of LIMITES_REGRA) {
            const bruto = String(i.fields.getTextInputValue(id) ?? '').trim();
            const n = Number(bruto);
            if (!/^\d+$/.test(bruto) || n < min || n > max) return i.editReply(regraView(guild, key, nok(`"${label}" precisa ser um numero inteiro entre ${min} e ${max}.`)));
            novos[id] = n;
        }
        Object.assign(x, novos); salvar(guild.id);
        return i.editReply(regraView(guild, key, ok('Regra salva.')));
    }
    if (k === 'al') {
        const lista = String(i.fields.getTextInputValue('dominios') || '').toLowerCase().split(/[\s,;]+/).map((d) => hostDe(d)).filter(Boolean);
        const validos = [...new Set(lista.filter((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)))].slice(0, 25);
        c.antilink.dominios = validos; salvar(guild.id);
        const rejeitados = lista.length - validos.length;
        return i.editReply(await modView(guild, 'antilink', ok(`${validos.length} dominio(s) liberado(s).${rejeitados > 0 ? ` ${rejeitados} ignorado(s) por formato invalido ou repetido.` : ''}`)));
    }
    if (!LIMITES[k]) return i.editReply(homeView(guild, nok('Formulario invalido.')));
    const novos = {};
    for (const [id, label, min, max] of LIMITES[k]) {
        const bruto = String(i.fields.getTextInputValue(id) ?? '').trim();
        const n = Number(bruto);
        if (!/^\d+$/.test(bruto) || n < min || n > max) return i.editReply(await modView(guild, k, nok(`"${label}" precisa ser um numero inteiro entre ${min} e ${max}.`)));
        novos[id] = n;
    }
    Object.assign(c[k], novos); salvar(guild.id);
    return i.editReply(await modView(guild, k, ok('Limites salvos.')));
}

async function abrir(i) {
    await i.deferUpdate().catch(() => {});
    return i.editReply(homeView(i.guild));
}

async function handle(i, client) {
    try {
        if (!i.inGuild()) return;
        if (!(await ehDonoDoBot(client, i.user.id))) return await i.reply(aviso(`${E('negative')} Faltam permissoes.`));
        if (i.customId === 'painelprotecoes') return await abrir(i);
        const parts = String(i.customId).split(':');
        if (i.isModalSubmit()) return await onModal(i, parts);
        if (i.isButton()) return await onButton(i, parts);
        if (i.isStringSelectMenu() || i.isChannelSelectMenu() || i.isUserSelectMenu() || i.isRoleSelectMenu()) return await onSelect(i, parts);
    } catch (e) {
        console.error('[Protecoes] erro:', e && e.stack || e);
        try {
            const p = aviso(`${E('negative')} Algo deu errado. Tente novamente.`);
            if (i.deferred || i.replied) await i.editReply(p); else await i.reply(p);
        } catch { /* interacao expirou */ }
    }
}

module.exports = {
    handle, onMessage, onMemberAdd, onAuditEntry, onChannelDelete,
    // inertes (a deteccao agora vem do registro de auditoria em tempo real): mantidos so para os arquivos de evento antigos nao quebrarem
    onMemberRemove, onChannelCreate, onRoleCreate, onRoleDelete,
    _test: { cfg, punir, descPun, raidAtivo, modoRaid, entradas, janelasNuke, criacoesNuke, punidosNuke, imuneCache, recentes, cooldownMsg, db, cache, homeView, modView, regraView, geralView, criarArmadilha, atualizarAviso, E, REGRAS },
};
