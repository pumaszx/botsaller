// Garante que as Privileged Gateway Intents (Server Members e Message Content) estejam ligadas
// no aplicativo do Discord ANTES de o bot tentar conectar. Sem elas o Discord derruba o login
// com "Disallowed intents" e o bot caia em ~2 segundos.
//
// Como funciona: o próprio token do bot pode ler (GET) e editar (PATCH) o aplicativo em
// /applications/@me. Lemos os flags atuais e só ligamos os bits de intents que faltam,
// preservando todos os outros flags (a versão antiga sobrescrevia tudo com um número fixo).
// Se o Discord recusar (ex.: bot verificado, que precisa de aprovação), devolvemos o estado real
// para o index.js decidir o que fazer, sem derrubar o processo.

const API = "https://discord.com/api/v10/applications/@me";

// Bits de application.flags (documentação do Discord). "LIMITED" vale para apps não verificados.
const BIT = {
    presence: (1n << 12n) | (1n << 13n),
    members: (1n << 14n) | (1n << 15n),
    messageContent: (1n << 18n) | (1n << 19n),
};
// O que ligamos quando falta: a versão LIMITED (a única que um app não verificado pode usar).
const LIGAR = {
    members: 1n << 15n,
    messageContent: 1n << 19n,
};

function estado(flags) {
    const f = BigInt(flags);
    return {
        members: (f & BIT.members) !== 0n,
        messageContent: (f & BIT.messageContent) !== 0n,
        presence: (f & BIT.presence) !== 0n,
    };
}

async function chamar(token, method, body) {
    const res = await fetch(API, {
        method,
        headers: {
            Authorization: `Bot ${token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10000),
    });
    const json = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, json };
}

/**
 * Retorna { conhecido, members, messageContent, presence, tentouLigar, erro }.
 * conhecido=false significa que não deu para consultar o Discord (rede/token), então
 * o chamador não deve assumir que as intents estão desligadas.
 */
async function GarantirIntents(token) {
    const out = { conhecido: false, members: false, messageContent: false, presence: false, tentouLigar: false, erro: null };
    if (!token) { out.erro = "token ausente"; return out; }

    try {
        const lido = await chamar(token, "GET");
        if (!lido.ok || !lido.json || lido.json.flags === undefined) {
            out.erro = `GET /applications/@me falhou (HTTP ${lido.status})`;
            return out;
        }
        let atual = estado(lido.json.flags);
        Object.assign(out, atual, { conhecido: true });
        if (atual.members && atual.messageContent) return out;

        // Falta alguma: liga só o que o bot precisa, mantendo o resto dos flags.
        let novo = BigInt(lido.json.flags);
        if (!atual.members) novo |= LIGAR.members;
        if (!atual.messageContent) novo |= LIGAR.messageContent;
        out.tentouLigar = true;

        const editado = await chamar(token, "PATCH", { flags: Number(novo) });
        if (!editado.ok) {
            out.erro = `PATCH /applications/@me recusado (HTTP ${editado.status})`;
            return out;
        }

        // Confere de verdade (o PATCH pode responder 200 sem aplicar).
        const reler = await chamar(token, "GET");
        if (reler.ok && reler.json && reler.json.flags !== undefined) {
            atual = estado(reler.json.flags);
            Object.assign(out, atual);
            if (!atual.members || !atual.messageContent) out.erro = "o Discord aceitou o pedido mas as intents continuam desligadas";
        }
        return out;
    } catch (e) {
        out.erro = e && e.message ? e.message : String(e);
        return out;
    }
}

// Compatibilidade com o nome antigo.
function AtivarIntents() {
    let token;
    try { token = process.env.DISCORD_TOKEN || require("../config.json").token; } catch { token = null; }
    return GarantirIntents(token);
}

module.exports = { GarantirIntents, AtivarIntents };
