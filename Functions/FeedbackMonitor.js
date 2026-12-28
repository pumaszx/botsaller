const { EmbedBuilder, ModalBuilder, ActionRowBuilder, TextInputBuilder, TextInputStyle, ButtonBuilder, ChannelSelectMenuBuilder, ChannelType } = require("discord.js");
const { JsonDatabase } = require("wio.db");
const { res } = require("../res");
const { EmojisHelper: Emojis } = require("../DataBaseJson");

const { temGroqKey, groqChat, MODELO_RAPIDO } = require("./GroqClient");
const feedbackConfig = new JsonDatabase({ databasePath: "./DataBaseJson/feedbackConfig.json" });

// Converte o emoji do proprio bot (ex: <:checker:123>) no objeto aceito por botoes e selects
function emojiObj(nome) {
    const str = String(Emojis.get(nome) || '');
    const m = str.match(/^<(a?):(\w+):(\d+)>$/);
    if (m) return { id: m[3], name: m[2], animated: m[1] === 'a' };
    if (/^\d{10,}$/.test(str)) return { id: str };
    return undefined;
}

// ---------------------------------------------------------------------------
// Palavras proibidas
// ---------------------------------------------------------------------------

function normalizarTexto(texto) {
    return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function escapeRegex(texto) {
    return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Transforma o texto digitado no modal em uma lista limpa (virgula, ponto e virgula ou uma por linha)
function parsePalavras(texto) {
    const vistos = new Set();
    const lista = [];
    for (const bruto of String(texto || '').split(/[\n,;]+/)) {
        const palavra = bruto.replace(/`/g, '').trim().toLowerCase().slice(0, 60);
        const chave = normalizarTexto(palavra);
        if (!chave || vistos.has(chave)) continue;
        vistos.add(chave);
        lista.push(palavra);
    }
    return lista;
}

// Procura uma palavra/frase proibida no texto.
// Ignora maiusculas e acentos e so conta quando a palavra aparece inteira:
// "lixo" nao pega "luxo" e "0/10" nao pega "10/10".
function acharPalavraProibida(texto, palavras) {
    const alvo = normalizarTexto(texto);
    if (!alvo) return null;
    for (const palavra of palavras) {
        const n = normalizarTexto(palavra);
        if (!n) continue;
        const padrao = escapeRegex(n).replace(/\//g, '\\s*\\/\\s*');
        const rx = new RegExp(`(?<![\\p{L}\\p{N}])${padrao}(?![\\p{L}\\p{N}])`, 'u');
        if (rx.test(alvo)) return palavra;
    }
    return null;
}

function textoListaPalavras(palavras) {
    if (!palavras.length) return 'Nenhuma configurada';
    let texto = '';
    let usadas = 0;
    for (const p of palavras) {
        const item = `\`${p}\``;
        const novo = texto ? `${texto}, ${item}` : item;
        if (novo.length > 900) break;
        texto = novo;
        usadas++;
    }
    const resto = palavras.length - usadas;
    return resto > 0 ? `${texto} e mais ${resto}` : texto;
}

// ---------------------------------------------------------------------------
// Painel
// ---------------------------------------------------------------------------

async function painelFeedbackMonitor(interaction) {
    const config = feedbackConfig.get('config') || {};
    const status = config.status || false;
    const canais = config.canais || [];
    const palavras = config.palavras || [];
    const emoji = config.emoji || Emojis.get('checker') || '';
    const canalLogs = config.canalLogs;

    const rowVoltar = new ActionRowBuilder().addComponents(
        (() => { const b = new ButtonBuilder().setCustomId("voltarautomaticos").setLabel('Voltar').setStyle(2); const e = Emojis.get('_back_emoji'); if (e) b.setEmoji(e); return b; })()
    );

    const canaisTexto = canais.length > 0 ? canais.map(id => `<#${id}>`).join(`, `) : 'Nenhum configurado';

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Acoes Automaticas > Monitorador de Feedbacks` },
        { type: 14 },
        { type: 10, content: `**Monitorador de Feedbacks**\n> Nos canais configurados, toda mensagem que tiver uma palavra proibida e apagada e o autor e avisado. As demais mensagens recebem a reacao do emoji definido e ficam registradas no canal de logs.` },
        { type: 14 },
        { type: 10, content: `**Status:** ${status ? `${Emojis.get('checker') || ''} Ativo` : `${Emojis.get('negative') || ''} Inativo`}\n**Canais Monitorados:** ${canaisTexto}\n**Palavras Proibidas (${palavras.length}):** ${textoListaPalavras(palavras)}\n**Emoji de Reacao:** ${emoji}\n**Canal de Logs:** ${canalLogs ? `<#${canalLogs}>` : 'Nao configurado'}` },
        { type: 14 },
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: "feedback_status_select",
                placeholder: "Ativar/Desativar sistema",
                options: [
                    { label: "Ativar Sistema", value: "ativar_feedback", emoji: emojiObj('checker') },
                    { label: "Desativar Sistema", value: "desativar_feedback", emoji: emojiObj('negative') }
                ]
            }]
        },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Adicionar Canal", custom_id: "feedback_add_canal", emoji: emojiObj('_add_emoji') },
                { type: 2, style: 2, label: "Remover Canal", custom_id: "feedback_remove_canal", emoji: emojiObj('_trash_emoji') }
            ]
        },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Adicionar Palavras", custom_id: "feedback_add_palavras", emoji: emojiObj('_ban_emoji') },
                { type: 2, style: 2, label: "Remover Palavras", custom_id: "feedback_remove_palavras", emoji: emojiObj('_trash_emoji') }
            ]
        },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Configurar Emoji", custom_id: "feedback_config_emoji", emoji: emojiObj('_star_emoji') },
                { type: 2, style: 2, label: "Canal de Logs", custom_id: "feedback_config_logs", emoji: emojiObj('_messages_emoji') }
            ]
        }
    ).with({ components: [rowVoltar], flags: [64] });

    try {
        if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate().catch(() => {});
        await interaction.editReply(containerContent);
    } catch (e) {
        try { await interaction.followUp({ content: `${Emojis.get('negative') || ''} Erro ao abrir monitor de feedbacks.`, ephemeral: true }); } catch {}
    }
}

// ---------------------------------------------------------------------------
// Monitoramento das mensagens
// ---------------------------------------------------------------------------

// Apaga a mensagem se tiver palavra proibida. Retorna true quando a mensagem foi bloqueada.
async function verificarPalavrasProibidas(message, client) {
    if (!message || !message.guild || !message.author || message.author.bot) return false;

    const config = feedbackConfig.get('config') || {};
    if (!config.status) return false;
    if (!(config.canais || []).includes(message.channel.id)) return false;

    const palavras = config.palavras || [];
    if (!palavras.length) return false;

    const achada = acharPalavraProibida(message.content, palavras);
    if (!achada) return false;

    let apagada = false;
    try {
        await message.delete();
        apagada = true;
    } catch (e) {}

    if (apagada) {
        try {
            const aviso = await message.channel.send({
                content: `${Emojis.get('warn_emoji') || ''} ${message.author}, sua mensagem foi bloqueada porque contem palavras nao permitidas neste canal.`,
                allowedMentions: { users: [message.author.id] }
            });
            setTimeout(() => aviso.delete().catch(() => {}), 8000);
        } catch (e) {}
    }

    const canalLogsId = config.canalLogs;
    if (canalLogsId) {
        const canalLogs = client.channels.cache.get(canalLogsId);
        if (canalLogs) {
            const embed = new EmbedBuilder()
                .setColor('#ef4444')
                .setAuthor({ name: `${message.author.tag}`, iconURL: message.author.displayAvatarURL() })
                .setTitle(`${Emojis.get('_ban_emoji') || ''} Feedback Bloqueado`)
                .addFields(
                    { name: 'Autor', value: `${message.author} (\`${message.author.id}\`)`, inline: true },
                    { name: 'Canal', value: `<#${message.channel.id}>`, inline: true },
                    { name: 'Palavra Detectada', value: `\`${achada}\``, inline: true },
                    { name: 'Mensagem', value: message.content.slice(0, 1024) || '*Sem texto*' },
                    { name: 'Situacao', value: apagada ? 'Mensagem apagada.' : 'Nao consegui apagar a mensagem. Verifique se tenho a permissao Gerenciar Mensagens.' }
                )
                .setTimestamp();
            try { await canalLogs.send({ embeds: [embed] }); } catch (e) {}
        }
    }

    return true;
}

