'use strict';
/**
 * /anuncios — painel para montar e enviar anuncios pelo bot (substitui o antigo /mensagem).
 *
 * Fluxo: /anuncios abre um painel (efemero, Components V2) onde o admin escolhe canal, formato (V2 / embed / texto puro),
 * escreve o conteudo, ajusta a aparencia (cor, banner, miniatura, rodape) e adiciona botoes:
 *   - link ............. abre um site/convite
 *   - resposta ......... responde (so para quem clicou) com um texto
 *   - cargo ............ da/tira um cargo de quem clicou
 *   - marketplace ...... abre o Marketplace dentro do Discord para quem clicou
 *   - site ............. link direto para o Marketplace no site
 *
 * Regras de interface: nenhum emoji Unicode e nenhum botao sem emoji. Tudo usa os emojis do proprio bot (Emojis.get).
 * customIds: "anun:p:*" (painel), "anun:m:*" (formularios), "anun:b:<id>:<n>" (botao de anuncio ja enviado), "anun:pv:*" (previa).
 * Os botoes com interacao ficam salvos em DataBaseJson/anuncios.json, entao continuam funcionando depois de reiniciar o bot.
 */
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle,
    StringSelectMenuBuilder, ChannelSelectMenuBuilder, ChannelType, PermissionFlagsBits,
    ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
    MediaGalleryBuilder, MediaGalleryItemBuilder, SectionBuilder, ThumbnailBuilder, EmbedBuilder, MessageFlags,
} = require('discord.js');
const { eAuto, eAutoBotao } = require("./EmojiAuto");
const { JsonDatabase } = require('wio.db');
const { Emojis, EmojisHelper, configuracao } = require('../DataBaseJson');
const { res } = require('../res');
const { getPermissions } = require('./PermissionsCache');
const { parseCor, parseUrl, dividirSeparador, checarCanal, TIPOS } = require('./MensagemBot');
const MarketplaceBot = require('./MarketplaceBot');
const { dashboardOrigin, isConfigured: marketplaceConfigurado } = require('../Lib/Marketplace');

const db = new JsonDatabase({ databasePath: './DataBaseJson/anuncios.json' });

/* ------------------------------------------------------------------ limites */
const TTL = 30 * 60_000;       // rascunho some depois de 30 min sem uso
const MAX_BOTOES = 10;         // 2 linhas de 5
const MAX_BLOCOS = 8;          // blocos de texto separados por (separator) em V2 (limite do Discord: 40 componentes por mensagem)
const MAX_COMPONENTES = 40;
const LIM = { content: 2000, embedDesc: 4000, v2Texto: 4000, titulo: 100, rodape: 200, label: 80, resposta: 1800 };

/* ------------------------------------------------------------------ emojis (somente os do bot) */
/** Primeiro emoji do bot que existir entre os nomes. Retorna "<:nome:id>" ou "" se nenhum estiver registrado. */
const E = (...names) => {
    for (const n of names) {
        let v = '';
        try { v = EmojisHelper.get(n) || Emojis.get(n) || ''; } catch { v = ''; }
        if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return '';
};
/** "<:nome:id>" -> { id, name, animated } (formato aceito por botoes e menus). */
const emojiObj = (str) => {
    const m = /^<(a?):(\w{2,32}):(\d{17,20})>$/.exec(String(str || '').trim());
    return m ? { id: m[3], name: m[2], animated: !!m[1] } : undefined;
};
const icone = (b, ...names) => { const e = emojiObj(E(...names)); if (e) b.setEmoji(e); else b.setEmoji(eAutoBotao(b)); return b; };

/* ------------------------------------------------------------------ tipos de botao */
const BOTAO_TIPOS = {
    link:        { nome: 'Botao de link',          desc: 'Abre um site ou convite ao clicar',            icone: ['_rigth_emoji', '_fixe_emoji'] },
    resposta:    { nome: 'Botao de resposta',      desc: 'Responde so para quem clicar',                 icone: ['_messages_emoji', '_text_emoji'] },
    cargo:       { nome: 'Botao de cargo',         desc: 'Da ou tira um cargo de quem clicar',           icone: ['_people_emoji', '_staff_emoji'] },
    marketplace: { nome: 'Marketplace no Discord', desc: 'Abre o Marketplace para quem clicar',          icone: ['_cart_emoji', 'store_emoji', 'sacola2'] },
    site:        { nome: 'Marketplace no site',    desc: 'Link direto para o Marketplace no site',       icone: ['store_emoji', '_cart_emoji', 'sacola2'] },
};
const ESTILOS = {
    azul: 'primary', primary: 'primary', blurple: 'primary',
    cinza: 'secondary', secondary: 'secondary', gray: 'secondary', grey: 'secondary',
    verde: 'success', success: 'success', green: 'success',
    vermelho: 'danger', danger: 'danger', red: 'danger',
};
const ESTILO_BS = { primary: ButtonStyle.Primary, secondary: ButtonStyle.Secondary, success: ButtonStyle.Success, danger: ButtonStyle.Danger };
const ESTILO_NOME = { primary: 'azul', secondary: 'cinza', success: 'verde', danger: 'vermelho' };

// Cargos com poder de moderacao/administracao nunca podem ser entregues por botao (evita escalada de privilegio por engano).
const PERMS_PERIGOSAS = [
    PermissionFlagsBits.Administrator, PermissionFlagsBits.ManageGuild, PermissionFlagsBits.ManageRoles,
    PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ManageWebhooks,
    PermissionFlagsBits.ManageNicknames, PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.KickMembers,
    PermissionFlagsBits.BanMembers, PermissionFlagsBits.MentionEveryone,
];

/* ------------------------------------------------------------------ utilitarios */
const cut = (s, n) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n - 3) + '...' : t; };
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const texto = (content) => ({ type: 10, content: cut(content, 3500) });
const SEP = { type: 14 };
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
const gerarId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const aviso = (msg) => res.main(texto(msg)).with({ flags: [64], allowedMentions: { parse: [] } });
const erro = (msg) => aviso(`${E('negative')} ${msg}`);

