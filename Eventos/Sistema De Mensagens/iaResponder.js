const { processarMensagemIA } = require("../../Functions/SistemaIA");
const IAMod = require("../../Functions/IAModeradora");

module.exports = {
    name: 'messageCreate',

    run: async (message, client) => {
        if (message.author.bot) return;
        if (!message.guild) return;

        // 1) IA Moderadora: se apagou a mensagem, nada mais a fazer com ela
        try {
            if (await IAMod.moderar(message, client)) return;
        } catch (e) { console.error('[IAModeradora] moderar:', e && e.message); }
        IAMod.registrarContexto(message);

        // 2) Respostas nos canais de perguntas
        try {
            if (await IAMod.responderPergunta(message, client)) return;
        } catch (e) { console.error('[IAModeradora] responderPergunta:', e && e.message); }

        // 3) Chat geral da IA (canal unico do Sistema de IA)
        await processarMensagemIA(message, client);
    }
};
