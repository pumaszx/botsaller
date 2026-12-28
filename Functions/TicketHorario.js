const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { tickets } = require("../DataBaseJson");
const { res } = require("../res");
const emojis = require("../DataBaseJson/emojis.json");

const Emojis = { get: (name) => emojis[name] || "" };

const DIAS_NOMES = ["Domingo", "Segunda", "Terca", "Quarta", "Quinta", "Sexta", "Sabado"];
const FUSO_PADRAO = "America/Sao_Paulo";

const HORARIO_PADRAO = {
    ativo: false,
    diaInicio: 1,          // Segunda
    diaFim: 5,             // Sexta
    abertura: "09:00",
    fechamento: "18:00",
    fuso: FUSO_PADRAO,
    permitirForaHorario: false,
    mensagemForaHorario: ""
};

// ─────────────────────────────────────────────────────────────────────────────
// Dados
// ─────────────────────────────────────────────────────────────────────────────
function getHorario(painelId) {
    const salvo = tickets.get(`tickets.paineis.${painelId}.horario`) || {};
    return { ...HORARIO_PADRAO, ...salvo };
}

function setHorarioCampo(painelId, campo, valor) {
    const atual = getHorario(painelId);
    atual[campo] = valor;
    tickets.set(`tickets.paineis.${painelId}.horario`, atual);
    return atual;
}

function fusoValido(tz) {
    try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

function parseHora(str) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || "").trim());
    if (!m) return null;
    const h = Number(m[1]), min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return { h, min, total: h * 60 + min, texto: `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}` };
}

// ─────────────────────────────────────────────────────────────────────────────
// Calculo de horario (com fuso)
// ─────────────────────────────────────────────────────────────────────────────
function partesNoFuso(date, tz) {
    const fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: tz, hourCycle: "h23", weekday: "short",
        year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric"
    });
    const p = {};
    for (const part of fmt.formatToParts(date)) p[part.type] = part.value;
    const mapDia = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return {
        ano: Number(p.year), mes: Number(p.month), dia: Number(p.day),
        hora: Number(p.hour) % 24, minuto: Number(p.minute), diaSemana: mapDia[p.weekday]
    };
}

// offset (ms) do fuso em relacao ao UTC naquele instante
function offsetDoFuso(date, tz) {
    const p = partesNoFuso(date, tz);
    const comoUTC = Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto);
    return comoUTC - Math.floor(date.getTime() / 60000) * 60000;
}

// converte "dia/mes/ano hh:mm" no fuso para timestamp UTC (ms)
function localParaUTC(ano, mes, dia, h, min, tz) {
    let guess = Date.UTC(ano, mes - 1, dia, h, min);
    for (let i = 0; i < 2; i++) {
        guess = Date.UTC(ano, mes - 1, dia, h, min) - offsetDoFuso(new Date(guess), tz);
    }
    return guess;
}

function diasAtivos(h) {
    const set = new Set();
    let d = h.diaInicio;
    for (let i = 0; i < 7; i++) {
        set.add(d);
        if (d === h.diaFim) break;
        d = (d + 1) % 7;
    }
    return set;
}

function estaAberto(h, agora = new Date()) {
    const tz = fusoValido(h.fuso) ? h.fuso : FUSO_PADRAO;
    const ini = parseHora(h.abertura), fim = parseHora(h.fechamento);
    if (!ini || !fim) return true;
    const ativos = diasAtivos(h);
    const p = partesNoFuso(agora, tz);
    const minutos = p.hora * 60 + p.minuto;

    if (ini.total === fim.total) return ativos.has(p.diaSemana);                       // 24h nos dias marcados
    if (ini.total < fim.total) return ativos.has(p.diaSemana) && minutos >= ini.total && minutos < fim.total;

    // janela que vira a noite (ex: 22:00 ate 06:00)
    if (ativos.has(p.diaSemana) && minutos >= ini.total) return true;
    const ontem = (p.diaSemana + 6) % 7;
    return ativos.has(ontem) && minutos < fim.total;
}

// timestamp (segundos) da proxima abertura; null se nao houver
function proximaAbertura(h, agora = new Date()) {
    const tz = fusoValido(h.fuso) ? h.fuso : FUSO_PADRAO;
    const ini = parseHora(h.abertura);
    if (!ini) return null;
    const ativos = diasAtivos(h);
    const hoje = partesNoFuso(agora, tz);
    let melhor = null;
    for (let d = 0; d <= 8; d++) {
        const base = new Date(Date.UTC(hoje.ano, hoje.mes - 1, hoje.dia + d));
        const diaSemana = (hoje.diaSemana + d) % 7;
        if (!ativos.has(diaSemana)) continue;
        const ts = localParaUTC(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), ini.h, ini.min, tz);
        if (ts > agora.getTime() && (melhor === null || ts < melhor)) melhor = ts;
    }
    return melhor === null ? null : Math.floor(melhor / 1000);
}

