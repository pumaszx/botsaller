const {
    PermissionFlagsBits,
    ApplicationCommandType,
    ApplicationCommandOptionType,
    ChannelType,
} = require("discord.js");
const { Emojis } = require("../../DataBaseJson/index.js");
const { getPermissions } = require("../../Functions/PermissionsCache.js");
const Anuncios = require("../../Functions/Anuncios.js");

// Substitui o antigo /mensagem: abre um painel para montar e enviar anuncios (V2, embed ou texto puro) com botoes de
// link, resposta, cargo e Marketplace. Toda a logica esta em Functions/Anuncios.js.
module.exports = {
    name: "anuncios",
    description: "[Admin] Painel para montar e enviar anuncios com botoes, link, cargo e Marketplace",
    type: ApplicationCommandType.ChatInput,
    default_member_permissions: PermissionFlagsBits.Administrator,
    options: [
        {
            name: "canal",
            description: "Canal onde o anuncio sera enviado (padrao: o canal atual; da para trocar no painel)",
            type: ApplicationCommandOptionType.Channel,
            required: false,
            channel_types: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
        },
    ],

    run: async (client, interaction) => {
        const perm = await getPermissions(client.user.id);
        if (perm === null || !perm.includes(interaction.user.id)) {
            return interaction.reply({ content: `${Emojis.get("negative")} Faltam permissoes.`, ephemeral: true });
        }
        return Anuncios.abrir(interaction);
    },
};
