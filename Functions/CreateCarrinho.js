const { 
    ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder 
} = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { DentroCarrinho1 } = require("./DentroCarrinho");
const { enviarLogJogo } = require("./GamepassProdutos");
const { carrinhos, configuracao, EmojisHelper } = require("../DataBaseJson");
const MensagensBot = require("./MensagensBot");
const fs = require('fs');
const path = require(`path`);

const Emojis = EmojisHelper;


const dbPathAuth = path.join(__dirname, "..", "DataBaseJson", "configauth02api.json");
const auth02 = require("../Lib/Auth02Client");

function VerificacoesCarrinho(infos) {
    if (infos.estoque <= 0) return { error: 400, message: `Sem Stock Disponivel` };
    return { status: 202 };
}

// Troca a resposta classica (content) por uma mensagem em Components V2.
// Se o Discord recusar a edicao, apaga a resposta e envia uma nova.
async function responderV2(interaction, payload) {
    try {
        return await interaction.editReply(payload);
    } catch (e) {
        try {
            await interaction.deleteReply().catch(() => {});
            return await interaction.followUp(payload);
        } catch (e2) {
            console.error('[CreateCarrinho] Nao foi possivel enviar a mensagem de verificacao:', e2.message);
        }
    }
}

// Esperas de verificacao em andamento (uma por usuario)
const verificacoesPendentes = new Map();
const VERIF_INTERVALO_MS = 6000;
const VERIF_LIMITE_MS = 5 * 60 * 1000;

// Apaga a mensagem (efemera) com o botao de verificar
function apagarMensagemVerificacao(estado) {
    const { interaction, msgId } = estado;
    const apagar = msgId ? interaction.webhook.deleteMessage(msgId) : interaction.deleteReply();
    return Promise.resolve(apagar).catch(() => {});
}

function cancelarVerificacaoPendente(userId) {
    const antiga = verificacoesPendentes.get(userId);
    if (!antiga) return;
    antiga.parar = true;
    verificacoesPendentes.delete(userId);
    apagarMensagemVerificacao(antiga);
}

// Depois de mostrar o botao de verificar, confere o cargo a cada poucos segundos.
// Quando a pessoa se verifica, a mensagem de verificacao some e o carrinho abre sozinho.
function aguardarVerificacao(interaction, roleID, infos, msgId) {
    const userId = interaction.user.id;
    const estado = { interaction, msgId, parar: false };
    verificacoesPendentes.set(userId, estado);
    const limite = Date.now() + VERIF_LIMITE_MS;

    const checar = async () => {
        if (estado.parar || verificacoesPendentes.get(userId) !== estado) return;
        if (Date.now() > limite) { verificacoesPendentes.delete(userId); return; }
        try {
            const m = await interaction.guild.members.fetch({ user: userId, force: true });
            if (m.roles.cache.has(roleID)) {
                verificacoesPendentes.delete(userId);
                return aposVerificar(estado, infos);
            }
        } catch (e) { /* tenta de novo no proximo ciclo */ }
        setTimeout(checar, VERIF_INTERVALO_MS);
    };
    setTimeout(checar, VERIF_INTERVALO_MS);
}

async function aposVerificar(estado, infos) {
    const { interaction } = estado;
    // A mensagem com o botao de verificar some e da lugar ao status da compra
    await apagarMensagemVerificacao(estado);
    let editar;
    try {
        const msg = await interaction.followUp({ content: `${Emojis.get(`checker`)} Verificacao concluida! Abrindo seu carrinho...`, ephemeral: true });
        editar = (payload) => interaction.webhook.editMessage(msg.id, payload);
    } catch (e) {
        console.error('[CreateCarrinho] Nao foi possivel avisar a verificacao concluida:', e.message);
        return;
    }
    try {
        await abrirCarrinho(interaction, infos, editar);
    } catch (e) {
        console.error('[CreateCarrinho] Erro ao abrir carrinho apos verificacao:', e.message);
    }
}

