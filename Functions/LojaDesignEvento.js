// ─────────────────────────────────────────────────────────────────────────────
// VENDA DE DESIGNERS — EVENTO DE COMPRA
//
// Anúncio público de "pedido de design pago", no mesmo molde do log de compras
// da loja (LogCompraPublico), mas com 5 estilos e personalização total:
//   embed           = embed simples (só texto)
//   container       = container (Components V2) só texto
//   embed_foto      = embed com a imagem da compra
//   container_foto  = container (Components V2) com a imagem da compra
//   so_foto         = apenas a imagem da compra (sem texto)
//
// Personalizável: título, mensagem (com variáveis), rodapé, cor, imagem de fundo
// e texto do botão. Config em /panel > Venda de Designers > Logs e Eventos.
// ─────────────────────────────────────────────────────────────────────────────
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, MessageFlags } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { EmojisHelper } = require("../DataBaseJson");
const { container } = require("../res");
const { gerarBannerLogPublico, gerarReciboCompra } = require("./BannerLogPublico");

const ESTILOS = {
    embed: { nome: "Embed", descricao: "Embed simples, só texto" },
    container: { nome: "Container", descricao: "Container (V2), só texto" },
    embed_foto: { nome: "Embed com foto", descricao: "Embed com a imagem da compra" },
    container_foto: { nome: "Container com foto", descricao: "Container (V2) com imagem e texto" },
    so_foto: { nome: "Só a foto", descricao: "Apenas a imagem da compra, sem texto" },
    personalizado: { nome: "Personalizado", descricao: "Montado no editor visual da dashboard" },
};

const PADRAO = {
    ativo: true,
    estilo: "embed",
    titulo: "Pedido de Design Pago",
    mensagem: "{emoji} O usuário {usuario} contratou **{servico}** no servidor",
    rodape: "{servidor}",
    cor: "",
    imagem: "",
    botao: "Contratar Também",
};

const VARIAVEIS = [
    "{usuario} - menciona quem comprou",
    "{servico} - serviço(s) contratado(s)",
    "{valor} - valor pago (formatado)",
    "{pedido} - código do pedido",
    "{quantidade} - quantidade de serviços",
    "{servidor} - nome do servidor",
    "{emoji} - emoji de novo pedido",
];

