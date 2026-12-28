const { EmojisHelper: Emojis } = require("../DataBaseJson");
const { eAutoBotao } = require("./EmojiAuto");
const { ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder, ChannelType } = require("discord.js");
const { configuracao, EmojisHelper } = require("../DataBaseJson");
const { res } = require("../res");

const E = (n) => { const v = EmojisHelper.get(n); return (v && v.trim()) ? v : ''; };

function btn(id, label, style, emojiKey) {
    const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
    const e = E(emojiKey);
    if (e) b.setEmoji(e); else b.setEmoji(eAutoBotao(b));
    return b;
}

async function PainelModeracao(interaction, client) {
    const logCanal = configuracao.get('moderacao.logCanal');
    const reportCanal = configuracao.get('moderacao.reportCanal');
    const cargoMod = configuracao.get('moderacao.cargoMod');
    const habilitado = configuracao.get('moderacao.habilitado') || false;

    const logTxt = logCanal ? `<#${logCanal}>` : '`Nao configurado`';
    const reportTxt = reportCanal ? `<#${reportCanal}>` : '`Nao configurado`';
    const cargoTxt = cargoMod ? `<@&${cargoMod}>` : '`Nao configurado`';
    const statusTxt = habilitado ? `${E('ligado')} Habilitado` : `${E('desligado')} Desabilitado`;

    const podeHabilitar = !!(logCanal && cargoMod);

    const menu = new StringSelectMenuBuilder()
        .setCustomId('mod_config_menu')
        .setPlaceholder('Selecione o que deseja configurar...')
        .addOptions(
            { label: 'Canal de Logs', description: 'Escolha onde as ações serão registradas', value: 'mod_config_logcanal' },
            { label: 'Canal de Reports', description: 'Escolha onde denúncias serão enviadas', value: 'mod_config_reportcanal' },
            { label: 'Cargo Moderador', description: 'Defina o cargo da equipe de moderação', value: 'mod_config_cargo' },
            { label: 'Punições por Warns', description: 'Configure ações automáticas por avisos', value: 'mod_warn_thresholds' },
        );
    const row1 = new ActionRowBuilder().addComponents(menu);
    const row2 = new ActionRowBuilder().addComponents(
        btn('mod_toggle', habilitado ? 'Desabilitar Moderação' : 'Habilitar Moderação', habilitado ? 4 : 3, habilitado ? 'desligado' : 'ligado'),
    );
    const row3 = new ActionRowBuilder().addComponents(
        btn('voltarconfigs', 'Voltar', 2, '_back_emoji'),
    );

    const container = res.main(
        { type: 10, content: `-# Painel > Moderacao` },
        { type: 14 },
        { type: 10, content: `### ${E('negative') || ''} Sistema de Moderacao\nComandos: \`/ban\`, \`/kick\`, \`/mute\`, \`/unmute\`, \`/tempban\`, \`/unban\`, \`/softban\`, \`/slowmode\`, \`/warn\`, \`/warns\`, \`/report\`, \`/lock\`, \`/unlock\`, \`/call\`` },
        { type: 14 },
        { type: 10, content: `> **Status:** ${statusTxt}\n> **Log:** ${logTxt}\n> **Reports:** ${reportTxt}\n> **Cargo Mod:** ${cargoTxt}` },
        { type: 14 },
        { type: 10, content: `-# Configure o canal de logs e cargo para habilitar.\n-# Punicoes por Warns: defina acoes automaticas ao atingir X avisos.` }
    ).with({ components: [row1, row2, row3], flags: [64] });

    if (interaction.message == null) interaction.reply(container);
    else interaction.update(container);
}

async function ModConfigLogCanal(interaction) {
    const row = new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder().setCustomId('mod_select_logcanal').setPlaceholder('Selecione o canal de logs...').setChannelTypes(ChannelType.GuildText)
    );
    const rowV = new ActionRowBuilder().addComponents(btn('mod_voltar_painel', 'Voltar', 2, '_back_emoji'));
    interaction.update(res.main(
        { type: 10, content: `-# Painel > Moderacao > Canal de Logs` },
        { type: 14 },
        { type: 10, content: `### ${E('logss') || ''} Configurar Canal de Logs\nSelecione o canal onde as acoes de moderacao serao registradas.` }
    ).with({ components: [row, rowV], flags: [64] }));
}

async function ModConfigReportCanal(interaction) {
    const row = new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder().setCustomId('mod_select_reportcanal').setPlaceholder('Selecione o canal de reports...').setChannelTypes(ChannelType.GuildText)
    );
    const rowV = new ActionRowBuilder().addComponents(btn('mod_voltar_painel', 'Voltar', 2, '_back_emoji'));
    interaction.update(res.main(
        { type: 10, content: `-# Painel > Moderacao > Canal de Reports` },
        { type: 14 },
        { type: 10, content: `### ${E('logss') || ''} Configurar Canal de Reports\nSelecione o canal onde os reports dos usuarios serao enviados.` }
    ).with({ components: [row, rowV], flags: [64] }));
}

async function ModConfigCargo(interaction) {
    const row = new ActionRowBuilder().addComponents(
        new RoleSelectMenuBuilder().setCustomId('mod_select_cargo').setPlaceholder('Selecione o cargo moderador...')
    );
    const rowV = new ActionRowBuilder().addComponents(btn('mod_voltar_painel', 'Voltar', 2, '_back_emoji'));
    interaction.update(res.main(
        { type: 10, content: `-# Painel > Moderacao > Cargo Moderador` },
        { type: 14 },
        { type: 10, content: `### ${E('cargovery') || ''} Configurar Cargo Moderador\nSelecione o cargo que identifica os moderadores do servidor.` }
    ).with({ components: [row, rowV], flags: [64] }));
}

async function ModToggle(interaction, client) {
    const habilitado = configuracao.get('moderacao.habilitado') || false;
    const logCanal = configuracao.get('moderacao.logCanal');
    const cargoMod = configuracao.get('moderacao.cargoMod');
    if (!habilitado && (!logCanal || !cargoMod)) {
        return interaction.reply(res.main({ type: 10, content: `${E('negative')} Configure o canal de logs e o cargo moderador primeiro.` }).with({ flags: [64] }));
    }
    configuracao.set('moderacao.habilitado', !habilitado);
    PainelModeracao(interaction, client);
}

async function HandleModSelect(interaction, client) {
    const cid = interaction.customId;

    if (cid === 'mod_select_logcanal') {
        configuracao.set('moderacao.logCanal', interaction.values[0]);
        return PainelModeracao(interaction, client);
    }
    if (cid === 'mod_select_reportcanal') {
        configuracao.set('moderacao.reportCanal', interaction.values[0]);
        return PainelModeracao(interaction, client);
    }
    if (cid === 'mod_select_cargo') {
        configuracao.set('moderacao.cargoMod', interaction.values[0]);
        return PainelModeracao(interaction, client);
    }
}

module.exports = { PainelModeracao, ModConfigLogCanal, ModConfigReportCanal, ModConfigCargo, ModToggle, HandleModSelect };