const campo = (id, label, style, o = {}) => {
    const t = new TextInputBuilder().setCustomId(id).setLabel(cut(label, 45)).setStyle(style).setRequired(o.required !== false);
    if (o.min) t.setMinLength(o.min);
    if (o.max) t.setMaxLength(o.max);
    if (o.placeholder) t.setPlaceholder(cut(o.placeholder, 100));
    if (o.value) t.setValue(cut(o.value, o.max || 4000));
    return new ActionRowBuilder().addComponents(t);
};
const btn = (id, label, style, ...icons) => icone(new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style), ...icons);
const linkBtn = (label, href, ...icons) => icone(new ButtonBuilder().setEmoji(eAuto("links")).setLabel(label).setStyle(ButtonStyle.Link).setURL(href), ...icons);

/* ------------------------------------------------------------------ rascunhos (por usuario, em memoria) */
const drafts = new Map();
function varrer() { const now = Date.now(); for (const [k, v] of drafts) if (now - v.at > TTL) drafts.delete(k); }
function novoDraft(canal) {
    return { at: Date.now(), canal: canal || null, tipo: 'v2', titulo: '', texto: '', cor: '', banner: '', thumb: '', rodape: '', botoes: [], ultimo: null };
}
function obterDraft(uid, canalPadrao) {
    varrer();
    let d = drafts.get(uid);
    if (!d) { d = novoDraft(canalPadrao); drafts.set(uid, d); }
    d.at = Date.now();
    return d;
}

/* ------------------------------------------------------------------ validacao */
function textoTotal(d) {
    return (d.titulo ? d.titulo.length + 4 : 0) + dividirSeparador(d.texto).reduce((a, b) => a + b.length, 0) + (d.rodape ? d.rodape.length + 4 : 0);
}
function contarComponentesV2(d) {
    const blocos = dividirSeparador(d.texto).length;
    let n = 1;                                   // container
    if (d.banner) n += 2;                        // galeria + item
    n += blocos + Math.max(0, blocos - 1);       // textos + separadores
    if (d.thumb) n += 2;                         // secao + miniatura
    if (d.rodape) n += 2;                        // separador + texto
    if (d.botoes.length) n += 1 + Math.ceil(d.botoes.length / 5) + d.botoes.length; // separador + linhas + botoes
    return n;
}
/** Confere se o conteudo atual pode virar mensagem. Retorna texto do erro ou null. */
function validarConteudo(d) {
    const t = String(d.texto || '').trim();
    if (!t) return 'Defina o texto do anuncio em **Conteudo**.';
    if (d.tipo === 'content') {
        const total = (d.titulo ? d.titulo.length + 4 : 0) + t.length + (d.rodape ? d.rodape.length + 4 : 0);
        if (total > LIM.content) return `O texto puro aceita no maximo ${LIM.content} caracteres contando titulo e rodape (voce usou ${total}).`;
    } else if (d.tipo === 'embed') {
        if (t.length > LIM.embedDesc) return `A descricao do embed aceita no maximo ${LIM.embedDesc} caracteres (voce usou ${t.length}).`;
    } else {
        const blocos = dividirSeparador(t);
        if (blocos.length === 0) return 'O texto so tem separadores. Escreva algum conteudo.';
        if (blocos.length > MAX_BLOCOS) return `Muitos blocos: no maximo ${MAX_BLOCOS} separados por (separator).`;
        const total = textoTotal(d);
        if (total > LIM.v2Texto) return `O texto dos Componentes V2 aceita no maximo ${LIM.v2Texto} caracteres no total, contando titulo e rodape (voce usou ${total}).`;
        if (contarComponentesV2(d) > MAX_COMPONENTES) return 'Essa mensagem passa do limite de componentes do Discord. Tire um item (banner, miniatura, rodape, botoes ou blocos).';
    }
    return null;
}

