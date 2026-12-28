// Cliente Groq compartilhado (SistemaIA, FeedbackMonitor, ImapMonitor)
// Usa axios direto na API da Groq, sem depender do pacote "openai".
const axios = require("axios");
const { JsonDatabase } = require("wio.db");

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models";
// Modelos Llama 3.x e Llama 4 foram desligados pela Groq (llama-3.3-70b e llama-3.1-8b em 16/08/2026).
// Substitutos recomendados pela propria Groq: gpt-oss-120b (pesado), gpt-oss-20b (rapido) e qwen3.8-27b (texto + imagem).
const MODELO_PADRAO = "openai/gpt-oss-120b"; // conversa / tarefas mais pesadas
const MODELO_RAPIDO = "openai/gpt-oss-20b";  // tarefas curtas (classificacao, extracao)
const MODELO_RESERVA = "qwen/qwen3.8-27b";   // usado se o modelo escolhido nao existir mais

// Modelos que a Groq ja desligou (ou desliga em breve). Se algum ficou salvo no painel, e ignorado e vale o padrao.
const MODELOS_APOSENTADOS = new Set([
    "llama-3.3-70b-versatile", "llama-3.1-8b-instant", "llama-3.3-70b-specdec", "llama3-70b-8192", "llama3-8b-8192",
    "meta-llama/llama-4-scout-17b-16e-instruct", "meta-llama/llama-4-maverick-17b-128e-instruct", "meta-llama/llama-guard-4-12b",
    "qwen/qwen3-32b", "qwen/qwen3.6-27b", "deepseek-r1-distill-llama-70b", "moonshotai/kimi-k2-instruct", "moonshotai/kimi-k2-instruct-0905",
    "groq/compound", "groq/compound-mini"
]);
function modeloAposentado(m) { return MODELOS_APOSENTADOS.has(String(m || "").trim().toLowerCase()); }

// gpt-oss e qwen3.x "pensam" antes de responder e esse raciocinio conta nos tokens. Sem isso, respostas curtas voltam vazias.
function prepararCorpoGroq(model, corpo) {
    const c = { ...corpo, model };
    if (/^openai\/gpt-oss/i.test(model)) {
        if (!c.reasoning_effort) c.reasoning_effort = "low";
        c.max_completion_tokens = (Number(c.max_completion_tokens) || 1000) + 512;
    } else if (/^qwen\//i.test(model)) {
        if (!c.reasoning_effort) c.reasoning_effort = "none";
    }
    return c;
}

const iaConfig = new JsonDatabase({ databasePath: "./DataBaseJson/iaConfig.json" });

// Chave da Groq: groq_key (novo). Aceita a chave antiga (openai_key) apenas se for gsk_.
// Tira o lixo que costuma vir junto quando a chave e colada: espacos, quebras de linha, caracteres invisiveis,
// aspas, "Bearer " e "GROQ_API_KEY=". Qualquer um desses faz a Groq responder "Invalid API Key".
function limparChave(raw) {
    let s = String(raw ?? "").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").trim();
    s = s.replace(/^(?:export\s+)?GROQ_API_KEY\s*=\s*/i, "").replace(/^bearer\s+/i, "");
    s = s.replace(/^["'`]+|["'`]+$/g, "").replace(/\s+/g, "");
    return s;
}

function getGroqKey() {
    const nova = limparChave(iaConfig.get("groq_key"));
    if (nova) return nova;
    const antiga = limparChave(iaConfig.get("openai_key"));
    if (antiga.startsWith("gsk_")) return antiga;
    return "";
}

function temGroqKey() { return !!getGroqKey(); }

// Retorna o mesmo formato da API (completion.choices[0].message.content)
async function groqChat({ messages, model = MODELO_PADRAO, maxTokens = 1000, temperature = 0.7, extra = {}, timeout = 30000, key }) {
    const apiKey = key || getGroqKey();
    if (!apiKey) throw new Error("API key da Groq nao configurada.");
    const candidatos = [...new Set([modeloAposentado(model) ? MODELO_PADRAO : model, MODELO_RESERVA])];
    let ultimo;
    for (const m of candidatos) {
        try {
            const corpo = prepararCorpoGroq(m, { messages, max_completion_tokens: maxTokens, temperature, ...extra });
            let tentativa = 0;
            for (;;) {
                try {
                    const r = await axios.post(GROQ_URL, corpo, { headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, timeout });
                    return r.data;
                } catch (e429) {
                    // Limite de tokens por minuto (429): a Groq informa em quantos segundos libera. Espera e tenta de novo (ate 2x, no maximo 20s cada).
                    if (e429.response?.status !== 429 || tentativa >= 2) throw e429;
                    const msg429 = String(e429.response?.data?.error?.message || "");
                    const ra = Number(e429.response?.headers?.["retry-after"]);
                    const m = msg429.match(/try again in\s+(?:(\d+)m)?\s*([\d.]+)s/i);
                    const espera = Number.isFinite(ra) && ra > 0 ? ra * 1000 : (m ? ((Number(m[1] || 0) * 60) + Number(m[2])) * 1000 : 0);
                    if (!espera || espera > 20000) throw e429;
                    tentativa++;
                    await new Promise(r => setTimeout(r, espera + 300));
                }
            }
        } catch (e) {
            const msg = e.response?.data?.error?.message || e.message;
            const err = new Error(`Groq: ${msg}`);
            err.status = e.response?.status;
            err.keyInvalida = e.response?.status === 401; // chave recusada (revogada, apagada ou digitada errada)
            err.modeloInvalido = (err.status === 400 || err.status === 404) && /model|decommission/i.test(String(msg));
            ultimo = err;
            if (!err.modeloInvalido) throw err; // so tenta o modelo reserva se este foi aposentado/nao existe
        }
    }
    throw ultimo;
}

// Testa a chave na Groq sem gastar tokens (lista os modelos).
// ok: true = aceita | false = recusada (401) | null = nao deu para saber (rede, limite, instabilidade da Groq).
async function validarChave(key) {
    try {
        await axios.get(GROQ_MODELS_URL, { headers: { Authorization: `Bearer ${key}` }, timeout: 10000 });
        return { ok: true };
    } catch (e) {
        if (e.response?.status === 401) return { ok: false, motivo: e.response?.data?.error?.message || "Chave recusada pela Groq." };
        return { ok: null, motivo: e.response?.data?.error?.message || e.message };
    }
}

module.exports = { getGroqKey, temGroqKey, limparChave, validarChave, groqChat, MODELO_PADRAO, MODELO_RAPIDO, MODELO_RESERVA, modeloAposentado, prepararCorpoGroq, GROQ_URL };
