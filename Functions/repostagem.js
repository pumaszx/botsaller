const cron = require('node-cron');
const Discord = require("discord.js");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder } = require('discord.js');
const { produtos, configuracao } = require("../DataBaseJson");
const { res } = require("../res");
const ModoPublico = require("./ModoPublico");
const { isInfinito, estoqueDisponivel, estoqueLabel, retirarItens } = require("./EstoqueInfinito");
const emojis = require("../DataBaseJson/emojis.json");
const { montarCorpoV2 } = require("./SenderMessagesOrUpdates");

const Emojis = {
    get: (name) => emojis[name] || ""
};

let cronJob = null;
let ultimoDisparo = null;


function formatarEmoji(emojiData) {
    if (!emojiData || emojiData === "") return { id: '1250848496987406487' }; 
    if (/^\d+$/.test(emojiData)) return { id: emojiData };
    if (emojiData.includes(':')) {
        const id = emojiData.split(':')[2]?.replace('>', '');
        if (id) return { id: id };
    }
    return { name: emojiData };
}


function getMsgEntrega() {
    const Entrega2 = configuracao.get(`Emojis_EntregAuto`);
    let msg_entrega = ``;
    if (Entrega2 !== null && Array.isArray(Entrega2)) {
        Entrega2.sort((a, b) => {
            const numA = parseInt(a.name.replace('ea', ''), 10);
            const numB = parseInt(b.name.replace('ea', ''), 10);
            return numA - numB;
        });
        Entrega2.forEach(element => {
            msg_entrega += `<:${element.name}:${element.id}>`;
        });
    }
    return msg_entrega;
}


const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const CODIGOS_DEFINITIVOS = [10003, 10008, 50001, 50013]; // canal/mensagem inexistente ou sem permissao: tentar de novo nao adianta
let repostando = false; // trava: impede duas repostagens ao mesmo tempo (era isso que gerava mensagens duplicadas/flood)

async function comTentativas(fn, tentativas = 3, espera = 1500) {
    let ultimo;
    for (let i = 0; i < tentativas; i++) {
        try { return await fn(); }
        catch (e) {
            ultimo = e;
            if (CODIGOS_DEFINITIVOS.includes(e?.code)) throw e;
            await sleep(espera * (i + 1));
        }
    }
    throw ultimo;
}

function logarErroRepost(client, produtoId, error) {
    console.error(`[Repostagem] Erro no produto ${produtoId}: ${error?.message}`);
    try {
        const systemLogsChannelId = configuracao.get(`ConfigChannels.systemlogs`);
        const systemLogsChannel = systemLogsChannelId ? client.channels.cache.get(systemLogsChannelId) : null;
        if (!systemLogsChannel) return;
        const errorEmbed = new EmbedBuilder()
            .setColor('#FF0000')
            .setTitle('Erro ao Repostar Produto')
            .setDescription(`Ocorreu um erro ao tentar repostar o produto.`)
            .addFields(
                { name: 'ID do Produto', value: String(produtoId), inline: true },
                { name: 'Tipo de Erro', value: error?.name || 'Desconhecido', inline: true },
                { name: 'Mensagem de Erro', value: String(error?.message || 'Sem mensagem').slice(0, 1000) }
            )
            .setFooter({ text: 'Sistema de Logs' })
            .setTimestamp();
        systemLogsChannel.send({ embeds: [errorEmbed] }).catch(() => {});
    } catch (e) {}
}

// Marca/desmarca a mensagem como "repostagem em andamento" no banco. Se o bot cair depois de apagar a antiga
// e antes de enviar a nova, o proximo ciclo sabe que precisa enviar a nova em vez de ignorar o produto.
function marcarPendente(produtoId, mesageid, valor) {
    try {
        const lista = produtos.get(`${produtoId}.mensagens`);
        if (!Array.isArray(lista)) return;
        const m = lista.find(x => x.mesageid === mesageid);
        if (!m) return;
        if (valor) m.repostPendente = true; else delete m.repostPendente;
        produtos.set(`${produtoId}.mensagens`, lista);
    } catch (e) {}
}

