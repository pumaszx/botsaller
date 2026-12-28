// ─────────────────────────────────────────────────────────────────────────────
// TICKET UI (novo layout do ticket aberto)
//
// Reune tudo que desenha o ticket depois que ele e aberto:
//   - mensagem de abertura (Embed OU Container Components V2, conforme o painel)
//   - botoes: Assumir / Fechar / Painel do Atendente / Painel do Usuario / Informacoes
//   - paineis efemeros (atendente, usuario, informacoes)
//   - avisos dentro do ticket (assumiu, liberou, call...) no mesmo modo do ticket
//   - criacao/encerramento da call (canal de voz privado do atendimento)
//
// Os cliques sao tratados em Eventos/Sistema De Configuracao/ticketPainelV2.js
// ─────────────────────────────────────────────────────────────────────────────
const { EmbedBuilder, MessageFlags, ChannelType, PermissionFlagsBits } = require("discord.js");
const { eAutoRaw } = require("./EmojiAuto");
const { configuracao, Temporario, EmojisHelper } = require("../DataBaseJson");
const { container } = require("../res");
const MB = require("./MensagensBot");
const { getTicketOwnerId } = require("./TicketFechar");

const FLAG_V2 = MessageFlags.IsComponentsV2;
const FLAG_EPH = MessageFlags.Ephemeral;

// custom_ids (todos com o prefixo tk_)
const ID = {
    assumir: "tk_assumir",
    liberar: "tk_liberar",
    fechar: "tk_fechar",
    resolvido: "tk_resolvido",
    reabrir: "tk_reabrir",
    fecharSim: "tk_fechar_sim",
    fecharNao: "tk_fechar_nao",
    painelStaff: "tk_painel_staff",
    painelUser: "tk_painel_user",
    info: "tk_info",
    // painel do atendente
    aAssumir: "tk_a_assumir",
    aRenomear: "tk_a_renomear",
    aAdd: "tk_a_add",
    aRem: "tk_a_rem",
    aLembrar: "tk_a_lembrar",
    aResposta: "tk_a_resposta",
    aCall: "tk_a_call",
    aTranscript: "tk_a_transcript",
    aFechar: "tk_a_fechar",
    selResposta: "tk_sel_resposta",
    selProduto: "tk_sel_produto",
    // painel do usuario
    uCall: "tk_u_call",
    uChamar: "tk_u_chamar",
    uAdd: "tk_u_add",
    uRem: "tk_u_rem",
    uHtml: "tk_u_html",
    uSair: "tk_u_sair",
    uSairSim: "tk_u_sair_sim",
    uSairNao: "tk_u_sair_nao",
    // call
    callAceitar: "tk_call_aceitar",
    callRecusar: "tk_call_recusar",
    callEncerrar: "tk_call_encerrar",
    // modais
    mFechar: "tk_modal_fechar",
    mRenomear: "tk_modal_a_rename",
    mAAdd: "tk_modal_a_add",
    mARem: "tk_modal_a_rem",
    mUAdd: "tk_modal_u_add",
    mURem: "tk_modal_u_rem",
};

const RESPOSTAS_RAPIDAS = {
    aguarde: { label: "Aguarde um momento", texto: "Estamos verificando o seu caso, aguarde um momento por favor." },
    comprovante: { label: "Pedir comprovante", texto: "Por favor, envie aqui o comprovante de pagamento para darmos continuidade." },
    informacoes: { label: "Pedir mais informações", texto: "Precisamos de mais informações para te ajudar. Explique com detalhes o que aconteceu." },
    inatividade: { label: "Aviso de inatividade", texto: "Ainda está por aí? Se não houver resposta, este ticket poderá ser fechado por inatividade." },
};

// ───────────────────────────── helpers ─────────────────────────────

// Primeiro emoji do proprio bot que existir (vazio se nenhum).
function Eany(...nomes) {
    for (const n of nomes) {
        try {
            const v = EmojisHelper.get(n);
            if (v && String(v).trim()) return String(v).trim();
        } catch {}
    }
    return "";
}

function emojiObj(nomes) {
    const lista = Array.isArray(nomes) ? nomes : [nomes];
    const m = /^<(a?):([^:>]+):(\d+)>$/.exec(Eany(...lista));
    return m ? { id: m[3], name: m[2], animated: m[1] === "a" } : undefined;
}