/* ------------------------------------------------------------------ montagem da mensagem final */
function criarBotao(b, i, { preview, annId }) {
    const btnB = new ButtonBuilder().setLabel(cut(b.label, LIM.label));
    if (b.tipo === 'link' || b.tipo === 'site') btnB.setStyle(ButtonStyle.Link).setURL(b.url);
    else btnB.setStyle(ESTILO_BS[b.estilo] || ButtonStyle.Secondary).setCustomId(preview ? `anun:pv:${i}` : `anun:b:${annId}:${i}`);
    const e = emojiObj(b.emoji) || emojiObj(E(...BOTAO_TIPOS[b.tipo].icone));
    if (e) btnB.setEmoji(e); else btnB.setEmoji(eAutoBotao(btnB));
    return btnB;
}
function linhasDeBotoes(botoes, ctx) {
    return chunk(botoes.map((b, i) => criarBotao(b, i, ctx)), 5).map((g) => new ActionRowBuilder().addComponents(...g));
}
// Sem cor escolhida = sem cor (null): o container V2 vai sem accent color e o embed sem a barra colorida.
// Nao usa mais a cor principal do bot como fallback.
function corFinal(d) {
    const c = parseCor(d.cor);
    return c.ok && c.valor !== null ? c.valor : null;
}
/** Payload pronto para channel.send() (ou followUp, no caso da previa). */
function montarAnuncio(d, { preview = false, annId = '' } = {}) {
    const allowedMentions = { parse: ['users', 'roles'] }; // nunca marca @everyone/@here
    const rows = linhasDeBotoes(d.botoes, { preview, annId });
    const t = String(d.texto || '').trim();

    if (d.tipo === 'content') {
        let c = '';
        if (d.titulo) c += `## ${d.titulo}\n`;
        c += t;
        if (d.rodape) c += `\n-# ${d.rodape}`;
        return { content: c, components: rows, allowedMentions };
    }

    if (d.tipo === 'embed') {
        const e = new EmbedBuilder().setDescription(t);
        if (d.titulo) e.setTitle(d.titulo);
        const cor = corFinal(d);
        if (cor !== null) e.setColor(cor);
        if (d.banner) e.setImage(d.banner);
        if (d.thumb) e.setThumbnail(d.thumb);
        if (d.rodape) e.setFooter({ text: d.rodape });
        return { embeds: [e], components: rows, allowedMentions };
    }

    const c = new ContainerBuilder();
    const cor = corFinal(d);
    if (cor !== null) c.setAccentColor(cor);
    if (d.banner) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(d.banner)));
    const pequeno = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
    dividirSeparador(t).forEach((bloco, i) => {
        if (i > 0) c.addSeparatorComponents(pequeno());
        const conteudo = i === 0 && d.titulo ? `## ${d.titulo}\n${bloco}` : bloco;
        const td = new TextDisplayBuilder().setContent(conteudo);
        if (i === 0 && d.thumb) {
            c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td).setThumbnailAccessory(new ThumbnailBuilder().setURL(d.thumb)));
        } else {
            c.addTextDisplayComponents(td);
        }
    });
    if (d.rodape) {
        c.addSeparatorComponents(pequeno());
        c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${d.rodape}`));
    }
    if (rows.length) {
        c.addSeparatorComponents(new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small));
        c.addActionRowComponents(...rows);
    }
    return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions };
}

/* ------------------------------------------------------------------ telas do painel */
/** Tela padrao: trilha, titulo, corpo, aviso opcional e linhas de componentes (maximo 5). */
function view({ crumb = '', title, body = '', notice = '', rows = [] }) {
    const parts = [texto(`-# Painel > Anuncios${crumb ? ` > ${crumb}` : ''}`), SEP, texto(`### ${title}${body ? `\n${body}` : ''}`)];
    if (notice) parts.push(SEP, texto(notice));
    return res.main(...parts).with({ components: rows.slice(0, 5), flags: [64], allowedMentions: { parse: [] } });
}
const ok = (msg) => `${E('checker')} ${msg}`;
const nok = (msg) => `${E('negative')} ${msg}`;

