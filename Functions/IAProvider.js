// Camada unica de IA do chat: Groq OU ChatGPT (OpenAI). As duas falam o mesmo formato (chat/completions),
// entao texto, imagem (visao) e audio (transcricao Whisper) passam por aqui.
const axios = require("axios");
const { JsonDatabase } = require("wio.db");
const { getGroqKey, modeloAposentado, prepararCorpoGroq } = require("./GroqClient");

const iaConfig = new JsonDatabase({ databasePath: "./DataBaseJson/iaConfig.json" });

const PROVEDORES = {
    groq: {
        nome: "Groq",
        base: "https://api.groq.com/openai/v1",
        // Llama 3.3 e Llama 4 foram desligados pela Groq. gpt-oss-120b = texto; qwen3.8-27b = texto + imagem.
        texto: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b"],
        visao: ["qwen/qwen3.8-27b"],
        audio: ["whisper-large-v3-turbo", "whisper-large-v3"],
        maxImagens: 5,
        maxBytesImagem: 3 * 1024 * 1024 // a Groq limita o pedido em base64 a ~4MB
    },
    openai: {
        nome: "ChatGPT (OpenAI)",
        base: "https://api.openai.com/v1",
        texto: ["gpt-4o-mini", "gpt-4.1-mini"],
        visao: ["gpt-4o-mini", "gpt-4.1-mini"],
        audio: ["whisper-1", "gpt-4o-mini-transcribe"],
        maxImagens: 5,
        maxBytesImagem: 15 * 1024 * 1024
    }
};

function limparChaveGeral(raw) {
    let s = String(raw ?? "").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").trim().replace(/^["'`]+|["'`]+$/g, "").trim();
    s = s.replace(/^(?:export\s+)?(?:GROQ_API_KEY|OPENAI_API_KEY)\s*=\s*/i, "").replace(/^bearer\s+/i, "");
    s = s.replace(/^["'`]+|["'`]+$/g, "").replace(/\s+/g, "");
    return s;
}

function getKey(prov) {
    if (prov === "groq") return getGroqKey();
    return limparChaveGeral(iaConfig.get("chatgpt_key"));
}
function temKey(prov) { return !!getKey(prov); }

// Provedor escolhido no painel. Se ele nao tem chave mas o outro tem, usa o que tem chave (a IA nao fica muda).
function provedorAtual() {
    const escolhido = iaConfig.get("provedor") === "openai" ? "openai" : "groq";
    if (temKey(escolhido)) return escolhido;
    const outro = escolhido === "groq" ? "openai" : "groq";
    return temKey(outro) ? outro : escolhido;
}
function temKeyAtual() { return temKey(provedorAtual()); }
function nomeProvedor(prov = provedorAtual()) { return PROVEDORES[prov].nome; }

function listaModelos(prov, tipo) {
    const p = PROVEDORES[prov];
    const custom = tipo === "texto"
        ? (iaConfig.get(`modelo_${prov}`) || (prov === "groq" ? iaConfig.get("modelo") : null))
        : iaConfig.get(`modelo_${tipo}_${prov}`);
    // modelo salvo no painel que a Groq ja desligou e ignorado (senao a IA ficaria muda)
    return [...new Set([custom, ...p[tipo]].filter((m) => m && !(prov === "groq" && modeloAposentado(m))))];
}

function montarErro(e, prov) {
    const msg = e.response?.data?.error?.message || e.message;
    const err = new Error(`${PROVEDORES[prov].nome}: ${msg}`);
    err.status = e.response?.status;
    err.provedor = prov;
    err.keyInvalida = err.status === 401;
    err.limite = err.status === 429;
    err.modeloInvalido = (err.status === 400 || err.status === 404) && /model|decommission/i.test(String(msg));
    return err;
}

