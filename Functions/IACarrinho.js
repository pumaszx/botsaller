// IA do Carrinho (Sistema de IA > IA do Carrinho)
//
// Tres funcoes independentes, cada uma com seu liga/desliga no /panel > Sistema de IA:
//   1) AJUDA: responde as duvidas do cliente dentro do carrinho e o ajuda a finalizar a compra.
//   2) INCENTIVO: pouco depois do carrinho abrir, sugere (uma vez) outro item da loja que esta em estoque.
//   3) RECUPERACAO: se o cliente some do carrinho, manda um lembrete no carrinho (e, se quiser, na DM).
//
// Usa o mesmo provedor/chave do Sistema de IA (Groq ou ChatGPT) via IAProvider.
// Configuracao salva em DataBaseJson/iaCarrinho.json (chaves "cfg" e "stats").
const {
    ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle
} = require("discord.js");
const { eAutoBotao, eAuto } = require("./EmojiAuto");
const { JsonDatabase } = require("wio.db");
const { res } = require("../res");
const { produtos, carrinhos, EmojisHelper } = require("../DataBaseJson");
const { isInfinito, estoqueDisponivel } = require("./EstoqueInfinito");
const IA = require("./IAProvider");

const db = new JsonDatabase({ databasePath: "./DataBaseJson/iaCarrinho.json" });
const E = (n) => { try { const v = EmojisHelper.get(n); return (v && String(v).trim()) ? v : ""; } catch { return ""; } };
const ok = () => E("checker") || "✅";
const no = () => E("negative") || "❌";
const onoff = (b) => (b ? `${ok()} Ativa` : `${no()} Inativa`);

