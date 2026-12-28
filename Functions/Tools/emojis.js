// Emojis do Tools da Conta: usa somente os emojis do próprio bot (EmojisHelper / FunctionEmojis).
// Cada chave tenta os nomes na ordem; se nenhum existir, devolve emoji vazio (o EmojiGuard remove).
const { EmojisHelper } = require("../../DataBaseJson");

const MAPA = {
    back:             ["_back_emoji"],
    ferramentas:      ["_settings_emoji", "configpanel"],
    embed:            ["_lapis_emoji", "editar"],
    play:             ["_send_emoji"],
    ban:              ["_ban_emoji", "bloqueado"],
    flag:             ["_flag_emoji"],
    plus:             ["_add_emoji"],
    xx:               ["_trash_emoji", "excluir"],
    folder:           ["_folder_emoji"],
    verificar:        ["sucesso", "_confirm_emoji"],
    member:           ["perfil", "_people_emoji"],
    headset:          ["suporte", "_support_emoji"],
    trabalhoemequipe: ["equipe", "_multi_silueta_emoji"],
    removerusuario:   ["bloqueado", "_ban_emoji"],
    balaodefala:      ["chat", "_messages_emoji"],
    silhueta:         ["_settings_emoji"],
    clonerban:        ["_ban_emoji", "bloqueado"],
};

function resolver(nomes) {
    for (const nome of nomes) {
        const m = String(EmojisHelper.get(nome) || "").match(/^<(a?):([^:]+):(\d{17,20})>$/);
        if (m) return { id: m[3], name: m[2], animated: m[1] === "a" };
    }
    return { name: "" };
}

const Emojis = {};
for (const [chave, nomes] of Object.entries(MAPA)) {
    Object.defineProperty(Emojis, chave, { enumerable: true, get: () => resolver(nomes) });
}

module.exports = Emojis;
