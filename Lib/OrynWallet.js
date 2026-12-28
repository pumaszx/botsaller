'use strict';

// Open Wallet (Pix automatico direto no provedor, sem Dashboard no meio).
// A chave de API fica SOMENTE no arquivo wallet_key.json (na raiz, ao lado do config.json), colocada por quem administra o bot.
// Formato (tudo alem da apiKey e opcional):
//   { "apiKey": "...", "modoSaque": "AUTOMATICO",
//     "taxaEntrada": { "fixo": 0.99, "percentual": 1.5 },   // cobranca Pix: R$ fixo + % sobre o valor
//     "taxaSaida":   { "fixo": 1.50, "percentual": 0 } }    // saque: R$ fixo + % sobre o valor
// Se taxaEntrada/taxaSaida existirem, o bot usa elas e nao depende de ler as taxas do provedor.
// Nao existe campo no painel nem variavel de ambiente para ela: quem usa o painel nao ve nem altera a chave.
// Saldo e saque sao feitos aqui pelo bot.
//
// Contrato (igual ao que o carrinho ja usa): initWallet, criarPix, consultarPix, reaisParaCentavos, getState, refresh,
// taxaPagaPeloCliente, previewTaxas, somarTaxaAoValor. Novo: carteira.{saldo, chave, definirChave, sacar}.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const CONFIG_PATH = path.join(__dirname, '..', 'wallet_key.json');
const BASE = 'https://api.wyvipay.com.br/api/v1';
const TAG = '\x1b[36m[Wallet]\x1b[35m';
const log = (m) => console.log(`${TAG} ${m}\x1b[0m`);
const warn = (m) => console.warn(`\x1b[31m[Wallet]\x1b[0m ${m}`);
const db = () => require('../DataBaseJson').configuracao;

const state = { enabled: false, walletId: null, lastError: null, lastDiag: null, checkedAt: 0 };
let _client = null;
let _inflight = null;
let _retryTimer = null;

/* ------------------------------------------------------------------ chave */
// Le o wallet_key.json do disco (com cache por data de alteracao): trocar a chave/taxas exige so salvar o arquivo e usar "Atualizar status".
let _cfg = { mtime: -1, data: {} };
function loadCfg() {
    let m;
    try { m = fs.statSync(CONFIG_PATH).mtimeMs; } catch (e) { _cfg = { mtime: -1, data: {} }; return _cfg.data; }
    if (m !== _cfg.mtime) {
        let data = {};
        try {
            const j = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
            if (j && typeof j === 'object' && !Array.isArray(j)) data = j;
        } catch (e) { warn('wallet_key.json invalido (JSON mal formatado: confira aspas e virgulas).'); }
        _cfg = { mtime: m, data };
    }
    return _cfg.data;
}
function apiKey() {
    // Prioridade: variavel de ambiente do host (WYVI_API_KEY). O arquivo wallet_key.json NUNCA deve ir junto quando o bot for copiado/enviado a alguem.
    const env = String(process.env.WYVI_API_KEY || '').trim();
    if (env) return env;
    const j = loadCfg();
    const k = String(j.apiKey || j.api_key || j.key || '').trim();
    return /^COLOQUE|^SUA_|^<|^x+$/i.test(k) ? '' : k;
}
function readCfg(k) { return loadCfg()[k] || ''; }

/** Taxa configurada no JSON: { fixo (R$), percentual (%) } -> { fixo_centavos, bps } | null (usa a do provedor). */
function taxaConfig(nome) {
    const t = loadCfg()[nome];
    if (!t || typeof t !== 'object') return null;
    const num = (v) => (v === undefined || v === null || v === '' ? 0 : Number(String(v).replace(',', '.')));
    const fixo = num(t.fixo), pct = num(t.percentual);
    if (!Number.isFinite(fixo) || !Number.isFinite(pct) || fixo < 0 || pct < 0 || pct > 100) {
        warn(`${nome} invalida no wallet_key.json (use numeros: fixo em reais, percentual em %).`);
        return null;
    }
    return { fixo_centavos: Math.round(fixo * 100), bps: Math.round(pct * 100) };
}

