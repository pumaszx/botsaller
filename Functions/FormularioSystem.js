const { EmojisHelper: Emojis } = require("../DataBaseJson");
const { eAutoBotao, eAuto } = require("./EmojiAuto");
/**
 * Sistema de Formulario / Inscricao para Staff
 * Portado do formulario_visio e integrado ao winbuxx com ComponentsV2.
 */

const { ActionRowBuilder, ButtonBuilder, ChannelSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle, RoleSelectMenuBuilder, PermissionFlagsBits } = require("discord.js");
const { configuracao, EmojisHelper } = require("../DataBaseJson");
const { res } = require("../res");
const ModoPublico = require("./ModoPublico");
const { JsonDatabase } = require("wio.db");

const E = (n) => { const v = EmojisHelper.get(n); return (v && v.trim()) ? v : ''; };

const formularioDB = new JsonDatabase({ databasePath: './DataBaseJson/formulario.json' });

function btn(id, label, style, emojiKey) {
    const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
    const e = E(emojiKey);
    if (e) b.setEmoji(e); else b.setEmoji(eAutoBotao(b));
    return b;
}

// ── Painel de Configuracao ─────────────────────────────────────────────────────
async function PainelFormulario(interaction, client) {
    const canalEnvio = configuracao.get('formulario.canalEnvio');
    const canalForms = configuracao.get('formulario.canalForms');
    const cargoStaff = configuracao.get('formulario.cargoStaff');
    const habilitado = configuracao.get('formulario.habilitado') || false;
    const perguntas = formularioDB.get('perguntas') || [];
    const titulo = configuracao.get('formulario.titulo') || 'Formulario para Staff';

    const envioTxt = canalEnvio ? `<#${canalEnvio}>` : '`Nao configurado`';
    const formsTxt = canalForms ? `<#${canalForms}>` : '`Nao configurado`';
    const cargoTxt = cargoStaff ? `<@&${cargoStaff}>` : '`Nao configurado`';
    const statusTxt = habilitado ? `${E('ligado')} Habilitado` : `${E('desligado')} Desabilitado`;

    const podeHabilitar = !!(canalEnvio && canalForms && perguntas.length > 0);

    const row1 = new ActionRowBuilder().addComponents(
        btn('form_config_canalanuncio', 'Canal do Botao', 2, 'logss'),
        btn('form_config_canalforms', 'Canal de Respostas', 2, 'logss'),
        btn('form_config_cargo', 'Cargo Staff', 2, 'cargovery'),
    );
    const row2 = new ActionRowBuilder().addComponents(
        btn('form_add_pergunta', 'Adicionar Pergunta', 2, 'sucesso'),
        btn('form_ver_perguntas', `Ver Perguntas (${perguntas.length})`, 2, '_settings_emoji'),
        btn('form_enviar_painel', 'Enviar Painel', 3, 'antena'),
    );
    const row3 = new ActionRowBuilder().addComponents(
        btn('form_toggle', habilitado ? 'Desabilitar' : 'Habilitar', habilitado ? 4 : 3, habilitado ? 'desligado' : 'ligado'),
        btn('voltarautomaticos', 'Voltar', 2, '_back_emoji'),
    );

    const container = res.main(
        { type: 10, content: `-# Painel > Acoes Automaticas > Formulario Staff` },
        { type: 14 },
        { type: 10, content: `### ${E('sucesso') || ''} Sistema de Formulario\nGerencie inscricoes para staff do servidor via formulario interativo.` },
        { type: 14 },
        { type: 10, content: `> **Status:** ${statusTxt}\n> **Titulo:** ${titulo}\n> **Canal Botao:** ${envioTxt}\n> **Respostas:** ${formsTxt}\n> **Cargo:** ${cargoTxt}\n> **Perguntas:** ${perguntas.length}` },
        { type: 14 },
        { type: 10, content: `-# Configure os canais e adicione perguntas para habilitar.` }
    ).with({ components: [row1, row2, row3], flags: [64] });

    if (interaction.message == null) interaction.reply(container);
    else interaction.update(container);
}

