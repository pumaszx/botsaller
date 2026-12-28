// /panel > Configurar loja > Adicionar Produto: criar produto normal, duplicar um existente,
// importar usando YAML ou importar com IA. Os fluxos "criar" e "IA" reutilizam os handlers que ja existiam.
const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require("discord.js");
const { produtos } = require("../DataBaseJson");
const { res } = require("../res");
const { eAuto, eTexto } = require("./EmojiAuto");
const L = require("../Lib/ImportadorProdutos");
const Y = require("../Lib/YamlProdutos");

const TTL = 30 * 60 * 1000;
const sessoesYaml = new Map(); // userId -> { texto, produtos, avisos, ts }
const sessoesDup = new Map();  // userId -> { origem, ts }
const sep = { type: 14 };
const texto = (content) => ({ type: 10, content });
const cortar = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 3)}...` : String(s));
const chave = (s) => String(s).toLowerCase();

function limparVelhas() {
    const agora = Date.now();
    for (const m of [sessoesYaml, sessoesDup]) for (const [k, v] of m) if (agora - v.ts > TTL) m.delete(k);
}

function btn(label, custom_id, style = 2, emoji) {
    const b = { type: 2, style, label, custom_id };
    if (emoji) b.emoji = emoji;
    return b;
}
const linha = (...componentes) => ({ type: 1, components: componentes });
const voltarMenu = () => btn("Voltar", "addprod_voltar", 2, eAuto("_back_emoji"));
const voltarLoja = () => btn("Voltar", "painelconfigvendas", 2, eAuto("_back_emoji"));

function tela(blocos, voltar) {
    return res.main(...blocos).with({
        components: [{ type: 1, components: [voltar] }],
        flags: [64],
        attachments: [],
    });
}

async function enviar(interaction, payload) {
    if (!interaction.deferred && !interaction.replied) {
        const deComponente = interaction.isMessageComponent?.() || interaction.isFromMessage?.();
        if (deComponente) return interaction.update(payload);
        return interaction.reply(payload);
    }
    return interaction.editReply(payload);
}

function existentes() {
    const nomesProd = new Set();
    const nomesCampo = new Set();
    let todos = [];
    try { todos = produtos.all(); } catch { todos = []; }
    for (const p of todos) {
        nomesProd.add(chave(p.ID));
        for (const c of p?.data?.Campos || []) nomesCampo.add(chave(c.Nome));
    }
    return { produtos: nomesProd, campos: nomesCampo };
}

// ---------------------------------------------------------------- menu
async function abrirMenu(interaction) {
    const total = (() => { try { return produtos.all().length; } catch { return 0; } })();
    const opcoes = [
        { label: "Criar produto normal", description: "Cria um produto do zero (nome, descrição, entrega, imagens)", value: "criar", emoji: eAuto("_add_emoji") },
        { label: "Duplicar produto existente", description: "Copia um produto com campos, preços e cupons (sem estoque)", value: "duplicar", emoji: eAuto("caixa") },
        { label: "Importar produto usando YAML", description: "Cole um YAML com produtos, campos e preços", value: "yaml", emoji: eAuto("documentacao") || eAuto("programacao") },
        { label: "Importar com IA", description: "A IA lê prints/texto de outro bot e monta o catálogo", value: "ia", emoji: eAuto("robotemoji") },
    ];
    return enviar(interaction, tela([
        texto("-# Flux Applications • Painel > Configurar loja > Adicionar Produto"),
        sep,
        texto(`## Adicionar Produto\nEscolha como deseja adicionar um produto à loja.\n> **Produtos criados:** \`${total}\``),
        sep,
        linha({ type: 3, custom_id: "addprod_menu", placeholder: "Escolha uma opção", options: opcoes }),
    ], voltarLoja()));
}

