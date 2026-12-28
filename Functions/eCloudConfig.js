const { ApplicationCommandType,InteractionType, EmbedBuilder, Webhook, ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, Events, ButtonStyle } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const fs = require("fs");
const client = require("discord.js")
const path = require("path");
const { owner, url, clientid, secret, webhook_logs, role, guild_id } = require("../DataBaseJson/configauth.json");
const { JsonDatabase } = require("wio.db");
const { produtos, configuracao, Emojis } = require("../DataBaseJson");
const users = new JsonDatabase({ databasePath: "./DataBaseJson/users.json" });
const axios = require("axios");
const config = require("../config.json");
const DiscordOauth2 = require("discord-oauth2");
const oauth = new DiscordOauth2(); 



let auth02apiListenersRegistered = false;

async function auth02api(interaction, client) {

const cargoVerificado = interaction.guild.roles.cache.get(role);
const botMention = clientid ? `<@${clientid}>` : `${Emojis.get(`member_remove_emoji`)} Nenhum bot Vinculado`;

    const all = await users.all().filter(a => a.data.username);
    const uri = oauth.generateAuthUrl({
        clientId: clientid,
        clientSecret: secret,
        scope: ["identify", "guilds.join"],
        redirectUri: `${url}/auth/callback`
    });
    const embed = new EmbedBuilder()
    .setTitle(`${Emojis.get(`ecloud`)} — Painel de Config eCloud`)
    .setColor(`${configuracao.get('Cores.Principal') || '0cd4cc'}`)
    .setDescription(`A sincronizacao esta ativada com sucesso, garantindo que todos os membros autenticados sejam continuamente salvos e atualizados na nuvem do seu eCloud Drive, com total seguranca, criptografia avancada e acesso em tempo real — tudo de forma automatica para que voce nao precise se preocupar com nada.`)
    .addFields(
        {
            name: `${Emojis.get(`_text_emoji`)}Seu Bot Auth02`,
            value:  botMention,
            inline: true,
        },
        {
           name: `${Emojis.get(`permissions_emoji`)}Membros Auth02`,
           value: `\`${all.length}\``,
           inline: true,
        },
        {
           name: `${Emojis.get(`member_verified_emoji`)}Cargo de Verificado`,
           value: cargoVerificado ? `${cargoVerificado}` : `\`Nao Definido\``,
           inline:true     
        }
    );


        const row2 = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder().setEmoji(eAuto("_messages_emoji"))
            .setCustomId("mensagem_auth02")
            .setLabel('Mensagem Auth02')
            .setDisabled(false)
            .setStyle(2),

            new ButtonBuilder().setEmoji(eAuto("logs"))
            .setCustomId("logauth")
            .setLabel('Definir WebHocks de Logs')
            .setStyle(2),

            new ButtonBuilder().setEmoji(eAuto("_people_emoji"))
            .setCustomId("recuperarmembroauth")
            .setLabel('Recuperar Membros')
            .setDisabled(false)
            .setStyle(2)
          
        )
        const row3 = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder().setEmoji(eAuto("autenticacao"))
            .setCustomId("configauth")
            .setLabel('Configurar Bot OAuth2')
            .setStyle(2),
           new ButtonBuilder().setEmoji(eAuto("autenticacao"))
            .setCustomId("tutorialrapido")
            .setLabel('Acoes Avancadas Oauth02')
            .setStyle(2),

        )
           const row4 = new ActionRowBuilder()
           .addComponents( 
                 new ButtonBuilder()
                .setCustomId("voltar1")
                .setEmoji(eAuto("_back_emoji"))
                .setLabel('Voltar')
                .setStyle(2)

        )