function btn({ id, label, estilo = 2, emoji, url, disabled = false }) {
    const b = { type: 2, style: url ? 5 : estilo, label: String(label).slice(0, 80) };
    if (url) b.url = url;
    else b.custom_id = id;
    const e = emoji ? emojiObj(emoji) : undefined;
    if (e) b.emoji = e; else b.emoji = eAutoRaw(b);
    if (disabled) b.disabled = true;
    return b;
}

function row(...componentes) {
    return { type: 1, components: componentes.filter(Boolean) };
}

function corPrincipal() {
    const c = configuracao.get("Cores.Principal");
    return MB.hexValido(c) ? MB.resolverCor(c) : "#2b2d31";
}

function ico(...nomes) {
    const e = Eany(...nomes);
    return e ? `${e} ` : "";
}

// Texto de resposta rapida (efemera) com emoji de sucesso/erro quando existir.
function ok(texto) {
    const e = Eany("checker", "concluido", "sucesso");
    return { content: `${e ? `${e} | ` : ""}${texto}`, flags: FLAG_EPH };
}
function neg(texto) {
    const e = Eany("negative", "erro");
    return { content: `${e ? `${e} | ` : ""}${texto}`, flags: FLAG_EPH };
}

function modoDoTicket(ticketId) {
    const ui = Temporario.get(`ticket_ui_${ticketId}`);
    return ui && ui.modo === "container" ? "container" : "embed";
}

function staffTexto(staffId) {
    return staffId ? `<@${staffId}>` : "`Nenhum staff assumiu`";
}

// ───────────────────────────── botoes da mensagem de abertura ─────────────────────────────

function estaResolvido(ticketId) {
    return !!Temporario.get(`ticket_resolvido_${ticketId}`);
}

function linhasAbertura(assumido, resolvido = false) {
    const primeiro = assumido
        ? btn({ id: ID.liberar, label: "Liberar Ticket", estilo: 2, emoji: ["unlock", "desbloqueado"] })
        : btn({ id: ID.assumir, label: "Assumir Ticket", estilo: 3, emoji: ["checker", "concluido", "sucesso"] });
    // Marcar como resolvido (nao fecha o ticket): vira "Reabrir Ticket" depois de resolvido.
    const resolver = resolvido
        ? btn({ id: ID.reabrir, label: "Reabrir Ticket", estilo: 2, emoji: ["unlock", "desbloqueado"] })
        : btn({ id: ID.resolvido, label: "Marcar como Resolvido", estilo: 1, emoji: ["resolvido", "concluido", "sucesso", "checker"] });
    return [
        row(primeiro, resolver, btn({ id: ID.fechar, label: "Fechar Ticket", estilo: 4, emoji: ["_trash_emoji", "lixeira"] })),
        row(
            btn({ id: ID.painelStaff, label: "Painel do Atendente", estilo: 2, emoji: ["_staff_emoji", "ticketpanel"] }),
            btn({ id: ID.painelUser, label: "Painel do Usuário", estilo: 2, emoji: ["perfil", "minha_conta", "_people_emoji"] })
        ),
        row(btn({ id: ID.info, label: "Informações", estilo: 2, emoji: ["informacao"] })),
    ];
}

function blocoInfo({ owner, categoria, staffId }) {
    return [
        `${ico("perfil", "minha_conta", "_people_emoji")}**Criado por**\n${owner}`,
        `${ico("_staff_emoji", "ticketpanel")}**Staff responsável**\n${staffTexto(staffId)}`,
        `${ico("_folder_emoji", "arquivos")}**Categoria**\n\`${String(categoria).replace(/`/g, "'")}\``,
    ].join("\n\n");
}

/**
 * Monta a mensagem de abertura do ticket.
 * modo "container": Components V2 (card + botoes). modo "embed": embed classico (campos + botoes).
 * Titulo, descricao, cor, banner, miniatura e rodape continuam personalizaveis em
 * /panel > Personalizar > Mensagens do Bot > Abertura do ticket.
 */
