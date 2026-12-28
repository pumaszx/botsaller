// ─────────────────────────────────────────────────────────────────────────────
// SISTEMA 2FA (gerador de código de autenticação em duas etapas)
//
// /panel > Extras > Sistema 2FA
//   - Painel de configuração (só quem está em perms): textos, botão, banner,
//     canal, pré-visualização e envio/atualização do painel.
//   - Painel público: botão "Pegar código" -> modal pedindo a chave 2FA ->
//     o código (TOTP, RFC 6238) é calculado na hora e mostrado SÓ para quem clicou.
//   - A chave informada NUNCA é salva, registrada em log nem guardada em memória:
//     ela existe apenas durante o cálculo.
//   - Aceita a chave em Base32 (com espaços, hífens ou minúsculas) ou o link
//     "otpauth://totp/..." completo (lê secret, digits, period e algorithm).
// ─────────────────────────────────────────────────────────────────────────────
const crypto = require("crypto");
const { eAutoBotao } = require("./EmojiAuto");
const {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType,
    ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags,
} = require("discord.js");
const { configuracao, EmojisHelper } = require("../DataBaseJson");
const { res } = require("../res");
const { getPermissions } = require("./PermissionsCache.js");

// ── Constantes ───────────────────────────────────────────────────────────────
const CFG = "sistema2fa";
const ID_MENU_EXTRAS = "painelsistema2fa"; // value da opcao no menu "Extras" do /panel
const COOLDOWN_MS = 3000;
const ESPERA_MINIMA_S = 4; // se faltarem menos segundos que isso para o codigo expirar, espera o proximo

const PADRAO = {
    titulo: "Autenticação em duas etapas (2FA)",
    descricao: "Clique no botão abaixo, informe sua chave de segurança e receba na hora o código de verificação.",
    aviso: "Sua chave não fica salva: o código é calculado na hora e mostrado apenas para você.",
    botao: "Pegar código",
};

const cooldown = new Map(); // userId -> timestamp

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
    try { return new URL(String(u).trim()).protocol === "https:"; } catch { return false; }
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

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// ── TOTP (RFC 6238) ──────────────────────────────────────────────────────────
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const ALGORITMOS = { SHA1: "sha1", SHA256: "sha256", SHA512: "sha512" };

function base32Decode(texto) {
    let bits = 0;
    let acumulado = 0;
    const saida = [];
    for (const ch of texto) {
        const idx = BASE32.indexOf(ch);
        if (idx === -1) return null;
        acumulado = (acumulado << 5) | idx;
        bits += 5;
        if (bits >= 8) {
            saida.push((acumulado >>> (bits - 8)) & 0xff);
            bits -= 8;
        }
    }
    return Buffer.from(saida);
}

/**
 * Le o que o usuario colou e devolve { secret: Buffer, digits, period, algoritmo } ou { erro }.
 * Aceita Base32 puro (com espacos/hifens/minusculas/padding) ou um link otpauth://.
 */
function interpretarChave(entrada) {
    let bruto = String(entrada || "").trim();
    if (!bruto) return { erro: "Informe a sua chave 2FA." };

    let digits = 6;
    let period = 30;
    let algoritmo = "sha1";

    if (/^otpauth:\/\//i.test(bruto)) {
        let url;
        try { url = new URL(bruto); } catch { return { erro: "O link `otpauth://` informado é inválido." }; }
        if (url.hostname.toLowerCase() !== "totp") return { erro: "Só chaves do tipo **TOTP** (código por tempo) são suportadas." };
        const p = url.searchParams;
        bruto = p.get("secret") || "";
        if (!bruto) return { erro: "O link informado não tem o parâmetro `secret`." };

        const d = parseInt(p.get("digits") || "6", 10);
        if (d === 6 || d === 7 || d === 8) digits = d;
        const per = parseInt(p.get("period") || "30", 10);
        if (Number.isFinite(per) && per >= 5 && per <= 120) period = per;
        const alg = ALGORITMOS[String(p.get("algorithm") || "SHA1").toUpperCase()];
        if (alg) algoritmo = alg;
    }

    const limpa = bruto.replace(/[\s\-_.]/g, "").replace(/=+$/g, "").toUpperCase();
    if (limpa.length < 8) return { erro: "A chave está muito curta. Copie a chave completa do site/app." };
    if (limpa.length > 128) return { erro: "A chave está muito longa." };
    if (!/^[A-Z2-7]+$/.test(limpa)) {
        return { erro: "Chave inválida. Ela deve ter só letras **A-Z** e números **2-7** (o formato Base32 usado pelos apps de 2FA)." };
    }

    const secret = base32Decode(limpa);
    if (!secret || !secret.length) return { erro: "Não consegui ler essa chave. Confira se copiou ela inteira." };

    return { secret, digits, period, algoritmo };
}

