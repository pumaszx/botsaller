/**
 * Flux Cloud > Auth
 *
 *  Pagina principal ........ [Ativar/Desativar] [Configurar Auth (so liga quando ativado)]
 *  Configurar Auth ......... Configurar URL | Client ID e Secret | Cargo | Tutorial | Minhas informacoes
 *  Configurar URL .......... pagina propria (define subdominio/dominio e mostra o Redirect pronto para copiar)
 *  Tutorial ................ passo a passo do Discord Developer Portal (6 passos, com navegacao)
 *
 *  Todos os customId novos comecam com "oc_" e sao tratados em
 *  Eventos/Sistema De Configuracao/openCloudAuth.js
 */
const fs = require("fs");
const path = require("path");
const { Emojis } = require("../DataBaseJson");
const { eAuto, eAutoRaw } = require("./EmojiAuto");
const { res } = require("../res");

const CFG_PATH = path.join(__dirname, "..", "DataBaseJson", "configauth.json");
const PORTAL = "https://discord.com/developers/applications";
const DOMINIO_PADRAO = "camposcloud.app";

// ───────────────────────────── utilidades ─────────────────────────────
const E = (n) => { try { return Emojis.get(n) || ""; } catch { return ""; } };
const txt = (content) => ({ type: 10, content });
const SEP = { type: 14 };
const linha = (...c) => ({ type: 1, components: c });

function botao({ label, id, estilo = 2, emoji, desabilitado = false, url }) {
    const b = { type: 2, style: url ? 5 : estilo, label };
    if (url) b.url = url; else b.custom_id = id;
    const e = emoji ? eAuto(emoji) : undefined;
    if (e) b.emoji = e;
    else { const auto = eAutoRaw ? eAutoRaw(b) : undefined; if (auto) b.emoji = auto; }
    if (desabilitado) b.disabled = true;
    return b;
}

function lerCfg() {
    try { return JSON.parse(fs.readFileSync(CFG_PATH, "utf8")) || {}; } catch { return {}; }
}
function salvarCfg(patch) {
    const atual = lerCfg();
    fs.writeFileSync(CFG_PATH, JSON.stringify({ ...atual, ...patch }, null, 4));
}

const redirectDe = (cfg) => (cfg.url ? `${String(cfg.url).replace(/\/+$/, "")}/auth/callback` : null);
const estaAtivo = () => lerCfg().opencloud_enabled === true;
const mark = (ok, sim, nao) => (ok ? `${E("checker")} ${sim}` : `${E("negative")} ${nao}`);
const barra = (i, total) => "▰".repeat(i + 1) + "▱".repeat(total - i - 1);

async function enviar(interaction, payload) {
    if (interaction.isFromMessage?.() || (interaction.message && interaction.isButton?.())) return interaction.update(payload);
    if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
    return interaction.reply(payload);
}

// "meubot" -> https://meubot.camposcloud.app | "loja.meusite.com" -> https://loja.meusite.com
function normalizarUrl(entrada) {
    let t = String(entrada || "").trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/?#]/)[0];
    if (!t || !/^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/.test(t) || t.includes("..")) return null;
    const simples = !t.includes(".");
    if (simples && t.length > 63) return null;
    return { url: `https://${simples ? `${t}.${DOMINIO_PADRAO}` : t}`, subdominio: simples ? t : null };
}

// Mantem o SUBDOMAIN do arquivo de hospedagem em dia (aceita squarecloud.app ou squarecloud.config)
function atualizarHospedagem(subdominio) {
    const feitos = [];
    if (!subdominio) return feitos;
    for (const nome of ["squarecloud.app", "squarecloud.config"]) {
        const p = path.join(__dirname, "..", nome);
        if (!fs.existsSync(p)) continue;
        let c = fs.readFileSync(p, "utf8");
        if (/^SUBDOMAIN=.*$/m.test(c)) c = c.replace(/^SUBDOMAIN=.*$/m, `SUBDOMAIN=${subdominio}`);
        else c = `${c.replace(/\s*$/, "")}\nSUBDOMAIN=${subdominio}\n`;
        fs.writeFileSync(p, c);
        feitos.push(nome);
    }
    return feitos;
}

