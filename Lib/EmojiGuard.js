// Protecao contra "Invalid emoji" (DiscordAPIError 50035 COMPONENT_INVALID_EMOJI).
// Quando um emoji do bot nao existe (Emojis.get() devolve ""), varios paineis mandavam
// emoji { name: "" } e o Discord rejeitava a resposta INTEIRA (o painel nao abria).
// Aqui o emoji invalido e removido do corpo da requisicao antes de enviar: o botao/opcao
// aparece normalmente, so sem o emoji. Emojis validos (custom <:nome:id>, id puro ou unicode) nao sao tocados.

const avisados = new Set();

// IDs de emojis customizados que ESTE bot realmente pode usar (emojis da aplicacao + emojis dos servidores onde ele esta).
// O Discord recusa a resposta inteira (COMPONENT_INVALID_EMOJI) se um id nao pertencer ao bot, mesmo com formato valido
// (acontece quando campos/produtos guardam um emoji de outro bot ou servidor). Enquanto a lista estiver vazia
// (boot ou falha ao buscar), nenhum id e barrado, para nunca remover emoji bom por engano.
const conhecidos = new Set();


// IDs de emojis que o codigo usa fixos mas que pertencem a OUTRO bot/servidor (por isso o Discord os recusaria).
// Em vez de deixar o botao sem emoji, trocamos pelo emoji equivalente (por NOME) que este bot realmente possui
// em FunctionEmojis/emojis.json. Se o nome nao existir no bot, cai no comportamento antigo: remove o emoji.
const SUBSTITUTOS = {
    "1178068047202893869": "_back_emoji",      // Voltar
    "1238413255886639104": "_back_emoji",      // Voltar
    "1178076767567757312": "_trash_emoji",     // Apagar / Excluir / Cancelar
    "1178077123882262628": "clock_emoji",      // Horario / Reestock
    "1178067873894236311": "_add_emoji",       // Criar / Adicionar
    "1178066208835252266": "_lapis_emoji",     // Editar
    "1178079212700188692": "_text_emoji",      // Editar texto / Colar texto
    "1178076954029731930": "_send_emoji",      // Enviar
    "1178086608004722689": "_settings_emoji",  // Canal / Configuracoes
    "1246953228655132772": "_settings_emoji",  // Config. de pagamento
    "1178080828933283960": "_settings_emoji",  // Limites / Personalizar
    "1178080366871973958": "_custom_emoji",    // Keys / Config. botao
    "1178163524443316285": "_folder_emoji",    // Categorias
    "1178067945855910078": "_tool_emoji",      // Gerenciar
    "1178076508150059019": "_confirm_emoji",   // Confirmar
    "1178347788501794836": "photo_emoji",      // Imagens
    "1178156643121365063": "_notify_emoji",    // Testar notificacao
    "1178317298793205851": "_lapis_emoji",     // Editar campo
    "1459058080766759070": "_search_emoji",    // Preview
    "1459388854715940968": "robux",            // Robux
    "1387981762050920548": "ligado",           // Ativar
    "1387981760649756782": "desligado",        // Desativar
    "1501288007997591604": "time_emoji",       // Duracao curta
    "1501288011491709018": "clock_emoji",      // Duracao longa
    "1460477624206889093": "_left_emoji",      // Pagina anterior
    "1460477653030146089": "_rigth_emoji",     // Proxima pagina
    "1459316241490776197": "caixa",            // Solicitar stock
    "1459050684824682517": "_money_emoji",     // Sistema de saldo
    "1459050649244401745": "_people_emoji",    // Sistema de afiliado
    "1500295256271360030": "_star_emoji",      // Ranking
    "1384035207598051431": "_change_emoji",    // Reroll
    "1233103066975309984": "_ban_emoji",       // Metodo de punicao
};