// ─────────────────────────────────────────────────────────────────────────────
// Utilitarios
// ─────────────────────────────────────────────────────────────────────────────
const cortar = (t, n) => { t = String(t ?? ""); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const limparPensamento = (t) => String(t ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
const reais = (n) => `R$ ${Number(n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function extrairJSON(txt) {
    const t = limparPensamento(txt).replace(/```json|```/gi, "");
    const i = t.indexOf("{"), j = t.lastIndexOf("}");
    if (i < 0 || j <= i) return null;
    try { return JSON.parse(t.slice(i, j + 1)); } catch { return null; }
}

let ultimoAvisoErro = 0;
function logErro(prefixo, e) {
    if (e && e.keyInvalida) {
        if (Date.now() - ultimoAvisoErro > 10 * 60_000) { ultimoAvisoErro = Date.now(); console.error(`[IACarrinho] ${prefixo}: a API key da IA foi recusada. Atualize em /panel > Sistema de IA.`); }
        return;
    }
    if (e && e.limite) return;
    console.error(`[IACarrinho] ${prefixo}:`, e && e.message);
}

function emojiObj(str) {
    const m = /^<(a?):(\w+):(\d+)>$/.exec(String(str || ""));
    return m ? { id: m[3], name: m[2], animated: !!m[1] } : null;
}
function botao(id, label, style = 2, emojiKey = "") {
    const b = new ButtonBuilder().setCustomId(id).setLabel(String(label).slice(0, 80)).setStyle(style);
    const e = emojiKey ? emojiObj(E(emojiKey)) : null;
    if (e) b.setEmoji(e); else b.setEmoji(eAutoBotao(b));
    return b;
}
const linha = (...c) => new ActionRowBuilder().addComponents(...c);

// Lista os registros de um JsonDatabase como [{ ID, data }]
function listar(base) {
    try {
        const all = base.all();
        if (Array.isArray(all)) return all;
        return Object.entries(all || {}).map(([ID, data]) => ({ ID, data }));
    } catch { return []; }
}

// ─────────────────────────────────────────────────────────────────────────────
// Configuracao
// ─────────────────────────────────────────────────────────────────────────────
const TONS = {
    amigavel:     { nome: "Amigavel",     txt: "amigavel e acolhedor, com leveza" },
    formal:       { nome: "Formal",       txt: "formal e profissional, sem girias" },
    descontraido: { nome: "Descontraido", txt: "descontraido, com girias leves de internet brasileira, sem exagero" },
    direto:       { nome: "Direto",       txt: "direto ao ponto, sem enrolacao" }
};

const PADRAO = {
    ajuda:       { ativo: false, pausarEquipe: true, pausaMin: 10, maxRespostas: 15 },
    incentivo:   { ativo: false, delaySeg: 45 },
    recuperacao: { ativo: false, minutos: 5, dm: false },
    geral:       { tom: "amigavel", extra: "" }
};

let cacheCfg = null;
let cacheTs = 0;
function mesclar() {
    const s = db.get("cfg") || {};
    const out = {};
    for (const k of Object.keys(PADRAO)) out[k] = { ...PADRAO[k], ...(s[k] || {}) };
    return out;
}
function getCfg() {
    if (!cacheCfg || Date.now() - cacheTs > 5000) { cacheCfg = mesclar(); cacheTs = Date.now(); }
    return cacheCfg;
}
function setCfg(secao, patch) {
    const atual = mesclar();
    atual[secao] = { ...atual[secao], ...patch };
    db.set("cfg", atual);
    cacheCfg = atual;
    cacheTs = Date.now();
    return atual;
}
function contar(chave) {
    try { const s = db.get("stats") || {}; s[chave] = (s[chave] || 0) + 1; db.set("stats", s); } catch {}
}

// ─────────────────────────────────────────────────────────────────────────────
// Nucleo: prompt, contexto do carrinho, catalogo e chamada da IA
// ─────────────────────────────────────────────────────────────────────────────
let pausaAte = 0; // pausa curta quando a IA responde "limite de uso"

function sistemaBase() {
    const { geral } = getCfg();
    let base = "";
    try { base = (require("./SistemaIA").getSystemPromptCompleto() || "").trim(); } catch {}
    const tom = (TONS[geral.tom] || TONS.amigavel).txt;
    const extra = String(geral.extra || "").trim();
    return `${base ? `${base}\n\n` : ""}Voce e o assistente de vendas da loja, dentro do carrinho privado de um cliente no Discord. Fale em portugues do Brasil, em texto simples (sem markdown pesado), com tom ${tom}.
REGRAS: use SOMENTE os dados fornecidos (produto, preco, estoque). Nunca invente preco, desconto, cupom, prazo, estoque ou promocao. Nunca peca senha, token ou dados de cartao. Incentive de forma honesta, sem pressionar nem mentir. Se nao souber, ou se for problema de pagamento ou entrega, diga que a equipe vai ajudar em breve. Para pagar, o cliente usa o botao "Ir para o Pagamento" do carrinho.${extra ? `\nINSTRUCOES DA LOJA: ${extra}` : ""}`;
}

async function pedirIA(sistema, mensagens, { maxTokens = 700, temperature = 0.7 } = {}) {
    if (Date.now() < pausaAte) return null;
    try {
        const r = await IA.chat({ messages: [{ role: "system", content: sistema }, ...mensagens], maxTokens, temperature, timeout: 25000 });
        return limparPensamento(r?.choices?.[0]?.message?.content) || null;
    } catch (e) {
        if (e && e.limite) pausaAte = Date.now() + 60_000;
        logErro("IA", e);
        return null;
    }
}

function nomeProduto(id) {
    try { return produtos.get(`${id}.Config.name`) || id; } catch { return id; }
}

// Texto com os dados reais do carrinho (a IA so pode usar isto)
function contextoCarrinho(cart) {
    const infos = cart?.infos || {};
    const qtd = cart?.quantidadeselecionada || 1;
    const linhas = [];
    if (infos.tipo === "jogo") {
        linhas.push(`Produto: ${infos.nome} | Preco unitario: ${reais(infos.preco)} | Quantidade: ${qtd} | Total: ${reais(infos.preco * qtd)}`);
    } else {
        let campo = null;
        try { campo = (produtos.get(`${infos.produto}.Campos`) || []).find((c) => c.Nome === infos.campo); } catch {}
        const nome = nomeProduto(infos.produto);
        linhas.push(`Produto: ${nome} - ${infos.campo} | Preco unitario: ${reais(campo?.valor)} | Quantidade: ${qtd} | Total: ${reais((campo?.valor || 0) * qtd)}`);
        linhas.push(`Estoque: ${campo ? (isInfinito(campo) ? "disponivel" : `${estoqueDisponivel(campo)} unidade(s)`) : "desconhecido"}`);
        let desc = ""; try { desc = produtos.get(`${infos.produto}.Config.desc`) || ""; } catch {}
        if (desc && desc !== "Nao definido") linhas.push(`Descricao: ${cortar(desc, 500)}`);
        if (cart?.cupomadicionado) linhas.push(`Cupom aplicado: ${cart.cupomadicionado}`);
    }
    linhas.push(cart?.pagamentos ? `Pagamento: o cliente ja gerou um pagamento (${cart.pagamentos.method || "pix"}) e falta pagar.` : "Pagamento: o cliente ainda nao gerou o pagamento.");
    return linhas.join("\n");
}

// Itens em estoque (sem o produto do carrinho atual), embaralhados e limitados
function catalogo(excluirProduto) {
    const itens = [];
    for (const { ID, data } of listar(produtos)) {
        if (!data || ID === excluirProduto || !Array.isArray(data.Campos)) continue;
        for (const c of data.Campos) {
            if (!c || !(Number(c.valor) > 0) || estoqueDisponivel(c) <= 0) continue;
            itens.push({ produto: ID, nome: data.Config?.name || ID, campo: c.Nome, valor: Number(c.valor) });
        }
    }
    for (let i = itens.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [itens[i], itens[j]] = [itens[j], itens[i]]; }
    return itens.slice(0, 25);
}

// Marca uma flag no carrinho (so se ele ainda existir, para nao recriar carrinho apagado)
function marcar(threadId, flag) {
    try { if (carrinhos.get(threadId)) carrinhos.set(`${threadId}.${flag}`, true); } catch {}
}

// ─────────────────────────────────────────────────────────────────────────────
// 1) AJUDA dentro do carrinho
// ─────────────────────────────────────────────────────────────────────────────
const pausasEquipe = new Map();   // thread -> ate quando a IA fica quieta (equipe falou)
const respostasPorCarrinho = new Map();
const ultimaResposta = new Map();
const emResposta = new Set();

async function responderCarrinho(message, client) {
    const cfg = getCfg().ajuda;
    if (!cfg.ativo) return false;
    const ch = message.channel;
    if (!ch || typeof ch.isThread !== "function" || !ch.isThread() || !String(ch.name).includes("🛒")) return false;
    const cart = carrinhos.get(ch.id);
    if (!cart) return false;

    // Mensagem da equipe: a IA se cala por um tempo para nao atropelar o atendimento
    if (message.author.id !== cart.user?.id) {
        if (cfg.pausarEquipe) pausasEquipe.set(ch.id, Date.now() + cfg.pausaMin * 60_000);
        return false;
    }
    const texto = String(message.content || "").trim();
    if (!texto || !IA.temKeyAtual()) return false;

    carrinhos.set(`${ch.id}.lastActivity`, Date.now()); // cliente conversando = carrinho ativo
    if ((pausasEquipe.get(ch.id) || 0) > Date.now()) return false;
    if ((respostasPorCarrinho.get(ch.id) || 0) >= cfg.maxRespostas) return false;
    if (Date.now() - (ultimaResposta.get(ch.id) || 0) < 4000 || emResposta.has(ch.id)) return false;

    emResposta.add(ch.id);
    try {
        ch.sendTyping().catch(() => {});
        const recentes = await ch.messages.fetch({ limit: 10 }).catch(() => null);
        const hist = recentes ? [...recentes.values()].filter((m) => m.id !== message.id && String(m.content || "").trim()).reverse().slice(-8) : [];
        const msgs = hist.map((m) => ({
            role: m.author.id === client.user.id ? "assistant" : "user",
            content: cortar(m.author.id === client.user.id ? m.content : `${m.author.username}: ${m.content}`, 500)
        }));
        msgs.push({ role: "user", content: cortar(texto, 1000) });

        const sistema = `${sistemaBase()}\n\nTAREFA: ajude o cliente a tirar duvidas e a concluir esta compra. Responda em ate 3 frases, salvo se ele pedir detalhes.\n\n--- DADOS DO CARRINHO ---\n${contextoCarrinho(cart)}`;
        const resp = await pedirIA(sistema, msgs, { maxTokens: 700, temperature: 0.6 });
        if (!resp) return false;
        await message.reply({ content: `${cortar(resp, 1800)}\n-# Assistente de IA`, allowedMentions: { parse: [], repliedUser: false } });
        respostasPorCarrinho.set(ch.id, (respostasPorCarrinho.get(ch.id) || 0) + 1);
        ultimaResposta.set(ch.id, Date.now());
        contar("ajuda");
        return true;
    } finally {
        emResposta.delete(ch.id);
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// 2) INCENTIVO: sugere outro item uma vez, pouco depois de abrir o carrinho
// ─────────────────────────────────────────────────────────────────────────────
function aoAbrirCarrinho(thread) {
    const cfg = getCfg().incentivo;
    if (!cfg.ativo || !thread) return;
    setTimeout(() => { enviarIncentivo(thread).catch((e) => logErro("Incentivo", e)); }, Math.max(5, cfg.delaySeg) * 1000);
}

async function enviarIncentivo(thread) {
    if (!getCfg().incentivo.ativo || !IA.temKeyAtual()) return;
    const cart = carrinhos.get(thread.id);
    if (!cart || cart.iaIncentivo || cart.pagamentos || thread.archived) return; // ja sugeriu / ja esta pagando / carrinho fechou
    const itens = catalogo(cart.infos?.produto);
    if (!itens.length) return;

    marcar(thread.id, "iaIncentivo");
    const lista = itens.map((it, i) => `${i + 1}. ${it.nome} - ${it.campo} | ${reais(it.valor)}`).join("\n");
    const sistema = `${sistemaBase()}\n\nTAREFA: o cliente esta comprando o item abaixo. Escolha UM item da LISTA que combine com ele e escreva um convite curto (ate 2 frases) para ele considerar levar tambem, sem pressao e sem inventar vantagens. Nao escreva nome nem preco do item (isso e adicionado depois).\nResponda SOMENTE com JSON: {"item": <numero da lista>, "texto": "<convite>"}\n\n--- CARRINHO ---\n${contextoCarrinho(cart)}\n\n--- LISTA (em estoque) ---\n${lista}`;
    const resp = await pedirIA(sistema, [{ role: "user", content: "Escolha o item e escreva o convite." }], { maxTokens: 600, temperature: 0.8 });
    const j = extrairJSON(resp);
    const it = j && itens[Number(j.item) - 1];
    const txt = j && String(j.texto || "").trim();
    if (!it || !txt) return;

    await thread.send({
        content: `${cortar(txt, 500)}\n> **${it.nome} - ${it.campo}** por **${reais(it.valor)}**\n-# Sugestao da IA`,
        allowedMentions: { parse: [] }
    });
    contar("incentivo");
}

// ─────────────────────────────────────────────────────────────────────────────
// 3) RECUPERACAO: lembrete quando o cliente some do carrinho
// ─────────────────────────────────────────────────────────────────────────────
let tickRodando = false;
async function tickRecuperacao(client) {
    const cfg = getCfg().recuperacao;
    if (!cfg.ativo || tickRodando || !IA.temKeyAtual()) return;
    tickRodando = true;
    try {
        const limite = cfg.minutos * 60_000;
        for (const { ID, data } of listar(carrinhos)) {
            if (!data || data.iaRecuperacao || !data.user?.id) continue;
            const ina = Date.now() - (data.lastActivity || data.criadoEm || 0);
            // so carrinhos que acabaram de passar do tempo (ignora os muito antigos, ex.: apos reiniciar o bot)
            if (ina < limite || ina > limite + 10 * 60_000) continue;
            try { await recuperar(client, ID, data); } catch (e) { logErro("Recuperacao", e); }
        }
    } finally { tickRodando = false; }
}

async function recuperar(client, threadId, cart) {
    const thread = await client.channels.fetch(threadId).catch(() => null);
    if (!thread || thread.archived || typeof thread.send !== "function") return;
    marcar(threadId, "iaRecuperacao");

    const sistema = `${sistemaBase()}\n\nTAREFA: o cliente abriu este carrinho e ficou um tempo sem responder. Escreva um lembrete curto (ate 2 frases), gentil, oferecendo ajuda com duvidas e convidando a finalizar${cart.pagamentos ? " (ele ja gerou o pagamento: lembre que falta pagar)" : ""}. Nao ofereca desconto nem prazo.\n\n--- CARRINHO ---\n${contextoCarrinho(cart)}`;
    const nome = cart.infos?.tipo === "jogo" ? cart.infos.nome : nomeProduto(cart.infos?.produto);
    const txt = (await pedirIA(sistema, [{ role: "user", content: "Escreva o lembrete." }], { maxTokens: 500, temperature: 0.8 }))
        || `Ainda esta por ai? Seu carrinho de **${nome}** continua aberto. Qualquer duvida e so falar aqui!`;

    const id = cart.user.id;
    await thread.send({ content: `<@${id}> ${cortar(txt, 600)}\n-# Lembrete automatico`, allowedMentions: { users: [id] } });
    if (getCfg().recuperacao.dm) {
        try { const u = await client.users.fetch(id); await u.send({ content: `${cortar(txt, 600)}\n-# Seu carrinho continua aberto: https://discord.com/channels/${thread.guildId}/${threadId}` }); } catch {}
    }
    contar("recuperacao");
}

let agendador = null;
function iniciarAgendador(client) {
    if (agendador) return;
    agendador = setInterval(() => { tickRecuperacao(client).catch((e) => logErro("Agendador", e)); }, 60_000);
    if (agendador.unref) agendador.unref();
}

// ─────────────────────────────────────────────────────────────────────────────
// PAINEL (mesmo estilo da IA Moderadora)
// ─────────────────────────────────────────────────────────────────────────────
function blocoPainel() {
    const { ajuda, incentivo, recuperacao } = getCfg();
    const texto = `**IA do Carrinho:** ajuda ${onoff(ajuda.ativo)} · incentivo ${onoff(incentivo.ativo)} · recuperacao ${onoff(recuperacao.ativo)}`;
    const row = linha(
        botao("iacart_t:ajuda:main", ajuda.ativo ? "Desativar Ajuda" : "Ativar Ajuda", ajuda.ativo ? 4 : 3),
        botao("iacart_t:incentivo:main", incentivo.ativo ? "Desativar Incentivo" : "Ativar Incentivo", incentivo.ativo ? 4 : 3),
        botao("iacart_t:recuperacao:main", recuperacao.ativo ? "Desativar Recuperacao" : "Ativar Recuperacao", recuperacao.ativo ? 4 : 3),
        botao("iacart_abrir", "Configurar IA do Carrinho", 1)
    ).toJSON();
    return { texto, row };
}

async function mostrar(interaction, payload) {
    try {
        if (interaction.replied || interaction.deferred) return await interaction.editReply(payload);
        if ((interaction.isMessageComponent && interaction.isMessageComponent()) || (interaction.isFromMessage && interaction.isFromMessage())) return await interaction.update(payload);
        return await interaction.reply({ ...payload, flags: [...(payload.flags || []), 64] });
    } catch (e) {
        try { await interaction.followUp({ ...payload, flags: [...(payload.flags || []), 64] }); } catch {}
    }
}

async function painelCarrinho(interaction, aviso = "") {
    const { ajuda, incentivo, recuperacao, geral } = getCfg();
    const st = db.get("stats") || {};
    const semKey = IA.temKeyAtual() ? "" : ` ${no()} sem API key`;
    const selTom = new StringSelectMenuBuilder().setCustomId("iacart_sel_tom").setPlaceholder("Tom de voz da IA")
        .addOptions(Object.entries(TONS).map(([k, v]) => ({ label: v.nome, value: k, emoji: eAuto("_messages_emoji"), default: geral.tom === k })));
    const t = (k, nome, on) => botao(`iacart_t:${k}:sub`, `${on ? "Desativar" : "Ativar"} ${nome}`, on ? 4 : 3);
    const flag = (b) => (b ? "✓" : "✗");

    const payload = res.main(
        { type: 10, content: `-# Painel > Sistema de IA > IA do Carrinho` },
        { type: 14 },
        { type: 10, content: `### IA do Carrinho\nUma IA que age dentro do carrinho do cliente. Cada funcao liga e desliga sozinha e so usa os dados reais da loja (nunca inventa preco, desconto ou estoque).${aviso ? `\n\n${aviso}` : ""}` },
        { type: 14 },
        { type: 10, content: `> **IA em uso:** ${IA.nomeProvedor()}${semKey}\n> **Ajuda a comprar:** ${onoff(ajuda.ativo)} - responde duvidas no carrinho${ajuda.pausarEquipe ? `, fica quieta ${ajuda.pausaMin} min quando a equipe fala` : ""}\n> **Incentivo (novo item):** ${onoff(incentivo.ativo)} - sugere 1 item em estoque apos ${incentivo.delaySeg}s\n> **Recuperacao:** ${onoff(recuperacao.ativo)} - lembrete apos ${recuperacao.minutos} min sem atividade${recuperacao.dm ? " (carrinho + DM)" : " (so no carrinho)"}\n> **Tom:** ${(TONS[geral.tom] || TONS.amigavel).nome} · **Instrucoes extras:** ${String(geral.extra || "").trim() ? `${String(geral.extra).trim().length} caracteres` : "nenhuma"}` },
        { type: 14 },
        { type: 10, content: `-# Estatisticas: ${st.ajuda || 0} respostas · ${st.incentivo || 0} sugestoes · ${st.recuperacao || 0} lembretes` }
    ).with({
        components: [
            linha(t("ajuda", "Ajuda", ajuda.ativo), t("incentivo", "Incentivo", incentivo.ativo), t("recuperacao", "Recuperacao", recuperacao.ativo)),
            linha(selTom),
            linha(
                botao("iacart_b_extra", "Instrucoes Extras", 2, "_settings_emoji"),
                botao("iacart_b_delay", "Tempo do Incentivo", 2),
                botao("iacart_b_min", "Tempo da Recuperacao", 2),
                botao("iacart_b_pausa", `${flag(ajuda.pausarEquipe)} Calar com a equipe`, ajuda.pausarEquipe ? 3 : 2),
                botao("iacart_b_dm", `${flag(recuperacao.dm)} Lembrete por DM`, recuperacao.dm ? 3 : 2)
            ),
            linha(botao("iacart_voltar_ia", "Voltar", 2, "_back_emoji"))
        ]
    });
    return mostrar(interaction, payload);
}

function modal(id, titulo, campos) {
    const m = new ModalBuilder().setCustomId(id).setTitle(titulo);
    for (const f of campos) {
        const ti = new TextInputBuilder().setCustomId(f.id).setLabel(f.label).setStyle(f.paragrafo ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(!!f.obrigatorio);
        if (f.max) ti.setMaxLength(f.max);
        if (f.placeholder) ti.setPlaceholder(f.placeholder);
        if (f.valor) ti.setValue(String(f.valor).slice(0, f.max || 4000));
        m.addComponents(linha(ti));
    }
    return m;
}

async function negar(interaction, texto) {
    const payload = { content: texto, ephemeral: true };
    try { if (interaction.replied || interaction.deferred) return await interaction.followUp(payload); return await interaction.reply(payload); } catch {}
}

// Todo customId comeca com "iacart_"
async function handleInteraction(interaction, client) {
    const id = interaction.customId;

    // Mesma regra do /panel: so quem tem permissao configura
    try {
        const { getPermissions } = require("./PermissionsCache.js");
        const perm = await getPermissions(client.user.id);
        if (!perm || !perm.includes(interaction.user.id)) return negar(interaction, `${no()} | Voce nao possui permissao para configurar a IA.`);
    } catch { return negar(interaction, `${no()} | Nao consegui verificar sua permissao.`); }

    if (interaction.isModalSubmit()) {
        const num = () => parseInt(interaction.fields.getTextInputValue("n"), 10);
        if (id === "iacart_m_extra") {
            setCfg("geral", { extra: interaction.fields.getTextInputValue("texto").trim().slice(0, 1000) });
            return painelCarrinho(interaction, `${ok()} Instrucoes extras salvas.`);
        }
        if (id === "iacart_m_delay") {
            const n = num();
            if (!(n >= 10 && n <= 600)) return painelCarrinho(interaction, `${no()} Use um valor entre 10 e 600 segundos.`);
            setCfg("incentivo", { delaySeg: n });
            return painelCarrinho(interaction, `${ok()} A IA sugere um item ${n}s depois de abrir o carrinho.`);
        }
        if (id === "iacart_m_min") {
            const n = num();
            if (!(n >= 2 && n <= 9)) return painelCarrinho(interaction, `${no()} Use um valor entre 2 e 9 minutos (o carrinho fecha por inatividade com 10 a 12 min).`);
            setCfg("recuperacao", { minutos: n });
            return painelCarrinho(interaction, `${ok()} Lembrete apos ${n} min sem atividade.`);
        }
        return;
    }

    if (interaction.isButton()) {
        if (id === "iacart_abrir") return painelCarrinho(interaction);
        if (id === "iacart_voltar_ia") return require("./SistemaIA").painelIA(interaction);

        if (id.startsWith("iacart_t:")) {
            const [, secao, origem] = id.split(":");
            if (!["ajuda", "incentivo", "recuperacao"].includes(secao)) return;
            const c = getCfg()[secao];
            if (!c.ativo && !IA.temKeyAtual()) return negar(interaction, `${no()} | Configure a API Key da IA (Groq ou ChatGPT) no painel Sistema de IA antes de ativar.`);
            setCfg(secao, { ativo: !c.ativo });
            return origem === "main" ? require("./SistemaIA").painelIA(interaction) : painelCarrinho(interaction);
        }
        if (id === "iacart_b_pausa") { setCfg("ajuda", { pausarEquipe: !getCfg().ajuda.pausarEquipe }); return painelCarrinho(interaction); }
        if (id === "iacart_b_dm") { setCfg("recuperacao", { dm: !getCfg().recuperacao.dm }); return painelCarrinho(interaction); }
        if (id === "iacart_b_extra") return interaction.showModal(modal("iacart_m_extra", "Instrucoes extras da IA", [{ id: "texto", label: "Regras da loja para a IA (vazio remove)", paragrafo: true, max: 1000, valor: getCfg().geral.extra, placeholder: "Ex: Entrega automatica em ate 5 min.\nNao falar de outros servidores." }]));
        if (id === "iacart_b_delay") return interaction.showModal(modal("iacart_m_delay", "Tempo do incentivo", [{ id: "n", label: "Segundos apos abrir o carrinho (10 a 600)", obrigatorio: true, max: 3, valor: getCfg().incentivo.delaySeg, placeholder: "45" }]));
        if (id === "iacart_b_min") return interaction.showModal(modal("iacart_m_min", "Tempo da recuperacao", [{ id: "n", label: "Minutos sem atividade (2 a 9)", obrigatorio: true, max: 1, valor: getCfg().recuperacao.minutos, placeholder: "5" }]));
        return;
    }

    if (interaction.isStringSelectMenu() && id === "iacart_sel_tom") {
        if (TONS[interaction.values[0]]) setCfg("geral", { tom: interaction.values[0] });
        return painelCarrinho(interaction);
    }
}

module.exports = {
    blocoPainel, painelCarrinho, handleInteraction,
    responderCarrinho, aoAbrirCarrinho, iniciarAgendador, tickRecuperacao,
    getCfg, setCfg
};