// ───────────────────────────── paginas ─────────────────────────────
async function principal(interaction) {
    const cfg = lerCfg();
    const on = cfg.opencloud_enabled === true;
    const pronto = !!(cfg.url && cfg.clientid && cfg.secret);

    const payload = res.main(
        txt("-# Painel > Flux Cloud > Auth"),
        SEP,
        txt(`## ${E("ecloud")} Flux Cloud`),
        txt("> Verificação OAuth2 do seu servidor: o membro autoriza o app no Discord e volta para a sua URL já verificado."),
        SEP,
        txt(
            `### Status\n`
            + `> **Sistema:** ${on ? `${E("ligado")} Ativado` : `${E("desligado")} Desativado`}\n`
            + `> **Configuração:** ${!on ? "`Ative para configurar`" : pronto ? `${E("checker")} Completa` : `${E("warn_emoji")} Incompleta`}`
        ),
        SEP,
        txt(on
            ? "Tudo liberado. Clique em **Configurar Auth** para definir a URL, o Client ID e o Secret. Se for a primeira vez, siga o **Tutorial** lá dentro."
            : "Clique em **Ativar** para liberar o botão **Configurar Auth**."),
        linha(
            botao({ label: on ? "Desativar" : "Ativar", id: "opencloud_toggle", estilo: on ? 4 : 3, emoji: on ? "desligado" : "ligado" }),
            botao({ label: "Configurar Auth", id: "oc_config", estilo: 1, emoji: "_settings_emoji", desabilitado: !on })
        )
    ).with({
        components: [linha(botao({ label: "Voltar", id: "voltarauth", emoji: "_back_emoji" }))],
        flags: [64]
    });
    return enviar(interaction, payload);
}

async function menuConfig(interaction) {
    const cfg = lerCfg();
    const payload = res.main(
        txt("-# Painel > Flux Cloud > Auth > Configurar"),
        SEP,
        txt(`## ${E("_settings_emoji")} Configurar Auth`),
        txt("> Complete os itens abaixo. Nunca configurou? Comece pelo **Tutorial Discord Developer**."),
        SEP,
        txt(
            `${mark(!!cfg.url, `**URL:** \`${cfg.url || ""}\``, "**URL:** `não definida`")}\n`
            + `${mark(!!cfg.clientid, `**Client ID:** \`${cfg.clientid || ""}\``, "**Client ID:** `não definido`")}\n`
            + `${mark(!!cfg.secret, "**Secret:** `configurado`", "**Secret:** `não definido`")}\n`
            + `${mark(!!cfg.role, `**Cargo de verificado:** <@&${cfg.role}>`, "**Cargo de verificado:** `não definido`")}`
        ),
        SEP,
        linha(
            botao({ label: "Configurar URL", id: "oc_url", estilo: 1, emoji: "_settings_emoji" }),
            botao({ label: "Client ID e Secret", id: "infoauth", emoji: "_lapis_emoji" }),
            botao({ label: "Cargo de Verificado", id: "cargoauth", emoji: "cargovery" })
        ),
        linha(
            botao({ label: "Tutorial Discord Developer", id: "oc_tut_0", estilo: 3, emoji: "info" }),
            botao({ label: "Minhas Informações", id: "infosauth", emoji: "autenticacao" })
        )
    ).with({
        components: [linha(botao({ label: "Voltar", id: "voltarconfigauth", emoji: "_back_emoji" }))],
        flags: [64]
    });
    return enviar(interaction, payload);
}

async function paginaUrl(interaction, aviso) {
    const cfg = lerCfg();
    const redirect = redirectDe(cfg);
    const payload = res.main(
        txt("-# Painel > Flux Cloud > Auth > Configurar > URL"),
        SEP,
        txt(`## ${E("_settings_emoji")} Configurar URL`),
        txt("> A **URL** é o endereço público do seu bot. Depois que o membro clica em **Autorizar**, o Discord o devolve para ela para concluir a verificação."),
        SEP,
        txt(
            `### Situação atual\n`
            + `> **URL:** ${cfg.url ? `\`${cfg.url}\`` : "`não definida`"}\n`
            + `> **Redirect (copie e cadastre no Discord):**\n`
            + (redirect ? `\`\`\`${redirect}\`\`\`` : "```Defina a URL primeiro```")
        ),
        SEP,
        txt(
            `### Como fazer\n`
            + `**1.** Clique em **Definir URL** e digite só o nome do subdomínio, por exemplo \`minhaloja\`. Não coloque \`https://\`.\n`
            + `**2.** Copie o **Redirect** mostrado acima.\n`
            + `**3.** Cadastre ele no Discord em **OAuth2 → Redirects** (veja o passo 4 do tutorial).\n`
            + `**4.** **Reinicie o bot** para a nova URL valer.\n\n`
            + `-# Quer usar domínio próprio? Digite o domínio completo, como \`loja.meusite.com\` (precisa estar apontado para o seu bot).`
        ),
        ...(aviso ? [SEP, txt(aviso)] : []),
        SEP,
        linha(
            botao({ label: "Definir URL", id: "oc_url_set", estilo: 1, emoji: "_lapis_emoji" }),
            botao({ label: "Como cadastrar o Redirect", id: "oc_tut_3", estilo: 3, emoji: "info" })
        )
    ).with({
        components: [linha(botao({ label: "Voltar", id: "oc_config", emoji: "_back_emoji" }))],
        flags: [64]
    });
    return enviar(interaction, payload);
}

