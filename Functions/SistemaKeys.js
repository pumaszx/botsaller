// ─────────────────────────────────────────────────────────────────────────────
// SISTEMA DE KEYS
//   /panel > Sistema de Vendas > Sistema de Keys      (criar, editar, gerar em lote, painel de resgate, canal de eventos)
//   /panel > Personalizar > Mensagem de Key           (estilo/texto/cor/banner do evento "key resgatada")
//
// Uma key pode dar um CARGO ou um PRODUTO (estoque proprio digitado OU estoque de um produto ja cadastrado).
// O produto e entregue na DM com botao "Copiar produto entregue" e, apos 1 minuto, o pedido de feedback.
// Somente Components V2 e somente emojis do proprio bot.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require("fs");
const { eAutoRaw } = require("./EmojiAuto");
const crypto = require("crypto");
const {
    ContainerBuilder, EmbedBuilder, AttachmentBuilder, MessageFlags,
    ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder,
} = require("discord.js");
const { JsonDatabase } = require("wio.db");
const { produtos, configuracao, EmojisHelper } = require("../DataBaseJson");
const { res } = require("../res");
const { retirarItens, estoqueDisponivel, isInfinito } = require("./EstoqueInfinito");
const { gerarImagemKey, NOME_ARQUIVO } = require("./KeysImagem");

// ───────────────────────────── bancos ─────────────────────────────
function abrirDb(nome) {
    const caminho = `./DataBaseJson/${nome}.json`;
    try { if (!fs.existsSync(caminho)) fs.writeFileSync(caminho, "{}"); } catch { /* o wio.db tenta criar */ }
    return new JsonDatabase({ databasePath: caminho });
}
const keysDb = abrirDb("keys");               // CODIGO -> key
const cfgDb = abrirDb("keysConfig");          // configuracoes
const entregasDb = abrirDb("keysEntregas");   // id -> produto entregue (botao copiar)

const P = "keys_";
const FLAG_V2 = MessageFlags.IsComponentsV2;
const EFEMERA = MessageFlags.Ephemeral;
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sem 0/O/1/I para nao confundir

const ESTILOS = {
    embed: { nome: "Embed", descricao: "Embed simples, so texto" },
    embed_foto: { nome: "Embed com foto", descricao: "Embed com a imagem do resgate" },
    container: { nome: "Container", descricao: "Container (V2) so com texto" },
    container_foto: { nome: "Container com foto", descricao: "Container (V2) com a imagem do resgate" },
    so_foto: { nome: "So a foto", descricao: "Apenas a imagem do resgate, sem texto" },
    personalizado: { nome: "Personalizado", descricao: "Montado no editor visual da dashboard" },
};
const MENSAGEM_PADRAO = "{emoji} {usuario} resgatou a key **{key}** e recebeu **{recompensa}**.";
const PAINEL_PADRAO = {
    titulo: "Resgate sua Key",
    descricao: "Possui uma key? Clique no botao abaixo, informe o seu codigo e receba a recompensa na hora.\n-# Cada key so pode ser resgatada uma vez por pessoa.",
    botao: "Resgatar Key",
    cor: "#7464ff",
    banner: "",
};

// ───────────────────────────── helpers ─────────────────────────────
function E(...nomes) {
    for (const n of nomes) {
        try { const v = EmojisHelper.get(n); if (v && String(v).trim()) return String(v).trim(); } catch { /* ignora */ }
    }
    return "";
}
function emojiObj(...nomes) {
    const m = /^<(a?):([^:>]+):(\d+)>$/.exec(E(...nomes));
    return m ? { id: m[3], name: m[2], animated: m[1] === "a" } : undefined;
}
function btn(id, label, estilo, ...emoji) {
    const b = { type: 2, style: estilo, label: String(label).slice(0, 80), custom_id: id };
    const e = emoji.length ? emojiObj(...emoji) : undefined;
    if (e) b.emoji = e; else b.emoji = eAutoRaw(b);
    return b;
}
const linha = (...c) => ({ type: 1, components: c.filter(Boolean) });
const txt = (content) => ({ type: 10, content });
const sep = { type: 14 };

const cfg = (k, padrao) => { const v = cfgDb.get(k); return v === null || v === undefined ? padrao : v; };
const hexOk = (c) => typeof c === "string" && /^#?[0-9a-fA-F]{6}$/.test(c.trim());
const hexNorm = (c) => (c.trim().startsWith("#") ? c.trim() : `#${c.trim()}`).toLowerCase();
const hexInt = (c) => parseInt(hexNorm(c).slice(1), 16);
const urlOk = (u) => typeof u === "string" && /^https?:\/\/\S+$/i.test(u.trim());
const cortar = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 3)}...` : String(s));
const sanitizarMd = (s) => String(s ?? "").replace(/`/g, "'");

async function ehDono(interaction, client) {
    try {
        const { getPermissions } = require("./PermissionsCache.js");
        const perm = await getPermissions(client.user.id);
        return Array.isArray(perm) && perm.includes(interaction.user.id);
    } catch { return false; }
}

// Responde atualizando o painel (componente/modal vindo de mensagem) ou criando uma mensagem efemera nova.
async function responder(interaction, payload) {
    const dados = { content: null, embeds: [], files: payload.files || [], components: payload.components, flags: FLAG_V2 | EFEMERA };
    try {
        if (interaction.deferred || interaction.replied) return await interaction.editReply(dados);
        const deMensagem = (typeof interaction.isMessageComponent === "function" && interaction.isMessageComponent())
            || (typeof interaction.isFromMessage === "function" && interaction.isFromMessage());
        if (deMensagem) return await interaction.update(dados);
        return await interaction.reply(dados);
    } catch (e) {
        console.error("[Keys] falha ao responder:", e.message);
    }
}
function erro(interaction, texto) {
    const dados = { content: `${E("negative")} | ${texto}`.trim(), flags: EFEMERA };
    if (interaction.deferred || interaction.replied) return interaction.followUp(dados).catch(() => {});
    return interaction.reply(dados).catch(() => {});
}

// ───────────────────────────── keys ─────────────────────────────
function gerarCodigo() {
    let out = "OPEN";
    for (let g = 0; g < 4; g++) {
        let parte = "";
        for (let i = 0; i < 5; i++) parte += ALFABETO[crypto.randomInt(ALFABETO.length)];
        out += `-${parte}`;
    }
    return out;
}
function gerarCodigoUnico() {
    for (let i = 0; i < 20; i++) { const c = gerarCodigo(); if (!keysDb.get(c)) return c; }
    throw new Error("Nao foi possivel gerar um codigo unico.");
}
const limparCodigo = (c) => String(c || "").trim().toUpperCase().replace(/\s+/g, "").replace(/[^A-Z0-9_-]/g, "");
const todasKeys = () => (keysDb.fetchAll() || []).map((x) => x.data).filter((k) => k && k.codigo);

function usosRestantes(k) {
    let r = Math.max(0, k.usosMax - (k.usos || []).length);
    const rec = k.recompensa || {};
    if (rec.tipo === "produto" && rec.origem === "manual") r = Math.min(r, Math.floor((rec.itens || []).length / (rec.porResgate || 1)));
    return r;
}
const keyDisponivel = (k) => k.ativa !== false && usosRestantes(k) > 0;

function campoDoProduto(produto, campo) {
    const campos = produtos.get(`${produto}.Campos`);
    return Array.isArray(campos) ? campos.find((c) => c.Nome === campo) : null;
}

function nomeRecompensa(k, guild) {
    const r = k.recompensa || {};
    if (r.tipo === "cargo") {
        const cargo = guild?.roles?.cache?.get(r.cargoId);
        return `Cargo ${cargo ? cargo.name : "removido"}`;
    }
    if (r.origem === "cadastrado") return `${r.porResgate}x ${r.produto} - ${r.campo}`;
    return `${r.porResgate}x ${k.nome}`;
}
function descRecompensa(k) {
    const r = k.recompensa || {};
    if (r.tipo === "cargo") return `${E("cargovery", "_staff_emoji")} Cargo <@&${r.cargoId}>`;
    if (r.origem === "cadastrado") {
        const c = campoDoProduto(r.produto, r.campo);
        const est = !c ? "campo removido" : isInfinito(c) ? "∞" : estoqueDisponivel(c);
        return `${E("caixagrande", "caixa")} Produto \`${sanitizarMd(r.produto)} - ${sanitizarMd(r.campo)}\` (${r.porResgate} por resgate | estoque: ${est})`;
    }
    return `${E("caixagrande", "caixa")} Estoque proprio (${(r.itens || []).length} itens | ${r.porResgate} por resgate)`;
}

