const { EmojisHelper: Emojis } = require("../DataBaseJson");
const { eAuto, eAutoBotao } = require("./EmojiAuto");
/**
 * WarnThresholds.js
 * Sistema de punicoes automaticas por quantidade de warns.
 *
 * DB Key (SystemMod): warnThresholds.{guildId} → array de thresholds
 * Threshold: { warns: N, action: 'mute'|'kick'|'ban'|'tempban', duration: '1h'|null, label: '...' }
 *
 * Exemplo: [
 *   { warns: 3, action: 'mute',   duration: '1h',  label: '3 warns → Mute 1h'   },
 *   { warns: 5, action: 'tempban', duration: '1d', label: '5 warns → TempBan 1d' },
 *   { warns: 7, action: 'ban',    duration: null,  label: '7 warns → Ban'         }
 * ]
 */

const { ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, PermissionFlagsBits } = require('discord.js');
const { SystemMod, configuracao, EmojisHelper } = require('../DataBaseJson');
const { res } = require('../res');
const { schedulePunishment } = require('./PunishmentScheduler');
const ms = require('ms');

const E = (n) => { const v = EmojisHelper.get(n); return (v && v.trim()) ? v : ''; };

function getThresholds(guildId) {
    return SystemMod.get(`warnThresholds.${guildId}`) || [];
}

function setThresholds(guildId, arr) {
    SystemMod.set(`warnThresholds.${guildId}`, arr);
}

const ACTION_LABELS = {
    mute: 'Mute',
    kick: 'Kick',
    tempban: 'Ban Temporario',
    ban: 'Ban Permanente',
};
// Emojis do bot usados apenas em texto (emoji custom nao renderiza em label de botao/select)
const ACTION_EMOJI_KEYS = { mute: 'microphone_muted', kick: 'member_remove_emoji', tempban: 'time_emoji', ban: '_ban_emoji' };
const actionText = (a) => `${E(ACTION_EMOJI_KEYS[a]) || ''} ${ACTION_LABELS[a] || a}`.trim();
const withEmoji = (b, key) => { const e = E(key); if (e) b.setEmoji(e); else b.setEmoji(eAutoBotao(b)); return b; };

// ── Painel de configuracao de thresholds ──────────────────────────────────────
async function PainelWarnThresholds(interaction, client) {
    const guildId = interaction.guild.id;
    const thresholds = getThresholds(guildId);

    const rowVoltar = new ActionRowBuilder().addComponents(
        withEmoji(new ButtonBuilder().setCustomId('mod_voltar_painel').setLabel('Voltar').setStyle(2), '_back_emoji')
    );

    const thresholdLines = thresholds.length === 0
        ? '> *Nenhum threshold configurado.*'
        : thresholds
            .sort((a, b) => a.warns - b.warns)
            .map(t => `> **${t.warns} warns** → ${actionText(t.action)}${t.duration ? ` por \`${t.duration}\`` : ''}`)
            .join('\n');

    const rowBotoes = new ActionRowBuilder().addComponents(
        withEmoji(new ButtonBuilder().setCustomId('warnth_add').setLabel('Adicionar Threshold').setStyle(2), '_add_emoji'),
        withEmoji(new ButtonBuilder().setCustomId('warnth_remove').setLabel('Remover Threshold').setStyle(2).setDisabled(thresholds.length === 0), '_trash_emoji'),
    );

    const container = res.main(
        { type: 10, content: `-# Moderacao > Punicoes por Warns` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get('warn_emoji') || ''} Punicoes Automaticas por Warns\n\nConfigure quais punicoes sao aplicadas automaticamente quando um usuario acumula avisos.` },
        { type: 14 },
        { type: 10, content: `**Thresholds configurados:**\n${thresholdLines}` },
        { type: 14 },
        { type: 10, content: `-# Dica: quando o usuario atingir o numero de warns, a punicao e aplicada automaticamente.` }
    ).with({ components: [rowBotoes, rowVoltar], flags: [64] });

    try {
        if (interaction.replied || interaction.deferred) await interaction.editReply(container);
        else await interaction.update(container);
    } catch { try { await interaction.reply(container); } catch {} }
}

