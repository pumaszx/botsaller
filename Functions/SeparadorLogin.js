// ─────────────────────────────────────────────────────────────────────────────
// SEPARADOR DE LOGIN
//
// /panel > Extras > Separador de Login
//   - Painel de configuração (só quem está em perms): textos, botões, banner,
//     canal, entrega no PV, pré-visualização e envio/atualização do painel.
//   - Painel público (qualquer um que veja o canal): botão "Separar Login"
//     (modal de texto) e botão "Enviar .txt" (arquivo de contas).
//   - O bloco "Formatos suportados" é FIXO: não dá para remover/editar.
//   - Resultado vai só para quem clicou: mensagem ephemeral + PV (opcional).
// ─────────────────────────────────────────────────────────────────────────────
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType,
    ModalBuilder, TextInputBuilder, TextInputStyle, AttachmentBuilder, MessageFlags,
} = require("discord.js");
const { eAutoBotao } = require("./EmojiAuto");
const axios = require("axios");
const { configuracao, EmojisHelper } = require("../DataBaseJson");
const { res } = require("../res");
const { getPermissions } = require("./PermissionsCache.js");
const { parseContas, camposDaConta, contasParaTxt } = require("./SeparadorLoginParser");

// ── Constantes ───────────────────────────────────────────────────────────────
const CFG = "separadorlogin";
const ID_MENU_EXTRAS = "painelseparadorlogin"; // value da opcao no menu "Extras"

const PADRAO = {
    titulo: "SEPARADOR DE LOGIN",
    descricao: "Organize os dados da conta de forma rápida, limpa e segura.",
    como: "Cole o login no botão de texto ou envie um `.txt` — o bot separa automaticamente cada informação em blocos individuais.",
    privacidade: "O resultado é enviado só para quem clicou: no **PV** e em mensagem **ephemeral** aqui. Arquivo `.txt` devolve `.txt` separado.",
    rodape: "Todos que podem ver este canal podem usar o painel",
    btnSeparar: "Separar Login",
    btnTxt: "Enviar .txt",
};

// Bloco FIXO (não configurável) — sempre aparece no painel público.
const FORMATOS_FIXOS =
    "```\nLOGIN:SENHA\nLOGIN:SENHA:TOKEN\nLOGIN:SENHADC:SENHASITE:TOKEN\n```\n" +
    "-# No token (ex.: cookie Roblox), os `:` depois da senha fazem parte do token.";

const LIMITE_TEXTO_MSG = 3500;   // Components V2: 4000 caracteres no total por mensagem
const MAX_MENSAGENS = 4;         // acima disso entrega só resumo + .txt
const MAX_LINHAS = 2000;
const MAX_TXT_BYTES = 1.5 * 1024 * 1024;
const COOLDOWN_MS = 3000;

const cooldown = new Map();      // userId -> timestamp
const aguardandoTxt = new Set(); // userIds com coletor de .txt ativo

// ── Helpers ──────────────────────────────────────────────────────────────────
const E = (n) => {
    try { const v = EmojisHelper.get(n); return v && String(v).trim() ? String(v).trim() : ""; } catch { return ""; }
};
const emojiBtn = (n) => {
    const v = E(n);
    if (!v) return undefined;
    return /^<a?:\w+:\d+>$/.test(v) || !v.startsWith("<") ? v : undefined;
};

function btn(id, label, style, emojiNome) {
    const b = new ButtonBuilder().setCustomId(id).setLabel(String(label).slice(0, 80)).setStyle(style);
    const em = emojiNome ? emojiBtn(emojiNome) : undefined;
    if (em) b.setEmoji(em); else b.setEmoji(eAutoBotao(b));
    return b;
}

function get(chave) {
    const v = configuracao.get(`${CFG}.${chave}`);
    return v === undefined || v === null || v === "" ? undefined : v;
}
function valor(chave) {
    const v = get(chave);
    return v !== undefined ? v : PADRAO[chave];
}
function set(chave, v) { return configuracao.set(`${CFG}.${chave}`, v); }
function del(chave) { try { configuracao.delete(`${CFG}.${chave}`); } catch {} }

