'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// ImapCore — nucleo do pagamento via IMAP (leitura do e-mail de Pix recebido).
//
// Usado por Functions/ImapMonitor.js (que aprova carrinhos comuns E carrinhos Robux)
// e pelo painel (Functions/configinter.js + Eventos/.../interbotoes.js).
//
// Garantias deste modulo:
//  - um e-mail so aprova UM pedido (reserva persistente em DataBaseJson/imapemails.json);
//  - so vale e-mail que chegou DEPOIS do pedido ser criado (nada de e-mail antigo aprovando pedido novo);
//  - valor precisa bater (formato BR: 1.250,00) e o nome do pagador precisa bater de verdade;
//  - remetente do e-mail e conferido (dominio do banco + SPF/DKIM/DMARC quando o provedor informa);
//  - uma unica conexao IMAP reaproveitada, com reconexao automatica e sem derrubar o bot em erro de socket.
//
// As dependencias pesadas (imap-simple, mailparser, wio.db) sao carregadas so quando precisam,
// entao as funcoes puras podem ser testadas sem instalar nada.
// ─────────────────────────────────────────────────────────────────────────────
const crypto = require('crypto');

const LIMIAR_NOME = 0.75;
const FOLGA_RELOGIO_MS = 60 * 1000;
// Aprovacao por valor unico (nome nao bateu): o e-mail tem que chegar ate 30 min depois de criado o pedido
const JANELA_VALOR_UNICO_MS = 30 * 60 * 1000;
const RETENCAO_RECENTES_MS = 3 * 60 * 60 * 1000;
const RETENCAO_USADOS_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_RECENTES = 300;
const MAX_EMAILS_POR_PASTA = 60;
const CONEXAO_OCIOSA_MS = 2 * 60 * 1000;

const BANCOS = {
    nubank: { nome: 'Nubank', dominios: ['nubank.com.br'] },
    inter: { nome: 'Banco Inter', dominios: ['bancointer.com.br', 'inter.co'] },
    picpay: { nome: 'PicPay', dominios: ['picpay.com', 'picpay.com.br'] },
    outro: { nome: 'Outro banco', dominios: [] }, // exige dominios no botao "Remetentes"
};

const HOSTS_CONHECIDOS = {
    'gmail.com': 'imap.gmail.com', 'googlemail.com': 'imap.gmail.com',
    'outlook.com': 'outlook.office365.com', 'outlook.com.br': 'outlook.office365.com',
    'hotmail.com': 'outlook.office365.com', 'hotmail.com.br': 'outlook.office365.com',
    'live.com': 'outlook.office365.com', 'msn.com': 'outlook.office365.com',
    'yahoo.com': 'imap.mail.yahoo.com', 'yahoo.com.br': 'imap.mail.yahoo.com',
    'icloud.com': 'imap.mail.me.com', 'me.com': 'imap.mail.me.com', 'mac.com': 'imap.mail.me.com',
    'uol.com.br': 'imap.uol.com.br', 'bol.com.br': 'imap.bol.com.br', 'terra.com.br': 'imap.terra.com.br',
    'zoho.com': 'imap.zoho.com', 'zohomail.com': 'imap.zoho.com',
};

// ───────────────────────────── texto ─────────────────────────────
function semAcento(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeStr(str) {
    if (!str) return '';
    return semAcento(str).toLowerCase()
        .replace(/[-_]/g, ' ')
        .replace(/[^a-z0-9 ]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

const ENTIDADES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ccedil: 'c', Ccedil: 'C' };
function stripHtml(html) {
    if (!html) return '';
    return String(html)
        .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
        .replace(/<\/t[dh]>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return ' '; } })
        .replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(parseInt(d, 10)); } catch (e) { return ' '; } })
        .replace(/&([a-z]+);/gi, (m, n) => (ENTIDADES[n] !== undefined ? ENTIDADES[n] : ' '))
        .replace(/[ \t\u00a0]+/g, ' ')
        .replace(/ *\n */g, '\n')
        .replace(/\n{2,}/g, '\n')
        .trim();
}

// ───────────────────────────── valor ─────────────────────────────
const AMT = '(\\d{1,3}(?:\\.\\d{3})+,\\d{2}|\\d+,\\d{2}|\\d+\\.\\d{2})';
const RE_AMT_GLOBAL = new RegExp('R\\$\\s*' + AMT, 'gi');

function parseValorBR(s) {
    if (s == null) return NaN;
    let t = String(s).replace(/[^\d.,]/g, '');
    if (!t) return NaN;
    const lc = t.lastIndexOf(','), ld = t.lastIndexOf('.');
    if (lc > -1 && ld > -1) {
        t = lc > ld ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
    } else if (lc > -1) {
        const dec = t.length - lc - 1;
        t = dec === 3 ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.');
    } else if (ld > -1) {
        const dec = t.length - ld - 1;
        if (dec === 3 && (t.match(/\./g) || []).length >= 1 && t.indexOf('.') === ld) t = t.replace(/\./g, '');
    }
    const n = Number(t);
    return Number.isFinite(n) ? n : NaN;
}

