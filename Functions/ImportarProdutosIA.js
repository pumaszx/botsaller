// Importar produtos com IA: o dono envia prints (ou cola texto) do catalogo de outro bot,
// a IA le, o bot mostra um PREVIEW e so cria os produtos depois de confirmar. Estoque fica vazio.
const { ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { produtos, EmojisHelper: Emojis } = require("../DataBaseJson");
const { res } = require("../res");
const { getPermissions } = require("./PermissionsCache.js");
const IA = require("./IAProvider");
const L = require("../Lib/ImportadorProdutos");

const sessoes = new Map();   // userId -> { produtos, avisos, ts }
const coletores = new Map(); // userId -> MessageCollector ativo
const TTL_SESSAO = 30 * 60 * 1000;
const TEMPO_ENVIO = 2 * 60 * 1000;

const emo = (key, fallbackId) => {
    const m = key ? String(Emojis.get(key) || "").match(/\d+/) : null;
    const id = m ? m[0] : fallbackId;
    return id ? { id, name: "icon" } : undefined;
};
const E = (k) => Emojis.get(k) || "";
const cortar = (s, n) => (String(s).length > n ? String(s).slice(0, n - 3) + "..." : String(s));
const btn = (style, label, custom_id, emojiId, extra = {}) => ({ type: 2, style, label, custom_id, emoji: emo(null, emojiId), ...extra });
const TITULO = "-# Painel > Sistema de Vendas > Importar com IA";

function rowVoltar() {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("painelconfigvendas").setLabel("Voltar").setEmoji(eAuto("_back_emoji")).setStyle(2)
    );
}
function tela(...itens) {
    return res.main({ type: 10, content: TITULO }, { type: 14 }, ...itens).with({ components: [rowVoltar()], flags: [64] });
}
const texto = (content) => ({ type: 10, content });
const sep = { type: 14 };

function botoesEntrada(extra = []) {
    return { type: 1, components: [
        btn(1, "Enviar imagens", "impia_img", "1178347788501794836"),
        btn(2, "Colar texto", "impia_txt", "1178079212700188692"),
        ...extra
    ] };
}

function telaInicio() {
    return tela(
        texto(`**Importar produtos com IA**\n> Migrando de outro bot? Envie **prints** da loja dele (a mensagem de venda ou o menu de produtos) ou **cole o texto** da lista. A IA le nomes e precos e monta os produtos.\n> Voce **revisa antes** de criar e depois so precisa configurar o estoque.`),
        sep,
        botoesEntrada()
    );
}
function telaAguardando() {
    return tela(
        texto(`**Envie as imagens agora**\n> Mande **uma mensagem neste canal** com ate **${IA.PROVEDORES[IA.provedorAtual()].maxImagens} imagens** nos proximos 2 minutos. Eu apago a sua mensagem depois de ler.`),
        sep,
        { type: 1, components: [btn(4, "Cancelar", "impia_cancel", "1178076767567757312")] }
    );
}
function telaProcessando(msg) {
    return tela(texto(`**Analisando...**\n> ${msg}\n> Isso pode levar ate 1 minuto.`));
}
function telaErro(msg) {
    return tela(texto(`${E("negative")} **Nao consegui concluir**\n> ${cortar(msg, 600)}`), sep, botoesEntrada());
}

function existentes() {
    const nomesProd = new Set();
    const nomesCampo = new Set();
    let todos = [];
    try { todos = produtos.all(); } catch { todos = []; }
    for (const p of todos) {
        nomesProd.add(String(p.ID).toLowerCase());
        for (const c of p?.data?.Campos || []) nomesCampo.add(String(c.Nome).toLowerCase());
    }
    return { produtos: nomesProd, campos: nomesCampo };
}

function telaPreview(sessao) {
    const plano = L.planejar(sessao.produtos, existentes());
    const totalCampos = plano.criar.reduce((a, p) => a + p.campos.length, 0);
    const notas = [...sessao.avisos];
    if (plano.ignorados.length) notas.push(`Ja existem e serao ignorados: ${plano.ignorados.slice(0, 6).join(", ")}${plano.ignorados.length > 6 ? "..." : ""}.`);
    if (plano.renomeados.length) notas.push(`${plano.renomeados.length} campo(s) tinham nome ja usado em outro produto e serao renomeados (o bot exige nome de campo unico).`);
    const blocoNotas = notas.length ? `\n${cortar(notas.map((n) => `> ${n}`).join("\n"), 700)}` : "";
    return tela(
        texto(`**Revise antes de criar**\n> Encontrei **${plano.criar.length}** produto(s) e **${totalCampos}** campo(s). **Confira os precos**: a IA pode errar numeros em print ruim. O estoque fica vazio.${blocoNotas}`),
        sep,
        texto(L.textoPreview(plano.criar)),
        sep,
        { type: 1, components: [
            btn(3, "Confirmar importacao", "impia_ok", "1178076508150059019", { disabled: plano.criar.length === 0 }),
            btn(2, "Adicionar imagens", "impia_img", "1178347788501794836"),
            btn(2, "Colar texto", "impia_txt", "1178079212700188692"),
            btn(4, "Cancelar", "impia_cancel", "1178076767567757312")
        ] }
    );
}