// Reage e registra o feedback (mensagens sem palavra proibida)
async function processarFeedback(message, client) {
    if (!message || !message.guild || message.author.bot) return;

    const config = feedbackConfig.get('config') || {};
    if (!config.status) return;

    const canais = config.canais || [];
    if (!canais.includes(message.channel.id)) return;

    if (await verificarPalavrasProibidas(message, client)) return;

    const emoji = config.emoji || Emojis.get('checker') || '';
    const canalLogsId = config.canalLogs;

    // Reagir com o emoji configurado
    try {
        if (/^\d{10,}$/.test(emoji)) {
            const emojiObjeto = message.guild.emojis.cache.get(emoji);
            if (emojiObjeto) await message.react(emojiObjeto);
            else await message.react(Emojis.get('checker') || '');
        } else {
            await message.react(emoji);
        }
    } catch (e) {
        try { await message.react(Emojis.get('checker') || ''); } catch {}
    }

    if (!canalLogsId) return;
    const canalLogs = client.channels.cache.get(canalLogsId);
    if (!canalLogs) return;

    // Analise com IA (opcional)
    let analise = null;
    if (temGroqKey() && message.content.trim().length > 0) {
        try {
            const completion = await groqChat({
                model: MODELO_RAPIDO,
                messages: [
                    { role: 'system', content: 'Voce e um analisador de feedbacks de uma loja de Robux/Roblox. Analise o feedback e responda no formato: "[POSITIVO/NEGATIVO/NEUTRO] breve resumo em 1 linha em portugues".' },
                    { role: 'user', content: message.content.slice(0, 500) }
                ],
                maxTokens: 80,
                temperature: 0.3
            });
            analise = completion.choices[0]?.message?.content?.trim();
        } catch (e) {}
    }

    const embed = new EmbedBuilder()
        .setColor(analise?.includes('[POSITIVO]') ? '#22c55e' : analise?.includes('[NEGATIVO]') ? '#ef4444' : '#5865f2')
        .setAuthor({ name: `${message.author.tag}`, iconURL: message.author.displayAvatarURL() })
        .setTitle(`${Emojis.get('codigocopia') || ''} Novo Feedback Recebido`)
        .addFields(
            { name: 'Autor', value: `${message.author} (\`${message.author.id}\`)`, inline: true },
            { name: 'Canal', value: `<#${message.channel.id}>`, inline: true },
            { name: 'Mensagem', value: message.content.slice(0, 1024) || '*Sem texto*' }
        )
        .setTimestamp();

    if (analise) {
        embed.addFields({ name: `${Emojis.get('defense_emoji') || ''} Analise da IA`, value: analise });
    }

    if (message.attachments.size > 0) {
        const img = message.attachments.find(a => a.contentType?.startsWith('image/'));
        if (img) embed.setImage(img.url);
    }

    try {
        await canalLogs.send({ embeds: [embed] });
    } catch (e) {}
}

