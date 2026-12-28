const { EmojisHelper: Emojis } = require("../../DataBaseJson");
const { ApplicationCommandType } = require("discord.js");
const { painelAdminAfiliados } = require("../../Functions/Afiliados");
const { getPermissions } = require("../../Functions/PermissionsCache.js");

module.exports = {
    name: "afiliados-admin",
    description: "[👑 | Admin] Gerencie o sistema de afiliados do servidor",
    type: ApplicationCommandType.ChatInput,

    run: async (client, interaction) => {
        const perm = await getPermissions(client.user.id);
        if (perm === null || !perm.includes(interaction.user.id)) {
            return interaction.reply({ content: `${Emojis.get('negative') || ''} | Voce nao possui permissao para usar esse comando.`, ephemeral: true });
        }
        await painelAdminAfiliados(interaction);
    }
};
