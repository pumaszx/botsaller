// ─────────────────────────────────────────────────────────────────────────────
// PAINEIS PUBLICOS (/panel > Personalizar > Paineis Publicos)
//
// Tudo que aparece para quem NAO e admin (painel de ticket, venda, verificacao,
// sorteio, mensagens automaticas...) pode ser exibido como EMBED ou CONTAINER (V2).
// O /panel e tudo que so o dono ve continua sempre em Components V2.
//
// Como funciona:
//   - modo(id)      -> 'embed' | 'container' (configuracao -> ModoPublico.<id>)
//   - adaptar(...)  -> recebe o payload ja montado (V2 ou embed) e devolve no modo escolhido
//   - conversores   -> V2 -> embed e embed -> V2 (titulo, descricao, banner, miniatura, rodape, botoes)
// ─────────────────────────────────────────────────────────────────────────────
const { MessageFlags } = require("discord.js");
const { eAutoRaw } = require("./EmojiAuto");
const { configuracao, tickets, EmojisHelper } = require("../DataBaseJson");
const { res, container } = require("../res");

const PREFIXO = "mpub_";
const FLAG_V2 = MessageFlags.IsComponentsV2;

function E(nome) {
    try {
        const v = EmojisHelper.get(nome);
        return v && String(v).trim() ? String(v).trim() : "";
    } catch {
        return "";
    }
}

function emojiObj(nome) {
    const m = /^<(a?):([^:>]+):(\d+)>$/.exec(E(nome));
    return m ? { id: m[3], name: m[2], animated: m[1] === "a" } : undefined;
}

function btn({ id, label, estilo = 2, emoji, desabilitado = false }) {
    const b = { type: 2, style: estilo, label: String(label).slice(0, 80), custom_id: id };
    const e = emoji ? emojiObj(emoji) : undefined;
    if (e) b.emoji = e; else b.emoji = eAutoRaw(b);
    if (desabilitado) b.disabled = true;
    return b;
}

// ───────────────────────────── catalogo ─────────────────────────────

const CATALOGO = {
    ticket: {
        nome: "Ticket",
        emoji: "ticketpanel",
        padrao: "embed",
        quando: "Painel publico para abrir ticket (todos os paineis de ticket) e a mensagem de abertura dentro do ticket.",
        nota: "O painel de ticket ja postado so e trocado ao sincronizar as mensagens do painel. Painel ja postado em Container nao volta para Embed (limite do Discord): poste novamente.",
    },
    produto: {
        nome: "Mensagem de venda dos produtos",
        emoji: "_cart_emoji",
        padrao: "container",
        quando: "Mensagem publica de cada produto (com o botao de comprar) postada, atualizada e repostada pelo bot.",
        nota: "Vale para novas postagens. Mensagens ja postadas em Container nao voltam para Embed (limite do Discord): poste novamente.",
    },
    verificacao: {
        nome: "Painel de verificacao",
        emoji: "aviso",
        padrao: "container",
        quando: "Paineis publicos de verificacao: o do sistema de verificacao e a mensagem do Auth (Flux Cloud > Auth > Enviar Verificacao).",
        nota: "Vale para novas postagens do painel.",
    },
    formulario: {
        nome: "Painel de formulario",
        emoji: "_mail_emoji",
        padrao: "container",
        quando: "Painel publico com o botao para iniciar o formulario de staff.",
        nota: "Vale para novas postagens do painel.",
    },
    robux: {
        nome: "Painel de Robux",
        emoji: "_diamond_emoji",
        padrao: "container",
        quando: "Painel publico de compra de Robux, gamepasses e itens.",
        nota: "Vale para novas postagens do painel.",
    },
    sorteio: {
        nome: "Sorteios",
        emoji: "_star_emoji",
        padrao: "embed",
        quando: "Mensagem publica dos sorteios (inclusive as atualizacoes de participantes, termino e reroll).",
        nota: "Vale para novos sorteios. Sorteio ja postado em Container nao volta para Embed (limite do Discord).",
    },
    msg_ticket: {
        nome: "Mensagens automaticas de ticket",
        emoji: "_notify_emoji",
        padrao: "container",
        quando: "Chamar staff, lembrete na DM e ticket fechado (DM e log).",
        nota: "Vale para as proximas mensagens enviadas.",
    },
    msg_carrinho: {
        nome: "Mensagens de carrinho e entrega",
        emoji: "caixagrande",
        padrao: "container",
        quando: "Carrinho criado, inatividade, pagamento confirmado, produto entregue, feedback e verificacao obrigatoria.",
        nota: "Vale para as proximas mensagens enviadas. O botao de copiar produto funciona nos dois modos.",
    },
    msg_moderacao: {
        nome: "DMs de moderacao",
        emoji: "_staff_emoji",
        padrao: "container",
        quando: "Avisos enviados na DM: warn, mute, unmute, kick, ban, tempban e softban.",
        nota: "Vale para as proximas mensagens enviadas.",
    },
};