function gerarTOTP({ secret, digits, period, algoritmo }, agoraMs = Date.now()) {
    const passo = Math.floor(agoraMs / 1000 / period);
    const contador = Buffer.alloc(8);
    contador.writeBigUInt64BE(BigInt(passo));

    const hmac = crypto.createHmac(algoritmo, secret).update(contador).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const bin = ((hmac[offset] & 0x7f) << 24)
        | ((hmac[offset + 1] & 0xff) << 16)
        | ((hmac[offset + 2] & 0xff) << 8)
        | (hmac[offset + 3] & 0xff);

    const codigo = String(bin % 10 ** digits).padStart(digits, "0");
    const expiraEm = (passo + 1) * period; // timestamp em segundos
    return { codigo, expiraEm, restante: expiraEm - agoraMs / 1000 };
}

// ── Painel PÚBLICO ───────────────────────────────────────────────────────────
function montarPainelPublico() {
    const banner = get("banner");
    const aviso2fa = configuracao.get(`${CFG}.avisoVazio`) ? "" : valor("aviso");

    const componentes = [];
    if (banner && urlValida(banner)) {
        componentes.push({ type: 12, items: [{ media: { url: banner }, spoiler: false }] }, { type: 14 });
    }

    componentes.push(
        { type: 10, content: `## ${valor("titulo")}\n${valor("descricao")}` },
        { type: 14 },
    );
    if (aviso2fa) componentes.push({ type: 10, content: `-# ${aviso2fa}` });

    // O botao fica DENTRO do container (igual ao print), por isso entra como componente.
    componentes.push({
        type: 1,
        components: [btn("twofa_abrir", valor("botao"), ButtonStyle.Secondary, "codigo").toJSON()],
    });

    return res.main(...componentes);
}

// ── Painel de CONFIGURAÇÃO (admin) ───────────────────────────────────────────
async function PainelSistema2FA(interaction, client, mensagemAviso) {
    const canal = get("canal");
    const msgId = get("msgId");
    const msgCanal = get("msgCanal");
    const publicado = !!(msgId && msgCanal);

    const linkMsg = publicado && interaction.guildId
        ? `[ver mensagem](https://discord.com/channels/${interaction.guildId}/${msgCanal}/${msgId})`
        : "`Ainda não enviado`";

    const resumoCfg =
        `> **Canal do painel:** ${canal ? `<#${canal}>` : "`Não configurado`"}\n` +
        `> **Painel publicado:** ${linkMsg}\n` +
        `> **Título:** \`${resumo(valor("titulo"), 50)}\`\n` +
        `> **Botão:** \`${resumo(valor("botao"), 25)}\`\n` +
        `> **Banner:** ${get("banner") ? "`Definido`" : "`Nenhum`"}`;

    const row1 = new ActionRowBuilder().addComponents(
        btn("twofa_cfg_textos", "Editar Textos", ButtonStyle.Secondary, "_settings_emoji"),
        btn("twofa_cfg_canal", "Canal", ButtonStyle.Secondary, "logss"),
        btn("twofa_cfg_preview", "Pré-visualizar", ButtonStyle.Secondary),
    );
    const row2 = new ActionRowBuilder().addComponents(
        btn("twofa_cfg_reset", "Restaurar Padrão", ButtonStyle.Danger),
        btn("twofa_cfg_enviar", publicado ? "Atualizar Painel" : "Enviar Painel", ButtonStyle.Success, "ligado"),
        btn("voltar00", "Voltar", ButtonStyle.Secondary, "_back_emoji"),
    );

    const payload = res.main(
        { type: 10, content: "-# Painel > Extras > Sistema 2FA" },
        { type: 14 },
        { type: 10, content: "### Sistema 2FA\nOs membros colam a chave 2FA e recebem o código de verificação na hora, só para eles." },
        { type: 14 },
        { type: 10, content: resumoCfg },
        { type: 14 },
        { type: 10, content: mensagemAviso ? mensagemAviso : "-# A chave informada pelo membro nunca é salva: o código é calculado na hora." },
    ).with({ components: [row1, row2], flags: [64] });

    try {
        if (interaction.message) return await interaction.update(payload);
        return await interaction.reply(payload);
    } catch (e) {
        console.error("[Sistema2FA] Erro ao abrir painel:", e.message);
        try { await interaction.reply(aviso(`${E("negative")} Erro ao abrir o painel.`)); } catch {}
    }
}