// ---------------------------------------------------------------------------
// Modais
// ---------------------------------------------------------------------------

async function modalAddCanal(interaction) {
    const row = new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder().setCustomId('feedback_select_add_canal')
            .setPlaceholder('Pesquise e selecione o canal de feedback')
            .setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1)
    );
    return interaction.reply({ content: 'Selecione o canal que deseja monitorar.', components: [row], ephemeral: true });
}

async function modalRemoveCanal(interaction) {
    const config = feedbackConfig.get('config') || {};
    if (!config.canais || !config.canais.length) {
        return interaction.reply({ content: 'Nao ha canais de feedback configurados.', ephemeral: true });
    }
    const row = new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder().setCustomId('feedback_select_remove_canal')
            .setPlaceholder('Pesquise e selecione o canal para remover')
            .setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1)
    );
    return interaction.reply({ content: 'Selecione o canal que deseja remover do monitoramento.', components: [row], ephemeral: true });
}

async function modalAddPalavras(interaction) {
    const modal = new ModalBuilder().setCustomId('feedback_modal_add_palavras').setTitle('Adicionar Palavras Proibidas');
    modal.addComponents(
        new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('palavras').setLabel('Palavras ou frases proibidas').setPlaceholder('Separe por virgula ou uma por linha. Ex: lixo, muito ruim, 0/10').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)
        )
    );
    await interaction.showModal(modal);
}

async function modalRemovePalavras(interaction) {
    const modal = new ModalBuilder().setCustomId('feedback_modal_remove_palavras').setTitle('Remover Palavras Proibidas');
    modal.addComponents(
        new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('palavras').setLabel('Palavras ou frases para remover').setPlaceholder('Separe por virgula ou uma por linha').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)
        )
    );
    await interaction.showModal(modal);
}

async function modalConfigEmoji(interaction) {
    const config = feedbackConfig.get('config') || {};
    const modal = new ModalBuilder().setCustomId('feedback_modal_emoji').setTitle('Configurar Emoji de Reacao');
    modal.addComponents(
        new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('emoji').setLabel('Emoji (formato do bot ou ID do emoji)').setPlaceholder('Ex: 1234567890123456789').setValue(config.emoji || Emojis.get('checker') || '').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(50)
        )
    );
    await interaction.showModal(modal);
}

async function modalConfigLogs(interaction) {
    const row = new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder().setCustomId('feedback_select_logs')
            .setPlaceholder('Pesquise e selecione o canal de logs')
            .setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1)
    );
    return interaction.reply({ content: 'Selecione o canal onde os logs serao enviados.', components: [row], ephemeral: true });
}

// ---------------------------------------------------------------------------
// Handlers dos modais
// ---------------------------------------------------------------------------