async function EnviarPainelFormulario(interaction, client) {
    const canalEnvio = configuracao.get('formulario.canalEnvio');
    if (!canalEnvio) {
        return interaction.reply(res.main({ type: 10, content: `${E('negative')} Configure o canal de anuncio primeiro.` }).with({ flags: [64] }));
    }
    const perguntas = formularioDB.get('perguntas') || [];
    if (perguntas.length === 0) {
        return interaction.reply(res.main({ type: 10, content: `${E('negative')} Adicione pelo menos uma pergunta antes.` }).with({ flags: [64] }));
    }

    try {
        const ch = await client.channels.fetch(canalEnvio);
        const titulo = configuracao.get('formulario.titulo') || 'Formulario para Staff';
        const descricao = configuracao.get('formulario.descricao') || 'Clique no botao abaixo para iniciar sua inscricao para a equipe de staff.';

        const rowBtn = new ActionRowBuilder().addComponents(
            btn('formulario_iniciar', 'Iniciar Formulario', ButtonBuilder.StyleSheet?.Primary || 1, 'codigocopia')
        );

        await ch.send(ModoPublico.adaptar('formulario', res.main(
            { type: 10, content: `### ${E('sucesso') || ''} ${titulo}` },
            { type: 14 },
            { type: 10, content: descricao },
            { type: 14 },
            { type: 10, content: `-# Clique no botao abaixo para iniciar o processo de inscricao.` }
        ).with({ components: [rowBtn] })));

        interaction.reply(res.main(
            { type: 10, content: `${E('checker') || ''} Painel de formulario enviado em <#${canalEnvio}>!` }
        ).with({ flags: [64] }));
    } catch (e) {
        interaction.reply(res.main({ type: 10, content: `${E('negative')} Erro: \`${e.message}\`` }).with({ flags: [64] }));
    }
}

// ── Fluxo por topico ─────────────────────────────────────────────────────────
// Cada candidato ganha um topico privado. As perguntas aparecem em containers e as respostas
// sao digitadas no chat do topico (ProcessarMensagemThread, chamado por Eventos/.../formularioThread.js).
// Sessoes e inscricoes ficam salvas em DataBaseJson/formulario.json (sobrevivem a reinicios).

const FLAG_V2 = 1 << 15;
const FLAG_EFEMERO = 1 << 6;
const COR = { pergunta: 0x5865F2, pendente: 0xFEE75C, aprovado: 0x57F287, reprovado: 0xED4245, info: 0x2B2D31 };
const MAX_RESPOSTA = 1000;

const T = (content) => ({ type: 10, content });
const S = () => ({ type: 14, divider: true, spacing: 1 });
const linha = (...componentes) => ({ type: 1, components: componentes });
const bt = (style, custom_id, label, emojiKey, disabled = false) => ({ type: 2, style, custom_id, label, emoji: eAuto(emojiKey), disabled });
function v2(componentes, cor = COR.info, flags = 0) {
    const c = { type: 17, components: componentes };
    if (cor != null) c.accent_color = cor;
    return { components: [c], flags: FLAG_V2 | flags };
}

// Sessoes em andamento: threadId -> { userId, threadId, canalId, idx, respostas[], perguntas[], titulo, perguntaMsgId, criado }
const sessoes = new Map(Object.entries(formularioDB.get('sessoes') || {}));
const filas = new Map(); // threadId -> Promise (processa uma mensagem por vez)
const salvarSessoes = () => formularioDB.set('sessoes', Object.fromEntries(sessoes));
const inscricoes = () => formularioDB.get('inscricoes') || {};
const salvarInscricao = (sub) => { const todas = inscricoes(); todas[sub.id] = sub; formularioDB.set('inscricoes', todas); };

const tituloForm = () => configuracao.get('formulario.titulo') || 'Formulario para Staff';
const barra = (feitas, total) => '▰'.repeat(feitas) + '▱'.repeat(Math.max(0, total - feitas));
const citar = (t) => String(t || 'Sem resposta').split('\n').map(l => `> ${l}`).join('\n');

