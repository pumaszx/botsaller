/**
 * Boas-vindas visuais: Embed, Container (V2), Foto (banner gerado) ou Texto simples.
 * Configuracao global em `Entradas.visual`; mensagem e tempo continuam por canal (`Entradas.canaisConfig`).
 * Fundo da imagem/banner: URL configurada > (se tiver cor, so a cor) > banner do servidor > padrao.
 */
const {
    EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder,
    ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags,
} = require("discord.js");
const { configuracao } = require("../DataBaseJson");
const { eAuto } = require("./EmojiAuto");

let canvasLib = null;
try { canvasLib = require("@napi-rs/canvas"); } catch {}

const FLAG_V2 = MessageFlags.IsComponentsV2;
const KEY = "Entradas.visual";
const PADRAO = {
    estilo: "embed", titulo: "Bem-vindo(a)!", subtitulo: "", pillEsq: "BEM-VINDO(A)", pillDir: "MEMBRO NOVO",
    cor: "", banner: "", avatar: true, info: true, id: true, pingar: false,
};
const MSG_PADRAO = "Seja bem-vindo(a) {member} ao **{guildname}**!";
const ESTILOS = { embed: "Embed", container: "Container (V2)", foto: "Foto (banner com imagem)", texto: "Texto simples" };

const lerVisual = () => { const v = configuracao.get(KEY); return { ...PADRAO, ...(v && typeof v === "object" ? v : {}) }; };
const salvarVisual = (patch) => configuracao.set(KEY, { ...lerVisual(), ...patch });
const corInt = (c) => (/^#?[0-9a-fA-F]{6}$/.test(String(c || "").trim()) ? parseInt(String(c).trim().replace("#", ""), 16) : null);
const urlOk = (u) => { try { const x = new URL(u); return (x.protocol === "https:" || x.protocol === "http:") && !/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0)/i.test(x.hostname); } catch { return false; } };

function vars(txt, member) {
    return String(txt || "")
        .replace(/\{member\}/g, `<@${member.id}>`)
        .replace(/\{user\}/g, member.displayName || member.user.username)
        .replace(/\{username\}/g, member.user.username)
        .replace(/\{userid\}/g, member.id)
        .replace(/\{guildname\}/g, member.guild.name)
        .replace(/\{count\}/g, String(member.guild.memberCount));
}

// Fundo: URL > cor (sem imagem) > banner do servidor > nada
function fundoUrl(guild, v) {
    if (v.banner && urlOk(v.banner)) return v.banner;
    if (corInt(v.cor) !== null) return null;
    return guild.bannerURL?.({ size: 1024, extension: "png" }) || guild.splashURL?.({ size: 1024, extension: "png" }) || null;
}

const cacheImg = new Map();
async function baixar(url) {
    if (cacheImg.has(url)) return cacheImg.get(url);
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    try {
        const r = await fetch(url, { signal: ctl.signal });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > 8 * 1024 * 1024) throw new Error("imagem maior que 8MB");
        if (cacheImg.size >= 6) cacheImg.delete(cacheImg.keys().next().value);
        cacheImg.set(url, buf);
        return buf;
    } finally { clearTimeout(t); }
}

