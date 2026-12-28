const { ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ChannelSelectMenuBuilder, RoleSelectMenuBuilder, ChannelType, EmbedBuilder, AttachmentBuilder } = require("discord.js");
const { eAuto, eAutoBotao } = require("./EmojiAuto");
const { res } = require("../res");
const ModoPublico = require("./ModoPublico");
const { sorteios } = require("../DataBaseJson");
const Core = require("../Lib/SorteioCore");
const { getPermissions } = require("./PermissionsCache");
const emojis = require("../DataBaseJson/emojis.json");

const Emojis = {
    get: (name) => emojis[name] || ""
};

function applyEmoji(btn, emojiKey) {
    const e = Emojis.get(emojiKey);
    if (e && e.trim()) btn.setEmoji(e); else btn.setEmoji(eAutoBotao(btn));
    return btn;
}

function getEmojiId(emojiStr) {
    if (!emojiStr) return null;
    const match = emojiStr.match(/<a?:\w+:(\d+)>/);
    return match ? match[1] : null;
}

function getEstatisticas() {
    const allSorteios = sorteios.valueArray() || [];
    const ativos = allSorteios.filter(s => s.status === "ativo").length;
    const realizados = allSorteios.filter(s => s.status === "finalizado").length;
    const participacoes = allSorteios.reduce((acc, s) => acc + (s.participantes?.length || 0), 0);
    return { ativos, realizados, participacoes };
}

function formatDuration(ms) {
    const minutes = Math.floor(ms / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    if (days > 0) return `${days} dia${days > 1 ? 's' : ''}`;
    if (hours > 0) return `${hours} hora${hours > 1 ? `s` : ''}`;
    return `${minutes} minuto${minutes > 1 ? `s` : ''}`;
}

async function PainelSorteios(interaction, client) {
    const stats = getEstatisticas();
    const _settingsEmoji = Emojis.get('_settings_emoji');
    const rowBotoes = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder().setCustomId("criar_sorteio").setLabel('Realizar sorteio').setEmoji("<:presentes:1456162063255601162>").setStyle(2),
            new ButtonBuilder().setCustomId("gerenciar_sorteios").setLabel(`Gerenciar sorteios`)
                .setEmoji(eAuto("_settings_emoji"))
                .setStyle(2)
        );
    const rowVoltar = new ActionRowBuilder()
        .addComponents(new ButtonBuilder().setCustomId("voltar00").setLabel(`Voltar`).setEmoji(eAuto("_back_emoji")).setStyle(2));

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Sistema de Sorteios` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get('_star_emoji')} Giveaway` },
        { type: 10, content: `Gerencie todos os sorteios do seu servidor de forma intuitiva.` },
        { type: 14 },
        { type: 10, content: `> **Sorteios ativos**\n> ${Emojis.get('ligado')} \`${stats.ativos}x Ativos\`` },
        { type: 14 },
        { type: 10, content: `> **Sorteios realizados**\n> ${Emojis.get('_star_emoji')} \`${stats.realizados}x Realizados\`` },
        { type: 14 },
        { type: 10, content: `> **Participacoes totais**\n> ${Emojis.get('_people_emoji')} \`${stats.participacoes}x Usuarios\`` }
    ).with({ components: [rowBotoes, rowVoltar], flags: [64] });

    if (interaction.message == undefined) interaction.reply(containerContent);
    else interaction.update(containerContent);
}

async function ModalCriarSorteio(interaction) {
    const modal = new ModalBuilder().setCustomId('modal_criar_sorteio').setTitle(`Criar Novo Sorteio - Informacoes Basicas`);
    const tituloInput = new TextInputBuilder().setCustomId('sorteio_titulo').setLabel('Titulo do Sorteio').setPlaceholder('Ex: Sorteio de 1000 Robux!').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100);
    const descricaoInput = new TextInputBuilder().setCustomId('sorteio_descricao').setLabel('Descricao do Sorteio').setPlaceholder('Descreva o que esta sendo sorteado...').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000);
    const vencedoresInput = new TextInputBuilder().setCustomId('sorteio_vencedores').setLabel('Numero de Vencedores').setPlaceholder(`Ex: 1`).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(2);
    modal.addComponents(
        new ActionRowBuilder().addComponents(tituloInput),
        new ActionRowBuilder().addComponents(descricaoInput),
        new ActionRowBuilder().addComponents(vencedoresInput)
    );
    await interaction.showModal(modal);
}

async function PaginaSetarTempo(interaction, sorteioId) {
    const sorteioData = sorteios.get(sorteioId);
    const rowBotoes = new ActionRowBuilder()
        .addComponents(
            applyEmoji(new ButtonBuilder().setCustomId(`sorteio_tempo_manual_${sorteioId}`).setLabel(`Setar manualmente`).setStyle(2), '_lapis_emoji'),
            applyEmoji(new ButtonBuilder().setCustomId(`sorteio_cancelar_${sorteioId}`).setLabel(`Cancelar`).setStyle(2), 'negative')
        );
    const containerContent = res.main(
        { type: 10, content: `-# Painel > Criar Sorteio > Definir Tempo` },
        { type: 14 },
        { type: 10, content: `${Emojis.get('_star_emoji')} **@${interaction.user.username}**` },
        { type: 10, content: `> Setar horario de finalizacao` },
        { type: 14 },
        { type: 10, content: `### ${sorteioData?.titulo || `Sorteio`}` },
        { type: 10, content: `-# ${sorteioData?.descricao?.substring(0, 50) ||''}...` },
        { type: 14 },
        { type: 10, content: `> **Vencedores:** \`${sorteioData?.vencedores || 1}x\`` },
        { type: 10, content: `-# Etapa 2/5 - Selecao de Duracao • Hoje as ${new Date().toLocaleTimeString(`pt-BR`, { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}` },
        { type: 14 },
        { type: 1, components: [{ type: 3, custom_id: `sorteio_select_tempo_${sorteioId}`, placeholder: "Clique aqui para escolher um...", options: [
            { label: "1 minuto", description: "Teste rapido", value: "1m", emoji: eAuto("relogio") },
            { label: "5 minutos", description: "Teste", value: "5m", emoji: eAuto("relogio") },
            { label: "10 minutos", description: "Muito rapido", value: "10m", emoji: eAuto("relogio") },
            { label: "15 minutos", description: "Rapido", value: "15m", emoji: eAuto("relogio") },
            { label: "30 minutos", description: "Meia hora", value: "30m", emoji: eAuto("relogio") },
            { label: "1 hora", description: "Uma hora", value: "1h", emoji: eAuto("relogio") },
            { label: "2 horas", description: "Duas horas", value: "2h", emoji: eAuto("relogio") },
            { label: "6 horas", description: "Seis horas", value: "6h", emoji: eAuto("relogio") },
            { label: "12 horas", description: "Meio dia", value: "12h", emoji: eAuto("relogio") },
            { label: "1 dia", description: "24 horas", value: "1d", emoji: eAuto("relogio") },
            { label: "3 dias", description: "72 horas", value: "3d", emoji: eAuto("calendario") },
            { label: "7 dias", description: "Uma semana", value: "7d", emoji: eAuto("calendario") },
            { label: "14 dias", description: "Duas semanas", value: "14d", emoji: eAuto("calendario") },
            { label: "30 dias", description: "Um mes", value: "30d", emoji: eAuto("calendario") }
        ]}]}
    ).with({ components: [rowBotoes], flags: [64] });
    if (interaction.message == undefined) interaction.reply(containerContent);
    else interaction.update(containerContent);
}

