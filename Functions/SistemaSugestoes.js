const { ActionRowBuilder, ButtonBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder, ChannelType } = require("discord.js");
const { eAuto, eAutoBotao } = require("./EmojiAuto");
const { res } = require("../res");
const { configuracao, sugestao } = require("../DataBaseJson");
const emojis = require("../DataBaseJson/emojis.json");

const Emojis = {
    get: (name) => emojis[name] || ""
};

function applyEmoji(btn, emojiKey) {
    const e = Emojis.get(emojiKey);
    if (e && e.trim()) btn.setEmoji(e); else btn.setEmoji(eAutoBotao(btn));
    return btn;
}

const sugestoesCooldown = new Map();


function gerarIdSugestao() {
    return `sug_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}


async function PainelSistemaSugestoes(interaction, client) {
    const canalSugestao = configuracao.get('sistemaSugestoes.canal');
    const cargoAvaliador = configuracao.get('sistemaSugestoes.cargoAvaliador');
    const habilitado = configuracao.get(`sistemaSugestoes.habilitado`) || false;

    const canalMencao = canalSugestao ? `<#${canalSugestao}>` : 'Nao configurado';
    const cargoMencao = cargoAvaliador ? `<@&${cargoAvaliador}>` : 'Nao configurado';
    const statusTexto = habilitado ? `${Emojis.get(`ligado`)} Habilitado` : `${Emojis.get(`desligado`)} Desabilitado`;

    
    const podeHabilitar = canalSugestao && cargoAvaliador;

    const rowBotoes = new ActionRowBuilder().addComponents(
        applyEmoji(new ButtonBuilder().setCustomId("sugestao_config_canal").setLabel(`Configurar Canal`).setStyle(2), 'logss'),
        applyEmoji(new ButtonBuilder().setCustomId("sugestao_config_cargo").setLabel(`Cargo Avaliador`).setStyle(2), 'cargovery'),
        applyEmoji(
            new ButtonBuilder()
                .setCustomId("sugestao_toggle")
                .setLabel(habilitado ? 'Desabilitar Sugestao' : `Habilitar Sugestao`)
                .setStyle(habilitado ? 4 : 3)
                .setDisabled(!podeHabilitar && !habilitado),
            habilitado ? 'desligado' : 'ligado'
        )
    );

    const rowVoltar = new ActionRowBuilder().addComponents(
        applyEmoji(new ButtonBuilder().setCustomId("voltarautomaticos").setLabel(`Voltar`).setStyle(2), '_back_emoji')
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Acoes Automaticas > Sistema de Sugestoes` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get(`sucesso`)} Sistema de Sugestoes` },
        { type: 10, content: `Configure o sistema de sugestoes do seu servidor.` },
        { type: 14 },
        { type: 10, content: `> **Status:** ${statusTexto}\n> **Canal:** ${canalMencao}\n> **Cargo Avaliador:** ${cargoMencao}` },
        { type: 14 },
        { type: 10, content: `-# Configure o canal e o cargo para poder habilitar o sistema.` }
    ).with({ components: [rowBotoes, rowVoltar], flags: [64] });

    if (interaction.message == undefined) interaction.reply(containerContent);
    else interaction.update(containerContent);
}


async function PaginaConfigurarCanal(interaction) {
    const rowCanal = new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder()
            .setCustomId("sugestao_select_canal")
            .setPlaceholder('Selecione o canal de sugestoes...')
            .setChannelTypes(ChannelType.GuildText)
    );

    const rowVoltar = new ActionRowBuilder().addComponents(
        applyEmoji(new ButtonBuilder().setCustomId("sugestao_voltar_painel").setLabel(`Voltar`).setStyle(2), '_back_emoji')
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Sistema de Sugestoes > Configurar Canal` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get(`logss`)} Configurar Canal de Sugestoes` },
        { type: 10, content: `Selecione o canal onde as sugestoes serao enviadas.` }
    ).with({ components: [rowCanal, rowVoltar], flags: [64] });

    interaction.update(containerContent);
}


async function PaginaConfigurarCargo(interaction) {
    const rowCargo = new ActionRowBuilder().addComponents(
        new RoleSelectMenuBuilder()
            .setCustomId("sugestao_select_cargo")
            .setPlaceholder('Selecione o cargo avaliador...')
    );

    const rowVoltar = new ActionRowBuilder().addComponents(
        applyEmoji(new ButtonBuilder().setCustomId("sugestao_voltar_painel").setLabel(`Voltar`).setStyle(2), '_back_emoji')
    );

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Sistema de Sugestoes > Cargo Avaliador` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get(`cargovery`)} Configurar Cargo Avaliador` },
        { type: 10, content: `Selecione o cargo que podera gerenciar as sugestoes.` }
    ).with({ components: [rowCargo, rowVoltar], flags: [64] });

    interaction.update(containerContent);
}