function rr(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

async function gerarCard(member, v) {
    if (!canvasLib) return null;
    try {
        const { createCanvas, loadImage } = canvasLib;
        const W = 1200, H = 420;
        const cv = createCanvas(W, H), ctx = cv.getContext("2d");
        const acc = corInt(v.cor) !== null ? `#${String(v.cor).replace("#", "").toLowerCase()}` : "#3aa0e0";

        // fundo
        const url = fundoUrl(member.guild, v);
        let bg = null;
        if (url) { try { bg = await loadImage(await baixar(url)); } catch (e) { console.error("[BoasVindas] fundo:", e.message); } }
        if (bg) {
            const s = Math.max(W / bg.width, H / bg.height), w = bg.width * s, h = bg.height * s;
            ctx.drawImage(bg, (W - w) / 2, (H - h) / 2, w, h);
        } else {
            const g = ctx.createLinearGradient(0, 0, W, H);
            if (corInt(v.cor) !== null) { g.addColorStop(0, acc); g.addColorStop(1, "#0b0f1a"); } else { g.addColorStop(0, "#1a1a2e"); g.addColorStop(1, "#16213e"); }
            ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        }
        const sh = ctx.createLinearGradient(0, 0, W, 0);
        sh.addColorStop(0, "rgba(0,0,0,0.65)"); sh.addColorStop(0.6, "rgba(0,0,0,0.3)"); sh.addColorStop(1, "rgba(0,0,0,0.15)");
        ctx.fillStyle = sh; ctx.fillRect(0, 0, W, H);

        const FONT = "Arial, 'DejaVu Sans', sans-serif";
        // barra lateral
        ctx.fillStyle = acc; rr(ctx, 34, 70, 10, 280, 5); ctx.fill();

        // pills
        const pill = (txt, x, y, alignRight) => {
            ctx.font = `28px ${FONT}`; const w = ctx.measureText(txt).width + 44, px = alignRight ? x - w : x;
            ctx.fillStyle = "rgba(10,25,45,0.65)"; rr(ctx, px, y, w, 48, 24); ctx.fill();
            ctx.lineWidth = 2; ctx.strokeStyle = acc; ctx.stroke();
            ctx.fillStyle = "#ffffff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(txt, px + w / 2, y + 25);
        };
        if (v.pillEsq) pill(vars(v.pillEsq, member).toUpperCase().slice(0, 24), 62, 28, false);
        if (v.pillDir) pill(vars(v.pillDir, member).toUpperCase().slice(0, 24), W - 55, 28, true);

        // avatar
        let tx = 70;
        if (v.avatar) {
            const cx = 195, cy = 215, r = 100;
            ctx.beginPath(); ctx.arc(cx, cy, r + 7, 0, Math.PI * 2); ctx.fillStyle = acc; ctx.fill();
            try {
                const av = await loadImage(await baixar(member.displayAvatarURL({ extension: "png", size: 256, forceStatic: true })));
                ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(av, cx - r, cy - r, r * 2, r * 2); ctx.restore();
            } catch { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = "#5865F2"; ctx.fill(); }
            tx = 345;
        }

        // textos
        ctx.textAlign = "left"; ctx.textBaseline = "alphabetic"; ctx.fillStyle = "#ffffff";
        const nome = member.displayName || member.user.username;
        let fs = 96; const maxW = W - tx - 40;
        ctx.font = `bold ${fs}px ${FONT}`;
        while (ctx.measureText(nome).width > maxW && fs > 36) { fs -= 4; ctx.font = `bold ${fs}px ${FONT}`; }
        ctx.fillText(nome, tx, 215);
        let y = 215;
        if (v.id) { ctx.font = `bold 32px ${FONT}`; ctx.fillText("id do usuario", tx, y += 48); ctx.fillText(member.id, tx, y += 38); }
        ctx.fillStyle = "rgba(255,255,255,0.45)"; ctx.fillRect(tx, 345, Math.min(450, maxW), 2);
        ctx.fillStyle = "#e6e6e6"; ctx.font = `28px ${FONT}`;
        ctx.fillText(vars(v.subtitulo || "{guildname}", member).slice(0, 60), tx, 385);
        return cv.toBuffer("image/png");
    } catch (e) { console.error("[BoasVindas] card:", e.message); return null; }
}

/** Monta a mensagem de um canal. `cache` guarda o card para reaproveitar entre canais. */
async function montarMensagem(member, canalCfg = {}, v = lerVisual(), cache = {}) {
    const guild = member.guild;
    const texto = vars(canalCfg.msg || MSG_PADRAO, member);
    const cor = corInt(v.cor) ?? 0x5865F2;
    const ts = Math.floor(member.user.createdTimestamp / 1000);
    const titulo = vars(v.titulo, member);
    const rodape = vars(v.subtitulo, member);
    const mencao = v.pingar ? { content: `<@${member.id}>`, allowedMentions: { users: [member.id] } } : { allowedMentions: { parse: [] } };
    const avatarUrl = member.displayAvatarURL({ extension: "png", size: 256 });
    let estilo = v.estilo;

    if (estilo === "texto") return { content: texto, allowedMentions: { users: [member.id] } };

    if (estilo === "container") {
        const url = fundoUrl(guild, v);
        const corpo = [{ type: 10, content: `## ${titulo}\n${texto}` }];
        const comps = [];
        if (url) comps.push({ type: 12, items: [{ media: { url } }] });
        comps.push(v.avatar ? { type: 9, components: corpo, accessory: { type: 11, media: { url: avatarUrl } } } : corpo[0]);
        const info = [];
        if (v.info) info.push(`> **Conta criada:** <t:${ts}:R>`, `> **Membros agora:** ${guild.memberCount}`);
        if (v.id) info.push(`> **ID:** \`${member.id}\``);
        if (info.length) comps.push({ type: 14 }, { type: 10, content: info.join("\n") });
        if (rodape) comps.push({ type: 14 }, { type: 10, content: `-# ${rodape}` });
        return { flags: FLAG_V2, components: [{ type: 17, accent_color: cor, components: comps }], allowedMentions: { users: [member.id] } };
    }

    // embed e foto
    const emb = new EmbedBuilder().setColor(cor).setDescription(texto).setTimestamp();
    let files;
    if (estilo === "foto") {
        if (cache.card === undefined) cache.card = await gerarCard(member, v);
        if (cache.card) { files = [new AttachmentBuilder(cache.card, { name: "bemvindo.png" })]; emb.setImage("attachment://bemvindo.png"); }
        else estilo = "embed"; // sem canvas/imagem: cai para embed normal
    }
    if (estilo === "embed") {
        emb.setAuthor({ name: guild.name, iconURL: guild.iconURL?.() || undefined }).setTitle(titulo.slice(0, 256));
        if (v.avatar) emb.setThumbnail(avatarUrl);
        const url = fundoUrl(guild, v);
        if (url) emb.setImage(url);
        const campos = [];
        if (v.info) campos.push({ name: "Conta criada", value: `<t:${ts}:R>`, inline: true }, { name: "Membros agora", value: `**${guild.memberCount}**`, inline: true });
        if (v.id) campos.push({ name: "ID", value: `\`${member.id}\``, inline: true });
        if (campos.length) emb.addFields(campos);
    }
    if (rodape && estilo !== "foto") emb.setFooter({ text: rodape.slice(0, 2048) });
    return { ...mencao, embeds: [emb], ...(files ? { files } : {}) };
}

/** Chamado no guildMemberAdd: envia em todos os canais configurados. */
async function enviarBoasVindas(member, client) {
    const v = lerVisual();
    const canais = configuracao.get("Entradas.canaisConfig");
    let lista = [];
    if (Array.isArray(canais) && canais.length) lista = canais;
    else {
        const ids = configuracao.get("Entradas.channelid"), msg = configuracao.get("Entradas.msg");
        if (msg && Array.isArray(ids)) lista = ids.map((id) => ({ id, msg, tempo: configuracao.get("Entradas.tempo") || 0 }));
    }
    const cache = {};
    for (const cfg of lista) {
        try {
            const canal = client.channels.cache.get(cfg.id);
            if (!canal || !String(cfg.msg || "").trim()) continue;
            const m = await canal.send(await montarMensagem(member, cfg, v, cache));
            if (cfg.tempo > 0) setTimeout(() => m.delete().catch(() => {}), cfg.tempo * 1000);
        } catch (e) { console.error("[BoasVindas] envio:", e.message); }
    }
}

// ───────────────────────────── painel de personalizacao ─────────────────────────────
const bt = (id, label, style, emoji) => { const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style); const e = emoji && eAuto(emoji); if (e) b.setEmoji(e); return b; };
const cut = (s, n = 45) => { s = String(s || ""); return s.length > n ? s.slice(0, n) + "..." : s; };