// ---------------------------------------------------------------- duplicar
async function telaDuplicar(interaction) {
    let nomes = [];
    try { nomes = produtos.all().map((p) => String(p.ID)).sort((a, b) => a.localeCompare(b, "pt-BR")); } catch { nomes = []; }
    if (!nomes.length) {
        return enviar(interaction, tela([
            texto("-# Flux Applications • Painel > Configurar loja > Adicionar Produto > Duplicar"),
            sep,
            texto(`${eTexto("negative")} **Nenhum produto para duplicar.**\n-# Crie um produto primeiro.`),
        ], voltarMenu()));
    }
    const lista = nomes.filter((n) => n.length <= 100).slice(0, 25);
    const blocos = [
        texto("-# Flux Applications • Painel > Configurar loja > Adicionar Produto > Duplicar"),
        sep,
        texto(`## Duplicar produto\nEscolha o produto que será copiado.\n-# O estoque **não** é copiado (para não entregar a mesma conta duas vezes). Campos, preços, descrições e cupons são mantidos.${nomes.length > lista.length ? `\n-# Mostrando ${lista.length} de ${nomes.length}: use **Buscar por nome** para os demais.` : ""}`),
        sep,
        linha({ type: 3, custom_id: "addprod_dup_sel", placeholder: "Selecione o produto", options: lista.map((n) => ({ label: n, value: n })) }),
    ];
    if (nomes.length > lista.length) blocos.push(linha(btn("Buscar por nome", "addprod_dup_buscar")));
    return enviar(interaction, tela(blocos, voltarMenu()));
}

function modalNome(origem) {
    const input = new TextInputBuilder().setCustomId("novo_nome").setLabel("NOME DO NOVO PRODUTO").setStyle(TextInputStyle.Short)
        .setRequired(true).setMaxLength(100).setValue(cortar(`${origem} (copia)`, 100));
    return new ModalBuilder().setCustomId("addprod_dup_modal").setTitle("Duplicar produto").addComponents(new ActionRowBuilder().addComponents(input));
}

async function escolherOrigem(interaction, origem) {
    if (!produtos.get(origem)) return interaction.reply({ content: `${eTexto("negative")} | Produto não encontrado.`, flags: [64] });
    sessoesDup.set(interaction.user.id, { origem, ts: Date.now() });
    return interaction.showModal(modalNome(origem));
}

async function modalBuscar(interaction) {
    const input = new TextInputBuilder().setCustomId("nome").setLabel("NOME DO PRODUTO (EXATO)").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100);
    return interaction.showModal(new ModalBuilder().setCustomId("addprod_dup_busca_modal").setTitle("Buscar produto").addComponents(new ActionRowBuilder().addComponents(input)));
}

function nomeCampoLivre(base, usados) {
    let t = cortar(base, 100);
    let i = 2;
    while (usados.has(chave(t))) { const suf = ` ${i++}`; t = base.slice(0, 100 - suf.length) + suf; }
    return t;
}

function duplicar(origem, novoNome) {
    const orig = produtos.get(origem);
    if (!orig || typeof orig !== "object") throw new Error("Produto de origem não encontrado.");
    const copia = JSON.parse(JSON.stringify(orig));
    const agora = Date.now();
    copia.Config = { ...(copia.Config || {}), name: novoNome, dataCriacao: agora };
    for (const k of ["channelId", "mensagem", "messageId", "msgId", "idMensagem"]) delete copia.Config[k]; // referencias a publicacoes do original
    const { campos: usados } = existentes();
    copia.Campos = (Array.isArray(copia.Campos) ? copia.Campos : []).map((c) => {
        const nome = nomeCampoLivre(String(c.Nome ?? "Campo"), usados);
        usados.add(chave(nome));
        return { ...c, Nome: nome, estoque: [], criado: agora };
    });
    copia.Cupom = Array.isArray(copia.Cupom) ? copia.Cupom : [];
    produtos.set(novoNome, copia);
    return copia;
}

async function salvarDuplicado(interaction) {
    const s = sessoesDup.get(interaction.user.id);
    if (!s) return interaction.reply({ content: `${eTexto("negative")} | Essa duplicação expirou. Abra de novo em Adicionar Produto.`, flags: [64] });
    const nome = L.limparNomeProduto(interaction.fields.getTextInputValue("novo_nome"));
    if (!nome) return interaction.reply({ content: `${eTexto("negative")} | Nome inválido. Use letras ou números (sem ponto).`, flags: [64] });
    if (existentes().produtos.has(chave(nome))) return interaction.reply({ content: `${eTexto("negative")} | Já existe um produto com o nome **${nome}**.`, flags: [64] });
    try {
        const c = duplicar(s.origem, nome);
        sessoesDup.delete(interaction.user.id);
        const { GerenciarProduto } = require("./CreateProduto");
        await interaction.deferUpdate().catch(() => {});
        await GerenciarProduto(interaction, 4, nome);
        return interaction.followUp({ content: `${eTexto("checker")} | **${s.origem}** duplicado como **${nome}** (${c.Campos.length} campo(s), estoque vazio).`, flags: [64] });
    } catch (e) {
        console.error("[AdicionarProduto] Falha ao duplicar:", e);
        const p = { content: `${eTexto("negative")} | Não consegui duplicar o produto.`, flags: [64] };
        return interaction.deferred || interaction.replied ? interaction.followUp(p) : interaction.reply(p);
    }
}