// Mesmo formato da API: completion.choices[0].message.content
async function chat({ messages, maxTokens = 1000, temperature = 0.7, timeout = 30000, visao = false, extra = {} }) {
    const prov = provedorAtual();
    const key = getKey(prov);
    if (!key) throw new Error(`API key do ${PROVEDORES[prov].nome} nao configurada.`);
    const modelos = listaModelos(prov, visao ? "visao" : "texto");
    // presence/frequency penalty so no ChatGPT (a Groq pode recusar esses campos)
    const extras = prov === "openai" ? { presence_penalty: 0.3, frequency_penalty: 0.2, ...extra } : { ...extra };
    let ultimo;
    for (const model of modelos) {
        try {
            const corpoBase = { model, messages, max_completion_tokens: maxTokens, temperature, ...extras };
            const r = await axios.post(
                `${PROVEDORES[prov].base}/chat/completions`,
                prov === "groq" ? prepararCorpoGroq(model, corpoBase) : corpoBase,
                { headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, timeout }
            );
            return r.data;
        } catch (e) {
            ultimo = montarErro(e, prov);
            if (!ultimo.modeloInvalido) throw ultimo; // so tenta o proximo modelo se este foi aposentado/nao existe
        }
    }
    throw ultimo;
}

const EXT_AUDIO = ["flac", "mp3", "mp4", "mpeg", "mpga", "m4a", "ogg", "wav", "webm"];
function nomeAudio(nome, mime) {
    const ext = String(nome || "").split(".").pop().toLowerCase();
    if (EXT_AUDIO.includes(ext)) return nome;
    const porMime = { "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/webm": "webm", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/flac": "flac", "video/mp4": "mp4", "video/webm": "webm" };
    return `audio.${porMime[String(mime || "").split(";")[0]] || "ogg"}`;
}

// Audio -> texto (Whisper). Aceita ate 25MB.
async function transcrever(buffer, nome, mime) {
    const prov = provedorAtual();
    const key = getKey(prov);
    if (!key) throw new Error(`API key do ${PROVEDORES[prov].nome} nao configurada.`);
    let ultimo;
    for (const model of listaModelos(prov, "audio")) {
        const form = new FormData();
        form.append("file", new Blob([buffer], { type: String(mime || "audio/ogg").split(";")[0] }), nomeAudio(nome, mime));
        form.append("model", model);
        form.append("response_format", "json");
        const resp = await fetch(`${PROVEDORES[prov].base}/audio/transcriptions`, {
            method: "POST",
            headers: { Authorization: `Bearer ${key}` },
            body: form,
            signal: AbortSignal.timeout(60000)
        });
        const dados = await resp.json().catch(() => ({}));
        if (resp.ok) return String(dados.text || "").trim();
        const msg = dados?.error?.message || `HTTP ${resp.status}`;
        const err = new Error(`${PROVEDORES[prov].nome}: ${msg}`);
        err.status = resp.status;
        err.provedor = prov;
        err.keyInvalida = resp.status === 401;
        err.limite = resp.status === 429;
        ultimo = err;
        if (!((resp.status === 400 || resp.status === 404) && /model|decommission/i.test(msg))) throw err;
    }
    throw ultimo;
}

async function baixar(url, maxBytes) {
    const r = await axios.get(url, { responseType: "arraybuffer", timeout: 30000, maxContentLength: maxBytes, maxBodyLength: maxBytes });
    return Buffer.from(r.data);
}

// Testa a chave sem gastar tokens (lista os modelos).
async function validarChave(prov, key) {
    try {
        await axios.get(`${PROVEDORES[prov].base}/models`, { headers: { Authorization: `Bearer ${key}` }, timeout: 10000 });
        return { ok: true };
    } catch (e) {
        if (e.response?.status === 401) return { ok: false, motivo: e.response?.data?.error?.message || "Chave recusada." };
        return { ok: null, motivo: e.response?.data?.error?.message || e.message };
    }
}

module.exports = {
    PROVEDORES, iaConfig, limparChaveGeral, getKey, temKey, provedorAtual, temKeyAtual, nomeProvedor,
    chat, transcrever, baixar, validarChave
};
