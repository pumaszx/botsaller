const { EmojisHelper: Emojis } = require("../DataBaseJson");
const { eAuto } = require("./EmojiAuto");
const { ApplicationCommandType, EmbedBuilder, Webhook, ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const fs = require("fs");
const path = require("path");
const client = require("discord.js")
const { owner, url, clientid, secret, webhook_logs, role, guild_id } = require("../DataBaseJson/configauth.json");
const { JsonDatabase } = require("wio.db");
const users = new JsonDatabase({ databasePath: "./DataBaseJson/users.json" });
const axios = require("axios");
const discordOauth = require("discord-oauth2");
const oauth = new discordOauth();


async function infosauth(interaction, client) {

    const all = await users.all().filter(a => a.data.username);
    const uri = oauth.generateAuthUrl({
        clientId: clientid,
        clientSecret: secret,
        scope: ["identify", "guilds.join"],
        redirectUri: `${url}/auth/callback`
    });
    const embed = new EmbedBuilder().setTitle(`${Emojis.get('thunder') || ''} — Painel de info`)
        .setColor("Blue")
        .setDescription(`Ola, senhor(a) ${interaction.user}, esta sao as suas informacoes!`)
        .addFields(
            {
                name: `${Emojis.get('invite_emoji') || ''} URL do Backup:`,
                value: `\`\`\`${url}/auth/callback\`\`\``
            },
            {
                name: `${Emojis.get('thunder') || ''} Link Webhook:`,
                value: `\`\`\`${webhook_logs}\`\`\``
            },
            {
                name: `${Emojis.get('paneloauth02') || ''} Link Oauth2:`,
                value: `\`\`\`${uri}\`\`\``
            },
        );


        const row2 = new ActionRowBuilder()
        .addComponents(
            
            new ButtonBuilder()
                .setCustomId("voltarconfigauth")
                .setLabel('Voltar')
                .setEmoji(eAuto("_back_emoji"))
                .setStyle(2)

        )  
    
        
    
        
    await interaction.update({ content: ``, embeds: [embed], ephemeral: true, components: [row2] })
}


module.exports = {
    infosauth
}