async function ToggleSugestoes(interaction, client) {
    const habilitado = configuracao.get('sistemaSugestoes.habilitado') || false;
    const canalSugestao = configuracao.get('sistemaSugestoes.canal');
    const cargoAvaliador = configuracao.get(`sistemaSugestoes.cargoAvaliador`);

    if (!habilitado && (!canalSugestao || !cargoAvaliador)) {
        return interaction.reply({ 
            content: `${Emojis.get(`negative`)} | Configure o canal e o cargo avaliador antes de habilitar!`, 
            ephemeral: true 
        });
    }

    configuracao.set('sistemaSugestoes.habilitado', !habilitado);
    
    await PainelSistemaSugestoes(interaction, client);
}


function criarContainerSugestao(sugestaoData, disabled = false) {
    const { id, autor, autorAvatar, conteudo, votosPositivos, votosNegativos, status, resultado } = sugestaoData;
    
    const positivos = votosPositivos?.length || 0;
    const negativos = votosNegativos?.length || 0;

    let statusTexto = '';
    let statusEmoji = '';
    let corBotaoResultado = 2;
    
    if (status === 'aprovada') {
        statusTexto = 'Sugestao Aprovada';
        statusEmoji = Emojis.get('checker');
        corBotaoResultado = 3;
    } else if (status === 'reprovada') {
        statusTexto = 'Sugestao Reprovada';
        statusEmoji = Emojis.get('negative');
        corBotaoResultado = 4;
    }

    const components = [];

    if (disabled && status !== `pendente`) {
        
        const rowResultado = new ActionRowBuilder().addComponents(
            applyEmoji(
                new ButtonBuilder().setCustomId(`sug_resultado_${id}`).setLabel(statusTexto).setStyle(corBotaoResultado).setDisabled(true),
                statusEmoji === Emojis.get('checker') ? 'checker' : 'negative'
            ),
            applyEmoji(new ButtonBuilder().setCustomId(`sug_votar_pos_${id}`).setLabel(`${positivos}`).setStyle(2).setDisabled(true), 'checker'),
            applyEmoji(new ButtonBuilder().setCustomId(`sug_votar_neg_${id}`).setLabel(`${negativos}`).setStyle(2).setDisabled(true), 'negative')
        );
        components.push(rowResultado);
    } else {
        
        const rowBotoes = new ActionRowBuilder().addComponents(
            applyEmoji(new ButtonBuilder().setCustomId(`sug_votar_pos_${id}`).setLabel(`${positivos}`).setStyle(2), 'checker'),
            applyEmoji(new ButtonBuilder().setCustomId(`sug_votar_neg_${id}`).setLabel(`${negativos}`).setStyle(2), 'negative'),
            applyEmoji(new ButtonBuilder().setCustomId(`sug_gerenciar_${id}`).setStyle(2), '_settings_emoji')
        );
        components.push(rowBotoes);
    }

    
    const conteudoFormatado = `\`\`\`\n${conteudo}\n\`\`\``;

    const container = res.main(
        { type: 10, content: `-# Discussao da sugestao de ${autor}` },
        { type: 14 },
        { 
            type: 10, 
            content: `### ${autor}\n${conteudoFormatado}`
        }
    ).with({ components });

    return container;
}