function passos(cfg) {
    const redirect = redirectDe(cfg);
    return [
        {
            titulo: "Abrir a aplicação do seu bot",
            corpo: [
                `**1.** Abra o **Discord Developer Portal** (botão abaixo) e entre com a sua conta do Discord.`,
                `**2.** Clique na aplicação do **mesmo bot** que roda esta loja.`,
                `**3.** Ainda não criou o bot? Clique em **New Application** (canto superior direito), dê um nome, aceite os termos e clique em **Create**.`,
                `> ${E("warn_emoji")} O Client ID precisa ser do **mesmo bot** que está rodando. Se você criar outro app, a verificação não vai funcionar.`,
                `-# O nome do app aparece na tela de autorização que o membro vê. Use o nome da sua loja.`
            ]
        },
        {
            titulo: "Copiar o Client ID",
            corpo: [
                `**1.** No menu da esquerda, clique em **OAuth2**.`,
                `**2.** Em **Client information**, copie o **Client ID**.`,
                `**3.** Volte aqui: **Configurar Auth → Client ID e Secret → Editar Client Id** e envie o número no chat.`,
                `-# O Client ID é o mesmo número de **General Information → Application ID**.`
            ]
        },
        {
            titulo: "Gerar o Client Secret",
            corpo: [
                `**1.** Ainda em **OAuth2**, clique em **Reset Secret** e confirme em **Yes, do it!** (pode pedir seu código 2FA).`,
                `**2.** Copie o secret **na hora**: o Discord só mostra ele uma vez.`,
                `**3.** Volte aqui: **Configurar Auth → Client ID e Secret → Editar Secret** e envie no chat.`,
                `> ${E("warn_emoji")} **Nunca compartilhe o Secret.** Quem tiver ele controla o OAuth do seu app. Se vazar, faça **Reset Secret** de novo e atualize aqui.`
            ]
        },
        {
            titulo: "Cadastrar o Redirect",
            corpo: [
                `**1.** Em **OAuth2**, role até **Redirects** e clique em **Add Redirect**.`,
                `**2.** Cole exatamente este endereço:`,
                redirect ? `\`\`\`${redirect}\`\`\`` : `\`\`\`Defina a URL primeiro (Configurar Auth → Configurar URL)\`\`\``,
                `**3.** Clique em **Save Changes**. Se o botão não aparecer, clique em qualquer lugar da tela.`,
                `> ${E("warn_emoji")} Tem que ser **idêntico**: mesmo https, mesmo domínio, sem barra no final e com \`/auth/callback\`. Qualquer diferença dá erro de redirect.`
            ]
        },
        {
            titulo: "Ajustar o Bot",
            corpo: [
                `**1.** No menu da esquerda, clique em **Bot**.`,
                `**2.** Ligue **Public Bot** e deixe **Requires OAuth2 Code Grant** **desligado**. Senão o Discord recusa o bot em servidores.`,
                `**3.** Confirme que o bot está no seu servidor com permissão de **Criar convite** e que o cargo dele fica **acima** do cargo de verificado.`,
                `-# O bot precisa dessa permissão para colocar o membro verificado de volta no servidor.`
            ]
        },
        {
            titulo: "Finalizar e testar",
            corpo: [
                `${mark(!!cfg.url, "URL definida", "URL pendente")}\n${mark(!!cfg.clientid, "Client ID definido", "Client ID pendente")}\n${mark(!!cfg.secret, "Secret definido", "Secret pendente")}\n${mark(!!cfg.role, "Cargo de verificado definido", "Cargo de verificado pendente")}`,
                `**1.** Com tudo marcado, **reinicie o bot**.`,
                `**2.** Teste a verificação com uma conta secundária.`,
                `**3.** Deu erro de redirect? Volte ao passo 4 e compare o endereço letra por letra.`
            ]
        }
    ];
}