function extractValor(textoSemAcento) {
    const t = textoSemAcento;
    const todos = [];
    for (const m of t.matchAll(RE_AMT_GLOBAL)) {
        const v = parseValorBR(m[1]);
        if (Number.isFinite(v)) todos.push(v);
    }
    const ctx = [
        new RegExp('(?:valor(?:\\s+(?:do|de|da|recebido)(?:\\s+(?:pix|transferencia|pagamento))?)?|no valor de|montante)\\s*[:\\-]?\\s*R\\$\\s*' + AMT, 'i'),
        new RegExp('(?:recebeu|recebemos|recebido|creditad[oa]s?|entrada de|deposito de)[^\\n]{0,120}?R\\$\\s*' + AMT, 'i'),
    ];
    for (const re of ctx) {
        const m = t.match(re);
        if (m) {
            const v = parseValorBR(m[1]);
            if (Number.isFinite(v)) return { valor: v, todos, contexto: true };
        }
    }
    return { valor: todos.length ? todos[0] : 0, todos, contexto: false };
}

// ───────────────────────────── nome ─────────────────────────────
const PARTICULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'du']);
function tokensNome(s) {
    return normalizeStr(s).split(' ').filter((t) => t && !PARTICULAS.has(t));
}

// 0..1 — quao provavel e ser a mesma pessoa
function nameSimilarity(emailName, expectedName) {
    const A = tokensNome(emailName), B = tokensNome(expectedName);
    if (!A.length || !B.length) return 0;
    if (A.join(' ') === B.join(' ')) return 1;
    const [curto, longo] = A.length <= B.length ? [A, B] : [B, A];
    const usados = new Set();
    let soma = 0;
    for (const c of curto) {
        let melhor = 0, melhorIdx = -1;
        longo.forEach((l, i) => {
            if (usados.has(i)) return;
            let s = 0;
            if (c === l) s = 1;
            else if ((c.length === 1 && l[0] === c) || (l.length === 1 && c[0] === l)) s = 0.6;
            else if (c.length >= 3 && l.length >= 3 && (l.startsWith(c) || c.startsWith(l))) s = 0.9;
            if (s > melhor) { melhor = s; melhorIdx = i; }
        });
        if (melhorIdx >= 0) usados.add(melhorIdx);
        soma += melhor;
    }
    let base = soma / longo.length;
    // banco mostra "Maria Clara Souza" e o cliente digitou "Maria Souza": primeiro e ultimo iguais
    if (curto.length === 2 && longo[0] === curto[0] && longo[longo.length - 1] === curto[1]) base = Math.max(base, 0.85);
    // um nome so (ex.: "Joao") contra o primeiro nome do banco
    if (curto.length === 1 && longo[0] === curto[0]) base = Math.max(base, 0.8);
    return Math.min(1, base);
}

const NOME = "([A-Za-z][A-Za-z.'\\- ]{1,78}?)";
const FIM_NOME = "(?=\\s*(?:\\n|$|[,;(*\\u2022\\d]|R\\$)|\\s+(?:cpf|cnpj|no valor|valor|chave|banco|agencia|conta|as|em|via|para|hoje|ontem|atraves|id)(?=[\\s:,.]|$))";
const PADROES_NOME = [
    new RegExp('(?:pix|transferencia)\\s+(?:recebid[oa]\\s+)?(?:de\\s+)?R\\$\\s*[\\d.,]+\\s+(?:de|por)\\s+' + NOME + FIM_NOME, 'i'),
    new RegExp('(?:recebeu|recebemos|recebido)\\s+(?:um|uma)?\\s*(?:pix|transferencia|pagamento)?\\s*de\\s+(?!R\\$)' + NOME + FIM_NOME, 'i'),
    new RegExp('(?:pix|transferencia|pagamento)\\s+(?:recebid[oa]\\s+)?de\\s+(?!R\\$)' + NOME + FIM_NOME, 'i'),
    new RegExp('(?:nome do pagador|nome do remetente|pagador|remetente|quem enviou|enviado por|origem|nome)\\s*:\\s*' + NOME + FIM_NOME, 'i'),
    new RegExp('\\b(?:de|por)\\s+([A-Z][A-Z.\\- ]{4,60}?)' + FIM_NOME),
];
const NOMES_INVALIDOS = /^(voce|sua conta|conta|nubank|inter|picpay|banco|pix|r)\b/i;