function mensagemBoasVindas(s) {
    return v2([
        T(`### ${E('sucesso')} ${s.titulo}\n-# Inscricao de <@${s.userId}>`),
        S(),
        T(`Ola <@${s.userId}>! Vamos comecar a sua inscricao.\n\n**Como funciona**\n> 1. Eu vou te fazer **${s.perguntas.length} pergunta(s)**, uma de cada vez.\n> 2. Responda **aqui no chat** deste topico, com uma mensagem por pergunta.\n> 3. No final, sua inscricao e enviada para a equipe analisar.\n\n-# Sem pressa, mas responda com calma e sinceridade. Use os botoes abaixo da pergunta para voltar ou cancelar.`),
    ], COR.pergunta);
}

function mensagemPergunta(s, idx, comBotoes = true) {
    const total = s.perguntas.length;
    const comps = [
        T(`### Pergunta ${idx + 1} de ${total}\n-# ${barra(idx + 1, total)}  •  ${Math.round(((idx) / total) * 100)}% concluido`),
        S(),
        T(`**${s.perguntas[idx]}**`),
        S(),
        T(`-# Responda enviando uma mensagem aqui no chat (maximo de ${MAX_RESPOSTA} caracteres). Voce pode anexar imagens.`),
    ];
    if (comBotoes) {
        const botoes = [];
        if (idx > 0) botoes.push(bt(2, `form_refazer_${s.threadId}`, 'Voltar pergunta', '_back_emoji'));
        botoes.push(bt(4, `form_cancelar_${s.threadId}`, 'Cancelar', '_trash_emoji'));
        comps.push(linha(...botoes));
    }
    return v2(comps, COR.pergunta);
}

async function enviarPergunta(thread, s) {
    const msg = await thread.send(mensagemPergunta(s, s.idx));
    s.perguntaMsgId = msg.id;
    salvarSessoes();
}

async function tirarBotoesPerguntaAnterior(thread, s) {
    if (!s.perguntaMsgId) return;
    try {
        const msg = await thread.messages.fetch(s.perguntaMsgId);
        const idxMsg = Number.isInteger(s.perguntaMsgIdx) ? s.perguntaMsgIdx : s.idx;
        await msg.edit(mensagemPergunta(s, idxMsg, false));
    } catch (_) {}
}

async function IniciarFormulario(interaction, client) {
    const falha = (texto) => interaction.reply(res.main({ type: 10, content: `${E('negative')} ${texto}` }).with({ flags: [64] }));

    if (!configuracao.get('formulario.habilitado')) return falha('O sistema de formulario esta desabilitado no momento.');
    const perguntas = formularioDB.get('perguntas') || [];
    if (perguntas.length === 0) return falha('Ainda nao ha perguntas configuradas.');
    if (!interaction.channel || !interaction.channel.threads) return falha('Nao foi possivel abrir um topico neste canal.');

    // Ja tem inscricao em analise?
    const pendente = Object.values(inscricoes()).find(x => x.userId === interaction.user.id && x.status === 'pendente');
    if (pendente) return falha('Voce ja tem uma inscricao **em analise**. Aguarde a resposta da equipe.');

    // Ja tem um formulario aberto? Reaproveita o topico.
    for (const [threadId, s] of sessoes) {
        if (s.userId !== interaction.user.id) continue;
        const existente = await client.channels.fetch(threadId).catch(() => null);
        if (existente && !existente.archived) {
            return interaction.reply(res.main({ type: 10, content: `${E('sucesso')} Voce ja tem um formulario em andamento: <#${threadId}>` }).with({ flags: [64] }));
        }
        sessoes.delete(threadId);
        salvarSessoes();
    }

    await interaction.deferReply({ flags: FLAG_EFEMERO });

    const nome = `inscricao-${interaction.user.username}`.replace(/[^\w-]/g, '').slice(0, 90) || 'inscricao';
    let thread = null;
    try {
        thread = await interaction.channel.threads.create({
            name: nome, type: ChannelType.PrivateThread, invitable: false, autoArchiveDuration: 1440,
            reason: `Formulario de ${interaction.user.tag}`,
        });
    } catch (_) {
        try {
            thread = await interaction.channel.threads.create({ name: nome, type: ChannelType.PublicThread, autoArchiveDuration: 1440, reason: `Formulario de ${interaction.user.tag}` });
        } catch (e) {
            return interaction.editReply(res.main({ type: 10, content: `${E('negative')} Nao consegui criar o topico. Avise a equipe (o bot precisa de **Criar Topicos Privados** e **Enviar Mensagens em Topicos** neste canal).` }));
        }
    }
    await thread.members.add(interaction.user.id).catch(() => {});

    const s = {
        userId: interaction.user.id, threadId: thread.id, canalId: interaction.channel.id,
        idx: 0, respostas: [], perguntas: [...perguntas], titulo: tituloForm(), perguntaMsgId: null, criado: Date.now(),
    };
    sessoes.set(thread.id, s);
    salvarSessoes();

    await thread.send(mensagemBoasVindas(s));
    await enviarPergunta(thread, s);
    return interaction.editReply(res.main({ type: 10, content: `${E('sucesso')} Seu formulario foi aberto em <#${thread.id}>. Responda as perguntas la!` }));
}

