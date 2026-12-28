// ─────────────────────────────────────────────────────────────────────────────
// TICKET > SISTEMAS DO PAINEL
//
// Configurações por painel de ticket (/panel > Ticket > (ticket criado) > Sistemas do Ticket):
//   - Motivo ao Fechar       (padrão: ligado)    -> a equipe informa o motivo ao fechar
//   - Motivo ao Abrir        (padrão: desligado) -> o cliente descreve o motivo antes do ticket ser criado
//   - Verificação Obrigatória(padrão: desligado) -> só abre ticket quem tem o cargo verificado
//   - Limite de tickets por pessoa (padrão: 1)  -> quantos tickets abertos ao mesmo tempo cada pessoa pode ter no painel
//   - Vera (IA)                                  -> atalho para o painel da Vera (config global do bot)
//
// Quem consome: CreateTicket.js (verificação + motivo ao abrir) e TicketFechar.js (motivo ao fechar).
// Cliques tratados em Eventos/Sistema De Configuracao/ticketSistemas.js
// ─────────────────────────────────────────────────────────────────────────────
const { ButtonBuilder, ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { tickets, configuracao, Temporario, EmojisHelper } = require("../DataBaseJson");
const { res, container } = require("../res");

// campo salvo no painel + valor padrão de cada sistema
const SISTEMAS = {
    fechar: { campo: "motivoFechar", padrao: true, nome: "Motivo ao Fechar" },
    abrir: { campo: "motivoAbrir", padrao: false, nome: "Motivo ao Abrir" },
    verif: { campo: "verificacaoObrigatoria", padrao: false, nome: "Verificação Obrigatória" },
};

const LIMITE_PADRAO = 1;
const LIMITE_MAXIMO = 20;

// ───────────────────────────── helpers ─────────────────────────────

function E(...nomes) {
    for (const n of nomes) {
        try {
            const v = EmojisHelper.get(n);
            if (v && String(v).trim()) return String(v).trim();
        } catch {}
    }
    return "";
}

function emojiObj(...nomes) {
    const m = /^<(a?):([^:>]+):(\d+)>$/.exec(E(...nomes));
    return m ? { id: m[3], name: m[2], animated: m[1] === "a" } : undefined;
}

function comEmoji(obj, emoji) {
    if (emoji) obj.emoji = emoji;
    return obj;
}

function getPainel(painelId) {
    return tickets.get(`tickets.paineis.${painelId}`) || null;
}

// ───────────────────────────── estado ─────────────────────────────

function estado(painelId) {
    const p = getPainel(painelId) || {};
    const out = {};
    for (const [chave, s] of Object.entries(SISTEMAS)) {
        out[chave] = s.padrao ? p[s.campo] !== false : p[s.campo] === true;
    }
    return out;
}

function verificacaoPronta() {
    return !!configuracao.get("verificacao.cargoVerificado");
}

// Liga/desliga um sistema. Retorna { ok, ligado } ou { erro }.
function alternar(painelId, chave) {
    const s = SISTEMAS[chave];
    if (!s || !getPainel(painelId)) return { erro: "Painel não encontrado." };
    const novo = !estado(painelId)[chave];
    if (chave === "verif" && novo && !verificacaoPronta()) {
        return { erro: "Configure o cargo de verificado em /panel > Verificação antes de exigir verificação nos tickets." };
    }
    tickets.set(`tickets.paineis.${painelId}.${s.campo}`, novo);
    return { ok: true, ligado: novo, nome: s.nome };
}

// true = a pessoa precisa se verificar antes de abrir ticket neste painel.
// Se a verificação não tem cargo de verificado configurado, a regra fica inativa (nunca tranca o cliente à toa).
function precisaVerificar(painelId, member) {
    if (!painelId || !estado(painelId).verif) return false;
    const cargo = configuracao.get("verificacao.cargoVerificado");
    if (!cargo) return false;
    return !(member && member.roles && member.roles.cache && member.roles.cache.has(cargo));
}

function veraLigada() {
    try { return !!require("./VeraIA").ligada(); } catch { return false; }
}

// ───────────────────────────── limite de tickets por pessoa ─────────────────────────────

// Quantos tickets abertos ao mesmo tempo cada pessoa pode ter neste painel (padrão 1).
function limiteMax(painelId) {
    const n = parseInt((getPainel(painelId) || {}).limiteTickets, 10);
    return Number.isInteger(n) && n >= 1 ? Math.min(n, LIMITE_MAXIMO) : LIMITE_PADRAO;
}

function definirLimite(painelId, valor) {
    if (!getPainel(painelId)) return { erro: "Painel não encontrado." };
    const n = parseInt(String(valor).trim(), 10);
    if (!Number.isInteger(n) || n < 1 || n > LIMITE_MAXIMO) {
        return { erro: `Informe um número inteiro de 1 a ${LIMITE_MAXIMO}.` };
    }
    tickets.set(`tickets.paineis.${painelId}.limiteTickets`, n);
    return { ok: true, limite: n };
}

// Tickets ainda abertos desta pessoa neste painel: [{ id }]
function ticketsAbertosDoUsuario(client, guildId, userId, painelId) {
    const out = [];
    let regs = [];
    try { regs = Temporario.fetchAll() || []; } catch { return out; }
    for (const r of regs) {
        const chave = String(r.ID || "");
        if (!chave.startsWith("ticket_owner_") || String(r.data) !== String(userId)) continue;
        const tid = chave.slice("ticket_owner_".length);
        if (Temporario.get(`ticket_painel_${tid}`) !== painelId) continue;
        if (Temporario.get(`ticket_saiu_${tid}`)) continue; // cliente saiu do ticket
        const canal = client.channels.cache.get(tid);
        if (!canal || canal.archived) continue;
        if (guildId && canal.guildId && canal.guildId !== guildId) continue;
        out.push({ id: tid });
    }
    return out;
}

function mensagemLimite(guildId, limite, abertos) {
    const row = new ActionRowBuilder();
    for (const t of abertos.slice(0, 5)) {
        row.addComponents(
            new ButtonBuilder().setEmoji(eAuto("ticketpanel"))
                .setURL(`https://discord.com/channels/${guildId}/${t.id}`)
                .setLabel(abertos.length > 1 ? `Ir para o Ticket ${row.components.length + 1}` : "Ir para o Ticket")
                .setStyle(5)
        );
    }
    return {
        content: `${E("negative")} Você já atingiu o limite de **${limite}** ticket${limite > 1 ? "s" : ""} aberto${limite > 1 ? "s" : ""} ao mesmo tempo. Feche um deles para abrir outro.`.trim(),
        components: row.components.length ? [row] : [],
        ephemeral: true,
    };
}

function modalLimite(painelId) {
    return new ModalBuilder()
        .setCustomId(`tklimite_modal::${painelId}`)
        .setTitle("Limite de Tickets por Pessoa")
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("limite")
                    .setLabel(`Quantos tickets cada pessoa pode abrir?`)
                    .setPlaceholder(`1 a ${LIMITE_MAXIMO} (padrão: ${LIMITE_PADRAO})`)
                    .setValue(String(limiteMax(painelId)))
                    .setStyle(TextInputStyle.Short)
                    .setMinLength(1)
                    .setMaxLength(2)
                    .setRequired(true)
            )
        );
}