function urlValida(u) {
    try { const x = new URL(String(u).trim()); return x.protocol === "https:"; } catch { return false; }
}

function resumo(txt, n = 70) {
    const t = String(txt || "").replace(/\s+/g, " ").trim();
    return t.length > n ? t.slice(0, n - 1) + "…" : t;
}

async function ehAdmin(userId) {
    try { const p = await getPermissions(); return Array.isArray(p) && p.includes(userId); } catch { return false; }
}

function emCooldown(userId) {
    const agora = Date.now();
    const ult = cooldown.get(userId) || 0;
    if (agora - ult < COOLDOWN_MS) return true;
    cooldown.set(userId, agora);
    return false;
}

const EPHEMERAL_V2 = [MessageFlags.IsComponentsV2, MessageFlags.Ephemeral];

function aviso(texto) {
    return res.main({ type: 10, content: texto }).with({ flags: [64] });
}

// ── Painel PÚBLICO ───────────────────────────────────────────────────────────
function montarPainelPublico() {
    const banner = get("banner");
    const rodape = configuracao.get(`${CFG}.rodapeVazio`) ? "" : valor("rodape");

    const componentes = [];
    if (banner && urlValida(banner)) {
        componentes.push({ type: 12, items: [{ media: { url: banner }, spoiler: false }] }, { type: 14 });
    }

    componentes.push(
        { type: 10, content: `## ${E("codigo") ? E("codigo") + " " : ""}${valor("titulo")}\n${valor("descricao")}` },
        { type: 14 },
        { type: 10, content: `### ▌ Como funciona\n${valor("como")}` },
        { type: 14 },
        { type: 10, content: `### ▌ Formatos suportados\n${FORMATOS_FIXOS}` },
        { type: 14 },
        { type: 10, content: `### ▌ Privacidade\n${valor("privacidade")}` },
    );
    if (rodape) componentes.push({ type: 10, content: `-# ${rodape}` });

    const row = new ActionRowBuilder().addComponents(
        btn("seplog_abrir", valor("btnSeparar"), ButtonStyle.Primary, "codigo"),
        btn("seplog_txt", valor("btnTxt"), ButtonStyle.Secondary, "photo_emoji"),
    );

    return res.main(...componentes).with({ components: [row] });
}

// ── Painel de CONFIGURAÇÃO (admin) ───────────────────────────────────────────
async function PainelSeparador(interaction, client, mensagemAviso) {
    const canal = get("canal");
    const msgId = get("msgId");
    const msgCanal = get("msgCanal");
    const pv = configuracao.get(`${CFG}.pv`) !== false; // padrão: ligado
    const publicado = !!(msgId && msgCanal);

    const linkMsg = publicado && interaction.guildId
        ? `[ver mensagem](https://discord.com/channels/${interaction.guildId}/${msgCanal}/${msgId})`
        : "`Ainda não enviado`";

    const resumoCfg =
        `> **Canal do painel:** ${canal ? `<#${canal}>` : "`Não configurado`"}\n` +
        `> **Painel publicado:** ${linkMsg}\n` +
        `> **Enviar também no PV:** ${pv ? `${E("ligado")} Sim` : `${E("desligado")} Não`}\n` +
        `> **Título:** \`${resumo(valor("titulo"), 50)}\`\n` +
        `> **Botões:** \`${resumo(valor("btnSeparar"), 25)}\` • \`${resumo(valor("btnTxt"), 25)}\`\n` +
        `> **Banner:** ${get("banner") ? "`Definido`" : "`Nenhum`"}`;

    const row1 = new ActionRowBuilder().addComponents(
        btn("seplog_cfg_textos", "Editar Textos", ButtonStyle.Secondary, "_settings_emoji"),
        btn("seplog_cfg_visual", "Botões e Banner", ButtonStyle.Secondary, "_pincel_emoji"),
        btn("seplog_cfg_canal", "Canal", ButtonStyle.Secondary, "logss"),
    );
    const row2 = new ActionRowBuilder().addComponents(
        btn("seplog_cfg_pv", pv ? "PV: Ligado" : "PV: Desligado", pv ? ButtonStyle.Success : ButtonStyle.Secondary),
        btn("seplog_cfg_preview", "Pré-visualizar", ButtonStyle.Secondary),
        btn("seplog_cfg_reset", "Restaurar Padrão", ButtonStyle.Danger),
    );
    const row3 = new ActionRowBuilder().addComponents(
        btn("seplog_cfg_enviar", publicado ? "Atualizar Painel" : "Enviar Painel", ButtonStyle.Success, "ligado"),
        btn("voltar00", "Voltar", ButtonStyle.Secondary, "_back_emoji"),
    );

    const payload = res.main(
        { type: 10, content: "-# Painel > Extras > Separador de Login" },
        { type: 14 },
        { type: 10, content: `### ${E("codigo") ? E("codigo") + " " : ""}Separador de Login\nSepara contas coladas (login, senha e token) em blocos individuais e fáceis de copiar.` },
        { type: 14 },
        { type: 10, content: resumoCfg },
        { type: 14 },
        { type: 10, content: mensagemAviso ? mensagemAviso : "-# O bloco **Formatos suportados** é fixo e sempre aparece no painel público." },
    ).with({ components: [row1, row2, row3], flags: [64] });

    try {
        if (interaction.message) return await interaction.update(payload);
        return await interaction.reply(payload);
    } catch (e) {
        console.error("[SeparadorLogin] Erro ao abrir painel:", e.message);
        try { await interaction.reply(aviso(`${E("negative")} Erro ao abrir o painel.`)); } catch {}
    }
}

