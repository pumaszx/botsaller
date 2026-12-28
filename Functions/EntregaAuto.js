// Linha de entrega automatica com variantes de cor (emojis customizados do bot).
const { eTexto } = require("./EmojiAuto");
const { config } = require("./PersonalizarRecibo");
const PARTES = 7;
const CORES = ["verde", "laranja", "rosa", "preto", "branco", "amarelo", "vermelho", "azul", "roxo"];
const TEXTO_PADRAO = "**Entrega Automática!**";

const nomeCor = (cor) => {
    const c = String(cor || "").trim().toLowerCase();
    return CORES.includes(c) ? c : "verde";
};

/** Monta a linha com TODAS as 7 partes de um conjunto (entrega_<cor>_1..7). Conjunto incompleto => "" (nunca mistura cores). */
function montarConjunto(prefixo) {
    let out = "";
    for (let i = 1; i <= PARTES; i++) {
        const t = eTexto(`${prefixo}_${i}`);
        if (!t) return "";
        out += t;
    }
    return out;
}

/** Nomes dos emojis que a cor escolhida precisa (usado para criar os que faltarem). */
function nomesDaCor(cor) {
    const c = nomeCor(cor);
    return Array.from({ length: PARTES }, (_, i) => `entrega_${c}_${i + 1}`);
}

/** Ha alguma parte da cor sem emoji registrado? */
function corIncompleta(cor) {
    return !montarConjunto(`entrega_${nomeCor(cor)}`);
}

/**
 * Linha de "Entrega Automatica" que vai entre o titulo e a descricao.
 * Ordem: cor escolhida completa -> verde completo -> conjunto antigo (entrega_auto) -> texto simples.
 * Nunca devolve vazio e nunca lanca erro: a linha sempre aparece.
 */
function entregaAutoTexto(cor) {
    try {
        let escolhida = "verde";
        try { escolhida = nomeCor(cor || config().entregaCor); } catch (_) { /* usa verde */ }
        return montarConjunto(`entrega_${escolhida}`)
            || montarConjunto("entrega_verde")
            || montarConjunto("entrega_auto")
            || TEXTO_PADRAO;
    } catch (_) {
        return TEXTO_PADRAO;
    }
}

/** Cria no Discord os emojis da cor que ainda nao existirem (ex.: o envio do boot falhou/estourou limite). Nunca lanca erro. */
async function garantirEmojisCor(client, cor) {
    try {
        if (!corIncompleta(cor)) return true;
        const { GetEmoji } = require("../FunctionEmojis/EmojisFunction");
        for (const nome of nomesDaCor(cor)) {
            if (!eTexto(nome)) await GetEmoji(client, nome).catch(() => null);
        }
        return !corIncompleta(cor);
    } catch (e) {
        console.error("[EntregaAuto] nao consegui criar os emojis da cor:", e && e.message);
        return false;
    }
}

module.exports = { entregaAutoTexto, garantirEmojisCor, corIncompleta, CORES };
