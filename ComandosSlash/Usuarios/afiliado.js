const { ApplicationCommandType } = require("discord.js");
const { painelAfiliadoUsuario } = require("../../Functions/Afiliados");

module.exports = {
    name: "afiliado",
    description: "[💎 | Publico] Veja seu codigo de afiliado, suas indicacoes e seu saldo de comissoes",
    type: ApplicationCommandType.ChatInput,

    run: async (client, interaction) => {
        await painelAfiliadoUsuario(interaction);
    }
};
