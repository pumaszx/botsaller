// Painel e botoes da IA Moderadora (Sistema de IA > IA Moderadora). Logica em Functions/IAModeradora.js
const IAMod = require("../../Functions/IAModeradora");

module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {
        const id = interaction.customId;
        if (typeof id !== 'string' || !id.startsWith('iamod_')) return;
        try {
            await IAMod.handleInteraction(interaction, client);
        } catch (e) {
            console.error('[IAModeradora] Erro na interacao:', e && e.message);
            try {
                const aviso = { content: 'Ocorreu um erro ao usar a IA Moderadora. Tente de novo.', ephemeral: true };
                if (interaction.replied || interaction.deferred) await interaction.followUp(aviso);
                else await interaction.reply(aviso);
            } catch {}
        }
    }
};