function resumoBotao(b, i) {
    const e = E(...BOTAO_TIPOS[b.tipo].icone);
    const tag = b.emoji || e;
    const extra = b.tipo === 'cargo' ? ` - ${b.cargoNome ? `@${b.cargoNome}` : 'cargo'}` : (b.tipo === 'link' ? ` - ${cut(b.url.replace(/^https?:\/\//, ''), 40)}` : '');
    return `${tag} **${i + 1}.** ${cut(b.label, 40)} - ${BOTAO_TIPOS[b.tipo].nome}${extra}`;
}

function homeView(d, notice = '') {
    const linhas = [
        `${E('hashtag', '_folder_emoji')} **Canal:** ${d.canal ? `<#${d.canal}>` : 'nao escolhido'}`,
        `${E('_custom_emoji')} **Formato:** ${TIPOS[d.tipo]}`,
        `${E('_text_emoji')} **Titulo:** ${d.titulo ? cut(d.titulo, 60) : 'sem titulo'}`,
        `${E('_messages_emoji')} **Texto:** ${d.texto ? `${d.texto.trim().length} caracteres` : 'nao definido'}`,
        `${E('_pincel_emoji')} **Cor:** ${d.cor ? d.cor : 'sem cor'}`,
        `${E('photo_emoji')} **Banner:** ${d.banner ? 'definido' : 'nenhum'} - **Miniatura:** ${d.thumb ? 'definida' : 'nenhuma'}`,
        `${E('_fixe_emoji')} **Rodape:** ${d.rodape ? cut(d.rodape, 60) : 'nenhum'}`,
        `${E('_ticket_emoji')} **Botoes:** ${d.botoes.length}/${MAX_BOTOES}`,
    ];
    if (d.tipo === 'content') linhas.push(`-# Texto puro usa so titulo, texto, rodape e botoes. Banner, miniatura e cor ficam de fora.`);

    const canalSel = new ChannelSelectMenuBuilder().setCustomId('anun:p:canal').setPlaceholder('Escolha o canal do anuncio')
        .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
    const tipoOpts = [
        ['v2', 'Componentes V2', 'Container moderno, aceita banner e miniatura', ['_custom_emoji']],
        ['embed', 'Embed', 'Mensagem classica com barra colorida', ['_text_emoji']],
        ['content', 'Texto puro', 'So texto, sem caixa', ['_messages_emoji']],
    ].map(([value, label, description, ic]) => {
        const o = { label, description, value, default: d.tipo === value };
        const e = emojiObj(E(...ic));
        if (e) o.emoji = e;
        return o;
    });
    const tipoSel = new StringSelectMenuBuilder().setCustomId('anun:p:tipo').setPlaceholder('Escolha o formato').addOptions(tipoOpts);

    return view({
        title: `${E('_settings_emoji')} Anuncios`,
        body: `Monte o anuncio, confira na previa e envie.\n\n${linhas.join('\n')}`,
        notice,
        rows: [
            row(canalSel),
            row(tipoSel),
            row(
                btn('anun:p:conteudo', 'Conteudo', ButtonStyle.Primary, '_lapis_emoji'),
                btn('anun:p:visual', 'Aparencia', ButtonStyle.Secondary, '_pincel_emoji'),
                btn('anun:p:botoes', 'Botoes', ButtonStyle.Secondary, '_ticket_emoji'),
                btn('anun:p:previa', 'Previa', ButtonStyle.Secondary, '_search_emoji'),
            ),
            row(
                btn('anun:p:enviar', 'Enviar anuncio', ButtonStyle.Success, '_send_emoji'),
                btn('anun:p:limpar', 'Limpar tudo', ButtonStyle.Danger, '_trash_emoji'),
            ),
        ],
    });
}

function botoesView(d, notice = '') {
    const lista = d.botoes.length ? d.botoes.map(resumoBotao).join('\n') : 'Nenhum botao ainda. Use o menu abaixo para adicionar.';
    const rows = [];
    if (d.botoes.length < MAX_BOTOES) {
        const opts = Object.entries(BOTAO_TIPOS).map(([value, t]) => {
            const o = { label: t.nome, description: t.desc, value };
            const e = emojiObj(E(...t.icone));
            if (e) o.emoji = e;
            return o;
        });
        rows.push(row(new StringSelectMenuBuilder().setCustomId('anun:p:add').setPlaceholder('Adicionar botao...').addOptions(opts)));
    }
    if (d.botoes.length) {
        const opts = d.botoes.map((b, i) => {
            const o = { label: cut(`${i + 1}. ${b.label}`, 100), description: BOTAO_TIPOS[b.tipo].nome, value: String(i) };
            const e = emojiObj(E('_trash_emoji'));
            if (e) o.emoji = e;
            return o;
        });
        rows.push(row(new StringSelectMenuBuilder().setCustomId('anun:p:del').setPlaceholder('Remover um botao...').addOptions(opts)));
    }
    const ult = [btn('anun:p:home', 'Voltar', ButtonStyle.Secondary, '_back_emoji')];
    if (d.botoes.length) ult.push(btn('anun:p:delall', 'Remover todos', ButtonStyle.Danger, '_trash_emoji'));
    rows.push(row(...ult));
    return view({
        crumb: 'Botoes',
        title: `${E('_ticket_emoji')} Botoes do anuncio`,
        body: `${lista}\n\n-# ${d.botoes.length}/${MAX_BOTOES} botoes. Link e Marketplace no site abrem um endereco; resposta, cargo e Marketplace no Discord reagem ao clique e continuam funcionando depois que o bot reinicia.`,
        notice,
        rows,
    });
}