// ---------------------------------------------------------------- YAML
function modalYaml(valor) {
    const input = new TextInputBuilder().setCustomId("yaml").setLabel("YAML DOS PRODUTOS").setStyle(TextInputStyle.Paragraph)
        .setRequired(true).setMaxLength(4000).setValue(cortar(valor || Y.MODELO_YAML, 4000));
    return new ModalBuilder().setCustomId("addprod_yaml_modal").setTitle("Importar produtos (YAML)").addComponents(new ActionRowBuilder().addComponents(input));
}

async function abrirModalYaml(interaction) {
    const s = sessoesYaml.get(interaction.user.id);
    return interaction.showModal(modalYaml(s && s.texto));
}

function telaPreviewYaml(s) {
    const plano = L.planejar(s.produtos, existentes());
    const totalCampos = plano.criar.reduce((a, p) => a + p.campos.length, 0);
    const avisos = [...s.avisos];
    if (plano.ignorados.length) avisos.push(`Já existem e serão ignorados: ${plano.ignorados.slice(0, 5).join(", ")}${plano.ignorados.length > 5 ? "..." : ""}.`);
    if (plano.renomeados.length) avisos.push(`${plano.renomeados.length} campo(s) renomeado(s) por nome repetido.`);
    const blocos = [
        texto("-# Flux Applications • Painel > Configurar loja > Adicionar Produto > YAML"),
        sep,
        texto(`## Revise antes de criar\n> **${plano.criar.length}** produto(s) e **${totalCampos}** campo(s) serão criados. O estoque fica vazio.`),
        sep,
        texto(L.textoPreview(plano.criar, 2000)),
    ];
    if (avisos.length) blocos.push(sep, texto(cortar(`### Avisos\n${avisos.map((a) => `> ${a}`).join("\n")}`, 800)));
    const acoes = [];
    if (plano.criar.length) acoes.push(btn("Criar produtos", "addprod_yaml_ok", 3, eAuto("checker") || eAuto("sucesso")));
    acoes.push(btn("Editar YAML", "addprod_yaml_editar"));
    blocos.push(sep, linha(...acoes));
    return tela(blocos, voltarMenu());
}

async function receberYaml(interaction) {
    limparVelhas();
    const bruto = interaction.fields.getTextInputValue("yaml");
    let catalogo;
    try {
        catalogo = Y.paraCatalogo(Y.parseYaml(bruto));
    } catch (e) {
        const msg = e && e.name === "YamlErro" ? e.message : "Não consegui ler esse YAML.";
        sessoesYaml.set(interaction.user.id, { texto: bruto, produtos: [], avisos: [], ts: Date.now() });
        return interaction.reply({ content: `${eTexto("negative")} | **YAML inválido.** ${msg}\n-# Clique em Importar produto usando YAML de novo: o texto que você colou será mantido para corrigir.`, flags: [64] });
    }
    const { produtos: lista, avisos } = L.normalizar(catalogo.bruto);
    const todosAvisos = [...catalogo.erros, ...avisos];
    sessoesYaml.set(interaction.user.id, { texto: bruto, produtos: lista, avisos: todosAvisos, ts: Date.now() });
    if (!lista.length) {
        return interaction.reply({ content: `${eTexto("negative")} | Nenhum produto válido no YAML (cada produto precisa de **nome** e ao menos um campo com **preco**).${todosAvisos.length ? `\n${todosAvisos.map((a) => `> ${a}`).join("\n")}` : ""}`.slice(0, 1900), flags: [64] });
    }
    return enviar(interaction, telaPreviewYaml(sessoesYaml.get(interaction.user.id)));
}