function telaResultado(plano) {
    const totalCampos = plano.criar.reduce((a, p) => a + p.campos.length, 0);
    const linhas = [`${E("checker")} **Importacao concluida**`, `> **${plano.criar.length}** produto(s) e **${totalCampos}** campo(s) criados.`];
    if (plano.ignorados.length) linhas.push(`> Ignorados (ja existiam): ${plano.ignorados.slice(0, 6).join(", ")}${plano.ignorados.length > 6 ? "..." : ""}`);
    linhas.push(`> Proximo passo: abra um produto > Gerenciar Campos > Estoque e adicione o estoque. Depois use **Publicar mensagem**.`);
    const itens = [texto(cortar(linhas.join("\n"), 1500))];
    if (plano.criar.length) {
        itens.push(sep, { type: 1, components: [{
            type: 3,
            custom_id: "configproduto_page",
            placeholder: "Abrir um produto para configurar o estoque",
            options: plano.criar.slice(0, 25).map((p) => ({ label: cortar(p.nome, 100), value: p.nome, description: `${p.campos.length} campo(s)` }))
        }] });
    }
    return tela(...itens);
}

// ---------- leitura pela IA ----------
async function baixarImagens(anexos) {
    const prov = IA.PROVEDORES[IA.provedorAtual()];
    const imagens = [];
    const avisos = [];
    for (const a of anexos) {
        if (imagens.length >= prov.maxImagens) { avisos.push(`Li so as ${prov.maxImagens} primeiras imagens.`); break; }
        const tipo = String(a.contentType || "").split(";")[0].toLowerCase();
        if (!/^image\/(png|jpe?g|webp|gif)$/.test(tipo)) continue;
        if (a.size > prov.maxBytesImagem) { avisos.push(`A imagem ${cortar(a.name || "imagem", 40)} passa de ${Math.floor(prov.maxBytesImagem / 1048576)}MB e foi ignorada.`); continue; }
        const buf = await IA.baixar(a.url, prov.maxBytesImagem);
        imagens.push(`data:${tipo};base64,${buf.toString("base64")}`);
    }
    return { imagens, avisos };
}

async function lerCatalogo({ imagens = [], textoColado = "" }) {
    if (!IA.temKeyAtual()) throw new Error("A IA do bot ainda nao tem API key configurada. Configure a chave no painel da IA e tente de novo.");
    const instrucao = textoColado
        ? `Texto copiado da loja do outro bot:\n"""\n${textoColado}\n"""\nExtraia o catalogo.`
        : `Extraia o catalogo destas ${imagens.length} imagem(ns). Atencao: as imagens podem ser a mensagem de venda e o menu aberto do MESMO produto. As opcoes do menu sao campos de um unico produto, nao produtos diferentes.`;
    const content = imagens.length
        ? [{ type: "text", text: instrucao }, ...imagens.map((u) => ({ type: "image_url", image_url: { url: u } }))]
        : instrucao;
    let completion;
    try {
        completion = await IA.chat({
            messages: [{ role: "system", content: L.PROMPT_SISTEMA }, { role: "user", content }],
            maxTokens: 4000, temperature: 0.1, timeout: 120000, visao: imagens.length > 0
        });
    } catch (e) {
        if (e.keyInvalida) throw new Error("A API key da IA foi recusada. Atualize a chave no painel da IA.");
        if (e.limite) throw new Error("O limite de uso da IA foi atingido. Tente novamente em alguns minutos.");
        throw new Error(`Falha ao consultar a IA: ${cortar(e.message, 200)}`);
    }
    const json = L.extrairJson(completion?.choices?.[0]?.message?.content);
    if (!json) throw new Error("A IA nao devolveu um catalogo valido. Tente um print mais nitido ou cole o texto.");
    const r = L.normalizar(json);
    if (!r.produtos.length) throw new Error("Nao encontrei produtos com nome e preco legiveis. Tente um print mais nitido ou cole o texto.");
    return r;
}

function guardarNaSessao(uid, resultado, avisosExtras = []) {
    const atual = sessoes.get(uid) || { produtos: [], avisos: [], ts: Date.now() };
    atual.produtos = L.mesclar(atual.produtos, resultado.produtos);
    atual.avisos = [...new Set([...atual.avisos, ...resultado.avisos, ...avisosExtras])].slice(-5);
    atual.ts = Date.now();
    sessoes.set(uid, atual);
    return atual;
}

function limparSessoesVelhas() {
    const agora = Date.now();
    for (const [k, v] of sessoes) if (agora - v.ts > TTL_SESSAO) sessoes.delete(k);
}

function encerrarColetor(uid) {
    const c = coletores.get(uid);
    if (c) { coletores.delete(uid); try { c.stop("cancel"); } catch {} }
}

