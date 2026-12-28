const Vera = require("../../Functions/VeraIA");

// Acompanha as mensagens dentro dos tickets (topicos privados):
// - cliente fala -> a Vera (se ja treinada) responde
// - staff fala   -> a Vera se cala naquele ticket
module.exports = {
    name: "messageCreate",

    run: async (message, client) => {
        try {
            if (!message.guild || message.author.bot) return;
            const canal = message.channel;
            if (!canal || typeof canal.isThread !== "function" || !canal.isThread()) return;
            await Vera.aoReceberMensagemTicket(message);
        } catch (e) {
            console.error("[Vera] Erro no evento de mensagem:", e.message);
        }
    }
};
