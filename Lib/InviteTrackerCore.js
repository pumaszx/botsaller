'use strict';
/**
 * Invite Tracker - logica pura (sem Discord e sem disco), para ser testada com tests/invite-tracker.test.js.
 *
 * Modelo de dados (guardado por Functions/InviteTracker.js em DataBaseJson/invitetracker.json):
 *   cfg_<guildId>  -> configuracao (ver configPadrao)
 *   mem_<guildId>  -> livro de entradas { <memberId>: { inv, cod, origem, em, ultima, saiu, fake, voltou } }
 *   bon_<guildId>  -> bonus manual { <userId>: numero }
 *   pend           -> mensagens de boas-vindas que ainda precisam ser apagadas { <msgId>: { c, q, t } }
 *
 * Regra de contagem: cada pessoa conta UMA vez para quem a convidou (sair e voltar pelo mesmo convidador nao soma de novo).
 *   convites validos = convidados que ainda estao no servidor (e nao sao fake) + bonus
 */

/* ------------------------------------------------------------------ configuracao */
const MAX_BOTOES = 10;
const MAX_APAGAR = 7 * 24 * 3600;   // 7 dias
const MIN_APAGAR = 3;

function mensagemPadrao(tipo) {
    if (tipo === 'dm') {
        return {
            tipo: 'v2',
            titulo: 'Bem-vindo(a) ao {server}!',
            texto: 'Ola {member.name}, que bom ter voce aqui!\n(separator)\nQuem te convidou foi {inviter.name}.',
            cor: '', banner: '', thumb: '{server.icon}', rodape: '', botoes: [],
        };
    }
    return {
        tipo: 'v2',
        titulo: 'Bem-vindo(a) ao {server}!',
        texto: '{member} acabou de entrar no servidor.\n(separator)\nConvidado por {inviter}, que agora tem **{inviter.invites}** convites.',
        cor: '', banner: '', thumb: '{member.avatar}', rodape: 'Agora somos {membercount} membros', botoes: [],
    };
}

function configPadrao() {
    return {
        ativo: false,          // rastreamento ligado (conta convites e envia as mensagens)
        msgAtiva: true,        // envia a mensagem no canal
        canal: null,
        apagar: 0,             // segundos ate apagar a mensagem do canal; 0 = fica la
        msg: mensagemPadrao('canal'),
        dm: Object.assign(mensagemPadrao('dm'), { ativa: false }),
        fake: { ativo: false, dias: 7 },
    };
}

function mesclarMsg(base, salvo) {
    const r = Object.assign({}, base, salvo && typeof salvo === 'object' ? salvo : {});
    r.botoes = Array.isArray(r.botoes) ? r.botoes.filter((b) => b && typeof b === 'object') : [];
    if (!['v2', 'embed', 'content'].includes(r.tipo)) r.tipo = 'v2';
    for (const k of ['titulo', 'texto', 'cor', 'banner', 'thumb', 'rodape']) r[k] = typeof r[k] === 'string' ? r[k] : '';
    return r;
}

/** Junta o que esta salvo com o padrao (campos novos aparecem sozinhos, sem quebrar configuracoes antigas). */
function normalizarCfg(raw) {
    const base = configPadrao();
    const r = raw && typeof raw === 'object' ? raw : {};
    const apagar = Number(r.apagar);
    const dm = mesclarMsg(base.dm, r.dm);
    dm.ativa = !!(r.dm && r.dm.ativa);
    const fake = Object.assign({}, base.fake, r.fake && typeof r.fake === 'object' ? r.fake : {});
    fake.ativo = !!fake.ativo;
    fake.dias = Math.min(365, Math.max(1, Math.floor(Number(fake.dias)) || base.fake.dias));
    return {
        ativo: !!r.ativo,
        msgAtiva: r.msgAtiva !== false,
        canal: typeof r.canal === 'string' && r.canal ? r.canal : null,
        apagar: Number.isFinite(apagar) && apagar > 0 ? Math.min(MAX_APAGAR, Math.floor(apagar)) : 0,
        msg: mesclarMsg(base.msg, r.msg),
        dm,
        fake,
    };
}