// Remove da lista do produto a mensagem cujo canal foi apagado (so essa entrada; o produto e o estoque ficam intactos)
function removerEntradaMorta(produtoId, mesageid) {
    try {
        const lista = produtos.get(`${produtoId}.mensagens`);
        if (!Array.isArray(lista)) return;
        const nova = lista.filter(m => m.mesageid !== mesageid);
        if (nova.length !== lista.length) produtos.set(`${produtoId}.mensagens`, nova);
    } catch (e) {}
}

function logarCanalRemovido(client, produtoId, channelId) {
    console.warn(`[Repostagem] Canal ${channelId} do produto ${produtoId} nao existe mais. Vinculo removido.`);
    try {
        const systemLogsChannelId = configuracao.get(`ConfigChannels.systemlogs`);
        const systemLogsChannel = systemLogsChannelId ? client.channels.cache.get(systemLogsChannelId) : null;
        if (!systemLogsChannel) return;
        const embed = new EmbedBuilder()
            .setColor('#FEE75C')
            .setTitle('Canal do Produto Não Existe Mais')
            .setDescription('O canal onde este produto estava postado foi apagado. O vínculo foi removido para não gerar mais erros. Para voltar a vender, publique o produto novamente em um canal existente.')
            .addFields(
                { name: 'ID do Produto', value: String(produtoId), inline: true },
                { name: 'Canal', value: String(channelId), inline: true }
            )
            .setFooter({ text: 'Sistema de Logs' })
            .setTimestamp();
        systemLogsChannel.send({ embeds: [embed] }).catch(() => {});
    } catch (e) {}
}

async function repostarUmaMensagem(client, produtoId, mensagem) {
    const produtoAtual = await produtos.get(produtoId);
    if (!produtoAtual) return;
    const entradaAtual = (produtoAtual.mensagens || []).find(m => m.mesageid === mensagem.mesageid);
    if (!entradaAtual) return; // outra rotina ja trocou/removeu essa mensagem

    let channel;
    try {
        channel = await client.channels.fetch(entradaAtual.channelid);
    } catch (e) {
        // 10003 = Unknown Channel: o canal onde esse produto estava postado foi apagado.
        // Nao ha o que repostar, entao remove o vinculo morto (senao o erro se repete a cada repostagem).
        if (e?.code === 10003) {
            removerEntradaMorta(produtoId, entradaAtual.mesageid);
            return { canalRemovido: entradaAtual.channelid };
        }
        throw e;
    }

    let antigaExiste = true;
    let oldMessage = null;
    try {
        oldMessage = await channel.messages.fetch(entradaAtual.mesageid);
    } catch (e) {
        if (e?.code === 10008) antigaExiste = false; else throw e;
    }

    // Mensagem antiga sumiu: so reposta se foi uma repostagem interrompida (apagou e nao chegou a enviar).
    // Se alguem apagou o produto de proposito, nao reposta de novo.
    if (!antigaExiste && !entradaAtual.repostPendente) return;

    if (antigaExiste) {
        marcarPendente(produtoId, entradaAtual.mesageid, true);
        try {
            await comTentativas(() => oldMessage.delete());
        } catch (e) {
            if (e?.code !== 10008) {
                // Nao conseguiu apagar: NAO envia outra (evita duplicar a mensagem no canal). Tenta no proximo ciclo.
                marcarPendente(produtoId, entradaAtual.mesageid, false);
                throw e;
            }
        }
    }

    const newMessage = await comTentativas(() => criarNovaMensagemV2(client, channel, produtoId, produtoAtual, entradaAtual));
    await atualizarMensagemNoBD(produtoId, entradaAtual, newMessage);
}