async function PaginaEscolherCanal(interaction, sorteioId) {
    const sorteioData = sorteios.get(sorteioId);
    const duracao = formatDuration(sorteioData?.duracao || 0);
    const rowCanal = new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder().setCustomId(`sorteio_select_canal_${sorteioId}`).setPlaceholder(`Clique aqui para selecionar o canal...`).setChannelTypes(ChannelType.GuildText)
    );
    const rowBotoes = new ActionRowBuilder().addComponents(
        applyEmoji(new ButtonBuilder().setCustomId(`sorteio_voltar_tempo_${sorteioId}`).setLabel(`Voltar`).setStyle(2), '_back_emoji'),
        applyEmoji(new ButtonBuilder().setCustomId(`sorteio_cancelar_${sorteioId}`).setLabel(`Cancelar`).setStyle(2), 'negative')
    );
    const containerContent = res.main(
        { type: 10, content: `-# Painel > Criar Sorteio > Escolher Canal` },
        { type: 14 },
        { type: 10, content: `### # Escolher canal do sorteio` },
        { type: 14 },
        { type: 10, content: `### ${sorteioData?.titulo || `Sorteio`}` },
        { type: 10, content: `-# ${sorteioData?.descricao?.substring(0, 50) ||''}...` },
        { type: 14 },
        { type: 10, content: `> **Vencedores:** \`${sorteioData?.vencedores || 1}x\`\n> **Duracao:** \`${duracao}\`` },
        { type: 10, content: `-# Etapa 3/5 - Selecao de Canal • Hoje as ${new Date().toLocaleTimeString(`pt-BR`, { hour: '2-digit', minute: '2-digit', timeZone: `America/Sao_Paulo` })}` }
    ).with({ components: [rowCanal, rowBotoes], flags: [64] });
    if (interaction.message == undefined) interaction.reply(containerContent);
    else interaction.update(containerContent);
}

async function PaginaGerenciarCargos(interaction, sorteioId) {
    const sorteioData = sorteios.get(sorteioId);
    const duracao = formatDuration(sorteioData?.duracao || 0);
    const canal = sorteioData?.canalId ? `<#${sorteioData.canalId}>` : `Nao definido`;
    const rowCargosPermitidos = new ActionRowBuilder().addComponents(
        new RoleSelectMenuBuilder().setCustomId(`sorteio_cargos_permitidos_${sorteioId}`).setPlaceholder(`${Emojis.get('checker')||''} Clique aqui para selecionar cargos permitidos...`).setMinValues(0).setMaxValues(10)
    );
    const rowCargosBloqueados = new ActionRowBuilder().addComponents(
        new RoleSelectMenuBuilder().setCustomId(`sorteio_cargos_bloqueados_${sorteioId}`).setPlaceholder(`${Emojis.get('negative')||''} Clique aqui para selecionar cargos nao permitidos...`).setMinValues(0).setMaxValues(10)
    );
    const rowBotoes = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`sorteio_finalizar_${sorteioId}`).setLabel(`Finalizar`).setEmoji("<:presentes:1456162063255601162>").setStyle(2),
        applyEmoji(new ButtonBuilder().setCustomId(`sorteioadv:home:${sorteioId}`).setLabel(`Requisitos e extras`).setStyle(2), '_settings_emoji'),
        applyEmoji(new ButtonBuilder().setCustomId(`sorteio_voltar_canal_${sorteioId}`).setLabel(`Voltar`).setStyle(2), '_back_emoji'),
        applyEmoji(new ButtonBuilder().setCustomId(`sorteio_cancelar_${sorteioId}`).setLabel(`Cancelar`).setStyle(2), 'negative')
    );
    const containerContent = res.main(
        { type: 10, content: `-# Painel > Criar Sorteio > Gerenciar Cargos` },
        { type: 14 },
        { type: 10, content: `### @ Gerenciar permissoes de cargos` },
        { type: 14 },
        { type: 10, content: `### ${sorteioData?.titulo || `Sorteio`}` },
        { type: 10, content: `-# ${sorteioData?.descricao?.substring(0, 50) ||''}...` },
        { type: 14 },
        { type: 10, content: `> **Canal:** ${canal}\n> **Vencedores:** \`${sorteioData?.vencedores || 1}x\`\n> **Duracao:** \`${duracao}\`` },
        { type: 14 },
        { type: 10, content: `${Emojis.get('checker')} **Cargos permitidos:** Apenas usuarios com estes cargos **podem participar** do sorteio.` },
        { type: 10, content: `${Emojis.get('negative')} **Cargos bloqueados:** Usuarios com este(s) cargo(s) **NAO podem** participar do sorteio.` },
        { type: 10, content: `${Emojis.get('warn_emoji')||''} **Opcional:** Se nao quiser gerenciar os cargos, apenas **finalize** o gerenciamento do sorteio pelo botao. Para exigir convites, definir minimo de participantes ou dar entradas extras por cargo, use **Requisitos e extras**.` },
        { type: 14 },
        { type: 10, content: `-# Etapa 4/5 - Gerenciando cargos • Hoje as ${new Date().toLocaleTimeString(`pt-BR`, { hour: '2-digit', minute: '2-digit', timeZone: `America/Sao_Paulo` })}` }
    ).with({ components: [rowCargosPermitidos, rowCargosBloqueados, rowBotoes], flags: [64] });
    if (interaction.message == undefined) interaction.reply(containerContent);
    else interaction.update(containerContent);
}


