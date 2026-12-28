// ─────────────────────────────────────────────────────────────────────────────
// AUTH02 | Mensagem publica de verificacao
//
// - O visual (titulo, descricao, rodape, cor, banner, miniatura e texto do botao) e editado em
//   /panel > Flux Cloud > Auth > Personalizar Mensagem (catalogo "Mensagens do Bot", id auth_verificacao).
// - Embed ou Container: /panel > Personalizar > Paineis Publicos > Painel de verificacao.
// - Cada envio fica registrado (canal + mensagem) para o botao "Atualizar enviadas" editar tudo de uma vez.
// - Nada de texto sobre "puxar/reconvidar" na mensagem: o aviso de autorizacao fica na pagina de
//   verificacao da Dashboard (e na tela de autorizacao do proprio Discord).
// ─────────────────────────────────────────────────────────────────────────────
const fs = require("fs");
const { eAuto } = require("./EmojiAuto");
const path = require("path");
const { JsonDatabase } = require("wio.db");
const { MessageFlags } = require("discord.js");
const auth02 = require("../Lib/Auth02Client");
const MensagensBot = require("./MensagensBot");

const ID_MSG = "auth_verificacao";
const MAX_ENVIADOS = 25;
const FLAG_V2 = MessageFlags.IsComponentsV2;
const dbPathAuth = path.join(__dirname, "..", "DataBaseJson", "configauth02api.json");
const registro = new JsonDatabase({ databasePath: "./DataBaseJson/auth02painel.json" });

// ───────────────────────────── configuracao do bot Auth02 ─────────────────────────────

// Le configauth02api.json sem nunca lancar erro (arquivo ausente, vazio ou corrompido = null).
// Aceita o formato atual ({ bot_id, role_id, ... }) e o antigo (objeto indexado pelo id do bot).
function lerConfig() {
    try {
        if (!fs.existsSync(dbPathAuth)) return null;
        const bruto = fs.readFileSync(dbPathAuth, "utf-8").trim();
        if (!bruto) return null;
        const dados = JSON.parse(bruto);
        if (!dados || typeof dados !== "object") return null;
        if (dados.bot_id) return dados;
        const primeiro = Object.values(dados).find((v) => v && typeof v === "object" && v.bot_id);
        return primeiro || null;
    } catch (e) {
        console.error("[Auth02Mensagem] configauth02api.json ilegivel:", e.message);
        return null;
    }
}

// ───────────────────────────── montagem ─────────────────────────────

function variaveis(guild, config) {
    const base = MensagensBot.varsBase({ guild });
    return {
        servidor: "Seu Servidor",
        icone_servidor: "",
        ...base,
        cargo: config && config.role_id ? `<@&${config.role_id}>` : "de verificado",
    };
}

/**
 * Monta a mensagem com o que esta salvo no catalogo (Embed ou Container conforme Paineis Publicos).
 * O botao NUNCA some: se o texto do botao for apagado na edicao, usa "Verificar-se".
 */
function montar(guild, config, { preview = false } = {}) {
    if (!config || !config.bot_id) return { erro: "Configure o bot Auth02 primeiro." };
    const link = auth02.authorizeLink(config.bot_id);
    if (!link) return { erro: "Dashboard nao configurada neste bot (link.json / api_key.json)." };

    const vars = variaveis(guild, config);
    const linhaBotao = MensagensBot.linhaBotaoLink(ID_MSG, link, vars)
        || { type: 1, components: [{ emoji: eAuto("verificacao"), type: 2, style: 5, label: "Verificar-se", url: link }] };
    const payload = MensagensBot.montar(ID_MSG, vars, { rows: [linhaBotao], ephemeral: preview });
    return { payload, link };
}

function ehV2(payload) {
    const f = payload && payload.flags;
    if (Array.isArray(f)) return f.includes(FLAG_V2);
    return !!(Number(f) & FLAG_V2);
}

// ───────────────────────────── registro dos envios ─────────────────────────────