async function tutorial(interaction, n) {
    const cfg = lerCfg();
    const lista = passos(cfg);
    const i = Math.min(Math.max(Number(n) || 0, 0), lista.length - 1);
    const p = lista[i];
    const payload = res.main(
        txt("-# Painel > Flux Cloud > Auth > Tutorial"),
        SEP,
        txt(`## ${E("info")} Tutorial Discord Developer`),
        txt(`\`${barra(i, lista.length)}\`  **Passo ${i + 1} de ${lista.length}**`),
        SEP,
        txt(`### ${i + 1}. ${p.titulo}`),
        txt(p.corpo.join("\n")),
        SEP,
        linha(
            botao({ label: "Anterior", id: `oc_tut_${i - 1}`, emoji: "_back_emoji", desabilitado: i === 0 }),
            botao({ label: i === lista.length - 1 ? "Concluir" : "Próximo", id: i === lista.length - 1 ? "oc_config" : `oc_tut_${i + 1}`, estilo: 1, emoji: i === lista.length - 1 ? "checker" : "_rigth_emoji" }),
            botao({ label: "Abrir Developer Portal", url: PORTAL })
        )
    ).with({
        components: [linha(botao({ label: "Voltar", id: "oc_config", emoji: "_back_emoji" }))],
        flags: [64]
    });
    return enviar(interaction, payload);
}

function modalUrl(cfg) {
    const { ModalBuilder, TextInputBuilder, ActionRowBuilder, TextInputStyle } = require("discord.js");
    const input = new TextInputBuilder().setCustomId("oc_url_input").setLabel("Subdomínio ou domínio").setStyle(TextInputStyle.Short)
        .setPlaceholder("minhaloja (sem https://)").setRequired(true).setMaxLength(253);
    if (cfg.url) input.setValue(String(cfg.url).replace(/^https?:\/\//, "").slice(0, 253));
    return new ModalBuilder().setCustomId("oc_url_modal").setTitle("Definir URL").addComponents(new ActionRowBuilder().addComponents(input));
}

// ───────────────────────────── roteador ─────────────────────────────
async function negar(interaction, msg) {
    const payload = { content: `${E("negative")} ${msg}`, flags: [64] };
    return (interaction.deferred || interaction.replied) ? interaction.followUp(payload) : interaction.reply(payload);
}

async function handle(interaction) {
    const cid = interaction.customId;
    if (typeof cid !== "string" || !cid.startsWith("oc_")) return;

    if (!estaAtivo()) return negar(interaction, "O Flux Cloud está desativado. Ative primeiro no menu principal.");

    if (interaction.isButton()) {
        if (cid === "oc_config") return menuConfig(interaction);
        if (cid === "oc_url") return paginaUrl(interaction);
        if (cid === "oc_url_set") return interaction.showModal(modalUrl(lerCfg()));
        if (cid.startsWith("oc_tut_")) return tutorial(interaction, cid.slice("oc_tut_".length));
        return;
    }

    if (interaction.isModalSubmit() && cid === "oc_url_modal") {
        const r = normalizarUrl(interaction.fields.getTextInputValue("oc_url_input"));
        if (!r) return negar(interaction, "URL inválida. Digite só o nome do subdomínio (ex.: `minhaloja`) ou um domínio (ex.: `loja.meusite.com`), sem `https://`.");
        salvarCfg({ url: r.url });
        let aviso = `${E("checker")} URL salva: \`${r.url}\`\n> Cadastre o Redirect no Discord e **reinicie o bot**.`;
        try {
            const feitos = atualizarHospedagem(r.subdominio);
            if (feitos.length) aviso += `\n-# Arquivo de hospedagem atualizado: ${feitos.join(", ")}.`;
        } catch (e) {
            console.error("[OpenCloud] Falha ao atualizar o arquivo de hospedagem:", e.message);
            aviso += `\n${E("warn_emoji")} Não consegui atualizar o arquivo de hospedagem. Ajuste o \`SUBDOMAIN\` manualmente.`;
        }
        return paginaUrl(interaction, aviso);
    }
}

module.exports = { principal, menuConfig, paginaUrl, tutorial, handle, normalizarUrl };
