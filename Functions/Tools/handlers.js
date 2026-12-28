// Roteador do Tools da Conta (botões, selects e modals), consolidado a partir do Tools original.
const {
    handleButtonToolsOpen, handleButtonEmbed, handleButtonSendPanel, handleButtonVoltar,
    handleButtonBanlistOpen, handleButtonBanlistAdd, handleButtonBanlistRemove, handleButtonBanlistList,
    handleButtonSistemaOpen, handleButtonMaintenanceToggle, handleButtonVoltarTools,
    handleSelectLogsChannel, handleSelectPanelChannel, handleSelectMaintenanceTool,
    handleModalEmbed, handleModalConnectAccount, handleModalBanlistAdd, handleModalBanlistRemove,
} = require("./panel");
const { handleButtonFarmCall, handleButtonLeaveCall, handleModalFarmCall } = require("./farmCall");
const { handleSelectLeaveServers, handleModalLeaveServers, handleButtonStopLeave } = require("./leaveServers");
const { handleSelectLeaveGroups, handleButtonStopLeaveGroups } = require("./leaveGroups");
const { handleSelectRemoveFriends, handleButtonStopRemoveFriends } = require("./removeFriends");
const { handleSelectCloseDMs, handleButtonStopCloseDMs } = require("./closeDMs");
const { handleSelectClearDMs, handleButtonStopClearDMs } = require("./clearDMs");
const { getState } = require("./state");
const { isBlacklisted } = require("./blacklist");
const { isGlobalOn, isToolInMaintenance } = require("./maintenance");
const { ephemeralPayload } = require("./ui");
const { ModalBuilder, ActionRowBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");

// Entrada pelo menu Extras do /panel
const ENTRADA = "paineltoolsconta";

const BUTTONS = {
    tools_open: (c, i) => handleButtonToolsOpen(i),
    [ENTRADA]: (c, i) => handleButtonToolsOpen(i),
    tools_btn_banlist_open: (c, i) => handleButtonBanlistOpen(i),
    tools_btn_sistema_open: (c, i) => handleButtonSistemaOpen(i),
    tools_btn_maintenance_toggle: (c, i) => handleButtonMaintenanceToggle(i),
    tools_btn_voltar_tools: (c, i) => handleButtonVoltarTools(c, i),
    tools_btn_banlist_add: (c, i) => handleButtonBanlistAdd(i),
    tools_btn_banlist_remove: (c, i) => handleButtonBanlistRemove(i),
    tools_btn_banlist_list: (c, i) => handleButtonBanlistList(i),
    tools_btn_embed: (c, i) => handleButtonEmbed(i),
    tools_btn_send_panel: (c, i) => handleButtonSendPanel(i),
    tools_btn_voltar: (c, i) => handleButtonVoltar(c, i),
    tools_btn_stop_leave: (c, i) => handleButtonStopLeave(i),
    tools_btn_stop_leave_groups: (c, i) => handleButtonStopLeaveGroups(i),
    tools_btn_stop_remove_friends: (c, i) => handleButtonStopRemoveFriends(i),
    tools_btn_stop_close_dms: (c, i) => handleButtonStopCloseDMs(i),
    tools_btn_stop_clear_dms: (c, i) => handleButtonStopClearDMs(i),
};

const CHANNEL_SELECTS = {
    tools_select_logs_channel: (c, i) => handleSelectLogsChannel(i),
    tools_select_panel_channel: (c, i) => handleSelectPanelChannel(i),
};

const MODALS = {
    tools_modal_embed: handleModalEmbed,
    tools_modal_connect_account: (c, i) => handleModalConnectAccount(i),
    tools_modal_farm_call: handleModalFarmCall,
    tools_modal_leave_servers: handleModalLeaveServers,
    tools_modal_banlist_add: (c, i) => handleModalBanlistAdd(i),
    tools_modal_banlist_remove: (c, i) => handleModalBanlistRemove(i),
};

async function handleToolsOption(client, interaction) {
    if (isBlacklisted(interaction.user.id)) {
        return interaction.reply(ephemeralPayload("Você está na blacklist do Tools."));
    }

    const value = interaction.values[0];

    if (isGlobalOn() && isToolInMaintenance(value)) {
        return interaction.reply(ephemeralPayload("Ferramenta em manutenção!"));
    }

    switch (value) {
        case "connect_account": {
            const state = getState(interaction.user.id);
            if (state.connectedToken) {
                return interaction.reply(ephemeralPayload("Sua conta já está conectada!"));
            }
            const modal = new ModalBuilder()
                .setCustomId("tools_modal_connect_account")
                .setTitle("Conectar Conta")
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId("account_token")
                            .setLabel("Token da Conta")
                            .setStyle(TextInputStyle.Short)
                            .setPlaceholder("Cole aqui o token da sua conta Discord")
                            .setRequired(true)
                    )
                );
            return interaction.showModal(modal);
        }
        case "farm_call":       return handleButtonFarmCall(interaction);
        case "leave_call":      return handleButtonLeaveCall(interaction);
        case "leave_servers":   return handleSelectLeaveServers(client, interaction);
        case "leave_groups":    return handleSelectLeaveGroups(client, interaction);
        case "remove_friends":  return handleSelectRemoveFriends(client, interaction);
        case "close_dms":       return handleSelectCloseDMs(client, interaction);
        case "clear_dms":       return handleSelectClearDMs(client, interaction);
    }
}

function ehDoTools(cid) {
    return typeof cid === "string" && (cid === ENTRADA || cid.startsWith("tools_"));
}

async function rotear(client, interaction) {
    const cid = interaction.customId;

    if (interaction.isModalSubmit()) {
        const fn = MODALS[cid];
        return fn ? fn(client, interaction) : undefined;
    }
    if (interaction.isChannelSelectMenu()) {
        const fn = CHANNEL_SELECTS[cid];
        return fn ? fn(client, interaction) : undefined;
    }
    if (interaction.isStringSelectMenu()) {
        if (cid === "tools_select_maintenance_tool") return handleSelectMaintenanceTool(interaction);
        if (cid === "tools_select_tools_option") return handleToolsOption(client, interaction);
        return;
    }
    if (interaction.isButton()) {
        const fn = BUTTONS[cid];
        return fn ? fn(client, interaction) : undefined;
    }
}

module.exports = { rotear, ehDoTools, ENTRADA };