if (!auth02apiListenersRegistered) {
    auth02apiListenersRegistered = true;

client.on("interactionCreate", async interaction => {
    if (!interaction.isButton()) return;

    if (interaction.customId === "logauth") {
        const modal = new ModalBuilder()
            .setCustomId('formulario_webhook')
            .setTitle('Atualizar Webhook de Logs');

        
        const webhookInput = new TextInputBuilder()
            .setCustomId('webhook_url')
            .setLabel('Cole aqui a nova URL do Webhook:')
            .setStyle(TextInputStyle.Short)
            .setPlaceholder('https://discord.com/api/webhooks/...')
            .setRequired(true);

        const firstActionRow = new ActionRowBuilder().addComponents(webhookInput);
        modal.addComponents(firstActionRow);

        
        await interaction.showModal(modal);
    }
});

client.on("interactionCreate", async interaction => {
    if (!interaction.isModalSubmit()) return;

    if (interaction.customId === 'formulario_webhook') {
        const newUrl = interaction.fields.getTextInputValue('webhook_url');

        const configPath = path.join(__dirname, '..', 'DataBaseJson', 'configauth.json');

        try {
            const config = require(configPath);
            config.webhook_logs = newUrl;
            fs.writeFileSync(configPath, JSON.stringify(config, null, 4));

            await interaction.reply({
                content: `${Emojis.get(`checker`)} Webhocks de Logs Atualizado com Sucesso!, Apos voce setar todas as configuracoes lembre-se de reiniciar o seu bot para as configuracoes fazer efeito`,
                ephemeral: true
            });
        } catch (error) {
            console.error("Erro ao atualizar os logs:", error);
            await interaction.reply({
                content: `${Emojis.get(`negative`)} Ocorreu um Erro ao Atualizar o Webhocks`,
                ephemeral: true
            });
        }
    }
});
  

client.on("interactionCreate", async interaction => {
    if (interaction.isButton() && interaction.customId === "recuperarmembroauth") {
        const modal = new ModalBuilder()
            .setCustomId("modal_recuperar_membroauth")
            .setTitle("🔁 Recuperar Membros");

        const input = new TextInputBuilder()
            .setCustomId("quantidade_puxar")
            .setLabel("Quantos membros voce deseja puxar?")
            .setPlaceholder("Ex: 10")
            .setRequired(true)
            .setStyle(TextInputStyle.Short);

        const row = new ActionRowBuilder().addComponents(input);
        modal.addComponents(row);

        await interaction.showModal(modal);
    }

    if (interaction.type === InteractionType.ModalSubmit && interaction.customId === "modal_recuperar_membroauth") {
        await interaction.deferReply({ ephemeral: true });

        const quantidade = parseInt(interaction.fields.getTextInputValue("quantidade_puxar"));
        if (isNaN(quantidade) || quantidade <= 0) {
            return interaction.editReply(`${Emojis.get('negative') || ''} Por favor, insira uma quantidade valida de membros.`);
        }

        
        await interaction.editReply(`${Emojis.get(`loading`)} Recuperando **${quantidade}** membros. Aguarde...`);

        const servidorId = interaction.guild.id;
        const usersPath = path.join(__dirname, "../DataBaseJson/users.json");

        if (!fs.existsSync(usersPath)) {
            return interaction.editReply(`${Emojis.get('negative') || ''} Arquivo de usuarios nao encontrado.`);
        }

        let usersData;
        try {
            usersData = JSON.parse(fs.readFileSync(usersPath, "utf-8"));
        } catch (err) {
            return interaction.editReply(`${Emojis.get('negative') || ''} Erro ao ler os dados dos usuarios.`);
        }

        const clientid = client?.application?.id || (await client.application?.fetch())?.id;
        const redirectUri = `${url}/auth/callback`;

        const guild = client.guilds.cache.get(servidorId);
        if (!guild) return interaction.editReply(`${Emojis.get(`negative`)} Servidor com ID \`${servidorId}\` nao encontrado.`);

        const allUsers = Object.entries(usersData)
            .filter(([, u]) => u.username && u.accessToken)
            .slice(0, quantidade); 

        let success = 0;
        let error = 0;

        for (const [userId, userData] of allUsers) {
            try {
                await oauth.addMember({
                    accessToken: userData.accessToken,
                    botToken: client.token,
                    guildId: servidorId,
                    userId: userId,
                    nickname: userData.username,
                    roles: [],
                    mute: false,
                    deaf: false,
                });

                success++;

                
                const renewed = await renewUserToken(userId, userData.refreshToken, userData.code);
                if (!renewed) console.log(`❌ Falha ao renovar token de ${userId}`);
            } catch (err) {
                console.log(`Erro ao adicionar ${userId}:`, err?.response?.data || err.message);
                error++;
            }
        }

        await interaction.editReply({ content: `${Emojis.get(`checker`)} Foram Puxados ${success} Membros Puxados com Sucesso!`, embeds: [] });


        async function renewUserToken(userId, refreshToken, code) {
            try {
                const response = await axios.post(
                    'https://discord.com/api/oauth2/token',
                    new URLSearchParams({
                        client_id: clientid,
                        client_secret: secret,
                        grant_type: 'refresh_token',
                        refresh_token: refreshToken,
                        redirect_uri: redirectUri,
                        scope: 'identify'
                    }).toString(),
                    {
                        headers: {
                            'Content-Type': 'application/x-www-form-urlencoded'
                        }
                    }
                );

                const { access_token, refresh_token } = response.data;
                usersData[userId].accessToken = access_token;
                usersData[userId].refreshToken = refresh_token;

                fs.writeFileSync(usersPath, JSON.stringify(usersData, null, 2));
                return true;
            } catch (err) {
                console.log("Erro ao renovar token:", err?.response?.data || err.message);
                return false;
            }
        }
    }
});

client.on('interactionCreate', async interaction => {
    if (interaction.isButton() && interaction.customId === 'mensagem_auth02') {
        const { ChannelSelectMenuBuilder, ChannelType } = require('discord.js');
        const row = new ActionRowBuilder().addComponents(
            new ChannelSelectMenuBuilder().setCustomId('mensagem_auth02_select_canal')
                .setPlaceholder('Pesquise e selecione o canal de destino')
                .setChannelTypes(ChannelType.GuildText).setMinValues(1).setMaxValues(1)
        );
        return interaction.reply({ content: 'Selecione o canal onde deseja enviar a mensagem de verificacao.', components: [row], ephemeral: true });
    }
    if (!interaction.isChannelSelectMenu() || interaction.customId !== 'mensagem_auth02_select_canal') return;
    const canalSelecionado = interaction.channels.first();
    if (!canalSelecionado || canalSelecionado.type !== 0 || canalSelecionado.guildId !== interaction.guildId) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} Selecione um canal de texto valido deste servidor.`, ephemeral: true });
    }
    const canalId = canalSelecionado.id;
    await interaction.reply({ content: `${Emojis.get('checker') || ''} Canal definido: <#${canalId}>\nAgora digite a mensagem que deseja enviar no chat. Voce tem 5 minutos.`, ephemeral: true });

    const filter = m => m.author.id === interaction.user.id;
    const collector = interaction.channel.createMessageCollector({ filter, time: 5 * 60 * 1000, max: 1 });

    collector.on('collect', async msg => {
        const mensagem = msg.content;
        const canal = interaction.guild.channels.cache.get(canalId);

        if (!canal || !canal.isTextBased()) {
            await interaction.followUp({ content: `${Emojis.get('negative') || ''} O ID do canal e invalido ou nao e um canal de texto.`, ephemeral: true });
            return;
        }

        const botaoVerifiqueSe = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setEmoji(eAuto("_confirm_emoji"))
                .setCustomId('continuar_verificacao')
                .setLabel("Verifique-se")
                .setStyle(2) 
        );

        await canal.send({ content: mensagem, components: [botaoVerifiqueSe] });
        await interaction.followUp({ content: `${Emojis.get('checker') || ''} Mensagem enviada com sucesso com botao de verificacao!`, ephemeral: true });
    });

    collector.on('end', collected => {
        if (collected.size === 0) {
            interaction.followUp({ content: `${Emojis.get('relogio') || ''} Tempo esgotado! Nenhuma mensagem foi digitada.`, ephemeral: true });
        }
    });
});
client.on('interactionCreate', async interaction => {
    if (!interaction.isButton()) return;
    if (interaction.customId !== 'continuar_verificacao') return;

    const link = `${uri}`; 
    const botaoLink = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("verificacao"))
            .setLabel('Clique aqui para se Verificar')
            .setURL(link)
            .setStyle(5) 
    );

    await interaction.reply({
        content: 'Clique abaixo para continuar sua verificacao:',
        components: [botaoLink],
        ephemeral: true
    });
});