async function telaCanal(interaction) {
    return interaction.update(res.main(
        { type: 10, content: "-# Painel > Extras > Separador de Login > Canal" },
        { type: 14 },
        { type: 10, content: "### Selecione o canal onde o painel será enviado" },
    ).with({
        components: [
            new ActionRowBuilder().addComponents(
                new ChannelSelectMenuBuilder()
                    .setCustomId("seplog_sel_canal")
                    .setPlaceholder("Canal do painel...")
                    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
            ),
            new ActionRowBuilder().addComponents(btn("seplog_cfg_voltar", "Voltar", ButtonStyle.Secondary, "_back_emoji")),
        ],
        flags: [64],
    }));
}

function campo(id, label, estilo, max, atual, opts = {}) {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(estilo).setMaxLength(max).setRequired(opts.obrigatorio !== false);
    if (atual) t.setValue(String(atual).slice(0, max));
    if (opts.placeholder) t.setPlaceholder(opts.placeholder);
    return new ActionRowBuilder().addComponents(t);
}

function modalTextos() {
    return new ModalBuilder()
        .setCustomId("seplog_modal_textos")
        .setTitle("Textos do painel")
        .addComponents(
            campo("titulo", "Título do container", TextInputStyle.Short, 100, valor("titulo")),
            campo("descricao", "Descrição", TextInputStyle.Paragraph, 500, valor("descricao")),
            campo("como", "Texto de \"Como funciona\"", TextInputStyle.Paragraph, 600, valor("como")),
            campo("privacidade", "Texto de \"Privacidade\"", TextInputStyle.Paragraph, 600, valor("privacidade")),
            campo("rodape", "Rodapé (vazio = sem rodapé)", TextInputStyle.Short, 200, get("rodape") ?? (configuracao.get(`${CFG}.rodapeVazio`) ? "" : PADRAO.rodape), { obrigatorio: false }),
        );
}

function modalVisual() {
    return new ModalBuilder()
        .setCustomId("seplog_modal_visual")
        .setTitle("Botões e banner")
        .addComponents(
            campo("btnSeparar", "Texto do botão de colar login", TextInputStyle.Short, 40, valor("btnSeparar")),
            campo("btnTxt", "Texto do botão de enviar .txt", TextInputStyle.Short, 40, valor("btnTxt")),
            campo("banner", "URL do banner (https, opcional)", TextInputStyle.Short, 500, get("banner"), { obrigatorio: false, placeholder: "https://..." }),
        );
}

