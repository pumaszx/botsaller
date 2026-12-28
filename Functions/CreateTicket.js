const { ActionRowBuilder, ButtonBuilder, EmbedBuilder, ChannelType, PermissionFlagsBits } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { configuracao, tickets, Temporario } = require("../DataBaseJson");
const { res } = require("../res");
const emojis = require("../DataBaseJson/emojis.json");
const { categoriaPedeProduto, categoriaMostraSelectProduto, enviarSelectProdutosTicket } = require("./TicketSelecaoProduto");
const { verificarAtendimento, mensagemBloqueio, mensagemAvisoNoTicket } = require("./TicketHorario");
const TicketUI = require("./TicketUI");
const TicketConfig = require("./TicketConfig");
const TicketVisual = require("./TicketVisual");

const Emojis = {
    get: (name) => emojis[name] || ""
};

// opts.motivo: motivo informado pelo cliente (vem do formulário do "Motivo ao Abrir").
async function CreateTicket(interaction, painelId, funcaoId, opts = {}) {
    const supRole = configuracao.get(`ConfigRoles.cargosup`);

    
    if (!supRole) {
        return interaction.reply({ 
            content: `${Emojis.get(`negative`)} | O sistema de tickets nao esta configurado corretamente. Configure o cargo de suporte primeiro!`, 
            ephemeral: true 
        });
    }

    let painel, funcao, modoExibicao;

    
    if (painelId) {
        painel = tickets.get(`tickets.paineis.${painelId}`);
        console.log(`[CreateTicket] Buscando painel: ${painelId}`, painel ? `Encontrado` : `Nao encontrado`);
        
        if (!painel) {
            return interaction.reply({ content: `${Emojis.get(`negative`)} | Painel de ticket nao encontrado!`, ephemeral: true });
        }
        
        funcao = painel?.funcoes?.[funcaoId];
        console.log(`[CreateTicket] Buscando funcao: ${funcaoId}`, funcao ? `Encontrada` : `Nao encontrada`);
        console.log(`[CreateTicket] Funcoes disponiveis:`, Object.keys(painel?.funcoes || {}));
        
        modoExibicao = painel?.modoExibicao || "embed";
    } else {
        funcao = tickets.get(`tickets.funcoes.${funcaoId}`);
        console.log(`[CreateTicket] Sistema legado - Buscando funcao: ${funcaoId}`, funcao ? `Encontrada` : 'Nao encontrada');
        modoExibicao = "embed";
        painel = { cor: configuracao.get('Cores.Principal') || `#2b2d31` };
    }

    if (!funcao) {
        return interaction.reply({ content: `${Emojis.get(`negative`)} | Essa categoria de ticket nao existe!`, ephemeral: true });
    }

    // Verificação obrigatória (por painel): só abre ticket quem tem o cargo de verificado.
    if (painelId && TicketConfig.precisaVerificar(painelId, interaction.member)) {
        return interaction.reply(TicketConfig.mensagemVerificacao(interaction.guild));
    }

    // Limite de tickets por pessoa (por painel, padrão 1 ao mesmo tempo).
    if (painelId) {
        const limite = TicketConfig.limiteMax(painelId);
        const abertos = TicketConfig.ticketsAbertosDoUsuario(interaction.client, interaction.guild.id, interaction.user.id, painelId);
        if (abertos.length >= limite) {
            return interaction.reply(TicketConfig.mensagemLimite(interaction.guild.id, limite, abertos));
        }
    } else {
        // Sistema legado (sem painel): continua 1 ticket por categoria.
        // Usa o registro interno (dono/categoria) quando existe, para que renomear o topico
        // nao permita abrir um segundo ticket da mesma categoria. Fallback: nome do topico.
        const existingThread = interaction.channel.threads.cache.find(thread => {
            if (thread.archived) return false;
            if (Temporario.get(`ticket_saiu_${thread.id}`)) return false; // cliente saiu do ticket
            const donoReg = Temporario.get(`ticket_owner_${thread.id}`);
            const catReg = Temporario.get(`ticket_categoria_${thread.id}`);
            if (donoReg && catReg) return donoReg === interaction.user.id && catReg === funcao.nome;
            return thread.name.includes(interaction.user.id) && thread.name.startsWith(funcao.nome);
        });

        if (existingThread) {
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setEmoji(eAuto("ticketpanel"))
                    .setURL(`https://discord.com/channels/${interaction.guild.id}/${existingThread.id}`)
                    .setLabel(`Ir para o Ticket`)
                    .setStyle(5)
            );
            return interaction.reply({ content: `${Emojis.get(`negative`)} Voce ja possui um ticket aberto desta categoria.`, components: [row], ephemeral: true });
        }
    }

    // Horario de atendimento (por painel): bloqueia ou apenas avisa quando fora do horario
    let avisoForaHorario = null;
    if (painelId) {
        const atendimento = verificarAtendimento(painelId);
        if (atendimento.bloqueado) {
            return interaction.reply({ content: mensagemBloqueio(atendimento), components: [], ephemeral: true });
        }
        if (atendimento.foraDoHorario) avisoForaHorario = mensagemAvisoNoTicket(atendimento);
    }

    // Motivo ao abrir (por painel): pergunta o motivo antes de criar o ticket.
    // A criação continua em Eventos/Sistema De Configuracao/ticketSistemas.js quando o formulário é enviado.
    let motivoAbrir = opts.motivo ? String(opts.motivo).trim().slice(0, 500) : null;
    if (painelId && opts.motivo === undefined && TicketConfig.estado(painelId).abrir) {
        return interaction.showModal(TicketConfig.modalMotivoAbrir(painelId, funcaoId));
    }

    await interaction.reply({ content: `${Emojis.get(`loading`)} | Aguarde, estamos criando seu Ticket!`, ephemeral: true });

    const adminRole = configuracao.get('ConfigRoles.cargoadm');

    const modoTicketCriacao = painel?.modoTicket === "channel" ? "channel" : "thread";
    console.log(`[CreateTicket] Criando ${modoTicketCriacao === "channel" ? "canal" : "thread"} para ${interaction.user.username} - Categoria: ${funcao.nome}`);

    let thread;
    if (modoTicketCriacao === "channel") {
        const overwrites = [
            { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
            { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
        ];
        if (supRole) overwrites.push({ id: supRole, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages] });
        if (adminRole && adminRole !== supRole) overwrites.push({ id: adminRole, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages] });
        overwrites.push({ id: interaction.client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages] });
        thread = await interaction.guild.channels.create({
            name: `${funcao.nome}・${interaction.user.username}`.slice(0, 100),
            type: ChannelType.GuildText,
            parent: interaction.channel.parentId || undefined,
            permissionOverwrites: overwrites,
            reason: "Ticket aberto",
        }).catch(err => { console.error('[CreateTicket] Erro ao criar canal:', err); throw new Error(`Nao foi possivel criar o ticket: ${err.message}`); });
    } else {
        thread = await interaction.channel.threads.create({
            name: `${funcao.nome}・${interaction.user.username}・${interaction.user.id}`,
            type: ChannelType.PrivateThread,
            reason: 'Ticket aberto',
            invitable: false
        }).catch(err => { console.error('[CreateTicket] Erro ao criar thread:', err); throw new Error(`Nao foi possivel criar o ticket: ${err.message}`); });
    }

    try {
        require('../Lib/DashboardNotifications').notify({
            client: interaction.client,
            eventId: `ticket:opened:${thread.id}`,
            category: 'tickets', type: 'ticket.opened', status: 'OPEN', priority: 'high',
            title: 'Novo ticket aguardando atendimento', message: `Categoria: ${String(funcao.nome).slice(0, 80)}`,
            entityType: 'ticket', entityId: thread.id,
        });
    } catch (e) {}

    
    if (modoTicketCriacao === "thread") {
        try { await thread.members.add(interaction.user.id); }
        catch (err) { console.error('[CreateTicket] Erro ao adicionar usuario ao thread:', err); }
    }

    const rowLink = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("ticketpanel"))
            .setURL(`https://discord.com/channels/${interaction.guild.id}/${thread.id}`)
            .setLabel(`Ir para o Ticket`)
            .setStyle(5)
    );

    await interaction.editReply({ content: `${Emojis.get(`checker`)} Ticket criado com sucesso!`, components: [rowLink], ephemeral: true });

    
    Temporario.set(`ticket_owner_${thread.id}`, interaction.user.id);
    Temporario.set(`ticket_categoria_${thread.id}`, funcao.nome);
    if (painelId) Temporario.set(`ticket_painel_${thread.id}`, painelId);
    if (motivoAbrir) Temporario.set(`ticket_motivo_abrir_${thread.id}`, motivoAbrir);


    const descricaoTicket = funcao.descricao || "";

    // Mensagem de abertura (novo layout): Embed ou Container (Components V2), conforme o modo do painel.
    // Botoes: Assumir / Fechar / Painel do Atendente / Painel do Usuario / Informacoes
    // (cliques tratados em Eventos/Sistema De Configuracao/ticketPainelV2.js e desenho em Functions/TicketUI.js).
    // Titulo, descricao, cor, banner, miniatura e rodape continuam personalizaveis em
    // /panel > Personalizar > Mensagens do Bot > Abertura do ticket.
    const modoTicket = modoExibicao === "container" ? "container" : "embed";
    const bannerCategoria = funcao.banner && String(funcao.banner).startsWith('http') ? String(funcao.banner).trim() : "";
    // embed: cor do painel (como sempre). container: faixa lateral na cor que o admin escolheu no painel
    // (sem cor escolhida continua usando a cor padrao do bot).
    const corCategoria = modoTicket === "embed"
        ? (painel?.cor || "")
        : (TicketVisual.corPersonalizada(painel) || "");

    const msgAbertura = await thread.send(TicketUI.montarAbertura({
        guild: interaction.guild,
        owner: interaction.user,
        categoria: funcao.nome,
        descricao: descricaoTicket,
        banner: bannerCategoria,
        cor: corCategoria,
        modo: modoTicket,
        staffId: null
    }));

    // Guarda os dados para redesenhar a mensagem depois (assumir / liberar)
    Temporario.set(`ticket_ui_${thread.id}`, {
        msg: msgAbertura.id,
        modo: modoTicket,
        tipo: modoTicketCriacao,
        categoria: funcao.nome,
        descricao: descricaoTicket,
        banner: bannerCategoria,
        cor: corCategoria,
        criado: Date.now()
    });

    // Mensagem curta apos o painel, conforme identidade visual Flux.
    await thread.send({embeds:[new (require('discord.js').EmbedBuilder)()
      .setColor(0x37334e)
      .setDescription(`✌️ Olá, ${interaction.user}. Em que podemos ajudar?\n⚠️ Por favor, aguarde enquanto um membro da nossa equipe venha lhe atender.`)]}).catch(()=>{});

    // Motivo informado pelo cliente ao abrir (se o sistema estiver ligado no painel)
    if (motivoAbrir) {
        await thread.send(TicketUI.aviso(modoTicket, {
            titulo: "Motivo da Abertura",
            texto: `> ${motivoAbrir.replace(/\n/g, "\n> ")}\n-# Informado por ${interaction.user}`,
        })).catch(() => {});
    }

    if (avisoForaHorario) {
        await thread.send({ content: avisoForaHorario }).catch(() => {});
    }

    // Categorias de produto sempre mostram (com aviso se nao houver compras); as demais so mostram se o cliente tiver compras.
    if (categoriaMostraSelectProduto(funcao)) {
        enviarSelectProdutosTicket(thread, interaction.user.id, { obrigatorio: categoriaPedeProduto(funcao) }).catch(() => {});
    }
}

module.exports = { CreateTicket };