// ── Modal para adicionar threshold ────────────────────────────────────────────
async function ModalAddThreshold(interaction) {
    const modal = new ModalBuilder()
        .setCustomId('warnth_modal_add')
        .setTitle('Adicionar Threshold de Warn')
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('wt_warns').setLabel('Quantidade de warns').setPlaceholder('Ex: 3').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('wt_action').setLabel('Acao (mute / kick / tempban / ban)').setPlaceholder('mute').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(10)
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('wt_duration').setLabel('Duracao (ex: 1h, 1d) — deixe vazio pra permanente').setPlaceholder('1h').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(10)
            )
        );
    await interaction.showModal(modal);
}

// ── Submit de adicionar threshold ─────────────────────────────────────────────
async function HandleAddThresholdModal(interaction, client) {
    const guildId = interaction.guild.id;
    const warnsRaw = interaction.fields.getTextInputValue('wt_warns').trim();
    const action = interaction.fields.getTextInputValue('wt_action').trim().toLowerCase();
    const durationRaw = interaction.fields.getTextInputValue('wt_duration').trim();

    const warns = parseInt(warnsRaw);
    if (isNaN(warns) || warns <= 0) {
        return interaction.reply(res.main({ type: 10, content: `${E('negative')} Quantidade de warns invalida.` }).with({ flags: [64] }));
    }

    const validActions = ['mute', 'kick', 'tempban', 'ban'];
    if (!validActions.includes(action)) {
        return interaction.reply(res.main({ type: 10, content: `${E('negative')} Acao invalida. Use: \`mute\`, \`kick\`, \`tempban\`, \`ban\`.` }).with({ flags: [64] }));
    }

    let duration = null;
    if (durationRaw) {
        const durMs = ms(durationRaw);
        if (!durMs || isNaN(durMs)) {
            return interaction.reply(res.main({ type: 10, content: `${E('negative')} Duracao invalida. Exemplos: \`1h\`, \`1d\`, \`7d\`.` }).with({ flags: [64] }));
        }
        if ((action === 'mute') && durMs > 28 * 24 * 60 * 60 * 1000) {
            return interaction.reply(res.main({ type: 10, content: `${E('negative')} Mute max 28 dias.` }).with({ flags: [64] }));
        }
        duration = durationRaw;
    }

    const thresholds = getThresholds(guildId);
    const existing = thresholds.findIndex(t => t.warns === warns);
    if (existing >= 0) thresholds.splice(existing, 1);
    thresholds.push({ warns, action, duration, label: `${warns} warns → ${ACTION_LABELS[action]}${duration ? ` por ${duration}` : ''}` });
    setThresholds(guildId, thresholds);

    await interaction.reply(res.main({ type: 10, content: `${E('checker') || ''} Threshold adicionado: **${warns} warns → ${actionText(action)}${duration ? ` por \`${duration}\`` : ''}**` }).with({ flags: [64] }));
    setTimeout(() => PainelWarnThresholds(interaction, client).catch(() => {}), 1200);
}

// ── Select para remover threshold ─────────────────────────────────────────────
async function HandleRemoveThreshold(interaction, client) {
    const guildId = interaction.guild.id;
    const thresholds = getThresholds(guildId);

    if (thresholds.length === 0) {
        return interaction.reply(res.main({ type: 10, content: `${E('negative')} Nenhum threshold para remover.` }).with({ flags: [64] }));
    }

    const options = thresholds.sort((a, b) => a.warns - b.warns).map(t => ({
        label: `${t.warns} warns → ${ACTION_LABELS[t.action] || t.action}${t.duration ? ` por ${t.duration}` : ''}`,
        value: String(t.warns),
        description: t.action
    }));

    const row = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId('warnth_select_remove').setPlaceholder('Selecione o threshold para remover').addOptions(options)
    );
    const rowCancelar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId('warnth_cancelremove').setLabel('Cancelar').setStyle(2)
    );

    const container = res.main(
        { type: 10, content: `### ${Emojis.get('_trash_emoji') || ''} Remover Threshold\nSelecione qual threshold remover:` }
    ).with({ components: [row, rowCancelar], flags: [64] });

    try {
        if (interaction.replied || interaction.deferred) await interaction.editReply(container);
        else await interaction.update(container);
    } catch { try { await interaction.reply(container); } catch {} }
}

async function HandleSelectRemoveThreshold(interaction, client) {
    const guildId = interaction.guild.id;
    const warns = parseInt(interaction.values[0]);
    const thresholds = getThresholds(guildId);
    const newList = thresholds.filter(t => t.warns !== warns);
    setThresholds(guildId, newList);

    await interaction.update(res.main({ type: 10, content: `${E('checker') || ''} Threshold de **${warns} warns** removido.` }).with({ flags: [64] }));
    setTimeout(() => PainelWarnThresholds(interaction, client).catch(() => {}), 1200);
}

// ── Verificar e aplicar threshold apos warn ───────────────────────────────────
/**
 * Verifica se o usuario atingiu algum threshold e aplica a punicao.
 * @param {{ client, interaction, target, warnCount, guildId }} opts
 * @returns {string|null} Mensagem de punicao aplicada ou null
 */
async function checkAndApplyThresholds({ client, interaction, target, warnCount, guildId }) {
    const thresholds = getThresholds(guildId)
        .filter(t => t.warns === warnCount)
        .sort((a, b) => a.warns - b.warns);

    if (thresholds.length === 0) return null;

    const threshold = thresholds[0];
    const { action, duration } = threshold;
    const guild = interaction.guild;
    const reason = `Atingiu ${warnCount} warn(s) — punicao automatica`;
    const durMs = duration ? ms(duration) : null;

    try {
        const member = await guild.members.fetch(target.id).catch(() => null);

        if (action === 'mute') {
            if (!member || !member.moderatable) return null;
            if (!durMs) return null;
            await member.timeout(durMs, reason);

        } else if (action === 'kick') {
            if (!member || !member.kickable) return null;
            await member.kick(reason);

        } else if (action === 'tempban') {
            if (member && !member.bannable) return null;
            const expiresAt = Date.now() + (durMs || 86400000);
            schedulePunishment({ client, type: 'tempban', userId: target.id, guildId, expiresAt, reason });
            await guild.members.ban(target, { reason: `[TempBan ${duration}] ${reason}` });

        } else if (action === 'ban') {
            if (member && !member.bannable) return null;
            await guild.members.ban(target, { reason });
        }

        try { await target.send(`${E('negative') || ''} Voce recebeu uma punicao automatica no servidor **${guild.name}** por acumular **${warnCount} aviso(s)**.\n**Punicao:** ${actionText(action)}${duration ? ` por \`${duration}\`` : ''}`); } catch {}

        const logCanalId = configuracao.get('moderacao.logCanal');
        if (logCanalId) {
            try {
                const ch = await client.channels.fetch(logCanalId);
                if (ch) await ch.send(res.main(
                    { type: 10, content: `-# Moderacao > Punicao Automatica` },
                    { type: 14 },
                    { type: 10, content: `### ${Emojis.get('warn_emoji') || ''} Punicao Automatica Aplicada\n> **Usuario:** ${target.tag} (\`${target.id}\`)\n> **Warns:** ${warnCount}\n> **Punicao:** ${actionText(action)}${duration ? ` por \`${duration}\`` : ''}\n> **Motivo:** ${reason}` }
                ));
            } catch {}
        }

        return `\n-# ${Emojis.get('warn_emoji') || ''} Punicao automatica aplicada: **${actionText(action)}${duration ? ` por \`${duration}\`` : ''}** (${warnCount} warns)`;
    } catch (err) {
        console.error('[WarnThresholds] Erro ao aplicar punicao:', err.message);
        return null;
    }
}

module.exports = {
    PainelWarnThresholds,
    ModalAddThreshold,
    HandleAddThresholdModal,
    HandleRemoveThreshold,
    HandleSelectRemoveThreshold,
    checkAndApplyThresholds,
    getThresholds,
};
