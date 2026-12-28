// Sistema de Impulsos (Extras > Sistema de Impulsos)
// Porte do "Bot de Impulsos" (Python/Mongo) para o bot da Open (discord.js + wio.db).
//  - Estoque de contas (tokens) 1 mês / 3 meses
//  - Keys de impulso (criar, remover, expirar, enviar por DM)
//  - Painel público de resgate (botão + modal)
//  - Impulsionar direto pelo painel admin
//  - Acompanhamento da ordem na API e consulta de ordens
// Dados ficam em DataBaseJson/impulsos.json (criado automaticamente).
const crypto = require("crypto");
const axios = require("axios");
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const { JsonDatabase } = require("wio.db");
const { res } = require("../res");
const { getPermissions } = require("./PermissionsCache");
const emojisDb = require("../DataBaseJson/emojis.json");

const Emojis = { get: (name) => emojisDb[name] || "" };
const db = new JsonDatabase({ databasePath: "./DataBaseJson/impulsos.json" });

const TIPOS = { "1m": "Impulsos Mensal", "3m": "Impulsos Trimensal" };
const ID_VOLTAR = "painel_extras_abrir";
const POLL_INTERVALO_MS = 2000;
const POLL_MAX = 300; // ~10 minutos

// ───────────────────────── helpers de dados ─────────────────────────
function getConfig() {
    const c = db.get("config") || {};
    return {
        apiUrl: c.apiUrl || "https://impulsos.fun",
        apiKey: c.apiKey || "",
        plan: c.plan || "paid",
        logChannel: c.logChannel || "",
    };
}
function setConfig(parcial) { db.set("config", { ...getConfig(), ...parcial }); }

const getTokens = () => db.get("tokens") || [];
const setTokens = (v) => db.set("tokens", v);
const getKeys = () => db.get("keys") || {};
const setKeys = (v) => db.set("keys", v);
const getOrders = () => db.get("orders") || {};
const setOrders = (v) => db.set("orders", v);

function updateOrder(orderId, parcial) {
    const orders = getOrders();
    orders[orderId] = { ...(orders[orderId] || {}), ...parcial };
    setOrders(orders);
    return orders[orderId];
}

async function ehAdmin(interaction) {
    try {
        const perm = await getPermissions(interaction.client.user.id);
        return !!perm && perm.includes(interaction.user.id);
    } catch { return false; }
}

function negarAdmin(interaction) {
    return interaction.reply({ content: `${Emojis.get("negative") || "❌"} | Você não possui permissão para usar esse sistema.`, ephemeral: true }).catch(() => {});
}

function parseInvite(inv) {
    if (!inv) return "";
    const s = String(inv).trim();
    const m = s.match(/(?:discord\.gg\/|discord(?:app)?\.com\/invite\/)([A-Za-z0-9-]+)/i);
    return m ? m[1] : s;
}

function gerarKey() {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const keys = getKeys();
    while (true) {
        let k = "";
        for (let i = 0; i < 20; i++) k += chars[crypto.randomInt(chars.length)];
        if (!keys[k]) return k;
    }
}

function estoque() {
    const tokens = getTokens();
    const livres = (t) => tokens.filter((x) => x.type === t && !x.limitServer).length;
    return { "1m": livres("1m"), "3m": livres("3m") };
}

const ts = (ms) => `<t:${Math.floor(ms / 1000)}:f>`;
const mascarar = (s) => (s ? `${"•".repeat(8)}${String(s).slice(-4)}` : "não definida");

// Envia / edita resposta conforme o estado da interação
async function mostrar(interaction, payload) {
    if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
    if (typeof interaction.update === "function" && interaction.message) return interaction.update(payload);
    return interaction.reply(payload);
}

function erroContainer(titulo, descricao) {
    return res.main(
        { type: 10, content: `## ${Emojis.get("negative") || "❌"} ${titulo}` },
        { type: 14 },
        { type: 10, content: descricao }
    ).with({ flags: [64] });
}

async function logAdmin(client, titulo, linhas) {
    try {
        const canalId = getConfig().logChannel;
        if (!canalId) return;
        const canal = client.channels.cache.get(canalId) || await client.channels.fetch(canalId).catch(() => null);
        if (!canal) return;
        await canal.send(res.main(
            { type: 10, content: `## ${titulo}` },
            { type: 14 },
            { type: 10, content: linhas.join("\n") }
        ).with({}));
    } catch (e) { console.error("[Impulsos] Falha ao enviar log admin:", e.message); }
}

