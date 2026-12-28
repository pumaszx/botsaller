// Navegacao do /panel: menus select encaminham para handlers legados;
// telas de categoria mantem o painel compacto e organizado.
const { ComponentType } = require("discord.js");
const { getPermissions } = require("../../Functions/PermissionsCache.js");
const {
    Painel, Extras, Modulos, Configuracoes, Seguranca,
    BTN_EXTRAS_ID, BTN_MODULOS_ID, BTN_CONFIG_ID, BTN_SEGURANCA_ID,
    MENU_MODULOS_ID, MENU_CONFIG_ID, MENU_SEGURANCA_ID
} = require("../../Functions/Painel.js");

const MENU_IDS = new Set([MENU_MODULOS_ID, MENU_CONFIG_ID, MENU_SEGURANCA_ID, "painel_menu_extras", "mod_config_menu"]);
const SCREEN_BUTTONS = new Map([
    [BTN_EXTRAS_ID, Extras],
    [BTN_MODULOS_ID, Modulos],
    [BTN_CONFIG_ID, Configuracoes],
    [BTN_SEGURANCA_ID, Seguranca],
]);

module.exports = {
    name: "interactionCreate",
    run: async (interaction, client) => {
        const isScreenButton = interaction.isButton?.() && SCREEN_BUTTONS.has(interaction.customId);
        const isBack = interaction.isButton?.() && interaction.customId === "painel_voltar_principal";
        const isMenu = interaction.isStringSelectMenu?.() && MENU_IDS.has(interaction.customId);
        if (!isScreenButton && !isBack && !isMenu) return;

        const perm = await getPermissions(client.user.id);
        if (!perm || !perm.includes(interaction.user.id)) {
            return interaction.reply({ content: "Você não possui permissão para usar esse painel.", ephemeral: true }).catch(() => {});
        }

        if (isBack) return Painel(interaction, client);
        if (isScreenButton) return SCREEN_BUTTONS.get(interaction.customId)(interaction, client);

        const destino = interaction.values?.[0];
        if (!destino) return;
        interaction.customId = destino;
        interaction.componentType = ComponentType.Button;
        interaction.isButton = () => true;
        interaction.isStringSelectMenu = () => false;
        interaction.isSelectMenu = () => false;
        interaction.isAnySelectMenu = () => false;
        client.emit("interactionCreate", interaction);
    },
};