// Chamado a cada mensagem em topico (via evento messageCreate)
function ProcessarMensagemThread(message, client) {
    const s = sessoes.get(message.channelId);
    if (!s || message.author.id !== s.userId) return Promise.resolve();
    if (message.type !== 0 && message.type !== 19) return Promise.resolve();
    const anterior = filas.get(s.threadId) || Promise.resolve();
    const atual = anterior.then(() => tratarResposta(message, client, s)).catch(e => console.error('[Formulario] erro:', e && e.message));
    filas.set(s.threadId, atual);
    return atual;
}

async function tratarResposta(message, client, s) {
    if (!sessoes.has(s.threadId)) return;
    const anexos = [...message.attachments.values()].map(a => a.url);
    const texto = [message.content.trim(), ...anexos].filter(Boolean).join('\n');
    if (!texto) return;
    if (texto.length > MAX_RESPOSTA) {
        await message.reply({ content: `${E('negative')} Sua resposta tem ${texto.length} caracteres. O maximo e **${MAX_RESPOSTA}**. Envie uma versao mais curta.`, allowedMentions: { repliedUser: false } }).catch(() => {});
        return;
    }
    s.respostas[s.idx] = texto;
    await message.react('✅').catch(() => {});

    const thread = message.channel;
    s.perguntaMsgIdx = s.idx;
    await tirarBotoesPerguntaAnterior(thread, s);

    s.idx++;
    salvarSessoes();
    if (s.idx < s.perguntas.length) {
        await enviarPergunta(thread, s);
        s.perguntaMsgIdx = s.idx;
        salvarSessoes();
        return;
    }
    await FinalizarFormulario(thread, client, s, message.author, message.member);
}

function montarLog(sub) {
    const total = sub.perguntas.length;
    const status = sub.status === 'aprovado'
        ? `**Status:** ${E('checker')} Aprovado por <@${sub.analisadoPor}> • <t:${Math.floor(sub.analisadoEm / 1000)}:R>`
        : sub.status === 'reprovado'
            ? `**Status:** ${E('negative')} Reprovado por <@${sub.analisadoPor}> • <t:${Math.floor(sub.analisadoEm / 1000)}:R>${sub.motivo ? `\n**Motivo:** ${sub.motivo}` : ''}`
            : `**Status:** Aguardando analise`;
    const info = [
        `> **Candidato:** <@${sub.userId}> (\`${sub.username}\`)`,
        `> **ID:** \`${sub.userId}\``,
        sub.contaCriada ? `> **Conta criada:** <t:${Math.floor(sub.contaCriada / 1000)}:R>` : null,
        sub.entrou ? `> **Entrou no servidor:** <t:${Math.floor(sub.entrou / 1000)}:R>` : null,
        `> **Enviado:** <t:${Math.floor(sub.enviadoEm / 1000)}:F>`,
        sub.threadId ? `> **Topico:** <#${sub.threadId}>` : null,
    ].filter(Boolean).join('\n');

    const comps = [
        { type: 9, components: [T(`### ${E('sucesso')} Nova Inscricao Recebida\n-# ${sub.titulo}  •  #${sub.id}`), T(info)], accessory: { type: 11, media: { url: sub.avatar } } },
        S(),
        T(`${status}\n-# ${total} resposta(s) enviada(s) logo abaixo.`),
    ];
    if (sub.status === 'pendente') {
        comps.push(S());
        comps.push(linha(bt(3, `form_aprovar_${sub.id}`, 'Aprovar', 'sucesso'), bt(4, `form_reprovar_${sub.id}`, 'Reprovar', 'erro')));
    }
    const cor = sub.status === 'aprovado' ? COR.aprovado : sub.status === 'reprovado' ? COR.reprovado : COR.pendente;
    return v2(comps, cor);
}