// Qual entrada do catalogo comanda cada grupo de MensagensBot
const MODO_DO_GRUPO = { ticket: "msg_ticket", carrinho: "msg_carrinho", moderacao: "msg_moderacao", auth: "verificacao" };

function modo(id) {
    const salvo = configuracao.get(`ModoPublico.${id}`);
    if (salvo === "embed" || salvo === "container") return salvo;
    return (CATALOGO[id] && CATALOGO[id].padrao) || "container";
}

function modoGlobal() {
    const valores = Object.keys(CATALOGO).map((id) => modo(id));
    return valores.length && valores.every((v) => v === "embed") ? "embed" : "container";
}

function definirModoGlobal(novo) {
    if (novo !== "embed" && novo !== "container") return;
    for (const id of Object.keys(CATALOGO)) definirModo(id, novo);
}

function definirModo(id, novo) {
    if (!CATALOGO[id] || (novo !== "embed" && novo !== "container")) return;
    configuracao.set(`ModoPublico.${id}`, novo);
    // Ticket: o modo vale por painel de ticket, entao aplica em todos
    if (id === "ticket") {
        try {
            const paineis = tickets.get("tickets.paineis") || {};
            for (const painelId of Object.keys(paineis)) tickets.set(`tickets.paineis.${painelId}.modoExibicao`, novo);
        } catch {}
    }
}

// ───────────────────────────── conversores ─────────────────────────────

const paraJSON = (c) => (c && typeof c.toJSON === "function" ? c.toJSON() : c);

