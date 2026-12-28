const { EmbedBuilder, ApplicationCommandType, StringSelectMenuBuilder, ActionRowBuilder, ButtonBuilder, InteractionType } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const fs = require("fs");
const path = require("path");
const client = require("discord.js")
const Discord = require("discord.js")
const { Emojis } = require("../DataBaseJson");

let configauthListenersRegistered = false;

async function configauth(interaction, client) {
    const configPath = path.join(__dirname, '..', 'DataBaseJson', 'configauth.json');
    let cloudConfig = {};
    try { cloudConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch (_) {}
    const cloudEnabled = cloudConfig.opencloud_enabled === true;


if (!configauthListenersRegistered) {
    configauthListenersRegistered = true;

client.on("interactionCreate", async interaction => {
    if (!interaction.isButton()) return;
    if (interaction.customId === "opencloud_toggle") {
        const configPath = path.join(__dirname, '..', 'DataBaseJson', 'configauth.json');
        try {
            let config = {};
            try { config = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch (_) {}
            config.opencloud_enabled = !config.opencloud_enabled;
            fs.writeFileSync(configPath, JSON.stringify(config, null, 4));
            await configauth(interaction, client);
        } catch (error) {
            console.error('Erro ao ativar Flux Cloud:', error);
            if (!interaction.replied && !interaction.deferred) await interaction.reply({ content: 'Não foi possível atualizar a Flux Cloud.', ephemeral: true });
        }
        return;
    }

    if (interaction.customId === "cargoauth") {
        await interaction.deferReply({ ephemeral: true });

        const roles = interaction.guild.roles.cache
            .filter(role => role.id !== interaction.guild.id && !role.managed) 
            .sort((a, b) => b.position - a.position) 
            .first(25); 

        const options = roles.map(role => ({
            label: role.name.length > 100 ? role.name.slice(0, 97) + "..." : role.name,
            value: role.id,
            description: `Cargo ID: ${role.id}`,
            emoji: eAuto("cargovery")
        }));

        const row = new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId('select_role')
                .setPlaceholder('🔐 Selecione o cargo de verificado')
                .addOptions(options)
        );

        await interaction.followUp({
            content: `${Emojis.get(`info`)} Selecione o Cargo de **Verificado** Clicando no Select Menu Abaixo`,
            components: [row]
        });
    }
});


client.on('interactionCreate', async interaction => {
    if (!interaction.isStringSelectMenu()) return;

    if (interaction.customId === 'select_role') {
        const selectedRoleID = interaction.values[0];
        const configPath = path.join(__dirname, '..', 'DataBaseJson', 'configauth.json');

        try {
            const config = require(configPath);
            config.role = selectedRoleID;
            fs.writeFileSync(configPath, JSON.stringify(config, null, 4));

            await interaction.update({
                content: `${Emojis.get(`checker`)} Cargo Definido com Sucesso! Lembre-se que o cargo do bot precisa esta acima do cargo escolhido!`,
                components: [],
            });
        } catch (error) {
            console.error("Erro ao atualizar o cargo:", error);
            await interaction.update({
                content: `${Emojis.get(`negative`)} Ocorreu um Erro.`,
                components: [],
            });
        }
    }
});

} // fim do bloco configauthListenersRegistered


    // Pagina principal nova: [Ativar/Desativar] [Configurar Auth]. As demais paginas ficam em Functions/OpenCloudAuth.js
    return require("./OpenCloudAuth").principal(interaction);

}


module.exports = {
    configauth
}