async function handleModalAddCanal(interaction) {
    const canal = interaction.channels.first();
    const canalId = canal?.id;
    if (!canal || canal.type !== ChannelType.GuildText) return interaction.reply({ content: 'Selecione um canal de texto valido.', ephemeral: true });
    if (!canal) return interaction.reply({ content: `${Emojis.get('negative') || ''} | Canal \`${canalId}\` nao encontrado!`, ephemeral: true });

    let config = feedbackConfig.get('config') || {};
    const canais = config.canais || [];
    if (!canais.includes(canalId)) canais.push(canalId);
    config.canais = canais;
    feedbackConfig.set(`config`, config);

    await painelFeedbackMonitor(interaction);
    interaction.followUp({ content: `${Emojis.get('checker') || ''} | Canal <#${canalId}> adicionado ao monitoramento!`, ephemeral: true });
}

async function handleModalRemoveCanal(interaction) {
    const canal = interaction.channels.first();
    const canalId = canal?.id;
    if (!canal || canal.type !== ChannelType.GuildText) return interaction.reply({ content: 'Selecione um canal de texto valido.', ephemeral: true });
    let config = feedbackConfig.get('config') || {};
    config.canais = (config.canais || []).filter(id => id !== canalId);
    feedbackConfig.set(`config`, config);

    await painelFeedbackMonitor(interaction);
    interaction.followUp({ content: `${Emojis.get('checker') || ''} | Canal removido do monitoramento!`, ephemeral: true });
}

async function handleModalAddPalavras(interaction) {
    const novas = parsePalavras(interaction.fields.getTextInputValue('palavras'));
    if (!novas.length) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Nenhuma palavra valida foi informada!`, ephemeral: true });
    }

    let config = feedbackConfig.get('config') || {};
    const atuais = config.palavras || [];
    const existentes = new Set(atuais.map(normalizarTexto));
    let adicionadas = 0;
    for (const palavra of novas) {
        const chave = normalizarTexto(palavra);
        if (existentes.has(chave)) continue;
        existentes.add(chave);
        atuais.push(palavra);
        adicionadas++;
    }
    config.palavras = atuais;
    feedbackConfig.set('config', config);

    await painelFeedbackMonitor(interaction);
    interaction.followUp({
        content: adicionadas > 0
            ? `${Emojis.get('checker') || ''} | ${adicionadas} palavra(s) adicionada(s) a lista de proibidas!`
            : `${Emojis.get('warn_emoji') || ''} | Essas palavras ja estavam na lista.`,
        ephemeral: true
    });
}

async function handleModalRemovePalavras(interaction) {
    const alvos = new Set(parsePalavras(interaction.fields.getTextInputValue('palavras')).map(normalizarTexto));
    if (!alvos.size) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Nenhuma palavra valida foi informada!`, ephemeral: true });
    }

    let config = feedbackConfig.get('config') || {};
    const atuais = config.palavras || [];
    const restantes = atuais.filter(p => !alvos.has(normalizarTexto(p)));
    const removidas = atuais.length - restantes.length;
    config.palavras = restantes;
    feedbackConfig.set('config', config);

    await painelFeedbackMonitor(interaction);
    interaction.followUp({
        content: removidas > 0
            ? `${Emojis.get('checker') || ''} | ${removidas} palavra(s) removida(s) da lista de proibidas!`
            : `${Emojis.get('warn_emoji') || ''} | Nenhuma dessas palavras estava na lista.`,
        ephemeral: true
    });
}

async function handleModalEmoji(interaction) {
    const emoji = interaction.fields.getTextInputValue('emoji').trim();
    let config = feedbackConfig.get('config') || {};
    config.emoji = emoji;
    feedbackConfig.set(`config`, config);

    await painelFeedbackMonitor(interaction);
    interaction.followUp({ content: `${Emojis.get('checker') || ''} | Emoji de reacao configurado: ${emoji}`, ephemeral: true });
}

async function handleModalLogs(interaction) {
    const canal = interaction.channels.first();
    const canalId = canal?.id;
    if (!canal || canal.type !== ChannelType.GuildText) {
        return interaction.reply({ content: 'Selecione um canal de texto valido.', ephemeral: true });
    }
    let config = feedbackConfig.get('config') || {};
    config.canalLogs = canalId;
    feedbackConfig.set('config', config);
    await painelFeedbackMonitor(interaction);
    return interaction.followUp({ content: `${Emojis.get('checker') || ''} | Canal de logs definido como <#${canalId}>!`, ephemeral: true });
}

module.exports = {
    painelFeedbackMonitor,
    processarFeedback,
    verificarPalavrasProibidas,
    acharPalavraProibida,
    modalAddCanal,
    modalRemoveCanal,
    modalAddPalavras,
    modalRemovePalavras,
    modalConfigEmoji,
    modalConfigLogs,
    handleModalAddCanal,
    handleModalRemoveCanal,
    handleModalAddPalavras,
    handleModalRemovePalavras,
    handleModalEmoji,
    handleModalLogs,
    feedbackConfig
};