function criarEmbedSorteio(sorteioData, finalizado = false, vencedores = [], opcoes = {}) {
    const participantes = sorteioData.participantes || [];
    const invalido = !!opcoes.invalido;
    const embed = new EmbedBuilder()
        .setTitle(`${Emojis.get('gift') || ''} ${sorteioData.titulo}`)
        .setDescription(sorteioData.descricao)
        .setColor(invalido ? 0xED4245 : finalizado ? 0x2f3136 : 0x5865F2)
        .addFields(
            { name: `${Emojis.get('clock') || ''} Sorteio Acaba Em`, value: invalido ? `Sorteio invalidado` : finalizado ? `Sorteio encerrado!` : `<t:${Math.floor(sorteioData.finalizaEm / 1000)}:R>`, inline: true },
            { name: `${Emojis.get('trophy') || ''} Vencedores`, value: `${sorteioData.vencedores}x`, inline: true },
            { name: `${Emojis.get('_people_emoji') || ''} Participantes`, value: `${participantes.length}x`, inline: true }
        )
        .setFooter({ text: `ID: ${sorteioData.id}` })
        .setTimestamp();

    const reqs = Core.resumoRequisitos(sorteioData);
    if (reqs.length) embed.addFields({ name: `${Emojis.get('warn_emoji') || ''} Requisitos`, value: reqs.map(l => `> ${l}`).join('\n').slice(0, 1024) });
    const bonus = Core.resumoBonus(sorteioData);
    if (bonus.length) {
        const modo = Core.normalizar(sorteioData).bonusModo === 'soma' ? 'somam' : 'vale o maior';
        embed.addFields({ name: `${Emojis.get('_star_emoji') || ''} Entradas extras (${modo})`, value: bonus.map(l => `> ${l}`).join('\n').slice(0, 1024) });
    }
    if (invalido) {
        embed.addFields({ name: `${Emojis.get('negative') || ''} Motivo`, value: `O minimo de **${Core.normalizar(sorteioData).minParticipantes}** participantes nao foi atingido.` });
    }
    if (finalizado && vencedores.length > 0) {
        embed.addFields({ name: `${Emojis.get('_flag_emoji')} Ganhadores`, value: vencedores.map(v => `<@${v}>`).join(`, `) });
    }
    return embed;
}


async function EnviarMensagemSorteio(interaction, sorteioId, client) {
    const sorteioData = sorteios.get(sorteioId);
    if (!sorteioData || !sorteioData.canalId) {
        return interaction.reply({ content: `${Emojis.get('negative')} | Erro ao criar sorteio!`, ephemeral: true });
    }
    const canal = await client.channels.fetch(sorteioData.canalId).catch(() => null);
    if (!canal) {
        return interaction.reply({ content: `${Emojis.get('negative')} | Canal nao encontrado!`, ephemeral: true });
    }

    if (Core.normalizar(sorteioData).invitesMin > 0) {
        let trackerAtivo = false;
        try { trackerAtivo = require("./InviteTracker").leitorConvites(canal.guild.id).ativo; } catch { trackerAtivo = false; }
        if (!trackerAtivo) {
            return interaction.reply({ content: `${Emojis.get('negative')} | Este sorteio exige convites, mas o **Invite Tracker** esta desligado (sem ele ninguem conseguiria participar). Ligue em /panel > Acoes Automaticas > Invite Tracker ou remova a exigencia de convites.`, ephemeral: true });
        }
    }

    const finalizaEm = Date.now() + sorteioData.duracao;
    sorteios.set(`${sorteioId}.finalizaEm`, finalizaEm);
    sorteios.set(`${sorteioId}.status`, "ativo");

    
    const containerSucesso = res.main(
        { type: 10, content: `-# Painel > Sorteio Criado` },
        { type: 14 },
        { type: 10, content: `${Emojis.get('checker')} **Sorteio postado com sucesso!**` },
        { type: 14 },
        { type: 10, content: `> O sorteio foi enviado com exito em <#${canal.id}>` }
    ).with({ components: [], flags: [64] });

    await interaction.update(containerSucesso);

    
    const sorteioAtualizado = sorteios.get(sorteioId);
    const embed = criarEmbedSorteio(sorteioAtualizado);

    const rowBotoes = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`sorteio_participar_${sorteioId}`).setLabel(`Participar`).setEmoji(eAuto("presentes")).setStyle(2),
        new ButtonBuilder().setCustomId(`sorteio_lista_${sorteioId}`).setLabel("Lista Participantes").setEmoji(eAuto("_people_emoji")).setStyle(2)
    );

    const msg = await canal.send(ModoPublico.adaptar('sorteio', { embeds: [embed], components: [rowBotoes] }));
    
    sorteios.set(`${sorteioId}.mensagemId`, msg.id);

    
    agendarFinalizacao(sorteioId, sorteioData.duracao, client);
}


// setTimeout aceita no maximo 2^31-1 ms (~24,8 dias). Acima disso o Node dispara em 1 ms e o sorteio
// encerrava na hora (era o que acontecia com 30 dias). Por isso o tempo e esperado em partes, sempre
// conferindo a data de fim salva no banco (assim "adicionar tempo" tambem passa a valer de verdade).
const MAX_TIMEOUT = 2 ** 31 - 1;
function agendarFinalizacao(sorteioId, duracao, client) {
    const dados = sorteios.get(sorteioId);
    const fim = Number(dados?.finalizaEm) > 0 ? Number(dados.finalizaEm) : Date.now() + Number(duracao || 0);
    const esperar = () => {
        const atual = sorteios.get(sorteioId);
        if (!atual || atual.status !== "ativo") return; // cancelado ou ja finalizado
        const alvo = Number(atual.finalizaEm) > 0 ? Number(atual.finalizaEm) : fim;
        const falta = alvo - Date.now();
        if (falta <= 0) {
            finalizarSorteio(sorteioId, client).catch((e) => console.error('[Sorteio] erro ao finalizar:', e?.message || e));
            return;
        }
        const t = setTimeout(esperar, Math.min(falta, MAX_TIMEOUT));
        if (t && t.unref) t.unref();
    };
    esperar();
}


// Confere quem ainda pode ganhar na hora do sorteio: saiu do servidor? ainda cumpre cargos/convites? quantas entradas tem agora?
// (convidados que sairam deixam de contar no Invite Tracker, entao quem "fabricou" convites entrando e saindo cai aqui)
async function validarParticipantes(sorteioData, guild) {
    const ids = [...new Set((sorteioData.participantes || []).map(String))];
    const snapshot = sorteioData.entradas || {};
    const cfg = Core.normalizar(sorteioData);

    let leitor = null;
    if (cfg.invitesMin > 0 && guild) {
        try { const l = require("./InviteTracker").leitorConvites(guild.id); if (l.ativo) leitor = l; } catch { leitor = null; }
    }

    const membros = new Map();
    let checou = !!guild;
    if (guild) {
        for (let i = 0; i < ids.length; i += 100) {
            const lote = ids.slice(i, i + 100);
            try {
                const col = await guild.members.fetch({ user: lote });
                for (const [id, m] of col) membros.set(id, m);
            } catch {
                checou = false; // nao deu para confirmar quem saiu: nao elimina ninguem por engano
                for (const id of lote) { const m = guild.members.cache.get(id); if (m) membros.set(id, m); }
            }
        }
    }

    const candidatos = [];
    let removidos = 0;
    for (const id of ids) {
        const m = membros.get(id);
        if (!m) {
            if (checou) { removidos++; continue; }
            candidatos.push({ id, entradas: Number(snapshot[id]) || 1 });
            continue;
        }
        const roleIds = [...m.roles.cache.keys()];
        const v = Core.verificarRequisitos(sorteioData, { roleIds, invitesValidos: leitor ? leitor.validos(id) : Infinity });
        if (!v.ok) { removidos++; continue; }
        candidatos.push({ id, entradas: Core.calcularEntradas(sorteioData, roleIds).total });
    }
    return { candidatos, removidos };
}

