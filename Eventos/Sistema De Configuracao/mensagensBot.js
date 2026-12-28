// Roteador do painel "Mensagens do Bot" (/panel > Personalizar > Mensagens do Bot).
// Todas as interacoes desse sistema usam o prefixo "mbot_".
const { Tratar } = require("../../Functions/MensagensBot.js");
const ModoPublico = require("../../Functions/ModoPublico.js");

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        try {
            if (await Tratar(interaction, client)) return;
            await ModoPublico.Tratar(interaction, client);
        } catch (error) {
            console.error("[MensagensBot] Erro no evento:", error);
        }
    }
};
