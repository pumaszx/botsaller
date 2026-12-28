'use strict';
/**
 * Invite Tracker.  /panel > Acoes Automaticas > Invite Tracker  e  /invites
 *
 *  - Rastreia qual convite cada membro usou (convite comum, URL personalizada e convite de uso unico) e conta por pessoa.
 *  - Mensagem de entrada no canal escolhido (Componentes V2, embed ou texto puro), que pode sumir sozinha ou ficar.
 *  - Mensagem opcional na DM de quem entrou.
 *  - Botoes nas mensagens: link, resposta (so quem clicou ve), "Meus convites" e cargo.
 *  - Anti-fake (conta muito nova nao conta como convite valido), bonus manual, reset e ranking.
 *
 * Regras de interface: o painel usa so emojis do proprio bot. Nas mensagens que o admin personaliza (texto e botoes) vale
 * qualquer emoji: Unicode, <:nome:id>, <a:nome:id> ou so o ID do emoji.
 *
 * customIds (prefixo "invt:"):  invt:p:*  painel   invt:m:*  formularios   invt:b:<guild>:<botao>  botao de mensagem enviada
 *                               invt:pv:* previa   invt:l:*  lista de convidados   invt:r:*  ranking
 * A logica pura (contagem, descoberta do convite, emojis, variaveis) fica em Lib/InviteTrackerCore.js.
 */
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle,
    StringSelectMenuBuilder, ChannelSelectMenuBuilder, UserSelectMenuBuilder, ChannelType, PermissionFlagsBits,
    ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
    MediaGalleryBuilder, MediaGalleryItemBuilder, SectionBuilder, ThumbnailBuilder, EmbedBuilder, MessageFlags,
} = require('discord.js');
const { eAuto, eAutoBotao } = require("./EmojiAuto");
const { JsonDatabase } = require('wio.db');
const { EmojisHelper } = require('../DataBaseJson');
const { res } = require('../res');
const { getPermissions } = require('./PermissionsCache');
const { parseCor, parseUrl, dividirSeparador, checarCanal, TIPOS } = require('./MensagemBot');
const Core = require('../Lib/InviteTrackerCore');

const db = new JsonDatabase({ databasePath: './DataBaseJson/invitetracker.json' });

/* ------------------------------------------------------------------ limites */
const MAX_BOTOES = Core.MAX_BOTOES;
const MAX_BLOCOS = 8;           // blocos separados por (separator) em V2
const MAX_COMPONENTES = 40;     // limite do Discord por mensagem
const POR_PAGINA = 10;
const LIM = { content: 2000, embedDesc: 4000, v2Texto: 4000, titulo: 100, rodape: 200, label: 80, resposta: 1800 };

/* ------------------------------------------------------------------ banco */
const lerCfg = (gid) => Core.normalizarCfg(db.get(`cfg_${gid}`));
const salvarCfg = (gid, cfg) => db.set(`cfg_${gid}`, cfg);
const lerLivro = (gid) => db.get(`mem_${gid}`) || {};
const salvarLivro = (gid, livro) => db.set(`mem_${gid}`, livro);
const lerBonus = (gid) => db.get(`bon_${gid}`) || {};
const msgRef = (cfg, which) => (which === 'd' ? cfg.dm : cfg.msg);
const ehWhich = (w) => w === 'w' || w === 'd';

/* ------------------------------------------------------------------ emojis do bot (so para o painel) */
const E = (...names) => {
    for (const n of names) {
        let v = '';
        try { v = EmojisHelper.get(n) || ''; } catch { v = ''; }
        if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return '';
};
const emojiBot = (str) => {
    const m = /^<(a?):(\w{2,32}):(\d{17,20})>$/.exec(String(str || '').trim());
    return m ? { id: m[3], name: m[2], animated: !!m[1] } : undefined;
};
const icone = (b, ...names) => { const e = emojiBot(E(...names)); if (e) b.setEmoji(e); else b.setEmoji(eAutoBotao(b)); return b; };

/* ------------------------------------------------------------------ utilitarios de interface */
const cut = (s, n) => { const t = String(s == null ? '' : s); return t.length > n ? t.slice(0, n - 3) + '...' : t; };
const norm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const texto = (content) => ({ type: 10, content: cut(content, 3500) });
const SEP = { type: 14 };
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
const gerarId = () => Math.random().toString(36).slice(2, 8);
const aviso = (msg) => res.main(texto(msg)).with({ flags: [64], allowedMentions: { parse: [] } });
const ok = (msg) => `${E('checker', 'sucesso', 'ligado')} ${msg}`;
const nok = (msg) => `${E('negative', 'erro', 'desligado')} ${msg}`;
const erro = (msg) => aviso(nok(msg));
const ligado = (b) => (b ? `${E('ligado', 'checker')} Ligado` : `${E('desligado', 'negative')} Desligado`);

const btn = (id, label, style, ...icons) => icone(new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style), ...icons);
const campo = (id, label, style, o = {}) => {
    const t = new TextInputBuilder().setCustomId(id).setLabel(cut(label, 45)).setStyle(style).setRequired(o.required !== false);
    if (o.min) t.setMinLength(o.min);
    if (o.max) t.setMaxLength(o.max);
    if (o.placeholder) t.setPlaceholder(cut(o.placeholder, 100));
    if (o.value) t.setValue(cut(o.value, o.max || 4000));
    return new ActionRowBuilder().addComponents(t);
};
const opcao = (label, description, value, icons, extra = {}) => {
    const o = Object.assign({ label: cut(label, 100), description: cut(description, 100), value }, extra);
    const e = emojiBot(E(...(icons || [])));
    if (e) o.emoji = e;
    return o;
};

/* ------------------------------------------------------------------ tipos de botao das mensagens */
const BOTAO_TIPOS = {
    link: { nome: 'Botao de link', desc: 'Abre um site ou convite ao clicar', icone: ['links', '_rigth_emoji'] },
    resposta: { nome: 'Botao de resposta', desc: 'Responde so para quem clicar', icone: ['_messages_emoji', '_text_emoji'] },
    invites: { nome: 'Botao Meus convites', desc: 'Mostra os convites de quem clicar', icone: ['ranking', '_star_emoji', '_people_emoji'] },
    cargo: { nome: 'Botao de cargo', desc: 'Da ou tira um cargo de quem clicar', icone: ['_staff_emoji', '_people_emoji'] },
};
const ESTILOS = {
    azul: 'primary', primary: 'primary', blurple: 'primary',
    cinza: 'secondary', secondary: 'secondary', gray: 'secondary', grey: 'secondary',
    verde: 'success', success: 'success', green: 'success',
    vermelho: 'danger', danger: 'danger', red: 'danger',
};
const ESTILO_BS = { primary: ButtonStyle.Primary, secondary: ButtonStyle.Secondary, success: ButtonStyle.Success, danger: ButtonStyle.Danger };
const ESTILO_NOME = { primary: 'azul', secondary: 'cinza', success: 'verde', danger: 'vermelho' };
const tiposDisponiveis = (which) => Object.keys(BOTAO_TIPOS).filter((t) => !(which === 'd' && t === 'cargo'));

// Cargos com poder de moderacao/administracao nunca podem ser entregues por botao.
const PERMS_PERIGOSAS = [
    PermissionFlagsBits.Administrator, PermissionFlagsBits.ManageGuild, PermissionFlagsBits.ManageRoles,
    PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ManageWebhooks,
    PermissionFlagsBits.ManageNicknames, PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.KickMembers,
    PermissionFlagsBits.BanMembers, PermissionFlagsBits.MentionEveryone,
];

/* ------------------------------------------------------------------ dados de usuario/servidor para as variaveis */
function dadosUsuario(u) {
    if (!u) return null;
    return {
        id: u.id,
        username: u.username,
        nome: u.globalName || u.displayName || u.username,
        avatar: typeof u.displayAvatarURL === 'function' ? u.displayAvatarURL({ extension: 'png', size: 256 }) : '',
        criadoEm: u.createdTimestamp,
    };
}
function dadosGuild(g) {
    return {
        id: g.id,
        nome: g.name,
        icone: (typeof g.iconURL === 'function' && g.iconURL({ extension: 'png', size: 256 })) || '',
        membros: g.memberCount,
    };
}
/** Variaveis de exemplo (previa e validacao). */
function varsExemplo(guild, user, cru = false) {
    return Core.montarVars({
        membro: dadosUsuario(user), guild: dadosGuild(guild), convidador: dadosUsuario(user), origem: 'convite',
        convite: { codigo: 'abc123', usos: 7 }, stats: { validos: 12, entradas: 15, saiu: 2, fake: 1, bonus: 0 }, cru,
    });
}
const urlDe = (valor, vars) => { const u = parseUrl(Core.aplicarVars(valor, vars)); return u.ok && u.valor ? u.valor : null; };