// ───────────────────────────── rascunho (criar/editar) ─────────────────────────────
const rascunhos = new Map();
const TTL_RASCUNHO = 30 * 60 * 1000;
function rascunho(userId, criar = false) {
    const agora = Date.now();
    for (const [id, d] of rascunhos) if (agora - d.ts > TTL_RASCUNHO) rascunhos.delete(id);
    let d = rascunhos.get(userId);
    if (!d && criar) { d = { ts: agora }; rascunhos.set(userId, d); }
    if (d) d.ts = agora;
    return d;
}

// ───────────────────────────── telas (admin) ─────────────────────────────
const voltarLinha = (id, label = "Voltar") => linha(btn(id, label, 2, "_back_emoji"));

function telaPrincipal() {
    const ks = todasKeys();
    const ativas = ks.filter(keyDisponivel).length;
    const usos = ks.reduce((a, k) => a + (k.usos || []).length, 0);
    const canal = cfg("canalEventos", null);
    const estilo = ESTILOS[cfg("estilo", "container")] || ESTILOS.container;
    return res.main(
        txt("-# Painel > Sistema de Vendas > Sistema de Keys"),
        sep,
        txt(`${E("codigo", "credencias")} **Sistema de Keys**\n-# Crie keys que entregam cargos ou produtos, gere keys em lote e deixe seus membros resgatarem por um painel.`),
        sep,
        txt(`> ${E("codigo")} **Keys criadas:** \`${ks.length}\`\n> ${E("checker")} **Keys disponiveis:** \`${ativas}\`\n> ${E("entrega", "_mail_emoji")} **Resgates feitos:** \`${usos}\`\n> ${E("_notify_emoji", "sino")} **Canal de eventos:** ${canal ? `<#${canal}>` : "`Nao definido`"}\n> ${E("_pincel_emoji")} **Estilo do evento:** \`${estilo.nome}\``),
        sep,
        linha(
            btn(`${P}criar`, "Criar Key", 3, "_add_emoji"),
            btn(`${P}listar_0`, "Gerenciar Keys", 1, "_lapis_emoji", "_settings_emoji"),
            btn(`${P}export`, "Exportar Disponiveis", 2, "arquivos", "_folder_emoji"),
        ),
        linha(
            btn(`${P}rp`, "Painel de Resgate", 1, "_cart_emoji", "sacola"),
            btn(`${P}ev_canal`, "Canal de Eventos", 1, "_notify_emoji", "sino"),
            btn(`${P}msg_abrir`, "Mensagem de Key", 2, "_pincel_emoji"),
        ),
        voltarLinha("painel_modulos_abrir"),
    ).with({ flags: [64] });
}

async function abrirPainel(interaction) { return responder(interaction, telaPrincipal()); }

function modalCriar() {
    const m = new ModalBuilder().setCustomId(`${P}m_criar`).setTitle("Criar Key");
    const campo = (id, label, ph, estilo, obrig, max, valor) => {
        const t = new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(ph).setStyle(estilo).setRequired(obrig).setMaxLength(max);
        if (valor) t.setValue(valor);
        return new ActionRowBuilder().addComponents(t);
    };
    m.addComponents(
        campo("nome", "Nome da key", "Ex: VIP 30 dias", TextInputStyle.Short, true, 60),
        campo("codigo", "Codigo (vazio = o bot gera uma key grande)", "Ex: NATAL2026 ou deixe vazio", TextInputStyle.Short, false, 40),
        campo("usos", "Quantos resgates (usos) a key permite?", "1 = uso unico", TextInputStyle.Short, true, 5, "1"),
        campo("qtd", "Quantas keys gerar? (codigo automatico)", "1 a 50", TextInputStyle.Short, true, 2, "1"),
    );
    return m;
}

async function aoCriar(interaction) {
    const nome = interaction.fields.getTextInputValue("nome").trim();
    let codigo = limparCodigo(interaction.fields.getTextInputValue("codigo"));
    const usos = parseInt(interaction.fields.getTextInputValue("usos"), 10);
    const qtd = parseInt(interaction.fields.getTextInputValue("qtd"), 10);
    if (!nome) return erro(interaction, "Informe o nome da key.");
    if (!Number.isInteger(usos) || usos < 1 || usos > 10000) return erro(interaction, "Usos invalido (use de 1 a 10000).");
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 50) return erro(interaction, "Quantidade invalida (use de 1 a 50).");
    if (codigo) {
        if (codigo.length < 4) return erro(interaction, "O codigo precisa ter pelo menos 4 caracteres (letras, numeros, - e _).");
        if (keysDb.get(codigo)) return erro(interaction, `O codigo \`${codigo}\` ja existe.`);
        if (qtd > 1) return erro(interaction, "Para gerar varias keys deixe o codigo vazio (o bot gera os codigos).");
    }
    const d = rascunho(interaction.user.id, true);
    Object.keys(d).forEach((k) => { if (k !== "ts") delete d[k]; });
    Object.assign(d, { nome, codigo: codigo || null, usosMax: usos, qtd });
    return responder(interaction, telaTipo(d));
}

function telaTipo(d) {
    const alvo = d.editando ? `Editando recompensa da key \`${d.editando}\`` : `Key **${sanitizarMd(d.nome)}** | ${d.qtd > 1 ? `${d.qtd} keys` : "1 key"} | ${d.usosMax} uso(s) por key`;
    return res.main(
        txt(`-# Painel > Sistema de Keys > ${d.editando ? "Editar" : "Criar"} Key`),
        sep,
        txt(`${E("codigo")} **O que essa key da?**\n-# ${alvo}`),
        sep,
        txt("> Escolha se quem resgatar vai receber um **cargo** ou um **produto**."),
        linha(btn(`${P}t_cargo`, "Cargo", 1, "cargovery", "_staff_emoji"), btn(`${P}t_prod`, "Produto", 1, "caixagrande", "caixa")),
        voltarLinha(`${P}cancelar`, "Cancelar"),
    ).with({ flags: [64] });
}

function telaCargo() {
    return res.main(
        txt("-# Painel > Sistema de Keys > Recompensa > Cargo"),
        sep,
        txt(`${E("cargovery", "_staff_emoji")} **Escolha o cargo**\n-# Use a busca do menu para encontrar o cargo. O cargo do bot precisa estar acima dele.`),
        { type: 1, components: [{ type: 6, custom_id: `${P}sel_cargo`, placeholder: "Pesquise e selecione um cargo", min_values: 1, max_values: 1 }] },
        voltarLinha(`${P}voltar_tipo`),
    ).with({ flags: [64] });
}

function telaOrigem() {
    return res.main(
        txt("-# Painel > Sistema de Keys > Recompensa > Produto"),
        sep,
        txt(`${E("caixagrande", "caixa")} **De onde vem o produto?**\n-# **Estoque proprio:** voce digita os itens (um por linha) e eles ficam guardados na key.\n-# **Produto cadastrado:** o bot retira do estoque de um produto da sua loja a cada resgate.`),
        linha(btn(`${P}o_manual`, "Digitar estoque", 1, "_lapis_emoji"), btn(`${P}o_cad`, "Usar produto cadastrado", 1, "_cart_emoji", "sacola")),
        voltarLinha(`${P}voltar_tipo`),
    ).with({ flags: [64] });
}

function inputModal(id, label, ph, estilo, max, valor) {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(ph).setStyle(estilo).setRequired(true).setMaxLength(max);
    if (valor) t.setValue(String(valor).slice(0, max));
    return new ActionRowBuilder().addComponents(t);
}
const modalManual = (adicionar = false) => new ModalBuilder().setCustomId(`${P}m_manual`).setTitle(adicionar ? "Adicionar estoque" : "Estoque da key").addComponents(
    inputModal("itens", "Itens (um por linha)", "conta1:senha1\nconta2:senha2", TextInputStyle.Paragraph, 4000),
    ...(adicionar ? [] : [inputModal("por", "Quantos itens por resgate?", "1", TextInputStyle.Short, 3, "1")]),
);