function montarRespostas(sub) {
    const blocos = sub.perguntas.map((p, i) => `**${i + 1}. ${p}**\n${citar(sub.respostas[i])}`);
    const grupos = [];
    let atual = [], tam = 0;
    for (const b of blocos) {
        if (atual.length && tam + b.length > 3300) { grupos.push(atual); atual = []; tam = 0; }
        atual.push(b); tam += b.length;
    }
    if (atual.length) grupos.push(atual);
    return grupos.map((g, n) => {
        const comps = [T(`### Respostas de ${sub.username}${grupos.length > 1 ? ` (${n + 1}/${grupos.length})` : ''}`), S()];
        g.forEach((b, i) => { comps.push(T(b.slice(0, 1400))); if (i < g.length - 1) comps.push(S()); });
        return v2(comps, COR.info);
    });
}

async function FinalizarFormulario(thread, client, s, user, member) {
    sessoes.delete(s.threadId);
    filas.delete(s.threadId);
    salvarSessoes();

    const sub = {
        id: Date.now().toString(36), userId: s.userId, username: user.username, avatar: user.displayAvatarURL({ size: 256, extension: 'png' }),
        contaCriada: user.createdTimestamp, entrou: member?.joinedTimestamp || null, titulo: s.titulo,
        perguntas: s.perguntas, respostas: s.respostas, status: 'pendente', enviadoEm: Date.now(), threadId: s.threadId,
        logCanalId: null, logMsgId: null,
    };

    let enviado = false;
    const canalForms = configuracao.get('formulario.canalForms');
    try {
        const ch = canalForms ? await client.channels.fetch(canalForms) : null;
        if (ch) {
            const principal = await ch.send(montarLog(sub));
            sub.logCanalId = ch.id;
            sub.logMsgId = principal.id;
            for (const p of montarRespostas(sub)) await ch.send(p);
            enviado = true;
        }
    } catch (e) { console.error('[Formulario] Erro ao enviar para o canal de respostas:', e.message); }
    salvarInscricao(sub);

    await thread.send(v2([
        T(`### ${E('checker')} Formulario enviado!`),
        S(),
        T(enviado
            ? `Obrigado, <@${s.userId}>! Suas respostas foram **enviadas para os ADMs analisarem**.\nEm breve sua inscricao sera **aprovada ou recusada** — o resultado chega por **mensagem direta (DM)**, entao mantenha suas DMs abertas.`
            : `Suas respostas foram salvas, mas **nao consegui avisar a equipe automaticamente**. Chame um ADM e informe o codigo \`#${sub.id}\`.`),
        S(),
        T(`-# Codigo da inscricao: #${sub.id}  •  Este topico sera fechado em instantes.`),
    ], enviado ? COR.aprovado : COR.reprovado)).catch(() => {});

    setTimeout(async () => {
        try { await thread.setLocked(true); } catch (_) {}
        try { await thread.setArchived(true); } catch (_) {}
    }, 15_000).unref?.();
}

// ── Botoes do candidato (topico) ──
function donoDaSessao(interaction, threadId) {
    const s = sessoes.get(threadId);
    if (!s) { interaction.reply(res.main({ type: 10, content: `${E('negative')} Esta sessao nao esta mais ativa. Clique em **Iniciar Formulario** novamente.` }).with({ flags: [64] })); return null; }
    if (s.userId !== interaction.user.id) { interaction.reply(res.main({ type: 10, content: `${E('negative')} Apenas quem esta preenchendo o formulario pode usar estes botoes.` }).with({ flags: [64] })); return null; }
    return s;
}