// ───────────────────────────── telas para o cliente ─────────────────────────────

// Mensagem efêmera mostrada a quem tenta abrir ticket sem estar verificado.
function mensagemVerificacao(guild) {
    const canal = configuracao.get("verificacao.canal");
    const comps = [
        { type: 10, content: `## ${E("seguranca", "negative")} Verificação necessária`.replace(/\s+/g, " ") },
        { type: 14 },
        {
            type: 10,
            content: `> Para abrir um ticket você precisa estar **verificado** neste servidor.\n`
                + `> ${canal ? `Faça a verificação em <#${canal}> e` : "Conclua a verificação do servidor e"} tente abrir o ticket novamente.`,
        },
    ];
    if (canal && guild) {
        comps.push({ type: 14 });
        comps.push({
            type: 1,
            components: [comEmoji({ type: 2, style: 5, label: "Ir para a Verificação", url: `https://discord.com/channels/${guild.id}/${canal}` }, emojiObj("seguranca", "checker"))],
        });
    }
    const base = container(configuracao.get("Cores.Principal") || "#2b2d31", ...comps);
    return { content: null, embeds: [], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral, components: base.components };
}

// Formulário do "Motivo ao Abrir".
function modalMotivoAbrir(painelId, funcaoId) {
    return new ModalBuilder()
        .setCustomId(`tk_motivo_abrir::${painelId}::${funcaoId}`)
        .setTitle("Abrir Ticket")
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("motivo_abrir")
                    .setLabel("Qual o motivo do seu ticket?")
                    .setPlaceholder("Explique com detalhes o que você precisa.")
                    .setStyle(TextInputStyle.Paragraph)
                    .setMinLength(5)
                    .setMaxLength(500)
                    .setRequired(true)
            )
        );
}

