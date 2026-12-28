// ─────────────────────────────────────────────────────────────────────────────
// !logs @usuario  (somente administradores e suporte)
//
// Abre um card (Components V2) com um select menu:
//   - Últimas compras  -> pedidos pagos do usuário (base: estatisticas)
//   - Últimos tickets  -> tickets abertos agora + histórico de tickets fechados.
//                         A categoria do ticket é o produto da compra.
//                         Um segundo select baixa o transcript (HTML) de um ticket antigo.
//
// Comando:  Eventos/Sistema De Mensagens/logsComando.js
// Cliques:  Eventos/Sistema De Configuracao/logsInteracao.js
// Histórico: Functions/TicketHistorico.js (gravado ao fechar o ticket)
// ─────────────────────────────────────────────────────────────────────────────
const { AttachmentBuilder, MessageFlags } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { estatisticas, EmojisHelper } = require("../DataBaseJson");
const { res } = require("../res");
const Historico = require("./TicketHistorico");

const ID_MENU = "logs_menu";       // logs_menu:<autor>:<alvo>
const ID_TICKET = "logs_ticket";   // logs_ticket:<autor>:<alvo>
const LIMITE_COMPRAS = 8;
const LIMITE_TICKETS = 8;
const ORCAMENTO_TEXTO = 3000;      // o Discord limita o texto total de uma mensagem V2

// ───────────────────────────── helpers ─────────────────────────────

function E(...nomes) {
    for (const n of nomes) {
        try {
            const v = EmojisHelper.get(n);
            if (v && String(v).trim()) return `${String(v).trim()} `;
        } catch {}
    }
    return "";
}

// "<emoji> | " (ou nada, se o emoji não existir)
const pre = (...nomes) => { const e = E(...nomes); return e ? `${e}| ` : ""; };

const brl = (v) => `R$ ${Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ts = (ms) => Math.floor(Number(ms) / 1000);
const corta = (t, n) => { const s = String(t || "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const semCrase = (t) => String(t || "").replace(/`/g, "'");

function emojiObj(nome) {
    try {
        const m = /^<(a?):([^:>]+):(\d+)>$/.exec(String(EmojisHelper.get(nome) || "").trim());
        return m ? { id: m[3], name: m[2], animated: m[1] === "a" } : undefined;
    } catch { return undefined; }
}

function opcao(obj, emoji) {
    const e = emoji ? emojiObj(emoji) : undefined;
    if (e) obj.emoji = e;
    return obj;
}

// ───────────────────────────── dados ─────────────────────────────

function comprasDe(userId) {
    let regs = [];
    try { regs = estatisticas.fetchAll() || []; } catch { return []; }
    return regs
        .map(r => r.data || r)
        .filter(r => r && String(r.userid) === String(userId) && r.produto)
        .sort((a, b) => (b.data || 0) - (a.data || 0));
}

// ───────────────────────────── textos de cada visão ─────────────────────────────

function textoCompras(compras) {
    if (!compras.length) return `### ${E("carrinho", "loja")}Últimas compras\n> Este usuário ainda não tem compras registradas.`;

    const total = compras.reduce((s, c) => s + (Number(c.valor) || 0), 0);
    let texto = `### ${E("carrinho", "loja")}Últimas compras\n`
        + `> **Compras:** \`${compras.length}\` | **Total gasto:** \`${brl(total)}\` | **Última:** <t:${ts(compras[0].data)}:R>\n\n`;

    compras.slice(0, LIMITE_COMPRAS).forEach((c, i) => {
        const campo = c.campo && c.campo !== c.produto ? ` · ${semCrase(corta(c.campo, 40))}` : "";
        const linha = `\`${String(i + 1).padStart(2, "0")}\` **${semCrase(corta(c.produto, 60))}**${campo}\n`
            + `> ${Number(c.quantidade) || 1}x · **${brl(c.valor)}** · <t:${ts(c.data)}:d> (<t:${ts(c.data)}:R>)\n`
            + (c.id ? `> -# Pedido \`${semCrase(c.id)}\`\n` : "");
        if (texto.length + linha.length < ORCAMENTO_TEXTO) texto += linha;
    });
    if (compras.length > LIMITE_COMPRAS) texto += `\n-# Mostrando as ${LIMITE_COMPRAS} mais recentes de ${compras.length}.`;
    return texto;
}

function textoTickets(abertos, fechados) {
    let texto = `### ${E("ticketpanel", "_folder_emoji")}Últimos tickets\n`
        + `-# A categoria do ticket é o produto da compra.\n\n`;

    if (!abertos.length && !fechados.length) {
        return `${texto}> Nenhum ticket encontrado para este usuário.\n-# O histórico guarda os tickets fechados a partir da ativação deste sistema.`;
    }

    if (abertos.length) {
        texto += `**Abertos agora**\n`;
        abertos.slice(0, 5).forEach((t) => {
            texto += `> <#${t.id}> · **${semCrase(corta(t.categoria, 50))}**${t.produto ? ` · ${semCrase(corta(t.produto, 40))}` : ""}`
                + `${t.abertoEm ? ` · aberto <t:${ts(t.abertoEm)}:R>` : ""}\n`;
        });
        texto += "\n";
    }

    if (fechados.length) {
        texto += `**Histórico**\n`;
        fechados.slice(0, LIMITE_TICKETS).forEach((t, i) => {
            const produto = t.produto && t.produto !== t.categoria ? ` · ${semCrase(corta(t.produto, 40))}` : "";
            let linha = `\`${String(i + 1).padStart(2, "0")}\` **${semCrase(corta(t.categoria, 50))}**${produto}\n`
                + `> ${t.abertoEm ? `Aberto <t:${ts(t.abertoEm)}:d> · ` : ""}Fechado <t:${ts(t.fechadoEm)}:R> · \`${t.mensagens}\` msgs\n`;
            if (t.motivoAbrir) linha += `> -# Motivo: ${semCrase(corta(t.motivoAbrir, 90))}\n`;
            if (t.motivoFechar) linha += `> -# Fechamento: ${semCrase(corta(t.motivoFechar, 90))}\n`;
            if (texto.length + linha.length < ORCAMENTO_TEXTO) texto += linha;
        });
        if (fechados.length > 0) texto += `\n-# Use o menu abaixo para baixar o transcript de um ticket antigo.`;
    }
    return texto;
}