async function enviarOuAtualizarPainel(interaction, client) {
    const canalId = get("canal");
    if (!canalId) return PainelSeparador(interaction, client, `${E("negative")} Selecione o **canal** do painel antes de enviar.`);

    let canal;
    try { canal = await client.channels.fetch(canalId); } catch {}
    if (!canal || !canal.isTextBased()) return PainelSeparador(interaction, client, `${E("negative")} Não consegui acessar o canal <#${canalId}>. Confira se o bot tem permissão.`);

    const payload = montarPainelPublico();
    const msgId = get("msgId");
    const msgCanal = get("msgCanal");

    try {
        // Mesmo canal e mensagem ainda existe: só edita.
        if (msgId && msgCanal === canalId) {
            const antiga = await canal.messages.fetch(msgId).catch(() => null);
            if (antiga) {
                await antiga.edit(payload);
                return PainelSeparador(interaction, client, `${E("checker")} Painel **atualizado** em <#${canalId}>.`);
            }
        }
        // Canal mudou ou mensagem foi apagada: envia nova e tenta remover a antiga.
        if (msgId && msgCanal && msgCanal !== canalId) {
            try {
                const chAntigo = await client.channels.fetch(msgCanal);
                const m = await chAntigo?.messages?.fetch(msgId).catch(() => null);
                if (m) await m.delete().catch(() => {});
            } catch {}
        }
        const nova = await canal.send(payload);
        set("msgId", nova.id);
        set("msgCanal", canalId);
        return PainelSeparador(interaction, client, `${E("checker")} Painel **enviado** em <#${canalId}>.`);
    } catch (e) {
        return PainelSeparador(interaction, client, `${E("negative")} Erro ao enviar: \`${String(e.message).slice(0, 150)}\``);
    }
}

// ── Montagem do resultado ────────────────────────────────────────────────────
function blocoConta(conta, i, total, limite) {
    const campos = camposDaConta(conta);
    const cab = `### ${E("sucesso") ? E("sucesso") + " " : ""}Conta ${i + 1}${total > 1 ? ` de ${total}` : ""}`;
    let truncou = false;

    const partes = campos.map(({ rotulo, valor: v }) => ({ rotulo, v }));
    const montar = () => cab + "\n" + partes.map(p => `**${p.rotulo}**\n\`\`\`\n${p.v}\n\`\`\``).join("\n");

    let texto = montar();
    if (texto.length > limite) {
        // Corta o maior campo (normalmente o token) até caber.
        const maior = partes.reduce((a, b) => (b.v.length > a.v.length ? b : a));
        const excesso = texto.length - limite + 40;
        maior.v = maior.v.slice(0, Math.max(50, maior.v.length - excesso)) + "…";
        maior.rotulo += " (parcial)";
        truncou = true;
        texto = montar();
    }
    return { texto, truncou };
}