function telaProdutos(pagina) {
    const lista = (produtos.fetchAll() || []).filter((x) => x.data && Array.isArray(x.data.Campos) && x.data.Campos.length && String(x.ID).length <= 100);
    const total = Math.max(1, Math.ceil(lista.length / 25));
    const pg = Math.min(Math.max(0, pagina), total - 1);
    const fatia = lista.slice(pg * 25, pg * 25 + 25);
    const corpo = [txt("-# Painel > Sistema de Keys > Recompensa > Produto cadastrado"), sep];
    if (!fatia.length) {
        corpo.push(txt(`${E("negative")} Voce ainda nao tem produtos com campos cadastrados.`));
    } else {
        corpo.push(txt(`${E("_cart_emoji", "sacola")} **Escolha o produto**\n-# Pagina ${pg + 1}/${total} | ${lista.length} produto(s)`));
        corpo.push({ type: 1, components: [{ type: 3, custom_id: `${P}sel_prod`, placeholder: "Selecione um produto", options: fatia.map((x) => ({ label: cortar(x.data.Config?.name || x.ID, 100), description: `${x.data.Campos.length} campo(s)`, value: String(x.ID) })) }] });
        if (total > 1) corpo.push(linha({ ...btn(`${P}pgprod_${pg - 1}`, "Anterior", 2, "_left_emoji"), disabled: pg === 0 }, { ...btn(`${P}pgprod_${pg + 1}`, "Proxima", 2, "_rigth_emoji"), disabled: pg >= total - 1 }));
    }
    corpo.push(voltarLinha(`${P}voltar_origem`));
    return res.main(...corpo).with({ flags: [64] });
}

function telaCampos(produto) {
    const campos = (produtos.get(`${produto}.Campos`) || []).slice(0, 25);
    return res.main(
        txt("-# Painel > Sistema de Keys > Recompensa > Produto cadastrado"),
        sep,
        txt(`${E("_folder_emoji")} **Escolha o campo de** \`${sanitizarMd(produto)}\`\n-# O estoque do campo escolhido sera usado a cada resgate.`),
        { type: 1, components: [{ type: 3, custom_id: `${P}sel_campo`, placeholder: "Selecione um campo", options: campos.map((c, i) => ({ label: cortar(c.Nome, 100), description: `Estoque: ${isInfinito(c) ? "infinito" : estoqueDisponivel(c)}`, value: String(i) })) }] },
        voltarLinha(`${P}o_cad`),
    ).with({ flags: [64] });
}

const modalQtdCad = () => new ModalBuilder().setCustomId(`${P}m_qtd`).setTitle("Itens por resgate").addComponents(
    inputModal("por", "Quantos itens por resgate?", "1", TextInputStyle.Short, 3, "1"),
);

// Finaliza: cria as keys (ou troca a recompensa da key em edicao)
function finalizar(interaction, d) {
    const rec = montarRecompensa(d);
    if (d.editando) {
        const k = keysDb.get(d.editando);
        if (!k) { rascunhos.delete(interaction.user.id); return erro(interaction, "Essa key nao existe mais."); }
        k.recompensa = rec;
        keysDb.set(k.codigo, k);
        rascunhos.delete(interaction.user.id);
        return responder(interaction, telaKey(k, interaction.guild, "Recompensa atualizada."));
    }
    const criadas = [];
    let itens = rec.itens ? [...rec.itens] : null;
    if (itens) {
        const porKey = Math.floor(itens.length / d.qtd);
        if (porKey < rec.porResgate) return erro(interaction, `Estoque insuficiente: ${d.qtd} key(s) com ${rec.porResgate} item(ns) por resgate precisam de pelo menos ${d.qtd * rec.porResgate} itens (voce enviou ${itens.length}).`);
    }
    for (let i = 0; i < d.qtd; i++) {
        const codigo = d.codigo || gerarCodigoUnico();
        const r = { ...rec };
        if (itens) {
            const restantesKeys = d.qtd - i;
            const parte = Math.floor(itens.length / restantesKeys);
            r.itens = itens.splice(0, parte);
        }
        const k = { codigo, nome: d.nome, ativa: true, usosMax: d.usosMax, usos: [], recompensa: r, criadaEm: Date.now(), criadaPor: interaction.user.id };
        keysDb.set(codigo, k);
        criadas.push(k);
    }
    rascunhos.delete(interaction.user.id);
    return responder(interaction, telaCriadas(criadas));
}

function montarRecompensa(d) {
    if (d.tipo === "cargo") return { tipo: "cargo", cargoId: d.cargoId };
    if (d.origem === "cadastrado") return { tipo: "produto", origem: "cadastrado", produto: d.produto, campo: d.campo, porResgate: d.por };
    return { tipo: "produto", origem: "manual", itens: d.itens, porResgate: d.por };
}

function telaCriadas(criadas) {
    const lista = criadas.map((k) => k.codigo).join("\n");
    const comps = [
        txt("-# Painel > Sistema de Keys > Criada"),
        sep,
        txt(`${E("checker")} **${criadas.length > 1 ? `${criadas.length} keys criadas` : "Key criada"} com sucesso!**\n**Nome:** \`${sanitizarMd(criadas[0].nome)}\`\n**Usos por key:** \`${criadas[0].usosMax}\`\n**Recompensa:** ${descRecompensa(criadas[0])}`),
        sep,
    ];
    const files = [];
    if (criadas.length > 10 || lista.length > 1500) {
        files.push(new AttachmentBuilder(Buffer.from(lista, "utf-8"), { name: "keys.txt" }));
        comps.push(txt("**Keys geradas:** anexadas no arquivo abaixo."), { type: 13, file: { url: "attachment://keys.txt" } });
    } else {
        comps.push(txt(`**${criadas.length > 1 ? "Keys geradas" : "Codigo da key"}:**\n\`\`\`\n${lista}\n\`\`\``));
    }
    comps.push(txt("-# Entregue o codigo ao membro: ele resgata pelo Painel de Resgate."), linha(btn(`${P}painel`, "Voltar ao Sistema de Keys", 2, "_back_emoji")));
    return res.main(...comps).with({ flags: [64], files });
}

function telaLista(pagina) {
    const ks = todasKeys().sort((a, b) => b.criadaEm - a.criadaEm);
    const total = Math.max(1, Math.ceil(ks.length / 25));
    const pg = Math.min(Math.max(0, pagina), total - 1);
    const fatia = ks.slice(pg * 25, pg * 25 + 25);
    const comps = [txt("-# Painel > Sistema de Keys > Gerenciar Keys"), sep];
    if (!fatia.length) {
        comps.push(txt(`${E("negative")} Nenhuma key criada ainda.`));
    } else {
        comps.push(txt(`${E("_lapis_emoji")} **Gerenciar Keys**\n-# Pagina ${pg + 1}/${total} | ${ks.length} key(s). Selecione uma para editar.`));
        comps.push({ type: 1, components: [{ type: 3, custom_id: `${P}sel_key`, placeholder: "Selecione uma key", options: fatia.map((k) => ({ label: cortar(k.nome, 100), description: cortar(`${k.codigo} | ${(k.usos || []).length}/${k.usosMax} usos | ${k.ativa === false ? "desativada" : keyDisponivel(k) ? "disponivel" : "esgotada"}`, 100), value: k.codigo })) }] });
        if (total > 1) comps.push(linha({ ...btn(`${P}listar_${pg - 1}`, "Anterior", 2, "_left_emoji"), disabled: pg === 0 }, { ...btn(`${P}listar_${pg + 1}`, "Proxima", 2, "_rigth_emoji"), disabled: pg >= total - 1 }));
    }
    comps.push(voltarLinha(`${P}painel`));
    return res.main(...comps).with({ flags: [64] });
}