// ---------- acoes ----------
async function pedirImagens(interaction, client) {
    const uid = interaction.user.id;
    encerrarColetor(uid);
    const canal = interaction.channel || (await client.channels.fetch(interaction.channelId).catch(() => null));
    if (!canal?.createMessageCollector) return interaction.update(telaErro("Nao consegui ouvir este canal. Use o painel em um canal do servidor ou cole o texto."));
    await interaction.update(telaAguardando());

    const filtro = (m) => m.author.id === uid && [...m.attachments.values()].some((a) => /^image\//i.test(a.contentType || ""));
    const col = canal.createMessageCollector({ filter: filtro, time: TEMPO_ENVIO, max: 1 });
    coletores.set(uid, col);

    col.on("collect", async (m) => {
        try {
            const anexos = [...m.attachments.values()];
            await interaction.editReply(telaProcessando(`Lendo ${Math.min(anexos.length, 5)} imagem(ns)...`)).catch(() => {});
            const { imagens, avisos } = await baixarImagens(anexos);
            await m.delete().catch(() => {}); // imagens ja estao em memoria
            if (!imagens.length) throw new Error("Nenhuma imagem valida (use png, jpg, webp ou gif de ate o limite de tamanho).");
            const r = await lerCatalogo({ imagens });
            await interaction.editReply(telaPreview(guardarNaSessao(uid, r, avisos))).catch(() => {});
        } catch (e) {
            await interaction.editReply(telaErro(e.message)).catch(() => {});
        }
    });
    col.on("end", async (_c, motivo) => {
        if (coletores.get(uid) === col) coletores.delete(uid);
        if (motivo === "time") await interaction.editReply(telaErro("O tempo para enviar as imagens acabou. Clique em Enviar imagens para tentar de novo.")).catch(() => {});
    });
}

async function abrirModalTexto(interaction) {
    const modal = new ModalBuilder().setCustomId("impia_modal_txt").setTitle("Colar lista de produtos");
    const input = new TextInputBuilder().setCustomId("impia_texto").setLabel("Nome e preco dos produtos").setStyle(TextInputStyle.Paragraph)
        .setPlaceholder("Cole aqui o texto copiado da loja do outro bot").setRequired(true).setMinLength(5).setMaxLength(4000);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    return interaction.showModal(modal);
}

async function receberTexto(interaction) {
    const uid = interaction.user.id;
    await interaction.deferUpdate();
    await interaction.editReply(telaProcessando("Lendo o texto colado...")).catch(() => {});
    try {
        const r = await lerCatalogo({ textoColado: interaction.fields.getTextInputValue("impia_texto") });
        await interaction.editReply(telaPreview(guardarNaSessao(uid, r)));
    } catch (e) {
        await interaction.editReply(telaErro(e.message)).catch(() => {});
    }
}

async function confirmar(interaction) {
    const uid = interaction.user.id;
    const sessao = sessoes.get(uid);
    await interaction.deferUpdate();
    if (!sessao || !sessao.produtos.length) return interaction.editReply(telaErro("A sessao expirou. Envie as imagens ou o texto novamente."));
    const plano = L.planejar(sessao.produtos, existentes()); // recalcula na hora: pode ter mudado desde o preview
    const criados = [];
    for (const p of plano.criar) {
        if (produtos.get(p.nome) !== null) { plano.ignorados.push(p.nome); continue; }
        await produtos.set(p.nome, L.montarProduto(p));
        criados.push(p);
    }
    sessoes.delete(uid);
    return interaction.editReply(telaResultado({ ...plano, criar: criados }));
}

// ---------- roteamento ----------
function ehImportador(interaction) {
    if (interaction.isStringSelectMenu?.() && interaction.customId === "gerenciar_produtos_menu") return interaction.values?.[0] === "importarprodutosia";
    return typeof interaction.customId === "string" && interaction.customId.startsWith("impia_");
}

async function handleImportador(interaction, client) {
    const perm = await getPermissions(client.user.id);
    if (!perm || !perm.includes(interaction.user.id)) {
        return interaction.reply({ content: `${E("negative")} | Voce nao possui permissao para usar isso.`, ephemeral: true });
    }
    limparSessoesVelhas();
    const uid = interaction.user.id;

    if (interaction.isStringSelectMenu?.()) {
        const s = sessoes.get(uid);
        return interaction.update(s && s.produtos.length ? telaPreview(s) : telaInicio());
    }
    if (interaction.isModalSubmit?.()) {
        if (interaction.customId === "impia_modal_txt") return receberTexto(interaction);
        return;
    }
    switch (interaction.customId) {
        case "impia_img": return pedirImagens(interaction, client);
        case "impia_txt": return abrirModalTexto(interaction);
        case "impia_ok": return confirmar(interaction);
        case "impia_cancel":
            encerrarColetor(uid);
            sessoes.delete(uid);
            return interaction.update(telaInicio());
    }
}

async function abrirImportacao(interaction) { return interaction.update(telaInicio()); }

module.exports = { ehImportador, handleImportador, abrirImportacao };