function montarAbertura({ guild, owner, categoria, descricao, banner, cor, modo = "embed", staffId = null, resolvido = false }) {
    return require("./TicketFluxLayout").abertura({guild,owner,categoria,descricao,staffId});
    const supRole = configuracao.get("ConfigRoles.cargosup");
    const mencoes = `${owner}${supRole ? ` <@&${supRole}>` : ""}`;
    const rows = linhasAbertura(!!staffId, !!resolvido);

    const vars = {
        ...MB.varsBase({ guild, user: owner }),
        categoria,
        descricao_categoria: descricao || "Aguarde um momento, nossa equipe já irá lhe atender.",
        descricao_categoria_bloco: descricao ? `\n\n> ${String(descricao).replace(/\n/g, "\n> ")}` : "",
        staff_responsavel: staffId ? `<@${staffId}>` : "Nenhum staff assumiu",
    };

    if (modo === "container") {
        return MB.montar("ticket_aberto", vars, {
            modo: "container",
            banner,
            corPadrao: cor,
            extras: [{ type: 10, content: blocoInfo({ owner, categoria, staffId }) }],
            antes: [{ type: 10, content: mencoes }],
            rowsFora: rows,
        });
    }

    // ── embed ──
    const cfg = MB.obter("ticket_aberto");
    const salvo = MB.lerSalvo("ticket_aberto");
    const t = (s) => MB.aplicar(s, vars).trim();
    const corBase = MB.hexValido(salvo.cor) ? salvo.cor : (MB.hexValido(cor) ? cor : cfg.cor);

    const embed = new EmbedBuilder().setColor(MB.resolverCor(corBase));
    try {
        embed.setAuthor({ name: owner.username || owner.tag || "Usuário", iconURL: owner.displayAvatarURL({ extension: "png", size: 128 }) });
    } catch {}
    const titulo = t(cfg.titulo).slice(0, 256);
    const desc = t(cfg.descricao).slice(0, 4000);
    const rodape = t(cfg.rodape).replace(/\s*\n\s*/g, " ").slice(0, 300);
    let img = t(cfg.banner);
    if (!MB.urlValida(img)) img = MB.urlValida(banner) ? String(banner).trim() : "";
    const thumb = t(cfg.thumbnail);

    if (titulo) embed.setTitle(titulo);
    if (desc) embed.setDescription(desc);
    if (MB.urlValida(thumb)) embed.setThumbnail(thumb.trim());
    if (img) embed.setImage(img);
    if (rodape) embed.setFooter({ text: rodape });
    embed.addFields(
        { name: `${ico("perfil", "minha_conta", "_people_emoji")}Criado por`, value: `${owner}` },
        { name: `${ico("_staff_emoji", "ticketpanel")}Staff responsável`, value: staffTexto(staffId) },
        { name: `${ico("_folder_emoji", "arquivos")}Categoria`, value: `\`${String(categoria).replace(/`/g, "'").slice(0, 200)}\`` }
    );

    return { content: mencoes, embeds: [embed], components: rows, files: [] };
}

// Atualiza a mensagem de abertura (ex: depois de assumir/liberar).
async function atualizarAbertura(channel) {
    const ui = Temporario.get(`ticket_ui_${channel.id}`);
    if (!ui || !ui.msg) return false;
    const msg = await channel.messages.fetch(ui.msg).catch(() => null);
    if (!msg) return false;
    const ownerId = getTicketOwnerId(channel);
    const owner = ownerId ? await channel.client.users.fetch(ownerId).catch(() => null) : null;
    if (!owner) return false;
    const payload = montarAbertura({
        guild: channel.guild,
        owner,
        categoria: Temporario.get(`ticket_categoria_${channel.id}`) || ui.categoria || "Ticket",
        descricao: ui.descricao || "",
        banner: ui.banner || "",
        cor: ui.cor || "",
        modo: ui.modo,
        staffId: Temporario.get(`ticket_assumido_${channel.id}`) || null,
        resolvido: estaResolvido(channel.id),
    });
    await msg.edit(payload);
    return true;
}

// ───────────────────────────── avisos dentro do ticket ─────────────────────────────

/**
 * Aviso no mesmo estilo do ticket (embed ou container).
 * opts: titulo, texto, cor, rows (botoes), mencoes (texto que realmente notifica), efemero
 */
function aviso(modo, { titulo, texto, cor, rows = [], mencoes = "", efemero = false } = {}) {
    const c = MB.hexValido(cor) ? MB.resolverCor(cor) : corPrincipal();
    if (modo === "embed") {
        const embed = new EmbedBuilder().setColor(c).setDescription(String(texto || "\u200b").slice(0, 4000));
        if (titulo) embed.setTitle(String(titulo).slice(0, 256));
        const out = { content: mencoes || null, embeds: [embed], components: rows };
        if (efemero) out.flags = FLAG_EPH;
        return out;
    }
    const comps = [];
    if (titulo) comps.push({ type: 10, content: `## ${titulo}` });
    comps.push({ type: 10, content: String(texto || "\u200b").slice(0, 3500) });
    const base = container(c, ...comps);
    return {
        content: null,
        embeds: [],
        flags: efemero ? (FLAG_V2 | FLAG_EPH) : FLAG_V2,
        components: [...(mencoes ? [{ type: 10, content: mencoes }] : []), ...base.components, ...rows],
    };
}