function telaKey(k, guild, aviso) {
    const status = k.ativa === false ? `${E("negative")} Desativada` : keyDisponivel(k) ? `${E("checker")} Disponivel` : `${E("negative")} Esgotada`;
    const ultimos = (k.usos || []).slice(-5).reverse().map((u) => `<@${u.userId}> <t:${Math.floor(u.em / 1000)}:R>`).join("\n") || "Nenhum resgate ainda.";
    const manual = k.recompensa?.tipo === "produto" && k.recompensa.origem === "manual";
    return res.main(
        txt("-# Painel > Sistema de Keys > Gerenciar Keys > Key"),
        sep,
        txt(`${aviso ? `${E("checker")} ${aviso}\n\n` : ""}${E("codigo")} **${sanitizarMd(k.nome)}**\n> **Codigo:** \`${k.codigo}\`\n> **Status:** ${status}\n> **Usos:** \`${(k.usos || []).length}/${k.usosMax}\` (restam \`${usosRestantes(k)}\`)\n> **Recompensa:** ${descRecompensa(k)}\n> **Criada em:** <t:${Math.floor(k.criadaEm / 1000)}:f>`),
        sep,
        txt(`**Ultimos resgates**\n${ultimos}`),
        sep,
        linha(
            btn(`${P}edn_${k.codigo}`, "Nome / Usos", 1, "_lapis_emoji"),
            btn(`${P}rec_${k.codigo}`, "Alterar Recompensa", 1, "_change_emoji", "_settings_emoji"),
            ...(manual ? [btn(`${P}est_${k.codigo}`, "Adicionar Estoque", 3, "_add_emoji")] : []),
        ),
        linha(
            btn(`${P}tog_${k.codigo}`, k.ativa === false ? "Ativar" : "Desativar", k.ativa === false ? 3 : 2, k.ativa === false ? "ligado" : "desligado"),
            btn(`${P}del_${k.codigo}`, "Excluir", 4, "_trash_emoji"),
        ),
        voltarLinha(`${P}listar_0`),
    ).with({ flags: [64] });
}

function telaExcluir(k) {
    return res.main(
        txt("-# Painel > Sistema de Keys > Excluir"),
        sep,
        txt(`${E("warn_emoji", "alerta")} **Excluir a key \`${k.codigo}\`?**\n-# Essa acao nao pode ser desfeita${k.recompensa?.origem === "manual" ? " e o estoque proprio da key sera perdido" : ""}.`),
        linha(btn(`${P}delok_${k.codigo}`, "Sim, excluir", 4, "_trash_emoji"), btn(`${P}ver_${k.codigo}`, "Cancelar", 2, "_back_emoji")),
    ).with({ flags: [64] });
}

async function exportar(interaction) {
    const ks = todasKeys().filter(keyDisponivel);
    if (!ks.length) return erro(interaction, "Nao ha keys disponiveis para exportar.");
    const texto = ks.map((k) => `${k.codigo}\t${k.nome}\t${usosRestantes(k)} uso(s)`).join("\n");
    return interaction.reply({ content: `${E("checker")} | ${ks.length} key(s) disponiveis.`, files: [new AttachmentBuilder(Buffer.from(texto, "utf-8"), { name: "keys-disponiveis.txt" })], flags: EFEMERA });
}

// ───────────────────────────── painel de resgate (publico) ─────────────────────────────
const painelCfg = () => ({ ...PAINEL_PADRAO, ...(cfgDb.get("painel") || {}) });

function montarPainelResgate() {
    const c = painelCfg();
    const comps = [];
    if (urlOk(c.banner)) comps.push({ type: 12, items: [{ media: { url: c.banner.trim() }, spoiler: false }] }, sep);
    comps.push(txt(`## ${E("codigo")} ${c.titulo}`.trim()), txt(c.descricao), sep,
        linha({ ...btn(`${P}resgatar`, c.botao, 3, "codigo", "_confirm_emoji") }));
    const cont = new ContainerBuilder({ components: comps });
    cont.setAccentColor(hexOk(c.cor) ? hexInt(c.cor) : hexInt(PAINEL_PADRAO.cor));
    return { components: [cont], flags: FLAG_V2, files: [] };
}

function telaPainelResgate(aviso) {
    const c = painelCfg();
    const custom = !!cfgDb.get("painel");
    return res.main(
        txt("-# Painel > Sistema de Keys > Painel de Resgate"),
        sep,
        txt(`${aviso ? `${E("checker")} ${aviso}\n\n` : ""}${E("_cart_emoji", "sacola")} **Painel de Resgate**\n-# Esse e o painel que seus membros usam para resgatar keys. ${custom ? "Personalizado por voce." : "Voce ainda nao personalizou: o padrao sera usado."}`),
        sep,
        txt(`> **Titulo:** \`${sanitizarMd(cortar(c.titulo, 60))}\`\n> **Descricao:** \`${sanitizarMd(cortar(c.descricao.replace(/\n/g, " / "), 90))}\`\n> **Botao:** \`${sanitizarMd(c.botao)}\`\n> **Cor:** \`${hexOk(c.cor) ? hexNorm(c.cor) : PAINEL_PADRAO.cor}\`\n> **Banner:** \`${c.banner ? cortar(c.banner, 60) : "Nenhum"}\``),
        sep,
        linha(btn(`${P}rp_edit`, "Personalizar", 1, "_pincel_emoji"), btn(`${P}rp_prev`, "Visualizar", 2, "visivel", "lupa"), btn(`${P}rp_reset`, "Restaurar padrao", 2, "_clean_emoji", "limpar")),
        linha(btn(`${P}rp_enviar`, "Enviar painel em um canal", 3, "_send_emoji")),
        voltarLinha(`${P}painel`),
    ).with({ flags: [64] });
}

function modalPainel() {
    const c = painelCfg();
    const campo = (id, label, estilo, max, valor, obrig = true) => {
        const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(estilo).setRequired(obrig).setMaxLength(max);
        if (valor) t.setValue(String(valor).slice(0, max));
        return new ActionRowBuilder().addComponents(t);
    };
    return new ModalBuilder().setCustomId(`${P}m_rp`).setTitle("Personalizar Painel de Resgate").addComponents(
        campo("titulo", "Titulo", TextInputStyle.Short, 100, c.titulo),
        campo("descricao", "Descricao", TextInputStyle.Paragraph, 1500, c.descricao),
        campo("botao", "Texto do botao", TextInputStyle.Short, 80, c.botao),
        campo("cor", "Cor (hex, ex: #7464ff)", TextInputStyle.Short, 7, c.cor, false),
        campo("banner", "Banner (URL de imagem, opcional)", TextInputStyle.Short, 500, c.banner, false),
    );
}

async function salvarPainel(interaction) {
    const f = (id) => interaction.fields.getTextInputValue(id).trim();
    const cor = f("cor"), banner = f("banner");
    if (cor && !hexOk(cor)) return erro(interaction, "Cor invalida. Use o formato #RRGGBB.");
    if (banner && !urlOk(banner)) return erro(interaction, "O banner precisa ser uma URL http(s) valida.");
    cfgDb.set("painel", { titulo: f("titulo") || PAINEL_PADRAO.titulo, descricao: f("descricao") || PAINEL_PADRAO.descricao, botao: f("botao") || PAINEL_PADRAO.botao, cor: cor ? hexNorm(cor) : PAINEL_PADRAO.cor, banner });
    return responder(interaction, telaPainelResgate("Painel atualizado."));
}

function telaCanal(id, titulo, descricao, voltar) {
    return res.main(
        txt(`-# Painel > Sistema de Keys > ${titulo}`),
        sep,
        txt(descricao),
        { type: 1, components: [{ type: 8, custom_id: id, placeholder: "Pesquise e selecione um canal de texto", channel_types: [0, 5], min_values: 1, max_values: 1 }] },
        voltarLinha(voltar),
    ).with({ flags: [64] });
}

async function enviarPainel(interaction, client, canalId) {
    const canal = await client.channels.fetch(canalId).catch(() => null);
    if (!canal || !canal.isTextBased?.() || !canal.guild) return erro(interaction, "Canal invalido.");
    const perms = canal.permissionsFor(canal.guild.members.me);
    if (!perms || !perms.has(["ViewChannel", "SendMessages"])) return erro(interaction, `Eu nao tenho permissao para ver e enviar mensagens em ${canal}.`);
    try {
        await canal.send(montarPainelResgate());
    } catch (e) {
        return erro(interaction, `Nao consegui enviar o painel: ${e.message}`);
    }
    return responder(interaction, telaPainelResgate(`Painel enviado em ${canal}.`));
}

