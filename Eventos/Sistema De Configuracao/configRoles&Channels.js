const { RoleSelectMenuBuilder, ActionRowBuilder, ButtonBuilder, ChannelSelectMenuBuilder, ChannelType } = require("discord.js");
const { eAuto } = require("../../Functions/EmojiAuto");
const { configuracao } = require("../../DataBaseJson");
const { ConfigRoles, ConfigChannels } = require("../../Functions/ConfigRoles");
const fs = require("fs");
const path = require("path");
const { Emojis } = require("../../DataBaseJson");
const auth02c = require("../../Lib/Auth02Client");
const Auth02Mensagem = require("../../Functions/Auth02Mensagem");

const dbPathAuth = path.join(__dirname, "..", "..", "DataBaseJson", "configauth02api.json");
const E = (nome) => { try { return Emojis.get(nome) || ""; } catch { return ""; } };
const com = (emoji, texto) => (emoji ? `${emoji} ${texto}` : texto);

// Grava o role_id no mesmo arquivo do Auth02 (aceita o formato atual e o antigo, indexado por id do bot)
function gravarRoleId(roleId) {
    const bruto = JSON.parse(fs.readFileSync(dbPathAuth, "utf-8"));
    if (bruto && bruto.bot_id) {
        bruto.role_id = roleId;
    } else {
        const chave = Object.keys(bruto || {}).find((k) => bruto[k] && typeof bruto[k] === "object" && bruto[k].bot_id);
        if (!chave) throw new Error("configauth02api.json sem bot_id");
        bruto[chave].role_id = roleId;
    }
    fs.writeFileSync(dbPathAuth, JSON.stringify(bruto, null, 4));
}

// Define o cargo de verificado: valida, sincroniza com a Dashboard (quem entrega o cargo no OAuth) e salva local.
// Retorna { erro } ou { ok: true, aviso? }.
async function salvarCargoVerificado(interaction, roleId) {
    const config = Auth02Mensagem.lerConfig();
    if (!config || !config.bot_id) {
        return { erro: com(E("negative"), "Configure o bot Auth02 antes: **/panel > Flux Cloud > Auth > Configurar Bot**.") };
    }

    const guild = interaction.guild;
    const role = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null);
    if (!role) return { erro: com(E("negative"), "Esse cargo nao existe mais. Selecione outro.") };
    if (role.id === guild.id) return { erro: com(E("negative"), "O cargo **@everyone** nao pode ser o cargo de verificado.") };
    if (role.managed) return { erro: com(E("negative"), `O cargo **${role.name}** e gerenciado por uma integracao e nao pode ser entregue. Escolha outro.`) };

    const resp = await auth02c.call("configurar-geral", {
        bot_id: config.bot_id,
        webhook_url: config.webhook_logs || null,
        role_id: role.id,
        guild_id: guild.id,
    });
    if (!resp.ok) {
        return { erro: com(E("negative"), (resp.data && resp.data.message) || "Nao consegui sincronizar o cargo com a Dashboard. Tente de novo.") };
    }

    try { gravarRoleId(role.id); }
    catch (e) {
        console.error("[CargoVerificado] Erro ao salvar:", e.message);
        return { erro: com(E("negative"), "O cargo foi enviado a Dashboard, mas nao consegui salvar localmente. Tente de novo.") };
    }

    // Diagnostico: quem entrega o cargo e o bot Auth02, entao ele precisa estar no servidor, com Gerenciar Cargos e acima do cargo.
    const avisos = [];
    const botAuth = await guild.members.fetch(config.bot_id).catch(() => null);
    if (!botAuth) {
        avisos.push(`O bot Auth02 (<@${config.bot_id}>) **nao esta neste servidor**, entao ele nao consegue entregar o cargo. Adicione-o pelo botao **Adicionar Bot** em /panel > Flux Cloud > Auth.`);
    } else {
        if (!botAuth.permissions.has("ManageRoles")) {
            avisos.push(`O bot Auth02 (<@${config.bot_id}>) esta **sem a permissao Gerenciar Cargos**. Sem ela nao entrega o cargo. De a permissao a ele em Configuracoes do Servidor > Cargos.`);
        }
        if (role.position >= botAuth.roles.highest.position) {
            avisos.push(`O cargo ${role} esta **acima (ou na mesma posicao)** do cargo do bot Auth02. Arraste o cargo do bot para cima dele em Configuracoes do Servidor > Cargos.`);
        }
    }
    return { ok: true, aviso: avisos.length ? `${com(E("alerta"), "**Cargo salvo, mas o bot ainda nao vai conseguir entregar:**")}\n${avisos.map((a) => `> ${a}`).join("\n")}` : null };
}