const E = (n) => {
    try { const v = EmojisHelper.get(n); return v && String(v).trim() ? String(v).trim() : ""; } catch { return ""; }
};
const hexOk = (c) => typeof c === "string" && /^#?[0-9a-fA-F]{6}$/.test(c.trim());
const hexNum = (c) => parseInt(String(c).trim().replace("#", ""), 16);
const urlOk = (u) => typeof u === "string" && /^https?:\/\/\S+$/i.test(u.trim());
const cortar = (s, n) => { s = String(s ?? ""); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const money = (n) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function configCompleta(salvo) {
    const cfg = { ...PADRAO, ...(salvo || {}) };
    if (!ESTILOS[cfg.estilo]) cfg.estilo = PADRAO.estilo;
    return cfg;
}

function renderizar(template, v) {
    return String(template ?? "")
        .replaceAll("{usuario}", v.usuario)
        .replaceAll("{servico}", v.servico)
        .replaceAll("{valor}", v.valor)
        .replaceAll("{pedido}", v.pedido)
        .replaceAll("{quantidade}", String(v.quantidade))
        .replaceAll("{servidor}", v.servidor)
        .replaceAll("{emoji}", v.emoji);
}

/**
 * Monta o anúncio sem enviar (serve para o envio real e para o teste em ephemeral).
 * dados = { userId, avatarURL, username, itens:[{name,price}], valor, pedido,
 *           guild, panelLink }
 * Retorna um payload pronto para channel.send() / interaction.reply().
 */
async function montarEventoCompra(salvo, dados) {
    const cfg = configCompleta(salvo);
    const nomes = (dados.itens || []).map((i) => i.name).filter(Boolean);
    const servico = nomes.length ? cortar(nomes.join(", "), 200) : "Serviço de design";
    const valorFmt = money(dados.valor);
    const guildNome = dados.guild?.name || "";

    const vars = {
        usuario: `<@${dados.userId}>`,
        servico,
        valor: valorFmt,
        pedido: dados.pedido || "",
        quantidade: nomes.length || 1,
        servidor: guildNome,
        emoji: E("neworder_emoji"),
    };
    const titulo = cortar(renderizar(cfg.titulo, vars), 200);
    const mensagem = cortar(renderizar(cfg.mensagem, vars), 3000);
    const rodape = cortar(renderizar(cfg.rodape, vars), 200);
    const itemLabel = cortar(nomes.length > 1 ? `${nomes.length} serviços` : (nomes[0] || "Serviço de design"), 60);

    const iconeServidor = (() => {
        try { return dados.guild?.iconURL?.({ extension: "png", size: 128 }) || null; } catch { return null; }
    })();

    // Botão de link para o painel público (se o texto do botão não estiver vazio)
    const botao = String(cfg.botao || "").trim();
    const row = botao && dados.panelLink
        ? new ActionRowBuilder().addComponents(new ButtonBuilder().setEmoji(eAuto("links")).setURL(dados.panelLink).setLabel(cortar(botao, 80)).setStyle(5))
        : null;
    const rows = row ? [row] : [];
    const fundo = urlOk(cfg.imagem) ? cfg.imagem.trim() : undefined;

    // Imagem gerada por canvas (cai no fundo/URL configurado se o canvas não estiver disponível)
    const gerarImagem = async (modo) => {
        try {
            if (modo === "recibo") {
                const a = await gerarReciboCompra({
                    avatarURL: dados.avatarURL, nome: dados.username, username: dados.username,
                    itemLabel, valorFormatado: valorFmt, servidorNome: guildNome,
                    guildIconURL: iconeServidor, bannerURL: fundo,
                });
                if (a) return { anexo: a, url: null };
            } else {
                const a = await gerarBannerLogPublico({
                    bannerURL: fundo, avatarURL: dados.avatarURL, username: dados.username,
                    itemLabel, valorFormatado: valorFmt, servidorNome: guildNome,
                });
                if (a) return { anexo: a, url: null };
            }
        } catch {}
        return { anexo: null, url: fundo || null };
    };
    const nomeAnexo = (a) => a?.name || "banner-compra.png";

    // ── Personalizado: a imagem vem do design salvo no editor visual da dashboard ──
    if (cfg.estilo === "personalizado") {
        try {
            const bp = require("./BannerPersonalizado");
            const anexo = await bp.gerarBannerPersonalizado(cfg.design, {
                nome: dados.username, username: dados.username, avatarURL: dados.avatarURL,
                produto: servico, campo: dados.pedido || "", quantidade: nomes.length || 1, itemLabel,
                valorFormatado: valorFmt, servidorNome: guildNome, bannerURL: fundo,
            });
            if (anexo) {
                if (!bp.normalizarDesign(cfg.design).m) return { files: [anexo], components: rows };
                const p = container(undefined,
                    { type: 12, items: [{ media: { url: `attachment://${nomeAnexo(anexo)}` }, spoiler: false }] },
                    { type: 10, content: mensagem }
                );
                p.components = [...p.components, ...rows];
                p.files = [anexo];
                p.flags = MessageFlags.IsComponentsV2;
                return p;
            }
        } catch (e) { console.error("[LojaDesign] Evento personalizado falhou:", e.message); }
        cfg.estilo = "container_foto"; // canvas indisponível ou design inválido: usa o estilo com foto padrão
    }

    // ── Só a foto ──
    if (cfg.estilo === "so_foto") {
        const img = await gerarImagem("recibo");
        if (img.anexo) return { files: [img.anexo], components: rows };
        if (img.url) return { content: img.url, components: rows }; // sem canvas: manda a imagem configurada
        // sem nenhuma imagem possível: cai para o embed texto
    }

    // ── Container (V2) ──
    if (cfg.estilo === "container" || cfg.estilo === "container_foto") {
        let img = { anexo: null, url: null };
        if (cfg.estilo === "container_foto") img = await gerarImagem("banner");
        const midia = img.anexo ? `attachment://${nomeAnexo(img.anexo)}` : img.url;

        const comps = [
            ...(midia ? [{ type: 12, items: [{ media: { url: midia }, spoiler: false }] }, { type: 14 }] : []),
            { type: 10, content: `## ${E("checker") ? E("checker") + " " : ""}${titulo}` },
            { type: 10, content: mensagem },
            { type: 14 },
            { type: 10, content: `**Serviço**\n\`${servico.replace(/`/g, "'")}\`\n**Valor pago**\n\`${valorFmt}\`` },
            ...(rodape ? [{ type: 14 }, { type: 10, content: `-# ${rodape}` }] : []),
        ];
        const payload = container(undefined, ...comps);
        // cor lateral do container (se configurada)
        if (hexOk(cfg.cor)) {
            try { payload.components[0].setAccentColor?.(hexNum(cfg.cor)); } catch {}
        }
        payload.components = [...payload.components, ...rows];
        payload.files = img.anexo ? [img.anexo] : [];
        payload.flags = MessageFlags.IsComponentsV2;
        return payload;
    }

    // ── Embed (com ou sem foto) ──
    let imagemEmbed = null;
    const files = [];
    if (cfg.estilo === "embed_foto" || cfg.estilo === "so_foto") {
        const img = await gerarImagem("banner");
        if (img.anexo) { files.push(img.anexo); imagemEmbed = `attachment://${nomeAnexo(img.anexo)}`; }
        else if (img.url) imagemEmbed = img.url;
    }

    const embed = new EmbedBuilder()
        .setColor(hexOk(cfg.cor) ? hexNum(cfg.cor) : 0x00ff00)
        .setAuthor({ name: titulo.slice(0, 256) })
        .setDescription(mensagem.slice(0, 4000))
        .addFields(
            { name: "**Serviço**", value: `\`${servico.replace(/`/g, "'")}\`` },
            { name: "**Valor pago**", value: `\`${valorFmt}\`` },
        )
        .setTimestamp();
    if (rodape) embed.setFooter({ text: rodape.slice(0, 2000), iconURL: iconeServidor || undefined });
    if (iconeServidor) embed.setThumbnail(iconeServidor);
    if (imagemEmbed) embed.setImage(imagemEmbed);

    return { embeds: [embed], components: rows, files };
}

/** Envia o anúncio no canal. Nunca lança erro (não pode atrapalhar o pedido). */
async function enviarEventoCompra(client, canalId, salvo, dados) {
    try {
        const cfg = configCompleta(salvo);
        if (!cfg.ativo || !canalId) return false;
        const canal = await client.channels.fetch(canalId).catch(() => null);
        if (!canal?.isTextBased?.()) return false;
        const payload = await montarEventoCompra(cfg, dados);
        await canal.send(payload);
        return true;
    } catch (e) {
        console.error("[LojaDesign] Evento de compra:", e.message);
        return false;
    }
}

module.exports = { ESTILOS, PADRAO, VARIAVEIS, configCompleta, montarEventoCompra, enviarEventoCompra };
