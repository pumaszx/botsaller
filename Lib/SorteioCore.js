'use strict';
/**
 * Sorteio - logica pura (sem Discord e sem disco), testada por tests/sorteio-core.test.js.
 *
 * Campos que o sorteio ganha (todos opcionais; sorteios antigos e os criados pelo dashboard continuam funcionando):
 *   invitesMin        numero  convites validos necessarios para participar (0 = desligado)
 *   minParticipantes  numero  minimo de participantes validos para o sorteio valer (0 = desligado)
 *   acaoMinimo        'cancelar' | 'prorrogar'  o que fazer se o minimo nao for atingido
 *   prorrogacoes      numero  quantas vezes ja foi prorrogado (maximo MAX_PRORROGACOES)
 *   bonusCargos       [{ id, extra }]  entradas extras por cargo
 *   bonusModo         'maior' | 'soma'  como combinar os bonus de varios cargos
 *   entradas          { <userId>: n }  entradas de cada participante no momento em que entrou
 *   vencedoresAnteriores  [userId]     quem ja ganhou em rerolls anteriores (nunca repete)
 */

const MAX_PRORROGACOES = 3;
const MAX_CARGOS_BONUS = 10;
const MAX_BONUS = 100;
const MAX_INVITES = 1000;
const MAX_MIN_PARTICIPANTES = 100000;

/** Le um inteiro dentro de [min, max]. Aceita so digitos (nada de "1e3", "1.5" ou "abc"). */
function lerInteiro(txt, min, max) {
    const t = String(txt == null ? '' : txt).trim();
    if (!/^\d{1,9}$/.test(t)) return { ok: false, erro: 'Digite apenas um numero inteiro (ex: 5).' };
    const n = parseInt(t, 10);
    if (n < min || n > max) return { ok: false, erro: `O valor deve estar entre ${min} e ${max}.` };
    return { ok: true, valor: n };
}

function lerAcaoMinimo(txt) {
    const t = String(txt == null ? '' : txt).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    if (!t) return { ok: true, valor: 'cancelar' };
    if (['cancelar', 'cancela', 'c'].includes(t)) return { ok: true, valor: 'cancelar' };
    if (['prorrogar', 'prorroga', 'p', 'estender', 'adiar'].includes(t)) return { ok: true, valor: 'prorrogar' };
    return { ok: false, erro: 'Escreva "cancelar" ou "prorrogar".' };
}

/** Configuracao de requisitos/extras com padroes seguros (nunca lanca erro, mesmo com dados velhos). */
function normalizar(s) {
    s = s || {};
    const invitesMin = Math.max(0, Math.min(MAX_INVITES, parseInt(s.invitesMin, 10) || 0));
    const minParticipantes = Math.max(0, Math.min(MAX_MIN_PARTICIPANTES, parseInt(s.minParticipantes, 10) || 0));
    const acaoMinimo = s.acaoMinimo === 'prorrogar' ? 'prorrogar' : 'cancelar';
    const prorrogacoes = Math.max(0, parseInt(s.prorrogacoes, 10) || 0);
    const bonusModo = s.bonusModo === 'soma' ? 'soma' : 'maior';
    const vistos = new Set();
    const bonusCargos = [];
    for (const b of Array.isArray(s.bonusCargos) ? s.bonusCargos : []) {
        const id = b && String(b.id || '');
        const extra = Math.max(0, Math.min(MAX_BONUS, parseInt(b && b.extra, 10) || 0));
        if (!/^\d{5,25}$/.test(id) || !extra || vistos.has(id)) continue;
        vistos.add(id);
        bonusCargos.push({ id, extra });
        if (bonusCargos.length >= MAX_CARGOS_BONUS) break;
    }
    return {
        invitesMin, minParticipantes, acaoMinimo, prorrogacoes, bonusModo, bonusCargos,
        cargosPermitidos: Array.isArray(s.cargosPermitidos) ? s.cargosPermitidos.map(String) : [],
        cargosBloqueados: Array.isArray(s.cargosBloqueados) ? s.cargosBloqueados.map(String) : [],
    };
}

const comoSet = (roles) => (roles instanceof Set ? roles : new Set(Array.from(roles || [], String)));

/**
 * Quantas entradas a pessoa tem: 1 (base) + bonus dos cargos.
 *   modo 'maior' -> so o maior bonus entre os cargos que ela tem
 *   modo 'soma'  -> soma dos bonus de todos os cargos que ela tem
 * Devolve { total, extra, cargos: [ids que contaram] }.
 */