/* ------------------------------------------------------------------ validacao e montagem da mensagem */
function botoesValidos(m, dm) {
    return m.botoes.filter((b) => !(dm && b.tipo === 'cargo') && (b.tipo !== 'link' || (parseUrl(b.url).ok && parseUrl(b.url).valor)));
}
function contarComponentesV2(m, blocos, vars, dm) {
    const botoes = botoesValidos(m, dm);
    let n = 1;                                              // container
    if (urlDe(m.banner, vars)) n += 2;                      // galeria + item
    n += blocos + Math.max(0, blocos - 1);                  // textos + separadores
    if (urlDe(m.thumb, vars)) n += 2;                       // secao + miniatura
    if (m.rodape) n += 2;                                   // separador + texto
    if (botoes.length) n += 1 + Math.ceil(botoes.length / 5) + botoes.length;
    return n;
}
/** Confere se a mensagem pode ser enviada. Retorna o texto do erro ou null. */
function validarMsg(m, vars, dm) {
    if (!String(m.texto || '').trim()) return 'Defina o texto da mensagem em **Conteudo**.';
    const t = Core.aplicarVars(m.texto, vars).trim();
    const titulo = Core.aplicarVars(m.titulo, vars).trim();
    const rodape = Core.aplicarVars(m.rodape, vars).trim();
    if (m.tipo === 'content') {
        const total = (titulo ? titulo.length + 4 : 0) + t.length + (rodape ? rodape.length + 4 : 0);
        if (total > LIM.content) return `O texto puro aceita no maximo ${LIM.content} caracteres contando titulo e rodape (com as variaveis preenchidas deu ${total}).`;
    } else if (m.tipo === 'embed') {
        if (t.length > LIM.embedDesc) return `A descricao do embed aceita no maximo ${LIM.embedDesc} caracteres (com as variaveis preenchidas deu ${t.length}).`;
    } else {
        const blocos = dividirSeparador(t);
        if (blocos.length === 0) return 'O texto so tem separadores. Escreva algum conteudo.';
        if (blocos.length > MAX_BLOCOS) return `Muitos blocos: no maximo ${MAX_BLOCOS} separados por (separator).`;
        const total = (titulo ? titulo.length + 4 : 0) + blocos.reduce((a, b) => a + b.length, 0) + (rodape ? rodape.length + 4 : 0);
        if (total > LIM.v2Texto) return `O texto dos Componentes V2 aceita no maximo ${LIM.v2Texto} caracteres no total (com as variaveis preenchidas deu ${total}).`;
        if (contarComponentesV2(m, blocos.length, vars, dm) > MAX_COMPONENTES) return 'Essa mensagem passa do limite de componentes do Discord. Tire um item (banner, miniatura, rodape, botoes ou blocos).';
    }
    return null;
}

function criarBotao(b, ctx) {
    const x = new ButtonBuilder().setLabel(cut(b.label, LIM.label));
    if (b.tipo === 'link') {
        const u = parseUrl(b.url);
        if (!u.ok || !u.valor) return null;
        x.setStyle(ButtonStyle.Link).setURL(u.valor);
    } else {
        x.setStyle(ESTILO_BS[b.estilo] || ButtonStyle.Secondary).setCustomId(ctx.preview ? `invt:pv:${b.id}` : `invt:b:${ctx.guildId}:${b.id}`);
    }
    const e = Core.emojiParaObjeto(b.emoji);
    if (e) x.setEmoji(e); else x.setEmoji(eAutoBotao(x));
    return x;
}
function linhasDeBotoes(m, ctx) {
    const lista = botoesValidos(m, ctx.dm).map((b) => criarBotao(b, ctx)).filter(Boolean);
    return chunk(lista, 5).map((g) => new ActionRowBuilder().addComponents(...g));
}

/**
 * Payload pronto para channel.send() / user.send() / followUp (previa).
 *  vars: variaveis com markdown escapado | varsCru: sem escape (so para o rodape do embed, que nao renderiza markdown)
 */
function montarPayload(m, vars, varsCru, ctx) {
    const allowedMentions = { parse: ['users', 'roles'] };     // nunca marca @everyone/@here
    const rows = linhasDeBotoes(m, ctx);
    const sub = (s) => Core.aplicarVars(s, vars);
    const titulo = sub(m.titulo).trim();
    const rodape = sub(m.rodape).trim();
    let t = sub(m.texto).trim();
    if (!t) t = 'Novo membro.';

    if (m.tipo === 'content') {
        let c = '';
        if (titulo) c += `## ${titulo}\n`;
        c += t;
        if (rodape) c += `\n-# ${rodape}`;
        return { content: cut(c, LIM.content), components: rows, allowedMentions };
    }

    const cor = parseCor(m.cor);
    const corVal = cor.ok && cor.valor !== null ? cor.valor : null;
    const banner = urlDe(m.banner, varsCru);
    const thumb = urlDe(m.thumb, varsCru);

    if (m.tipo === 'embed') {
        const e = new EmbedBuilder().setDescription(cut(t, 4096));
        if (titulo) e.setTitle(cut(titulo, 256));
        if (corVal !== null) e.setColor(corVal);
        if (banner) e.setImage(banner);
        if (thumb) e.setThumbnail(thumb);
        const rodapeCru = Core.aplicarVars(m.rodape, varsCru).trim();
        if (rodapeCru) e.setFooter({ text: cut(rodapeCru, 2048) });
        return { embeds: [e], components: rows, allowedMentions };
    }

    const c = new ContainerBuilder();
    if (corVal !== null) c.setAccentColor(corVal);
    if (banner) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(banner)));
    const pequeno = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
    // respeita o limite de texto total do Discord sem derrubar o envio
    let usado = (titulo ? titulo.length + 4 : 0) + (rodape ? rodape.length + 4 : 0);
    const blocos = [];
    for (const b of dividirSeparador(t).slice(0, MAX_BLOCOS)) {
        const livre = LIM.v2Texto - usado;
        if (livre <= 0) break;
        const x = b.length > livre ? b.slice(0, livre) : b;
        blocos.push(x);
        usado += x.length;
    }
    if (!blocos.length) blocos.push('Novo membro.');
    blocos.forEach((bloco, i) => {
        if (i > 0) c.addSeparatorComponents(pequeno());
        const conteudo = i === 0 && titulo ? `## ${titulo}\n${bloco}` : bloco;
        const td = new TextDisplayBuilder().setContent(conteudo);
        if (i === 0 && thumb) c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
        else c.addTextDisplayComponents(td);
    });
    if (rodape) {
        c.addSeparatorComponents(pequeno());
        c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${rodape}`));
    }
    if (rows.length) {
        c.addSeparatorComponents(new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small));
        c.addActionRowComponents(...rows);
    }
    return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions };
}

/* ------------------------------------------------------------------ rastreio de convites */
// Foto dos convites por servidor: { invites: { codigo: { uses, max, inviter, apagado? } }, vanity, vanityCodigo, pend }
const estados = new Map();
const filas = new Map();

/** Executa as entradas de um mesmo servidor uma por vez, na ordem em que chegaram. */
function emFila(gid, tarefa) {
    const anterior = filas.get(gid) || Promise.resolve();
    const atual = anterior.then(tarefa, tarefa);
    filas.set(gid, atual.catch(() => {}));
    return atual;
}

async function temPermissaoDeConvites(guild) {
    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
    return !!(me && me.permissions.has(PermissionFlagsBits.ManageGuild));
}

/** Le os convites (e os usos da URL personalizada) do servidor. Retorna null sem permissao ou em caso de erro. */
async function fotografar(guild) {
    if (!(await temPermissaoDeConvites(guild))) return null;
    let lista;
    try { lista = await guild.invites.fetch(); } catch { return null; }
    const invites = {};
    for (const inv of lista.values()) {
        invites[inv.code] = { uses: inv.uses || 0, max: inv.maxUses || 0, inviter: inv.inviter ? inv.inviter.id : null };
    }
    let vanity = null;
    let vanityCodigo = null;
    if (guild.vanityURLCode) {
        try { const v = await guild.fetchVanityData(); vanity = v.uses || 0; vanityCodigo = v.code || guild.vanityURLCode; } catch { /* sem vanity */ }
    }
    return { invites, vanity, vanityCodigo };
}

async function prepararGuild(guild) {
    const foto = await fotografar(guild);
    if (!foto) return false;
    estados.set(guild.id, Object.assign({ pend: [] }, foto));
    return true;
}

function aoCriarConvite(invite) {
    const gid = invite.guild && invite.guild.id;
    const e = gid && estados.get(gid);
    if (!e) return;
    e.invites[invite.code] = { uses: invite.uses || 0, max: invite.maxUses || 0, inviter: invite.inviter ? invite.inviter.id : null };
}

function aoApagarConvite(invite) {
    const gid = invite.guild && invite.guild.id;
    const e = gid && estados.get(gid);
    if (!e || !e.invites[invite.code]) return;
    // Nao apaga na hora: um convite de uso unico some quando e usado e o evento pode chegar antes da entrada do membro.
    e.invites[invite.code].apagado = Date.now();
    const t = setTimeout(() => {
        const atual = estados.get(gid);
        if (atual && atual.invites[invite.code] && atual.invites[invite.code].apagado) delete atual.invites[invite.code];
    }, 20000);
    if (t.unref) t.unref();
}

async function buscarUsuario(client, guild, id) {
    if (!id) return null;
    const m = guild.members.cache.get(id);
    if (m) return m.user;
    return client.users.cache.get(id) || await client.users.fetch(id).catch(() => null);
}

async function processarEntrada(member, cfg, client) {
    const guild = member.guild;
    const gid = guild.id;
    const estado = estados.get(gid) || null;
    const antes = estado ? { invites: estado.invites, vanity: estado.vanity } : null;
    const depois = await fotografar(guild);                       // unico await antes de gravar (sem corrida com saidas)

    const { resultado, pendentes } = Core.resolverEntrada(antes, depois, estado ? estado.pend : [], Date.now());
    if (depois) estados.set(gid, Object.assign({}, depois, { pend: pendentes }));
    else if (estado) estado.pend = pendentes;

    const agora = Date.now();
    const fake = !!(cfg.fake.ativo && (agora - member.user.createdTimestamp) < cfg.fake.dias * 86400000);
    const livro = lerLivro(gid);
    const reg = Core.registrarEntrada(livro[member.id], member.id, resultado, { agora, fake });
    if (reg.registro) { livro[member.id] = reg.registro; salvarLivro(gid, livro); }

    const convidadorId = reg.registro ? reg.registro.inv : null;
    const stats = convidadorId ? Core.estatisticasDe(livro, lerBonus(gid), convidadorId) : null;
    const convidadorUser = await buscarUsuario(client, guild, convidadorId);
    const convite = reg.registro && reg.registro.cod ? { codigo: reg.registro.cod, usos: resultado.usos } : null;
    const base = {
        membro: dadosUsuario(member.user), guild: dadosGuild(guild),
        convidador: convidadorUser ? dadosUsuario(convidadorUser) : (convidadorId ? { id: convidadorId, username: 'Desconhecido', nome: 'Desconhecido', avatar: '' } : null),
        origem: reg.origem, convite, stats, agora,
    };
    const vars = Core.montarVars(base);
    const varsCru = Core.montarVars(Object.assign({ cru: true }, base));

    // mensagem no canal
    if (cfg.msgAtiva && cfg.canal) {
        try {
            const canal = guild.channels.cache.get(cfg.canal) || await guild.channels.fetch(cfg.canal).catch(() => null);
            if (canal && !checarCanal(canal)) {
                const enviada = await canal.send(montarPayload(cfg.msg, vars, varsCru, { guildId: gid }));
                if (cfg.apagar > 0 && enviada) agendarApagar(client, canal.id, enviada.id, cfg.apagar);
            }
        } catch (e) { console.error('[InviteTracker] mensagem no canal:', e && e.message); }
    }
    // mensagem na DM (falha em silencio quando a pessoa bloqueou DMs)
    if (cfg.dm.ativa) {
        try { await member.send(montarPayload(cfg.dm, vars, varsCru, { guildId: gid, dm: true })); } catch { /* DM fechada */ }
    }
}

function aoEntrar(member, client) {
    const guild = member.guild;
    if (!guild || !member.user || member.user.bot) return Promise.resolve();
    const cfg = lerCfg(guild.id);
    if (!cfg.ativo) return Promise.resolve();
    return emFila(guild.id, async () => {
        try { await processarEntrada(member, cfg, client); } catch (e) { console.error('[InviteTracker] entrada:', e && e.stack || e); }
    });
}

function aoSair(member) {
    const gid = member.guild && member.guild.id;
    if (!gid) return;
    const livro = db.get(`mem_${gid}`);
    if (!livro || !livro[member.id]) return;
    livro[member.id].saiu = true;
    livro[member.id].ultima = Date.now();
    salvarLivro(gid, livro);
}

/** Depois de um tempo offline, marca como "saiu" quem nao esta mais no servidor (consulta so as pessoas do livro). */
async function reconciliar(client) {
    for (const guild of client.guilds.cache.values()) {
        if (!lerCfg(guild.id).ativo) continue;
        const livro = lerLivro(guild.id);
        const ativos = Object.keys(livro).filter((id) => !livro[id].saiu);
        if (!ativos.length || ativos.length > 20000) continue;
        let mudou = false;
        for (const grupo of chunk(ativos, 100)) {
            try {
                const achados = await guild.members.fetch({ user: grupo });
                if (achados.size === 0 && grupo.length > 20) continue;        // resposta suspeita: nao mexe
                for (const id of grupo) if (!achados.has(id)) { livro[id].saiu = true; mudou = true; }
            } catch { /* tenta de novo no proximo boot */ }
            await new Promise((r) => setTimeout(r, 1500));
        }
        if (mudou) {
            const atual = lerLivro(guild.id);                                  // junta com o que mudou enquanto isso
            for (const id of Object.keys(livro)) if (atual[id] && livro[id].saiu) atual[id].saiu = true;
            salvarLivro(guild.id, atual);
        }
    }
}

/* ------------------------------------------------------------------ apagar mensagens depois de um tempo */
function agendarApagar(client, canalId, msgId, segundos) {
    const pend = db.get('pend') || {};
    pend[msgId] = { c: canalId, q: Date.now() + segundos * 1000, t: 0 };
    db.set('pend', pend);
    if (segundos <= 600) {
        const t = setTimeout(() => { apagarAgora(client, canalId, msgId).catch(() => {}); }, segundos * 1000);
        if (t.unref) t.unref();
    }
}
function tirarPendente(msgId) {
    const pend = db.get('pend') || {};
    if (pend[msgId]) { delete pend[msgId]; db.set('pend', pend); }
}
async function apagarAgora(client, canalId, msgId) {
    try {
        const canal = client.channels.cache.get(canalId) || await client.channels.fetch(canalId);
        await canal.messages.delete(msgId);
        tirarPendente(msgId);
    } catch (e) {
        const definitivo = e && [10003, 10008, 50001, 50013].includes(e.code);       // canal/mensagem sumiram ou sem acesso
        const pend = db.get('pend') || {};
        if (pend[msgId]) {
            pend[msgId].t = (pend[msgId].t || 0) + 1;
            if (definitivo || pend[msgId].t >= 5) delete pend[msgId];
            db.set('pend', pend);
        }
    }
}
async function varrerApagar(client) {
    const pend = db.get('pend') || {};
    const agora = Date.now();
    for (const [msgId, p] of Object.entries(pend)) {
        if (p && p.q <= agora) await apagarAgora(client, p.c, msgId);
    }
}

async function iniciar(client) {
    for (const guild of client.guilds.cache.values()) {
        if (lerCfg(guild.id).ativo) await prepararGuild(guild).catch(() => {});
    }
    const t = setInterval(() => { varrerApagar(client).catch(() => {}); }, 20000);
    if (t.unref) t.unref();
    varrerApagar(client).catch(() => {});
    const r = setTimeout(() => { reconciliar(client).catch(() => {}); }, 30000);
    if (r.unref) r.unref();
}

/* ------------------------------------------------------------------ painel: telas */
/** Tela padrao: trilha, titulo, corpo, aviso opcional e ate 5 linhas de componentes. */
function view({ crumb = '', title, body = '', notice = '', rows = [] }) {
    const parts = [texto(`-# Painel > Acoes Automaticas > Invite Tracker${crumb ? ` > ${crumb}` : ''}`), SEP, texto(`### ${title}${body ? `\n${body}` : ''}`)];
    if (notice) parts.push(SEP, texto(notice));
    return res.main(...parts).with({ components: rows.slice(0, 5), flags: [64], allowedMentions: { parse: [] } });
}