// ───────────────────────────── paineis efemeros (sempre Components V2) ─────────────────────────────

function painelV2(comps) {
    const base = container(corPrincipal(), ...comps);
    return { content: null, embeds: [], flags: FLAG_V2 | FLAG_EPH, components: base.components };
}

function painelAtendente({ channel, ownerId }) {
    const assumido = Temporario.get(`ticket_assumido_${channel.id}`);
    const call = callAtual(channel);
    return painelV2([
        { type: 10, content: "-# Ticket > Painel do Atendente" },
        { type: 14 },
        { type: 10, content: `## ${ico("_staff_emoji", "ticketpanel")}Painel do Atendente` },
        {
            type: 10,
            content:
                `> **Cliente:** <@${ownerId}>\n` +
                `> **Staff responsável:** ${staffTexto(assumido)}\n` +
                `> **Call:** ${call ? `<#${call.id}>` : "`Nenhuma`"}`,
        },
        { type: 14 },
        row(
            assumido
                ? btn({ id: ID.aAssumir, label: "Liberar Ticket", estilo: 2, emoji: ["unlock", "desbloqueado"] })
                : btn({ id: ID.aAssumir, label: "Assumir Ticket", estilo: 3, emoji: ["checker", "concluido", "sucesso"] }),
            btn({ id: ID.aRenomear, label: "Renomear", estilo: 2, emoji: ["editar"] }),
            btn({ id: ID.aAdd, label: "Adicionar Usuário", estilo: 2, emoji: ["_add_emoji"] }),
            btn({ id: ID.aRem, label: "Remover Usuário", estilo: 2, emoji: ["excluir", "_ban_emoji"] })
        ),
        row(
            btn({ id: ID.aLembrar, label: "Lembrar Usuário", estilo: 2, emoji: ["lembretes", "_notify_emoji", "sino"] }),
            btn({ id: ID.aResposta, label: "Resposta Rápida", estilo: 2, emoji: ["_messages_emoji", "chat"] }),
            btn({ id: ID.aCall, label: "Abrir Call", estilo: 1, emoji: ["audio", "ligado", "conversar"] }),
            btn({ id: ID.aTranscript, label: "Gerar HTML", estilo: 2, emoji: ["codigocopia", "transcricao", "documentacao"] })
        ),
        row(btn({ id: ID.aFechar, label: "Fechar com Motivo", estilo: 4, emoji: ["lock", "bloqueado", "_trash_emoji"] })),
    ]);
}

function painelUsuario({ channel }) {
    const assumido = Temporario.get(`ticket_assumido_${channel.id}`);
    const call = callAtual(channel);
    return painelV2([
        { type: 10, content: "-# Ticket > Painel do Usuário" },
        { type: 14 },
        { type: 10, content: `## ${ico("perfil", "minha_conta", "_people_emoji")}Painel do Usuário` },
        {
            type: 10,
            content:
                `> **Atendente:** ${staffTexto(assumido)}\n` +
                `> **Call:** ${call ? `<#${call.id}>` : "`Nenhuma`"}`,
        },
        { type: 14 },
        row(
            btn({ id: ID.uCall, label: "Solicitar Call", estilo: 1, emoji: ["audio", "ligado", "conversar"] }),
            btn({ id: ID.uChamar, label: "Chamar Atendente", estilo: 2, emoji: ["sino", "_notify_emoji", "notificacoes"] }),
            btn({ id: ID.uAdd, label: "Adicionar Pessoa", estilo: 2, emoji: ["_add_emoji"] }),
            btn({ id: ID.uRem, label: "Remover Pessoa", estilo: 2, emoji: ["excluir", "_ban_emoji"] })
        ),
        row(
            btn({ id: ID.uHtml, label: "Gerar HTML", estilo: 2, emoji: ["codigocopia", "transcricao", "documentacao"] }),
            btn({ id: ID.uSair, label: "Sair do Ticket", estilo: 4, emoji: ["desfazer", "_left_emoji", "desconectado"] })
        ),
    ]);
}