// ───────────────────────── painel admin ─────────────────────────
async function painelImpulsos(interaction) {
    const est = estoque();
    const cfg = getConfig();
    const keys = Object.values(getKeys());
    const keysLivres = keys.filter((k) => !k.used && !k.removed && !(k.expiresAt && Date.now() >= k.expiresAt)).length;
    const ordens = Object.keys(getOrders()).length;

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(ID_VOLTAR).setLabel("Voltar").setStyle(ButtonStyle.Secondary)
    );

    const payload = res.main(
        { type: 10, content: `-# Painel > Extras > Sistema de Impulsos` },
        { type: 14 },
        { type: 10, content: `## Sistema de Impulsos\nVenda e entregue impulsos de servidor com keys, resgate por painel e acompanhamento das ordens.` },
        { type: 14 },
        {
            type: 10,
            content:
                `> **Estoque Mensal (1m):** \`${est["1m"]}\` contas • \`${est["1m"] * 2}\` impulsos\n` +
                `> **Estoque Trimensal (3m):** \`${est["3m"]}\` contas • \`${est["3m"] * 2}\` impulsos\n` +
                `> **Keys disponíveis:** \`${keysLivres}\`\n` +
                `> **Ordens registradas:** \`${ordens}\`\n` +
                `> **API:** \`${cfg.apiKey ? "configurada" : "sem API Key"}\` • plano \`${cfg.plan}\``,
        },
        { type: 14 },
        {
            type: 1, components: [
                { type: 2, style: 2, label: "Restock 1 Mês", custom_id: "imp_restock_1m" },
                { type: 2, style: 2, label: "Restock 3 Meses", custom_id: "imp_restock_3m" },
                { type: 2, style: 2, label: "Atualizar", custom_id: "painelimpulsos" },
            ],
        },
        {
            type: 1, components: [
                { type: 2, style: 2, label: "Criar Key", custom_id: "imp_criar_key" },
                { type: 2, style: 2, label: "Remover Key", custom_id: "imp_remover_key" },
                { type: 2, style: 2, label: "Impulsionar", custom_id: "imp_boost_admin" },
            ],
        },
        {
            type: 1, components: [
                { type: 2, style: 2, label: "Enviar Painel de Resgate", custom_id: "imp_enviar_painel" },
                { type: 2, style: 2, label: "Consultar Ordem", custom_id: "imp_consultar_ordem" },
                { type: 2, style: 2, label: "Configurar API", custom_id: "imp_config" },
            ],
        }
    ).with({ components: [rowVoltar], flags: [64] });

    return mostrar(interaction, payload);
}