function extractNome(textoSemAcento) {
    for (const re of PADROES_NOME) {
        const m = textoSemAcento.match(re);
        if (!m) continue;
        const nome = m[1].replace(/[.\-' ]+$/g, '').replace(/\s+/g, ' ').trim();
        if (nome.length >= 3 && !/\d/.test(nome) && !NOMES_INVALIDOS.test(nome)) return nome;
    }
    return '';
}

// ───────────────────────────── e-mail de Pix ─────────────────────────────
const RE_PIX = /pix|transferencia/i;
const RE_RECEBIDO = /recebeu|recebid[oa]|recebemos|creditad|entrada de|deposito/i;
const RE_ENVIADO = /voce\s+(?:enviou|pagou|transferiu|fez)|pix\s+enviado|pagamento\s+(?:realizado|efetuado|agendado)|transferencia\s+(?:enviada|realizada)|comprovante de (?:pagamento|transferencia)/i;

// assunto + corpo (texto puro) -> { encontrouPix, valor, todos, contexto, nome }
function parseEmailPix(assunto, corpo) {
    const a = semAcento(assunto || '');
    const c = semAcento(corpo || '');
    const t = a + '\n' + c;
    let recebido;
    if (RE_ENVIADO.test(a) && !RE_RECEBIDO.test(a)) recebido = false;
    else if (RE_RECEBIDO.test(a) && RE_PIX.test(a + ' ' + c.slice(0, 400))) recebido = true;
    else {
        const ini = c.slice(0, 600);
        recebido = RE_PIX.test(t) && RE_RECEBIDO.test(t) && !(RE_ENVIADO.test(ini) && !RE_RECEBIDO.test(ini));
    }
    if (!recebido) return { encontrouPix: false, valor: 0, todos: [], contexto: false, nome: '' };
    const v = extractValor(t);
    return { encontrouPix: true, valor: v.valor, todos: v.todos, contexto: v.contexto, nome: extractNome(t) };
}

// ───────────────────────────── remetente / autenticacao ─────────────────────────────
function listaDominios(str) {
    return String(str || '').split(/[\s,;]+/)
        .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^@/, '').replace(/\/.*$/, ''))
        .filter(Boolean);
}

function dominiosAceitos(cfg) {
    const custom = listaDominios(cfg && cfg.remetentes);
    if (custom.length) return custom;
    const b = BANCOS[(cfg && cfg.banco) || 'inter'];
    return b ? b.dominios.slice() : [];
}

function remetenteOk(enderecoFrom, cfg) {
    const aceitos = dominiosAceitos(cfg);
    if (aceitos.includes('*')) return true;
    const dom = String(enderecoFrom || '').toLowerCase().split('@').pop().trim();
    if (!dom || !aceitos.length) return false;
    return aceitos.some((d) => dom === d || dom.endsWith('.' + d));
}

function autenticacaoOk(headerAuth) {
    const h = (Array.isArray(headerAuth) ? headerAuth.join(' ') : String(headerAuth || '')).toLowerCase();
    if (!h.trim()) return true; // provedor nao informou: vale so a checagem de dominio
    if (/dmarc=fail/.test(h)) return false;
    if (/dkim=pass/.test(h) || /spf=pass/.test(h)) return true;
    return !/(?:dkim|spf)=(?:fail|permerror)/.test(h);
}