const configPath = path.resolve(__dirname, '../DataBaseJson/configauth.json');

client.on("interactionCreate", async interaction => {
    if (!interaction.isButton()) return;

    
    if (interaction.customId === "acoestu21") {
        const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        const { obrigatorioverify } = config;

        const statusVerificacao = obrigatorioverify === "true" ? `\`${Emojis.get('ligado') || ''} Habilitado\`` : `\`${Emojis.get('desligado') || ''} Desabilitado\``;

        const embed = new EmbedBuilder()
            .setTitle(`${Emojis.get(`ecloud`)} Acoes Avancadas - Ecloud`)
            .setAuthor({ name: "Acoes Avancadas - Ecloud", iconURL: 'https://cdn.discordapp.com/emojis/1269773226960093184.png?size=2048' })
            .setDescription(`-# seja bem vindo ao painel de acoes avancadas ecloud, aqui voce podera configurar diversas acoes avancadas do seu ecloud ( caso a verificacao obrigatoria estiver ativada, apenas quem for verificado ira conseguir abrir carrinhos e fazer compras)`)
            .addFields(
             { name: 'Status Verificacao Obrigatoria', value: `${statusVerificacao}`, inline: true },
             { name: 'Cargo Necessario para pode fazer compras', value: cargoVerificado ? `${cargoVerificado}` : `\`Nao Definido\``, inline: true }
            )
            .setColor("#2F3136");

        const botaoVerificar = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setEmoji(eAuto("_settings_emoji"))
                .setCustomId("toggle_verificacao")
                .setLabel(obrigatorioverify === "true" ? "Desabilitar Verificacao Obrigatoria" : "Habilitar Verificacao Obrigatoria")
                .setStyle(obrigatorioverify === "true" ? 4 : 3),
            new ButtonBuilder()
                    .setCustomId("Linkverify2")
                    .setLabel("Alterar Link de Verificacao")
                    .setStyle(2)
                    .setEmoji(`<:emoji_7:1360347645356408902>`)
        );

        await interaction.reply({
            embeds: [embed],
            components: [botaoVerificar],
            ephemeral: true
        });
    }

    
    if (interaction.customId === "toggle_verificacao") {
        try {
            const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
            const novoValor = config.obrigatorioverify === "true" ? "false" : "true";
            config.obrigatorioverify = novoValor;

            fs.writeFileSync(configPath, JSON.stringify(config, null, 4), 'utf8');

            const statusVerificacao = novoValor === "true" ? `${Emojis.get('checker') || ''} Ativada` : `${Emojis.get('negative') || ''} Desativada`;

            
        const novaEmbed = new EmbedBuilder()
            .setTitle(`${Emojis.get(`ecloud`)} Acoes Avancadas - Ecloud`)
            .setAuthor({ name: "Acoes Avancadas - Ecloud", iconURL: 'https://cdn.discordapp.com/emojis/1269773226960093184.png?size=2048' })
             .setDescription(`-# seja bem vindo ao painel de acoes avancadas ecloud, aqui voce podera configurar diversas acoes avancadas do seu ecloud ( caso a verificacao obrigatoria estiver ativada, apenas quem for verificado ira conseguir abrir carrinhos e fazer compras)`)
            .addFields(
             { name: 'Status Verificacao Obrigatoria', value: `${statusVerificacao}`, inline: true },
             { name: 'Cargo Necessario para pode fazer compras', value: cargoVerificado ? `${cargoVerificado}` : `\`Nao Definido\``, inline: true }
            )
            .setColor("#2F3136");

            const novoBotao = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setEmoji(eAuto("_settings_emoji"))
                    .setCustomId("toggle_verificacao")
                    .setLabel(novoValor === "true" ? "Desabilitar Verificacao Obrigatoria" : "Habilitar Verificacao Obrigatoria")
                    .setStyle(novoValor === "true" ? 4 : 3),
                new ButtonBuilder().setEmoji(eAuto("_lapis_emoji"))
                    .setCustomId("Linkverify2")
                    .setLabel("Alterar Link de Verificacao")
                    .setStyle(2)
            );

            await interaction.update({
                embeds: [novaEmbed],
                components: [novoBotao]
            });

            
            await interaction.followUp({
                content: `${Emojis.get(`checker`)} A verificacao obrigatoria foi **${novoValor === "true" ? "ativada com sucesso" : "desativada com sucesso"}**.`,
                ephemeral: true
            });

        } catch (error) {
            console.error("Erro ao processar a interacao de verificacao:", error);
            await interaction.followUp({
                content: `${Emojis.get('negative') || ''} Ocorreu um erro ao tentar atualizar a verificacao obrigatoria. Tente novamente mais tarde.`,
                ephemeral: true
            });
        }
    }
});