async function CancelarFormulario(interaction, client, threadId) {
    const s = donoDaSessao(interaction, threadId);
    if (!s) return;
    sessoes.delete(threadId);
    filas.delete(threadId);
    salvarSessoes();
    await interaction.deferUpdate().catch(() => {});
    try { await interaction.channel.delete('Formulario cancelado pelo candidato'); }
    catch { try { await interaction.channel.setArchived(true); } catch (_) {} }
}

async function RefazerResposta(interaction, client, threadId) {
    const s = donoDaSessao(interaction, threadId);
    if (!s) return;
    if (s.idx === 0) return interaction.deferUpdate().catch(() => {});
    await interaction.deferUpdate().catch(() => {});
    const thread = interaction.channel;
    s.perguntaMsgIdx = s.idx;
    await tirarBotoesPerguntaAnterior(thread, s);
    s.idx--;
    s.respostas.length = s.idx;
    salvarSessoes();
    await enviarPergunta(thread, s);
    s.perguntaMsgIdx = s.idx;
    salvarSessoes();
}

// ── Analise pela equipe ──
function podeAnalisar(interaction) {
    const p = interaction.memberPermissions;
    return !!p && (p.has(PermissionFlagsBits.Administrator) || p.has(PermissionFlagsBits.ManageGuild) || p.has(PermissionFlagsBits.ManageRoles));
}

function negar(interaction, texto) {
    return interaction.reply(res.main({ type: 10, content: `${E('negative')} ${texto}` }).with({ flags: [64] }));
}

async function enviarDM(client, userId, payload) {
    try { const u = await client.users.fetch(userId); await u.send(payload); return true; } catch { return false; }
}

async function AprovarCandidato(interaction, client, subId) {
    if (!podeAnalisar(interaction)) return negar(interaction, 'Voce precisa da permissao **Gerenciar Servidor** ou **Gerenciar Cargos** para analisar inscricoes.');
    const sub = inscricoes()[subId];
    if (!sub) return negar(interaction, 'Inscricao nao encontrada (pode ser de um formato antigo).');
    if (sub.status !== 'pendente') return negar(interaction, `Esta inscricao ja foi **${sub.status}**.`);

    await interaction.deferUpdate();
    sub.status = 'aprovado'; sub.analisadoPor = interaction.user.id; sub.analisadoEm = Date.now();
    salvarInscricao(sub);

    const avisos = [];
    const cargoStaff = configuracao.get('formulario.cargoStaff');
    if (cargoStaff) {
        const membro = await interaction.guild.members.fetch(sub.userId).catch(() => null);
        if (!membro) avisos.push('O candidato nao esta mais no servidor, entao o cargo nao foi entregue.');
        else { try { await membro.roles.add(cargoStaff); } catch { avisos.push('Nao consegui entregar o cargo (verifique se o cargo do bot esta acima dele).'); } }
    }
    const dm = await enviarDM(client, sub.userId, v2([
        T(`### ${E('checker')} Parabens! Inscricao aprovada`),
        S(),
        T(`Sua inscricao para **${sub.titulo}** foi **aprovada**! Bem-vindo(a) a equipe.\n-# ${interaction.guild.name}`),
    ], COR.aprovado));
    if (!dm) avisos.push('Nao consegui enviar a DM ao candidato (DMs fechadas).');

    await interaction.message.edit(montarLog(sub)).catch(() => {});
    if (avisos.length) await interaction.followUp({ content: avisos.join('\n'), flags: FLAG_EFEMERO }).catch(() => {});
}

async function AbrirMotivoReprovacao(interaction, subId) {
    if (!podeAnalisar(interaction)) return negar(interaction, 'Voce precisa da permissao **Gerenciar Servidor** ou **Gerenciar Cargos** para analisar inscricoes.');
    const sub = inscricoes()[subId];
    if (!sub) return negar(interaction, 'Inscricao nao encontrada (pode ser de um formato antigo).');
    if (sub.status !== 'pendente') return negar(interaction, `Esta inscricao ja foi **${sub.status}**.`);
    const modal = new ModalBuilder().setCustomId(`formulario_resposta_motivo_${subId}`).setTitle('Reprovar inscricao');
    modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('motivo').setLabel('Motivo (opcional, enviado ao candidato)').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(500)
    ));
    return interaction.showModal(modal);
}