const tipoNome = (t) => TIPOS[t] || TIPOS.v2;

function homeView(guild, notice = '') {
    const cfg = lerCfg(guild.id);
    const me = guild.members.me;
    const temPerm = !!(me && me.permissions.has(PermissionFlagsBits.ManageGuild));
    const canal = cfg.canal ? guild.channels.cache.get(cfg.canal) : null;
    const entradas = Object.keys(lerLivro(guild.id)).length;
    const linhas = [
        `${E('ligado', 'checker')} **Sistema:** ${ligado(cfg.ativo)}`,
        `${E('defense_emoji', '_staff_emoji')} **Permissao Gerenciar Servidor:** ${temPerm ? 'ok' : 'faltando (o bot nao ve os convites sem ela)'}`,
        `${E('hashtag', '_folder_emoji')} **Canal das mensagens:** ${canal ? `<#${canal.id}>` : 'nao definido'}`,
        `${E('_messages_emoji')} **Mensagem no canal:** ${cfg.msgAtiva ? 'ligada' : 'desligada'} - ${tipoNome(cfg.msg.tipo)} - ${Core.formatarDuracao(cfg.apagar)}`,
        `${E('_mail_emoji', '_messages_emoji')} **Mensagem na DM:** ${cfg.dm.ativa ? 'ligada' : 'desligada'} - ${tipoNome(cfg.dm.tipo)}`,
        `${E('_ban_emoji', 'defense_emoji')} **Anti-fake:** ${cfg.fake.ativo ? `conta com menos de ${cfg.fake.dias} dia(s) nao conta` : 'desligado'}`,
        `${E('_people_emoji', 'perfil')} **Entradas rastreadas:** ${entradas}`,
    ];
    const extra = [];
    if (cfg.ativo && !temPerm) extra.push(nok('Sem a permissao **Gerenciar Servidor** o bot nao consegue ver os convites. Libere a permissao e ligue o sistema de novo.'));
    if (cfg.ativo && cfg.msgAtiva && !canal) extra.push(nok('Escolha o canal onde a mensagem de entrada sera enviada.'));
    if (notice) extra.push(notice);

    const canalSel = new ChannelSelectMenuBuilder().setCustomId('invt:p:canal').setPlaceholder('Escolha o canal das mensagens (da para pesquisar)')
        .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
    if (canal) { try { canalSel.setDefaultChannels(canal.id); } catch { /* sem canal padrao */ } }

    return view({
        title: `${E('_people_emoji', 'perfil')} Invite Tracker`,
        body: `Descubra quem convidou cada membro, conte os convites e envie mensagens de boas-vindas.\n\n${linhas.join('\n')}`,
        notice: extra.join('\n'),
        rows: [
            row(canalSel),
            row(
                btn('invt:p:sis', cfg.ativo ? 'Desligar sistema' : 'Ligar sistema', cfg.ativo ? ButtonStyle.Danger : ButtonStyle.Success, cfg.ativo ? 'desligado' : 'ligado'),
                btn('invt:p:msg', cfg.msgAtiva ? 'Desativar mensagem' : 'Ativar mensagem', ButtonStyle.Secondary, '_messages_emoji'),
                btn('invt:p:apg', 'Apagar mensagem', ButtonStyle.Secondary, 'clock_emoji', 'relogio', 'calendario'),
                btn('invt:p:fake', 'Anti-fake', ButtonStyle.Secondary, 'defense_emoji', '_ban_emoji'),
            ),
            row(
                btn('invt:p:ed:w', 'Mensagem do canal', ButtonStyle.Primary, '_lapis_emoji'),
                btn('invt:p:ed:d', 'Mensagem na DM', ButtonStyle.Primary, '_mail_emoji', '_messages_emoji'),
                btn('invt:p:cont', 'Gerenciar contagem', ButtonStyle.Secondary, 'ranking', '_star_emoji'),
            ),
            row(btn('voltarautomaticos', 'Voltar', ButtonStyle.Secondary, '_back_emoji')),
        ],
    });
}