async function PainelVisual(interaction) {
    const { res } = require("../res");
    const v = lerVisual();
    const sim = (x) => (x ? "Sim" : "Nao");
    const fundoTxt = v.banner ? `\`${cut(v.banner)}\`` : corInt(v.cor) !== null ? "so a cor" : "banner do servidor";
    const select = new StringSelectMenuBuilder().setCustomId("bv_visual_estilo").setPlaceholder("Tipo de mensagem").addOptions(
        Object.entries(ESTILOS).map(([value, label]) => ({ label, value, default: v.estilo === value })));
    const tg = (id, nome, on) => bt(id, `${nome}: ${sim(on)}`, on ? 3 : 2, on ? "ligado" : "desligado");
    const payload = res.main(
        { type: 10, content: `-# Painel > Boas Vindas > Visual` },
        { type: 14 },
        { type: 10, content: `### Visual da mensagem de boas-vindas\n> **Tipo:** ${ESTILOS[v.estilo]}\n> **Titulo:** ${cut(vars(v.titulo, { id: "0", user: { username: "usuario" }, displayName: "usuario", guild: { name: "Servidor", memberCount: 0 } }))}\n> **Rodape/subtitulo:** ${v.subtitulo ? cut(v.subtitulo) : "*nome do servidor (foto) / nenhum*"}\n> **Textos da foto:** \`${v.pillEsq || "-"}\` e \`${v.pillDir || "-"}\`\n> **Cor:** ${corInt(v.cor) !== null ? `\`#${String(v.cor).replace("#", "").toUpperCase()}\`` : "*padrao*"}\n> **Fundo/banner:** ${fundoTxt}` },
        { type: 14 },
        { type: 10, content: `**Variaveis:** \`{member}\` mencao, \`{user}\` nome, \`{username}\`, \`{userid}\`, \`{guildname}\`, \`{count}\`\n-# Fundo: URL do banner > so a cor > banner do servidor. A mensagem de cada canal continua em Adicionar Canal.` },
    ).with({
        components: [
            new ActionRowBuilder().addComponents(select),
            new ActionRowBuilder().addComponents(bt("bv_visual_textos", "Textos", 1, "_lapis_emoji"), bt("bv_visual_aparencia", "Cor e Banner", 1, "photo_emoji"), bt("bv_visual_preview", "Pre-visualizar", 3, "checker")),
            new ActionRowBuilder().addComponents(tg("bv_visual_t_avatar", "Avatar", v.avatar), tg("bv_visual_t_info", "Info", v.info), tg("bv_visual_t_id", "ID", v.id), tg("bv_visual_t_pingar", "Ping", v.pingar)),
            new ActionRowBuilder().addComponents(bt("bv_visual_reset", "Restaurar padrao", 4, "_trash_emoji"), bt("bv_visual_voltar", "Voltar", 2, "_back_emoji")),
        ],
        flags: [64],
    });
    if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
    if (typeof interaction.isFromMessage === "function" && interaction.isFromMessage()) return interaction.update(payload);
    if (typeof interaction.isMessageComponent === "function" && interaction.isMessageComponent()) return interaction.update(payload);
    return interaction.reply(payload);
}