/* ------------------------------------------------------------------ emoji livre (Unicode, <:nome:id> ou so o ID) */
const RE_CUSTOM = /^<(a?):([A-Za-z0-9_]{2,32}):(\d{17,20})>$/;
const RE_ID = /^\d{17,20}$/;
const RE_UNICODE = /^(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*\uFE0F?)$/u;

/** Valida o emoji digitado. Retorna { ok, valor } com o valor ja normalizado ('' = sem emoji). */
function lerEmoji(input) {
    const t = String(input == null ? '' : input).trim();
    if (!t) return { ok: true, valor: '' };
    if (RE_CUSTOM.test(t)) return { ok: true, valor: t };
    if (RE_ID.test(t)) return { ok: true, valor: t };
    if (RE_UNICODE.test(t)) return { ok: true, valor: t };
    return { ok: false, valor: '' };
}

/** Valor salvo -> objeto aceito pelo setEmoji() de botoes e menus (ou undefined). */
function emojiParaObjeto(valor) {
    const t = String(valor == null ? '' : valor).trim();
    if (!t) return undefined;
    let m = RE_CUSTOM.exec(t);
    if (m) return { id: m[3], name: m[2], animated: !!m[1] };
    if (RE_ID.test(t)) return { id: t };
    return RE_UNICODE.test(t) ? { name: t } : undefined;
}

/* ------------------------------------------------------------------ tempo para apagar a mensagem */
/** "30", "30s", "5m", "2h", "1d", "1h30m", "0"/"nunca" -> segundos. */
function lerDuracao(input) {
    const t = String(input == null ? '' : input).trim().toLowerCase().replace(/\s+/g, '');
    if (!t) return { ok: false, erro: 'Informe um tempo, por exemplo `30s`, `5m` ou `2h`.' };
    if (['0', 'nunca', 'nao', 'off', 'fica', 'ficar'].includes(t)) return { ok: true, valor: 0 };
    let seg;
    if (/^\d+$/.test(t)) {
        seg = Number(t);
    } else {
        const resto = t.replace(/(\d+)([dhms])/g, '');
        if (resto !== '' || !/\d+[dhms]/.test(t)) return { ok: false, erro: 'Tempo invalido. Use algo como `30s`, `5m`, `2h`, `1d` ou `1h30m`.' };
        const mult = { d: 86400, h: 3600, m: 60, s: 1 };
        seg = 0;
        t.replace(/(\d+)([dhms])/g, (_, n, u) => { seg += Number(n) * mult[u]; return ''; });
    }
    if (seg < MIN_APAGAR) return { ok: false, erro: `O minimo e ${MIN_APAGAR} segundos (ou 0 para a mensagem ficar no canal).` };
    if (seg > MAX_APAGAR) return { ok: false, erro: 'O maximo e 7 dias.' };
    return { ok: true, valor: seg };
}