async function repostarProdutos(client) {
    if (repostando) {
        console.log('[Repostagem] Ja existe uma repostagem em andamento, ignorando este disparo.');
        return;
    }
    repostando = true;
    try {
        const todosProdutos = await produtos.all();

        for (const produtoData of todosProdutos) {
            const produtoId = produtoData.ID;
            const produtoInfo = produtoData.data;

            if (!produtoInfo || !Array.isArray(produtoInfo.mensagens)) continue;

            // copia dos ids para iterar (a lista do banco muda a cada repostagem)
            const mensagens = produtoInfo.mensagens.filter(m => m && m.channelid && m.mesageid).map(m => ({ ...m }));
            const vistos = new Set();

            for (const mensagem of mensagens) {
                if (vistos.has(mensagem.mesageid)) continue; // entrada duplicada no banco
                vistos.add(mensagem.mesageid);
                try {
                    const r = await repostarUmaMensagem(client, produtoId, mensagem);
                    if (r?.canalRemovido) logarCanalRemovido(client, produtoId, r.canalRemovido);
                } catch (error) {
                    logarErroRepost(client, produtoId, error);
                }
                await sleep(1200); // respiro entre mensagens para nao estourar o limite de requisicoes do Discord
            }
        }
    } catch (error) {
        console.error('Erro ao obter produtos do banco de dados:', error);
    } finally {
        repostando = false;
    }
}

async function criarNovaMensagemV2(client, channel, produtoId, produtoInfo, mensagemAntiga) {
    const itensContainer = await require("./ImagemSegura").limparItens(montarCorpoV2(produtoInfo, produtoId, {
        guildName: channel.guild?.name,
        btn: { style: mensagemAntiga.btn_style, label: mensagemAntiga.btn_text, emoji: mensagemAntiga.btn_emoji }
    }));

    const payload = res.main(...itensContainer).with({
        content: " ",
        components: []
    });
    try { require('./SenderMessagesOrUpdates').aplicarCorLayout(payload); } catch (_) {}

    const newMessage = await channel.send(ModoPublico.adaptar('produto', payload));
    return newMessage;
}

async function atualizarMensagemNoBD(produtoId, mensagemAntiga, novaMensagem) {
    try {
        // Le e grava so a lista de mensagens (nao o produto inteiro), para nao sobrescrever estoque/vendas que mudaram no meio tempo
        const lista = produtos.get(`${produtoId}.mensagens`);
        if (!Array.isArray(lista)) {
            console.log(`Nao foi possivel atualizar a mensagem para o produto ${produtoId}. Dados invalidos.`);
            return;
        }

        const { repostPendente, ...baseAntiga } = mensagemAntiga;
        const entradaNova = {
            ...baseAntiga,
            guildid: novaMensagem.guild.id,
            channelid: novaMensagem.channel.id,
            mesageid: novaMensagem.id
        };

        const idx = lista.findIndex(m => m.mesageid === mensagemAntiga.mesageid);
        if (idx >= 0) lista[idx] = entradaNova; else lista.push(entradaNova);

        await produtos.set(`${produtoId}.mensagens`, lista);
    } catch (error) {
        console.error(`Erro ao atualizar mensagem no banco de dados para o produto ${produtoId}:`, error);
    }
}

function agendarRepostagem(client) {
    const horaConfig = configuracao.get("Repostagem.Hora");
    const statusConfig = configuracao.get("Repostagem.Status");

    if (statusConfig === true) {
        const [hour, minute] = String(horaConfig || "00:01").split(":");
        const cronTime = `${minute} ${hour} * * *`;
        const timeZone = 'America/Sao_Paulo'; 

        if (cronJob) {
            cronJob.stop();
        }

        cronJob = cron.schedule(cronTime, () => {
            const chave = new Date().toISOString().slice(0, 16);
            if (ultimoDisparo === chave) return; // evita disparo duplicado no mesmo minuto
            ultimoDisparo = chave;
            repostarProdutos(client);
        }, {
            scheduled: true,
            timezone: timeZone 
        });
    } else {
        if (cronJob) {
            cronJob.stop();
            cronJob = null;
        }
    }
}

function pararRepostagem() {
    if (cronJob) {
        cronJob.stop();
        cronJob = null;
        console.log('Cron job interrompido.');
    }
}

async function iniciarRepostagem(client) {
    console.log('Iniciando teste de repostagem imediatamente.');
    await repostarProdutos(client);
}

module.exports = { agendarRepostagem, pararRepostagem, iniciarRepostagem };