async function editarMensagemFinal(canal, sorteioData, vencedores, { invalido = false } = {}) {
    const msg = await canal.messages.fetch(sorteioData.mensagemId).catch(() => null);
    if (!msg) return;
    const embed = criarEmbedSorteio({ ...sorteioData, status: invalido ? "invalido" : "finalizado" }, true, vencedores, { invalido });
    const rowBotoes = invalido
        ? new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`sorteio_invalido_${sorteioData.id}`).setLabel(`Sorteio Invalidado`).setEmoji(eAuto("erro")).setStyle(2).setDisabled(true))
        : new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`sorteio_participar_${sorteioData.id}`).setLabel(`Participar`).setEmoji(eAuto("presentes")).setStyle(2).setDisabled(true),
            new ButtonBuilder().setCustomId(`sorteio_reroll_${sorteioData.id}`).setLabel(`Reroll`).setEmoji(eAuto("presentes")).setStyle(2));
    await msg.edit(ModoPublico.adaptar('sorteio', { embeds: [embed], components: [rowBotoes] }, { message: msg })).catch((e) => console.error('[Sorteio] editar mensagem:', e?.message || e));
}

const finalizando = new Set();

async function finalizarSorteio(sorteioId, client) {
    if (finalizando.has(sorteioId)) return;
    const inicial = sorteios.get(sorteioId);
    if (!inicial || inicial.status !== "ativo") return;
    finalizando.add(sorteioId);
    try { await executarFinalizacao(sorteioId, client); }
    finally { finalizando.delete(sorteioId); }
}

async function executarFinalizacao(sorteioId, client) {
    const s0 = sorteios.get(sorteioId);
    const canal = await client.channels.fetch(s0.canalId).catch(() => null);
    const guild = (canal && canal.guild) || client.guilds.cache.first() || null;
    const { candidatos, removidos } = await validarParticipantes(s0, guild);

    // o admin pode ter cancelado enquanto conferiamos os participantes
    const s = sorteios.get(sorteioId);
    if (!s || s.status !== "ativo") return;

    const decisao = Core.decidirFim(s, candidatos.length);

    if (decisao === "prorrogar") {
        const cfg = Core.normalizar(s);
        const novoFim = Date.now() + Math.max(60000, Number(s.duracao) || 3600000);
        sorteios.set(`${sorteioId}.finalizaEm`, novoFim);
        sorteios.set(`${sorteioId}.prorrogacoes`, cfg.prorrogacoes + 1);
        if (canal) {
            await atualizarEmbedSorteio(sorteioId, client);
            await canal.send(`${Emojis.get('warn_emoji') || ''} O sorteio **${s.titulo}** nao atingiu o minimo de **${cfg.minParticipantes}** participantes (${candidatos.length} validos) e foi **prorrogado** ate <t:${Math.floor(novoFim / 1000)}:F>. (${cfg.prorrogacoes + 1}/${Core.MAX_PRORROGACOES})`).catch(() => {});
        }
        agendarFinalizacao(sorteioId, s.duracao, client);
        return;
    }

    if (decisao === "invalidar") {
        sorteios.set(`${sorteioId}.status`, "invalido");
        if (canal) {
            await editarMensagemFinal(canal, sorteios.get(sorteioId), [], { invalido: true });
            await canal.send(`${Emojis.get('negative') || ''} O sorteio **${s.titulo}** foi **invalidado**: o minimo de **${Core.normalizar(s).minParticipantes}** participantes nao foi atingido (${candidatos.length} validos).`).catch(() => {});
        }
        return;
    }

    const vencedores = Core.sortear(candidatos, s.vencedores);
    sorteios.set(`${sorteioId}.status`, "finalizado");
    sorteios.set(`${sorteioId}.vencedoresIds`, vencedores);
    sorteios.set(`${sorteioId}.removidosNoSorteio`, removidos);
    if (!canal) return;

    await editarMensagemFinal(canal, sorteios.get(sorteioId), vencedores);
    if (vencedores.length > 0) {
        const mencoes = vencedores.map(v => `<@${v}>`).join(`, `);
        await canal.send(`${Emojis.get('gift') || ''} Parabens! ${mencoes} Voces ganharam o sorteio de **${s.titulo}**!`);
    } else {
        await canal.send(` O sorteio **${s.titulo}** foi encerrado sem participantes validos!`);
    }
}


async function rerollSorteio(interaction, sorteioId, client) {
    const sorteioData = sorteios.get(sorteioId);
    if (!sorteioData || sorteioData.status !== "finalizado") {
        return interaction.reply({ content: `${Emojis.get('negative')} | Este sorteio nao pode ser rerollado!`, ephemeral: true });
    }

    // o botao Reroll fica publico no canal: so o criador e os donos do bot podem usar
    const donos = await getPermissions(client.user.id).catch(() => []);
    if (interaction.user.id !== sorteioData.criador && !(donos || []).includes(interaction.user.id)) {
        return interaction.reply({ content: `${Emojis.get('negative')} | Apenas quem criou o sorteio ou a staff pode usar o reroll.`, ephemeral: true });
    }
    if (finalizando.has(sorteioId)) {
        return interaction.reply({ content: `${Emojis.get('negative')} | Reroll ja em andamento, aguarde.`, ephemeral: true });
    }
    finalizando.add(sorteioId);
    try {
        await interaction.deferReply({ ephemeral: true });
        const canal = await client.channels.fetch(sorteioData.canalId).catch(() => null);
        const guild = (canal && canal.guild) || client.guilds.cache.first() || null;
        const { candidatos } = await validarParticipantes(sorteioData, guild);

        // quem ja ganhou (no sorteio original ou em rerolls) nunca e sorteado de novo
        const jaGanhou = new Set([...(sorteioData.vencedoresAnteriores || []), ...(sorteioData.vencedoresIds || [])]);
        const restantes = candidatos.filter(c => !jaGanhou.has(c.id));
        if (restantes.length === 0) {
            return interaction.editReply({ content: `${Emojis.get('negative')} | Nao ha mais participantes validos que ainda nao ganharam.` });
        }

        const vencedores = Core.sortear(restantes, sorteioData.vencedores);
        sorteios.set(`${sorteioId}.vencedoresAnteriores`, [...jaGanhou]);
        sorteios.set(`${sorteioId}.vencedoresIds`, vencedores);
        sorteios.set(`${sorteioId}.rerolls`, (Number(sorteioData.rerolls) || 0) + 1);

        if (canal) {
            await editarMensagemFinal(canal, sorteios.get(sorteioId), vencedores);
            const mencoes = vencedores.map(v => `<@${v}>`).join(`, `);
            await canal.send(`${Emojis.get('gift') || ''} Reroll! Parabens! ${mencoes} Voces ganharam o sorteio de **${sorteioData.titulo}**!`);
        }
        await interaction.editReply({ content: `${Emojis.get('checker')} | Reroll realizado com sucesso!` });
    } catch (e) {
        console.error('[Sorteio] reroll:', e?.message || e);
        await interaction.editReply({ content: `${Emojis.get('negative')} | Nao consegui concluir o reroll.` }).catch(() => {});
    } finally {
        finalizando.delete(sorteioId);
    }
}


