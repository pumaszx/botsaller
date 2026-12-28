const { verificarPalavrasProibidas } = require("../../Functions/FeedbackMonitor");

// Impede que alguem envie uma mensagem normal e depois edite para colocar uma palavra proibida
module.exports = {
    name: 'messageUpdate',
    run: async (oldMessage, newMessage, client) => {
        try {
            if (newMessage.partial) newMessage = await newMessage.fetch().catch(() => null);
            if (!newMessage || !newMessage.guild || !newMessage.author || newMessage.author.bot) return;
            if (oldMessage && !oldMessage.partial && oldMessage.content === newMessage.content) return;
            await verificarPalavrasProibidas(newMessage, client);
        } catch (e) {}
    }
};