/* ------------------------------------------------------------------ formularios */
function modalConteudo(d) {
    const max = d.tipo === 'content' ? LIM.content : d.tipo === 'embed' ? LIM.embedDesc : LIM.v2Texto;
    const m = new ModalBuilder().setCustomId('anun:m:conteudo').setTitle('Conteudo do anuncio');
    m.addComponents(
        campo('titulo', 'Titulo (opcional)', TextInputStyle.Short, { required: false, max: LIM.titulo, value: d.titulo }),
        campo('texto', 'Texto do anuncio', TextInputStyle.Paragraph, {
            max, value: d.texto,
            placeholder: d.tipo === 'v2' ? 'Use (separator) numa linha para criar uma divisoria entre blocos.' : 'Escreva aqui. Pode pular linhas e usar markdown.',
        }),
    );
    return m;
}
function modalVisual(d) {
    const m = new ModalBuilder().setCustomId('anun:m:visual').setTitle('Aparencia do anuncio');
    m.addComponents(
        campo('cor', 'Cor (hex, vazio = sem cor)', TextInputStyle.Short, { required: false, max: 7, placeholder: '#0079cf', value: d.cor }),
        campo('banner', 'Banner (link da imagem, opcional)', TextInputStyle.Short, { required: false, max: 500, placeholder: 'https://...', value: d.banner }),
        campo('thumb', 'Miniatura (link da imagem, opcional)', TextInputStyle.Short, { required: false, max: 500, placeholder: 'https://...', value: d.thumb }),
        campo('rodape', 'Rodape (opcional)', TextInputStyle.Short, { required: false, max: LIM.rodape, value: d.rodape }),
    );
    return m;
}
function modalAdicionar(tipo) {
    const m = new ModalBuilder().setCustomId(`anun:m:add:${tipo}`).setTitle(cut(BOTAO_TIPOS[tipo].nome, 45));
    const emojiCampo = () => campo('emoji', 'Emoji do botao (opcional)', TextInputStyle.Short, { required: false, max: 80, placeholder: 'nome de um emoji do bot, ex: _cart_emoji' });
    const corCampo = () => campo('cor', 'Cor (azul, cinza, verde, vermelho)', TextInputStyle.Short, { required: false, max: 12, placeholder: 'cinza' });
    if (tipo === 'link') {
        m.addComponents(
            campo('label', 'Texto do botao', TextInputStyle.Short, { max: LIM.label }),
            campo('url', 'Link (https://...)', TextInputStyle.Short, { max: 500, placeholder: 'https://discord.gg/...' }),
            emojiCampo(),
        );
    } else if (tipo === 'resposta') {
        m.addComponents(
            campo('label', 'Texto do botao', TextInputStyle.Short, { max: LIM.label }),
            campo('resposta', 'Resposta (so quem clicou ve)', TextInputStyle.Paragraph, { max: LIM.resposta }),
            emojiCampo(), corCampo(),
        );
    } else if (tipo === 'cargo') {
        m.addComponents(
            campo('label', 'Texto do botao', TextInputStyle.Short, { max: LIM.label }),
            campo('cargo', 'Cargo (ID, mencao ou nome exato)', TextInputStyle.Short, { max: 100, placeholder: '123456789012345678' }),
            emojiCampo(), corCampo(),
        );
    } else if (tipo === 'marketplace') {
        m.addComponents(
            campo('label', 'Texto do botao', TextInputStyle.Short, { required: false, max: LIM.label, placeholder: 'Marketplace' }),
            corCampo(),
        );
    } else {
        m.addComponents(campo('label', 'Texto do botao', TextInputStyle.Short, { required: false, max: LIM.label, placeholder: 'Marketplace' }));
    }
    return m;
}