async function ProcessarSugestao(message, client) {
    const canalSugestao = configuracao.get('sistemaSugestoes.canal');
    const cargoAvaliador = configuracao.get('sistemaSugestoes.cargoAvaliador');
    const habilitado = configuracao.get(`sistemaSugestoes.habilitado`);

    
    if (!habilitado || message.channel.id !== canalSugestao) return false;
    
    
    if (message.author.bot) return false;

    
    const userId = message.author.id;
    const agora = Date.now();
    const cooldownTempo = 2 * 60 * 1000; 

    if (sugestoesCooldown.has(userId)) {
        const ultimaSugestao = sugestoesCooldown.get(userId);
        const tempoRestante = cooldownTempo - (agora - ultimaSugestao);
        
        if (tempoRestante > 0) {
            await message.delete().catch(() => {});
            const tempoSegundos = Math.ceil(tempoRestante / 1000);
            const aviso = await message.channel.send({
                content: `${Emojis.get(`negative`)} | ${message.author}, voce esta enviando sugestoes muito rapido! Espere **${tempoSegundos} segundos**.`
            });
            setTimeout(() => aviso.delete().catch(() => {}), 5000);
            return true;
        }
    }

    
    sugestoesCooldown.set(userId, agora);

    try {
        const conteudo = message.content;
        const sugestaoId = gerarIdSugestao();

        
        await message.delete().catch(() => {});

        
        const sugestaoData = {
            id: sugestaoId,
            autor: message.author.username,
            autorId: message.author.id,
            autorAvatar: message.author.displayAvatarURL({ dynamic: true }),
            conteudo: conteudo,
            votosPositivos: [],
            votosNegativos: [],
            status: 'pendente',
            criadoEm: Date.now(),
            canalId: message.channel.id,
            mensagemId: null
        };

        
        const container = criarContainerSugestao(sugestaoData);

        
        const msg = await message.channel.send(container);
        
        
        sugestaoData.mensagemId = msg.id;
        sugestao.set(sugestaoId, sugestaoData);

        
        const thread = await msg.startThread({
            name: `Discussao da sugestao de ${message.author.username}`,
            autoArchiveDuration: 1440
        });

        
        const rowSistema = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setEmoji(eAuto("_messages_emoji"))
                .setCustomId('msg_sistema_criado')
                .setLabel(`Mensagem do Sistema`)
                .setStyle(2)
                .setDisabled(true)
        );

        await thread.send({
            content: `${Emojis.get(`sucesso`)} <@&${cargoAvaliador}> <@${message.author.id}>, este topico foi criado para discutir a sugestao.`,
            components: [rowSistema]
        });

        return true;
    } catch (error) {
        console.error(`Erro ao processar sugestao:`, error);
        return false;
    }
}


async function VotarSugestao(interaction, sugestaoId, tipo) {
    const sugestaoData = sugestao.get(sugestaoId);
    
    if (!sugestaoData) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Sugestao nao encontrada!`, ephemeral: true });
    }

    if (sugestaoData.status !== `pendente`) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Esta sugestao ja foi finalizada!`, ephemeral: true });
    }

    const userId = interaction.user.id;
    let votosPositivos = sugestaoData.votosPositivos || [];
    let votosNegativos = sugestaoData.votosNegativos || [];

    
    votosPositivos = votosPositivos.filter(id => id !== userId);
    votosNegativos = votosNegativos.filter(id => id !== userId);

    
    if (tipo === 'positivo') {
        votosPositivos.push(userId);
    } else {
        votosNegativos.push(userId);
    }

    
    sugestaoData.votosPositivos = votosPositivos;
    sugestaoData.votosNegativos = votosNegativos;
    sugestao.set(sugestaoId, sugestaoData);

    
    const container = criarContainerSugestao(sugestaoData);
    await interaction.update(container);
}


async function GerenciarSugestao(interaction, sugestaoId) {
    const cargoAvaliador = configuracao.get(`sistemaSugestoes.cargoAvaliador`);
    
    
    if (!interaction.member.roles.cache.has(cargoAvaliador)) {
        return interaction.reply({ 
            content: `${Emojis.get(`negative`)} | Apenas membros com o cargo de avaliador podem gerenciar sugestoes!`, 
            ephemeral: true 
        });
    }

    const sugestaoData = sugestao.get(sugestaoId);
    
    if (!sugestaoData) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Sugestao nao encontrada!`, ephemeral: true });
    }

    if (sugestaoData.status !== `pendente`) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Esta sugestao ja foi finalizada!`, ephemeral: true });
    }

    const positivos = sugestaoData.votosPositivos?.length || 0;
    const negativos = sugestaoData.votosNegativos?.length || 0;

    const rowBotoes = new ActionRowBuilder().addComponents(
        applyEmoji(new ButtonBuilder().setCustomId(`sug_aprovar_${sugestaoId}`).setLabel(`Aprovar Sugestao`).setStyle(2), 'checker'),
        applyEmoji(new ButtonBuilder().setCustomId(`sug_reprovar_${sugestaoId}`).setLabel(`Reprovar Sugestao`).setStyle(2), 'negative')
    );

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("erro"))
            .setCustomId(`sug_cancelar_gerenciar`)
            .setLabel(`Cancelar`)
            
            .setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `-# Gerenciar Sugestao` },
        { type: 14 },
        { type: 10, content: `### ${Emojis.get(`_settings_emoji`)} Gerenciar Sugestao` },
        { type: 10, content: `**Autor:** ${sugestaoData.autor}\n**Votos:** ${Emojis.get(`checker`)} ${positivos} | ${Emojis.get(`negative`)} ${negativos}` },
        { type: 14 },
        { type: 10, content: `> ${sugestaoData.conteudo.substring(0, 200)}${sugestaoData.conteudo.length > 200 ? `...` : ''}` },
        { type: 14 },
        { type: 10, content: `-# Escolha uma acao para esta sugestao.` }
    ).with({ components: [rowBotoes, rowVoltar], flags: [64] });

    await interaction.reply(containerContent);
}