function enviados() {
    const lista = registro.get("enviados");
    return Array.isArray(lista) ? lista : [];
}

function registrar(guildId, channelId, messageId) {
    const lista = enviados().filter((e) => e.messageId !== messageId);
    lista.push({ guildId, channelId, messageId, em: Date.now() });
    registro.set("enviados", lista.slice(-MAX_ENVIADOS));
}

function esquecer(messageId) {
    registro.set("enviados", enviados().filter((e) => e.messageId !== messageId));
}

// ───────────────────────────── envio ─────────────────────────────

function traduzirErro(e) {
    const codigo = e && e.code;
    if (codigo === 50013 || codigo === 50001 || codigo === 50007) return "O bot nao tem permissao para enviar mensagens nesse canal.";
    if (codigo === 50035) return "O Discord recusou a mensagem. Confira as URLs de banner/miniatura e o tamanho dos textos em Personalizar Mensagem.";
    if (codigo === 10003) return "Canal nao encontrado.";
    return `Nao foi possivel enviar (${(e && e.message) || "erro desconhecido"}).`;
}

async function permissoesFaltando(guild, canal) {
    try {
        const eu = guild.members.me || await guild.members.fetchMe();
        const p = canal.permissionsFor(eu);
        if (!p) return [];
        const falta = [];
        if (!p.has("ViewChannel")) falta.push("Ver Canal");
        if (!p.has("SendMessages")) falta.push("Enviar Mensagens");
        return falta;
    } catch {
        return [];
    }
}

/** Envia a mensagem de verificacao em `canal`. Retorna { ok, mensagem } ou { ok:false, motivo }. */
async function enviar(guild, canal) {
    if (!canal || typeof canal.send !== "function") return { ok: false, motivo: "Escolha um canal de texto valido." };
    const config = lerConfig();
    const montada = montar(guild, config);
    if (montada.erro) return { ok: false, motivo: montada.erro };

    const falta = await permissoesFaltando(guild, canal);
    if (falta.length) return { ok: false, motivo: `O bot precisa da permissao **${falta.join(" e ")}** em <#${canal.id}>.` };

    try {
        const mensagem = await canal.send(montada.payload);
        registrar(guild.id, canal.id, mensagem.id);
        return { ok: true, mensagem };
    } catch (e) {
        console.error("[Auth02Mensagem] Falha ao enviar:", e.message);
        return { ok: false, motivo: traduzirErro(e) };
    }
}

/**
 * Edita todas as mensagens ja enviadas com o visual atual.
 * Mensagem em Container nao pode virar Embed (e vice-versa): essas precisam ser reenviadas.
 */
async function atualizarEnviadas(client, guild) {
    const resultado = { atualizadas: 0, reenviar: 0, removidas: 0, falhas: 0 };
    const config = lerConfig();
    const montada = montar(guild, config);
    if (montada.erro) return { ...resultado, erro: montada.erro };

    for (const item of enviados().filter((e) => e.guildId === guild.id)) {
        try {
            const canal = guild.channels.cache.get(item.channelId) || await guild.channels.fetch(item.channelId).catch(() => null);
            const msg = canal && typeof canal.messages?.fetch === "function" ? await canal.messages.fetch(item.messageId).catch(() => null) : null;
            if (!msg) { esquecer(item.messageId); resultado.removidas++; continue; }

            const msgV2 = !!(msg.flags && typeof msg.flags.has === "function" && msg.flags.has(FLAG_V2));
            if (msgV2 !== ehV2(montada.payload)) { resultado.reenviar++; continue; }

            await msg.edit(montada.payload);
            resultado.atualizadas++;
        } catch (e) {
            console.error("[Auth02Mensagem] Falha ao atualizar mensagem:", e.message);
            resultado.falhas++;
        }
    }
    return resultado;
}

module.exports = { ID_MSG, lerConfig, montar, enviar, atualizarEnviadas, enviados, registrar, esquecer, traduzirErro };