const campo = (id, label, valor, ph, max, req = false) => new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setRequired(req).setMaxLength(max).setPlaceholder(ph).setValue(String(valor || "").slice(0, max)));

async function HandleVisual(interaction, client) {
    const cid = interaction.customId;
    const erro = (t) => interaction.reply({ content: t, flags: [64] });

    if (interaction.isStringSelectMenu?.() && cid === "bv_visual_estilo") {
        const e = interaction.values[0];
        if (ESTILOS[e]) salvarVisual({ estilo: e });
        return PainelVisual(interaction);
    }
    if (interaction.isButton?.()) {
        if (cid === "bv_visual") return PainelVisual(interaction);
        if (cid === "bv_visual_voltar") return require("./MensagemBemVindo").msgbemvindo(interaction, client);
        if (cid === "bv_visual_reset") { configuracao.set(KEY, {}); return PainelVisual(interaction); }
        const t = /^bv_visual_t_(avatar|info|id|pingar)$/.exec(cid);
        if (t) { salvarVisual({ [t[1]]: !lerVisual()[t[1]] }); return PainelVisual(interaction); }
        if (cid === "bv_visual_textos") {
            const v = lerVisual();
            return interaction.showModal(new ModalBuilder().setCustomId("bv_modal_textos").setTitle("Textos da boas-vindas").addComponents(
                campo("titulo", "Titulo", v.titulo, "Bem-vindo(a)!", 100, true),
                campo("subtitulo", "Rodape / subtitulo (vazio = padrao)", v.subtitulo, "Ex: Leia as regras em #regras", 100),
                campo("pillEsq", "Etiqueta esquerda da foto (vazio = sem)", v.pillEsq, "BEM-VINDO(A)", 24),
                campo("pillDir", "Etiqueta direita da foto (vazio = sem)", v.pillDir, "MEMBRO NOVO", 24)));
        }
        if (cid === "bv_visual_aparencia") {
            const v = lerVisual();
            return interaction.showModal(new ModalBuilder().setCustomId("bv_modal_aparencia").setTitle("Cor e banner").addComponents(
                campo("cor", "Cor em HEX (vazio = padrao)", v.cor, "#5865F2", 7),
                campo("banner", "URL do banner (vazio = servidor)", v.banner, "https://.../banner.png", 400)));
        }
        if (cid === "bv_visual_preview") {
            await interaction.deferReply({ flags: [64] });
            try {
                const cfg = (configuracao.get("Entradas.canaisConfig") || [])[0] || {};
                const p = await montarMensagem(interaction.member, cfg, lerVisual(), {});
                const fl = (p.flags || 0) | 64;
                const { allowedMentions, ...rest } = p;
                return interaction.editReply({ ...rest, ...(p.flags ? { flags: fl } : {}), allowedMentions: { parse: [] } });
            } catch (e) { return interaction.editReply({ content: `Nao consegui gerar a previa: \`${e.message}\`` }); }
        }
    }
    if (interaction.isModalSubmit?.()) {
        if (cid === "bv_modal_textos") {
            const g = (k) => interaction.fields.getTextInputValue(k).trim();
            salvarVisual({ titulo: g("titulo") || PADRAO.titulo, subtitulo: g("subtitulo"), pillEsq: g("pillEsq"), pillDir: g("pillDir") });
            return PainelVisual(interaction);
        }
        if (cid === "bv_modal_aparencia") {
            const cor = interaction.fields.getTextInputValue("cor").trim(), banner = interaction.fields.getTextInputValue("banner").trim();
            if (cor && corInt(cor) === null) return erro("Cor invalida. Use HEX com 6 digitos, ex: `#5865F2`.");
            if (banner && !urlOk(banner)) return erro("URL invalida. Use um link `https://` direto para a imagem.");
            salvarVisual({ cor: cor ? `#${cor.replace("#", "").toUpperCase()}` : "", banner });
            return PainelVisual(interaction);
        }
    }
}

const ehVisual = (cid) => typeof cid === "string" && (cid === "bv_visual" || cid.startsWith("bv_visual_") || cid === "bv_modal_textos" || cid === "bv_modal_aparencia");

module.exports = { montarMensagem, enviarBoasVindas, PainelVisual, HandleVisual, ehVisual, lerVisual };