function corParaInt(cor, padrao = 0x2f3136) {
    if (typeof cor === "number") return cor;
    if (typeof cor === "string" && /^#?[0-9a-fA-F]{6}$/.test(cor.trim())) return parseInt(cor.trim().replace("#", ""), 16);
    return padrao;
}

function intParaHex(n) {
    return typeof n === "number" ? `#${n.toString(16).padStart(6, "0")}` : "#2f3136";
}

function ehEfemero(flags) {
    return [].concat(flags || []).some((f) => f === 64 || f === "Ephemeral" || (typeof f === "number" && (f & 64) === 64));
}

// Components V2 -> embed. Retorna { embed, rows, conteudo }
function v2ParaEmbed(lista) {
    const blocos = [];
    const rodapes = [];
    const rows = [];
    const topo = [];
    let titulo = "";
    let imagem = "";
    let miniatura = "";
    let cor;

    const texto = (conteudo) => {
        if (typeof conteudo !== "string" || !conteudo.trim()) return;
        if (conteudo.startsWith("-# ")) {
            rodapes.push(conteudo.slice(3).trim());
            return;
        }
        if (!titulo && !blocos.length && /^#{1,3}\s+/.test(conteudo)) {
            const [primeira, ...resto] = conteudo.split("\n");
            titulo = primeira.replace(/^#{1,3}\s+/, "").trim();
            const demais = resto.join("\n").trim();
            if (demais) blocos.push(demais);
            return;
        }
        blocos.push(conteudo.trim());
    };

    const visitar = (c, nivelTopo = false) => {
        if (!c) return;
        switch (c.type) {
            case 17:
                { const ac = c.accent_color ?? c.accentColor; if (cor === undefined && ac !== undefined && ac !== null) cor = ac; }
                (c.components || []).forEach((x) => visitar(x));
                break;
            case 9:
                (c.components || []).forEach((x) => visitar(x));
                if (c.accessory) {
                    if (c.accessory.type === 11 && c.accessory.media?.url && !miniatura) miniatura = c.accessory.media.url;
                    else if (c.accessory.type === 2) rows.push({ type: 1, components: [c.accessory] });
                }
                break;
            case 10:
                if (nivelTopo) topo.push(c.content);
                else texto(c.content);
                break;
            case 12:
                if (!imagem) imagem = c.items?.[0]?.media?.url || "";
                break;
            case 1:
                rows.push(c);
                break;
            default:
                break; // separador (14), arquivo (13) etc.
        }
    };
    // Textos soltos antes do container (ex: mencoes) viram o conteudo da mensagem
    (lista || []).forEach((c) => visitar(c, c && c.type === 10));

    const embed = {};
    if (titulo) embed.title = titulo.slice(0, 256);
    const desc = blocos.join("\n\n").slice(0, 4096);
    if (desc) embed.description = desc;
    embed.color = corParaInt(cor);
    if (imagem) embed.image = { url: imagem };
    if (miniatura) embed.thumbnail = { url: miniatura };
    if (rodapes.length) embed.footer = { text: rodapes.join(" | ").slice(0, 2048) };
    if (!embed.title && !embed.description && !embed.image && !embed.footer) embed.description = "\u200b";

    return { embed, rows: rows.slice(0, 5), conteudo: topo.filter(Boolean).join("\n").slice(0, 2000) };
}

// Embed(s) -> componentes V2 (retorna { comps, cor })
function embedParaV2(embeds, rows) {
    const comps = [];
    let cor;
    for (const bruto of embeds || []) {
        const e = paraJSON(bruto) || {};
        if (cor === undefined && e.color !== undefined) cor = e.color;
        const textos = [];
        if (e.author?.name) textos.push(`-# ${e.author.name}`);
        if (e.title) textos.push(`## ${e.title}`);
        if (e.description) textos.push(e.description);
        const campos = (e.fields || []).map((f) => `**${f.name}**\n${f.value}`).join("\n\n");
        if (campos) textos.push(campos);
        const principal = textos.join("\n");
        if (principal) {
            if (e.thumbnail?.url) {
                comps.push({ type: 9, components: [{ type: 10, content: principal.slice(0, 3500) }], accessory: { type: 11, media: { url: e.thumbnail.url }, spoiler: false } });
            } else {
                comps.push({ type: 10, content: principal.slice(0, 3500) });
            }
        }
        if (e.image?.url) {
            if (comps.length) comps.push({ type: 14 });
            comps.push({ type: 12, items: [{ media: { url: e.image.url }, spoiler: false }] });
        }
        if (e.footer?.text) {
            if (comps.length) comps.push({ type: 14 });
            comps.push({ type: 10, content: `-# ${String(e.footer.text).replace(/\s*\n\s*/g, " ")}` });
        }
    }
    if (rows && rows.length) {
        if (comps.length) comps.push({ type: 14 });
        comps.push(...rows);
    }
    if (!comps.length) comps.push({ type: 10, content: "\u200b" });
    return { comps, cor };
}

function coletarRows(mensagem) {
    const out = [];
    const visitar = (c) => {
        const j = paraJSON(c);
        if (!j) return;
        if (j.type === 1) out.push(j);
        else (j.components || []).forEach(visitar);
    };
    try {
        Array.from(mensagem?.components || []).forEach(visitar);
    } catch {}
    return out.slice(0, 5);
}

/**
 * Devolve o payload no modo escolhido para `id`.
 * @param {string} id       entrada do catalogo (ex: 'produto')
 * @param {object} payload  payload ja montado (V2 via res.main ou classico com embeds)
 * @param {object} opts     message: mensagem existente (edicao) | modo: forca o modo
 */
function adaptar(id, payload, opts = {}) {
    if (!payload) return payload;
    let alvo = opts.modo || modo(id);
    // Mensagem ja postada em V2 nao pode voltar para embed (limite do Discord)
    try {
        if (opts.message && opts.message.flags && typeof opts.message.flags.has === "function" && opts.message.flags.has(FLAG_V2)) alvo = "container";
    } catch {}

    const comps = (payload.components || []).map(paraJSON);
    const ehV2 = comps.some((c) => c && c.type !== 1);
    if ((alvo === "container" && ehV2) || (alvo === "embed" && !ehV2)) return payload;

    const efemero = ehEfemero(payload.flags);

    if (alvo === "embed") {
        const { embed, rows, conteudo } = v2ParaEmbed(comps);
        const out = {
            content: conteudo || null,
            embeds: [embed],
            components: rows,
            files: payload.files || [],
        };
        if (efemero) out.flags = 64;
        return out;
    }

    // embed -> container (V2)
    let rows = comps.filter((c) => c && c.type === 1);
    if (!rows.length && !payload.components && opts.message) rows = coletarRows(opts.message);
    const { comps: corpo, cor } = embedParaV2(payload.embeds, rows);
    const antes = typeof payload.content === "string" && payload.content.trim() ? [{ type: 10, content: payload.content }] : [];
    const base = container(intParaHex(cor !== undefined ? cor : 0x2f3136), ...corpo);
    return {
        content: null,
        embeds: [],
        files: payload.files || [],
        flags: efemero ? (FLAG_V2 | 64) : FLAG_V2,
        components: [...antes, ...base.components],
    };
}

// ───────────────────────────── telas do painel ─────────────────────────────

const nomeModo = (m) => (m === "embed" ? "Embed" : "Container (Components V2)");

async function responder(interaction, payload, forcarReply = false) {
    const dados = { content: null, files: payload.files || [], components: payload.components, embeds: [], flags: FLAG_V2 | 64 };
    if (interaction.deferred || interaction.replied) return interaction.editReply(dados);
    const deComponente = typeof interaction.isMessageComponent === "function" && interaction.isMessageComponent();
    if (forcarReply || !deComponente) return interaction.reply(dados);
    return interaction.update(dados);
}

async function PaginaPublicos(interaction) {
    const opcoes = Object.entries(CATALOGO).map(([id, c]) => {
        const o = { label: c.nome.slice(0, 100), description: `Modo atual: ${nomeModo(modo(id))}`.slice(0, 100), value: id };
        const e = emojiObj(c.emoji);
        if (e) o.emoji = e;
        return o;
    });
    const resumo = Object.entries(CATALOGO).map(([id, c]) => `> ${E(c.emoji)} **${c.nome}:** ${nomeModo(modo(id))}`).join("\n");

    const payload = res.main(
        { type: 10, content: "-# Painel > Personalizar > Paineis Publicos" },
        { type: 14 },
        { type: 10, content: "## Paineis Publicos" },
        { type: 10, content: "> Tudo que aparece para quem **nao e admin** pode ser exibido como **Embed** ou **Container (Components V2)**. O /panel e tudo que so voce ve continua sempre em V2." },
        { type: 14 },
        { type: 10, content: `### Modo atual\n${resumo}` },
        { type: 14 },
        { type: 1, components: [{ type: 3, custom_id: `${PREFIXO}sel`, placeholder: "Selecione o painel para configurar", options: opcoes }] },
        { type: 1, components: [btn({ id: `${PREFIXO}voltar`, label: "Voltar", estilo: 2, emoji: "_back_emoji" })] },
    );
    return responder(interaction, payload);
}

async function PaginaPublico(interaction, id) {
    const c = CATALOGO[id];
    if (!c) return PaginaPublicos(interaction);
    const atual = modo(id);
    const payload = res.main(
        { type: 10, content: "-# Painel > Personalizar > Paineis Publicos" },
        { type: 14 },
        { type: 10, content: `## ${c.nome}` },
        { type: 10, content: `> ${c.quando}` },
        { type: 14 },
        { type: 10, content: `### Modo de exibicao\n**Atual:** ${nomeModo(atual)}\n\n-# ${c.nota}` },
        { type: 14 },
        {
            type: 1,
            components: [
                btn({ id: `${PREFIXO}set_embed_${id}`, label: "Embed", estilo: atual === "embed" ? 3 : 2, emoji: "_messages_emoji", desabilitado: atual === "embed" }),
                btn({ id: `${PREFIXO}set_container_${id}`, label: "Container (V2)", estilo: atual === "container" ? 3 : 2, emoji: "_star_emoji", desabilitado: atual === "container" }),
            ],
        },
        { type: 1, components: [btn({ id: `${PREFIXO}home`, label: "Voltar", estilo: 2, emoji: "_back_emoji" })] },
    );
    return responder(interaction, payload);
}

async function temPermissao(interaction, client) {
    try {
        const { getPermissions } = require("./PermissionsCache.js");
        const perm = await getPermissions(client.user.id);
        return Array.isArray(perm) && perm.includes(interaction.user.id);
    } catch {
        return false;
    }
}

// Roteador: retorna true quando a interacao pertence a este sistema.
async function Tratar(interaction, client) {
    const cid = interaction.customId;
    if (typeof cid !== "string" || !cid.startsWith(PREFIXO)) return false;

    if (!(await temPermissao(interaction, client))) {
        await interaction.reply({ content: `${E("negative")} | Voce nao possui permissao para usar isso.`.trim(), flags: 64 }).catch(() => {});
        return true;
    }

    try {
        if (interaction.isButton()) {
            if (cid === `${PREFIXO}abrir` || cid === `${PREFIXO}home`) {
                await PaginaPublicos(interaction);
            } else if (cid === `${PREFIXO}voltar`) {
                const { PaginaPersonalizar } = require("./MensagensBot.js");
                await PaginaPersonalizar(interaction);
            } else if (cid.startsWith(`${PREFIXO}set_`)) {
                const resto = cid.slice(`${PREFIXO}set_`.length);
                const novo = resto.startsWith("embed_") ? "embed" : "container";
                const id = resto.slice(novo.length + 1);
                definirModo(id, novo);
                await PaginaPublico(interaction, id);
            }
        } else if (interaction.isStringSelectMenu() && cid === "mpub_global_mode") {
            const valor = interaction.values[0];
            if (valor === "global_embed" || valor === "global_container") {
                definirModoGlobal(valor === "global_embed" ? "embed" : "container");
                const { PaginaPersonalizar } = require("./MensagensBot.js");
                await PaginaPersonalizar(interaction);
            }
        } else if (interaction.isStringSelectMenu() && cid === `${PREFIXO}sel`) {
            await PaginaPublico(interaction, interaction.values[0]);
        }
    } catch (error) {
        console.error("[ModoPublico] Erro:", error);
        const payload = { content: `${E("negative")} | Ocorreu um erro ao alterar o modo de exibicao.`.trim(), flags: 64 };
        if (interaction.deferred || interaction.replied) interaction.followUp(payload).catch(() => {});
        else interaction.reply(payload).catch(() => {});
    }
    return true;
}

module.exports = {
    CATALOGO,
    MODO_DO_GRUPO,
    PREFIXO,
    modo,
    modoGlobal,
    definirModoGlobal,
    definirModo,
    adaptar,
    v2ParaEmbed,
    embedParaV2,
    Tratar,
    PaginaPublicos,
};