/* ------------------------------------------------------------------ interpretacao dos formularios */
/** Emoji do botao: so emoji do bot (nome registrado) ou emoji customizado "<:nome:id>". Unicode e recusado. */
function lerEmoji(input) {
    const t = String(input ?? '').trim();
    if (!t) return { ok: true, valor: '' };
    if (/^<a?:\w{2,32}:\d{17,20}>$/.test(t)) return { ok: true, valor: t };
    const porNome = E(t, `${t}_emoji`);
    if (porNome) return { ok: true, valor: porNome };
    return { ok: false };
}
function lerEstilo(input, padrao) {
    const t = norm(input);
    if (!t) return padrao;
    return ESTILOS[t] || null;
}
async function resolverCargo(guild, input) {
    const t = String(input ?? '').trim();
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

/* ------------------------------------------------------------------ acoes do painel */
async function ehAdmin(client, uid) {
    const perm = await getPermissions(client.user.id);
    return !(perm === null || !perm.includes(uid));
}

async function abrir(interaction) {
    const d = obterDraft(interaction.user.id, interaction.channelId);
    const canalOpt = interaction.options && interaction.options.getChannel ? interaction.options.getChannel('canal') : null;
    if (canalOpt) d.canal = canalOpt.id;
    return interaction.reply(homeView(d));
}

async function enviar(i, d) {
    const falha = validarConteudo(d);
    if (falha) return i.editReply(homeView(d, nok(falha)));
    if (!d.canal) return i.editReply(homeView(d, nok('Escolha o canal do anuncio.')));
    const canal = i.guild.channels.cache.get(d.canal) || await i.guild.channels.fetch(d.canal).catch(() => null);
    if (!canal) return i.editReply(homeView(d, nok('Nao encontrei o canal escolhido. Ele foi apagado?')));
    const erroCanal = checarCanal(canal);
    if (erroCanal) return i.editReply(homeView(d, nok(erroCanal)));

    const annId = gerarId();
    let enviada;
    try {
        enviada = await canal.send(montarAnuncio(d, { annId }));
    } catch (e) {
        console.error('[/anuncios] Falha ao enviar:', e && e.message);
        const motivo = e && e.code === 50013 ? 'Sem permissao para enviar nesse canal.'
            : e && e.code === 50035 ? 'O Discord recusou a mensagem. Confira os links (banner, miniatura, botoes) e os emojis dos botoes.'
            : 'Nao foi possivel enviar o anuncio.';
        return i.editReply(homeView(d, nok(motivo)));
    }
    if (d.botoes.some((b) => b.tipo !== 'link' && b.tipo !== 'site')) {
        db.set(`anuncios.${annId}`, { guild: i.guild.id, canal: canal.id, msg: enviada.id, autor: i.user.id, em: Date.now(), botoes: d.botoes });
    }
    d.ultimo = enviada.url;
    return i.editReply(view({
        title: `${E('checker')} Anuncio enviado`,
        body: `Enviado em ${canal}.`,
        rows: [row(
            linkBtn('Ver anuncio', enviada.url, '_search_emoji'),
            btn('anun:p:home', 'Editar de novo', ButtonStyle.Secondary, '_lapis_emoji'),
            btn('anun:p:novo', 'Novo anuncio', ButtonStyle.Primary, '_add_emoji'),
        )],
    }));
}

async function onButton(i, parts) {
    const a = parts[2];
    const d = obterDraft(i.user.id, i.channelId);
    // Botoes que abrem formulario precisam responder na hora (sem defer).
    if (a === 'conteudo') return i.showModal(modalConteudo(d));
    if (a === 'visual') return i.showModal(modalVisual(d));

    await i.deferUpdate();
    if (a === 'home') return i.editReply(homeView(d));
    if (a === 'botoes') return i.editReply(botoesView(d));
    if (a === 'delall') { d.botoes = []; return i.editReply(botoesView(d, ok('Botoes removidos.'))); }
    if (a === 'limpar') {
        const { canal, tipo } = d;
        Object.assign(d, novoDraft(canal), { tipo, at: Date.now() });
        return i.editReply(homeView(d, ok('Rascunho limpo.')));
    }
    if (a === 'novo') {
        const { canal, tipo } = d;
        Object.assign(d, novoDraft(canal), { tipo, at: Date.now() });
        return i.editReply(homeView(d, ok('Novo rascunho em branco.')));
    }
    if (a === 'previa') {
        const falha = validarConteudo(d);
        if (falha) return i.editReply(homeView(d, nok(falha)));
        const payload = montarAnuncio(d, { preview: true });
        const flags = d.tipo === 'v2' ? (MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral) : MessageFlags.Ephemeral;
        try {
            await i.followUp({ ...payload, flags });
        } catch (e) {
            console.error('[/anuncios] Falha na previa:', e && e.message);
            return i.editReply(homeView(d, nok('O Discord recusou a previa. Confira os links (banner, miniatura, botoes) e os emojis dos botoes.')));
        }
        return;
    }
    if (a === 'enviar') return enviar(i, d);
}

async function onSelect(i, parts) {
    const a = parts[2];
    const d = obterDraft(i.user.id, i.channelId);
    if (a === 'add') {
        const tipo = i.values[0];
        if (!BOTAO_TIPOS[tipo]) return i.reply(erro('Tipo de botao invalido.'));
        if (d.botoes.length >= MAX_BOTOES) return i.reply(erro(`Limite de ${MAX_BOTOES} botoes atingido.`));
        return i.showModal(modalAdicionar(tipo));
    }
    await i.deferUpdate();
    if (a === 'canal') { d.canal = i.values[0]; return i.editReply(homeView(d)); }
    if (a === 'tipo') {
        if (!TIPOS[i.values[0]]) return i.editReply(homeView(d, nok('Formato invalido.')));
        d.tipo = i.values[0];
        return i.editReply(homeView(d));
    }
    if (a === 'del') {
        const idx = Number(i.values[0]);
        if (Number.isInteger(idx) && d.botoes[idx]) { const [r] = d.botoes.splice(idx, 1); return i.editReply(botoesView(d, ok(`Botao **${cut(r.label, 40)}** removido.`))); }
        return i.editReply(botoesView(d, nok('Botao nao encontrado.')));
    }
}

async function onModal(i, parts) {
    const d = obterDraft(i.user.id, i.channelId);
    const f = (k) => { try { return i.fields.getTextInputValue(k); } catch { return ''; } };
    if (typeof i.isFromMessage === 'function' && i.isFromMessage()) await i.deferUpdate(); else await i.deferReply({ flags: [64] });
    const kind = parts[2];

    if (kind === 'conteudo') {
        const titulo = f('titulo').trim();
        const t = f('texto').trim();
        const prov = { ...d, titulo, texto: t };
        const falha = validarConteudo(prov);
        if (falha && !/Defina o texto/.test(falha)) return i.editReply(homeView(d, nok(falha)));
        d.titulo = titulo; d.texto = t;
        return i.editReply(homeView(d, ok('Conteudo salvo.')));
    }

    if (kind === 'visual') {
        const cor = f('cor').trim();
        const c = parseCor(cor);
        if (!c.ok) return i.editReply(homeView(d, nok('Cor invalida. Use o formato hex, por exemplo `#0079cf`.')));
        const banner = parseUrl(f('banner'));
        if (!banner.ok) return i.editReply(homeView(d, nok('Link do banner invalido. Use um link completo que comece com `https://`.')));
        const thumb = parseUrl(f('thumb'));
        if (!thumb.ok) return i.editReply(homeView(d, nok('Link da miniatura invalido. Use um link completo que comece com `https://`.')));
        const rodape = f('rodape').trim();
        if (rodape.length > LIM.rodape) return i.editReply(homeView(d, nok(`O rodape aceita no maximo ${LIM.rodape} caracteres.`)));
        d.cor = cor ? (cor.startsWith('#') ? cor : `#${cor}`) : '';
        d.banner = banner.valor || ''; d.thumb = thumb.valor || ''; d.rodape = rodape;
        return i.editReply(homeView(d, ok('Aparencia salva.')));
    }

    if (kind === 'add') {
        const tipo = parts[3];
        if (!BOTAO_TIPOS[tipo]) return i.editReply(botoesView(d, nok('Tipo de botao invalido.')));
        if (d.botoes.length >= MAX_BOTOES) return i.editReply(botoesView(d, nok(`Limite de ${MAX_BOTOES} botoes atingido.`)));
        const falhar = (m) => i.editReply(botoesView(d, nok(m)));

        const label = f('label').trim() || ((tipo === 'marketplace' || tipo === 'site') ? 'Marketplace' : '');
        if (!label) return falhar('O botao precisa de um texto.');
        const rec = { tipo, label: cut(label, LIM.label), emoji: '', estilo: 'secondary' };

        if (tipo === 'link' || tipo === 'resposta' || tipo === 'cargo') {
            const em = lerEmoji(f('emoji'));
            if (!em.ok) return falhar('Emoji invalido. Use o nome de um emoji do bot (ex.: `_cart_emoji`) ou um emoji customizado `<:nome:id>`. Emoji Unicode nao e aceito.');
            rec.emoji = em.valor;
        }
        if (tipo !== 'link' && tipo !== 'site') {
            const es = lerEstilo(f('cor'), tipo === 'marketplace' ? 'success' : 'secondary');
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
            const role = await resolverCargo(i.guild, f('cargo'));
            const problema = cargoProblema(i.guild, role);
            if (problema) return falhar(problema);
            rec.cargoId = role.id; rec.cargoNome = cut(role.name, 60);
        } else if (tipo === 'marketplace') {
            if (!marketplaceConfigurado()) return falhar('O Marketplace nao esta configurado neste bot.');
        } else {
            const origem = dashboardOrigin();
            if (!origem) return falhar('O Marketplace nao esta configurado neste bot.');
            rec.url = `${origem}/marketplace`;
        }
        d.botoes.push(rec);
        return i.editReply(botoesView(d, ok(`Botao **${cut(rec.label, 40)}** adicionado.`)));
    }
}

/* ------------------------------------------------------------------ clique nos botoes dos anuncios enviados */
async function clicarBotao(i) {
    const [, , annId, idxS] = i.customId.split(':');
    const reg = db.get(`anuncios.${annId}`);
    const b = reg && Array.isArray(reg.botoes) ? reg.botoes[Number(idxS)] : null;
    if (!b || !i.inGuild() || reg.guild !== i.guildId) return i.reply(erro('Este botao nao esta mais ativo.'));

    if (b.tipo === 'resposta') {
        return i.reply(aviso(b.resposta));
    }
    if (b.tipo === 'marketplace') {
        if (!marketplaceConfigurado()) return i.reply(erro('O Marketplace nao esta disponivel no momento.'));
        return MarketplaceBot.open(i);
    }
    if (b.tipo === 'cargo') {
        await i.deferReply({ flags: [64] });
        const guild = i.guild;
        const role = guild.roles.cache.get(b.cargoId) || await guild.roles.fetch(b.cargoId).catch(() => null);
        if (!role) return i.editReply(erro('O cargo deste botao nao existe mais.'));
        const problema = cargoProblema(guild, role);
        if (problema) return i.editReply(erro(problema));
        const member = await guild.members.fetch(i.user.id).catch(() => null);
        if (!member) return i.editReply(erro('Nao consegui encontrar voce no servidor.'));
        const tem = member.roles.cache.has(role.id);
        try {
            if (tem) await member.roles.remove(role, 'Botao de anuncio');
            else await member.roles.add(role, 'Botao de anuncio');
        } catch (e) {
            console.error('[/anuncios] cargo:', e && e.message);
            return i.editReply(erro('Nao consegui alterar seu cargo. Avise a staff.'));
        }
        return i.editReply(aviso(`${E('checker')} Cargo **${cut(role.name, 60)}** ${tem ? 'removido' : 'adicionado'}.`));
    }
    return i.reply(erro('Este botao nao esta mais ativo.'));
}

/** Guarda os botoes com interacao de um anuncio ja enviado (resposta, cargo, Marketplace), para continuarem funcionando apos reiniciar. */
function registrarBotoes(annId, { guildId, canalId, mensagemId, autorId, botoes }) {
    if (!Array.isArray(botoes) || !botoes.some((b) => b.tipo !== 'link' && b.tipo !== 'site')) return;
    db.set(`anuncios.${annId}`, { guild: guildId, canal: canalId, msg: mensagemId, autor: autorId || 'dashboard', em: Date.now(), botoes });
}

/* ------------------------------------------------------------------ roteador */
async function handle(i, client) {
    const parts = String(i.customId || '').split(':');
    const area = parts[1];
    try {
        if (area === 'b') return await clicarBotao(i);
        if (area === 'pv') return await i.reply(aviso(`${E('info', 'sinal')} Isto e so uma previa. Os botoes passam a funcionar depois que o anuncio for enviado.`));
        if (area !== 'p' && area !== 'm') return;

        // Painel e formularios: so quem tem permissao (confere de novo, o painel pode ter ficado aberto).
        if (!i.inGuild() || !(await ehAdmin(client, i.user.id))) return await i.reply(erro('Faltam permissoes.'));
        if (i.isModalSubmit()) return await onModal(i, parts);
        if (i.isChannelSelectMenu() || i.isStringSelectMenu()) return await onSelect(i, parts);
        if (i.isButton()) return await onButton(i, parts);
    } catch (e) {
        console.error('[/anuncios] erro:', e && e.stack || e);
        try {
            const p = erro('Algo deu errado. Tente novamente.');
            if (i.deferred || i.replied) await i.editReply(p); else await i.reply(p);
        } catch { /* interacao expirou */ }
    }
}

module.exports = {
    abrir, handle, ehAdmin, montarAnuncio, validarConteudo,
    // Usados pela Dashboard (Lib/DashboardCatalogMore + DashboardActions) para montar os mesmos botoes do /anuncios.
    lerEmoji, lerEstilo, cargoProblema, BOTAO_TIPOS, MAX_BOTOES, gerarId, registrarBotoes,
    _test: { drafts, db, lerEmoji, lerEstilo, cargoProblema, resolverCargo, contarComponentesV2, BOTAO_TIPOS, E },
};
