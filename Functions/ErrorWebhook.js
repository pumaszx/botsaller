// Envia erros e situacoes estranhas do bot para um webhook do Discord.
//
// - Captura sozinho: console.error, unhandledRejection, uncaughtException, erros do client e shards.
// - Evita spam: mesmo erro repetido dentro de 60s vira contador ("+N repetidos") e a fila tem limite.
// - Esconde segredos (tokens, chaves de API, URLs de webhook) antes de enviar.
// - Nunca derruba o bot: qualquer falha ao enviar e ignorada (sem loop de erro).
//
// URL: variavel de ambiente ERROR_WEBHOOK_URL (se existir) ou o padrao abaixo.
// Uso manual em qualquer arquivo:  require('./ErrorWebhook').reportar('Origem', erro, { nivel: 'alerta', extra: 'detalhe' })
const axios = require('axios');

const URL_PADRAO = 'https://discord.com/api/webhooks/1563763054318063669/JLvRGEwYmLCCG1UtV0IoDWrMUuh_g-JqcYNKWzk9mCpf2G9GvV9Mrr42QItsLFdKJyrQ';
const JANELA_REPETIDOS_MS = 60 * 1000;
const INTERVALO_ENVIO_MS = 1500;
const MAX_FILA = 40;
const MAX_SINAIS = 500;

const SEGREDOS = [
    /discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+/gi,
    /gsk_[A-Za-z0-9]{10,}/g,
    /sk-[A-Za-z0-9_-]{20,}/g,
    /[MNO][A-Za-z\d_-]{23,27}\.[\w-]{6}\.[\w-]{25,}/g,
    /((?:token|secret|senha|password|authorization|api[_-]?key)["']?\s*[:=]\s*["']?)[^\s"',}]{6,}/gi,
];

function esconder(texto) {
    let t = String(texto ?? '');
    for (const re of SEGREDOS) t = t.replace(re, (m, g1) => (typeof g1 === 'string' ? `${g1}[oculto]` : '[oculto]'));
    return t;
}

const urlWebhook = () => process.env.ERROR_WEBHOOK_URL || URL_PADRAO;

const fila = [];
let enviando = false;
let descartados = 0;
const sinais = new Map();   // assinatura -> { ultimoEnvio, repetidos }
let clientRef = null;
let instalado = false;
const consoleErrorOriginal = console.error.bind(console);

function texto(erro) {
    if (erro instanceof Error) return erro.stack || `${erro.name}: ${erro.message}`;
    if (typeof erro === 'string') return erro;
    try { return JSON.stringify(erro, null, 2); } catch { return String(erro); }
}

function assinatura(origem, corpo) {
    const base = String(corpo).split('\n').slice(0, 2).join(' ').replace(/\d{5,}/g, '#').replace(/\s+/g, ' ').slice(0, 200);
    return `${origem}|${base}`;
}

function montarEmbed({ origem, nivel, corpo, extra, repetidos }) {
    const alerta = nivel === 'alerta';
    const fields = [];
    if (extra) fields.push({ name: 'Detalhes', value: esconder(extra).slice(0, 1000) });
    if (repetidos > 0) fields.push({ name: 'Repeticoes', value: `+${repetidos} igual(is) nos ultimos instantes`, inline: true });
    if (descartados > 0) { fields.push({ name: 'Descartados', value: `${descartados} aviso(s) por excesso de volume`, inline: true }); descartados = 0; }
    const tag = clientRef?.user?.tag || 'bot';
    return {
        title: `${alerta ? '⚠️ Alerta' : '🚨 Erro'} | ${String(origem).slice(0, 200)}`,
        description: `\`\`\`\n${esconder(corpo).replace(/```/g, "'''").slice(0, 3500)}\n\`\`\``,
        color: alerta ? 0xf1c40f : 0xe74c3c,
        fields,
        footer: { text: `${tag} • ${process.env.NODE_ENV || 'production'}` },
        timestamp: new Date().toISOString(),
    };
}

async function processarFila() {
    if (enviando) return;
    enviando = true;
    try {
        while (fila.length) {
            const embed = fila.shift();
            try {
                await axios.post(urlWebhook(), { username: 'Logs do Bot', embeds: [embed] }, { timeout: 8000 });
            } catch (e) {
                const st = e?.response?.status;
                if (st === 429) {
                    const espera = Math.min(30, Number(e.response?.data?.retry_after) || 5) * 1000;
                    fila.unshift(embed);
                    await new Promise(r => setTimeout(r, espera));
                }
                // 404/401 (webhook apagado) ou rede fora: descarta em silencio
            }
            await new Promise(r => setTimeout(r, INTERVALO_ENVIO_MS));
        }
    } finally {
        enviando = false;
    }
}

function reportar(origem, erro, { nivel = 'erro', extra = '' } = {}) {
    try {
        const corpo = texto(erro);
        const sig = assinatura(origem, corpo);
        const agora = Date.now();
        const s = sinais.get(sig);
        if (s && agora - s.ultimoEnvio < JANELA_REPETIDOS_MS) { s.repetidos++; return; }
        const repetidos = s ? s.repetidos : 0;
        sinais.set(sig, { ultimoEnvio: agora, repetidos: 0 });
        if (sinais.size > MAX_SINAIS) sinais.delete(sinais.keys().next().value);

        if (fila.length >= MAX_FILA) { fila.shift(); descartados++; }
        fila.push(montarEmbed({ origem, nivel, corpo, extra, repetidos }));
        processarFila();
    } catch { /* nunca propaga */ }
}

// Mensagens de console.error que sao ruido conhecido (nao vale alertar).
const RUIDO = [/DeprecationWarning/i, /\b(10062|40060|10008)\b/, /Unknown interaction/i, /Interaction has already been acknowledged/i];

function instalar(client) {
    if (client) clientRef = client;
    if (instalado) return;
    instalado = true;

    console.error = (...args) => {
        consoleErrorOriginal(...args);
        try {
            const partes = args.map(a => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : texto(a)));
            const msg = partes.join(' ');
            if (!msg.trim() || RUIDO.some(re => re.test(msg))) return;
            const m = /^\s*(\[[^\]]{1,60}\])/.exec(msg);
            reportar(m ? m[1] : 'console.error', msg);
        } catch { /* ignora */ }
    };

    if (client && typeof client.on === 'function') {
        client.on('error', (e) => reportar('Discord client error', e));
        client.on('shardError', (e, id) => reportar(`Shard ${id} error`, e));
        client.on('shardDisconnect', (ev, id) => reportar(`Shard ${id} desconectou`, `Codigo ${ev?.code ?? '?'}`, { nivel: 'alerta' }));
        client.on('invalidated', () => reportar('Sessao do Discord invalidada', 'O client foi invalidado.'));
    }

    process.on('warning', (w) => {
        if (w && (w.name === 'DeprecationWarning' || /deprecat/i.test(String(w.message)))) return;
        reportar(`Warning: ${w?.name || 'node'}`, w, { nivel: 'alerta' });
    });
}

module.exports = { instalar, reportar, esconder };