// ───────────────────────── modais (admin) ─────────────────────────
const linha = (id, label, opts = {}) => {
    const input = new TextInputBuilder()
        .setCustomId(id)
        .setLabel(label)
        .setStyle(opts.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
        .setRequired(opts.required !== false)
        .setMaxLength(opts.max || 100);
    if (opts.placeholder) input.setPlaceholder(String(opts.placeholder).slice(0, 100));
    if (opts.value) input.setValue(String(opts.value).slice(0, opts.max || 100));
    return new ActionRowBuilder().addComponents(input);
};

function modalConfig(interaction) {
    const cfg = getConfig();
    const modal = new ModalBuilder().setCustomId("imp_modal_config").setTitle("Configurar API de Impulsos");
    modal.addComponents(
        linha("apiUrl", "URL da API", { value: cfg.apiUrl, placeholder: "https://impulsos.fun", max: 200 }),
        linha("apiKey", "API Key (vazio = manter a atual)", { required: false, placeholder: cfg.apiKey ? mascarar(cfg.apiKey) : "Cole sua API Key", max: 300 }),
        linha("plan", "Plano (free, paid ou auth)", { value: cfg.plan, max: 10 }),
        linha("logChannel", "ID do canal de logs (opcional)", { required: false, value: cfg.logChannel, max: 25 })
    );
    return interaction.showModal(modal);
}

function modalCriarKey(interaction) {
    const modal = new ModalBuilder().setCustomId("imp_modal_criar_key").setTitle("Criar Key de Impulsos");
    modal.addComponents(
        linha("tipo", "Tipo (1m ou 3m)", { placeholder: "1m", max: 2 }),
        linha("qtd", "Quantidade (cada 1 = 2 impulsos)", { placeholder: "Ex: 7 = 14 impulsos", max: 3 }),
        linha("user", "ID do usuário para enviar por DM (opcional)", { required: false, max: 25 }),
        linha("expira", "Expira em quantos minutos? (vazio = nunca)", { required: false, max: 7 })
    );
    return interaction.showModal(modal);
}

function modalRemoverKey(interaction) {
    const modal = new ModalBuilder().setCustomId("imp_modal_remover_key").setTitle("Remover Key");
    modal.addComponents(linha("key", "Key", { placeholder: "Cole a key aqui", max: 100 }));
    return interaction.showModal(modal);
}

function modalBoostAdmin(interaction) {
    const modal = new ModalBuilder().setCustomId("imp_modal_boost_admin").setTitle("Impulsionar Servidor");
    modal.addComponents(
        linha("invite", "Convite do servidor", { placeholder: "discord.gg/exemplo ou só o código" }),
        linha("tipo", "Tipo (1m ou 3m)", { placeholder: "1m", max: 2 }),
        linha("qtd", "Quantidade de impulsos (número par)", { placeholder: "2, 4, 14...", max: 4 }),
        linha("nome", "Nome para as contas (opcional)", { required: false, max: 32 }),
        linha("bio", "Bio para as contas (opcional)", { required: false, max: 190 })
    );
    return interaction.showModal(modal);
}

function modalConsultarOrdem(interaction) {
    const modal = new ModalBuilder().setCustomId("imp_modal_ordem").setTitle("Consultar Ordem");
    modal.addComponents(linha("codigo", "ID da ordem", { max: 100 }));
    return interaction.showModal(modal);
}

function modalResgate(interaction) {
    const modal = new ModalBuilder().setCustomId("imp_modal_resgate").setTitle("Resgatar Key de Impulsos");
    modal.addComponents(
        linha("key", "Key", { placeholder: "Cole sua key aqui..." }),
        linha("invite", "Convite do servidor", { placeholder: "discord.gg/exemplo ou apenas o código" }),
        linha("nome", "Nome (opcional)", { required: false, max: 32, placeholder: "Nome personalizado para as contas" }),
        linha("bio", "Bio (opcional)", { required: false, max: 190, placeholder: "Bio personalizada para as contas" })
    );
    return interaction.showModal(modal);
}

// ───────────────────────── config / keys (admin) ─────────────────────────
async function handleModalConfig(interaction) {
    if (!(await ehAdmin(interaction))) return negarAdmin(interaction);
    const apiUrl = interaction.fields.getTextInputValue("apiUrl").trim();
    const apiKey = interaction.fields.getTextInputValue("apiKey").trim();
    const plan = interaction.fields.getTextInputValue("plan").trim().toLowerCase();
    const logChannel = interaction.fields.getTextInputValue("logChannel").trim();

    if (!/^https?:\/\//i.test(apiUrl)) return interaction.reply(erroContainer("URL inválida", "A URL da API precisa começar com `http://` ou `https://`."));
    if (!["free", "paid", "auth"].includes(plan)) return interaction.reply(erroContainer("Plano inválido", "Use `free`, `paid` ou `auth`."));
    if (logChannel && !/^\d{15,25}$/.test(logChannel)) return interaction.reply(erroContainer("Canal inválido", "Informe apenas o ID numérico do canal."));

    setConfig({ apiUrl: apiUrl.replace(/\/+$/, ""), plan, logChannel, ...(apiKey ? { apiKey } : {}) });
    return interaction.reply(res.main(
        { type: 10, content: `## ${Emojis.get("sucesso") || "✅"} Configuração salva` },
        { type: 14 },
        { type: 10, content: `**API:** \`${getConfig().apiUrl}\`\n**Plano:** \`${plan}\`\n**API Key:** \`${mascarar(getConfig().apiKey)}\`\n**Canal de logs:** ${logChannel ? `<#${logChannel}>` : "`não definido`"}` }
    ).with({ flags: [64] }));
}

async function handleModalCriarKey(interaction, client) {
    if (!(await ehAdmin(interaction))) return negarAdmin(interaction);
    const tipo = interaction.fields.getTextInputValue("tipo").trim().toLowerCase();
    const qtd = parseInt(interaction.fields.getTextInputValue("qtd").trim(), 10);
    const userId = interaction.fields.getTextInputValue("user").replace(/\D/g, "");
    const expiraStr = interaction.fields.getTextInputValue("expira").trim();
    const expira = expiraStr ? parseInt(expiraStr, 10) : 0;

    if (!TIPOS[tipo]) return interaction.reply(erroContainer("Tipo inválido", "O tipo precisa ser `1m` (1 mês) ou `3m` (3 meses)."));
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 999) return interaction.reply(erroContainer("Quantidade inválida", "A quantidade deve ser entre 1 e 999."));
    if (expiraStr && (!Number.isInteger(expira) || expira < 0)) return interaction.reply(erroContainer("Minutos inválidos", "Use 0/vazio (sem expiração) ou um número positivo."));

    let alvo = null;
    if (userId) {
        alvo = await client.users.fetch(userId).catch(() => null);
        if (!alvo) return interaction.reply(erroContainer("Usuário inválido", "Não foi possível encontrar o usuário informado."));
    }

    const state = gerarKey();
    const agora = Date.now();
    const keyDoc = {
        state, type: tipo, count: qtd, used: false, removed: false,
        createdBy: interaction.user.id, createdAt: agora,
        expireMinutes: expira > 0 ? expira : 0,
        expiresAt: expira > 0 ? agora + expira * 60000 : 0,
    };

    if (alvo) {
        const dm = res.main(
            { type: 10, content: `## Você recebeu uma Key!` },
            { type: 14 },
            { type: 10, content: `Olá <@${alvo.id}>! Você recebeu uma key para impulsionar seu servidor.\n\n**Key:** \`${state}\`\n**Tipo:** ${TIPOS[tipo]}\n**Quantidade:** ${qtd * 2}x Impulsos${expira > 0 ? `\n**Expira:** ${ts(keyDoc.expiresAt)}` : ""}` }
        ).with({});
        try { await alvo.send(dm); }
        catch { return interaction.reply(erroContainer("Erro ao enviar key", `Não consegui enviar a key por DM para <@${alvo.id}>. As DMs podem estar fechadas.`)); }
    }

    const keys = getKeys();
    keys[state] = keyDoc;
    setKeys(keys);

    await interaction.reply(res.main(
        { type: 10, content: `## ${Emojis.get("sucesso") || "✅"} ${alvo ? "Key enviada" : "Key criada"}` },
        { type: 14 },
        { type: 10, content: `${alvo ? `A key foi enviada por DM para <@${alvo.id}>.\n\n` : ""}**Key:** \`${state}\`\n**Tipo:** ${TIPOS[tipo]}\n**Quantidade:** ${qtd * 2}x Impulsos${expira > 0 ? `\n**Expira:** ${ts(keyDoc.expiresAt)}` : ""}` }
    ).with({ flags: [64] }));

    logAdmin(client, "Nova Key Criada", [
        `Gerada por <@${interaction.user.id}>`,
        `**Key:** \`${state}\``, `**Tipo:** ${TIPOS[tipo]}`, `**Quantidade:** ${qtd * 2}x Impulsos`,
        ...(expira > 0 ? [`**Expira:** ${ts(keyDoc.expiresAt)}`] : []),
    ]);
}

async function handleModalRemoverKey(interaction, client) {
    if (!(await ehAdmin(interaction))) return negarAdmin(interaction);
    const key = interaction.fields.getTextInputValue("key").trim();
    const keys = getKeys();
    const doc = keys[key];
    if (!doc) return interaction.reply(erroContainer("Key não encontrada", `A key \`${key}\` não foi encontrada.`));
    if (doc.removed) return interaction.reply(erroContainer("Key já removida", `A key \`${key}\` já foi marcada como removida.`));
    doc.removed = true;
    doc.removedBy = interaction.user.id;
    setKeys(keys);
    await interaction.reply(res.main(
        { type: 10, content: `## ${Emojis.get("sucesso") || "✅"} Key removida` },
        { type: 14 },
        { type: 10, content: `A key \`${key}\` foi marcada como removida.` }
    ).with({ flags: [64] }));
    logAdmin(client, "Key Removida", [`A key \`${key}\` foi removida por <@${interaction.user.id}>`]);
}

// ───────────────────────── restock ─────────────────────────
// O token é uma credencial: guardamos apenas o token (nunca e-mail/senha) e apagamos o .txt enviado.
async function iniciarRestock(interaction, tipo) {
    if (!(await ehAdmin(interaction))) return negarAdmin(interaction);
    await interaction.reply({
        content: `Você tem **1 minuto** para enviar o arquivo \`.txt\` com os tokens (${TIPOS[tipo]}) neste canal.\nCada linha pode ser \`token\` ou \`email:senha:token\` (só o token é guardado).`,
        ephemeral: true,
    });

    const canal = interaction.channel;
    if (!canal || typeof canal.createMessageCollector !== "function") {
        return interaction.followUp({ content: "Não consegui ouvir mensagens neste canal. Rode o restock em um canal do servidor.", ephemeral: true });
    }

    const coletor = canal.createMessageCollector({
        filter: (m) => m.author.id === interaction.user.id && m.attachments.size > 0,
        time: 60000, max: 1,
    });

    coletor.on("collect", async (msg) => {
        const anexo = msg.attachments.find((a) => (a.name || "").toLowerCase().endsWith(".txt"));
        if (!anexo) {
            await interaction.followUp({ content: "Anexo inválido. Envie um arquivo com extensão `.txt` e rode o restock novamente.", ephemeral: true }).catch(() => {});
            return;
        }
        let texto = "";
        try {
            const r = await axios.get(anexo.url, { responseType: "text", timeout: 30000, transformResponse: (d) => d });
            texto = String(r.data || "");
        } catch (e) {
            await interaction.followUp({ content: `Não consegui baixar o arquivo: ${e.message}`, ephemeral: true }).catch(() => {});
            return;
        } finally {
            msg.delete().catch(() => {}); // remove o .txt com credenciais do canal
        }

        const linhas = texto.split(/\r?\n/);
        const tokens = getTokens();
        const porToken = new Map(tokens.map((t) => [t.token, t]));
        let adicionados = 0, atualizados = 0;
        const erros = [];

        for (const bruta of linhas) {
            const l = bruta.trim();
            if (!l) continue;
            const partes = l.split(":");
            const token = (partes.length === 3 ? partes[2] : partes[0]).trim();
            if (!token || token.length < 20) { erros.push(`linha ${linhas.indexOf(bruta) + 1} → token inválido`); continue; }
            const existente = porToken.get(token);
            if (existente) { existente.type = tipo; atualizados++; }
            else {
                const novo = { id: crypto.randomUUID(), token, type: tipo, addedAt: Date.now(), limitServer: false };
                tokens.push(novo); porToken.set(token, novo); adicionados++;
            }
        }
        setTokens(tokens);

        await interaction.followUp(res.main(
            { type: 10, content: `## ${Emojis.get("sucesso") || "✅"} Resultado do restock (${TIPOS[tipo]})` },
            { type: 14 },
            {
                type: 10,
                content: `**Tokens adicionados:** \`${adicionados}\`\n**Tokens atualizados:** \`${atualizados}\`\n**Linhas lidas:** \`${linhas.filter((x) => x.trim()).length}\`` +
                    (erros.length ? `\n\n**Não adicionados (${erros.length}):**\n${erros.slice(0, 10).join("\n")}${erros.length > 10 ? "\n*(mostrando até 10)*" : ""}` : ""),
            }
        ).with({ flags: [64] })).catch(() => {});
    });

    coletor.on("end", (coletadas, motivo) => {
        if (coletadas.size === 0 && motivo === "time") {
            interaction.followUp({ content: "Tempo esgotado. Clique em restock novamente e envie o `.txt` em até 1 minuto.", ephemeral: true }).catch(() => {});
        }
    });
}

// ───────────────────────── API / boost ─────────────────────────
function headersApi() {
    const { apiKey } = getConfig();
    return { "Content-Type": "application/json", ...(apiKey ? { Authorization: apiKey } : {}) };
}

// Reserva as contas (síncrono: sem await entre ler e gravar, então não há corrida entre dois resgates).
function reservarTokens(tipo, quantidade) {
    const tokens = getTokens();
    const escolhidos = tokens.filter((t) => t.type === tipo && !t.limitServer).slice(0, quantidade);
    if (escolhidos.length < quantidade) return null;
    escolhidos.forEach((t) => { t.limitServer = true; });
    setTokens(tokens);
    return escolhidos.map((t) => t.id);
}

function liberarTokens(ids) {
    const tokens = getTokens();
    tokens.forEach((t) => { if (ids.includes(t.id)) t.limitServer = false; });
    setTokens(tokens);
}

/**
 * Cria a ordem na API. Retorna { ok, orderId, ids } ou { ok:false, titulo, descricao }.
 * Em falha as contas reservadas voltam ao estoque.
 */
async function criarOrdem({ invite, tipo, boosts, nome, bio, resgatadoPor, key }) {
    const cfg = getConfig();
    if (!cfg.apiKey) return { ok: false, titulo: "API não configurada", descricao: "Defina a API Key em **Extras > Sistema de Impulsos > Configurar API**." };

    const precisa = Math.ceil(boosts / 2);
    const ids = reservarTokens(tipo, precisa);
    if (!ids) return { ok: false, titulo: "Estoque insuficiente", descricao: "Sem estoque suficiente para esse tipo de impulsos. Tente novamente mais tarde." };

    const tokens = getTokens().filter((t) => ids.includes(t.id)).map((t) => t.token);
    const campos = [{ invite }];
    if (nome) campos.push({ name: nome });
    if (bio) campos.push({ bio });

    try {
        const r = await axios.post(`${cfg.apiUrl}/api/v1/boost/convite`, { type: cfg.plan, campos, tokens }, {
            headers: headersApi(), timeout: 60000, validateStatus: () => true,
        });
        const data = r.data || {};

        if (r.status !== 200) {
            liberarTokens(ids);
            if (r.status === 403) {
                let d = "**O bot não está no servidor que você quer impulsionar.**\nO tipo OAuth precisa do bot para adicionar as contas ao servidor.\n\nAdicione o bot ao servidor e tente novamente.";
                if (data.invite_link) d = d.replace("Adicione o bot", `[Clique aqui para adicionar o bot](${data.invite_link})\n\nAdicione o bot`);
                return { ok: false, titulo: "Erro na ação de impulsionar", descricao: d };
            }
            console.error(`[Impulsos] API respondeu ${r.status}:`, JSON.stringify(data).slice(0, 300));
            return { ok: false, titulo: "Erro na ação de impulsionar", descricao: `Erro ao processar boost: ${data.detail || data.message || `HTTP ${r.status}`}` };
        }

        const orderId = data.order_id;
        if (!orderId) { liberarTokens(ids); return { ok: false, titulo: "Resposta inválida", descricao: "A API não retornou o ID da ordem." }; }

        updateOrder(orderId, {
            order_id: orderId, server_link: invite, token_type: tipo, boost_amount: boosts,
            status: "processing", successful_boosts: 0, failed_boosts: 0,
            tokens_count: tokens.length, token_errors_count: 0, captcha_count: 0,
            createdAt: Date.now(), timeCompleted: null,
            redeemed_by: resgatadoPor || null, key_used: key || null,
        });
        return { ok: true, orderId, ids };
    } catch (e) {
        liberarTokens(ids);
        return { ok: false, titulo: "Erro de conexão", descricao: `Erro ao conectar com a API: ${e.message}` };
    }
}

async function acompanharOrdem(orderId) {
    const cfg = getConfig();
    let ultimo = null;
    for (let i = 0; i < POLL_MAX; i++) {
        await new Promise((r) => setTimeout(r, POLL_INTERVALO_MS));
        try {
            const r = await axios.get(`${cfg.apiUrl}/api/v1/order/priv/${orderId}`, { headers: headersApi(), timeout: 30000, validateStatus: () => true });
            if (r.status !== 200) continue;
            const o = (r.data && r.data.order) || {};
            ultimo = o;
            updateOrder(orderId, {
                status: o.status || "processing",
                successful_boosts: o.successful_boosts || 0,
                failed_boosts: o.failed_boosts || 0,
                tokens_count: Array.isArray(o.tokens_used) ? o.tokens_used.length : undefined,
                token_errors_count: Array.isArray(o.token_erros) ? o.token_erros.length : 0,
                captcha_count: Array.isArray(o.tokens_w_captcha) ? o.tokens_w_captcha.length : 0,
                timeCompleted: o.timeCompleted || null,
            });
            if (o.status && o.status !== "processing") break;
        } catch { /* tenta de novo no próximo ciclo */ }
    }
    return getOrders()[orderId] || ultimo;
}

const linkServidor = (invite) => `[${invite}](https://discord.gg/${invite})`;

function embedInicial({ orderId, invite, tipo, boosts, por }) {
    return res.main(
        { type: 10, content: `## Impulsionando Servidor` },
        { type: 14 },
        { type: 10, content: `**ID da Ordem:** \`${orderId}\`\n**Servidor:** ${linkServidor(invite)}\n**Impulsos Tipo:** \`${tipo}\`\n**Impulsos Quantidade:** \`${boosts}\`${por ? `\n**Resgatado por:** <@${por}>` : ""}` }
    ).with({ flags: [64] });
}

function embedFinal({ orderId, invite, tipo, boosts, ordem }) {
    return res.main(
        { type: 10, content: `## ${Emojis.get("sucesso") || "✅"} Impulsos Entregues!` },
        { type: 14 },
        { type: 10, content: `**ID da Ordem:** \`${orderId}\`\n**Servidor:** ${linkServidor(invite)}\n**Impulsos Tipo:** \`${tipo}\`\n**Impulsos Quantidade:** \`${boosts}\`` },
        { type: 14 },
        { type: 10, content: `**Impulsos Sucesso:** \`${(ordem && ordem.successful_boosts) || 0}\`\n**Impulsos Falhos:** \`${(ordem && ordem.failed_boosts) || 0}\`\n**Status:** \`${(ordem && ordem.status) || "desconhecido"}\`` }
    ).with({ flags: [64] });
}

// Impulsionar direto (admin)
async function handleModalBoostAdmin(interaction, client) {
    if (!(await ehAdmin(interaction))) return negarAdmin(interaction);
    const invite = parseInvite(interaction.fields.getTextInputValue("invite"));
    const tipo = interaction.fields.getTextInputValue("tipo").trim().toLowerCase();
    const boosts = parseInt(interaction.fields.getTextInputValue("qtd").trim(), 10);
    const nome = interaction.fields.getTextInputValue("nome").trim() || null;
    const bio = interaction.fields.getTextInputValue("bio").trim() || null;

    if (!invite) return interaction.reply(erroContainer("Convite inválido", "Informe o convite do servidor."));
    if (!TIPOS[tipo]) return interaction.reply(erroContainer("Tipo inválido", "O tipo precisa ser `1m` ou `3m`."));
    if (!Number.isInteger(boosts) || boosts <= 0 || boosts % 2 !== 0) return interaction.reply(erroContainer("Quantidade inválida", "A quantidade precisa ser um número par. Ex: 2, 4, 14."));

    await interaction.deferReply({ ephemeral: true });
    const r = await criarOrdem({ invite, tipo, boosts, nome, bio, resgatadoPor: interaction.user.id });
    if (!r.ok) return interaction.editReply(erroContainer(r.titulo, r.descricao));

    await interaction.editReply(embedInicial({ orderId: r.orderId, invite, tipo, boosts }));
    const ordem = await acompanharOrdem(r.orderId);
    await interaction.followUp(embedFinal({ orderId: r.orderId, invite, tipo, boosts, ordem })).catch(() => {});
}

// ───────────────────────── resgate (usuário) ─────────────────────────
async function handleModalResgate(interaction, client) {
    await interaction.deferReply({ ephemeral: true });
    const state = interaction.fields.getTextInputValue("key").trim();
    const invite = parseInvite(interaction.fields.getTextInputValue("invite"));
    const nome = interaction.fields.getTextInputValue("nome").trim() || null;
    const bio = interaction.fields.getTextInputValue("bio").trim() || null;

    if (!invite) return interaction.editReply(erroContainer("Convite inválido", "Informe o convite do servidor."));

    // Validação + trava da key em bloco síncrono: duas pessoas não resgatam a mesma key.
    const keys = getKeys();
    const doc = keys[state];
    if (!doc) return interaction.editReply(erroContainer("Key inválida", "A key informada não existe."));
    if (doc.used) return interaction.editReply(erroContainer("Key já utilizada", "Esta key já foi utilizada anteriormente."));
    if (doc.removed) return interaction.editReply(erroContainer("Key removida", "Esta key foi removida e não pode ser utilizada."));
    if (doc.expiresAt && Date.now() >= doc.expiresAt) {
        return interaction.editReply(erroContainer("Key expirada", `Esta key expirou em ${ts(doc.expiresAt)} e não pode mais ser utilizada.`));
    }
    doc.used = true; doc.usedBy = interaction.user.id; doc.usedAt = Date.now();
    setKeys(keys);

    const boosts = doc.count * 2;
    const desfazerKey = () => {
        const k = getKeys();
        if (k[state]) { k[state].used = false; delete k[state].usedBy; delete k[state].usedAt; delete k[state].order_id; setKeys(k); }
    };

    let r;
    try { r = await criarOrdem({ invite, tipo: doc.type, boosts, nome, bio, resgatadoPor: interaction.user.id, key: state }); }
    catch (e) { desfazerKey(); console.error("[Impulsos] Erro no resgate:", e.message); return interaction.editReply(erroContainer("Erro ao processar", "Ocorreu um erro ao processar o boost. Sua key não foi consumida.")); }

    if (!r.ok) { desfazerKey(); return interaction.editReply(erroContainer(r.titulo, r.descricao + "\n\n-# Sua key não foi consumida.")); }

    const k2 = getKeys();
    if (k2[state]) { k2[state].order_id = r.orderId; setKeys(k2); }

    await interaction.editReply(embedInicial({ orderId: r.orderId, invite, tipo: doc.type, boosts, por: interaction.user.id }));
    const ordem = await acompanharOrdem(r.orderId);
    await interaction.followUp(embedFinal({ orderId: r.orderId, invite, tipo: doc.type, boosts, ordem })).catch(() => {});

    logAdmin(client, "Key Resgatada", [
        `Key \`${state}\` resgatada por <@${interaction.user.id}>`,
        `**Ordem:** \`${r.orderId}\``, `**Servidor:** ${linkServidor(invite)}`, `**Tipo:** ${doc.type}`,
        `**Impulsos:** ${boosts}`, `**Sucesso:** ${(ordem && ordem.successful_boosts) || 0}`, `**Falhos:** ${(ordem && ordem.failed_boosts) || 0}`,
    ]);
}

// ───────────────────────── painel público de resgate ─────────────────────────
async function enviarPainelResgate(interaction, client, canalId) {
    if (!(await ehAdmin(interaction))) return negarAdmin(interaction);
    const canal = interaction.guild?.channels.cache.get(canalId) || await interaction.guild?.channels.fetch(canalId).catch(() => null);
    if (!canal || !canal.isTextBased()) return interaction.reply(erroContainer("Canal inválido", "Escolha um canal de texto."));

    // apaga o painel antigo deste servidor
    const paineis = db.get("paineis") || {};
    const antigo = paineis[interaction.guild.id];
    if (antigo) {
        const c = interaction.guild.channels.cache.get(antigo.channelId);
        const m = c ? await c.messages.fetch(antigo.messageId).catch(() => null) : null;
        if (m) await m.delete().catch(() => {});
    }

    const painel = res.main(
        { type: 10, content: `## Resgate de Impulsos` },
        { type: 14 },
        {
            type: 10,
            content:
                `Clique no botão abaixo para resgatar sua key de impulsos!\n\n**Como usar:**\n` +
                `1. Clique em **Resgatar Key de Impulsos**\n2. Preencha sua key e o convite do servidor\n` +
                `3. Se quiser, adicione um nome e uma bio personalizados\n4. Aguarde o processamento dos impulsos!\n\n` +
                `⚠️ **Atenção:** cada key pode ser usada apenas uma vez.`,
        },
        { type: 14 },
        { type: 1, components: [{ type: 2, style: 1, label: "Resgatar Key de Impulsos", custom_id: "imp_resgatar" }] }
    ).with({});

    try {
        const msg = await canal.send(painel);
        paineis[interaction.guild.id] = { channelId: canal.id, messageId: msg.id };
        db.set("paineis", paineis);
        return interaction.reply({ content: `${Emojis.get("sucesso") || "✅"} | Painel de resgate enviado em ${canal}.`, ephemeral: true });
    } catch (e) {
        return interaction.reply(erroContainer("Erro ao enviar painel", e.code === 50013 ? `Não tenho permissão para enviar mensagens em ${canal}.` : e.message));
    }
}

function selecionarCanalPainel(interaction) {
    return interaction.reply(res.main(
        { type: 10, content: `## Enviar painel de resgate` },
        { type: 14 },
        { type: 10, content: `Escolha o canal onde o painel será enviado.` },
        { type: 1, components: [{ type: 8, custom_id: "imp_sel_canal_painel", channel_types: [0, 5], placeholder: "Selecione o canal", min_values: 1, max_values: 1 }] }
    ).with({ flags: [64] }));
}

// ───────────────────────── consulta de ordem ─────────────────────────
function montarOrdem(ordem, admin, user) {
    const concluida = ordem.timeCompleted ? new Date(ordem.timeCompleted).getTime() : null;
    const liberaEm = concluida ? concluida + 7 * 24 * 3600 * 1000 : null;
    const transf = !concluida ? "`Informação indisponível`"
        : Date.now() >= liberaEm ? "**✅ Disponível para transferência**" : `**⏱️ Liberada em:** ${ts(liberaEm)}`;
    return res.main(
        { type: 10, content: `## ${admin ? "Informações da Ordem" : "Sua Ordem"}` },
        { type: 14 },
        {
            type: 10,
            content:
                `**Tipo:** \`${TIPOS[ordem.token_type] || "Desconhecido"}\`\n**Quantidade Total:** \`${ordem.boost_amount || 0}x\`\n` +
                `**Impulsos Concluídos:** \`${ordem.successful_boosts || 0}x\`\n**Impulsos Falhos:** \`${ordem.failed_boosts || 0}x\`\n` +
                `**Status:** \`${ordem.status || "desconhecido"}\`\n**Data da Conclusão:** ${concluida ? ts(concluida) : "`Informação indisponível`"}` +
                (admin && ordem.redeemed_by ? `\n**Resgatado por:** <@${ordem.redeemed_by}>` : ""),
        },
        { type: 14 },
        { type: 10, content: `**✨ Transferir Impulsos**\n${transf}` },
        { type: 10, content: `-# Ordem: ${ordem.order_id}` }
    ).with({ flags: [64] });
}

// Admin vê qualquer ordem; usuário comum só vê as que ele mesmo resgatou.
async function consultarOrdem(interaction, codigo) {
    const ordem = getOrders()[String(codigo).trim()];
    const admin = await ehAdmin(interaction);
    if (!ordem || (!admin && ordem.redeemed_by !== interaction.user.id)) {
        return interaction.reply(erroContainer("Ordem não encontrada", `O código \`${String(codigo).trim()}\` não foi encontrado.`));
    }
    return interaction.reply(montarOrdem(ordem, admin));
}

module.exports = {
    painelImpulsos, modalConfig, modalCriarKey, modalRemoverKey, modalBoostAdmin, modalConsultarOrdem, modalResgate,
    handleModalConfig, handleModalCriarKey, handleModalRemoverKey, handleModalBoostAdmin, handleModalResgate,
    iniciarRestock, enviarPainelResgate, selecionarCanalPainel, consultarOrdem, ehAdmin, negarAdmin,
};
