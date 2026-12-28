const { EmbedBuilder, ActionRowBuilder, ButtonBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { configuracao, estatisticas } = require("../DataBaseJson");
const { JsonDatabase } = require("wio.db");
const { randomUUID: uuidv4 } = require("crypto");
const fs = require('fs');
const https = require('https');
const { creditarComissaoAfiliado } = require("./Afiliados");
const {
    PaymentStatus, CONFIG, LockManager, Limiter,
    httpRequest,
    recoverStuckPayments, recoverStuckOrders,
    isDelivered,
} = require("./PaymentsCore");
const emojis = require("../DataBaseJson/emojis.json");

const Emojis = { get: (name) => emojis[name] || "" };

const robuxConfig = new JsonDatabase({ databasePath: "./DataBaseJson/configuracaorobux.json" });
const carrinhosRobux = new JsonDatabase({ databasePath: "./DataBaseJson/carrinhosrobux.json" });
const pagamentosRobux = new JsonDatabase({ databasePath: "./DataBaseJson/pagamentosrobux.json" });
const pedidosRobux = new JsonDatabase({ databasePath: "./DataBaseJson/pedidosrobux.json" });

const verifyLock = new LockManager();
const verifyLimiter = new Limiter(CONFIG.MAX_CONCURRENT_VERIFY);
let _recovered = false;
let _efiCertCache = null;

function getEfiHttpsAgent() {
    if (_efiCertCache) return _efiCertCache;
    const cert = fs.readFileSync(`./Lib/${configuracao.get("pagamentos.certificado")}.p12`);
    _efiCertCache = new https.Agent({ pfx: cert, passphrase: "" });
    return _efiCertCache;
}

async function buscarLinkGamepass(userId, gamepassId, gamepassNameFallback) {
    try {
        const gamesRes = await fetch(`https://games.roblox.com/v2/users/${userId}/games?accessFilter=Public&limit=50`);
        const gamesData = await gamesRes.json();
        for (const game of (gamesData.data || [])) {
            const placeId = game.rootPlace?.id;
            if (!placeId) continue;
            try {
                const univRes = await fetch(`https://apis.roblox.com/universes/v1/places/${placeId}/universe`);
                const univData = await univRes.json();
                if (!univData.universeId) continue;
                const gpRes = await fetch(`https://apis.roblox.com/game-passes/v1/universes/${univData.universeId}/game-passes?passView=Full`);
                const gpData = await gpRes.json();
                const gps = gpData.gamePasses || gpData.data || [];
                const found = gps.find(gp => gp.id.toString() === gamepassId.toString());
                if (found) {
                    const safeName = (found.name || gamepassNameFallback || 'gamepass')
                        .replace(/[^a-zA-Z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'gamepass';
                    return `https://www.roblox.com/game-passes/${found.id}/${safeName}`;
                }
            } catch (e) {}
        }
    } catch (e) {}
    const safeName = (gamepassNameFallback || 'gamepass')
        .replace(/[^a-zA-Z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'gamepass';
    return `https://www.roblox.com/game-passes/${gamepassId}/${safeName}`;
}

async function VerificarPagamentoRobux(client) {
    if (!_recovered) {
        recoverStuckPayments(pagamentosRobux, 'pagamentosrobux');
        recoverStuckOrders(pedidosRobux, 'pedidosrobux');
        _recovered = true;
    }

    const all = pagamentosRobux.fetchAll();
    if (!all.length) return;

    const tasks = all.map(payment => verifyLimiter.run(() =>
        verifyLock.withLock(`robux:${payment.ID}`, 'verify-robux', async () => {
            const method = payment.data?.pagamento?.method;
            const paymentDate = payment.data?.pagamento?.data;
            const carrinho = payment.data?.carrinho;

            let threadChannel;
            try {
                threadChannel = await client.channels.fetch(payment.ID);

                const timeoutMs = (method === 'imap') ? CONFIG.PAYMENT_IMAP_TIMEOUT_MS : CONFIG.PAYMENT_TIMEOUT_MS;
                const timeLater = paymentDate + timeoutMs;

                if (Date.now() > timeLater) {
                    await threadChannel.delete().catch(() => {});
                    pagamentosRobux.delete(payment.ID);
                    carrinhosRobux.delete(payment.data.oderId);

                    try {
                        const canalLog = robuxConfig.get('config.canais.canceladas');
                        if (canalLog) {
                            const canal = await client.channels.fetch(canalLog).catch(() => null);
                            if (canal) {
                                const embedExp = new EmbedBuilder()
                                    .setColor(configuracao.get(`Cores.Erro`) || `#ff0000`)
                                    .setAuthor({ name: `Pagamento Expirado` })
                                    .setDescription(`${Emojis.get(`negative`) || ``} Usuario <@${payment.data.oderId}> deixou o pagamento expirar.`)
                                    .addFields({ name: `**Detalhes**`, value: `\`${carrinho.robuxFinal} Robux - ${carrinho.gamepassSelecionado?.name || `N/A`} | R$ ${carrinho.valorFinal}\`` })
                                    .setTimestamp();
                                if (carrinho.robloxUser?.avatar) embedExp.setThumbnail(carrinho.robloxUser.avatar);
                                await canal.send({ embeds: [embedExp] }).catch(() => {});
                            }
                        }
                    } catch (e) {}
                    return;
                }
            } catch (error) {
                pagamentosRobux.delete(payment.ID);
                carrinhosRobux.delete(payment.data.oderId);
                return;
            }

            if (method === 'mercadopago') {
                await verificarMercadoPago(client, payment, threadChannel);
            } else if (method === 'efibank') {
                await verificarEfiBank(client, payment, threadChannel);
            } else if (method === 'misticpay') {
                await verificarMisticPay(client, payment, threadChannel);
            } else if (method === 'evopay') {
                await verificarEvoPay(client, payment, threadChannel);
            } else if (method === 'kavropay') {
                await verificarKavroPay(client, payment, threadChannel);
            } else if (method === 'goatpay') {
                await verificarGoatPay(client, payment, threadChannel);
            }
        })
    ));

    await Promise.all(tasks);
}

async function verificarMercadoPago(client, payment, threadChannel) {
    try {
        const mpToken = configuracao.get('pagamentos.MpAPI');
        const res = await httpRequest({
            method: 'get',
            url: `https://api.mercadopago.com/v1/payments/${payment.data.pagamento.id}`,
            headers: { Authorization: `Bearer ${mpToken}` }
        }, { timeout: 10000, maxRetries: 3 });

        if (res?.data.status === 'approved') {
            await aprovarPagamentoRobux(client, payment, threadChannel, 'Mercado Pago');
        }
    } catch (error) {}
}

async function verificarEfiBank(client, payment, threadChannel) {
    try {
        const httpsAgent = getEfiHttpsAgent();

        const dataCreds = configuracao.get(`pagamentos.secret_id`) + ":" + configuracao.get(`pagamentos.secret_token`);
        const auth = Buffer.from(dataCreds).toString("base64");

        const tokenRes = await httpRequest({
            method: 'post',
            url: "https://pix.api.efipay.com.br/oauth/token",
            headers: { Authorization: "Basic " + auth, "Content-Type": "application/json" },
            httpsAgent,
            data: JSON.stringify({ grant_type: "client_credentials" })
        }, { timeout: 12000, maxRetries: 2 });

        const access_token = tokenRes.data.access_token;

        const res = await httpRequest({
            method: 'get',
            url: `https://pix.api.efipay.com.br/v2/cob/${payment.data.pagamento.id}`,
            headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
            httpsAgent
        }, { timeout: 10000, maxRetries: 2 });

        if (res.data.status === 'CONCLUIDA') {
            await aprovarPagamentoRobux(client, payment, threadChannel, 'EfiBank');
        }
    } catch (error) {}
}

async function verificarMisticPay(client, payment, threadChannel) {
    try {
        const clientId = configuracao.get('pagamentos.mistclientid');
        const clientSecret = configuracao.get('pagamentos.misticsecret');

        const res = await httpRequest({
            method: 'post',
            url: 'https://api.misticpay.com/api/transactions/check',
            data: { transactionId: payment.data.pagamento.id },
            headers: { 'ci': clientId, 'cs': clientSecret, 'Content-Type': 'application/json' }
        }, { timeout: 8000, maxRetries: 2 });

        if (res?.data?.transaction?.transactionState === 'COMPLETO') {
            await aprovarPagamentoRobux(client, payment, threadChannel, 'MisticPay');
        }
    } catch (error) {}
}

async function verificarEvoPay(client, payment, threadChannel) {
    try {
        const EvoPay = require('./EvoPayAPI');
        const tx = await EvoPay.consultarCobranca(payment.data.pagamento.id, { timeout: 8000, maxRetries: 2 });

        if (tx?.status === EvoPay.EvoStatus.COMPLETED) {
            await aprovarPagamentoRobux(client, payment, threadChannel, 'EvoPay');
        }
    } catch (error) {}
}

async function verificarKavroPay(client, payment, threadChannel) {
    try {
        const KavroPay = require('./KavroPayAPI');
        const tx = await KavroPay.consultarCobranca(payment.data.pagamento.id, { timeout: 8000, maxRetries: 2 });

        if (KavroPay.isPaid(tx)) {
            await aprovarPagamentoRobux(client, payment, threadChannel, 'KavroPay');
        }
    } catch (error) {}
}

async function verificarGoatPay(client, payment, threadChannel) {
    try {
        const GoatPay = require('./GoatPayAPI');
        const tx = await GoatPay.consultarCobranca(payment.data.pagamento.id, { timeout: 8000, maxRetries: 2 });

        if (GoatPay.isPaid(tx)) {
            await aprovarPagamentoRobux(client, payment, threadChannel, 'GoatPay');
        }
    } catch (error) {}
}

async function aprovarPagamentoRobux(client, payment, threadChannel, banco) {
    if (pedidosRobux.get(payment.ID)) {
        pagamentosRobux.delete(payment.ID);
        return;
    }

    const carrinho = payment.data.carrinho;
    const oderId = payment.data.oderId;

    pagamentosRobux.delete(payment.ID);

    pedidosRobux.set(payment.ID, {
        oderId: oderId,
        visao: payment.data.pagamento,
        carrinho: carrinho,
        banco: banco,
        aprovadoEm: Date.now(),
        status: PaymentStatus.PAID,
        deliverStatus: 'pending_delivery',
    });

    creditarComissaoAfiliado(client, oderId, Number(carrinho.valorFinal), threadChannel.guild?.id).catch(() => {});

    try {
        const messages = await threadChannel.messages.fetch({ limit: 100 });
        for (const msg of messages.values()) {
            await msg.delete().catch(() => {});
        }
    } catch (e) {}

    const perfilRobloxLink = `https://www.roblox.com/users/${carrinho.robloxUser?.id}/profile`;
    let gamepassLink = carrinho.gamepassSelecionado?.url || null;
    if (!gamepassLink && carrinho.gamepassSelecionado?.id && carrinho.robloxUser?.id) {
        gamepassLink = await buscarLinkGamepass(
            carrinho.robloxUser.id,
            carrinho.gamepassSelecionado.id,
            carrinho.gamepassSelecionado.name
        );
    }
    if (!gamepassLink) {
        const safeName = (carrinho.gamepassSelecionado?.name || 'gamepass')
            .replace(/[^a-zA-Z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'gamepass';
        gamepassLink = `https://www.roblox.com/game-passes/${carrinho.gamepassSelecionado?.id}/${safeName}`;
    }

    const embedAprovado = new EmbedBuilder()
        .setColor(configuracao.get(`Cores.Sucesso`) || `#2ecc71`)
        .setAuthor({ name: `Pedido Aprovado`, iconURL: `https://images-ext-1.discordapp.net/external/CjyTPdl-laCV1ZOHeYVVHvqcGAyZL70PEVz9MRkQEqI/%3Fsize%3D2048/https/cdn.discordapp.com/emojis/1249486723520397314.png?format=webp&quality=lossless` })
        .setDescription(`${Emojis.get(`completedcart_emoji`) || Emojis.get('checker') || ``} O pagamento foi confirmado com sucesso!\n\nAgora e necessario **comprar o GamePass** do cliente para entregar os Robux.`)
        .addFields({ name: `**Detalhes**`, value: `\`${carrinho.robuxFinal} Robux - ${carrinho.gamepassSelecionado?.name || `N/A`} | R$ ${carrinho.valorFinal}\`` })
        .addFields(
            { name: `${Emojis.get('user') || ''} Cliente Discord`, value: `<@${oderId}>`, inline: true },
            { name: `${Emojis.get('controller') || ''} Cliente Roblox`, value: `\`${carrinho.robloxUser?.name || 'N/A'}\``, inline: true },
            { name: `${Emojis.get('bank') || ''} Metodo`, value: `\`Pix - ${banco}\``, inline: true }
        )
        .setFooter({ text: 'Clique nos botoes abaixo para acessar o perfil e o GamePass' })
        .setTimestamp();

    if (carrinho.robloxUser?.avatar) embedAprovado.setThumbnail(carrinho.robloxUser.avatar);

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("perfil")).setLabel('Perfil do Usuario').setURL(perfilRobloxLink).setStyle(5),
        new ButtonBuilder().setEmoji(eAuto("robux")).setLabel('GamePass').setURL(gamepassLink).setStyle(5),
        new ButtonBuilder().setEmoji(eAuto("concluido")).setCustomId(`robux_entrega_concluida_${payment.ID}`).setLabel('Entrega Concluida').setStyle(2)
    );

    await threadChannel.send({
        content: `<@${oderId}>`,
        embeds: [embedAprovado],
        components: [row]
    });

    try { await threadChannel.setName(`✅・${carrinho.robloxUser?.name || 'user'}・robux`); } catch (e) {}

    try {
        const user = await client.users.fetch(oderId);
        const embedDM = new EmbedBuilder()
            .setColor(configuracao.get(`Cores.Sucesso`) || `#2ecc71`)
            .setAuthor({ name: `Pedido Aprovado` })
            .setDescription(`${Emojis.get(`completedcart_emoji`) || Emojis.get('checker') || ``} Seu pagamento de **R$ ${carrinho.valorFinal}** foi aprovado!\n\nAguarde a entrega dos seus **${carrinho.robuxFinal} Robux**.`)
            .addFields(
                { name: `**Detalhes**`, value: `\`${carrinho.robuxFinal} Robux - ${carrinho.gamepassSelecionado?.name || `N/A`} | R$ ${carrinho.valorFinal}\`` },
                { name: `**Forma de Pagamento**`, value: `\`Pix - ${banco}\`` }
            )
            .setTimestamp();
        await user.send({ embeds: [embedDM] }).catch(() => {});
    } catch (e) {}

    try {
        const canalLog = robuxConfig.get('config.canais.iniciadas');
        if (canalLog) {
            const canal = await client.channels.fetch(canalLog).catch(() => null);
            if (canal) {
                const embedLog = new EmbedBuilder()
                    .setColor(configuracao.get(`Cores.Processamento`) || `#f1c40f`)
                    .setAuthor({ name: `Pedido Aprovado - Aguardando Entrega` })
                    .setDescription(`${Emojis.get(`completedcart_emoji`) || Emojis.get('checker') || ``} Usuario <@${oderId}> teve o pagamento aprovado e esta aguardando entrega.`)
                    .addFields(
                        { name: `**Detalhes**`, value: `\`${carrinho.robuxFinal} Robux - ${carrinho.gamepassSelecionado?.name || `N/A`} | R$ ${carrinho.valorFinal}\`` },
                        { name: `**ID do Pedido**`, value: `\`${payment.ID}\`` },
                        { name: `**Forma de pagamento**`, value: `\`Pix - ${banco}\`` }
                    )
                    .setFooter({ text: threadChannel.guild?.name || 'Servidor' })
                    .setTimestamp();
                if (carrinho.robloxUser?.avatar) embedLog.setThumbnail(carrinho.robloxUser.avatar);
                await canal.send({ embeds: [embedLog] }).catch(() => {});
            }
        }
    } catch (e) {}
}

async function confirmarEntregaRobux(interaction, pedidoId, client) {
    if (!interaction.member.permissions.has(`Administrator`)) {
        return interaction.reply({
            content: `${Emojis.get(`negative`) || ``} | Apenas **administradores** podem confirmar a entrega!`,
            ephemeral: true
        });
    }

    const pedido = pedidosRobux.get(pedidoId);

    if (!pedido) {
        return interaction.reply({
            content: `${Emojis.get(`negative`) || ''} | Pedido nao encontrado!`,
            ephemeral: true
        });
    }

    const pedidoData = pedido.data !== undefined ? pedido.data : pedido;
    if (isDelivered(pedidoData)) {
        return interaction.reply({
            content: `${Emojis.get('checker') || ''} | Essa entrega ja foi confirmada anteriormente.`,
            ephemeral: true
        });
    }

    const carrinho = pedidoData.carrinho;
    const guild = interaction.guild;

    pedidoData.entregue = true;
    pedidoData.entregueEm = Date.now();
    pedidoData.entreguePor = interaction.user.id;
    pedidoData.deliverStatus = 'delivered';
    pedidoData.deliveredAt = Date.now();
    pedidosRobux.set(pedidoId, pedido.data !== undefined ? pedido : pedidoData);

    carrinhosRobux.delete(pedidoData.oderId);

    const embedFinal = new EmbedBuilder()
        .setColor(configuracao.get(`Cores.Sucesso`) || `#2ecc71`)
        .setAuthor({ name: `Pedido #${pedidoId}` })
        .setDescription(`${Emojis.get(`completedcart_emoji`) || Emojis.get('giveaway') || ``} Os Robux foram entregues com sucesso!\n\nEste canal sera deletado em **10 segundos**.`)
        .addFields({ name: `**Detalhes**`, value: `\`${carrinho.robuxFinal} Robux - ${carrinho.gamepassSelecionado?.name || `N/A`} | R$ ${carrinho.valorFinal}\`` })
        .setFooter({ text: guild.name, iconURL: guild.iconURL({ dynamic: true }) })
        .setTimestamp();

    await interaction.update({ embeds: [embedFinal], components: [] });

    try {
        const user = await client.users.fetch(pedidoData.oderId);
        const embedDM = new EmbedBuilder()
            .setColor(configuracao.get(`Cores.Sucesso`) || `#2ecc71`)
            .setAuthor({ name: `Pedido #${pedidoId}` })
            .setDescription(`${Emojis.get(`completedcart_emoji`) || Emojis.get('giveaway') || ``} Seus **${carrinho.robuxFinal} Robux** foram entregues com sucesso!\n\nObrigado por comprar conosco!`)
            .addFields({ name: `**Detalhes**`, value: `\`${carrinho.robuxFinal} Robux - ${carrinho.gamepassSelecionado?.name || `N/A`} | R$ ${carrinho.valorFinal}\`` })
            .setFooter({ text: guild.name, iconURL: guild.iconURL({ dynamic: true }) })
            .setTimestamp();
        await user.send({ embeds: [embedDM] }).catch(() => {});
    } catch (e) {}

    try {
        const canalAprovadas = robuxConfig.get('config.canais.aprovadas');
        if (canalAprovadas) {
            const canal = await client.channels.fetch(canalAprovadas).catch(() => null);
            if (canal) {
                const embedLog = new EmbedBuilder()
                    .setColor(configuracao.get(`Cores.Sucesso`) || `#2ecc71`)
                    .setAuthor({ name: `Pedido #${pedidoId}` })
                    .setDescription(`${Emojis.get(`completedcart_emoji`) || Emojis.get('checker') || ``} Usuario <@${pedidoData.oderId}> teve seu pedido de Robux entregue.`)
                    .addFields(
                        { name: `**Detalhes**`, value: `\`${carrinho.robuxFinal} Robux - ${carrinho.gamepassSelecionado?.name || `N/A`} | R$ ${carrinho.valorFinal}\`` },
                        { name: `**Roblox**`, value: `\`${carrinho.robloxUser?.name || `N/A`}\``, inline: true },
                        { name: `**Entregue por**`, value: `<@${interaction.user.id}>`, inline: true }
                    )
                    .setFooter({ text: guild.name, iconURL: guild.iconURL({ dynamic: true }) })
                    .setTimestamp();
                if (carrinho.robloxUser?.avatar) embedLog.setThumbnail(carrinho.robloxUser.avatar);
                await canal.send({ embeds: [embedLog] }).catch(() => {});
            }
        }
    } catch (e) {}

    try {
        const valorNum = parseFloat(carrinho.valorFinal) || 0;
        const qtdRobux = carrinho.robuxFinal || 0;
        estatisticas.set(uuidv4(), {
            produto: `Robux - ${qtdRobux}R$`,
            campo: carrinho.tipoTaxa || 'robux',
            quantidade: qtdRobux,
            valor: valorNum,
            data: Date.now(),
            guild: guild.id,
            userid: pedidoData.oderId
        });
        const { CheckPosition } = require("./PosicoesFunction");
        CheckPosition(client).catch(() => {});
    } catch (e) {}

    // Envia a venda para a Dashboard (fila em disco + reenvio; a Dashboard ignora pedido repetido).
    try {
        require("../Lib/DashboardSales").reportSale({
            client,
            orderId: pedidoId,
            customerId: pedidoData.oderId,
            product: `Robux - ${carrinho.robuxFinal || 0} Robux`,
            variant: carrinho.tipoTaxa || 'robux',
            value: parseFloat(carrinho.valorFinal) || 0,
            quantity: 1,
            metadata: {
                kind: 'robux',
                robux: carrinho.robuxFinal || 0,
                gamepass: carrinho.gamepassSelecionado?.name || null,
                guild_id: guild.id,
            },
        });
    } catch (e) {}

    setTimeout(async () => {
        try { await interaction.channel.delete(); } catch (e) {}
    }, 10000);
}

module.exports = {
    VerificarPagamentoRobux,
    aprovarPagamentoRobux,
    confirmarEntregaRobux,
    pedidosRobux
};