// ───────────────────────────── resgate ─────────────────────────────
const emResgate = new Set();

function modalResgatar() {
    return new ModalBuilder().setCustomId(`${P}m_resgatar`).setTitle("Resgatar Key").addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("codigo").setLabel("Digite a sua key").setPlaceholder("OPEN-XXXXX-XXXXX-XXXXX-XXXXX").setStyle(TextInputStyle.Short).setRequired(true).setMinLength(3).setMaxLength(60)),
    );
}

const msgSimples = (emoji, texto) => ({ content: `${E(emoji)} | ${texto}`.trim(), embeds: [], components: [], flags: EFEMERA });

async function resgatar(interaction, client) {
    await interaction.deferReply({ flags: EFEMERA }).catch(() => {});
    const resp = (dados) => interaction.editReply(dados).catch(() => {});
    if (!interaction.guild) return resp(msgSimples("negative", "Use o resgate dentro de um servidor."));

    const codigo = limparCodigo(interaction.fields.getTextInputValue("codigo"));
    const userId = interaction.user.id;
    if (emResgate.has(userId)) return resp(msgSimples("negative", "Aguarde, seu resgate anterior ainda esta sendo processado."));
    emResgate.add(userId);

    let k = null, consumiu = false, itensEntregues = [], origemCad = null;
    try {
        k = codigo ? keysDb.get(codigo) : null;
        if (!k) return resp(msgSimples("negative", "Key **invalida** ou inexistente. Confira o codigo e tente novamente."));
        if (k.ativa === false) return resp(msgSimples("negative", "Essa key foi **desativada**."));
        if ((k.usos || []).some((u) => u.userId === userId)) return resp(msgSimples("negative", "Voce **ja resgatou** essa key."));
        if (usosRestantes(k) <= 0) return resp(msgSimples("negative", "Essa key **ja foi esgotada**."));

        const rec = k.recompensa;
        let cargo = null, membro = null;
        if (rec.tipo === "cargo") {
            membro = await interaction.guild.members.fetch(userId).catch(() => null);
            cargo = await interaction.guild.roles.fetch(rec.cargoId).catch(() => null);
            if (!membro) return resp(msgSimples("negative", "Nao consegui encontrar voce no servidor."));
            if (!cargo) return resp(msgSimples("negative", "O cargo dessa key nao existe mais. Avise a equipe."));
            if (membro.roles.cache.has(cargo.id)) return resp(msgSimples("negative", `Voce ja possui o cargo **${cargo.name}**. A key **nao** foi consumida.`));
            if (!cargo.editable) return resp(msgSimples("negative", "Nao consigo entregar esse cargo (ele esta acima do meu cargo ou e gerenciado). Avise a equipe. A key **nao** foi consumida."));
        } else if (rec.origem === "manual") {
            // reserva sincrona (sem await entre checar e retirar) para nao entregar o mesmo item duas vezes
            itensEntregues = k.recompensa.itens.splice(0, rec.porResgate);
        } else {
            const campos = produtos.get(`${rec.produto}.Campos`);
            const campo = Array.isArray(campos) ? campos.find((c) => c.Nome === rec.campo) : null;
            if (!campo) return resp(msgSimples("negative", "O produto dessa key nao existe mais. Avise a equipe. A key **nao** foi consumida."));
            const retirados = retirarItens(campo, rec.porResgate);
            if (!retirados) return resp(msgSimples("negative", "Estamos **sem estoque** desse produto no momento. Tente mais tarde, a key **nao** foi consumida."));
            produtos.set(`${rec.produto}.Campos`, campos);
            itensEntregues = retirados;
            origemCad = { produto: rec.produto, campo: rec.campo };
        }

        // consome o uso
        k.usos = [...(k.usos || []), { userId, em: Date.now() }];
        keysDb.set(k.codigo, k);
        consumiu = true;

        if (rec.tipo === "cargo") {
            await membro.roles.add(cargo, `Key resgatada: ${k.nome}`);
        }
        if (origemCad) {
            try { require("./SenderMessagesOrUpdates").UpdateMessageProduto(client, origemCad.produto); } catch { /* opcional */ }
        }
    } catch (e) {
        console.error("[Keys] erro no resgate:", e);
        if (k && consumiu) reverter(k, userId, itensEntregues, origemCad);
        return resp(msgSimples("negative", "Ocorreu um erro ao resgatar. Nada foi consumido, tente novamente ou avise a equipe."));
    } finally {
        emResgate.delete(userId);
    }

    // a partir daqui o resgate esta concluido
    const rec = k.recompensa;
    const recompensaTxt = nomeRecompensa(k, interaction.guild);
    const base = { guild: interaction.guild, user: interaction.user, key: k, recompensaTxt, client };

    if (rec.tipo === "cargo") {
        await resp({ content: null, flags: FLAG_V2 | EFEMERA, components: [new ContainerBuilder({ components: [txt(`## ${E("sucesso", "checker")} Key resgatada!`), sep, txt(`Voce recebeu o cargo <@&${rec.cargoId}>.\n-# Key: ${sanitizarMd(k.nome)}`)] }).setAccentColor(0x57f287)] });
        enviarEvento(base).catch((e) => console.error("[Keys] evento:", e.message));
        return;
    }

    const entregaId = crypto.randomBytes(6).toString("hex");
    entregasDb.set(entregaId, { userId, codigo: k.codigo, nome: k.nome, itens: itensEntregues, em: Date.now() });
    const dm = await entregarNaDM({ ...base, entregaId, itens: itensEntregues });
    if (dm) {
        await resp({ content: null, flags: FLAG_V2 | EFEMERA, components: [new ContainerBuilder({ components: [txt(`## ${E("sucesso", "checker")} Key resgatada!`), sep, txt(`${E("_mail_emoji")} Enviei o seu produto na **DM**. Confira suas mensagens privadas.\n-# Key: ${sanitizarMd(k.nome)}`)] }).setAccentColor(0x57f287)] });
    } else {
        // DM fechada: nunca deixa o membro sem o produto
        const corpo = itensEntregues.join("\n");
        const usarArquivo = corpo.length > 1500;
        await resp({
            content: null, flags: FLAG_V2 | EFEMERA,
            files: usarArquivo ? [new AttachmentBuilder(Buffer.from(corpo, "utf-8"), { name: "produto.txt" })] : [],
            components: [new ContainerBuilder({ components: [
                txt(`## ${E("sucesso", "checker")} Key resgatada!`), sep,
                txt(`${E("warn_emoji", "alerta")} Sua **DM esta fechada**, entao o produto esta aqui. **Copie agora**, essa mensagem some.\n-# Key: ${sanitizarMd(k.nome)}`),
                ...(usarArquivo ? [{ type: 13, file: { url: "attachment://produto.txt" } }] : [txt(`\`\`\`\n${corpo}\n\`\`\``)]),
            ] }).setAccentColor(0xfee75c)],
        });
    }
    enviarEvento(base).catch((e) => console.error("[Keys] evento:", e.message));
}

function reverter(k, userId, itens, origemCad) {
    try {
        const atual = keysDb.get(k.codigo) || k;
        atual.usos = (atual.usos || []).filter((u) => u.userId !== userId);
        if (atual.recompensa?.origem === "manual" && itens.length) atual.recompensa.itens = [...itens, ...atual.recompensa.itens];
        keysDb.set(atual.codigo, atual);
        if (origemCad && itens.length) {
            const campos = produtos.get(`${origemCad.produto}.Campos`);
            const campo = Array.isArray(campos) ? campos.find((c) => c.Nome === origemCad.campo) : null;
            if (campo && !isInfinito(campo)) { campo.estoque = [...itens, ...(campo.estoque || [])]; produtos.set(`${origemCad.produto}.Campos`, campos); }
        }
    } catch (e) { console.error("[Keys] falha ao reverter:", e.message); }
}