// ───────────────────────────── tela ─────────────────────────────

/**
 * visao: null (resumo) | "compras" | "tickets"
 * Retorna o payload (Components V2) para message.reply / interaction.update.
 */
function montarTela({ autorId, alvo, guild, visao = null }) {
    const nome = alvo.globalName || alvo.username;
    const compras = comprasDe(alvo.id);
    const abertos = Historico.abertos(guild, alvo.id);
    const fechados = Historico.fechados(alvo.id, 25);

    let corpo;
    if (visao === "compras") corpo = textoCompras(compras);
    else if (visao === "tickets") corpo = textoTickets(abertos, fechados);
    else {
        corpo = `### Resumo\n`
            + `> ${E("carrinho", "loja")}**Compras:** \`${compras.length}\`${compras.length ? ` · última <t:${ts(compras[0].data)}:R>` : ""}\n`
            + `> ${E("ticketpanel", "_folder_emoji")}**Tickets abertos:** \`${abertos.length}\` · **No histórico:** \`${fechados.length}\`\n\n`
            + `-# Escolha abaixo o que deseja ver.`;
    }

    const menu = {
        type: 3,
        custom_id: `${ID_MENU}:${autorId}:${alvo.id}`,
        placeholder: "O que você deseja ver?",
        options: [
            opcao({ emoji: eAuto("perfil"), label: "Últimas compras", value: "compras", description: "Pedidos pagos deste usuário", default: visao === "compras" }, "carrinho"),
            opcao({ emoji: eAuto("ticketpanel"), label: "Últimos tickets", value: "tickets", description: "Tickets abertos, histórico e transcripts", default: visao === "tickets" }, "ticketpanel"),
        ],
    };

    const comps = [
        {
            type: 9,
            components: [{ type: 10, content: `-# Logs > Usuário\n## ${semCrase(nome)}\n> ${alvo} · \`${alvo.id}\`` }],
            accessory: { type: 11, media: { url: alvo.displayAvatarURL({ extension: "png", size: 256 }) }, spoiler: false },
        },
        { type: 14 },
        { type: 10, content: corpo },
        { type: 14 },
    ];

    // select com os tickets que têm transcript salvo
    if (visao === "tickets") {
        const comTranscript = fechados.filter(t => t.arquivo).slice(0, LIMITE_TICKETS);
        if (comTranscript.length) {
            comps.push({
                type: 1,
                components: [{
                    type: 3,
                    custom_id: `${ID_TICKET}:${autorId}:${alvo.id}`,
                    placeholder: "Baixar transcript de um ticket antigo",
                    options: comTranscript.map((t, i) => ({
                        label: `${String(i + 1).padStart(2, "0")} · ${corta(t.categoria, 80)}`.slice(0, 100),
                        value: t.id,
                        description: `Fechado em ${new Date(t.fechadoEm).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })} · ${t.mensagens} msgs`.slice(0, 100),
                    })),
                }],
            });
        }
    }
    comps.push({ type: 1, components: [menu] });

    const payload = res.main(...comps);
    payload.allowedMentions = { parse: [] };
    return payload;
}

// Envia o transcript (HTML) de um ticket antigo só para quem clicou. Se o ticket tiver a cópia guardada, gera também um
// link ONLINE novo (Dashboard, 30 min, com busca de palavras).
async function enviarTranscript(interaction, alvoId, ticketId) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const registro = Historico.buscar(alvoId, ticketId);
    const html = Historico.lerHtml(registro);
    if (!registro || !html) {
        return interaction.editReply({ content: `${pre("negative")}Não encontrei o arquivo desse transcript. Ele pode ter sido removido.` });
    }
    const arquivo = new AttachmentBuilder(html, { name: `transcript_${registro.categoria.replace(/[^\w-]+/g, "_").slice(0, 40)}_${registro.id}.html` });

    let link = null;
    const salvo = Historico.lerJson(registro);
    if (salvo) {
        try {
            const D = require("../Lib/DashboardTranscript");
            link = await D.enviarTranscriptSalvo(interaction.client, salvo, { kind: "historico", channelId: registro.id, buyer: salvo.buyer });
        } catch (e) {
            console.error("[Logs] link online do transcript falhou:", e.message);
        }
    }
    const { linhaLink } = require("../Lib/DashboardTranscript");
    return interaction.editReply({
        content: `${pre("checker")}Transcript de **${semCrase(registro.categoria)}** (\`${registro.mensagens}\` mensagens). Só você está vendo este arquivo.${link ? "\nA versão online, com busca de palavras, expira em **30 minutos**." : ""}`,
        files: [arquivo],
        components: link ? [linhaLink(link)] : [],
    });
}

module.exports = { montarTela, enviarTranscript, ID_MENU, ID_TICKET };