async function gerarListaParticipantes(interaction, sorteioId, client) {
    const sorteioData = sorteios.get(sorteioId);
    if (!sorteioData) {
        return interaction.reply({ content: `${Emojis.get('negative')} | Sorteio nao encontrado!`, ephemeral: true });
    }

    const participantes = sorteioData.participantes || [];
    if (participantes.length === 0) {
        return interaction.reply({ content: `${Emojis.get('negative')} | Nenhum participante neste sorteio ainda!`, ephemeral: true });
    }

    let lista = `Lista de Participantes - ${sorteioData.titulo}\n`;
    lista += `Total: ${participantes.length} participantes\n`;
    lista += `${`=`.repeat(50)}\n\n`;

    for (let i = 0; i < participantes.length; i++) {
        const user = await client.users.fetch(participantes[i]).catch(() => null);
        const username = user ? `${user.username} (${user.id})` : participantes[i];
        lista += `${i + 1}. ${username}\n`;
    }

    const buffer = Buffer.from(lista, `utf-8`);
    const attachment = new AttachmentBuilder(buffer, { name: `participantes_${sorteioId}.txt` });

    await interaction.reply({ content: `${Emojis.get('codigocopia')||''} Lista de participantes do sorteio **${sorteioData.titulo}**:`, files: [attachment], ephemeral: true });
}


async function atualizarEmbedSorteio(sorteioId, client) {
    const sorteioData = sorteios.get(sorteioId);
    if (!sorteioData || sorteioData.status !== "ativo") return;

    const canal = await client.channels.fetch(sorteioData.canalId).catch(() => null);
    if (!canal) return;

    const msg = await canal.messages.fetch(sorteioData.mensagemId).catch(() => null);
    if (msg) {
        const embed = criarEmbedSorteio(sorteioData);
        await msg.edit(ModoPublico.adaptar('sorteio', { embeds: [embed] }, { message: msg }));
    }
}

// Varias pessoas entrando ao mesmo tempo viram uma unica edicao da mensagem (evita rate limit do Discord).
const atualizacoes = new Map();
function agendarAtualizacao(sorteioId, client) {
    if (atualizacoes.has(sorteioId)) return;
    const t = setTimeout(() => {
        atualizacoes.delete(sorteioId);
        atualizarEmbedSorteio(sorteioId, client).catch((e) => console.error('[Sorteio] atualizar embed:', e?.message || e));
    }, 4000);
    if (t && t.unref) t.unref();
    atualizacoes.set(sorteioId, t);
}


async function ModalTempoPersonalizado(interaction, sorteioId) {
    const modal = new ModalBuilder().setCustomId(`modal_tempo_personalizado_${sorteioId}`).setTitle(`Configurar Tempo Personalizado`);
    const tempoInput = new TextInputBuilder().setCustomId('tempo_personalizado').setLabel('Duracao Personalizada').setPlaceholder('Ex: 1d 2h 30m ou 5h 15m ou 90m').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(20);
    modal.addComponents(new ActionRowBuilder().addComponents(tempoInput));
    await interaction.showModal(modal);
}

function parseTime(timeStr) {
    const regex = /(\d+)\s*(m|h|d)/gi;
    let totalMs = 0;
    let match;
    while ((match = regex.exec(timeStr)) !== null) {
        const value = parseInt(match[1]);
        const unit = match[2].toLowerCase();
        switch (unit) {
            case 'm': totalMs += value * 60 * 1000; break;
            case 'h': totalMs += value * 60 * 60 * 1000; break;
            case 'd': totalMs += value * 24 * 60 * 60 * 1000; break;
        }
    }
    return totalMs;
}

function gerarIdSorteio() {
    return `sorteio_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}


async function PaginaGerenciarSorteios(interaction, client) {
    const allSorteios = sorteios.valueArray() || [];
    const sorteiosAtivos = allSorteios.filter(s => s.status === "ativo");

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("_back_emoji")).setCustomId("sistemasorteios").setLabel(`Voltar`).setStyle(2)
    );

    if (sorteiosAtivos.length === 0) {
        const containerContent = res.main(
            { type: 10, content: `-# Painel > Gerenciamento de Sorteios` },
            { type: 14 },
            { type: 10, content: `${Emojis.get('negative')} | Nenhum sorteio ativo no momento.` }
        ).with({ components: [rowVoltar], flags: [64] });
        return interaction.update(containerContent);
    }

    const options = sorteiosAtivos.slice(0, 25).map(s => ({
        label: s.titulo.substring(0, 100),
        description: `${s.participantes?.length || 0} participantes`,
        value: s.id,
        emoji: eAuto("_people_emoji")
    }));

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Gerenciamento de Sorteios` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get('_settings_emoji')} Gerenciamento de giveaways` },
        { type: 10, content: `Selecione um dos \`${sorteiosAtivos.length}x\` sorteios ativos para gerenciar.` },
        { type: 10, content: `-# Hoje as ${new Date().toLocaleTimeString(`pt-BR`, { hour: '2-digit', minute: '2-digit', timeZone: `America/Sao_Paulo` })}` },
        { type: 14 },
        { type: 1, components: [{ type: 3, custom_id: "gerenciar_sorteio_select", placeholder: "Selecione um sorteio para gerenciar", options }] }
    ).with({ components: [rowVoltar], flags: [64] });

    interaction.update(containerContent);
}