async function entregarNaDM({ guild, user, key, entregaId, itens, client }) {
    const corpo = itens.join("\n");
    const usarAnexo = itens.length > 5 || corpo.length > 1500;
    const comps = [
        txt(`## ${E("entrega", "sucesso")} Key resgatada!`),
        txt(`Ola ${user}, sua key **${sanitizarMd(key.nome)}** foi resgatada em **${guild.name}**.`),
        sep,
        ...(usarAnexo
            ? [txt("**Seu produto foi anexado abaixo:**"), { type: 13, file: { url: "attachment://produto-key.txt" } }]
            : [{ type: 10, id: 7701, content: `**Segue abaixo seus produtos:**\n${corpo}` }]),
        sep,
        linha(btn(`${P}copiar_${entregaId}`, "Copiar produto entregue", 1, "_mail_emoji")),
    ];
    try {
        await user.send({
            content: null, flags: FLAG_V2,
            files: usarAnexo ? [new AttachmentBuilder(Buffer.from(corpo, "utf-8"), { name: "produto-key.txt" })] : [],
            components: [new ContainerBuilder({ components: comps }).setAccentColor(0x7464ff)],
        });
    } catch { return false; }

    // pedido de feedback 1 minuto depois, igual a entrega de vendas
    setTimeout(async () => {
        try {
            const MensagensBot = require("./MensagensBot");
            const canalFb = configuracao.get("ConfigChannels.feedback");
            if (!canalFb || !MensagensBot.ativa("feedback_dm")) return;
            const vars = MensagensBot.varsBase({ guild, user });
            const rowFb = MensagensBot.linhaBotaoLink("feedback_dm", `https://discord.com/channels/${guild.id}/${canalFb}`, vars);
            await user.send(MensagensBot.montar("feedback_dm", vars, { rows: rowFb ? [rowFb] : [] })).catch(() => {});
        } catch { /* feedback e opcional */ }
    }, 60000);
    return true;
}

async function copiarProduto(interaction) {
    const e = entregasDb.get(interaction.customId.slice(`${P}copiar_`.length));
    if (!e || e.userId !== interaction.user.id) return erro(interaction, "Nao encontrei esse produto.");
    const corpo = e.itens.join("\n");
    if (corpo.length > 1900) return interaction.reply({ content: `${E("_mail_emoji")} | Produto anexado:`, files: [new AttachmentBuilder(Buffer.from(corpo, "utf-8"), { name: "produto.txt" })], flags: EFEMERA }).catch(() => {});
    return interaction.reply({ content: corpo || "-", flags: EFEMERA }).catch(() => {});
}

// ───────────────────────────── evento "key resgatada" ─────────────────────────────
const eventoCfg = () => ({
    estilo: ESTILOS[cfg("estilo", "container")] ? cfg("estilo", "container") : "container",
    mensagem: cfg("mensagemEvento", MENSAGEM_PADRAO),
    cor: hexOk(cfg("corEvento", "")) ? hexNorm(cfg("corEvento", "")) : "#7464ff",
    banner: cfg("bannerEvento", ""),
    design: cfg("design", null),
});

function renderMensagem(modelo, { user, key, recompensaTxt, guild }) {
    return String(modelo)
        .replaceAll("{usuario}", `<@${user.id}>`)
        .replaceAll("{usuario_nome}", user.username || "")
        .replaceAll("{key}", sanitizarMd(key.nome))
        .replaceAll("{recompensa}", sanitizarMd(recompensaTxt))
        .replaceAll("{servidor}", guild?.name || "")
        .replaceAll("{emoji}", E("codigo", "checker"));
}

async function montarEvento({ guild, user, key, recompensaTxt }) {
    const c = eventoCfg();
    const mensagem = renderMensagem(c.mensagem, { user, key, recompensaTxt, guild });
    // Personalizado: imagem desenhada no editor visual da dashboard (cai para "container com foto" se falhar)
    if (c.estilo === "personalizado") {
        try {
            const bp = require("./BannerPersonalizado");
            const anexo = await bp.gerarBannerPersonalizado(c.design, {
                nome: user.globalName || user.username, username: user.username,
                avatarURL: user.displayAvatarURL?.({ extension: "png", size: 128 }),
                produto: key.nome, campo: "", quantidade: 1, itemLabel: recompensaTxt, valorFormatado: recompensaTxt,
                servidorNome: guild?.name, bannerURL: c.banner,
            });
            if (anexo) {
                if (!bp.normalizarDesign(c.design).m) return { files: [anexo], allowedMentions: { parse: [] } };
                const comps = [{ type: 12, items: [{ media: { url: `attachment://${anexo.name}` }, spoiler: false }] }, sep, txt(mensagem.slice(0, 3000))];
                return { components: [new ContainerBuilder({ components: comps }).setAccentColor(hexInt(c.cor))], flags: FLAG_V2, files: [anexo], allowedMentions: { parse: [] } };
            }
        } catch (e) { console.error("[Keys] Evento personalizado falhou:", e.message); }
        c.estilo = "container_foto";
    }
    const comFoto = ["embed_foto", "container_foto", "so_foto"].includes(c.estilo);
    let img = null;
    if (comFoto) {
        img = await gerarImagemKey({
            fundoURL: c.banner, avatarURL: user.displayAvatarURL?.({ extension: "png", size: 128 }),
            usuario: user.globalName || user.username, recompensa: recompensaTxt, servidor: guild?.name, cor: c.cor,
        });
    }
    if (c.estilo === "so_foto" && img) return { files: [img] };

    const files = img ? [img] : [];
    const imgUrl = img ? `attachment://${NOME_ARQUIVO}` : null;
    if (c.estilo === "embed" || c.estilo === "embed_foto") {
        const embed = new EmbedBuilder().setColor(hexInt(c.cor)).setAuthor({ name: "Key Resgatada" }).setDescription(mensagem.slice(0, 4000))
            .addFields({ name: "Key", value: `\`${sanitizarMd(key.nome)}\``, inline: true }, { name: "Recompensa", value: `\`${sanitizarMd(recompensaTxt).slice(0, 200)}\``, inline: true })
            .setFooter({ text: guild?.name || "Keys" }).setTimestamp();
        const av = user.displayAvatarURL?.({ extension: "png", size: 128 });
        if (av) embed.setThumbnail(av);
        if (imgUrl) embed.setImage(imgUrl);
        return { embeds: [embed], files };
    }
    const comps = [];
    if (imgUrl) comps.push({ type: 12, items: [{ media: { url: imgUrl }, spoiler: false }] }, sep);
    comps.push(txt(`## ${E("checker", "sucesso")} Key Resgatada`), txt(mensagem.slice(0, 3000)), sep,
        txt(`**Key**\n\`${sanitizarMd(key.nome)}\`\n**Recompensa**\n\`${sanitizarMd(recompensaTxt).slice(0, 300)}\``));
    return { components: [new ContainerBuilder({ components: comps }).setAccentColor(hexInt(c.cor))], flags: FLAG_V2, files, allowedMentions: { parse: [] } };
}

async function enviarEvento({ guild, user, key, recompensaTxt, client }) {
    const canalId = cfg("canalEventos", null);
    if (!canalId) return;
    const canal = await client.channels.fetch(canalId).catch(() => null);
    if (!canal || !canal.isTextBased?.()) return;
    const payload = await montarEvento({ guild, user, key, recompensaTxt });
    if (!payload.allowedMentions) payload.allowedMentions = { parse: [] };
    await canal.send(payload);
}