function descreverDias(h) {
    if (h.diaInicio === h.diaFim) return DIAS_NOMES[h.diaInicio];
    return `${DIAS_NOMES[h.diaInicio]} a ${DIAS_NOMES[h.diaFim]}`;
}

function descreverHorario(h) {
    const ini = parseHora(h.abertura), fim = parseHora(h.fechamento);
    if (ini && fim && ini.total === fim.total) return "24 horas";
    return `${h.abertura} as ${h.fechamento}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Verificacao usada na abertura do ticket
// ─────────────────────────────────────────────────────────────────────────────
// retorna { bloqueado, foraDoHorario, texto, proxima, horario }
function verificarAtendimento(painelId) {
    const h = getHorario(painelId);
    if (!h.ativo) return { bloqueado: false, foraDoHorario: false, horario: h };
    if (estaAberto(h)) return { bloqueado: false, foraDoHorario: false, horario: h };

    const proxima = proximaAbertura(h);
    const quando = proxima ? `<t:${proxima}:F> (<t:${proxima}:R>)` : "em breve";
    const resumo = `**${descreverDias(h)}**, das **${h.abertura}** as **${h.fechamento}**`;
    return {
        bloqueado: !h.permitirForaHorario,
        foraDoHorario: true,
        proxima,
        horario: h,
        texto: { quando, resumo }
    };
}

function mensagemBloqueio(info) {
    const h = info.horario;
    const custom = (h.mensagemForaHorario || "").trim();
    const base = `${Emojis.get("negative")} | **Estamos fora do horario de atendimento.**\n` +
        `> Nosso atendimento funciona ${info.texto.resumo}.\n` +
        `> Voltaremos ${info.texto.quando}.\n` +
        `> Nao e possivel abrir tickets neste momento, volte quando estivermos online!`;
    return custom ? `${base}\n\n${custom}` : base;
}

function mensagemAvisoNoTicket(info) {
    const h = info.horario;
    const custom = (h.mensagemForaHorario || "").trim();
    const base = `${Emojis.get("relogio") || ""} **Voce abriu este ticket fora do horario de atendimento.**\n` +
        `> Nosso atendimento funciona ${info.texto.resumo}.\n` +
        `> A equipe voltara ${info.texto.quando} e respondera assim que possivel.`;
    return custom ? `${base}\n\n${custom}` : base;
}

// ─────────────────────────────────────────────────────────────────────────────
// Painel de configuracao: /panel > Ticket > (painel) > Horario
// ─────────────────────────────────────────────────────────────────────────────
function montarPagina(painelId) {
    const painel = tickets.get(`tickets.paineis.${painelId}`);
    if (!painel) return null;
    const h = getHorario(painelId);

    const aberto = estaAberto(h);
    const proxima = proximaAbertura(h);

    let situacao;
    if (!h.ativo) situacao = `${Emojis.get("negative")} Sistema desativado (tickets abertos 24h)`;
    else if (aberto) situacao = `${Emojis.get("checker")} Atendendo agora`;
    else situacao = `${Emojis.get("negative")} Fora do horario${proxima ? ` - volta <t:${proxima}:R>` : ""}`;

    const opcoesDia = (selecionado) => DIAS_NOMES.map((nome, i) => ({
        label: nome, emoji: eAuto("calendario"), value: String(i), default: i === selecionado
    }));

    const info =
        `> **Status:** ${h.ativo ? "`Ativado`" : "`Desativado`"}\n` +
        `> **Dias:** \`${descreverDias(h)}\`\n` +
        `> **Horario:** \`${descreverHorario(h)}\`\n` +
        `> **Fuso horario:** \`${h.fuso}\`\n` +
        `> **Abrir fora do horario:** ${h.permitirForaHorario ? "`Permitido`" : "`Bloqueado`"}\n` +
        `> **Mensagem extra:** ${h.mensagemForaHorario ? "`Personalizada`" : "`Padrao`"}\n` +
        `> **Agora:** ${situacao}`;

    return res.main(
        { type: 10, content: `-# Painel > Ticket > ${painel.titulo} > Horario de Atendimento` },
        { type: 14 },
        { type: 10, content: `## Horario de Atendimento` },
        { type: 10, content: `> Defina os dias e o horario em que este ticket aceita novos atendimentos. Fora desse periodo, o cliente e avisado de quando a equipe volta.` },
        { type: 14 },
        { type: 10, content: info },
        { type: 14 },
        { type: 10, content: `**Dia inicial** (de)` },
        { type: 1, components: [{ type: 3, custom_id: `ticket_horario_diaini_${painelId}`, placeholder: "Selecione o dia inicial", options: opcoesDia(h.diaInicio) }] },
        { type: 10, content: `**Dia final** (ate)` },
        { type: 1, components: [{ type: 3, custom_id: `ticket_horario_diafim_${painelId}`, placeholder: "Selecione o dia final", options: opcoesDia(h.diaFim) }] },
        { type: 14 },
        {
            type: 1, components: [
                { emoji: eAuto(h.ativo ? "desligado" : "ligado"), type: 2, style: h.ativo ? 4 : 3, label: h.ativo ? "Desativar horario" : "Ativar horario", custom_id: `ticket_horario_toggle_${painelId}` },
                { emoji: eAuto("relogio"), type: 2, style: 2, label: "Definir horas e fuso", custom_id: `ticket_horario_horas_${painelId}` },
                { emoji: eAuto(h.permitirForaHorario ? "lock_emoji" : "unlock_emoji"), type: 2, style: 2, label: h.permitirForaHorario ? "Bloquear fora do horario" : "Permitir fora do horario", custom_id: `ticket_horario_fora_${painelId}` }
            ]
        },
        {
            type: 1, components: [
                { emoji: eAuto("_messages_emoji"), type: 2, style: 2, label: "Mensagem extra", custom_id: `ticket_horario_msg_${painelId}` },
                { type: 2, style: 2, label: "Voltar", custom_id: `ticket_horario_voltar_${painelId}`, emoji: { id: "1178068047202893869" } }
            ]
        }
    ).with({ flags: [64] });
}