async function telaCanal(interaction) {
    return interaction.update(res.main(
        { type: 10, content: "-# Painel > Extras > Sistema 2FA > Canal" },
        { type: 14 },
        { type: 10, content: "### Selecione o canal onde o painel será enviado" },
    ).with({
        components: [
            new ActionRowBuilder().addComponents(
                new ChannelSelectMenuBuilder()
                    .setCustomId("twofa_sel_canal")
                    .setPlaceholder("Canal do painel...")
                    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
            ),
            new ActionRowBuilder().addComponents(btn("twofa_cfg_voltar", "Voltar", ButtonStyle.Secondary, "_back_emoji")),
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
        .setCustomId("twofa_modal_textos")
        .setTitle("Textos do painel 2FA")
        .addComponents(
            campo("titulo", "Título", TextInputStyle.Short, 100, valor("titulo")),
            campo("descricao", "Descrição", TextInputStyle.Paragraph, 500, valor("descricao")),
            campo("aviso", "Aviso pequeno (vazio = sem aviso)", TextInputStyle.Paragraph, 300,
                get("aviso") ?? (configuracao.get(`${CFG}.avisoVazio`) ? "" : PADRAO.aviso), { obrigatorio: false }),
            campo("botao", "Texto do botão", TextInputStyle.Short, 40, valor("botao")),
            campo("banner", "URL do banner (https, opcional)", TextInputStyle.Short, 500, get("banner"), { obrigatorio: false, placeholder: "https://..." }),
        );
}

async function enviarOuAtualizarPainel(interaction, client) {
    const canalId = get("canal");
    if (!canalId) return PainelSistema2FA(interaction, client, `${E("negative")} Selecione o **canal** do painel antes de enviar.`);

    let canal;
    try { canal = await client.channels.fetch(canalId); } catch {}
    if (!canal || !canal.isTextBased()) return PainelSistema2FA(interaction, client, `${E("negative")} Não consegui acessar o canal <#${canalId}>. Confira se o bot tem permissão.`);

    const payload = montarPainelPublico();
    const msgId = get("msgId");
    const msgCanal = get("msgCanal");

    try {
        // Mesmo canal e mensagem ainda existe: só edita.
        if (msgId && msgCanal === canalId) {
            const antiga = await canal.messages.fetch(msgId).catch(() => null);
            if (antiga) {
                await antiga.edit(payload);
                return PainelSistema2FA(interaction, client, `${E("checker")} Painel **atualizado** em <#${canalId}>.`);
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
        return PainelSistema2FA(interaction, client, `${E("checker")} Painel **enviado** em <#${canalId}>.`);
    } catch (e) {
        return PainelSistema2FA(interaction, client, `${E("negative")} Erro ao enviar: \`${String(e.message).slice(0, 150)}\``);
    }
}

// ── Fluxo público: botão -> modal -> código ──────────────────────────────────
async function abrirModalChave(interaction) {
    if (emCooldown(interaction.user.id)) {
        return interaction.reply(aviso(`${E("negative")} Aguarde alguns segundos antes de usar de novo.`));
    }
    const modal = new ModalBuilder()
        .setCustomId("twofa_modal_chave")
        .setTitle("Código 2FA")
        .addComponents(
            campo("chave", "Cole a sua chave 2FA", TextInputStyle.Short, 300, null, {
                placeholder: "Ex.: JBSW Y3DP EHPK 3PXP",
            }),
        );
    return interaction.showModal(modal);
}

async function entregarCodigo(interaction) {
    // A chave so existe nesta variavel local; nada e salvo nem logado.
    const entrada = interaction.fields.getTextInputValue("chave");
    const lida = interpretarChave(entrada);

    if (lida.erro) {
        return interaction.reply(aviso(`${E("negative")} ${lida.erro}`));
    }

    await interaction.deferReply({ flags: [64] });

    let totp = gerarTOTP(lida);
    // Codigo prestes a expirar: espera a virada para entregar um codigo que ainda sirva.
    if (totp.restante < ESPERA_MINIMA_S) {
        await dormir(Math.ceil(totp.restante * 1000) + 300);
        totp = gerarTOTP(lida);
    }

    const espaco = lida.digits === 8 ? 4 : 3;
    const formatado = `${totp.codigo.slice(0, espaco)} ${totp.codigo.slice(espaco)}`;

    await interaction.editReply(res.main(
        { type: 10, content: `### ${E("checker") ? E("checker") + " " : ""}Seu código 2FA` },
        { type: 14 },
        { type: 10, content: `# \`${formatado}\`` },
        { type: 10, content: `Expira <t:${totp.expiraEm}:R> (a cada ${lida.period}s um novo código é gerado).` },
        { type: 14 },
        { type: 10, content: "-# Só você vê esta mensagem. Se o código expirar, clique em **Pegar código** de novo." },
    ).with({ flags: [64] }));
}

// ── Roteador de interações ───────────────────────────────────────────────────
async function HandleSistema2FA(interaction, client) {
    const cid = interaction.customId;
    if (!cid) return false;

    // Publico (qualquer pessoa)
    if (interaction.isButton() && cid === "twofa_abrir") { await abrirModalChave(interaction); return true; }
    if (interaction.isModalSubmit() && cid === "twofa_modal_chave") { await entregarCodigo(interaction); return true; }

    // Daqui para baixo: so admin
    const ehNosso = cid === ID_MENU_EXTRAS || cid.startsWith("twofa_cfg_") || cid.startsWith("twofa_sel_") || cid.startsWith("twofa_modal_");
    if (!ehNosso) return false;

    if (!(await ehAdmin(interaction.user.id))) {
        try { await interaction.reply(aviso(`${E("negative")} Você não possui permissão para usar esse painel.`)); } catch {}
        return true;
    }

    if (interaction.isButton()) {
        if (cid === ID_MENU_EXTRAS || cid === "twofa_cfg_voltar") return (await PainelSistema2FA(interaction, client), true);
        if (cid === "twofa_cfg_textos") return (await interaction.showModal(modalTextos()), true);
        if (cid === "twofa_cfg_canal") return (await telaCanal(interaction), true);
        if (cid === "twofa_cfg_preview") {
            await interaction.reply({ ...montarPainelPublico(), flags: EPHEMERAL_V2 });
            return true;
        }
        if (cid === "twofa_cfg_reset") {
            ["titulo", "descricao", "aviso", "avisoVazio", "botao", "banner"].forEach(del);
            return (await PainelSistema2FA(interaction, client, `${E("checker")} Textos e visual restaurados para o padrão. Use **Atualizar Painel** para refletir no canal.`), true);
        }
        if (cid === "twofa_cfg_enviar") {
            await enviarOuAtualizarPainel(interaction, client);
            return true;
        }
    }

    if (interaction.isAnySelectMenu() && cid === "twofa_sel_canal") {
        set("canal", interaction.values[0]);
        await PainelSistema2FA(interaction, client, `${E("checker")} Canal definido: <#${interaction.values[0]}>.`);
        return true;
    }

    if (interaction.isModalSubmit() && cid === "twofa_modal_textos") {
        const f = (id) => interaction.fields.getTextInputValue(id).trim();
        const campos = { titulo: f("titulo"), descricao: f("descricao"), botao: f("botao") };
        for (const [k, v] of Object.entries(campos)) { if (v) set(k, v); else del(k); }

        const avisoTxt = f("aviso");
        if (avisoTxt) { set("aviso", avisoTxt); del("avisoVazio"); }
        else { del("aviso"); set("avisoVazio", true); }

        const banner = f("banner");
        let msg = `${E("checker")} Textos salvos. Use **Atualizar Painel** para refletir no canal.`;
        if (!banner) del("banner");
        else if (urlValida(banner)) set("banner", banner);
        else msg = `${E("negative")} URL do banner inválida (precisa começar com https://). O restante foi salvo.`;
        return (await PainelSistema2FA(interaction, client, msg), true);
    }

    return false;
}

module.exports = {
    PainelSistema2FA,
    HandleSistema2FA,
    montarPainelPublico,
    interpretarChave,
    gerarTOTP,
    ID_MENU_EXTRAS,
};