async function confirmarYaml(interaction) {
    const s = sessoesYaml.get(interaction.user.id);
    if (!s || !s.produtos.length) return interaction.reply({ content: `${eTexto("negative")} | Essa importação expirou. Cole o YAML novamente.`, flags: [64] });
    await interaction.deferUpdate().catch(() => {});
    const plano = L.planejar(s.produtos, existentes()); // recalcula: pode ter mudado desde o preview
    const criados = [];
    for (const p of plano.criar) {
        try { await produtos.set(p.nome, L.montarProduto(p)); criados.push(p); } catch (e) { console.error("[AdicionarProduto] Falha ao criar", p.nome, e.message); }
    }
    sessoesYaml.delete(interaction.user.id);
    const campos = criados.reduce((a, p) => a + p.campos.length, 0);
    return interaction.editReply(tela([
        texto("-# Flux Applications • Painel > Configurar loja > Adicionar Produto > YAML"),
        sep,
        texto(`${eTexto("checker")} **Importação concluída**\n> **${criados.length}** produto(s) e **${campos}** campo(s) criados.${plano.criar.length > criados.length ? `\n> ${plano.criar.length - criados.length} não puderam ser gravados (veja o console).` : ""}${plano.ignorados.length ? `\n> Ignorados (já existiam): ${cortar(plano.ignorados.join(", "), 300)}` : ""}\n-# Próximo passo: abra o produto > Gerenciar Campos > Estoque e adicione o estoque.`),
    ], voltarLoja()));
}

// ---------------------------------------------------------------- roteador
// Retorna true quando a interacao e deste sistema (ids "addprod_*").
async function tratar(interaction, client) {
    const id = interaction.customId;
    if (typeof id !== "string" || !id.startsWith("addprod_")) return false;
    limparVelhas();
    try {
        if (interaction.isStringSelectMenu?.()) {
            if (id === "addprod_menu") {
                const v = interaction.values[0];
                if (v === "duplicar") await telaDuplicar(interaction);
                else if (v === "yaml") await abrirModalYaml(interaction);
                else if (v === "criar") await reemitir(interaction, client, { customId: "criarrrr" });
                else if (v === "ia") await reemitir(interaction, client, { customId: "gerenciar_produtos_menu", values: ["importarprodutosia"], select: true });
            } else if (id === "addprod_dup_sel") await escolherOrigem(interaction, interaction.values[0]);
        } else if (interaction.isButton?.()) {
            if (id === "addprod_voltar") await abrirMenu(interaction);
            else if (id === "addprod_dup_buscar") await modalBuscar(interaction);
            else if (id === "addprod_yaml_editar") await abrirModalYaml(interaction);
            else if (id === "addprod_yaml_ok") await confirmarYaml(interaction);
        } else if (interaction.isModalSubmit?.()) {
            if (id === "addprod_dup_modal") await salvarDuplicado(interaction);
            else if (id === "addprod_yaml_modal") await receberYaml(interaction);
            else if (id === "addprod_dup_busca_modal") {
                const nome = interaction.fields.getTextInputValue("nome").trim();
                const achado = produtos.all().map((p) => String(p.ID)).find((n) => chave(n) === chave(nome));
                if (!achado) await interaction.reply({ content: `${eTexto("negative")} | Não achei um produto chamado **${cortar(nome, 80)}**.`, flags: [64] });
                else { sessoesDup.set(interaction.user.id, { origem: achado, ts: Date.now() }); await interaction.reply({ content: `Produto **${achado}** selecionado. Clique no botão para dar o nome da cópia.`, components: [{ type: 1, components: [btn("Continuar", `addprod_dup_go`, 1)] }], flags: [64] }); }
            }
        }
        if (interaction.isButton?.() && id === "addprod_dup_go") {
            const s = sessoesDup.get(interaction.user.id);
            if (s) await interaction.showModal(modalNome(s.origem));
            else await interaction.reply({ content: `${eTexto("negative")} | Essa seleção expirou.`, flags: [64] });
        }
    } catch (e) {
        console.error("[AdicionarProduto] Erro:", e);
        const p = { content: `${eTexto("negative")} | Ocorreu um erro nesta opção. Tente novamente.`, flags: [64] };
        if (interaction.deferred || interaction.replied) interaction.followUp(p).catch(() => {});
        else interaction.reply(p).catch(() => {});
    }
    return true;
}

// Reaproveita handlers ja existentes (mesmo padrao do painelMenu.js): reemite a interacao com outro customId.
function reemitir(interaction, client, { customId, values, select = false }) {
    interaction.customId = customId;
    if (values) interaction.values = values;
    if (!select) {
        interaction.isButton = () => true;
        interaction.isStringSelectMenu = () => false;
        interaction.isSelectMenu = () => false;
        interaction.isAnySelectMenu = () => false;
    }
    client.emit("interactionCreate", interaction);
}

module.exports = { abrirMenu, tratar, duplicar, existentes };