module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {

        if (interaction.isButton() || interaction.isStringSelectMenu()) {
            if (interaction.customId == 'personalizarcanais' || (interaction.customId === 'configuracoes_menu' && interaction.values?.[0] === 'personalizarcanais')) {
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'voltar77roles') {
                ConfigRoles(interaction, client)
            }
            if (interaction.customId == 'voltar77channels') {
                ConfigChannels(interaction, client)
            }

        }

        if (interaction.isStringSelectMenu() && interaction.customId === "selectCargoC") {

            const option = interaction.values[0];

            if (option == 'definircargoverificado') {
                const select = new RoleSelectMenuBuilder()
                    .setCustomId('definircargoverificado')
                    .setPlaceholder('Selecione o cargo que o usuario recebe ao se verificar')
                    .setMinValues(1)
                    .setMaxValues(1)
                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77roles")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);

                return interaction.update({ components: [row, row2] })
            }
            if (option == 'definircargoadm') {
                const select = new RoleSelectMenuBuilder()
                    .setCustomId('definircargoadm')
                    .setPlaceholder('Selecione um cargo para definir como Administrador')
                    .setMinValues(1)
                    .setMaxValues(1)
                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77roles")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);



                interaction.update({ components: [row, row2] })
            }
            if (option == 'definircargosup') {
                const select = new RoleSelectMenuBuilder()
                    .setCustomId('definircargosup')
                    .setPlaceholder('Selecione um cargo para definir como Suporte')
                    .setMinValues(1)
                    .setMaxValues(1)
                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77roles")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);



                interaction.update({ components: [row, row2] })
            }
            if (option == 'roleclienteease') {
                const select = new RoleSelectMenuBuilder()
                    .setCustomId('roleclienteease')
                    .setPlaceholder('Selecione um cargo para definir como Cliente')
                    .setMinValues(1)
                    .setMaxValues(1)
                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77roles")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);



                interaction.update({ components: [row, row2] })
            }
            if (option == 'rolememberok') {
                const select = new RoleSelectMenuBuilder()
                    .setCustomId('rolememberok')
                    .setPlaceholder('Selecione um cargo para definir como Membro')
                    .setMinValues(1)
                    .setMaxValues(1)
                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77roles")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);



                interaction.update({ components: [row, row2] })
            }

        }

        if (interaction.isStringSelectMenu() && interaction.customId === "selectChannelC") {
            const option = interaction.values[0];
            
            if (option == 'antiraidlogschannel') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('antiraidlogschannel')
                    .setPlaceholder('Selecione um canal de log Anti-Raid')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("voltar77channels")
                        .setLabel('Voltar')
                        .setEmoji(eAuto("_back_emoji"))
                        .setStyle(2)
                )

                interaction.update({ components: [row, dd] })
            }

            if (option == 'logpedidos') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('logpedidos')
                    .setPlaceholder('Selecione um canal para definir como log de pedidos')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77channels")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);



                interaction.update({ components: [row, row2] })
            }

            if (option == 'logentrada') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('logentrada')
                    .setPlaceholder('Selecione um canal para definir como log de entrada')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77channels")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);



                interaction.update({ components: [row, row2] })
            }




            if (option == 'eventbuy') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('eventbuy')
                    .setPlaceholder('Selecione um canal para definir como log de compras')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77channels")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);



                interaction.update({ components: [row, row2] })
            }
            if (option == 'reestock') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('reestock')
                    .setPlaceholder('Selecione um canal para os avisos de reestock')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77channels")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);

                interaction.update({ components: [row, row2] })
            }

            if (option == 'boasvindascoole') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('boasvindascoole')
                    .setPlaceholder('Selecione um canal para definir como log de Boas Vindas')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77channels")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);



                interaction.update({ components: [row, row2] })
            }
            if (option == 'systemlogs') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('systemlogs')
                    .setPlaceholder('Selecione um canal para definir como log do sistema')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77channels")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);



                interaction.update({ components: [row, row2] })
            }

            if (option == 'logsaida') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('logsaida')
                    .setPlaceholder('Selecione um canal para definir como log de saidas')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77channels")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);



                interaction.update({ components: [row, row2] })
            }

            if (option == 'logmensagem') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('logmensagem')
                    .setPlaceholder('Selecione um canal para definir como log de mensagens')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77channels")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);



                interaction.update({ components: [row, row2] })
            }

            if (option == 'trafegocall') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('trafegocall')
                    .setPlaceholder('Selecione um canal para definir como log de trafego de call')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77channels")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);



                interaction.update({ components: [row, row2] })
            }

            if (option == 'feedback') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('feedback')
                    .setPlaceholder('Selecione um canal para definir como log de feedback')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77channels")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);



                interaction.update({ components: [row, row2] })
            }

            if (option == 'auditoria') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('auditoria')
                    .setPlaceholder('Selecione um canal para definir como auditoria')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77channels")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);

                interaction.update({ components: [row, row2] })
            }

            if (option == 'logsban') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('logsban')
                    .setPlaceholder('Selecione um canal para definir como logs de ban')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77channels")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);

                interaction.update({ components: [row, row2] })
            }

            if (option == 'logscomandos') {
                const select = new ChannelSelectMenuBuilder()
                    .setCustomId('logscomandos')
                    .setPlaceholder('Selecione um canal para definir como logs de comandos')
                    .setMinValues(1)
                    .addChannelTypes(ChannelType.GuildText)
                    .setMaxValues(1)

                const row = new ActionRowBuilder()
                    .addComponents(select);

                const dd = new ButtonBuilder()
                    .setCustomId("voltar77channels")
                    .setLabel('Voltar')
                    .setEmoji(eAuto("_back_emoji"))
                    .setStyle(2)

                const row2 = new ActionRowBuilder()
                    .addComponents(dd);

                interaction.update({ components: [row, row2] })
            }

        }

        if (interaction.isChannelSelectMenu()) {
            if (interaction.customId == 'antiraidlogschannel') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.antiraid`, channel)
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'logpedidos') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.logpedidos`, channel)
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'eventbuy') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.eventbuy`, channel)
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'boasvindascoole') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.boasvindascoole`, channel)
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'systemlogs') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.systemlogs`, channel)
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'logentrada') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.entradas`, channel)
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'logsaida') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.saidas`, channel)
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'logmensagem') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.mensagens`, channel)
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'trafegocall') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.trafego`, channel)
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'feedback') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.feedback`, channel)
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'auditoria') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.auditoria`, channel)
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'logsban') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.logsban`, channel)
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'logscomandos') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.logscomandos`, channel)
                ConfigChannels(interaction, client)
            }
            if (interaction.customId == 'reestock') {
                const channel = interaction.values[0]
                configuracao.set(`ConfigChannels.reestock`, channel)
                ConfigChannels(interaction, client)
            }
        }

        if (interaction.isRoleSelectMenu()) {
            if (interaction.customId == 'definircargoverificado') {
                await interaction.deferUpdate().catch(() => {});
                let r;
                try {
                    r = await salvarCargoVerificado(interaction, interaction.values[0]);
                } catch (e) {
                    console.error('[CargoVerificado] Erro inesperado:', e);
                    r = { erro: com(E("negative"), "Erro inesperado ao definir o cargo de verificado.") };
                }
                await ConfigRoles(interaction, client);
                const msg = r.erro || r.aviso;
                if (msg) interaction.followUp({ content: msg, flags: [64] }).catch(() => {});
                return;
            }
            if (interaction.customId == 'definircargoadm') {
                const role = interaction.values[0]

                configuracao.set(`ConfigRoles.cargoadm`, role)
                ConfigRoles(interaction, client)
            }
            if (interaction.customId == 'definircargosup') {
                const role = interaction.values[0]
                configuracao.set(`ConfigRoles.cargosup`, role)
                ConfigRoles(interaction, client)
            }
            if (interaction.customId == 'roleclienteease') {
                const role = interaction.values[0]
                configuracao.set(`ConfigRoles.cargoCliente`, role)
                ConfigRoles(interaction, client)
            }
            if (interaction.customId == 'rolememberok') {
                const role = interaction.values[0]
                configuracao.set(`ConfigRoles.cargomembro`, role)
                ConfigRoles(interaction, client)
            }

        }


    }
}