function formatarDuracao(seg) {
    seg = Math.floor(Number(seg) || 0);
    if (seg <= 0) return 'Nunca (a mensagem fica no canal)';
    const partes = [];
    const d = Math.floor(seg / 86400), h = Math.floor((seg % 86400) / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60;
    if (d) partes.push(`${d}d`);
    if (h) partes.push(`${h}h`);
    if (m) partes.push(`${m}min`);
    if (s) partes.push(`${s}s`);
    return `Apaga apos ${partes.join(' ')}`;
}

/* ------------------------------------------------------------------ variaveis das mensagens */
const VARIAVEIS = [
    ['{member}', 'Menciona quem entrou'],
    ['{member.name}', 'Nome de quem entrou'],
    ['{member.id}', 'ID de quem entrou'],
    ['{member.avatar}', 'Foto de quem entrou (link; use na miniatura)'],
    ['{member.created}', 'Data em que a conta foi criada'],
    ['{member.age}', 'Idade da conta em dias'],
    ['{inviter}', 'Menciona quem convidou'],
    ['{inviter.name}', 'Nome de quem convidou'],
    ['{inviter.id}', 'ID de quem convidou'],
    ['{inviter.avatar}', 'Foto de quem convidou (link; use na miniatura)'],
    ['{inviter.invites}', 'Convites validos de quem convidou'],
    ['{inviter.total}', 'Total de entradas trazidas por quem convidou'],
    ['{inviter.left}', 'Quantos dos convidados ja sairam'],
    ['{inviter.fake}', 'Quantos convidados foram marcados como fake'],
    ['{inviter.bonus}', 'Bonus de convites de quem convidou'],
    ['{invite.code}', 'Codigo do convite usado'],
    ['{invite.url}', 'Link do convite usado'],
    ['{invite.uses}', 'Quantas vezes esse convite ja foi usado'],
    ['{origin}', 'Texto pronto com a origem da entrada'],
    ['{server}', 'Nome do servidor'],
    ['{server.id}', 'ID do servidor'],
    ['{server.icon}', 'Icone do servidor (link; use na miniatura)'],
    ['{membercount}', 'Quantidade de membros do servidor'],
    ['(separator)', 'So em Componentes V2: linha separadora entre blocos'],
];

/** Troca {variaveis} pelo valor. Variavel desconhecida fica como o usuario escreveu. */
function aplicarVars(texto, vars) {
    const v = vars || {};
    return String(texto == null ? '' : texto).replace(/\{([A-Za-z_.]+)\}/g, (m, k) => {
        const chave = k.toLowerCase();
        return Object.prototype.hasOwnProperty.call(v, chave) ? String(v[chave]) : m;
    });
}

/** Protege o nome contra markdown (para um nome como "**x**" nao formatar a mensagem). */
function escaparMarkdown(s) {
    return String(s == null ? '' : s).replace(/([\\*_~`|>#\[\]()-])/g, '\\$1').replace(/@/g, '@\u200b');
}

/**
 * Monta o mapa de variaveis. Entrada em dados simples:
 *  membro: { id, username, nome, avatar, criadoEm }  (criadoEm em ms)
 *  guild:  { id, nome, icone, membros }
 *  convidador: { id, username, nome, avatar } | null
 *  origem: 'convite' | 'vanity' | 'desconhecido'
 *  convite: { codigo, usos } | null
 *  stats: { validos, entradas, saiu, fake, bonus } | null
 */
function montarVars({ membro, guild, convidador, origem, convite, stats, agora, cru }) {
    // cru = true: nomes sem escape de markdown (para textos que nao renderizam markdown, como o rodape de embed)
    const esc = cru ? (x) => String(x == null ? '' : x) : escaparMarkdown;
    const t = Number.isFinite(agora) ? agora : Date.now();
    const s = stats || { validos: 0, entradas: 0, saiu: 0, fake: 0, bonus: 0 };
    const criado = membro.criadoEm ? Math.floor(membro.criadoEm / 1000) : null;
    const idade = membro.criadoEm ? Math.max(0, Math.floor((t - membro.criadoEm) / 86400000)) : 0;
    const semConvidador = origem === 'vanity' ? 'URL personalizada' : 'Desconhecido';
    let origemTxt;
    if (convidador) origemTxt = `Convite de <@${convidador.id}>`;
    else if (origem === 'vanity') origemTxt = 'URL personalizada do servidor';
    else origemTxt = 'Origem desconhecida';
    const cod = convite && convite.codigo ? convite.codigo : '';
    return {
        'member': `<@${membro.id}>`,
        'member.name': esc(membro.nome || membro.username),
        'member.id': membro.id,
        'member.avatar': membro.avatar || '',
        'member.created': criado ? `<t:${criado}:D>` : '',
        'member.age': String(idade),
        'inviter': convidador ? `<@${convidador.id}>` : semConvidador,
        'inviter.name': convidador ? esc(convidador.nome || convidador.username) : semConvidador,
        'inviter.id': convidador ? convidador.id : '',
        'inviter.avatar': convidador ? (convidador.avatar || '') : '',
        'inviter.invites': String(s.validos || 0),
        'inviter.total': String(s.entradas || 0),
        'inviter.left': String(s.saiu || 0),
        'inviter.fake': String(s.fake || 0),
        'inviter.bonus': String(s.bonus || 0),
        'invite.code': cod,
        'invite.url': cod ? `https://discord.gg/${cod}` : '',
        'invite.uses': convite && convite.usos != null ? String(convite.usos) : '',
        'origin': origemTxt,
        'server': esc(guild.nome),
        'server.name': esc(guild.nome),
        'server.id': guild.id,
        'server.icon': guild.icone || '',
        'membercount': String(guild.membros || 0),
    };
}

/* ------------------------------------------------------------------ descobrir qual convite foi usado */
/**
 * Compara a "foto" dos convites de antes e de depois da entrada.
 *  antes/depois: { invites: { [codigo]: { uses, max, inviter } }, vanity: number|null, vanityCodigo }
 *  pendentes: creditos que sobraram de entradas simultaneas [{ origem, codigo, inviter, usos, ate }]
 * Retorna { resultado: { origem, codigo, inviter, usos }, pendentes }.
 *
 * Casos tratados: convite que subiu de usos; convite criado e usado antes do cache; URL personalizada (vanity);
 * convite de uso limitado que foi apagado ao ser usado pela ultima vez; varias entradas ao mesmo tempo.
 */
function resolverEntrada(antes, depois, pendentes, agora) {
    const t = Number.isFinite(agora) ? agora : Date.now();
    const vivos = (Array.isArray(pendentes) ? pendentes : []).filter((p) => p && p.ate > t);
    const desconhecido = { origem: 'desconhecido', codigo: null, inviter: null, usos: null };

    let novos = [];
    if (antes && depois) {
        const a = antes.invites || {};
        const d = depois.invites || {};
        for (const codigo of Object.keys(d)) {
            const prev = a[codigo] ? (a[codigo].uses || 0) : 0;
            const agoraUsos = d[codigo].uses || 0;
            for (let i = 0; i < agoraUsos - prev; i++) {
                novos.push({ origem: 'convite', codigo, inviter: d[codigo].inviter || null, usos: prev + i + 1 });
            }
        }
        if (depois.vanity != null && antes.vanity != null) {
            for (let i = 0; i < depois.vanity - antes.vanity; i++) {
                novos.push({ origem: 'vanity', codigo: depois.vanityCodigo || null, inviter: null, usos: antes.vanity + i + 1 });
            }
        }
        // convite limitado que sumiu na ultima utilizacao
        if (novos.length === 0 && vivos.length === 0) {
            const sumidos = Object.keys(a).filter((c) => !d[c] && a[c].max > 0 && (a[c].uses || 0) + 1 >= a[c].max);
            if (sumidos.length === 1) {
                const c = sumidos[0];
                novos.push({ origem: 'convite', codigo: c, inviter: a[c].inviter || null, usos: a[c].max });
            }
        }
    }

    const fila = vivos.concat(novos.map((n) => Object.assign({ ate: t + 60000 }, n)));
    if (fila.length === 0) return { resultado: desconhecido, pendentes: [] };
    const escolhido = fila.shift();
    return {
        resultado: { origem: escolhido.origem, codigo: escolhido.codigo, inviter: escolhido.inviter, usos: escolhido.usos },
        pendentes: fila,
    };
}

/* ------------------------------------------------------------------ livro de entradas e contagem */
/**
 * Atualiza o registro de quem entrou.
 * Retorna { registro, origem, tipo } onde tipo = 'novo' | 'voltou' | 'trocou' | 'desconhecido'.
 * registro e null quando a origem e desconhecida e nao ha historico dessa pessoa.
 */
function registrarEntrada(anterior, membroId, resultado, { agora, fake } = {}) {
    const t = Number.isFinite(agora) ? agora : Date.now();
    if (!resultado || resultado.origem === 'desconhecido') {
        if (!anterior) return { registro: null, origem: 'desconhecido', tipo: 'desconhecido' };
        // volta sem origem identificada: mantem quem convidou da primeira vez
        const reg = Object.assign({}, anterior, { saiu: false, voltou: (anterior.voltou || 0) + 1, ultima: t });
        return { registro: reg, origem: anterior.inv ? 'convite' : (anterior.origem || 'desconhecido'), tipo: 'voltou' };
    }
    let inv = resultado.inviter || null;
    if (inv === membroId) inv = null;
    const reg = {
        inv,
        cod: resultado.codigo || null,
        origem: resultado.origem,
        em: t,
        ultima: t,
        saiu: false,
        fake: !!fake,
        voltou: anterior ? (anterior.voltou || 0) + 1 : 0,
    };
    let tipo = anterior ? 'trocou' : 'novo';
    if (anterior && anterior.inv === inv) {
        reg.em = anterior.em || t;
        reg.fake = !!anterior.fake;      // nao vira fake depois de ja ter sido contado como valido
        tipo = 'voltou';
    }
    return { registro: reg, origem: resultado.origem, tipo };
}

function contagemVazia() { return { entradas: 0, saiu: 0, fake: 0, ativos: 0, bonus: 0, validos: 0 }; }

function fecharContagem(c) {
    c.validos = c.ativos + c.bonus;
    return c;
}

/** Mapa convidadorId -> contagem, em uma passada so no livro. */
function contarTodos(livro, bonus) {
    const mapa = new Map();
    const pegar = (id) => { if (!mapa.has(id)) mapa.set(id, contagemVazia()); return mapa.get(id); };
    for (const rec of Object.values(livro || {})) {
        if (!rec || !rec.inv) continue;
        const c = pegar(rec.inv);
        c.entradas++;
        if (rec.fake) c.fake++;
        else if (rec.saiu) c.saiu++;
        else c.ativos++;
    }
    for (const [id, n] of Object.entries(bonus || {})) {
        const v = Math.trunc(Number(n));
        if (!v) continue;
        pegar(id).bonus = v;
    }
    for (const c of mapa.values()) fecharContagem(c);
    return mapa;
}

function estatisticasDe(livro, bonus, userId) {
    if (!userId) return fecharContagem(contagemVazia());
    return contarTodos(livro, bonus).get(userId) || fecharContagem(contagemVazia());
}

/** Lista ordenada (mais convites validos primeiro). */
function ranking(livro, bonus) {
    const out = [];
    for (const [id, c] of contarTodos(livro, bonus)) out.push(Object.assign({ id }, c));
    out.sort((x, y) => (y.validos - x.validos) || (y.entradas - x.entradas) || (x.id < y.id ? -1 : 1));
    return out;
}

/** Posicao (1 = melhor) ou null se a pessoa ainda nao tem nada contado. */
function posicaoNoRanking(lista, userId) {
    const i = lista.findIndex((r) => r.id === userId);
    return i === -1 ? null : i + 1;
}

/** Quem essa pessoa convidou, mais recentes primeiro. */
function convidadosDe(livro, userId) {
    const out = [];
    for (const [id, rec] of Object.entries(livro || {})) {
        if (rec && rec.inv === userId) out.push(Object.assign({ id }, rec));
    }
    out.sort((a, b) => (b.em || 0) - (a.em || 0));
    return out;
}

function statusDoConvidado(rec) {
    if (rec.fake) return 'fake';
    return rec.saiu ? 'saiu' : 'no servidor';
}

/** Separa a lista em paginas; a pagina pedida e ajustada para ficar dentro do limite. */
function paginar(lista, pagina, porPagina) {
    const total = Math.max(1, Math.ceil(lista.length / porPagina));
    const p = Math.min(Math.max(0, Math.floor(Number(pagina)) || 0), total - 1);
    return { pagina: p, total, itens: lista.slice(p * porPagina, p * porPagina + porPagina) };
}

module.exports = {
    MAX_BOTOES, MAX_APAGAR, MIN_APAGAR, VARIAVEIS,
    mensagemPadrao, configPadrao, normalizarCfg,
    lerEmoji, emojiParaObjeto, lerDuracao, formatarDuracao,
    aplicarVars, escaparMarkdown, montarVars,
    resolverEntrada, registrarEntrada,
    contarTodos, estatisticasDe, ranking, posicaoNoRanking, convidadosDe, statusDoConvidado, paginar,
};