async function PaginaGerenciarSorteioEspecifico(interaction, sorteioId, client) {
    const sorteioData = sorteios.get(sorteioId);
    if (!sorteioData) {
        return interaction.reply({ content: `${Emojis.get('negative')} | Sorteio nao encontrado!`, ephemeral: true });
    }

    const criador = await client.users.fetch(sorteioData.criador).catch(() => null);
    const participantes = sorteioData.participantes || [];
    const inicializacao = new Date(sorteioData.criadoEm);
    const finalizacao = new Date(sorteioData.finalizaEm);

    const rowBotoes1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("_confirm_emoji")).setCustomId(`gerenciar_forcar_${sorteioId}`).setLabel(`Forcar finalizacao`).setStyle(2),
        new ButtonBuilder().setEmoji(eAuto("_add_emoji")).setCustomId(`gerenciar_addtempo_${sorteioId}`).setLabel(`Adicionar tempo`).setStyle(2),
        new ButtonBuilder().setEmoji(eAuto("_trash_emoji")).setCustomId(`gerenciar_descontinuar_${sorteioId}`).setLabel(`Descontinuar`).setStyle(2)
    );

    const rowBotoes2 = new ActionRowBuilder().addComponents(
        (() => { const b = new ButtonBuilder().setCustomId(`gerenciar_verparticipantes_${sorteioId}`).setLabel(`Ver participantes`).setStyle(2); const e = Emojis.get('codigocopia'); if (e) b.setEmoji(e); return b; })(),
        new ButtonBuilder().setEmoji(eAuto("_back_emoji")).setCustomId("gerenciar_sorteios").setLabel(`Voltar`).setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Gerenciamento > ${sorteioData.titulo}` },
        { type: 14 },
        { type: 10, content: `### ${sorteioData.titulo}` },
        { type: 10, content: `-# ${sorteioData.descricao?.substring(0, 100) ||''}` },
        { type: 14 },
        { type: 10, content: `> **Criador:** <@${sorteioData.criador}>\n> **Canal:** <#${sorteioData.canalId}>\n> **Participantes:** \`${participantes.length}x\`\n> **Vencedores:** \`${sorteioData.vencedores}x\`` },
        { type: 14 },
        ...(() => { const l = [...Core.resumoRequisitos(sorteioData), ...Core.resumoBonus(sorteioData).map(b => `Entradas extras: ${b}`)]; return l.length ? [{ type: 10, content: `> **Requisitos e extras**\n${l.map(x => `> ${x}`).join('\n')}` }, { type: 14 }] : []; })(),
        { type: 10, content: `> ${Emojis.get('names') || ''} **ID do Sorteio**\n> -# ${sorteioId}` },
        { type: 14 },
        { type: 10, content: `> ${Emojis.get('relogio')||''} **Inicializacao**\n> -# ${inicializacao.toLocaleDateString(`pt-BR`)} ${inicializacao.toLocaleTimeString(`pt-BR`, { hour: '2-digit', minute: `2-digit` })}` },
        { type: 10, content: `> ${Emojis.get('relogio')||''} **Finalizacao**\n> -# ${finalizacao.toLocaleDateString(`pt-BR`)} ${finalizacao.toLocaleTimeString(`pt-BR`, { hour: '2-digit', minute: `2-digit` })} (<t:${Math.floor(sorteioData.finalizaEm / 1000)}:R>)` },
        { type: 14 },
        { type: 10, content: `-# Painel de Gerenciamento • Hoje as ${new Date().toLocaleTimeString(`pt-BR`, { hour: '2-digit', minute: '2-digit', timeZone: `America/Sao_Paulo` })}` }
    ).with({ components: [rowBotoes1, rowBotoes2], flags: [64] });

    interaction.update(containerContent);
}


async function PaginaConfirmarForcarFinalizacao(interaction, sorteioId) {
    const sorteioData = sorteios.get(sorteioId);
    const rowBotoes = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("_confirm_emoji")).setCustomId(`confirmar_forcar_${sorteioId}`).setLabel(`Confirmar`).setStyle(2),
        new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId(`gerenciar_sorteio_${sorteioId}`).setLabel(`Cancelar`).setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Confirmar Forcar Finalizacao` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get('warn_emoji')||''} Confirmar Forcar Finalizacao` },
        { type: 10, content: `Tem certeza que deseja forcar a finalizacao do sorteio **${sorteioData?.titulo}**?\n\nIsso ira sortear os vencedores imediatamente, mesmo antes do tempo acabar.` }
    ).with({ components: [rowBotoes], flags: [64] });

    interaction.update(containerContent);
}


async function PaginaConfirmarDescontinuar(interaction, sorteioId) {
    const sorteioData = sorteios.get(sorteioId);
    const rowBotoes = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("_confirm_emoji")).setCustomId(`confirmar_descontinuar_${sorteioId}`).setLabel(`Confirmar`).setStyle(2),
        new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId(`gerenciar_sorteio_${sorteioId}`).setLabel(`Cancelar`).setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Confirmar Descontinuar Sorteio` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get('warn_emoji')||''} Confirmar Descontinuar Sorteio` },
        { type: 10, content: `Tem certeza que deseja descontinuar o sorteio **${sorteioData?.titulo}**?\n\n**ATENCAO:** Nenhum vencedor sera sorteado e o sorteio sera cancelado permanentemente.` }
    ).with({ components: [rowBotoes], flags: [64] });

    interaction.update(containerContent);
}


async function ModalAdicionarTempo(interaction, sorteioId) {
    const modal = new ModalBuilder().setCustomId(`modal_addtempo_${sorteioId}`).setTitle(`${Emojis.get('relogio')||''} Adicionar Tempo ao Sorteio`);
    const tempoInput = new TextInputBuilder()
        .setCustomId('tempo_adicionar')
        .setLabel('Tempo para Adicionar')
        .setPlaceholder('Ex: 30m, 1h, 2h, 1d')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(20);
    modal.addComponents(new ActionRowBuilder().addComponents(tempoInput));
    await interaction.showModal(modal);
}


async function descontinuarSorteio(interaction, sorteioId, client) {
    const sorteioData = sorteios.get(sorteioId);
    if (!sorteioData) return;

    sorteios.set(`${sorteioId}.status`, "cancelado");

    const canal = await client.channels.fetch(sorteioData.canalId).catch(() => null);
    if (canal) {
        const msg = await canal.messages.fetch(sorteioData.mensagemId).catch(() => null);
        if (msg) {
            const participantes = sorteioData.participantes || [];
            const tempoDecorrido = formatDuration(Date.now() - sorteioData.criadoEm);
            
            const embed = new EmbedBuilder()
                .setTitle(sorteioData.titulo)
                .setDescription(sorteioData.descricao)
                .setColor(0xFF0000)
                .addFields(
                    { name: `${Emojis.get('negative')||''} Cancelado`, value: `ha ${tempoDecorrido}`, inline: true },
                    { name: `${Emojis.get('trophy')||''} Vencedores`, value: `${sorteioData.vencedores}x`, inline: true },
                    { name: `${Emojis.get('members')||''} Participantes`, value: `${participantes.length}x`, inline: true }
                )
                .setFooter({ text: `teste - sorteio • Hoje as ${new Date().toLocaleTimeString(`pt-BR`, { hour: '2-digit', minute: '2-digit', timeZone: `America/Sao_Paulo` })}` });

            const rowBotoes = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId(`sorteio_cancelado_${sorteioId}`).setLabel(`Sorteio Cancelado`).setStyle(2).setDisabled(true)
            );

            await msg.edit(ModoPublico.adaptar('sorteio', { embeds: [embed], components: [rowBotoes] }, { message: msg }));
        }

        await canal.send(`${Emojis.get('checker')} Sorteio cancelado com exito.`);
    }

    await interaction.update({ content: `${Emojis.get('checker')} | Sorteio descontinuado com sucesso!`, components: [], embeds: [] });
}


