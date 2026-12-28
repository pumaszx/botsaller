// Interações do Marketplace (botões, menus e formulários com customId "mkt:...").
const { handle } = require('../../Functions/MarketplaceBot');

module.exports = {
    name: 'interactionCreate',
    run: async (interaction) => {
        try {
            const id = interaction.customId;
            if (typeof id !== 'string' || !id.startsWith('mkt:')) return;
            await handle(interaction);
        } catch (e) {
            console.error('[Marketplace] evento:', e && e.message);
        }
    },
};