/* ------------------------------------------------------------------ http */
/** @returns {Promise<{status:number, json:any, error?:string}>} nunca lanca. error: chave_invalida | network | timeout */
async function req(method, path, { body, idem, timeoutMs = 15_000, retry = false } = {}) {
    const key = apiKey();
    if (!key) return { status: 0, json: {}, error: 'sem_chave' };
    let last = { status: 0, json: {}, error: 'network' };
    for (let i = 0; i <= (retry ? 2 : 0); i++) {
        try {
            const headers = { Authorization: `Bearer ${key}`, Accept: 'application/json' };
            if (body) headers['Content-Type'] = 'application/json';
            if (idem) headers['Idempotency-Key'] = idem;
            const res = await fetch(`${BASE}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
            const text = await res.text().catch(() => '');
            let json = {};
            try { json = text ? JSON.parse(text) || {} : {}; } catch (e) { /* corpo nao-JSON */ }
            if (res.ok) return { status: res.status, json };
            const err = (json && (json.erro || json.error)) || {};
            const code = res.status === 401 || res.status === 403 ? 'chave_invalida' : String(err.codigo || err.code || `http_${res.status}`);
            last = { status: res.status, json, error: code };
            if (res.status !== 429 && res.status < 500) return last; // recusa definitiva: nao repete
        } catch (e) {
            last = { status: 0, json: {}, error: e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? 'timeout' : 'network' };
        }
        if (i < (retry ? 2 : 0)) await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
    return last;
}

/* ------------------------------------------------------------------ estado */
function isEnabled() { return state.enabled; }

function scheduleRetry(client, ms) {
    if (_retryTimer) clearTimeout(_retryTimer);
    _retryTimer = setTimeout(() => { _retryTimer = null; initWallet(client).catch(() => {}); }, ms);
    _retryTimer.unref?.();
}

function initWallet(client) {
    if (client) _client = client;
    if (_inflight) return _inflight;
    _inflight = doInit(_client).finally(() => { _inflight = null; });
    return _inflight;
}

async function doInit(client) {
    if (!apiKey()) { log('desligada (falta a chave no wallet_key.json).'); state.enabled = false; return state; }
    const r = await req('GET', '/conta', { retry: true });
    state.checkedAt = Date.now();
    state.lastDiag = null;
    if (r.status === 200 && r.json && r.json.id) {
        const sit = String(r.json.situacao || '').toLowerCase();
        state.walletId = String(r.json.id);
        state.lastError = null;
        state.enabled = !/bloq|suspen|inativ|encerr/.test(sit);
        log(state.enabled ? 'conectada: pronta para vender.' : `conta com situacao "${sit}": pagamentos desligados.`);
        if (!state.enabled) scheduleRetry(client, 5 * 60_000);
        return state;
    }
    state.enabled = false;
    state.lastError = r.error || `http_${r.status}`;
    warn(`nao consegui validar a chave do wallet_key.json (${state.lastError}).`);
    if (state.lastError !== 'chave_invalida') scheduleRetry(client, 2 * 60_000); // chave recusada nao melhora sozinha: so quando o dono atualizar
    return state;
}

function getState() { return { ...state, configured: !!apiKey(), checking: !!_inflight }; }
async function refresh() { await initWallet(_client); return getState(); }

/* ------------------------------------------------------------------ livro-caixa (quanto DESTE bot pode sacar) */
// A conta no provedor e uma so; o que este bot pode sacar e SO o que ele vendeu (Pix pagos criados por ele, ja sem a taxa de entrada),
// menos o que ja sacou. Nada do saldo geral da conta e usado para calcular o limite de saque.
const LEDGER_PATH = path.join(__dirname, '..', 'DataBaseJson', 'walletLedger.json');
let _lk = Promise.resolve();
const comLock = (fn) => { const r = _lk.then(() => fn()); _lk = r.catch(() => {}); return r; };

function lerLedger() {
    let raw;
    try { raw = fs.readFileSync(LEDGER_PATH, 'utf8'); } catch (e) {
        if (e && e.code === 'ENOENT') return { pendentes: {}, creditos: {}, saques: {} };
        throw new Error('ledger_ilegivel');
    }
    try {
        const j = JSON.parse(raw);
        if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('x');
        return { pendentes: j.pendentes || {}, creditos: j.creditos || {}, saques: j.saques || {} };
    } catch (e) { throw new Error('ledger_corrompido'); } // nunca "zera" sozinho: isso liberaria saque em dobro
}
function gravarLedger(l) {
    const tmp = `${LEDGER_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(l, null, 2));
    fs.renameSync(tmp, LEDGER_PATH);
}
function saldoInicialCents() {
    const v = Math.round(Number(String(loadCfg().saldoInicial ?? 0).replace(',', '.')) * 100);
    return Number.isSafeInteger(v) && v > 0 ? v : 0;
}
/** Quanto este bot ja ganhou (liquido de taxa) menos o que ja sacou/reservou. */
function vendasDisponiveis(l) {
    let t = saldoInicialCents();
    for (const c of Object.values(l.creditos)) if (c && !c.estornado) t += Number(c.net) || 0;
    for (const w of Object.values(l.saques)) if (w && w.status !== 'falhou') t -= Number(w.bruto) || 0;
    return Math.max(0, t);
}
async function registrarPendente(txid, grossCents, orderId) {
    try {
        await comLock(() => { const l = lerLedger(); l.pendentes[txid] = { gross: grossCents, orderId: String(orderId || ''), at: Date.now() }; gravarLedger(l); });
    } catch (e) { warn(`nao consegui registrar a cobranca ${txid} no livro-caixa (${e.message}): a venda nao entrara no saldo de saque.`); }
}
/** Chamado quando o provedor confirma PAGO. Idempotente por txid: consultar 100 vezes credita uma. */
async function creditar(txid) {
    const antes = lerLedger();
    if (antes.creditos[txid]) return;
    const p = antes.pendentes[txid];
    if (!p) { warn(`cobranca ${txid} paga mas sem registro no livro-caixa (criada antes desta versao?): nao creditada.`); return; }
    const pv = await previewTaxas(p.gross);
    if (!pv.ok) return; // sem taxa nao da para saber o liquido: tenta de novo na proxima consulta
    const net = Math.max(0, p.gross - pv.fees.total_fees_cents);
    await comLock(() => {
        const l = lerLedger();
        if (l.creditos[txid]) return;
        l.creditos[txid] = { net, gross: p.gross, orderId: p.orderId, at: Date.now() };
        delete l.pendentes[txid];
        gravarLedger(l);
        log(`venda creditada: ${txid} liquido=${net}`);
    });
}
async function estornar(txid) {
    await comLock(() => { const l = lerLedger(); if (l.creditos[txid] && !l.creditos[txid].estornado) { l.creditos[txid].estornado = true; gravarLedger(l); } });
}

/* ------------------------------------------------------------------ cobranca Pix */
const mapSit = (s) => {
    const v = String(s || '').toLowerCase();
    if (v.startsWith('pag') || v === 'concluida' || v === 'concluída') return 'PAID';
    if (v.startsWith('expir')) return 'EXPIRED';
    if (v.startsWith('cancel')) return 'CANCELLED';
    if (v.startsWith('estorn') || v.startsWith('devolv')) return 'REFUNDED';
    return 'PENDING'; // desconhecido nunca vira PAID
};

/**
 * @param {{orderId:string, customerId:string, product:string, variant?:string|null, quantity:number, amountCents:number, guildId?:string}} p
 * @returns {Promise<{ok:true, payment:{id:string,status:string,copia_e_cola:string|null,expires_at:string|null}} | {ok:false, error:string, code?:string}>}
 */
async function criarPix(p) {
    if (!Number.isSafeInteger(p.amountCents) || p.amountCents < 50) return { ok: false, error: 'invalid_amount' };
    const r = await req('POST', '/cobrancas', {
        body: {
            valor_centavos: p.amountCents,
            referencia: `pedido-${String(p.orderId)}`.slice(0, 120),
            descricao: String(p.product || 'Pedido').slice(0, 140),
            expiracao_segundos: 600,
            meio: 'pix',
        },
        idem: `BOT-${String(p.orderId)}-${p.amountCents}`.slice(0, 120), // mesmo pedido e valor => mesma cobranca
        retry: true,
    });
    const c = r.json || {};
    if ((r.status === 200 || r.status === 201) && typeof c.txid === 'string' && typeof c.copia_e_cola === 'string') {
        await registrarPendente(c.txid, p.amountCents, p.orderId);
        return { ok: true, payment: { id: c.txid, status: 'PENDING', copia_e_cola: c.copia_e_cola, expires_at: c.expira_em || null } };
    }
    if (r.error === 'chave_invalida') { state.enabled = false; state.lastError = 'chave_invalida'; }
    return { ok: false, error: r.error || `http_${r.status}`, code: r.error };
}

/** @returns {Promise<{ok:true,status:string}|{ok:false}>} status: PENDING | PAID | EXPIRED | CANCELLED | REFUNDED */
async function consultarPix(id) {
    if (!/^[0-9a-f]{20,64}$/i.test(String(id))) return { ok: false };
    const r = await req('GET', `/cobrancas/${id}`, { timeoutMs: 8_000, retry: true });
    if (r.status === 200 && r.json && r.json.situacao !== undefined) {
        const status = mapSit(r.json.situacao);
        try {
            if (status === 'PAID') await creditar(String(id));
            else if (status === 'REFUNDED') await estornar(String(id));
        } catch (e) { warn(`livro-caixa: ${e.message}`); }
        return { ok: true, status };
    }
    return { ok: false };
}

function reaisParaCentavos(valor) {
    const c = Math.round(Number(valor) * 100);
    return Number.isSafeInteger(c) ? c : NaN;
}

/* ------------------------------------------------------------------ taxas */
function taxaPagaPeloCliente() {
    try { return db().get('pagamentos.OrynWalletTaxaCliente') === true; } catch (e) { return false; }
}

let _taxas = null;
async function lerTaxas() {
    if (_taxas && Date.now() - _taxas.at < 10 * 60_000) return _taxas.rows;
    const r = await req('GET', '/taxas', { retry: true });
    if (r.status !== 200 || !Array.isArray(r.json.taxas)) {
        warn(`nao consegui ler as taxas (${r.error || `http_${r.status}`}). Defina "taxaEntrada" e "taxaSaida" no wallet_key.json.`);
        return null;
    }
    _taxas = { at: Date.now(), rows: r.json.taxas };
    return _taxas.rows;
}
const taxaDe = (row, bruto) => Number(row.fixo_centavos) + Math.ceil((bruto * Number(row.bps)) / 10_000);

/** Quanto o provedor cobraria de um bruto de cobranca Pix (preview: nada e criado). */
async function previewTaxas(grossCents) {
    let row = taxaConfig('taxaEntrada');
    if (!row) {
        const rows = await lerTaxas();
        row = rows && rows.find((x) => x && x.ativo !== false && /cobranca|charge|pix_in|recebimento/i.test(String(x.recurso)) && !/transfer/i.test(String(x.recurso)));
    }
    if (!row || !Number.isSafeInteger(row.fixo_centavos) || !Number.isSafeInteger(row.bps)) return { ok: false, error: 'fee_unavailable' };
    const fee = taxaDe(row, grossCents);
    return { ok: true, fees: { total_fees_cents: fee, seller_amount_cents: grossCents - fee, open_wallet_fee_cents: 0, gateway_fee_cents: fee } };
}

/** Soma ao carrinho a taxa do Pix para o vendedor receber o valor cheio. A taxa cresce com o bruto: acha o ponto fixo. */
async function somarTaxaAoValor(baseCents, ctx) {
    if (!taxaPagaPeloCliente()) return { ok: true, baseCents, taxaCents: 0, totalCents: baseCents, owFeeCents: 0, gatewayFeeCents: 0, aplicada: false };
    if (!Number.isSafeInteger(baseCents) || baseCents < 50) return { ok: false, error: 'invalid_amount' };
    let gross = baseCents;
    let ultimo = null;
    for (let i = 0; i < 3; i++) {
        const p = await previewTaxas(gross, ctx);
        if (!p.ok) return { ok: false, error: p.error };
        ultimo = p.fees;
        const proximo = baseCents + ultimo.total_fees_cents;
        if (proximo === gross) break;
        gross = proximo;
    }
    if (!ultimo || ultimo.seller_amount_cents < baseCents) {
        const p = await previewTaxas(gross, ctx);
        if (!p.ok) return { ok: false, error: p.error };
        ultimo = p.fees;
        if (ultimo.seller_amount_cents < baseCents) return { ok: false, error: 'fee_unstable' };
    }
    return { ok: true, baseCents, taxaCents: gross - baseCents, totalCents: gross, owFeeCents: 0, gatewayFeeCents: ultimo.gateway_fee_cents, aplicada: gross > baseCents };
}

/* ------------------------------------------------------------------ carteira: saldo, chave Pix e saque */
const TIPOS = ['CPF', 'CNPJ', 'EMAIL', 'TELEFONE', 'ALEATORIA'];
const MIN_SAQUE = { AUTOMATICO: 150, MANUAL: 20 };

function normalizarChave(tipo, raw) {
    let k = String(raw || '').trim();
    if (!TIPOS.includes(tipo)) return null;
    if (tipo === 'CPF' || tipo === 'CNPJ') { k = k.replace(/\D/g, ''); return k.length === (tipo === 'CPF' ? 11 : 14) ? k : null; }
    if (tipo === 'TELEFONE') {
        let d = k.replace(/\D/g, '');
        if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
        return d.length === 10 || d.length === 11 ? `+55${d}` : null;
    }
    if (tipo === 'EMAIL') { k = k.toLowerCase(); return /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(k) ? k : null; }
    k = k.toLowerCase();
    return /^[0-9a-f-]{32,36}$/.test(k) ? k : null;
}
const mascarar = (t, k) => (t === 'EMAIL' ? k.replace(/^(.).*(@.*)$/, '$1***$2') : k.length <= 6 ? '***' : `${k.slice(0, 3)}***${k.slice(-2)}`);

const chaveFixada = () => { const f = loadCfg().chaveSaque; return !!(f && typeof f === 'object' && (String(f.tipo || '').trim() || String(f.valor || '').trim())); };

const carteira = {
    /** @returns {Promise<{ok:true, saldo:{disponivel:number,pendente:number,bloqueado:number,gastavel:number,devedor:number}, chave:{tipo:string,masked:string}|null}|{ok:false,error:string}>} */
    async saldo() {
        const r = await req('GET', '/saldo', { retry: true });
        const b = r.json || {};
        if (r.status !== 200 || !Number.isSafeInteger(b.gastavel_centavos)) return { ok: false, error: r.error || `http_${r.status}` };
        let vendas;
        try { vendas = vendasDisponiveis(lerLedger()); } catch (e) { return { ok: false, error: e.message }; }
        // So o que ESTE bot vendeu. O saldo geral da conta nunca e mostrado nem usado como limite (so como teto: nao da para sacar o que o provedor ainda nao liberou).
        return { ok: true, saldo: { vendas, gastavel: Math.min(vendas, b.gastavel_centavos) }, chave: carteira.chave() };
    },
    /** Destino do saque. Se \"chaveSaque\" estiver no wallet_key.json ela manda e NAO pode ser trocada pelo Discord. */
    destino() {
        const f = loadCfg().chaveSaque;
        if (chaveFixada()) {
            const t = String(f.tipo || '').trim().toUpperCase();
            const k = normalizarChave(t, f.valor);
            return k ? { tipo: t, valor: k, fixa: true } : null; // fixada mas invalida => sem destino (nunca cai no banco)
        }
        try {
            const c = db().get('pagamentos.WyviChave');
            return c && c.tipo && c.valor ? { tipo: c.tipo, valor: c.valor, fixa: false } : null;
        } catch (e) { return null; }
    },
    chave() {
        const c = carteira.destino();
        return c ? { tipo: c.tipo, masked: mascarar(c.tipo, c.valor), fixa: c.fixa } : null;
    },
    definirChave(tipo, raw) {
        if (chaveFixada()) return { ok: false, error: 'chave_fixada' };
        const t = String(tipo || '').trim().toUpperCase();
        const k = normalizarChave(t, raw);
        if (!k) return { ok: false, error: 'chave_invalida' };
        db().set('pagamentos.WyviChave', { tipo: t, valor: k });
        return { ok: true, chave: { tipo: t, masked: mascarar(t, k) } };
    },
    /**
     * Saca `brutoCents` do saldo gastavel da conta para a chave Pix cadastrada.
     * O provedor soma a tarifa POR FORA do valor enviado: enviamos (bruto - tarifa) e o total debitado fecha em `brutoCents`.
     * requestId estavel (uuid do formulario) => repetir o mesmo pedido nunca saca duas vezes.
     */
    async sacar(requestId, brutoCents) {
        const c = carteira.destino();
        if (!c) return { ok: false, error: 'sem_chave_pix' };
        if (!/^[0-9a-f-]{36}$/i.test(String(requestId)) || !Number.isSafeInteger(brutoCents) || brutoCents < 1) return { ok: false, error: 'invalid_amount' };
        const modo = String(readCfg('modoSaque')).toUpperCase() === 'MANUAL' ? 'MANUAL' : 'AUTOMATICO';
        if (brutoCents < MIN_SAQUE[modo]) return { ok: false, error: 'abaixo_do_minimo', minimo: MIN_SAQUE[modo] };

        let jaReservado = false;
        try {
            const ja = lerLedger().saques[requestId];
            if (ja && ja.status !== 'falhou') { if (ja.bruto !== brutoCents) return { ok: false, error: 'invalid_amount' }; jaReservado = true; }
        } catch (e) { return { ok: false, error: e.message }; }
        const s = await carteira.saldo();
        if (!s.ok) return { ok: false, error: s.error };
        // Repeticao de um pedido ja reservado (ex.: resposta incerta) nao e rechecada contra as vendas: o valor ja foi separado.
        if (!jaReservado && brutoCents > s.saldo.gastavel) return { ok: false, error: 'saldo_insuficiente', gastavel: s.saldo.gastavel };

        let row = taxaConfig('taxaSaida');
        if (!row) {
            const rows = await lerTaxas();
            const rec = modo === 'MANUAL' ? 'transfer_pix_manual' : 'transfer_pix_auto';
            row = rows && rows.find((x) => x && x.recurso === rec && x.ativo !== false);
        }
        if (!row || !Number.isSafeInteger(row.fixo_centavos) || !Number.isSafeInteger(row.bps)) return { ok: false, error: 'tarifa_indisponivel' };
        const tarifa = taxaDe(row, brutoCents);
        const enviar = brutoCents - tarifa;
        if (enviar < 1) return { ok: false, error: 'abaixo_do_minimo', minimo: tarifa + 1 };

        // Reserva ANTES de chamar o provedor (sob trava): dois saques ao mesmo tempo nao passam do que foi vendido.
        let reservou;
        try {
            reservou = await comLock(() => {
                const l = lerLedger();
                const ja = l.saques[requestId];
                if (ja && ja.status !== 'falhou') return { ok: true }; // repeticao do mesmo pedido: ja reservado
                const disp = vendasDisponiveis(l);
                if (brutoCents > disp) return { ok: false, gastavel: disp };
                l.saques[requestId] = { bruto: brutoCents, status: 'pendente', at: Date.now() };
                gravarLedger(l);
                return { ok: true };
            });
        } catch (e) { return { ok: false, error: e.message }; }
        if (!reservou.ok) return { ok: false, error: 'saldo_insuficiente', gastavel: reservou.gastavel };

        const r = await req('POST', '/transferencias', {
            body: { valor_centavos: enviar, modo, chave: c.valor, tipo_chave: c.tipo, referencia: `saque-${String(requestId).slice(0, 36)}`, descricao: 'Saque Open Wallet' },
            idem: `BOT-WD-${requestId}`,
            retry: true,
        });
        const t = r.json || {};
        if ((r.status === 200 || r.status === 201) && typeof t.txid === 'string') {
            await comLock(() => { const l = lerLedger(); if (l.saques[requestId]) { l.saques[requestId].status = 'ok'; l.saques[requestId].txid = t.txid; gravarLedger(l); } }).catch(() => {});
            return { ok: true, txid: t.txid, situacao: String(t.situacao || 'processando').toLowerCase(), enviadoCents: t.valor_centavos ?? enviar, tarifaCents: t.taxa_centavos ?? tarifa, debitadoCents: t.total_debitado_centavos ?? brutoCents };
        }
        // Falha de rede/timeout NAO prova que o saque nao saiu: o mesmo requestId e seguro de repetir.
        const incerto = r.error === 'network' || r.error === 'timeout' || r.status >= 500;
        if (!incerto) await comLock(() => { const l = lerLedger(); if (l.saques[requestId]) { l.saques[requestId].status = 'falhou'; gravarLedger(l); } }).catch(() => {}); // recusa definitiva: libera a reserva
        return { ok: false, error: r.error || `http_${r.status}`, incerto };
    },
};

module.exports = { carteira, getState, refresh, initWallet, isEnabled, criarPix, consultarPix, reaisParaCentavos, taxaPagaPeloCliente, previewTaxas, somarTaxaAoValor };