async function forcarFinalizacao(interaction, sorteioId, client) {
    await interaction.update({ content: `${Emojis.get('loading')} | Finalizando sorteio...`, components: [], embeds: [] });
    await finalizarSorteio(sorteioId, client);
    await interaction.editReply({ content: `${Emojis.get('checker')} | Sorteio finalizado com sucesso!` });
}

/* ====================================================================== participacao */
async function participarSorteio(interaction, sorteioId, client) {
    const s = sorteios.get(sorteioId);
    if (!s || s.status !== "ativo") {
        return interaction.reply({ content: `${Emojis.get('negative')} | Este sorteio nao esta mais ativo!`, ephemeral: true });
    }
    const userId = interaction.user.id;
    const participantes = s.participantes || [];

    if (participantes.includes(userId)) {
        const n = Number(s.entradas?.[userId]) || 1;
        const rowSair = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`sorteioadv:sair:${sorteioId}`).setLabel(`Sair do sorteio`).setStyle(4)
        );
        return interaction.reply({ content: `${Emojis.get('negative')} | Voce ja esta participando deste sorteio com **${n}** entrada${n > 1 ? 's' : ''}. Quer sair?`, components: [rowSair], ephemeral: true });
    }

    const cfg = Core.normalizar(s);
    const roleIds = interaction.member?.roles?.cache ? [...interaction.member.roles.cache.keys()] : [];

    let invitesValidos = 0;
    if (cfg.invitesMin > 0) {
        let leitor = null;
        try { leitor = require("./InviteTracker").leitorConvites(interaction.guildId); } catch { leitor = null; }
        if (!leitor || !leitor.ativo) {
            return interaction.reply({ content: `${Emojis.get('negative')} | Nao consegui conferir seus convites agora (Invite Tracker desligado). Avise a staff.`, ephemeral: true });
        }
        invitesValidos = leitor.validos(userId);
    }

    const v = Core.verificarRequisitos(s, { roleIds, invitesValidos });
    if (!v.ok) {
        const msgs = {
            cargo: `Voce nao possui os cargos necessarios para participar!`,
            bloqueado: `Voce possui um cargo que nao pode participar deste sorteio!`,
            invites: `Voce precisa de **${v.precisa}** convite${v.precisa > 1 ? 's' : ''} valido${v.precisa > 1 ? 's' : ''} para participar. Voce tem **${v.tem}** (faltam **${v.falta}**). Use \`/invites\` para ver os seus.`,
        };
        return interaction.reply({ content: `${Emojis.get('negative')} | ${msgs[v.codigo] || 'Voce nao pode participar deste sorteio.'}`, ephemeral: true });
    }

    const entrada = Core.calcularEntradas(s, roleIds);
    // sem await entre ler e gravar: dois cliques seguidos nao duplicam a pessoa
    sorteios.set(`${sorteioId}.participantes`, [...participantes, userId]);
    sorteios.set(`${sorteioId}.entradas`, { ...(s.entradas || {}), [userId]: entrada.total });
    agendarAtualizacao(sorteioId, client);

    const extra = entrada.total > 1 ? `\nSuas entradas: **${entrada.total}** (bonus de cargo: +${entrada.extra})` : '';
    return interaction.reply({ content: `${Emojis.get('checker')} | Voce esta participando do sorteio **${s.titulo}**! ${Emojis.get('giveaway') || ''}${extra}`, ephemeral: true });
}

async function sairSorteio(interaction, sorteioId, client) {
    const s = sorteios.get(sorteioId);
    if (!s || s.status !== "ativo") {
        return interaction.update({ content: `${Emojis.get('negative')} | Este sorteio nao esta mais ativo!`, components: [] });
    }
    const userId = interaction.user.id;
    const entradas = { ...(s.entradas || {}) };
    delete entradas[userId];
    sorteios.set(`${sorteioId}.participantes`, (s.participantes || []).filter(id => id !== userId));
    sorteios.set(`${sorteioId}.entradas`, entradas);
    agendarAtualizacao(sorteioId, client);
    return interaction.update({ content: `${Emojis.get('checker')} | Voce saiu do sorteio **${s.titulo}**.`, components: [] });
}

// O bot guardava o horario de fim, mas o timer so existia na memoria: depois de um reinicio o sorteio nunca acabava.
function restaurarSorteios(client) {
    let total = 0;
    for (const s of (sorteios.valueArray() || [])) {
        if (s && s.status === "ativo" && s.mensagemId && s.id) {
            agendarFinalizacao(s.id, s.duracao, client);
            total++;
        }
    }
    return total;
}

