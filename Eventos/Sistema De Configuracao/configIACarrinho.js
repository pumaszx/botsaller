// Painel e botoes da IA do Carrinho (Sistema de IA > IA do Carrinho). Logica em Functions/IACarrinho.js
const IACarrinho = require("../../Functions/IACarrinho");

module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {
        const id = interaction.customId;
        if (typeof id !== 'string' || !id.startsWith('iacart_')) return;
        try {
            await IACarrinho.handleInteraction(interaction, client);
        } catch (e) {
            console.error('[IACarrinho] Erro na interacao:', e && e.message);
            try {
                const aviso = { content: 'Ocorreu um erro ao usar a IA do Carrinho. Tente de novo.', ephemeral: true };
                if (interaction.replied || interaction.deferred) await interaction.followUp(aviso);
                else await interaction.reply(aviso);
            } catch {}
        }
    }
};