async function AprovarSugestao(interaction, sugestaoId) {
    const cargoAvaliador = configuracao.get(`sistemaSugestoes.cargoAvaliador`);
    
    if (!interaction.member.roles.cache.has(cargoAvaliador)) {
        return interaction.reply({ 
            content: `${Emojis.get(`negative`)} | Sem permissao!`, 
            ephemeral: true 
        });
    }

    const sugestaoData = sugestao.get(sugestaoId);
    
    if (!sugestaoData) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Sugestao nao encontrada!`, ephemeral: true });
    }

    
    sugestaoData.status = 'aprovada';
    sugestaoData.avaliadoPor = interaction.user.id;
    sugestaoData.avaliadoEm = Date.now();
    sugestao.set(sugestaoId, sugestaoData);

    
    try {
        const canal = await interaction.client.channels.fetch(sugestaoData.canalId);
        const mensagem = await canal.messages.fetch(sugestaoData.mensagemId);
        const container = criarContainerSugestao(sugestaoData, true);
        await mensagem.edit(container);

        
        if (mensagem.hasThread) {
            const thread = await mensagem.thread.fetch();
            
            
            const rowSistema = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setEmoji(eAuto("_messages_emoji"))
                    .setCustomId('msg_sistema_aprovada')
                    .setLabel(`Mensagem do Sistema`)
                    .setStyle(2)
                    .setDisabled(true)
            );

            await thread.send({
                content: `${Emojis.get(`checker`)} Sugestao aprovada pelo moderador <@${interaction.user.id}>.`,
                components: [rowSistema]
            });
            await thread.setLocked(true, 'Sugestao aprovada');
            await thread.setArchived(true, 'Sugestao aprovada');
        }
    } catch (e) {
        console.error(`Erro ao editar mensagem:`, e);
    }

    const containerSucesso = res.main(
        { type: 10, content: `### ${Emojis.get(`checker`)} Sugestao Aprovada!` },
        { type: 10, content: `A sugestao de **${sugestaoData.autor}** foi aprovada com sucesso.` }
    ).with({ flags: [64] });

    await interaction.update(containerSucesso);
}


async function ReprovarSugestao(interaction, sugestaoId) {
    const cargoAvaliador = configuracao.get(`sistemaSugestoes.cargoAvaliador`);
    
    if (!interaction.member.roles.cache.has(cargoAvaliador)) {
        return interaction.reply({ 
            content: `${Emojis.get(`negative`)} | Sem permissao!`, 
            ephemeral: true 
        });
    }

    const sugestaoData = sugestao.get(sugestaoId);
    
    if (!sugestaoData) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Sugestao nao encontrada!`, ephemeral: true });
    }

    
    sugestaoData.status = 'reprovada';
    sugestaoData.avaliadoPor = interaction.user.id;
    sugestaoData.avaliadoEm = Date.now();
    sugestao.set(sugestaoId, sugestaoData);

    
    try {
        const canal = await interaction.client.channels.fetch(sugestaoData.canalId);
        const mensagem = await canal.messages.fetch(sugestaoData.mensagemId);
        const container = criarContainerSugestao(sugestaoData, true);
        await mensagem.edit(container);

        
        if (mensagem.hasThread) {
            const thread = await mensagem.thread.fetch();
            
            
            const rowSistema = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setEmoji(eAuto("_messages_emoji"))
                    .setCustomId('msg_sistema_reprovada')
                    .setLabel(`Mensagem do Sistema`)
                    .setStyle(2)
                    .setDisabled(true)
            );

            await thread.send({
                content: `${Emojis.get(`negative`)} Sugestao reprovada pelo moderador <@${interaction.user.id}>.`,
                components: [rowSistema]
            });
            await thread.setLocked(true, 'Sugestao reprovada');
            await thread.setArchived(true, 'Sugestao reprovada');
        }
    } catch (e) {
        console.error(`Erro ao editar mensagem:`, e);
    }

    const containerSucesso = res.main(
        { type: 10, content: `### ${Emojis.get(`negative`)} Sugestao Reprovada!` },
        { type: 10, content: `A sugestao de **${sugestaoData.autor}** foi reprovada.` }
    ).with({ flags: [64] });

    await interaction.update(containerSucesso);
}

module.exports = {
    PainelSistemaSugestoes,
    PaginaConfigurarCanal,
    PaginaConfigurarCargo,
    ToggleSugestoes,
    ProcessarSugestao,
    VotarSugestao,
    GerenciarSugestao,
    AprovarSugestao,
    ReprovarSugestao,
    sugestoesCooldown,
    gerarIdSugestao
};