// ───────────────────────────── tela do painel (admin) ─────────────────────────────

function botaoSistema(painelId, chave, ligado) {
    const s = SISTEMAS[chave];
    return comEmoji({
        type: 2,
        style: ligado ? 3 : 2,
        label: `${s.nome} · ${ligado ? "Ativo" : "Inativo"}`.slice(0, 80),
        custom_id: `tksis:${chave}:${painelId}`,
    }, emojiObj(ligado ? "ligado" : "desligado"));
}

function paginaSistemas(painelId, aviso) {
    const painel = getPainel(painelId);
    if (!painel) return null;

    const s = estado(painelId);
    const vera = veraLigada();
    const verifOk = verificacaoPronta();
    const dot = (b) => E(b ? "ligado" : "desligado") || (b ? "**[ON]**" : "**[OFF]**");

    const avisoVerif = s.verif && !verifOk
        ? `\n> ${E("warn_emoji", "aviso")} A verificação está sem **cargo de verificado**. Enquanto isso a exigência fica inativa.`
        : "";

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`ticket_gerenciar_${painelId}`).setLabel("Voltar").setEmoji(eAuto("_back_emoji")).setStyle(2)
    );

    const comps = [
        { type: 10, content: `-# Painel > Ticket > ${painel.titulo} > Sistemas` },
        { type: 14 },
        { type: 10, content: `## Sistemas do Ticket` },
        { type: 10, content: `> Controle o que acontece **antes**, **durante** e **depois** do atendimento deste painel.` },
    ];
    if (aviso) comps.push({ type: 10, content: `${E("checker")} ${aviso}`.trim() });
    comps.push(
        { type: 14 },
        {
            type: 10,
            content: `### Antes de abrir\n`
                + `> ${dot(s.verif)} **Verificação obrigatória**\n> -# Só abre ticket quem tem o cargo de verificado.${avisoVerif}\n`
                + `> ${dot(s.abrir)} **Motivo ao abrir**\n> -# O cliente descreve o motivo num formulário e ele aparece dentro do ticket.\n`
                + `> ${E("ticketpanel")} **Limite por pessoa:** \`${limiteMax(painelId)}\`\n> -# Quantos tickets abertos ao mesmo tempo cada pessoa pode ter neste painel.`,
        },
        {
            type: 10,
            content: `### Durante o atendimento\n`
                + `> ${dot(vera)} **Vera (IA)**\n> -# Atendente com IA. A configuração é global do bot e se aplica a todos os tickets.`,
        },
        {
            type: 10,
            content: `### Ao encerrar\n`
                + `> ${dot(s.fechar)} **Motivo ao fechar**\n> -# A equipe informa o motivo ao fechar. Ele vai no log e na DM do cliente.`,
        },
        { type: 14 },
        { type: 1, components: [botaoSistema(painelId, "verif", s.verif), botaoSistema(painelId, "abrir", s.abrir)] },
        {
            type: 1,
            components: [
                botaoSistema(painelId, "fechar", s.fechar),
                comEmoji({ type: 2, style: 2, label: `Limite por pessoa · ${limiteMax(painelId)}`, custom_id: `tklimite:${painelId}` }, emojiObj("ticketpanel")),
            ],
        },
        {
            type: 1,
            components: [comEmoji({ type: 2, style: 2, label: "Configurar Vera (IA)", custom_id: `vera_painel_${painelId}` }, emojiObj("suporte"))],
        }
    );

    return res.main(...comps).with({ components: [rowVoltar], flags: [64] });
}

module.exports = {
    SISTEMAS, estado, alternar, precisaVerificar, verificacaoPronta,
    mensagemVerificacao, modalMotivoAbrir, paginaSistemas,
    limiteMax, definirLimite, ticketsAbertosDoUsuario, mensagemLimite, modalLimite,
};
