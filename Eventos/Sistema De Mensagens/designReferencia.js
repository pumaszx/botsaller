// Venda de Designers: captura a imagem de referência que o cliente envia no tópico do pedido.
// A etapa "Referência" é concluída automaticamente quando o próprio cliente manda uma imagem
// (ou clica em "Não tenho referência"). Toda a lógica fica em Functions/LojaDesign.js.
module.exports = {
    name: "messageCreate",

    run: async (message, client) => {
        try {
            if (!message.guild || message.author.bot) return;
            const canal = message.channel;
            if (!canal || typeof canal.isThread !== "function" || !canal.isThread()) return;
            const LojaDesign = require("../../Functions/LojaDesign");
            LojaDesign.registrarAtividade(canal.id); // qualquer mensagem de gente no tópico conta como atividade do carrinho
            if (!message.attachments || message.attachments.size === 0) return;
            await LojaDesign.receberReferencia(message, client);
        } catch (e) {
            console.error("[LojaDesign] Erro ao receber referência:", e.message);
        }
    }
};