function painelInfo({ channel, ownerId }) {
    const ui = Temporario.get(`ticket_ui_${channel.id}`) || {};
    const assumido = Temporario.get(`ticket_assumido_${channel.id}`);
    const categoria = Temporario.get(`ticket_categoria_${channel.id}`) || ui.categoria || "Ticket";
    const criado = Math.floor((ui.criado || channel.createdTimestamp || Date.now()) / 1000);
    const call = callAtual(channel);
    const saiu = !!Temporario.get(`ticket_saiu_${channel.id}`);
    const resolvido = estaResolvido(channel.id);
    const status = resolvido ? "Resolvido" : (saiu ? "Cliente saiu do ticket" : (assumido ? "Em atendimento" : "Aguardando atendimento"));
    const membros = typeof channel.memberCount === "number" ? String(channel.memberCount) : "—";
    return painelV2([
        { type: 10, content: "-# Ticket > Informações" },
        { type: 14 },
        { type: 10, content: `## ${ico("informacao")}Informações do Ticket` },
        {
            type: 10,
            content:
                `> **Criado por:** <@${ownerId}>\n` +
                `> **Categoria:** \`${String(categoria).replace(/`/g, "'")}\`\n` +
                `> **Staff responsável:** ${staffTexto(assumido)}\n` +
                `> **Status:** \`${status}\`\n` +
                `> **Aberto em:** <t:${criado}:f> (<t:${criado}:R>)\n` +
                `> **Membros no ticket:** \`${membros}\`\n` +
                `> **Call:** ${call ? `<#${call.id}>` : "`Nenhuma`"}\n` +
                `> **ID do ticket:** \`${channel.id}\``,
        },
    ]);
}

// ───────────────────────────── call (canal de voz privado) ─────────────────────────────

function callAtual(thread) {
    const id = Temporario.get(`ticket_call_${thread.id}`);
    if (!id) return null;
    const canal = thread.guild?.channels?.cache?.get(id);
    if (!canal) {
        Temporario.delete(`ticket_call_${thread.id}`);
        return null;
    }
    return canal;
}

function linkCanal(guildId, canalId) {
    return `https://discord.com/channels/${guildId}/${canalId}`;
}

async function criarCall(thread, owner, staffMember) {
    const guild = thread.guild;
    const P = PermissionFlagsBits;
    const base = [P.ViewChannel, P.Connect, P.Speak, P.Stream, P.UseVAD];
    const sup = configuracao.get("ConfigRoles.cargosup");
    const adm = configuracao.get("ConfigRoles.cargoadm");

    const overwrites = [
        { id: guild.roles.everyone.id, deny: [P.ViewChannel] },
        { id: owner.id, allow: base },
        { id: thread.client.user.id, allow: [...base, P.ManageChannels, P.MoveMembers] },
    ];
    if (sup && guild.roles.cache.has(sup)) overwrites.push({ id: sup, allow: base });
    if (adm && guild.roles.cache.has(adm)) overwrites.push({ id: adm, allow: base });
    if (staffMember && staffMember.id !== owner.id) overwrites.push({ id: staffMember.id, allow: base });

    const nome = `call・${owner.username || "cliente"}`.replace(/[^\p{L}\p{N}・\-_ ]/gu, "").slice(0, 90) || "call";
    const canal = await guild.channels.create({
        name: nome,
        type: ChannelType.GuildVoice,
        parent: thread.parent?.parentId || undefined,
        permissionOverwrites: overwrites,
        reason: `Call do ticket ${thread.id}`,
    });
    Temporario.set(`ticket_call_${thread.id}`, canal.id);
    return canal;
}

async function encerrarCall(thread) {
    const id = Temporario.get(`ticket_call_${thread.id}`);
    if (!id) return false;
    Temporario.delete(`ticket_call_${thread.id}`);
    const canal = thread.guild?.channels?.cache?.get(id) || await thread.guild?.channels?.fetch(id).catch(() => null);
    if (canal) await canal.delete("Call do ticket encerrada").catch(() => {});
    return true;
}

module.exports = {
    ID,
    RESPOSTAS_RAPIDAS,
    Eany,
    btn,
    row,
    ok,
    neg,
    corPrincipal,
    modoDoTicket,
    staffTexto,
    estaResolvido,
    linhasAbertura,
    montarAbertura,
    atualizarAbertura,
    aviso,
    painelAtendente,
    painelUsuario,
    painelInfo,
    callAtual,
    linkCanal,
    criarCall,
    encerrarCall,
};