function montarSaida({ contas, invalidas, origem }) {
    const total = contas.length;
    const txt = contasParaTxt(contas);
    const mkArquivo = () => new AttachmentBuilder(Buffer.from(txt, "utf8"), { name: "contas_separadas.txt" });

    const notaInvalidas = invalidas.length
        ? `\n${E("negative")} **${invalidas.length}** linha(s) ignorada(s): ` +
          invalidas.slice(0, 5).map(i => `L${i.n} (${i.motivo})`).join(", ") + (invalidas.length > 5 ? "…" : "")
        : "";

    const finalizar = (comps, arquivo) => res.main(...comps).with(arquivo ? { files: [arquivo] } : {});

    // Veio de arquivo .txt: devolve .txt separado + resumo
    if (origem === "txt") {
        return [finalizar([
            { type: 10, content: "-# Separador de Login > Resultado" },
            { type: 14 },
            { type: 10, content: `### ${E("checker") ? E("checker") + " " : ""}${total} conta(s) separada(s)\nO arquivo \`.txt\` abaixo traz cada informação separada.${notaInvalidas}` },
            { type: 14 },
            { type: 10, content: "-# Só você vê este resultado." },
        ], mkArquivo())];
    }

    // Empacota as contas em mensagens (limite de 4000 chars do Components V2)
    const blocos = [];
    let algumTruncado = false;
    contas.forEach((c, i) => {
        const { texto, truncou } = blocoConta(c, i, total, LIMITE_TEXTO_MSG);
        if (truncou) algumTruncado = true;
        blocos.push(texto);
    });

    const paginas = [];
    let atual = [], tam = 0;
    for (const b of blocos) {
        if (atual.length && tam + b.length > LIMITE_TEXTO_MSG) { paginas.push(atual); atual = []; tam = 0; }
        atual.push(b); tam += b.length;
    }
    if (atual.length) paginas.push(atual);

    // Muita coisa para mostrar: resumo + .txt completo
    if (paginas.length > MAX_MENSAGENS) {
        return [finalizar([
            { type: 10, content: "-# Separador de Login > Resultado" },
            { type: 14 },
            { type: 10, content: `### ${E("checker") ? E("checker") + " " : ""}${total} conta(s) separada(s)\nSão contas demais para mostrar aqui: o arquivo \`.txt\` abaixo traz todas separadas.${notaInvalidas}` },
            { type: 14 },
            { type: 10, content: "-# Só você vê este resultado." },
        ], mkArquivo())];
    }

    const msgs = paginas.map((pg, idx) => {
        const comps = [
            { type: 10, content: `-# Separador de Login • ${total} conta(s)${paginas.length > 1 ? ` • parte ${idx + 1}/${paginas.length}` : ""}` },
            { type: 14 },
        ];
        pg.forEach((b, k) => {
            if (k) comps.push({ type: 14 });
            comps.push({ type: 10, content: b });
        });
        const ultima = idx === paginas.length - 1;
        const rodape = (ultima ? notaInvalidas.trim() + (notaInvalidas ? "\n" : "") : "") + "-# Só você vê este resultado.";
        comps.push({ type: 14 }, { type: 10, content: rodape });
        const anexar = ultima && (algumTruncado || total >= 6);
        return finalizar(comps, anexar ? mkArquivo() : null);
    });

    return msgs;
}

// ── Entrega (ephemeral + PV) ─────────────────────────────────────────────────
async function entregar(interaction, texto, origem) {
    const { contas, invalidas } = parseContas(texto);

    const erro = (msg) => origem === "txt"
        ? interaction.editReply(res.main({ type: 10, content: msg }).with({}))
        : interaction.reply(aviso(msg));

    if (!contas.length) {
        return erro(`${E("negative")} Não encontrei nenhum login válido. Use um por linha:\n\`LOGIN:SENHA\`, \`LOGIN:SENHA:TOKEN\` ou \`LOGIN:SENHADC:SENHASITE:TOKEN\`.`);
    }
    if (contas.length + invalidas.length > MAX_LINHAS) {
        return erro(`${E("negative")} Muitas linhas (máx. ${MAX_LINHAS}). Divida em arquivos menores.`);
    }

    const msgs = montarSaida({ contas, invalidas, origem });

    // 1) Ephemeral para quem clicou
    try {
        if (origem === "txt") await interaction.editReply(msgs[0]);
        else await interaction.reply({ ...msgs[0], flags: EPHEMERAL_V2 });
        for (let i = 1; i < msgs.length; i++) {
            await interaction.followUp({ ...msgs[i], flags: EPHEMERAL_V2 });
        }
    } catch (e) {
        console.error("[SeparadorLogin] Erro ao responder:", e.message);
    }

    // 2) PV (se ligado)
    if (configuracao.get(`${CFG}.pv`) !== false) {
        try {
            for (const m of msgs) await interaction.user.send(m);
        } catch {
            try {
                await interaction.followUp(aviso(`${E("negative")} Não consegui enviar no seu **PV** (mensagens diretas fechadas). O resultado está só aqui.`));
            } catch {}
        }
    }
}