client.on("interactionCreate", async (interaction) => {
    
    if (interaction.isButton() && interaction.customId === "Linkverify2") {
        const modal = new ModalBuilder()
            .setCustomId("modalSetVerifyLink")
            .setTitle("Definir Link de Verificacao");

        const input = new TextInputBuilder()
            .setCustomId("verifyLinkInput")
            .setLabel("Cole aqui o link de verificacao")
            .setStyle(TextInputStyle.Short)
            .setRequired(true);

        const row = new ActionRowBuilder().addComponents(input);
        modal.addComponents(row);

        await interaction.showModal(modal);
    }

    
    if (interaction.isModalSubmit() && interaction.customId === "modalSetVerifyLink") {
        const newLink = interaction.fields.getTextInputValue("verifyLinkInput");

        try {
            const configPath = path.join(__dirname, "../DataBaseJson/configauth.json");
            const config = JSON.parse(fs.readFileSync(configPath, "utf-8"));

            config.linkverifybot = newLink;

            fs.writeFileSync(configPath, JSON.stringify(config, null, 4));

            await interaction.reply({
                content: `${Emojis.get('checker') || ''} | Link de verificacao salvo com sucesso!`,
                ephemeral: true
            });
        } catch (error) {
            console.error("Erro ao salvar o link:", error);
            await interaction.reply({
                content: `${Emojis.get('negative') || ''} | Ocorreu um erro ao tentar salvar o link.`,
                ephemeral: true
            });
        }
    }
});