function calcularEntradas(s, roleIds) {
    const cfg = normalizar(s);
    const roles = comoSet(roleIds);
    const tem = cfg.bonusCargos.filter((b) => roles.has(b.id));
    if (!tem.length) return { total: 1, extra: 0, cargos: [] };
    if (cfg.bonusModo === 'soma') {
        const extra = tem.reduce((a, b) => a + b.extra, 0);
        return { total: 1 + extra, extra, cargos: tem.map((b) => b.id) };
    }
    const melhor = tem.reduce((a, b) => (b.extra > a.extra ? b : a));
    return { total: 1 + melhor.extra, extra: melhor.extra, cargos: [melhor.id] };
}

/**
 * Confere se a pessoa pode estar no sorteio.
 * ctx = { roleIds, invitesValidos }.
 * Devolve { ok: true } ou { ok: false, codigo: 'cargo'|'bloqueado'|'invites', falta?, tem?, precisa? }.
 */
function verificarRequisitos(s, ctx) {
    const cfg = normalizar(s);
    const roles = comoSet(ctx && ctx.roleIds);
    if (cfg.cargosPermitidos.length && !cfg.cargosPermitidos.some((id) => roles.has(id))) return { ok: false, codigo: 'cargo' };
    if (cfg.cargosBloqueados.length && cfg.cargosBloqueados.some((id) => roles.has(id))) return { ok: false, codigo: 'bloqueado' };
    if (cfg.invitesMin > 0) {
        const tem = Math.max(0, Number(ctx && ctx.invitesValidos) || 0);
        if (tem < cfg.invitesMin) return { ok: false, codigo: 'invites', tem, precisa: cfg.invitesMin, falta: cfg.invitesMin - tem };
    }
    return { ok: true };
}

/**
 * Sorteio ponderado SEM repeticao: quem tem mais entradas tem mais chance, mas ninguem ganha duas vezes.
 * candidatos = [{ id, entradas }]. rng e injetavel para teste (padrao Math.random).
 */
function sortear(candidatos, quantidade, rng = Math.random) {
    const pool = (candidatos || [])
        .map((c) => ({ id: c.id, w: Math.max(1, Math.floor(Number(c.entradas) || 1)) }))
        .filter((c) => c.id);
    const n = Math.min(Math.max(0, quantidade | 0), pool.length);
    const ganhadores = [];
    let total = pool.reduce((a, c) => a + c.w, 0);
    for (let i = 0; i < n; i++) {
        let r = rng() * total;
        let escolhido = pool.length - 1;
        for (let j = 0; j < pool.length; j++) {
            r -= pool[j].w;
            if (r < 0) { escolhido = j; break; }
        }
        const [c] = pool.splice(escolhido, 1);
        total -= c.w;
        ganhadores.push(c.id);
    }
    return ganhadores;
}

/** O que fazer quando o sorteio chega ao fim: 'sortear', 'prorrogar' ou 'invalidar'. */
function decidirFim(s, validos) {
    const cfg = normalizar(s);
    if (!cfg.minParticipantes || validos >= cfg.minParticipantes) return 'sortear';
    if (cfg.acaoMinimo === 'prorrogar' && cfg.prorrogacoes < MAX_PRORROGACOES) return 'prorrogar';
    return 'invalidar';
}

/** Linhas de texto (sem emoji) descrevendo os requisitos e extras, para o embed e para o painel. */
function resumoRequisitos(s) {
    const cfg = normalizar(s);
    const linhas = [];
    if (cfg.invitesMin > 0) linhas.push(`Convites: **${cfg.invitesMin}** convite${cfg.invitesMin > 1 ? 's' : ''} valido${cfg.invitesMin > 1 ? 's' : ''} (use /invites)`);
    if (cfg.cargosPermitidos.length) linhas.push(`Cargos necessarios: ${cfg.cargosPermitidos.map((id) => `<@&${id}>`).join(' ')}`);
    if (cfg.cargosBloqueados.length) linhas.push(`Cargos bloqueados: ${cfg.cargosBloqueados.map((id) => `<@&${id}>`).join(' ')}`);
    if (cfg.minParticipantes > 0) {
        linhas.push(`Minimo de participantes: **${cfg.minParticipantes}**${cfg.acaoMinimo === 'prorrogar' ? ' (prorroga se nao atingir)' : ' (cancela se nao atingir)'}`);
    }
    return linhas;
}

function resumoBonus(s) {
    const cfg = normalizar(s);
    return cfg.bonusCargos.map((b) => `<@&${b.id}> +${b.extra}`);
}

module.exports = {
    MAX_PRORROGACOES, MAX_CARGOS_BONUS, MAX_BONUS, MAX_INVITES, MAX_MIN_PARTICIPANTES,
    lerInteiro, lerAcaoMinimo, normalizar, calcularEntradas, verificarRequisitos, sortear, decidirFim,
    resumoRequisitos, resumoBonus,
};
