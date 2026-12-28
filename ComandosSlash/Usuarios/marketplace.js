const { ApplicationCommandType } = require('discord.js');
const MarketplaceBot = require('../../Functions/MarketplaceBot');

module.exports = {
    name: 'marketplace',
    description: 'Venda e gerencie seus produtos no Marketplace da Flux Applications',
    type: ApplicationCommandType.ChatInput,

    run: async (client, interaction) => {
        try { await MarketplaceBot.open(interaction); }
        catch (e) { console.error('[Marketplace] /marketplace:', e && e.message); }
    },
};
