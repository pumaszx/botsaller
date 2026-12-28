// Helper central do estoque infinito.
// Um campo com `estoqueInfinito: true` nunca acaba: cada compra entrega
// `itemInfinito` (o conteudo configurado) repetido na quantidade comprada.
// Os itens normais do array `estoque` continuam guardados, mas ficam sem uso
// enquanto o modo infinito estiver ligado.

// Limite de unidades por compra quando o estoque e infinito
// (evita entregas gigantes/abuso). Altere aqui se quiser mudar.
const MAX_QTD_INFINITO = 1000;

function isInfinito(campo) {
    return !!(campo && campo.estoqueInfinito === true);
}

// Numero usado nas verificacoes (carrinho, quantidade, entrega).
// Sempre finito, para nao virar `null` ao salvar em JSON.
function estoqueDisponivel(campo) {
    if (!campo) return 0;
    if (isInfinito(campo)) return MAX_QTD_INFINITO;
    return Array.isArray(campo.estoque) ? campo.estoque.length : 0;
}

// Texto para mostrar nos paineis/menus.
function estoqueLabel(campo) {
    if (isInfinito(campo)) return "∞";
    return String(Array.isArray(campo?.estoque) ? campo.estoque.length : 0);
}

// ── Caixa misteriosa ─────────────────────────────────────────────────────────
// Campo com `caixaMisteriosa: true` entrega itens SORTEADOS do estoque (e nao os primeiros).
const crypto = require("crypto");

// Embaralha o array no proprio lugar (Fisher-Yates com aleatoriedade criptografica).
function embaralhar(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

const isCaixa = (campo) => !!(campo && campo.caixaMisteriosa === true);

// Retira `qtd` itens do campo e devolve um array com o conteudo a entregar.
// Modo normal: remove do inicio do array (comportamento antigo).
// Modo infinito: nao remove nada, repete o item configurado.
// Retorna null se nao houver estoque suficiente.
function retirarItens(campo, qtd) {
    if (!campo) return null;
    qtd = Number(qtd);
    if (!Number.isInteger(qtd) || qtd <= 0) return null;

    if (isInfinito(campo)) {
        if (qtd > MAX_QTD_INFINITO) return null;
        const base = (campo.itemInfinito || "").trim();
        const itens = [];
        for (let i = 0; i < qtd; i++) {
            itens.push(base !== "" ? base : `Item infinito ${i + 1}/${qtd}`);
        }
        return itens;
    }

    if (!Array.isArray(campo.estoque) || campo.estoque.length < qtd) return null;
    if (isCaixa(campo)) {
        // Sorteio: cada unidade sai de uma posicao aleatoria e diferente do estoque restante.
        const itens = [];
        for (let i = 0; i < qtd; i++) {
            const idx = crypto.randomInt(campo.estoque.length);
            itens.push(campo.estoque.splice(idx, 1)[0]);
        }
        return itens;
    }

    const itens = campo.estoque.slice(0, qtd);
    campo.estoque.splice(0, qtd);
    return itens;
}

module.exports = {
    MAX_QTD_INFINITO,
    isInfinito,
    estoqueDisponivel,
    estoqueLabel,
    retirarItens,
    embaralhar,
    isCaixa
};