// ───────────────────────────── chave Pix ─────────────────────────────
function cpfValido(d) {
    if (!/^\d{11}$/.test(d) || /^(\d)\1+$/.test(d)) return false;
    for (const n of [9, 10]) {
        let s = 0;
        for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
        const dv = ((s * 10) % 11) % 10;
        if (dv !== Number(d[n])) return false;
    }
    return true;
}
function cnpjValido(d) {
    if (!/^\d{14}$/.test(d) || /^(\d)\1+$/.test(d)) return false;
    const calc = (len) => {
        let s = 0, p = len - 7;
        for (let i = 0; i < len; i++) { s += Number(d[i]) * p--; if (p < 2) p = 9; }
        const r = s % 11;
        return r < 2 ? 0 : 11 - r;
    };
    return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

// aceita como o cliente cola (com pontos, tracos, parenteses) e devolve a chave no formato que o Pix exige
function normalizarChavePix(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return { erro: 'Informe a chave Pix.' };
    if (s.includes('@')) {
        const e = s.toLowerCase();
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? { chave: e, tipo: 'email' } : { erro: 'E-mail da chave Pix invalido.' };
    }
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return { chave: s.toLowerCase(), tipo: 'aleatoria' };
    const digitos = s.replace(/\D/g, '');
    const pareceTelefone = s.startsWith('+') || /^\s*\(/.test(s);
    if (!pareceTelefone) {
        if (cnpjValido(digitos)) return { chave: digitos, tipo: 'cnpj' };
        if (cpfValido(digitos)) return { chave: digitos, tipo: 'cpf' };
    }
    if (pareceTelefone || digitos.length === 10 || digitos.length === 11 || digitos.length === 12 || digitos.length === 13) {
        let n = digitos;
        if (n.length === 10 || n.length === 11) n = '55' + n;
        if ((n.length === 12 || n.length === 13) && n.startsWith('55')) return { chave: '+' + n, tipo: 'telefone' };
    }
    return { erro: 'Chave Pix invalida. Use e-mail, CPF, CNPJ, telefone com DDD ou chave aleatoria.' };
}

// ───────────────────────────── configuracao ─────────────────────────────
function hostSugerido(user) {
    const dom = String(user || '').toLowerCase().split('@')[1] || '';
    return HOSTS_CONHECIDOS[dom] || '';
}

function lerConfig(cfgBruto) {
    let c = cfgBruto;
    if (c === undefined) {
        try { c = require('../DataBaseJson').configuracao.get('pagamentos.imap'); } catch (e) { c = null; }
    }
    c = c || {};
    const user = String(c.user || '').trim();
    const password = String(c.password || c.senha || '').replace(/\s+/g, '');
    const banco = BANCOS[c.banco_atual] ? c.banco_atual : 'inter';
    const porta = Number(c.porta || c.port) || 993;
    const host = String(c.host || '').trim() || hostSugerido(user) || 'imap.gmail.com';
    const chavePix = String(c.chavepiximap || '').trim();
    const cfg = { user, password, host, porta, banco, chavePix, remetentes: String(c.remetentes || '').trim(), status: c.status === true, valorUnico: c.aprovarPorValorUnico !== false };
    cfg.pronto = !!(user && password && host);
    return cfg;
}

function classificarErroBase(e) {
    const msg = String((e && (e.textCode || e.message)) || e || '');
    const full = String((e && e.message) || '') + ' ' + String((e && e.source) || '') + ' ' + String((e && e.code) || '');
    const m = (msg + ' ' + full).toLowerCase();
    if (/application-specific password|app password|senha de app|apppassword/.test(m))
        return { tipo: 'senha_app', mensagem: 'O provedor exige senha de aplicativo.', dica: 'Gere uma Senha de App (Gmail/Outlook/Yahoo) e use no lugar da senha normal.' };
    if (/authenticationfailed|invalid credentials|auth.*fail|login.*fail|login failed|authentication failed|no such user|logon failure|badcredentials/.test(m))
        return { tipo: 'auth', mensagem: 'Login recusado pelo servidor.', dica: 'Confira o e-mail e use a Senha de App (16 letras, sem espacos). No Gmail, ative a verificacao em 2 etapas e o IMAP nas configuracoes.' };
    if (/enotfound|eai_again|getaddrinfo/.test(m))
        return { tipo: 'host', mensagem: 'Servidor IMAP nao encontrado.', dica: 'Confira o servidor (ex.: imap.gmail.com) no campo opcional do botao Editar Credenciais.' };
    if (/econnrefused|ehostunreach|enetunreach/.test(m))
        return { tipo: 'conexao', mensagem: 'Conexao recusada pelo servidor.', dica: 'Confira servidor e porta (993) e se a hospedagem do bot libera saida nessa porta.' };
    if (/timed out|timeout|etimedout|econnreset|socket/.test(m))
        return { tipo: 'timeout', mensagem: 'O servidor demorou demais para responder.', dica: 'Pode ser instabilidade momentanea ou bloqueio de saida da hospedagem na porta 993.' };
    if (/cert|self.signed|unable_to_verify|altname/.test(m))
        return { tipo: 'certificado', mensagem: 'Certificado do servidor invalido.', dica: 'Confira se o servidor IMAP esta correto.' };
    return { tipo: 'desconhecido', mensagem: String((e && e.message) || e || 'Erro desconhecido').slice(0, 180), dica: '' };
}

/** Mesma classificacao de antes, mais a resposta CRUA do servidor (ex.: "Invalid credentials (Failure)", "Web login required"),
 *  que e o que realmente diz por que o provedor recusou. Nunca inclui a senha. */
function classificarErro(e) {
    const r = classificarErroBase(e);
    try {
        const partes = [e && e.textCode, e && e.code, e && e.responseText, e && e.message]
            .map((x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim())
            .filter(Boolean);
        const unicas = [...new Set(partes)];
        const detalhe = unicas.join(' | ').slice(0, 220);
        if (detalhe) r.detalhe = detalhe;
        if (r.tipo === 'auth' || r.tipo === 'senha_app' || r.tipo === 'desconhecido') console.error(`[IMAP] Resposta do servidor: ${detalhe || '(vazia)'}`);
    } catch (x) { /* so diagnostico */ }
    return r;
}

// ───────────────────────────── reserva de e-mails (nunca usar o mesmo e-mail 2x) ─────────────────────────────
function criarStoreMemoria() {
    const m = new Map();
    return {
        get: (k) => (m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : undefined),
        set: (k, v) => { m.set(k, JSON.parse(JSON.stringify(v))); return true; },
        delete: (k) => m.delete(k),
        fetchAll: () => Array.from(m.entries()).map(([ID, data]) => ({ ID, data: JSON.parse(JSON.stringify(data)) })),
    };
}

let _store = null;
function getStore() {
    if (_store) return _store;
    try {
        const { JsonDatabase } = require('wio.db');
        _store = new JsonDatabase({ databasePath: require('path').join(__dirname, '..', 'DataBaseJson', 'imapemails.json') });
    } catch (e) {
        console.error('[IMAP] Nao foi possivel abrir imapemails.json, usando memoria:', e.message);
        _store = criarStoreMemoria();
    }
    return _store;
}
function _setStore(s) { _store = s; }

const reservas = new Map(); // hash -> { ref, em }
function hashEmail(chave) { return crypto.createHash('sha1').update(String(chave)).digest('hex'); }

function emailUsado(chave) {
    const h = hashEmail(chave);
    if (reservas.has(h)) return true;
    try { return !!getStore().get(h); } catch (e) { return false; }
}

// true = reservou; false = ja foi usado/reservado
function reivindicarEmail(chave, ref) {
    const h = hashEmail(chave);
    if (reservas.has(h)) return false;
    try { if (getStore().get(h)) return false; } catch (e) { /* segue so em memoria */ }
    reservas.set(h, { ref, em: Date.now() });
    try { getStore().set(h, { fase: 'reservado', ref: String(ref), em: Date.now() }); } catch (e) { /* memoria */ }
    return true;
}
function confirmarEmail(chave) {
    const h = hashEmail(chave);
    const r = reservas.get(h);
    try { getStore().set(h, { fase: 'confirmado', ref: String(r ? r.ref : ''), em: Date.now() }); } catch (e) { /* memoria */ }
}
function liberarEmail(chave) {
    const h = hashEmail(chave);
    reservas.delete(h);
    try { getStore().delete(h); } catch (e) { /* ignora */ }
}

// no boot: reserva que ficou "reservado" (bot caiu no meio da aprovacao) volta a ficar livre; confirmados velhos saem
function limparReservas() {
    try {
        const st = getStore();
        const agora = Date.now();
        for (const { ID, data } of st.fetchAll()) {
            if (!data) continue;
            if (data.fase === 'reservado' || agora - (data.em || 0) > RETENCAO_USADOS_MS) st.delete(ID);
        }
    } catch (e) { /* ignora */ }
}

// ───────────────────────────── casamento e-mail <-> pedido ─────────────────────────────
function scoreNome(email, esperado) {
    if (email.nome) return nameSimilarity(email.nome, esperado);
    // o e-mail nao trouxe o nome em campo identificavel: procura as palavras do nome no texto
    const toks = tokensNome(esperado);
    if (toks.length < 2) return 0;
    const txt = ' ' + normalizeStr(email.corpo) + ' ';
    if (toks.every((t) => txt.includes(' ' + t + ' '))) return 0.8;
    if (toks.length > 2 && txt.includes(' ' + toks[0] + ' ') && txt.includes(' ' + toks[toks.length - 1] + ' ')) return 0.76;
    return 0;
}

function valorBate(email, valor) {
    if (!(valor > 0)) return false;
    if (Math.abs(email.valor - valor) < 0.005) return true;
    return !email.contexto && Array.isArray(email.todos) && email.todos.some((v) => Math.abs(v - valor) < 0.005);
}

// pend: { id, tipo, nome, valor, criadoEm }   email: saida de montarEmail()
function avaliarPar(email, pend) {
    if (!email.encontrouPix) return { ok: false, motivo: 'nao_e_pix_recebido' };
    if (!(email.date >= pend.criadoEm - FOLGA_RELOGIO_MS)) return { ok: false, motivo: 'email_anterior_ao_pedido' };
    if (!valorBate(email, pend.valor)) return { ok: false, motivo: 'valor_diferente' };
    if (!pend.nome) return { ok: true, score: 0.5, semNome: true };
    const score = scoreNome(email, pend.nome);
    return score >= LIMIAR_NOME ? { ok: true, score, semNome: false } : { ok: false, motivo: 'nome_diferente', score };
}

// escolhe os melhores pares (cada e-mail e cada pedido no maximo uma vez)
// opts.valorUnico (padrao: ligado): se o NOME nao bateu (cliente digitou errado), ainda aprova quando o valor
// identifica o pedido sem duvida: e o unico pedido livre daquele valor naquela janela de tempo.
function casar(emails, pendentes, opts) {
    const valorUnico = !opts || opts.valorUnico !== false;
    const pares = [];
    for (const e of emails) {
        for (const p of pendentes) {
            const r = avaliarPar(e, p);
            if (!r.ok) continue;
            if (r.semNome && pendentes.some((o) => o !== p && Math.abs(o.valor - p.valor) < 0.005)) continue; // ambiguo: nao arrisca
            pares.push({ email: e, pend: p, score: r.score });
        }
    }
    pares.sort((a, b) => (b.score - a.score) || (a.pend.criadoEm - b.pend.criadoEm) || (a.email.date - b.email.date));
    const emUso = new Set(), pedUso = new Set(), out = [];
    for (const par of pares) {
        if (emUso.has(par.email.key) || pedUso.has(par.pend.tipo + ':' + par.pend.id)) continue;
        emUso.add(par.email.key); pedUso.add(par.pend.tipo + ':' + par.pend.id);
        out.push(par);
    }

    // 2a passada: pedidos que sobraram, identificados so pelo valor (nome digitado errado)
    if (valorUnico) {
        const livres = pendentes.filter((p) => !pedUso.has(p.tipo + ':' + p.id)).sort((a, b) => a.criadoEm - b.criadoEm);
        const mesmoValor = (a, b) => Math.abs(a.valor - b.valor) < 0.005;
        const ativoNaData = (p, data) => data >= p.criadoEm - FOLGA_RELOGIO_MS && data <= p.criadoEm + JANELA_VALOR_UNICO_MS;
        for (const p of livres) {
            const cands = emails
                .filter((e) => !emUso.has(e.key) && e.encontrouPix && valorBate(e, p.valor) && ativoNaData(p, e.date))
                .sort((a, b) => a.date - b.date);
            for (const e of cands) {
                // outro pedido livre do mesmo valor tambem poderia ser o dono desse e-mail: nao arrisca
                const concorrente = livres.some((o) => o !== p && mesmoValor(o, p) && ativoNaData(o, e.date));
                if (concorrente) continue;
                emUso.add(e.key); pedUso.add(p.tipo + ':' + p.id);
                out.push({ email: e, pend: p, score: 0.5, porValor: true });
                break;
            }
        }
    }
    return out;
}

// ───────────────────────────── e-mails recentes (cache) ─────────────────────────────
const recentes = new Map(); // key -> email
function registrarRecentes(lista) {
    for (const e of lista) recentes.set(e.key, e);
    const agora = Date.now();
    for (const [k, e] of recentes) if (agora - (e.visto || 0) > RETENCAO_RECENTES_MS) recentes.delete(k);
    if (recentes.size > MAX_RECENTES) {
        const ord = Array.from(recentes.values()).sort((a, b) => a.visto - b.visto);
        for (const e of ord.slice(0, recentes.size - MAX_RECENTES)) recentes.delete(e.key);
    }
}
function obterRecentes() {
    return Array.from(recentes.values()).filter((e) => !emailUsado(e.key));
}

// ───────────────────────────── montar e-mail a partir do que o IMAP devolve ─────────────────────────────
function montarEmail({ pasta, uidValidity, uid, dataAttr, parsed }, cfg) {
    const assunto = String((parsed && parsed.subject) || '');
    const texto = String((parsed && parsed.text) || '');
    const html = parsed && parsed.html ? stripHtml(parsed.html) : '';
    const corpo = texto.length >= html.length ? texto : html;
    const from = parsed && parsed.from && parsed.from.value && parsed.from.value[0] ? String(parsed.from.value[0].address || '') : '';
    let hdr = '';
    try { hdr = parsed && parsed.headers && parsed.headers.get ? parsed.headers.get('authentication-results') : ''; } catch (e) { hdr = ''; }
    const dataEmail = parsed && parsed.date ? new Date(parsed.date).getTime() : NaN;
    const dataInterna = dataAttr ? new Date(dataAttr).getTime() : NaN;
    const date = Number.isFinite(dataEmail) ? dataEmail : (Number.isFinite(dataInterna) ? dataInterna : Date.now());
    const id = (parsed && parsed.messageId) ? String(parsed.messageId) : `${pasta}:${uidValidity}:${uid}`;
    const info = parseEmailPix(assunto, corpo);
    return {
        key: id, uid, pasta, date, assunto, from, corpo: corpo.slice(0, 6000),
        remetenteOk: remetenteOk(from, cfg), autenticado: autenticacaoOk(hdr),
        encontrouPix: info.encontrouPix, valor: info.valor, todos: info.todos, contexto: info.contexto, nome: info.nome,
        visto: Date.now(), iaTentada: false,
    };
}

// ───────────────────────────── conexao IMAP ─────────────────────────────
const conexao = { conn: null, sig: '', ocioso: null, pastas: null, estadoPastas: new Map(), tlsRelaxado: false };

function fecharConexao() {
    if (conexao.ocioso) { clearTimeout(conexao.ocioso); conexao.ocioso = null; }
    const c = conexao.conn;
    conexao.conn = null; conexao.pastas = null;
    if (c) { try { c.end(); } catch (e) { /* ignora */ } }
}

// troca de credenciais: derruba a conexao e esquece o progresso por pasta
function resetar() {
    fecharConexao();
    conexao.estadoPastas.clear();
    conexao.sig = '';
    conexao.tlsRelaxado = false;
    recentes.clear();
}

function opcoesImap(cfg, relaxado) {
    return {
        imap: {
            user: cfg.user, password: cfg.password, host: cfg.host, port: cfg.porta, tls: true,
            authTimeout: 20000, connTimeout: 20000,
            tlsOptions: { servername: cfg.host, rejectUnauthorized: !relaxado },
            keepalive: { interval: 10000, idleInterval: 300000, forceNoop: true },
        },
    };
}

async function conectar(cfg) {
    const imaps = require('imap-simple');
    let c;
    try {
        c = await imaps.connect(opcoesImap(cfg, conexao.tlsRelaxado));
    } catch (e) {
        if (!conexao.tlsRelaxado && classificarErro(e).tipo === 'certificado') {
            console.warn('[IMAP] Certificado do servidor nao confere; seguindo com conexao relaxada (como antes).');
            conexao.tlsRelaxado = true;
            c = await imaps.connect(opcoesImap(cfg, true));
        } else throw e;
    }
    // sem isso, um erro de socket depois de conectar derruba o processo inteiro do bot
    if (c.imap) {
        c.imap.on('error', (err) => { console.error('[IMAP] socket:', err && err.message); if (conexao.conn === c) { conexao.conn = null; conexao.pastas = null; } });
        c.imap.on('close', () => { if (conexao.conn === c) { conexao.conn = null; conexao.pastas = null; } });
        c.imap.on('end', () => { if (conexao.conn === c) { conexao.conn = null; conexao.pastas = null; } });
    }
    return c;
}

async function obterConexao(cfg) {
    const sig = [cfg.host, cfg.porta, cfg.user, cfg.password].join('|');
    if (conexao.conn && conexao.sig !== sig) fecharConexao();
    if (!conexao.conn) {
        conexao.conn = await conectar(cfg);
        conexao.sig = sig;
    }
    if (conexao.ocioso) clearTimeout(conexao.ocioso);
    conexao.ocioso = setTimeout(fecharConexao, CONEXAO_OCIOSA_MS);
    if (conexao.ocioso.unref) conexao.ocioso.unref();
    return conexao.conn;
}

// usa a conexao aberta; se ela morreu, reabre e tenta de novo UMA vez
async function comConexao(cfg, fn) {
    try {
        return await fn(await obterConexao(cfg));
    } catch (e) {
        const tipo = classificarErro(e).tipo;
        fecharConexao();
        if (tipo === 'auth' || tipo === 'senha_app' || tipo === 'host') throw e;
        return await fn(await obterConexao(cfg));
    }
}

function achatarPastas(boxes, prefixo = '') {
    const out = [];
    for (const [nome, info] of Object.entries(boxes || {})) {
        const delim = (info && info.delimiter) || '/';
        const completo = prefixo ? prefixo + nome : nome;
        out.push(completo);
        if (info && info.children) out.push(...achatarPastas(info.children, completo + delim));
    }
    return out;
}

const PASTAS_EXTRAS = new Set(['nubank', 'inter', 'picpay', 'notifications', 'notificacoes', 'pix', 'banco', 'bancos']);
async function pastasParaLer(conn) {
    if (conexao.pastas) return conexao.pastas;
    let lista = ['INBOX'];
    try {
        const todas = achatarPastas(await conn.getBoxes());
        const extras = todas.filter((p) => {
            const ult = normalizeStr(p.split(/[\/.]/).pop());
            return PASTAS_EXTRAS.has(ult) && p.toUpperCase() !== 'INBOX';
        });
        lista = lista.concat(extras);
    } catch (e) { /* so INBOX */ }
    conexao.pastas = lista;
    return lista;
}

// Busca e-mails NOVOS (por UID, sem rebaixar o dia inteiro a cada ciclo) e ja devolve parseados.
async function buscarNovosEmails(cfg, { desdeMs } = {}) {
    const { simpleParser } = require('mailparser');
    const desde = new Date(Math.max(desdeMs || 0, Date.now() - 24 * 60 * 60 * 1000) - 24 * 60 * 60 * 1000); // SINCE do IMAP e por dia: folga de 1 dia, o filtro fino e por horario
    return comConexao(cfg, async (conn) => {
        const pastas = await pastasParaLer(conn);
        const out = [];
        for (const pasta of pastas) {
            let box;
            try { box = await conn.openBox(pasta); } catch (e) { continue; }
            const uidValidity = box && box.uidvalidity;
            let est = conexao.estadoPastas.get(pasta);
            if (!est || est.uidValidity !== uidValidity) { est = { uidValidity, ultimoUid: 0, inicializada: false }; conexao.estadoPastas.set(pasta, est); }
            const criterio = est.inicializada ? [['UID', `${est.ultimoUid + 1}:*`]] : [['SINCE', desde]];
            let msgs = [];
            try { msgs = await conn.search(criterio, { bodies: [''], markSeen: false, struct: false }); } catch (e) {
                if (/mailbox|no such|doesn.?t exist|nonexistent/i.test(String(e && e.message))) continue;
                throw e;
            }
            const novos = msgs
                .map((m) => ({ m, uid: m.attributes && m.attributes.uid }))
                .filter((x) => Number.isFinite(x.uid) && x.uid > est.ultimoUid)
                .sort((a, b) => b.uid - a.uid)
                .slice(0, MAX_EMAILS_POR_PASTA);
            let maior = est.ultimoUid;
            for (const x of msgs) if (x.attributes && Number.isFinite(x.attributes.uid) && x.attributes.uid > maior) maior = x.attributes.uid;
            if (!est.inicializada && box && Number.isFinite(box.uidnext)) maior = Math.max(maior, box.uidnext - 1);
            for (const { m, uid } of novos) {
                const parte = (m.parts || []).find((p) => p.which === '');
                if (!parte) continue;
                try {
                    const parsed = await simpleParser(parte.body);
                    out.push(montarEmail({ pasta, uidValidity, uid, dataAttr: m.attributes && m.attributes.date, parsed }, cfg));
                } catch (e) { /* e-mail ilegivel: ignora */ }
            }
            est.ultimoUid = maior;
            est.inicializada = true;
        }
        return out;
    });
}

// Teste real usado pelo painel (nao mexe no progresso por pasta)
async function testarConexao(cfgBruto) {
    const cfg = cfgBruto && cfgBruto.pronto !== undefined ? cfgBruto : lerConfig(cfgBruto);
    if (!cfg.pronto) return { ok: false, erro: { tipo: 'config', mensagem: 'Credenciais incompletas.', dica: 'Preencha e-mail e senha de aplicativo em Editar Credenciais.' } };
    const imaps = require('imap-simple');
    let conn;
    try {
        try { conn = await imaps.connect(opcoesImap(cfg, false)); }
        catch (e) { if (classificarErro(e).tipo === 'certificado') conn = await imaps.connect(opcoesImap(cfg, true)); else throw e; }
        if (conn.imap) conn.imap.on('error', () => {});
        const box = await conn.openBox('INBOX');
        const total = box && box.messages ? box.messages.total : undefined;
        return { ok: true, host: cfg.host, total };
    } catch (e) {
        return { ok: false, host: cfg.host, erro: classificarErro(e) };
    } finally {
        try { if (conn) conn.end(); } catch (e) { /* ignora */ }
    }
}

// Ao salvar credenciais: tenta o servidor informado/sugerido e, se nao der, alternativas comuns
async function descobrirHost(user, password, hostManual) {
    const dom = String(user || '').toLowerCase().split('@')[1] || '';
    const candidatos = [];
    const add = (h) => { if (h && !candidatos.includes(h)) candidatos.push(h); };
    add(String(hostManual || '').trim());
    add(HOSTS_CONHECIDOS[dom]);
    if (!hostManual && !HOSTS_CONHECIDOS[dom]) { add('imap.gmail.com'); add('imap.' + dom); add('mail.' + dom); }
    let ultimo = null;
    for (const host of candidatos) {
        const r = await testarConexao(lerConfig({ user, password, host }));
        if (r.ok) return { ok: true, host, total: r.total };
        ultimo = { host, erro: r.erro };
        if (r.erro && (r.erro.tipo === 'auth' || r.erro.tipo === 'senha_app') && hostManual) break; // servidor certo, senha errada
    }
    return { ok: false, host: (ultimo && ultimo.host) || candidatos[0] || '', erro: ultimo ? ultimo.erro : { tipo: 'config', mensagem: 'Sem servidor para testar.', dica: '' } };
}

module.exports = {
    BANCOS, HOSTS_CONHECIDOS, LIMIAR_NOME, FOLGA_RELOGIO_MS, JANELA_VALOR_UNICO_MS,
    semAcento, normalizeStr, stripHtml, parseValorBR, extractValor, extractNome, nameSimilarity, tokensNome,
    parseEmailPix, listaDominios, dominiosAceitos, remetenteOk, autenticacaoOk,
    cpfValido, cnpjValido, normalizarChavePix, hostSugerido, lerConfig, classificarErro,
    emailUsado, reivindicarEmail, confirmarEmail, liberarEmail, limparReservas, criarStoreMemoria, _setStore,
    scoreNome, valorBate, avaliarPar, casar, registrarRecentes, obterRecentes, montarEmail,
    resetar, fecharConexao, achatarPastas, buscarNovosEmails, testarConexao, descobrirHost,
};