function editorView(guild, which, notice = '') {
    const cfg = lerCfg(guild.id);
    const m = msgRef(cfg, which);
    const dm = which === 'd';
    const linhas = [];
    if (dm) linhas.push(`${E('ligado', 'checker')} **Status:** ${ligado(cfg.dm.ativa)}`);
    else linhas.push(`${E('hashtag', '_folder_emoji')} **Canal:** ${cfg.canal ? `<#${cfg.canal}>` : 'nao definido'} - **${Core.formatarDuracao(cfg.apagar)}**`);
    linhas.push(
        `${E('_custom_emoji', '_settings_emoji')} **Formato:** ${tipoNome(m.tipo)}`,
        `${E('_text_emoji', '_lapis_emoji')} **Titulo:** ${m.titulo ? cut(m.titulo, 60) : 'sem titulo'}`,
        `${E('_messages_emoji')} **Texto:** ${m.texto ? `${m.texto.trim().length} caracteres` : 'nao definido'}`,
        `${E('_pincel_emoji')} **Cor:** ${m.cor ? m.cor : 'sem cor'}`,
        `${E('photo_emoji', 'galeria')} **Banner:** ${m.banner ? 'definido' : 'nenhum'} - **Miniatura:** ${m.thumb ? 'definida' : 'nenhuma'}`,
        `${E('_fixe_emoji')} **Rodape:** ${m.rodape ? cut(m.rodape, 60) : 'nenhum'}`,
        `${E('_ticket_emoji', 'links')} **Botoes:** ${m.botoes.length}/${MAX_BOTOES}`,
    );
    if (m.tipo === 'content') linhas.push('-# Texto puro usa so titulo, texto, rodape e botoes. Banner, miniatura e cor ficam de fora.');
    if (dm) linhas.push('-# A DM nao chega para quem bloqueou mensagens de membros do servidor.');

    const tipoSel = new StringSelectMenuBuilder().setCustomId(`invt:p:tipo:${which}`).setPlaceholder('Escolha o formato').addOptions([
        opcao('Componentes V2', 'Container moderno, aceita banner e miniatura', 'v2', ['_custom_emoji', '_settings_emoji'], { default: m.tipo === 'v2' }),
        opcao('Embed', 'Mensagem classica com barra colorida', 'embed', ['_text_emoji', '_lapis_emoji'], { default: m.tipo === 'embed' }),
        opcao('Texto puro', 'So texto, sem caixa', 'content', ['_messages_emoji'], { default: m.tipo === 'content' }),
    ]);
    const r3 = [
        btn(`invt:p:vars:${which}`, 'Variaveis', ButtonStyle.Secondary, 'codigocopia', '_text_emoji', '_settings_emoji'),
        btn(`invt:p:rest:${which}`, 'Restaurar padrao', ButtonStyle.Secondary, 'desfazer', '_clean_emoji', '_trash_emoji'),
    ];
    if (dm) r3.push(btn('invt:p:dm', cfg.dm.ativa ? 'Desativar DM' : 'Ativar DM', cfg.dm.ativa ? ButtonStyle.Danger : ButtonStyle.Success, cfg.dm.ativa ? 'desligado' : 'ligado'));

    return view({
        crumb: dm ? 'Mensagem na DM' : 'Mensagem do canal',
        title: `${dm ? E('_mail_emoji', '_messages_emoji') : E('_lapis_emoji')} ${dm ? 'Mensagem na DM' : 'Mensagem de entrada no canal'}`,
        body: linhas.join('\n'),
        notice,
        rows: [
            row(tipoSel),
            row(
                btn(`invt:p:conteudo:${which}`, 'Conteudo', ButtonStyle.Primary, '_lapis_emoji'),
                btn(`invt:p:visual:${which}`, 'Aparencia', ButtonStyle.Secondary, '_pincel_emoji'),
                btn(`invt:p:bt:${which}`, 'Botoes', ButtonStyle.Secondary, '_ticket_emoji', 'links', '_settings_emoji'),
                btn(`invt:p:previa:${which}`, 'Previa', ButtonStyle.Secondary, '_search_emoji', 'visivel'),
            ),
            row(...r3),
            row(btn('invt:p:home', 'Voltar', ButtonStyle.Secondary, '_back_emoji')),
        ],
    });
}

function resumoBotao(b, i) {
    const t = BOTAO_TIPOS[b.tipo] || BOTAO_TIPOS.link;
    const extra = b.tipo === 'cargo' ? ` - ${b.cargoNome ? `@${b.cargoNome}` : 'cargo'}` : (b.tipo === 'link' ? ` - ${cut(String(b.url || '').replace(/^https?:\/\//, ''), 40)}` : '');
    return `${b.emoji || E(...t.icone)} **${i + 1}.** ${cut(b.label, 40)} - ${t.nome}${extra}`;
}

function botoesView(guild, which, notice = '') {
    const m = msgRef(lerCfg(guild.id), which);
    const lista = m.botoes.length ? m.botoes.map(resumoBotao).join('\n') : 'Nenhum botao ainda. Use o menu abaixo para adicionar.';
    const rows = [];
    if (m.botoes.length < MAX_BOTOES) {
        rows.push(row(new StringSelectMenuBuilder().setCustomId(`invt:p:add:${which}`).setPlaceholder('Adicionar botao...')
            .addOptions(tiposDisponiveis(which).map((t) => opcao(BOTAO_TIPOS[t].nome, BOTAO_TIPOS[t].desc, t, BOTAO_TIPOS[t].icone)))));
    }
    if (m.botoes.length) {
        rows.push(row(new StringSelectMenuBuilder().setCustomId(`invt:p:del:${which}`).setPlaceholder('Remover um botao...')
            .addOptions(m.botoes.map((b, i) => opcao(`${i + 1}. ${b.label}`, BOTAO_TIPOS[b.tipo] ? BOTAO_TIPOS[b.tipo].nome : 'Botao', String(i), ['_trash_emoji', 'excluir'])))));
    }
    const ult = [btn(`invt:p:ed:${which}`, 'Voltar', ButtonStyle.Secondary, '_back_emoji')];
    if (m.botoes.length) ult.push(btn(`invt:p:delall:${which}`, 'Remover todos', ButtonStyle.Danger, '_trash_emoji', 'excluir'));
    rows.push(row(...ult));
    return view({
        crumb: `${which === 'd' ? 'Mensagem na DM' : 'Mensagem do canal'} > Botoes`,
        title: `${E('_ticket_emoji', 'links')} Botoes da mensagem`,
        body: `${lista}\n\n-# ${m.botoes.length}/${MAX_BOTOES} botoes. Nos botoes voce pode usar qualquer emoji (Unicode, \`<:nome:id>\` ou o ID do emoji). Resposta, Meus convites e cargo continuam funcionando depois que o bot reinicia.${which === 'd' ? ' Botao de cargo nao existe na DM.' : ''}`,
        notice,
        rows,
    });
}

function variaveisView(which) {
    const lista = Core.VARIAVEIS.map(([k, d]) => `\`${k}\` - ${d}`).join('\n');
    return view({
        crumb: `${which === 'd' ? 'Mensagem na DM' : 'Mensagem do canal'} > Variaveis`,
        title: `${E('codigocopia', '_text_emoji', '_settings_emoji')} Variaveis`,
        body: `Escreva no titulo, texto ou rodape e o bot troca na hora que alguem entra.\n\n${lista}\n\n-# Emojis: escreva direto no texto, Unicode ou \`<:nome:id>\`. Em Componentes V2, \`(separator)\` sozinho numa linha cria uma divisoria.`,
        rows: [row(btn(`invt:p:ed:${which}`, 'Voltar', ButtonStyle.Secondary, '_back_emoji'))],
    });
}

function apagarView(guild, notice = '') {
    const cfg = lerCfg(guild.id);
    const opts = [
        ['0', 'Nunca apagar', 'A mensagem fica no canal'],
        ['10', 'Apos 10 segundos', 'Some bem rapido'],
        ['30', 'Apos 30 segundos', null],
        ['60', 'Apos 1 minuto', null],
        ['300', 'Apos 5 minutos', null],
        ['900', 'Apos 15 minutos', null],
        ['3600', 'Apos 1 hora', null],
        ['21600', 'Apos 6 horas', null],
        ['86400', 'Apos 24 horas', null],
    ].map(([v, l, d]) => opcao(l, d || 'A mensagem some sozinha', v, ['clock_emoji', 'relogio', 'calendario'], { default: String(cfg.apagar) === v }));
    opts.push(opcao('Personalizado...', 'Digite o tempo (ex: 45s, 20m, 2h30m)', 'custom', ['_lapis_emoji']));
    return view({
        crumb: 'Apagar mensagem',
        title: `${E('clock_emoji', 'relogio', 'calendario')} Apagar a mensagem de entrada`,
        body: `**Atual:** ${Core.formatarDuracao(cfg.apagar)}\n\nEscolha se a mensagem de entrada fica no canal ou some depois de um tempo. Vale so para a mensagem do canal (a DM nunca e apagada).${cfg.apagar > 0 ? '\n-# Se o bot reiniciar, mensagens pendentes ainda sao apagadas quando voltar.' : ''}`,
        notice,
        rows: [
            row(new StringSelectMenuBuilder().setCustomId('invt:p:apgsel').setPlaceholder('Quanto tempo a mensagem fica?').addOptions(opts)),
            row(btn('invt:p:home', 'Voltar', ButtonStyle.Secondary, '_back_emoji')),
        ],
    });
}

function fakeView(guild, notice = '') {
    const cfg = lerCfg(guild.id);
    return view({
        crumb: 'Anti-fake',
        title: `${E('defense_emoji', '_ban_emoji')} Anti-fake`,
        body: `**Status:** ${ligado(cfg.fake.ativo)}\n**Idade minima da conta:** ${cfg.fake.dias} dia(s)\n\nQuando ligado, quem entra com a conta mais nova que o minimo e marcado como **fake**: continua aparecendo na lista de quem foi convidado, mas **nao conta** como convite valido. Quem ja foi contado nao vira fake depois.`,
        notice,
        rows: [row(
            btn('invt:p:fakesw', cfg.fake.ativo ? 'Desligar anti-fake' : 'Ligar anti-fake', cfg.fake.ativo ? ButtonStyle.Danger : ButtonStyle.Success, cfg.fake.ativo ? 'desligado' : 'ligado'),
            btn('invt:p:fakedias', 'Definir dias', ButtonStyle.Secondary, '_lapis_emoji'),
            btn('invt:p:home', 'Voltar', ButtonStyle.Secondary, '_back_emoji'),
        )],
    });
}

function contView(guild, notice = '') {
    const livro = lerLivro(guild.id);
    const lista = Core.ranking(livro, lerBonus(guild.id));
    const totalValidos = lista.reduce((a, r) => a + r.validos, 0);
    return view({
        crumb: 'Gerenciar contagem',
        title: `${E('ranking', '_star_emoji')} Gerenciar contagem`,
        body: `**Pessoas com convites:** ${lista.length}\n**Convites validos somados:** ${totalValidos}\n**Entradas rastreadas:** ${Object.keys(livro).length}\n\nDe bonus a quem merece ou zere a contagem. As pessoas veem os proprios convites com **/invites**.`,
        notice,
        rows: [
            row(
                btn('invt:p:bonus', 'Dar ou tirar bonus', ButtonStyle.Primary, '_add_emoji'),
                btn('invt:p:rstu', 'Zerar uma pessoa', ButtonStyle.Secondary, '_clean_emoji', '_trash_emoji'),
                btn('invt:p:rsta', 'Zerar tudo', ButtonStyle.Danger, '_trash_emoji', 'excluir'),
            ),
            row(btn('invt:p:home', 'Voltar', ButtonStyle.Secondary, '_back_emoji')),
        ],
    });
}

function escolherUsuarioView(acao, notice = '') {
    const bonus = acao === 'bonus';
    return view({
        crumb: `Gerenciar contagem > ${bonus ? 'Bonus' : 'Zerar pessoa'}`,
        title: bonus ? `${E('_add_emoji')} Dar ou tirar bonus` : `${E('_clean_emoji', '_trash_emoji')} Zerar uma pessoa`,
        body: bonus ? 'Escolha a pessoa. Depois voce informa quantos convites somar (ou tirar, com sinal de menos).' : 'Escolha a pessoa. Os registros de quem ela convidou e o bonus dela serao apagados.',
        notice,
        rows: [
            row(new UserSelectMenuBuilder().setCustomId(bonus ? 'invt:p:bonusu' : 'invt:p:rstuu').setPlaceholder('Escolha a pessoa (da para pesquisar)')),
            row(btn('invt:p:cont', 'Voltar', ButtonStyle.Secondary, '_back_emoji')),
        ],
    });
}

function confirmarView(titulo, corpo, idConfirmar) {
    return view({
        crumb: 'Gerenciar contagem > Confirmar',
        title: `${E('aviso', 'alerta', 'negative')} ${titulo}`,
        body: corpo,
        rows: [row(
            btn(idConfirmar, 'Confirmar', ButtonStyle.Danger, '_confirm_emoji', 'checker', 'sucesso'),
            btn('invt:p:cont', 'Cancelar', ButtonStyle.Secondary, '_back_emoji'),
        )],
    });
}

/* ------------------------------------------------------------------ painel: formularios */
function modalConteudo(m, which) {
    const max = m.tipo === 'content' ? LIM.content : m.tipo === 'embed' ? LIM.embedDesc : LIM.v2Texto;
    const md = new ModalBuilder().setCustomId(`invt:m:conteudo:${which}`).setTitle('Conteudo da mensagem');
    md.addComponents(
        campo('titulo', 'Titulo (opcional)', TextInputStyle.Short, { required: false, max: LIM.titulo, value: m.titulo }),
        campo('texto', 'Texto da mensagem', TextInputStyle.Paragraph, {
            max, value: m.texto,
            placeholder: m.tipo === 'v2' ? 'Variaveis: {member} {inviter} {inviter.invites}... Use (separator) numa linha para dividir.' : 'Variaveis: {member} {inviter} {inviter.invites}... Pode usar markdown e emojis.',
        }),
    );
    return md;
}
function modalVisual(m, which) {
    const md = new ModalBuilder().setCustomId(`invt:m:visual:${which}`).setTitle('Aparencia da mensagem');
    md.addComponents(
        campo('cor', 'Cor (hex, vazio = sem cor)', TextInputStyle.Short, { required: false, max: 7, placeholder: '#0079cf', value: m.cor }),
        campo('banner', 'Banner (link da imagem, opcional)', TextInputStyle.Short, { required: false, max: 500, placeholder: 'https://... ou {server.icon}', value: m.banner }),
        campo('thumb', 'Miniatura (link ou variavel, opcional)', TextInputStyle.Short, { required: false, max: 500, placeholder: '{member.avatar}, {inviter.avatar}, {server.icon} ou https://...', value: m.thumb }),
        campo('rodape', 'Rodape (opcional)', TextInputStyle.Short, { required: false, max: LIM.rodape, value: m.rodape }),
    );
    return md;
}
function modalAdicionar(which, tipo) {
    const md = new ModalBuilder().setCustomId(`invt:m:add:${which}:${tipo}`).setTitle(cut(BOTAO_TIPOS[tipo].nome, 45));
    const emojiCampo = () => campo('emoji', 'Emoji do botao (opcional)', TextInputStyle.Short, { required: false, max: 80, placeholder: 'Qualquer emoji: Unicode, <:nome:id> ou so o ID' });
    const corCampo = () => campo('cor', 'Cor (azul, cinza, verde, vermelho)', TextInputStyle.Short, { required: false, max: 12, placeholder: 'cinza' });
    if (tipo === 'link') {
        md.addComponents(
            campo('label', 'Texto do botao', TextInputStyle.Short, { max: LIM.label }),
            campo('url', 'Link (https://...)', TextInputStyle.Short, { max: 500, placeholder: 'https://discord.gg/...' }),
            emojiCampo(),
        );
    } else if (tipo === 'resposta') {
        md.addComponents(
            campo('label', 'Texto do botao', TextInputStyle.Short, { max: LIM.label }),
            campo('resposta', 'Resposta (so quem clicou ve)', TextInputStyle.Paragraph, { max: LIM.resposta, placeholder: 'Aceita variaveis, como {member} e {server}.' }),
            emojiCampo(), corCampo(),
        );
    } else if (tipo === 'cargo') {
        md.addComponents(
            campo('label', 'Texto do botao', TextInputStyle.Short, { max: LIM.label }),
            campo('cargo', 'Cargo (ID, mencao ou nome exato)', TextInputStyle.Short, { max: 100, placeholder: '123456789012345678' }),
            emojiCampo(), corCampo(),
        );
    } else {
        md.addComponents(
            campo('label', 'Texto do botao', TextInputStyle.Short, { required: false, max: LIM.label, placeholder: 'Meus convites' }),
            emojiCampo(), corCampo(),
        );
    }
    return md;
}
function modalApagar() {
    return new ModalBuilder().setCustomId('invt:m:apg').setTitle('Tempo para apagar').addComponents(
        campo('tempo', 'Tempo (ex: 45s, 20m, 2h30m, 0 = nunca)', TextInputStyle.Short, { max: 12, placeholder: '30s' }),
    );
}
function modalFake(cfg) {
    return new ModalBuilder().setCustomId('invt:m:fake').setTitle('Anti-fake').addComponents(
        campo('dias', 'Idade minima da conta, em dias (1 a 365)', TextInputStyle.Short, { max: 3, value: String(cfg.fake.dias), placeholder: '7' }),
    );
}
function modalBonus(uid) {
    return new ModalBuilder().setCustomId(`invt:m:bonus:${uid}`).setTitle('Bonus de convites').addComponents(
        campo('qtd', 'Quantidade (ex: 5 ou -3)', TextInputStyle.Short, { max: 8, placeholder: '5' }),
    );
}

/* ------------------------------------------------------------------ cargo (botao de cargo) */
async function resolverCargo(guild, input) {
    const t = String(input == null ? '' : input).trim();
    if (!t) return null;
    const id = (/^<@&(\d{15,25})>$/.exec(t) || [])[1] || (/^\d{15,25}$/.test(t) ? t : null);
    await guild.roles.fetch().catch(() => null);
    if (id) return guild.roles.cache.get(id) || null;
    const nome = norm(t.replace(/^@/, ''));
    const achados = guild.roles.cache.filter((r) => r.id !== guild.id && norm(r.name) === nome);
    return achados.size === 1 ? achados.first() : null;
}
function cargoProblema(guild, role) {
    if (!role) return 'Nao achei esse cargo. Use o ID, a mencao ou o nome exato.';
    if (role.id === guild.id) return 'O cargo @everyone nao pode ser usado.';
    if (role.managed) return 'Cargos de bot/integracao nao podem ser entregues por botao.';
    if (!role.editable) return 'Esse cargo esta acima do meu cargo (ou eu nao tenho Gerenciar Cargos). Suba meu cargo e tente de novo.';
    if (role.permissions.any(PERMS_PERIGOSAS)) return 'Por seguranca, cargos com permissao de administracao/moderacao nao podem ser entregues por botao.';
    return null;
}

/* ------------------------------------------------------------------ painel: acoes */
async function ehAdmin(client, uid) {
    const perm = await getPermissions(client.user.id);
    return !(perm === null || !perm.includes(uid));
}

/** Chamado pelo menu de /panel > Acoes Automaticas. */
async function PainelInviteTracker(interaction, client) {
    if (!interaction.inGuild()) return;
    if (!(await ehAdmin(client, interaction.user.id))) return interaction.reply(erro('Faltam permissoes.'));
    const payload = homeView(interaction.guild);
    if (interaction.message) return interaction.update(payload);
    return interaction.reply(payload);
}

async function enviarPrevia(i, which) {
    const guild = i.guild;
    const cfg = lerCfg(guild.id);
    const m = msgRef(cfg, which);
    const vars = varsExemplo(guild, i.user);
    const falha = validarMsg(m, vars, which === 'd');
    if (falha) return i.editReply(editorView(guild, which, nok(falha)));
    const payload = montarPayload(m, vars, varsExemplo(guild, i.user, true), { preview: true, dm: which === 'd' });
    const flags = m.tipo === 'v2' ? (MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral) : MessageFlags.Ephemeral;
    try {
        await i.followUp(Object.assign({}, payload, { flags }));
    } catch (e) {
        console.error('[InviteTracker] previa:', e && e.message);
        return i.editReply(editorView(guild, which, nok('O Discord recusou a previa. Confira os links (banner, miniatura, botoes) e os emojis dos botoes.')));
    }
}

async function onButton(i, parts, client) {
    const a = parts[2];
    const arg = parts[3];
    const guild = i.guild;

    // Botoes que abrem formulario precisam responder na hora (sem defer).
    if (a === 'conteudo' || a === 'visual') {
        if (!ehWhich(arg)) return i.reply(erro('Mensagem invalida.'));
        const m = msgRef(lerCfg(guild.id), arg);
        return i.showModal(a === 'conteudo' ? modalConteudo(m, arg) : modalVisual(m, arg));
    }
    if (a === 'fakedias') return i.showModal(modalFake(lerCfg(guild.id)));

    await i.deferUpdate();
    if (a === 'home') return i.editReply(homeView(guild));
    if (a === 'ed') return i.editReply(ehWhich(arg) ? editorView(guild, arg) : homeView(guild));
    if (a === 'bt') return i.editReply(ehWhich(arg) ? botoesView(guild, arg) : homeView(guild));
    if (a === 'vars') return i.editReply(variaveisView(ehWhich(arg) ? arg : 'w'));
    if (a === 'apg') return i.editReply(apagarView(guild));
    if (a === 'fake') return i.editReply(fakeView(guild));
    if (a === 'cont') return i.editReply(contView(guild));
    if (a === 'bonus') return i.editReply(escolherUsuarioView('bonus'));
    if (a === 'rstu') return i.editReply(escolherUsuarioView('rstu'));
    if (a === 'rsta') return i.editReply(confirmarView('Zerar toda a contagem?', 'Isso apaga **todos** os registros de entradas e todos os bonus deste servidor. Nao da para desfazer.', 'invt:p:rstac'));
    if (a === 'previa') return ehWhich(arg) ? enviarPrevia(i, arg) : i.editReply(homeView(guild));

    const cfg = lerCfg(guild.id);

    if (a === 'sis') {
        if (!cfg.ativo) {
            if (!(await temPermissaoDeConvites(guild))) return i.editReply(homeView(guild, nok('Eu preciso da permissao **Gerenciar Servidor** para ver os convites. Libere para o meu cargo e tente de novo.')));
            if (!(await prepararGuild(guild))) return i.editReply(homeView(guild, nok('Nao consegui ler os convites do servidor agora. Tente de novo em instantes.')));
            cfg.ativo = true;
            salvarCfg(guild.id, cfg);
            return i.editReply(homeView(guild, ok('Invite Tracker ligado. Daqui para frente cada entrada e rastreada.')));
        }
        cfg.ativo = false;
        salvarCfg(guild.id, cfg);
        estados.delete(guild.id);
        return i.editReply(homeView(guild, ok('Invite Tracker desligado. A contagem ja feita continua guardada.')));
    }
    if (a === 'msg') {
        cfg.msgAtiva = !cfg.msgAtiva;
        salvarCfg(guild.id, cfg);
        return i.editReply(homeView(guild, ok(`Mensagem no canal ${cfg.msgAtiva ? 'ativada' : 'desativada'}.`)));
    }
    if (a === 'dm') {
        cfg.dm.ativa = !cfg.dm.ativa;
        salvarCfg(guild.id, cfg);
        return i.editReply(editorView(guild, 'd', ok(`Mensagem na DM ${cfg.dm.ativa ? 'ativada' : 'desativada'}.`)));
    }
    if (a === 'fakesw') {
        cfg.fake.ativo = !cfg.fake.ativo;
        salvarCfg(guild.id, cfg);
        return i.editReply(fakeView(guild, ok(`Anti-fake ${cfg.fake.ativo ? 'ligado' : 'desligado'}.`)));
    }
    if (a === 'delall' && ehWhich(arg)) {
        msgRef(cfg, arg).botoes = [];
        salvarCfg(guild.id, cfg);
        return i.editReply(botoesView(guild, arg, ok('Botoes removidos.')));
    }
    if (a === 'rest' && ehWhich(arg)) {
        if (arg === 'w') cfg.msg = Core.mensagemPadrao('canal');
        else cfg.dm = Object.assign(Core.mensagemPadrao('dm'), { ativa: cfg.dm.ativa });
        salvarCfg(guild.id, cfg);
        return i.editReply(editorView(guild, arg, ok('Mensagem restaurada para o padrao.')));
    }
    if (a === 'rstac') {
        db.delete(`mem_${guild.id}`);
        db.delete(`bon_${guild.id}`);
        return i.editReply(contView(guild, ok('Toda a contagem foi zerada.')));
    }
    if (a === 'rstuc') {
        const uid = arg;
        if (!/^\d{15,25}$/.test(String(uid))) return i.editReply(contView(guild, nok('Pessoa invalida.')));
        const livro = lerLivro(guild.id);
        let n = 0;
        for (const id of Object.keys(livro)) if (livro[id].inv === uid) { delete livro[id]; n++; }
        salvarLivro(guild.id, livro);
        const bonus = lerBonus(guild.id);
        delete bonus[uid];
        db.set(`bon_${guild.id}`, bonus);
        return i.editReply(contView(guild, ok(`Contagem de <@${uid}> zerada (${n} registro(s) apagado(s)).`)));
    }
    return i.editReply(homeView(guild));
}

async function onSelect(i, parts) {
    const a = parts[2];
    const arg = parts[3];
    const guild = i.guild;

    if (a === 'add') {
        if (!ehWhich(arg)) return i.reply(erro('Mensagem invalida.'));
        const tipo = i.values[0];
        if (!BOTAO_TIPOS[tipo] || !tiposDisponiveis(arg).includes(tipo)) return i.reply(erro('Tipo de botao invalido.'));
        if (msgRef(lerCfg(guild.id), arg).botoes.length >= MAX_BOTOES) return i.reply(erro(`Limite de ${MAX_BOTOES} botoes atingido.`));
        return i.showModal(modalAdicionar(arg, tipo));
    }
    if (a === 'apgsel' && i.values[0] === 'custom') return i.showModal(modalApagar());
    if (a === 'bonusu') {
        const uid = i.values[0];
        if (!/^\d{15,25}$/.test(String(uid))) return i.reply(erro('Pessoa invalida.'));
        return i.showModal(modalBonus(uid));
    }

    await i.deferUpdate();
    const cfg = lerCfg(guild.id);

    if (a === 'canal') {
        const canal = guild.channels.cache.get(i.values[0]) || await guild.channels.fetch(i.values[0]).catch(() => null);
        const falha = canal ? checarCanal(canal) : 'Nao encontrei esse canal.';
        if (falha) return i.editReply(homeView(guild, nok(falha)));
        cfg.canal = canal.id;
        salvarCfg(guild.id, cfg);
        return i.editReply(homeView(guild, ok(`Canal definido: ${canal}.`)));
    }
    if (a === 'tipo' && ehWhich(arg)) {
        if (!TIPOS[i.values[0]]) return i.editReply(editorView(guild, arg, nok('Formato invalido.')));
        const m = msgRef(cfg, arg);
        m.tipo = i.values[0];
        salvarCfg(guild.id, cfg);
        const falha = String(m.texto || '').trim() ? validarMsg(m, varsExemplo(guild, i.user), arg === 'd') : null;
        return i.editReply(editorView(guild, arg, falha ? nok(`Formato trocado, mas ${falha}`) : ok('Formato alterado.')));
    }
    if (a === 'del' && ehWhich(arg)) {
        const m = msgRef(cfg, arg);
        const idx = Number(i.values[0]);
        if (Number.isInteger(idx) && m.botoes[idx]) {
            const [r] = m.botoes.splice(idx, 1);
            salvarCfg(guild.id, cfg);
            return i.editReply(botoesView(guild, arg, ok(`Botao **${cut(r.label, 40)}** removido.`)));
        }
        return i.editReply(botoesView(guild, arg, nok('Botao nao encontrado.')));
    }
    if (a === 'apgsel') {
        const seg = Number(i.values[0]);
        if (!Number.isInteger(seg) || seg < 0 || seg > Core.MAX_APAGAR) return i.editReply(apagarView(guild, nok('Tempo invalido.')));
        cfg.apagar = seg;
        salvarCfg(guild.id, cfg);
        return i.editReply(homeView(guild, ok(seg ? `A mensagem de entrada sera apagada apos ${Core.formatarDuracao(seg).replace('Apaga apos ', '')}.` : 'A mensagem de entrada vai ficar no canal.')));
    }
    if (a === 'rstuu') {
        const uid = i.values[0];
        if (!/^\d{15,25}$/.test(String(uid))) return i.editReply(contView(guild, nok('Pessoa invalida.')));
        return i.editReply(confirmarView('Zerar essa pessoa?', `Vou apagar os registros de quem <@${uid}> convidou e o bonus dela. Nao da para desfazer.`, `invt:p:rstuc:${uid}`));
    }
    return i.editReply(homeView(guild));
}

async function onModal(i, parts) {
    const guild = i.guild;
    const f = (k) => { try { return i.fields.getTextInputValue(k); } catch { return ''; } };
    if (typeof i.isFromMessage === 'function' && i.isFromMessage()) await i.deferUpdate(); else await i.deferReply({ flags: [64] });
    const kind = parts[2];
    const cfg = lerCfg(guild.id);
    const vars = varsExemplo(guild, i.user);
    const varsCru = varsExemplo(guild, i.user, true);
    const dm = parts[3] === 'd';

    if (kind === 'conteudo' && ehWhich(parts[3])) {
        const m = msgRef(cfg, parts[3]);
        const prov = Object.assign({}, m, { titulo: f('titulo').trim(), texto: f('texto').trim() });
        const falha = validarMsg(prov, vars, dm);
        if (falha) return i.editReply(editorView(guild, parts[3], nok(falha)));
        m.titulo = prov.titulo; m.texto = prov.texto;
        salvarCfg(guild.id, cfg);
        return i.editReply(editorView(guild, parts[3], ok('Conteudo salvo.')));
    }

    if (kind === 'visual' && ehWhich(parts[3])) {
        const which = parts[3];
        const m = msgRef(cfg, which);
        const cor = f('cor').trim();
        if (!parseCor(cor).ok) return i.editReply(editorView(guild, which, nok('Cor invalida. Use o formato hex, por exemplo `#0079cf`.')));
        const banner = f('banner').trim();
        const thumb = f('thumb').trim();
        // aceita link completo ou variavel (ex.: {member.avatar}); confere trocando a variavel por um valor de exemplo
        if (banner && !urlDe(banner, varsCru)) return i.editReply(editorView(guild, which, nok('Banner invalido. Use um link completo que comece com `https://` ou uma variavel como `{server.icon}`.')));
        if (thumb && !urlDe(thumb, varsCru)) return i.editReply(editorView(guild, which, nok('Miniatura invalida. Use um link completo que comece com `https://` ou uma variavel como `{member.avatar}`.')));
        const rodape = f('rodape').trim();
        if (rodape.length > LIM.rodape) return i.editReply(editorView(guild, which, nok(`O rodape aceita no maximo ${LIM.rodape} caracteres.`)));
        m.cor = cor ? (cor.startsWith('#') ? cor : `#${cor}`) : '';
        m.banner = banner; m.thumb = thumb; m.rodape = rodape;
        salvarCfg(guild.id, cfg);
        return i.editReply(editorView(guild, which, ok('Aparencia salva.')));
    }

    if (kind === 'add') {
        const which = parts[3];
        const tipo = parts[4];
        if (!ehWhich(which) || !BOTAO_TIPOS[tipo] || !tiposDisponiveis(which).includes(tipo)) return i.editReply(homeView(guild, nok('Botao invalido.')));
        const m = msgRef(cfg, which);
        const falhar = (msg) => i.editReply(botoesView(guild, which, nok(msg)));
        if (m.botoes.length >= MAX_BOTOES) return falhar(`Limite de ${MAX_BOTOES} botoes atingido.`);

        const label = f('label').trim() || (tipo === 'invites' ? 'Meus convites' : '');
        if (!label) return falhar('O botao precisa de um texto.');
        const rec = { id: gerarId(), tipo, label: cut(label, LIM.label), emoji: '', estilo: 'secondary' };

        if (tipo !== 'invites' || f('emoji')) {
            const em = Core.lerEmoji(f('emoji'));
            if (!em.ok) return falhar('Emoji invalido. Use um emoji Unicode, um emoji customizado `<:nome:id>` ou so o ID do emoji.');
            rec.emoji = em.valor;
        }
        if (tipo !== 'link') {
            const t = norm(f('cor'));
            const es = t ? ESTILOS[t] : 'secondary';
            if (!es) return falhar('Cor invalida. Use azul, cinza, verde ou vermelho.');
            rec.estilo = es;
        }
        if (tipo === 'link') {
            const u = parseUrl(f('url'));
            if (!u.ok || !u.valor) return falhar('Link invalido. Use um link completo que comece com `https://`.');
            rec.url = u.valor;
        } else if (tipo === 'resposta') {
            const r = f('resposta').trim();
            if (!r) return falhar('A resposta nao pode ficar vazia.');
            rec.resposta = cut(r, LIM.resposta);
        } else if (tipo === 'cargo') {
            const role = await resolverCargo(guild, f('cargo'));
            const problema = cargoProblema(guild, role);
            if (problema) return falhar(problema);
            rec.cargoId = role.id; rec.cargoNome = cut(role.name, 60);
        }
        m.botoes.push(rec);
        const falha = String(m.texto || '').trim() ? validarMsg(m, vars, which === 'd') : null;
        if (falha) { m.botoes.pop(); return falhar(`${falha} O botao nao foi adicionado.`); }
        salvarCfg(guild.id, cfg);
        return i.editReply(botoesView(guild, which, ok(`Botao **${cut(rec.label, 40)}** (${ESTILO_NOME[rec.estilo]}) adicionado.`)));
    }

    if (kind === 'apg') {
        const d = Core.lerDuracao(f('tempo'));
        if (!d.ok) return i.editReply(apagarView(guild, nok(d.erro)));
        cfg.apagar = d.valor;
        salvarCfg(guild.id, cfg);
        return i.editReply(homeView(guild, ok(d.valor ? `A mensagem de entrada sera apagada apos ${Core.formatarDuracao(d.valor).replace('Apaga apos ', '')}.` : 'A mensagem de entrada vai ficar no canal.')));
    }

    if (kind === 'fake') {
        const dias = Number(String(f('dias')).trim());
        if (!Number.isInteger(dias) || dias < 1 || dias > 365) return i.editReply(fakeView(guild, nok('Informe um numero inteiro de 1 a 365.')));
        cfg.fake.dias = dias;
        salvarCfg(guild.id, cfg);
        return i.editReply(fakeView(guild, ok(`Idade minima da conta: ${dias} dia(s).`)));
    }

    if (kind === 'bonus') {
        const uid = parts[3];
        const qtd = Number(String(f('qtd')).trim().replace(/^\+/, ''));
        if (!/^\d{15,25}$/.test(String(uid))) return i.editReply(contView(guild, nok('Pessoa invalida.')));
        if (!Number.isInteger(qtd) || qtd === 0 || Math.abs(qtd) > 100000) return i.editReply(contView(guild, nok('Informe um numero inteiro diferente de zero (ate 100000), como `5` ou `-3`.')));
        const bonus = lerBonus(guild.id);
        bonus[uid] = (Number(bonus[uid]) || 0) + qtd;
        db.set(`bon_${guild.id}`, bonus);
        return i.editReply(contView(guild, ok(`${qtd > 0 ? 'Somei' : 'Tirei'} **${Math.abs(qtd)}** convite(s) ${qtd > 0 ? 'para' : 'de'} <@${uid}>. Bonus atual: **${bonus[uid]}**.`)));
    }

    return i.editReply(homeView(guild));
}

/* ------------------------------------------------------------------ /invites e telas publicas */
function opcoesPublicas(efemero) {
    const o = { allowedMentions: { parse: [] } };
    if (efemero) o.flags = [64];
    return o;
}

function perfilView(guild, user, { efemero = false } = {}) {
    const livro = lerLivro(guild.id);
    const bonus = lerBonus(guild.id);
    const lista = Core.ranking(livro, bonus);
    const st = lista.find((r) => r.id === user.id) || Core.estatisticasDe(livro, bonus, user.id);
    const pos = Core.posicaoNoRanking(lista, user.id);
    const convidados = Core.convidadosDe(livro, user.id);
    const ultimo = convidados[0];
    const nome = user.globalName || user.displayName || user.username;

    const linhas = [
        `${E('ranking', '_star_emoji')} **Convites validos:** **${st.validos}**`,
        `${E('_people_emoji', 'perfil')} **Entradas:** ${st.entradas} - **Ainda no servidor:** ${st.ativos} - **Sairam:** ${st.saiu}`,
        `${E('_ban_emoji', 'defense_emoji')} **Fake:** ${st.fake} - **Bonus:** ${st.bonus}`,
        `${E('hashtag', '_folder_emoji')} **Posicao no ranking:** ${pos ? `#${pos} de ${lista.length}` : 'sem posicao ainda'}`,
    ];
    if (ultimo) linhas.push(`${E('calendario', 'clock_emoji')} **Ultimo convidado:** <@${ultimo.id}> <t:${Math.floor((ultimo.em || 0) / 1000)}:R>`);
    const parts = [
        texto('-# Invite Tracker'), SEP,
        texto(`### ${E('_people_emoji', 'perfil')} Convites de ${cut(Core.escaparMarkdown(nome), 60)}\n${linhas.join('\n')}`), SEP,
        texto(st.entradas || st.bonus
            ? '-# Cada pessoa conta uma vez por quem a convidou. Quem sai deixa de contar; conta muito nova pode ser marcada como fake.'
            : '-# Ainda nao ha convites contados. Crie um convite do servidor e chame amigos para entrar por ele.'),
    ];
    const rows = [row(
        btn(`invt:l:${user.id}:0`, 'Convidados', ButtonStyle.Secondary, '_people_emoji', 'equipe', 'perfil'),
        btn('invt:r:0', 'Ranking', ButtonStyle.Secondary, 'ranking', '_star_emoji'),
    )];
    if (!convidados.length) rows[0].components[0].setDisabled(true);
    return res.main(...parts).with(Object.assign({ components: rows }, opcoesPublicas(efemero)));
}

function listaView(guild, alvoId, pagina) {
    const todos = Core.convidadosDe(lerLivro(guild.id), alvoId);
    const pg = Core.paginar(todos, pagina, POR_PAGINA);
    const linhas = pg.itens.map((r, idx) => `**${pg.pagina * POR_PAGINA + idx + 1}.** <@${r.id}> - ${Core.statusDoConvidado(r)} - <t:${Math.floor((r.em || 0) / 1000)}:R>`);
    const nav = row(
        btn(`invt:l:${alvoId}:${pg.pagina - 1}`, 'Anterior', ButtonStyle.Secondary, '_left_emoji', '_back_emoji').setDisabled(pg.pagina <= 0),
        new ButtonBuilder().setEmoji(eAuto("hashtag")).setCustomId('invt:noop').setLabel(`${pg.pagina + 1}/${pg.total}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
        btn(`invt:l:${alvoId}:${pg.pagina + 1}`, 'Proxima', ButtonStyle.Secondary, '_rigth_emoji', 'next').setDisabled(pg.pagina >= pg.total - 1),
    );
    return res.main(
        texto('-# Invite Tracker > Convidados'), SEP,
        texto(`### ${E('_people_emoji', 'perfil')} Quem <@${alvoId}> convidou (${todos.length})\n${linhas.length ? linhas.join('\n') : 'Ninguem ainda.'}`),
    ).with(Object.assign({ components: [nav] }, opcoesPublicas(true)));
}

function rankingView(guild, pagina) {
    const lista = Core.ranking(lerLivro(guild.id), lerBonus(guild.id));
    const pg = Core.paginar(lista, pagina, POR_PAGINA);
    const linhas = pg.itens.map((r, idx) => `**#${pg.pagina * POR_PAGINA + idx + 1}** <@${r.id}> - **${r.validos}** convites (${r.entradas} entradas, ${r.saiu} sairam, ${r.fake} fake${r.bonus ? `, ${r.bonus > 0 ? '+' : ''}${r.bonus} bonus` : ''})`);
    const nav = row(
        btn(`invt:r:${pg.pagina - 1}`, 'Anterior', ButtonStyle.Secondary, '_left_emoji', '_back_emoji').setDisabled(pg.pagina <= 0),
        new ButtonBuilder().setEmoji(eAuto("hashtag")).setCustomId('invt:noop').setLabel(`${pg.pagina + 1}/${pg.total}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
        btn(`invt:r:${pg.pagina + 1}`, 'Proxima', ButtonStyle.Secondary, '_rigth_emoji', 'next').setDisabled(pg.pagina >= pg.total - 1),
    );
    return res.main(
        texto('-# Invite Tracker > Ranking'), SEP,
        texto(`### ${E('ranking', '_star_emoji')} Ranking de convites\n${linhas.length ? linhas.join('\n') : 'Ninguem tem convites contados ainda.'}`),
    ).with(Object.assign({ components: [nav] }, opcoesPublicas(true)));
}

async function comandoInvites(interaction) {
    if (!interaction.inGuild() || !interaction.guild) return interaction.reply(erro('Use este comando dentro de um servidor.'));
    const cfg = lerCfg(interaction.guild.id);
    if (!cfg.ativo) return interaction.reply(erro('O Invite Tracker esta desligado neste servidor.'));
    const alvo = (interaction.options && interaction.options.getUser('usuario')) || interaction.user;
    return interaction.reply(perfilView(interaction.guild, alvo));
}

async function telaPublica(i, parts) {
    const guild = i.guild;
    if (!guild) return i.reply(erro('Use dentro de um servidor.'));
    if (!lerCfg(guild.id).ativo) return i.reply(erro('O Invite Tracker esta desligado neste servidor.'));
    // mensagem publica do /invites: responde so para quem clicou; ja efemera: so troca a pagina
    const efemera = !!(i.message && i.message.flags && i.message.flags.has(MessageFlags.Ephemeral));
    if (efemera) await i.deferUpdate(); else await i.deferReply({ flags: [64] });
    if (parts[1] === 'l') {
        if (!/^\d{15,25}$/.test(String(parts[2]))) return i.editReply(erro('Pessoa invalida.'));
        return i.editReply(listaView(guild, parts[2], Number(parts[3])));
    }
    return i.editReply(rankingView(guild, Number(parts[2])));
}

/* ------------------------------------------------------------------ clique nos botoes das mensagens enviadas */
async function clicarBotao(i, client) {
    const [, , gid, bid] = i.customId.split(':');
    const cfg = lerCfg(gid);
    const b = cfg.msg.botoes.concat(cfg.dm.botoes).find((x) => x.id === bid);
    const guild = client.guilds.cache.get(gid);
    if (!b || !guild || !cfg.ativo) return i.reply(erro('Este botao nao esta mais ativo.'));

    if (b.tipo === 'invites') return i.reply(perfilView(guild, i.user, { efemero: true }));

    if (b.tipo === 'resposta') {
        const livro = lerLivro(gid);
        const st = Core.estatisticasDe(livro, lerBonus(gid), i.user.id);
        const vars = Core.montarVars({ membro: dadosUsuario(i.user), guild: dadosGuild(guild), convidador: dadosUsuario(i.user), origem: 'convite', convite: null, stats: st });
        return i.reply(aviso(Core.aplicarVars(b.resposta, vars)));
    }

    if (b.tipo === 'cargo') {
        await i.deferReply({ flags: [64] });
        const role = guild.roles.cache.get(b.cargoId) || await guild.roles.fetch(b.cargoId).catch(() => null);
        if (!role) return i.editReply(erro('O cargo deste botao nao existe mais.'));
        const problema = cargoProblema(guild, role);
        if (problema) return i.editReply(erro(problema));
        const member = await guild.members.fetch(i.user.id).catch(() => null);
        if (!member) return i.editReply(erro('Nao consegui encontrar voce no servidor.'));
        const tem = member.roles.cache.has(role.id);
        try {
            if (tem) await member.roles.remove(role, 'Botao do Invite Tracker');
            else await member.roles.add(role, 'Botao do Invite Tracker');
        } catch (e) {
            console.error('[InviteTracker] cargo:', e && e.message);
            return i.editReply(erro('Nao consegui alterar seu cargo. Avise a staff.'));
        }
        return i.editReply(aviso(`${E('checker', 'sucesso')} Cargo **${cut(role.name, 60)}** ${tem ? 'removido' : 'adicionado'}.`));
    }
    return i.reply(erro('Este botao nao esta mais ativo.'));
}

/* ------------------------------------------------------------------ roteador */
async function handle(i, client) {
    const parts = String(i.customId || '').split(':');
    const area = parts[1];
    try {
        if (area === 'noop') return await i.deferUpdate();
        if (area === 'b') return await clicarBotao(i, client);
        if (area === 'pv') return await i.reply(aviso(`${E('info', 'informacao')} Isto e so uma previa. Os botoes passam a funcionar quando a mensagem for enviada de verdade.`));
        if (area === 'l' || area === 'r') return await telaPublica(i, parts);
        if (area !== 'p' && area !== 'm') return;

        // Painel e formularios: so quem tem permissao (confere de novo, o painel pode ter ficado aberto).
        if (!i.inGuild() || !(await ehAdmin(client, i.user.id))) return await i.reply(erro('Faltam permissoes.'));
        if (i.isModalSubmit()) return await onModal(i, parts);
        if (i.isAnySelectMenu()) return await onSelect(i, parts);
        if (i.isButton()) return await onButton(i, parts, client);
    } catch (e) {
        console.error('[InviteTracker] erro:', e && e.stack || e);
        try {
            const p = erro('Algo deu errado. Tente novamente.');
            if (i.deferred || i.replied) await i.editReply(p); else await i.reply(p);
        } catch { /* interacao expirou */ }
    }
}

/**
 * Leitura rapida dos convites validos, usada pelo sistema de sorteios (exigir X convites para participar).
 * Monta a contagem uma vez so (barato mesmo conferindo milhares de participantes de uma vez).
 * Devolve { ativo, validos(userId) }.
 */
function leitorConvites(guildId) {
    const ativo = !!lerCfg(guildId).ativo;
    const mapa = Core.contarTodos(lerLivro(guildId), lerBonus(guildId));
    return { ativo, validos: (userId) => { const c = mapa.get(String(userId)); return c ? c.validos : 0; } };
}

module.exports = {
    PainelInviteTracker, comandoInvites, handle, leitorConvites,
    aoEntrar, aoSair, aoCriarConvite, aoApagarConvite, iniciar,
    _test: {
        db, estados, lerCfg, salvarCfg, lerLivro, montarPayload, validarMsg, homeView, editorView, botoesView, perfilView, listaView, rankingView,
        processarEntrada, fotografar, prepararGuild, varsExemplo, agendarApagar, varrerApagar, reconciliar, cargoProblema,
    },
};
