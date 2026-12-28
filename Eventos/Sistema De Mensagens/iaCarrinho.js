// IA do Carrinho: responde o cliente dentro do carrinho (thread). Logica em Functions/IACarrinho.js
const IACarrinho = require("../../Functions/IACarrinho");

module.exports = {
    name: 'messageCreate',

    run: async (message, client) => {
        if (message.author.bot || !message.guild) return;
        try {
            await IACarrinho.responderCarrinho(message, client);
        } catch (e) { console.error('[IACarrinho] responderCarrinho:', e && e.message); }
    }
};