async function PaginaHorario(interaction, painelId) {
    const payload = montarPagina(painelId);
    if (!payload) {
        const erro = { content: `${Emojis.get("negative")} | Painel nao encontrado!`, ephemeral: true };
        return interaction.reply(erro).catch(() => {});
    }
    try {
        if (!interaction.deferred && !interaction.replied) return await interaction.update(payload);
        return await interaction.editReply(payload);
    } catch {
        try { await interaction.editReply(payload); } catch {}
    }
}

async function ModalHoras(interaction, painelId) {
    const h = getHorario(painelId);
    const modal = new ModalBuilder()
        .setCustomId(`ticket_horario_modal_horas_${painelId}`)
        .setTitle("Horario de Atendimento")
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId("abertura").setLabel("Abre as (HH:MM)")
                    .setPlaceholder("Ex: 09:00").setValue(h.abertura).setStyle(TextInputStyle.Short)
                    .setMinLength(4).setMaxLength(5).setRequired(true)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId("fechamento").setLabel("Fecha as (HH:MM)")
                    .setPlaceholder("Ex: 18:00 (use o mesmo horario nos dois para 24h)").setValue(h.fechamento).setStyle(TextInputStyle.Short)
                    .setMinLength(4).setMaxLength(5).setRequired(true)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId("fuso").setLabel("Fuso horario")
                    .setPlaceholder("Ex: America/Sao_Paulo").setValue(h.fuso).setStyle(TextInputStyle.Short)
                    .setMaxLength(64).setRequired(true)
            )
        );
    await interaction.showModal(modal);
}

async function ModalMensagem(interaction, painelId) {
    const h = getHorario(painelId);
    const input = new TextInputBuilder().setCustomId("mensagem").setLabel("Mensagem extra (deixe vazio para o padrao)")
        .setPlaceholder("Ex: Para urgencias, chame no nosso Instagram.").setStyle(TextInputStyle.Paragraph)
        .setMaxLength(400).setRequired(false);
    if (h.mensagemForaHorario) input.setValue(h.mensagemForaHorario);
    const modal = new ModalBuilder()
        .setCustomId(`ticket_horario_modal_msg_${painelId}`)
        .setTitle("Mensagem fora do horario")
        .addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}

module.exports = {
    DIAS_NOMES, getHorario, setHorarioCampo, fusoValido, parseHora,
    estaAberto, proximaAbertura, verificarAtendimento, mensagemBloqueio, mensagemAvisoNoTicket,
    PaginaHorario, ModalHoras, ModalMensagem
};