async function CreateCarrinho(interaction, infos) {
    
    await interaction.reply({ 
        content: `${Emojis.get(`loading`)} Iniciando Verificacoes de Seguranca...`, 
        ephemeral: true 
    });

    
    cancelarVerificacaoPendente(interaction.user.id);

    const isVerificacaoObrigatoria = configuracao.get(`Verificacaobrigatoria`) === "true";

    if (isVerificacaoObrigatoria) {
        if (!fs.existsSync(dbPathAuth)) {
            return interaction.editReply({ 
                content: `${Emojis.get('negative') || '⚠️'} | Ocorreu um erro da nossa parte. Acesse https://discord.gg/fluxpps e fale com a equipe.` 
            });
        }

        const authDataRaw = JSON.parse(fs.readFileSync(dbPathAuth, `utf-8`));
        
        
        
        const botIds = Object.keys(authDataRaw);
        const configAuth = authDataRaw.bot_id ? authDataRaw : authDataRaw[botIds[0]];

        const roleID = configAuth?.role_id;
        const botClientID = configAuth?.bot_id;

        if (!roleID || !botClientID) {
            return interaction.editReply({ 
                content: `${Emojis.get('negative') || '⚠️'} | A verificacao esta temporariamente indisponivel. Acesse https://discord.gg/fluxpps e fale com a equipe.` 
            });
        }

        // force: true = busca o membro direto no Discord. Sem isso o cache antigo (sem o cargo de verificado,
        // que e dado por outro bot) fazia o botao de verificar continuar aparecendo mesmo depois de verificar.
        const member = await interaction.guild.members.fetch({ user: interaction.user.id, force: true }).catch(() => null);
        if (!member) {
            return interaction.editReply({ content: `${Emojis.get(`negative`)} | Nao foi possivel confirmar sua verificacao agora. Tente novamente em instantes.` });
        }

        
        if (!member.roles.cache.has(roleID)) {
            
            
            const linkFinal = auth02.authorizeLink(configAuth.bot_id);
            if (!linkFinal) {
                return interaction.editReply({ content: `${Emojis.get(`negative`)} | Verificacao indisponivel no momento. Avise a administracao.` });
            }

            // Mensagem personalizavel em /panel > Personalizar > Mensagens do Bot (Components V2).
            // Se o texto do botao for ocultado, usa o padrao para nao impedir a verificacao.
            const varsVerif = MensagensBot.varsBase({ guild: interaction.guild, user: interaction.user });
            const rowVerify = MensagensBot.linhaBotaoLink('verificacao_obrigatoria', linkFinal, varsVerif)
                || { type: 1, components: [{ emoji: eAuto("verificacao"), type: 2, style: 5, label: 'Clique aqui para se verificar', url: linkFinal }] };

            const msgVerif = await responderV2(interaction, MensagensBot.montar('verificacao_obrigatoria', varsVerif, {
                rows: [rowVerify],
                ephemeral: true
            }));
            aguardarVerificacao(interaction, roleID, infos, msgVerif && msgVerif.id);
            return;
        }
    }

    
    return abrirCarrinho(interaction, infos, (payload) => interaction.editReply(payload));
}

async function abrirCarrinho(interaction, infos, editar) {
    await editar({ 
        content: `${Emojis.get(`loading`)} Verificando disponibilidade no estoque...`, 
        embeds: [],
        components: [] 
    });

    const carrinhoStatus = VerificacoesCarrinho(infos);
    if (carrinhoStatus.error) {
        return editar({ 
            content: `${Emojis.get(`negative`)} | ${carrinhoStatus.message}` 
        });
    }

    
    const nomeCarrinho = `🛒 • ${interaction.user.username}`.slice(0, 100);
    const threadExistente = interaction.channel.threads.cache.find(x => {
        const existente = carrinhos.get(x.id);
        return (existente?.user?.id === interaction.user.id) || x.name === nomeCarrinho || x.name.includes(`・${interaction.user.id}`);
    });
    
    if (threadExistente) {
        const rowExistente = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setEmoji(eAuto("_cart_emoji"))
                .setURL(`https://discord.com/channels/${interaction.guild.id}/${threadExistente.id}`)
                .setLabel(`Ir para o carrinho`)
                .setStyle(ButtonStyle.Link)
        );

        return editar({ 
            content: `${Emojis.get(`negative`)} Voce ja possui um carrinho aberto.`, 
            components: [rowExistente] 
        });
    }

    
    try {
        const thread = await interaction.channel.threads.create({
            name: nomeCarrinho,
            autoArchiveDuration: 60,
            type: ChannelType.PrivateThread,
        });

        const rowSucesso = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setEmoji(eAuto("_cart_emoji"))
                .setURL(`https://discord.com/channels/${interaction.guild.id}/${thread.id}`)
                .setLabel(`Ir para o carrinho`)
                .setStyle(ButtonStyle.Link)
        );

        await editar({ 
            content: `${Emojis.get(`checker`)} Carrinho criado com sucesso!`, 
            components: [rowSucesso] 
        });

        await carrinhos.set(thread.id, { 
            user: interaction.user, 
            guild: interaction.guild, 
            threadid: thread.id, 
            infos: infos,
            criadoEm: Date.now(),
            lastActivity: Date.now()
        });

        
        // DM personalizavel em /panel > Personalizar > Mensagens do Bot (Components V2)
        try {
            if (MensagensBot.ativa('carrinho_dm')) {
                const varsDM = {
                    ...MensagensBot.varsBase({ guild: interaction.guild, user: interaction.user }),
                    produto: infos.tipo === "jogo" ? `${infos.nome}` : `${infos.produto} - ${infos.campo}`
                };
                const rowDM = MensagensBot.linhaBotaoLink('carrinho_dm', `https://discord.com/channels/${interaction.guild.id}/${thread.id}`, varsDM);
                await interaction.user.send(MensagensBot.montar('carrinho_dm', varsDM, { rows: rowDM ? [rowDM] : [] }));
            }
        } catch (error) {
            
        }

        DentroCarrinho1(thread);

        // IA do Carrinho: sugestao de outro item (se estiver ativada em /panel > Sistema de IA)
        try { require('./IACarrinho').aoAbrirCarrinho(thread); } catch (e) {}

        // Log: carrinho de jogo criado
        if (infos.tipo === 'jogo') {
            try {
                await enviarLogJogo(thread.client, `carrinho_criado`, {
                    userId: interaction.user.id,
                    userTag: interaction.user.username || interaction.user.tag,
                    nome: infos.nome,
                    preco: infos.preco,
                    threadId: thread.id,
                });
            } catch(e) {}
        }

    } catch (error) {
        console.error(error);
        await editar({ 
            content: `${Emojis.get(`negative`)} Erro ao criar canal. Verifique minhas permissoes.` 
        });
    }
}

module.exports = {
    VerificacoesCarrinho,
    CreateCarrinho
};