// ── Fluxo do botão de texto (modal) ──────────────────────────────────────────
async function abrirModalSeparar(interaction) {
    if (emCooldown(interaction.user.id)) {
        return interaction.reply(aviso(`${E("negative")} Aguarde alguns segundos antes de usar de novo.`));
    }
    const modal = new ModalBuilder()
        .setCustomId("seplog_modal_separar")
        .setTitle("Separar Login")
        .addComponents(
            campo("dados", "Cole os logins (um por linha)", TextInputStyle.Paragraph, 4000, null, {
                placeholder: "LOGIN:SENHA\nLOGIN:SENHA:TOKEN\nLOGIN:SENHADC:SENHASITE:TOKEN",
            }),
        );
    return interaction.showModal(modal);
}

// ── Fluxo do botão .txt ──────────────────────────────────────────────────────
async function iniciarTxt(interaction, client) {
    const uid = interaction.user.id;
    if (aguardandoTxt.has(uid)) {
        return interaction.reply(aviso(`${E("negative")} Você já tem um envio de \`.txt\` em andamento neste momento.`));
    }
    if (emCooldown(uid)) {
        return interaction.reply(aviso(`${E("negative")} Aguarde alguns segundos antes de usar de novo.`));
    }

    let canal = interaction.channel;
    if (!canal) { try { canal = await client.channels.fetch(interaction.channelId); } catch {} }
    if (!canal) return interaction.reply(aviso(`${E("negative")} Não consegui acessar este canal.`));

    aguardandoTxt.add(uid);
    await interaction.reply(res.main(
        { type: 10, content: `### ${E("codigo") ? E("codigo") + " " : ""}Enviar arquivo .txt\nEnvie o arquivo \`.txt\` **neste canal** nos próximos **60 segundos**.\nA sua mensagem com o arquivo é apagada automaticamente pelo bot.` },
        { type: 14 },
        { type: 10, content: "-# Um login por linha, nos mesmos formatos do painel. Máx. 1,5 MB." },
    ).with({ flags: [64] }));

    const coletor = canal.createMessageCollector({
        filter: (m) => m.author.id === uid && m.attachments.size > 0,
        max: 1,
        time: 60_000,
    });

    coletor.on("collect", async (m) => {
        try {
            const anexo = m.attachments.first();
            const nome = String(anexo.name || "").toLowerCase();
            const tipoOk = nome.endsWith(".txt") || String(anexo.contentType || "").startsWith("text/plain");
            if (!tipoOk) {
                await m.delete().catch(() => {});
                return interaction.editReply(res.main({ type: 10, content: `${E("negative")} O arquivo precisa ser \`.txt\`.` }).with({}));
            }
            if (anexo.size > MAX_TXT_BYTES) {
                await m.delete().catch(() => {});
                return interaction.editReply(res.main({ type: 10, content: `${E("negative")} Arquivo muito grande (máx. 1,5 MB).` }).with({}));
            }

            const r = await axios.get(anexo.url, { responseType: "arraybuffer", timeout: 15000, maxContentLength: 2 * 1024 * 1024 });
            await m.delete().catch(() => {}); // some do canal o quanto antes
            const texto = Buffer.from(r.data).toString("utf8");
            await entregar(interaction, texto, "txt");
        } catch (e) {
            console.error("[SeparadorLogin] Erro no .txt:", e.message);
            try { await interaction.editReply(res.main({ type: 10, content: `${E("negative")} Não consegui ler o arquivo. Tente novamente.` }).with({})); } catch {}
        }
    });

    coletor.on("end", async (coletadas) => {
        aguardandoTxt.delete(uid);
        if (coletadas.size === 0) {
            try { await interaction.editReply(res.main({ type: 10, content: `${E("negative")} Tempo esgotado. Clique em **${valor("btnTxt")}** para tentar de novo.` }).with({})); } catch {}
        }
    });
}