// ───────────────────────────── personalizar: Mensagem de Key ─────────────────────────────
function telaMensagemKey(aviso) {
    const c = eventoCfg();
    return res.main(
        txt("-# Painel > Personalizar > Mensagem de Key"),
        sep,
        txt(`${aviso ? `${E("checker")} ${aviso}\n\n` : ""}${E("_pincel_emoji")} **Mensagem de Key Resgatada**\n-# Escolha como o aviso "usuario resgatou uma key" aparece no canal de eventos e personalize o texto.`),
        sep,
        txt(`**Estilo atual:** ${E("checker")} ${ESTILOS[c.estilo].nome}${c.estilo === "so_foto" ? "\n-# Neste estilo so a imagem e enviada, a mensagem nao aparece." : ""}\n**Cor:** \`${c.cor}\`\n**Fundo da imagem:** \`${c.banner ? cortar(c.banner, 60) : "Gerado automaticamente"}\`\n**Mensagem atual:**\n\`\`\`${sanitizarMd(c.mensagem)}\`\`\``),
        sep,
        txt("-# Variaveis: {usuario} {usuario_nome} {key} {recompensa} {servidor} {emoji}\n-# O codigo da key nunca aparece na mensagem publica."),
        { type: 1, components: [{ type: 3, custom_id: `${P}msg_estilo`, placeholder: "Escolher estilo da mensagem", options: Object.entries(ESTILOS).map(([v, e]) => ({ label: e.nome, description: e.descricao, value: v, default: c.estilo === v, emoji: emojiObj(v.includes("foto") ? "photo_emoji" : "_text_emoji", "images") })) }] },
        linha(btn(`${P}msg_edit`, "Editar Mensagem", 1, "_lapis_emoji"), btn(`${P}msg_prev`, "Visualizar", 2, "visivel", "lupa"), btn(`${P}msg_reset`, "Restaurar padrao", 2, "_clean_emoji", "limpar")),
        voltarLinha(`${P}msg_voltar`),
    ).with({ flags: [64] });
}

function modalMensagem() {
    const c = eventoCfg();
    const campo = (id, label, estilo, max, valor, obrig) => {
        const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(estilo).setRequired(obrig).setMaxLength(max);
        if (valor) t.setValue(String(valor).slice(0, max));
        return new ActionRowBuilder().addComponents(t);
    };
    return new ModalBuilder().setCustomId(`${P}m_msg`).setTitle("Mensagem de Key Resgatada").addComponents(
        campo("mensagem", "Mensagem (use as variaveis do painel)", TextInputStyle.Paragraph, 800, c.mensagem, true),
        campo("cor", "Cor (hex, ex: #7464ff)", TextInputStyle.Short, 7, c.cor, false),
        campo("banner", "Fundo da imagem (URL, opcional)", TextInputStyle.Short, 500, c.banner, false),
    );
}

async function salvarMensagem(interaction) {
    const f = (id) => interaction.fields.getTextInputValue(id).trim();
    const cor = f("cor"), banner = f("banner"), mensagem = f("mensagem");
    if (!mensagem) return erro(interaction, "A mensagem nao pode ficar vazia.");
    if (cor && !hexOk(cor)) return erro(interaction, "Cor invalida. Use o formato #RRGGBB.");
    if (banner && !urlOk(banner)) return erro(interaction, "O fundo precisa ser uma URL http(s) valida.");
    cfgDb.set("mensagemEvento", mensagem);
    cfgDb.set("corEvento", cor ? hexNorm(cor) : "");
    cfgDb.set("bannerEvento", banner);
    return responder(interaction, telaMensagemKey("Mensagem atualizada."));
}

async function visualizarMensagem(interaction) {
    await interaction.deferReply({ flags: EFEMERA }).catch(() => {});
    const exemplo = { nome: "VIP 30 dias", recompensa: {} };
    const payload = await montarEvento({ guild: interaction.guild, user: interaction.user, key: exemplo, recompensaTxt: "Cargo VIP" });
    payload.allowedMentions = { parse: [] };
    payload.flags = (payload.flags || 0) | EFEMERA;
    await interaction.editReply(payload).catch(() => interaction.followUp({ content: `${E("negative")} | Nao consegui gerar a previa.`, flags: EFEMERA }).catch(() => {}));
}