// Procura o emoji equivalente (do proprio bot) para um id estrangeiro. Devolve { id, name, animated } ou null.
function substituto(idAntigo) {
    try {
        const nome = SUBSTITUTOS[String(idAntigo)];
        if (!nome) return null;
        const { EmojisHelper } = require("../DataBaseJson");
        const m = String(EmojisHelper.get(nome) || "").match(/^<(a?):([^:]+):(\d{17,20})>$/);
        if (!m) return null;
        if (conhecidos.size > 0 && !conhecidos.has(m[3])) return null;
        const obj = { id: m[3], name: m[2] };
        if (m[1]) obj.animated = true;
        return obj;
    } catch (_) {
        return null;
    }
}

async function registrarIds(client) {
    try {
        const novos = new Set();
        try { for (const id of client.emojis.cache.keys()) novos.add(String(id)); } catch (_) {}
        try {
            const appEmojis = await client.application.emojis.fetch();
            for (const id of appEmojis.keys()) novos.add(String(id));
        } catch (err) {
            // sem os emojis da aplicacao a lista fica incompleta: melhor nao filtrar nada
            console.warn("[EmojiGuard] Nao foi possivel buscar os emojis da aplicacao:", err && err.message);
            return conhecidos.size;
        }
        if (novos.size === 0) return conhecidos.size;
        conhecidos.clear();
        for (const id of novos) conhecidos.add(id);
        return conhecidos.size;
    } catch (err) {
        console.warn("[EmojiGuard] Falha ao registrar emojis:", err && err.message);
        return conhecidos.size;
    }
}

function emojiInvalido(e) {
    if (e === undefined || e === null) return false;
    if (typeof e === "string") return e.trim() === "" || /^[A-Za-z0-9_\- ]+$/.test(e) && !/^\d{17,20}$/.test(e);
    if (typeof e !== "object") return true;
    if (e.id) {
        const id = String(e.id);
        if (!/^\d{17,20}$/.test(id)) return true;
        return conhecidos.size > 0 && !conhecidos.has(id); // id valido no formato, mas que este bot nao possui
    }
    const n = e.name;
    if (typeof n !== "string" || n.trim() === "") return true;
    // nome sem id precisa ser emoji unicode: texto puro (ex.: "painelx") e invalido
    return /^[A-Za-z0-9_\- ]+$/.test(n);
}

function limpar(no, profundidade = 0) {
    if (!no || typeof no !== "object" || profundidade > 40) return 0;
    let removidos = 0;
    if (Array.isArray(no)) {
        for (const item of no) removidos += limpar(item, profundidade + 1);
        return removidos;
    }
    if (Object.prototype.hasOwnProperty.call(no, "emoji") && emojiInvalido(no.emoji)) {
        const idAntigo = no.emoji && typeof no.emoji === "object" ? no.emoji.id : undefined;
        const troca = idAntigo ? substituto(idAntigo) : null;
        if (troca) {
            no.emoji = troca;
            removidos++;
        }
        const rotulo = no.label || no.custom_id || no.value || "(sem rotulo)";
        const chave = String(rotulo);
        if (!troca && !avisados.has(chave)) {
            avisados.add(chave);
            console.warn(`[EmojiGuard] Emoji invalido removido de "${chave}". Esse emoji nao existe/nao pertence a este bot.`);
        }
        if (!troca) {
            delete no.emoji;
            removidos++;
        }
    }
    for (const k of Object.keys(no)) {
        const v = no[k];
        if (v && typeof v === "object") removidos += limpar(v, profundidade + 1);
    }
    return removidos;
}

function instalar() {
    try {
        const { REST } = require("discord.js");
        if (!REST || !REST.prototype || REST.prototype.__emojiGuard) return;
        const original = REST.prototype.request;
        REST.prototype.request = function (options, ...resto) {
            try {
                if (options && options.body && typeof options.body === "object") limpar(options.body);
            } catch (err) {
                console.warn("[EmojiGuard] Falha ao higienizar corpo:", err && err.message);
            }
            return original.call(this, options, ...resto);
        };
        REST.prototype.__emojiGuard = true;
    } catch (err) {
        console.warn("[EmojiGuard] Nao foi possivel instalar:", err && err.message);
    }
}

module.exports = { instalar, limpar, emojiInvalido, registrarIds };