// ── Roteador de interações ───────────────────────────────────────────────────
async function HandleSeparador(interaction, client) {
    const cid = interaction.customId;
    if (!cid) return false;

    // Botões públicos (qualquer pessoa)
    if (interaction.isButton()) {
        if (cid === "seplog_abrir") { await abrirModalSeparar(interaction); return true; }
        if (cid === "seplog_txt") { await iniciarTxt(interaction, client); return true; }
    }
    if (interaction.isModalSubmit() && cid === "seplog_modal_separar") {
        const dados = interaction.fields.getTextInputValue("dados");
        await entregar(interaction, dados, "modal");
        return true;
    }

    // Daqui para baixo: só admin
    const adminIds = [ID_MENU_EXTRAS];
    const ehNosso = adminIds.includes(cid) || cid.startsWith("seplog_cfg_") || cid.startsWith("seplog_sel_") || cid.startsWith("seplog_modal_");
    if (!ehNosso) return false;

    if (!(await ehAdmin(interaction.user.id))) {
        try { await interaction.reply(aviso(`${E("negative")} Você não possui permissão para usar esse painel.`)); } catch {}
        return true;
    }

    if (interaction.isButton()) {
        if (cid === ID_MENU_EXTRAS || cid === "seplog_cfg_voltar") return (await PainelSeparador(interaction, client), true);
        if (cid === "seplog_cfg_textos") return (await interaction.showModal(modalTextos()), true);
        if (cid === "seplog_cfg_visual") return (await interaction.showModal(modalVisual()), true);
        if (cid === "seplog_cfg_canal") return (await telaCanal(interaction), true);
        if (cid === "seplog_cfg_pv") {
            set("pv", !(configuracao.get(`${CFG}.pv`) !== false));
            return (await PainelSeparador(interaction, client), true);
        }
        if (cid === "seplog_cfg_preview") {
            await interaction.reply({ ...montarPainelPublico(), flags: EPHEMERAL_V2 });
            return true;
        }
        if (cid === "seplog_cfg_reset") {
            ["titulo", "descricao", "como", "privacidade", "rodape", "rodapeVazio", "btnSeparar", "btnTxt", "banner"].forEach(del);
            return (await PainelSeparador(interaction, client, `${E("checker")} Textos e visual restaurados para o padrão.`), true);
        }
        if (cid === "seplog_cfg_enviar") {
            await enviarOuAtualizarPainel(interaction, client);
            return true;
        }
    }

    if (interaction.isAnySelectMenu() && cid === "seplog_sel_canal") {
        set("canal", interaction.values[0]);
        await PainelSeparador(interaction, client, `${E("checker")} Canal definido: <#${interaction.values[0]}>.`);
        return true;
    }

    if (interaction.isModalSubmit()) {
        const f = (id) => interaction.fields.getTextInputValue(id).trim();
        if (cid === "seplog_modal_textos") {
            const campos = { titulo: f("titulo"), descricao: f("descricao"), como: f("como"), privacidade: f("privacidade") };
            for (const [k, v] of Object.entries(campos)) { if (v) set(k, v); else del(k); }
            const rodape = f("rodape");
            if (rodape) { set("rodape", rodape); del("rodapeVazio"); }
            else { del("rodape"); set("rodapeVazio", true); }
            return (await PainelSeparador(interaction, client, `${E("checker")} Textos salvos. Use **Atualizar Painel** para refletir no canal.`), true);
        }
        if (cid === "seplog_modal_visual") {
            const campos = { btnSeparar: f("btnSeparar"), btnTxt: f("btnTxt") };
            for (const [k, v] of Object.entries(campos)) { if (v) set(k, v); else del(k); }
            const banner = f("banner");
            let msg = `${E("checker")} Visual salvo. Use **Atualizar Painel** para refletir no canal.`;
            if (!banner) del("banner");
            else if (urlValida(banner)) set("banner", banner);
            else msg = `${E("negative")} URL do banner inválida (precisa começar com https://). O restante foi salvo.`;
            return (await PainelSeparador(interaction, client, msg), true);
        }
    }

    return false;
}

module.exports = {
    PainelSeparador,
    HandleSeparador,
    montarPainelPublico,
    ID_MENU_EXTRAS,
};