// ───────────────────────────── roteador ─────────────────────────────
async function Tratar(interaction, client) {
    const cid = interaction.customId;
    const ehMenuKeys = interaction.isStringSelectMenu?.() && cid === "gerenciar_produtos_menu" && interaction.values?.[0] === "sistemakeys";
    if (!ehMenuKeys && (typeof cid !== "string" || !cid.startsWith(P))) return false;

    try {
        // ── publicos (qualquer membro)
        if (cid === `${P}resgatar`) { await interaction.showModal(modalResgatar()); return true; }
        if (cid === `${P}m_resgatar`) { await resgatar(interaction, client); return true; }
        if (cid.startsWith(`${P}copiar_`)) { await copiarProduto(interaction); return true; }

        // ── administrativo
        if (!(await ehDono(interaction, client))) { await erro(interaction, "Voce nao possui permissao para usar isso."); return true; }
        const id = (prefixo) => cid.slice(`${P}${prefixo}_`.length);
        const d = () => rascunho(interaction.user.id);
        const semRascunho = () => erro(interaction, "Essa criacao expirou. Comece novamente em Criar Key.");

        if (ehMenuKeys || cid === `${P}painel` || cid === `${P}cancelar`) {
            if (cid === `${P}cancelar`) rascunhos.delete(interaction.user.id);
            await abrirPainel(interaction); return true;
        }

        if (interaction.isButton()) {
            if (cid === `${P}criar`) return await interaction.showModal(modalCriar()), true;
            if (cid.startsWith(`${P}listar_`)) return await responder(interaction, telaLista(parseInt(id("listar"), 10) || 0)), true;
            if (cid === `${P}export`) return await exportar(interaction), true;
            if (cid === `${P}rp`) return await responder(interaction, telaPainelResgate()), true;
            if (cid === `${P}rp_edit`) return await interaction.showModal(modalPainel()), true;
            if (cid === `${P}rp_prev`) { await interaction.reply({ ...montarPainelResgate(), flags: FLAG_V2 | EFEMERA }); return true; }
            if (cid === `${P}rp_reset`) { cfgDb.delete("painel"); return await responder(interaction, telaPainelResgate("Painel restaurado ao padrao.")), true; }
            if (cid === `${P}rp_enviar`) return await responder(interaction, telaCanal(`${P}sel_canalpainel`, "Painel de Resgate > Enviar", `${E("_send_emoji")} **Em qual canal enviar o painel?**\n-# O painel fica fixo no canal e funciona para sempre.`, `${P}rp`)), true;
            if (cid === `${P}ev_canal`) return await responder(interaction, telaCanal(`${P}sel_evcanal`, "Canal de Eventos", `${E("_notify_emoji", "sino")} **Canal de Eventos de Resgate**\n-# Toda vez que alguem resgatar uma key, o aviso e enviado nesse canal.\n-# Atual: ${cfg("canalEventos", null) ? `<#${cfg("canalEventos", null)}>` : "nao definido"}`, `${P}painel`)), true;
            if (cid === `${P}msg_abrir`) return await responder(interaction, telaMensagemKey()), true;
            if (cid === `${P}msg_voltar`) { const { PaginaPersonalizar } = require("./MensagensBot.js"); return await PaginaPersonalizar(interaction, "auto"), true; }
            if (cid === `${P}msg_edit`) return await interaction.showModal(modalMensagem()), true;
            if (cid === `${P}msg_prev`) return await visualizarMensagem(interaction), true;
            if (cid === `${P}msg_reset`) { ["estilo", "mensagemEvento", "corEvento", "bannerEvento"].forEach((k) => cfgDb.delete(k)); return await responder(interaction, telaMensagemKey("Restaurado ao padrao.")), true; }

            // fluxo de recompensa
            if (cid === `${P}voltar_tipo`) { const x = d(); return await (x ? responder(interaction, telaTipo(x)) : semRascunho()), true; }
            if (cid === `${P}voltar_origem`) { const x = d(); return await (x ? responder(interaction, telaOrigem()) : semRascunho()), true; }
            if (cid === `${P}t_cargo`) { const x = d(); if (!x) return await semRascunho(), true; x.tipo = "cargo"; return await responder(interaction, telaCargo()), true; }
            if (cid === `${P}t_prod`) { const x = d(); if (!x) return await semRascunho(), true; x.tipo = "produto"; return await responder(interaction, telaOrigem()), true; }
            if (cid === `${P}o_manual`) { const x = d(); if (!x) return await semRascunho(), true; x.origem = "manual"; return await interaction.showModal(modalManual()), true; }
            if (cid === `${P}o_cad`) { const x = d(); if (!x) return await semRascunho(), true; x.origem = "cadastrado"; return await responder(interaction, telaProdutos(0)), true; }
            if (cid.startsWith(`${P}pgprod_`)) return await responder(interaction, telaProdutos(parseInt(id("pgprod"), 10) || 0)), true;

            // detalhe da key
            if (cid.startsWith(`${P}ver_`)) { const k = keysDb.get(id("ver")); return await (k ? responder(interaction, telaKey(k, interaction.guild)) : erro(interaction, "Key nao encontrada.")), true; }
            const k = keysDb.get(cid.split("_").slice(2).join("_"));
            if (cid.startsWith(`${P}tog_`) || cid.startsWith(`${P}del_`) || cid.startsWith(`${P}delok_`) || cid.startsWith(`${P}edn_`) || cid.startsWith(`${P}rec_`) || cid.startsWith(`${P}est_`)) {
                if (!k) return await erro(interaction, "Key nao encontrada."), true;
                if (cid.startsWith(`${P}tog_`)) { k.ativa = k.ativa === false; keysDb.set(k.codigo, k); return await responder(interaction, telaKey(k, interaction.guild, k.ativa ? "Key ativada." : "Key desativada.")), true; }
                if (cid.startsWith(`${P}delok_`)) { keysDb.delete(k.codigo); return await responder(interaction, telaLista(0)), true; }
                if (cid.startsWith(`${P}del_`)) return await responder(interaction, telaExcluir(k)), true;
                if (cid.startsWith(`${P}edn_`)) {
                    return await interaction.showModal(new ModalBuilder().setCustomId(`${P}m_edn_${k.codigo}`).setTitle("Editar Key").addComponents(
                        inputModal("nome", "Nome da key", "Nome", TextInputStyle.Short, 60, k.nome),
                        inputModal("usos", "Usos maximos", "Ex: 1", TextInputStyle.Short, 5, k.usosMax),
                    )), true;
                }
                if (cid.startsWith(`${P}rec_`)) {
                    const x = rascunho(interaction.user.id, true);
                    Object.keys(x).forEach((q) => { if (q !== "ts") delete x[q]; });
                    Object.assign(x, { editando: k.codigo, nome: k.nome, qtd: 1, usosMax: k.usosMax });
                    return await responder(interaction, telaTipo(x)), true;
                }
                if (cid.startsWith(`${P}est_`)) return await interaction.showModal(new ModalBuilder().setCustomId(`${P}m_est_${k.codigo}`).setTitle("Adicionar estoque").addComponents(inputModal("itens", "Novos itens (um por linha)", "item1\nitem2", TextInputStyle.Paragraph, 4000))), true;
            }
            return true;
        }

        if (interaction.isRoleSelectMenu?.() && cid === `${P}sel_cargo`) {
            const x = d(); if (!x) return await semRascunho(), true;
            const cargo = interaction.roles?.first?.() || interaction.guild.roles.cache.get(interaction.values[0]);
            if (!cargo) return await erro(interaction, "Cargo nao encontrado."), true;
            if (cargo.id === interaction.guild.id) return await erro(interaction, "O cargo @everyone nao pode ser entregue."), true;
            if (cargo.managed) return await erro(interaction, "Esse cargo e gerenciado por uma integracao e nao pode ser entregue."), true;
            if (!cargo.editable) return await erro(interaction, `Meu cargo precisa estar acima de ${cargo}. Ajuste a hierarquia e tente de novo.`), true;
            x.tipo = "cargo"; x.cargoId = cargo.id;
            return await finalizar(interaction, x), true;
        }

        if (interaction.isChannelSelectMenu?.()) {
            const canalId = interaction.values[0];
            if (cid === `${P}sel_evcanal`) { cfgDb.set("canalEventos", canalId); return await responder(interaction, telaPrincipal()), true; }
            if (cid === `${P}sel_canalpainel`) return await enviarPainel(interaction, client, canalId), true;
            return true;
        }

        if (interaction.isStringSelectMenu()) {
            if (cid === `${P}sel_key`) { const k = keysDb.get(interaction.values[0]); return await (k ? responder(interaction, telaKey(k, interaction.guild)) : erro(interaction, "Key nao encontrada.")), true; }
            if (cid === `${P}msg_estilo`) { if (ESTILOS[interaction.values[0]]) cfgDb.set("estilo", interaction.values[0]); return await responder(interaction, telaMensagemKey()), true; }
            if (cid === `${P}sel_prod`) {
                const x = d(); if (!x) return await semRascunho(), true;
                const campos = produtos.get(`${interaction.values[0]}.Campos`);
                if (!Array.isArray(campos) || !campos.length) return await erro(interaction, "Produto sem campos cadastrados."), true;
                x.produto = interaction.values[0];
                return await responder(interaction, telaCampos(x.produto)), true;
            }
            if (cid === `${P}sel_campo`) {
                const x = d(); if (!x || !x.produto) return await semRascunho(), true;
                const campo = (produtos.get(`${x.produto}.Campos`) || [])[parseInt(interaction.values[0], 10)];
                if (!campo) return await erro(interaction, "Campo nao encontrado."), true;
                x.campo = campo.Nome;
                return await interaction.showModal(modalQtdCad()), true;
            }
            return true;
        }

        if (interaction.isModalSubmit()) {
            if (cid === `${P}m_criar`) return await aoCriar(interaction), true;
            if (cid === `${P}m_rp`) return await salvarPainel(interaction), true;
            if (cid === `${P}m_msg`) return await salvarMensagem(interaction), true;
            if (cid === `${P}m_manual`) {
                const x = d(); if (!x) return await semRascunho(), true;
                const itens = interaction.fields.getTextInputValue("itens").split("\n").map((s) => s.trim()).filter(Boolean);
                const por = parseInt(interaction.fields.getTextInputValue("por"), 10);
                if (!itens.length) return await erro(interaction, "Informe pelo menos um item."), true;
                if (!Number.isInteger(por) || por < 1 || por > 100) return await erro(interaction, "Itens por resgate invalido (1 a 100)."), true;
                x.itens = itens; x.por = por;
                return await finalizar(interaction, x), true;
            }
            if (cid === `${P}m_qtd`) {
                const x = d(); if (!x || !x.produto || !x.campo) return await semRascunho(), true;
                const por = parseInt(interaction.fields.getTextInputValue("por"), 10);
                if (!Number.isInteger(por) || por < 1 || por > 100) return await erro(interaction, "Itens por resgate invalido (1 a 100)."), true;
                x.por = por;
                return await finalizar(interaction, x), true;
            }
            if (cid.startsWith(`${P}m_edn_`)) {
                const k = keysDb.get(id("m_edn"));
                if (!k) return await erro(interaction, "Key nao encontrada."), true;
                const nome = interaction.fields.getTextInputValue("nome").trim();
                const usos = parseInt(interaction.fields.getTextInputValue("usos"), 10);
                if (!nome) return await erro(interaction, "Informe o nome."), true;
                if (!Number.isInteger(usos) || usos < 1 || usos > 10000) return await erro(interaction, "Usos invalido (1 a 10000)."), true;
                if (usos < (k.usos || []).length) return await erro(interaction, `A key ja foi resgatada ${(k.usos || []).length} vez(es); use um valor maior ou igual.`), true;
                k.nome = nome; k.usosMax = usos; keysDb.set(k.codigo, k);
                return await responder(interaction, telaKey(k, interaction.guild, "Key atualizada.")), true;
            }
            if (cid.startsWith(`${P}m_est_`)) {
                const k = keysDb.get(id("m_est"));
                if (!k || k.recompensa?.origem !== "manual") return await erro(interaction, "Key nao encontrada ou sem estoque proprio."), true;
                const novos = interaction.fields.getTextInputValue("itens").split("\n").map((s) => s.trim()).filter(Boolean);
                if (!novos.length) return await erro(interaction, "Informe pelo menos um item."), true;
                k.recompensa.itens = [...k.recompensa.itens, ...novos]; keysDb.set(k.codigo, k);
                return await responder(interaction, telaKey(k, interaction.guild, `${novos.length} item(ns) adicionado(s).`)), true;
            }
        }
    } catch (e) {
        console.error("[Keys] Erro:", e);
        erro(interaction, "Ocorreu um erro no Sistema de Keys.");
    }
    return true;
}

module.exports = { Tratar, abrirPainel, keysDb, cfgDb, gerarCodigo, montarPainelResgate };