async function ReprovarCandidato(interaction, client, subId) {
    if (!podeAnalisar(interaction)) return negar(interaction, 'Voce nao tem permissao para analisar inscricoes.');
    const sub = inscricoes()[subId];
    if (!sub) return negar(interaction, 'Inscricao nao encontrada.');
    if (sub.status !== 'pendente') return negar(interaction, `Esta inscricao ja foi **${sub.status}**.`);

    sub.status = 'reprovado'; sub.analisadoPor = interaction.user.id; sub.analisadoEm = Date.now();
    sub.motivo = (interaction.fields.getTextInputValue('motivo') || '').trim().slice(0, 500);
    salvarInscricao(sub);

    const dm = await enviarDM(client, sub.userId, v2([
        T(`### ${E('negative')} Inscricao nao aprovada`),
        S(),
        T(`Infelizmente sua inscricao para **${sub.titulo}** nao foi aprovada desta vez.${sub.motivo ? `\n\n**Motivo:** ${sub.motivo}` : ''}\n\nContinue participando do servidor!\n-# ${interaction.guild.name}`),
    ], COR.reprovado));

    if (interaction.isFromMessage?.()) await interaction.update(montarLog(sub));
    else { await interaction.deferReply({ flags: FLAG_EFEMERO }); await interaction.editReply({ content: 'Inscricao reprovada.' }); }
    if (!dm) await interaction.followUp({ content: 'Nao consegui enviar a DM ao candidato (DMs fechadas).', flags: FLAG_EFEMERO }).catch(() => {});
}

// ── Handlers ─────────────────────────────────────────────────────────────────
async function HandleFormularioButtons(interaction, client) {
    const cid = interaction.customId;

    if (cid === 'form_config_canalanuncio') {
        return interaction.update(res.main(
            { type: 10, content: `-# Painel > Formulario > Canal do Botao` },
            { type: 14 },
            { type: 10, content: `### Selecione onde o botao de inscricao sera enviado` }
        ).with({
            components: [
                new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId('form_select_canalanuncio').setPlaceholder('Canal do botao...').setChannelTypes(ChannelType.GuildText)),
                new ActionRowBuilder().addComponents(btn('form_voltar_painel', 'Voltar', 2, '_back_emoji'))
            ], flags: [64]
        }));
    }
    if (cid === 'form_config_canalforms') {
        return interaction.update(res.main(
            { type: 10, content: `-# Painel > Formulario > Canal de Respostas` },
            { type: 14 },
            { type: 10, content: `### Selecione onde as inscricoes serao recebidas` }
        ).with({
            components: [
                new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId('form_select_canalforms').setPlaceholder('Canal de respostas...').setChannelTypes(ChannelType.GuildText)),
                new ActionRowBuilder().addComponents(btn('form_voltar_painel', 'Voltar', 2, '_back_emoji'))
            ], flags: [64]
        }));
    }
    if (cid === 'form_config_cargo') {
        return interaction.update(res.main(
            { type: 10, content: `-# Painel > Formulario > Cargo Staff` },
            { type: 14 },
            { type: 10, content: `### Selecione o cargo que sera dado aos aprovados` }
        ).with({
            components: [
                new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId('form_select_cargo').setPlaceholder('Cargo staff...')),
                new ActionRowBuilder().addComponents(btn('form_voltar_painel', 'Voltar', 2, '_back_emoji'))
            ], flags: [64]
        }));
    }
    if (cid === 'form_add_pergunta') {
        const modal = new ModalBuilder().setCustomId('form_modal_addpergunta').setTitle('Adicionar Pergunta');
        modal.addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('pergunta').setLabel('Escreva a pergunta').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(200).setPlaceholder('Ex: Quantos anos voce tem?')
        ));
        return interaction.showModal(modal);
    }
    if (cid === 'form_ver_perguntas') {
        const perguntas = formularioDB.get('perguntas') || [];
        if (perguntas.length === 0) {
            return interaction.reply(res.main({ type: 10, content: `${E('negative')} Nenhuma pergunta cadastrada ainda.` }).with({ flags: [64] }));
        }
        const lista = perguntas.map((p, i) => `> **${i+1}.** ${p}`).join('\n');
        const rowV = new ActionRowBuilder().addComponents(
            btn('form_limpar_perguntas', 'Limpar Todas', 4, 'negative'),
            btn('form_voltar_painel', 'Voltar', 2, '_back_emoji'),
        );
        return interaction.reply(res.main(
            { type: 10, content: `-# Perguntas Cadastradas` },
            { type: 14 },
            { type: 10, content: `### ${E('sucesso') || ''} Perguntas (${perguntas.length})\n${lista}` }
        ).with({ components: [rowV], flags: [64] }));
    }
    if (cid === 'form_limpar_perguntas') {
        formularioDB.set('perguntas', []);
        return PainelFormulario(interaction, client);
    }
    if (cid === 'form_enviar_painel') return EnviarPainelFormulario(interaction, client);
    if (cid === 'form_voltar_painel') return PainelFormulario(interaction, client);
    if (cid === 'form_toggle') {
        const hab = configuracao.get('formulario.habilitado') || false;
        const canalEnvio = configuracao.get('formulario.canalEnvio');
        const canalForms = configuracao.get('formulario.canalForms');
        const perguntas = formularioDB.get('perguntas') || [];
        if (!hab && (!canalEnvio || !canalForms || perguntas.length === 0)) {
            return interaction.reply(res.main({ type: 10, content: `${E('negative')} Configure os canais e adicione perguntas primeiro.` }).with({ flags: [64] }));
        }
        configuracao.set('formulario.habilitado', !hab);
        return PainelFormulario(interaction, client);
    }
    if (cid === 'formulario_iniciar') return IniciarFormulario(interaction, client);
    if (cid.startsWith('form_cancelar_')) return CancelarFormulario(interaction, client, cid.replace('form_cancelar_', ''));
    if (cid.startsWith('form_refazer_')) return RefazerResposta(interaction, client, cid.replace('form_refazer_', ''));
    if (cid.startsWith('form_aprovar_')) return AprovarCandidato(interaction, client, cid.replace('form_aprovar_', ''));
    if (cid.startsWith('form_reprovar_')) return AbrirMotivoReprovacao(interaction, cid.replace('form_reprovar_', ''));
}