/* ====================================================================== painel: requisitos e extras */
const responder = (interaction, conteudo) => (interaction.message == undefined ? interaction.reply(conteudo) : interaction.update(conteudo));
const horaAgora = () => new Date().toLocaleTimeString(`pt-BR`, { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

async function PaginaAvancado(interaction, sorteioId) {
    const s = sorteios.get(sorteioId);
    if (!s) return interaction.reply({ content: `${Emojis.get('negative')} | Sorteio nao encontrado!`, ephemeral: true });
    const cfg = Core.normalizar(s);

    let trackerAtivo = true;
    if (cfg.invitesMin > 0) {
        try { trackerAtivo = require("./InviteTracker").leitorConvites(interaction.guildId).ativo; } catch { trackerAtivo = false; }
    }
    const bonus = Core.resumoBonus(s);
    const modo = cfg.bonusModo === 'soma' ? 'os bonus somam' : 'vale o maior bonus';

    const rows = [
        new ActionRowBuilder().addComponents(
            applyEmoji(new ButtonBuilder().setCustomId(`sorteioadv:inv:${sorteioId}`).setLabel(`Convites minimos`).setStyle(2), '_people_emoji'),
            applyEmoji(new ButtonBuilder().setCustomId(`sorteioadv:min:${sorteioId}`).setLabel(`Minimo de participantes`).setStyle(2), '_flag_emoji'),
            applyEmoji(new ButtonBuilder().setCustomId(`sorteioadv:cargos:${sorteioId}`).setLabel(`Entradas por cargo`).setStyle(2), '_star_emoji')
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`sorteio_finalizar_${sorteioId}`).setLabel(`Finalizar`).setEmoji("<:presentes:1456162063255601162>").setStyle(2),
            applyEmoji(new ButtonBuilder().setCustomId(`sorteioadv:voltar:${sorteioId}`).setLabel(`Voltar`).setStyle(2), '_back_emoji'),
            applyEmoji(new ButtonBuilder().setCustomId(`sorteio_cancelar_${sorteioId}`).setLabel(`Cancelar`).setStyle(2), 'negative')
        ),
    ];

    const partes = [
        { type: 10, content: `-# Painel > Criar Sorteio > Requisitos e Extras` },
        { type: 14 },
        { type: 10, content: `### ${s.titulo || 'Sorteio'}` },
        { type: 14 },
        { type: 10, content: `> **Convites minimos para entrar:** ${cfg.invitesMin > 0 ? `\`${cfg.invitesMin}\` convite(s) valido(s)` : '`Desativado`'}` },
        { type: 10, content: `> **Minimo de participantes:** ${cfg.minParticipantes > 0 ? `\`${cfg.minParticipantes}\` - se nao atingir, ${cfg.acaoMinimo === 'prorrogar' ? `prorroga (ate ${Core.MAX_PRORROGACOES}x)` : 'o sorteio e invalidado'}` : '`Desativado`'}` },
        { type: 10, content: `> **Entradas extras por cargo** (${modo}):\n${bonus.length ? bonus.map(b => `> ${b}`).join('\n') : '> `Nenhum configurado`'}` },
        { type: 14 },
    ];
    if (cfg.invitesMin > 0 && !trackerAtivo) {
        partes.push({ type: 10, content: `${Emojis.get('warn_emoji') || ''} **O Invite Tracker esta desligado.** Sem ele ninguem consegue participar. Ligue em /panel > Acoes Automaticas > Invite Tracker antes de finalizar.` });
    }
    partes.push({ type: 10, content: `-# Os convites contados sao os do Invite Tracker (so conta quem entrou depois dele ser ligado). No sorteio, quem saiu do servidor ou deixou de cumprir os requisitos e removido. • Etapa 5/5 • Hoje as ${horaAgora()}` });

    return responder(interaction, res.main(...partes).with({ components: rows, flags: [64] }));
}

async function PaginaEntradasCargos(interaction, sorteioId) {
    const s = sorteios.get(sorteioId);
    if (!s) return interaction.reply({ content: `${Emojis.get('negative')} | Sorteio nao encontrado!`, ephemeral: true });
    const cfg = Core.normalizar(s);
    const bonus = Core.resumoBonus(s);

    const rowRole = new ActionRowBuilder().addComponents(
        new RoleSelectMenuBuilder().setCustomId(`sorteioadv:role:${sorteioId}`).setPlaceholder(`Selecione um cargo para definir entradas extras...`).setMinValues(1).setMaxValues(1)
    );
    const rowBotoes = new ActionRowBuilder().addComponents(
        applyEmoji(new ButtonBuilder().setCustomId(`sorteioadv:modo:${sorteioId}`).setLabel(`Modo: ${cfg.bonusModo === 'soma' ? 'somar bonus' : 'maior bonus'}`).setStyle(2), '_settings_emoji'),
        applyEmoji(new ButtonBuilder().setCustomId(`sorteioadv:limpar:${sorteioId}`).setLabel(`Limpar todos`).setStyle(2).setDisabled(!bonus.length), '_trash_emoji'),
        applyEmoji(new ButtonBuilder().setCustomId(`sorteioadv:home:${sorteioId}`).setLabel(`Voltar`).setStyle(2), '_back_emoji')
    );

    return responder(interaction, res.main(
        { type: 10, content: `-# Painel > Criar Sorteio > Requisitos e Extras > Entradas por cargo` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get('_star_emoji') || ''} Entradas extras por cargo` },
        { type: 10, content: `Todo participante tem **1 entrada**. Quem tiver um destes cargos ganha entradas extras e, por isso, mais chance de ser sorteado.` },
        { type: 14 },
        { type: 10, content: bonus.length ? bonus.map(b => `> ${b}`).join('\n') : '> `Nenhum cargo configurado`' },
        { type: 14 },
        { type: 10, content: `**Modo maior bonus:** se a pessoa tem varios cargos, vale so o maior bonus.\n**Modo somar:** todos os bonus dos cargos dela se somam.\n-# Selecione um cargo ja configurado para editar ou colocar 0 para remover (maximo ${Core.MAX_CARGOS_BONUS} cargos). • Hoje as ${horaAgora()}` }
    ).with({ components: [rowRole, rowBotoes], flags: [64] }));
}

async function ModalInvitesMin(interaction, sorteioId) {
    const s = Core.normalizar(sorteios.get(sorteioId));
    const modal = new ModalBuilder().setCustomId(`sorteioadv:minv:${sorteioId}`).setTitle(`Convites minimos para participar`);
    const input = new TextInputBuilder().setCustomId('invites').setLabel('Convites validos necessarios (0 = desativar)')
        .setPlaceholder('Ex: 3').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(4);
    if (s.invitesMin > 0) input.setValue(String(s.invitesMin));
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}

async function ModalMinimoParticipantes(interaction, sorteioId) {
    const s = Core.normalizar(sorteios.get(sorteioId));
    const modal = new ModalBuilder().setCustomId(`sorteioadv:mmin:${sorteioId}`).setTitle(`Minimo de participantes`);
    const minimo = new TextInputBuilder().setCustomId('minimo').setLabel('Minimo para o sorteio valer (0 = desativar)')
        .setPlaceholder('Ex: 20').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(6);
    if (s.minParticipantes > 0) minimo.setValue(String(s.minParticipantes));
    const acao = new TextInputBuilder().setCustomId('acao').setLabel('Se nao atingir: cancelar ou prorrogar?')
        .setPlaceholder('cancelar  ou  prorrogar').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(10).setValue(s.acaoMinimo);
    modal.addComponents(new ActionRowBuilder().addComponents(minimo), new ActionRowBuilder().addComponents(acao));
    await interaction.showModal(modal);
}

async function ModalBonusCargo(interaction, sorteioId, roleId) {
    const s = Core.normalizar(sorteios.get(sorteioId));
    const atual = s.bonusCargos.find(b => b.id === roleId);
    const modal = new ModalBuilder().setCustomId(`sorteioadv:mrole:${sorteioId}:${roleId}`).setTitle(`Entradas extras do cargo`);
    const input = new TextInputBuilder().setCustomId('extra').setLabel(`Entradas extras (0 = remover)`)
        .setPlaceholder(`Ex: 2 (a pessoa passa a ter 3 entradas)`).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3);
    if (atual) input.setValue(String(atual.extra));
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}

module.exports = {
    PainelSorteios, ModalCriarSorteio, PaginaSetarTempo, PaginaEscolherCanal, PaginaGerenciarCargos,
    EnviarMensagemSorteio, ModalTempoPersonalizado, parseTime, gerarIdSorteio, formatDuration,
    rerollSorteio, gerarListaParticipantes, atualizarEmbedSorteio, finalizarSorteio, agendarFinalizacao,
    criarEmbedSorteio, PaginaGerenciarSorteios, PaginaGerenciarSorteioEspecifico, PaginaConfirmarForcarFinalizacao,
    PaginaConfirmarDescontinuar, ModalAdicionarTempo, descontinuarSorteio, forcarFinalizacao,
    participarSorteio, sairSorteio, restaurarSorteios, agendarAtualizacao, validarParticipantes,
    PaginaAvancado, PaginaEntradasCargos, ModalInvitesMin, ModalMinimoParticipantes, ModalBonusCargo
};
