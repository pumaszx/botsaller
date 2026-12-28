// ─────────────────────────────────────────────────────────────────────────────
// EMOJI AUTOMATICO PARA BOTOES E MENUS
//
//   eAuto("nome")  -> objeto de emoji { id, name, animated } do pacote do bot (DataBaseJson/emojis.json)
//                     ou undefined se ele nao estiver registrado (nunca usa emoji Unicode).
//   eTexto("nome") -> o mesmo emoji como texto (para usar dentro de mensagens).
//
// Uso:  new ButtonBuilder().setEmoji(eAuto("_back_emoji"))   |   { type: 2, emoji: eAuto("pix"), ... }
// ─────────────────────────────────────────────────────────────────────────────
const { EmojisHelper } = require("../DataBaseJson");

function bruto(nome) {
    try {
        const v = EmojisHelper.get(nome);
        return v && String(v).trim() ? String(v).trim() : "";
    } catch {
        return "";
    }
}

function eAuto(nome) {
    const v = bruto(nome);
    const m = /^<(a?):([^:>]+):(\d+)>$/.exec(v);
    // So emojis personalizados do pacote do bot. Se nao estiver registrado: undefined (sem emoji, sem erro).
    return m ? { id: m[3], name: m[2], animated: m[1] === "a" } : undefined;
}

function eTexto(nome) {
    const e = eAuto(nome);
    return e ? `<${e.animated ? "a" : ""}:${e.name}:${e.id}>` : "";
}

module.exports = { eAuto, eTexto };

// Escolhe o emoji pelo texto do botao (label) e, se precisar, pelo ID. Sempre devolve algum emoji.
const { pick } = require("./EmojiRegras");
function eAutoTexto(label, id = "", padrao = "_settings_emoji") {
    return eAuto(pick(String(label == null ? "" : label), String(id == null ? "" : id)) || padrao) || eAuto(padrao);
}
// Para helpers que montam botoes (ButtonBuilder): se ficou sem emoji, escolhe pelo label/ID do proprio botao.
function eAutoBotao(b, padrao) {
    const d = (b && b.data) || {};
    return eAutoTexto(d.label, d.custom_id || d.url, padrao);
}
// Idem para botoes "crus" ({ type: 2, label, custom_id | url }).
function eAutoRaw(b, padrao) {
    return eAutoTexto(b && b.label, b && (b.custom_id || b.url), padrao);
}
module.exports.eAutoTexto = eAutoTexto;
module.exports.eAutoBotao = eAutoBotao;
module.exports.eAutoRaw = eAutoRaw;

// setEmoji(undefined) vira "nao faz nada" (em vez de erro) quando o emoji do pacote nao esta registrado.
try {
    const dj = require("discord.js");
    for (const C of [dj.ButtonBuilder, dj.StringSelectMenuOptionBuilder]) {
        if (!C || C.prototype.__emojiSeguro) continue;
        const orig = C.prototype.setEmoji;
        C.prototype.setEmoji = function (emoji) { return emoji == null || emoji === "" ? this : orig.call(this, emoji); };
        C.prototype.__emojiSeguro = true;
    }
} catch {}


// FLUX: completa icones que faltavam nos builders sem alterar seus IDs, estilos ou callbacks.
// Emojis existentes no componente sao preservados.
try {
    const dj = require('discord.js');
    const { pick } = require('./EmojiRegras');
    function preencher(c) {
        if (!c || typeof c !== 'object') return c;
        if (c.type === 2 && !c.emoji && c.style !== 5) {
            const nome = pick(c.label || '', c.custom_id || '') || '_settings_emoji';
            const emoji = eAuto(nome) || eAuto('_settings_emoji');
            if (emoji) c.emoji = emoji;
        }
        if (c.type === 3 && Array.isArray(c.options)) {
            for (const opt of c.options) {
                if (!opt.emoji) {
                    const emoji = eAuto(pick(opt.label || '', opt.value || '') || '_settings_emoji') || eAuto('_settings_emoji');
                    if (emoji) opt.emoji = emoji;
                }
            }
        }
        if (Array.isArray(c.components)) for (const filho of c.components) preencher(filho);
        return c;
    }
    module.exports.preencherEmojis = preencher;
    for (const C of [dj.ButtonBuilder, dj.StringSelectMenuBuilder, dj.ActionRowBuilder]) {
        if (!C || C.prototype.__fluxEmojiJson) continue;
        const original = C.prototype.toJSON;
        C.prototype.toJSON = function (...args) {
            const json = original.apply(this, args);
            return preencher(json);
        };
        C.prototype.__fluxEmojiJson = true;
    }
} catch (e) {
    console.warn('[Flux Emojis] Nao foi possivel ativar emojis automaticos:', e.message);
}