async function HandleFormularioSelect(interaction, client) {
    const cid = interaction.customId;
    if (cid === 'form_select_canalanuncio') {
        configuracao.set('formulario.canalEnvio', interaction.values[0]);
        return PainelFormulario(interaction, client);
    }
    if (cid === 'form_select_canalforms') {
        configuracao.set('formulario.canalForms', interaction.values[0]);
        return PainelFormulario(interaction, client);
    }
    if (cid === 'form_select_cargo') {
        configuracao.set('formulario.cargoStaff', interaction.values[0]);
        return PainelFormulario(interaction, client);
    }
}

async function HandleFormularioModal(interaction, client) {
    const cid = interaction.customId;
    if (cid === 'form_modal_addpergunta') {
        const pergunta = interaction.fields.getTextInputValue('pergunta');
        const perguntas = formularioDB.get('perguntas') || [];
        if (perguntas.length >= 10) {
            return interaction.reply(res.main({ type: 10, content: `${E('negative')} Maximo de 10 perguntas atingido. Remova algumas antes de adicionar.` }).with({ flags: [64] }));
        }
        perguntas.push(pergunta);
        formularioDB.set('perguntas', perguntas);
        return PainelFormulario(interaction, client);
    }
    if (cid.startsWith('formulario_resposta_motivo_')) {
        return ReprovarCandidato(interaction, client, cid.replace('formulario_resposta_motivo_', ''));
    }
    if (cid.startsWith('formulario_resposta_')) {
        // Modal de um formulario antigo (antes do fluxo por topico)
        return interaction.reply(res.main({ type: 10, content: `${E('negative')} O formulario agora funciona por topico. Clique em **Iniciar Formulario** novamente.` }).with({ flags: [64] }));
    }
}

module.exports = { PainelFormulario, EnviarPainelFormulario, HandleFormularioButtons, HandleFormularioSelect, HandleFormularioModal, ProcessarMensagemThread };