client.on('interactionCreate', async interaction => {
  if (!interaction.isButton()) return;

  if (interaction.customId === "tutorialrapido") {
    const embed = new EmbedBuilder()
      .setAuthor({ 
        name: "Registro Oauth02 - Tutorial", 
        iconURL: "https://i.ibb.co/J3rR09C/Gif-Bot-Cyans.gif" 
      })
      .setDescription(
        `Siga os passos abaixo para configurar o Registro Auth02 corretamente:\n\n` +
        `1- **Configurar Bot OAuth02:** Clique em "Configurar Bot OAuth02" e preencha todas as configuracoes obrigatorias.\n` +
        `2- **Configurar Cargo Verificado:** Defina o cargo que sera atribuido aos usuarios verificados.\n` +
        `3- **Adicionar Redirect URL:** No portal de desenvolvedores, adicione a seguinte URL como Redirect URL na sua aplicacao:\n` +
        `\`\`\`${url}/auth/callback\`\`\`\n\n` +
        `Clique Abaixo para ser Redirecionado por Portal Developer`
      )
      .setColor("#5865F2")
      .setFooter({ text: "Sistema Desenvolvido Pela Flux Applications" })
      .setTimestamp();

    const row = new ActionRowBuilder()
      .addComponents(
        new ButtonBuilder().setEmoji(eAuto("programacao"))
          .setLabel("Portal Developer Discord")
          .setStyle(ButtonStyle.Link)
          .setURL("https://discord.com/developers/applications") 
      );

    await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
  }
});

} // fim do bloco auth02apiListenersRegistered
        
        
    await interaction.update({ content: ``, embeds: [embed], ephemeral: true, components: [row2, row3,row4] })
}


module.exports = {
    auth02api
}
