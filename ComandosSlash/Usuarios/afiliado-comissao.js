const { ApplicationCommandType } = require("discord.js");
const { painelAfiliadoUsuario } = require("../../Functions/Afiliados");

module.exports = {
    name: "afiliado-comissao",
    description: "[💎 | Publico] Veja seu codigo de afiliado, indicacoes e comissoes acumuladas",
    type: ApplicationCommandType.ChatInput,

    run: async (client, interaction) => {
        await painelAfiliadoUsuario(interaction);
    }
};
