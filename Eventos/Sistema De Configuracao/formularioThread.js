// Recebe as respostas do formulario digitadas no topico do candidato.
module.exports = {
    name: 'messageCreate',
    run: async (message, client) => {
        try {
            if (!message.guild || message.author?.bot) return;
            if (!message.channel?.isThread?.()) return;
            const { ProcessarMensagemThread } = require('../../Functions/FormularioSystem');
            await ProcessarMensagemThread(message, client);
        } catch (e) {
            console.error('[Formulario] messageCreate:', e && e.message);
        }
    },
};
