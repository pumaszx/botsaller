const { PermissionFlagsBits, EmbedBuilder, ApplicationCommandType, ActionRowBuilder, ButtonBuilder, AttachmentBuilder } = require("discord.js");
const { pedidos, pagamentos, carrinhos, configuracao, produtos, estatisticas, Emojis } = require("../../DataBaseJson/index.js");
const { getPermissions } = require("../../Functions/PermissionsCache.js");
const Discord = require("discord.js");
const mercadopago = require('mercadopago');
const fs = require('fs');
const axios = require('axios');
const https = require('https');


function crc16(data) {
    let crc = 0xFFFF;
    for (let i = 0; i < data.length; i++) {
        crc ^= data.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) {
            if ((crc & 0x8000) !== 0) crc = (crc << 1) ^ 0x1021;
            else crc <<= 1;
        }
    }
    return (crc & 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
}

module.exports = {
    name: "gerar_pix",
    description: "[💳|Admin] Use para gerar pagamentos",
    type: ApplicationCommandType.ChatInput,
    default_member_permissions: PermissionFlagsBits.Administrator,
    options: [
        {
            name: "price",
            description: `Valor do pagamento`,
            type: Discord.ApplicationCommandOptionType.Number,
            required: true,
        },
        {
            name: "description",
            description: `Descricao do pagamento`,
            type: Discord.ApplicationCommandOptionType.String,
            required: true,
        },
        {
            name: `user`,
            description: `Usuario que ira pagar`,
            type: Discord.ApplicationCommandOptionType.User,
            required: true,
        }
    ],

    run: async (client, interaction, message) => {

        const perm = await getPermissions(client.user.id)
        if (perm === null || !perm.includes(interaction.user.id)) {
            return interaction.reply({ content: `${Emojis.get(`negative`)} Faltam permissoes.`, ephemeral: true });
        }

        const price = interaction.options.getNumber('price');
        const description = interaction.options.getString('description');
        const user = interaction.options.getUser('user');

        if (isNaN(price)) return interaction.reply({ content: `${Emojis.get(`negative`)} O preco deve ser um numero.`, ephemeral: true });
        if (price < 1) return interaction.reply({ content: `${Emojis.get(`negative`)} O preco deve ser maior que 0.`, ephemeral: true });
        
        
        const goatStatus = !!(configuracao.get("pagamentos.GoatPaySystem") && configuracao.get("pagamentos.goatpaytoken"));
        const kavroStatus = !!(configuracao.get("pagamentos.KavroPaySystem") && configuracao.get("pagamentos.kavropaytoken"));
        const evoStatus = !!(configuracao.get("pagamentos.EvoPaySystem") && configuracao.get("pagamentos.evopaytoken"));
        const misticStatus = configuracao.get("pagamentos.MisticSystem") || false;
        const imapStatus = configuracao.get("pagamentos.imap.status") || false;
        const efiStatus = configuracao.get("pagamentos.sistema_efi") || false;
        const mpAPI = configuracao.get('pagamentos.MpAPI');
        const walletStatus = (() => {
            try { return require('../../Lib/OrynWallet').isEnabled() && configuracao.get('pagamentos.OrynWalletSystem') !== false; }
            catch (_) { return false; }
        })();

        if (!walletStatus && !goatStatus && !kavroStatus && !evoStatus && !misticStatus && !imapStatus && !efiStatus && !mpAPI) {
            return interaction.reply({ 
                content: `${Emojis.get(`negative`)} Nenhuma forma de pagamento automatica esta configurada!`, 
                ephemeral: true 
            });
        }

        await interaction.reply({ content: `${Emojis.get(`loading`)} Gerando pagamento...`, ephemeral: true });

        try {
            if (walletStatus) {
                await gerarOrynWallet(client, interaction, price, description, user);
            } else if (goatStatus) {
                await gerarGoatPay(client, interaction, price, description, user);
            } else if (kavroStatus) {
                await gerarKavroPay(client, interaction, price, description, user);
            } else if (evoStatus) {
                await gerarEvoPay(client, interaction, price, description, user);
            } else if (misticStatus) {
                await gerarMisticPay(client, interaction, price, description, user);
            } else if (imapStatus) {
                await gerarImap(client, interaction, price, description, user);
            } else if (efiStatus) {
                await gerarEfiBank(client, interaction, price, description, user);
            } else if (mpAPI) {
                await gerarMercadoPago(client, interaction, price, description, user);
            }
        } catch (error) {
            console.error('[GERAR_PIX] Erro:', error);
            interaction.editReply({ content: `${Emojis.get(`negative`) || '⚠️'} | Ocorreu um erro da nossa parte ao criar o pagamento. Acesse https://discord.gg/fluxpps e fale com a equipe.`, ephemeral: true });
        }
    }
}


async function gerarOrynWallet(client, interaction, price, description, user) {
    const OrynWallet = require('../../Lib/OrynWallet');
    const orderId = `GERADO_${interaction.channel.id}_${Date.now()}`;
    const baseCents = OrynWallet.reaisParaCentavos(price);
    const calc = await OrynWallet.somarTaxaAoValor(baseCents, {
        orderId,
        customerId: user.id,
        product: String(description || 'Pagamento avulso').slice(0, 200),
        quantity: 1,
    });
    if (!calc.ok) throw new Error('Não foi possível preparar o pagamento.');

    const created = await OrynWallet.criarPix({
        orderId,
        customerId: user.id,
        product: String(description || 'Pagamento avulso').slice(0, 200),
        variant: 'Pagamento avulso',
        quantity: 1,
        amountCents: calc.totalCents,
        guildId: interaction.guild.id,
    });
    if (!created.ok || !created.payment?.id || !created.payment?.copia_e_cola) {
        throw new Error('Não foi possível gerar o Pix.');
    }

    const pixCode = created.payment.copia_e_cola;
    let attachment = null;
    try {
        const QRCode = require('qrcode');
        const buffer = await QRCode.toBuffer(String(pixCode), { margin: 1, width: 400, errorCorrectionLevel: 'H' });
        attachment = new AttachmentBuilder(buffer, { name: 'open-wallet-pix.png' });
    } catch (e) {
        console.warn('[GERAR_PIX] QR indisponível; será enviado o código Pix.');
    }

    pagamentos.set(`${interaction.channel.id}`, {
        method: 'orynwallet', tipo: 'gerado', user: user.id, price,
        description, staff: interaction.user.id, data: Date.now(),
    });
    pagamentos.set(`${interaction.channel.id}.pagamentos`, {
        id: created.payment.id, cp: pixCode, method: 'orynwallet',
        data: Date.now(), generated: 'Command-Generate',
    });

    const expira = created.payment.expires_at
        ? Math.floor(Date.parse(created.payment.expires_at) / 1000)
        : Math.floor(Date.now() / 1000) + 600;
    const embed = criarEmbedPagamento(interaction, user, pixCode, 'Open Wallet');
    const valorFmt = (calc.totalCents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    embed.setDescription(`**${description}**\nValor: **R$ ${valorFmt}**\nExpira <t:${expira}:R>`);
    if (attachment) embed.setImage('attachment://open-wallet-pix.png');
    const row = criarBotoesPagamento();
    const payload = { embeds: [embed], components: [row] };
    if (attachment) payload.files = [attachment];
    await interaction.channel.send(payload).then(msg => {
        pagamentos.set(`${interaction.channel.id}.message`, { messageid: msg.id, channelid: msg.channel.id });
    });
    await interaction.editReply({ content: `${Emojis.get('checker') || '✅'} | Pix da Open Wallet criado com sucesso.`, ephemeral: true });
    verificarPagamentoGerado(client, interaction, created.payment.id, 'orynwallet', calc.totalCents / 100, description, user);
}

async function gerarMisticPay(client, interaction, price, description, user) {
    const clientId = configuracao.get('pagamentos.mistclientid');
    const clientSecret = configuracao.get('pagamentos.misticsecret');

    const response = await axios.post('https://api.misticpay.com/api/transactions/create', {
        amount: Number(price.toFixed(2)),
        payerName: user.username,
        payerDocument: '15084299872',
        transactionId: `GERADO_${Date.now()}_${user.id}`,
        description: description
    }, {
        headers: { 'ci': clientId, 'cs': clientSecret, 'Content-Type': 'application/json' }
    });

    const misticData = response.data.data;
    const pix_copia_cola = misticData.copyPaste;
    const txid = misticData.transactionId;
    const qrCodeBase64 = misticData.qrCodeBase64;

    const base64Data = qrCodeBase64.replace(/^data:image\/png;base64,/, "");
    const buffer = Buffer.from(base64Data, "base64");
    const attachment = new AttachmentBuilder(buffer, { name: "payment.png" });

    const embed = criarEmbedPagamento(interaction, user, pix_copia_cola, 'Mistic Pay');
    embed.setImage('attachment://payment.png');

    const row = criarBotoesPagamento();

    pagamentos.set(`${interaction.channel.id}`, { 
        method: 'misticpay', 
        tipo: 'gerado', 
        user: user.id, 
        price: price, 
        description: description, 
        staff: interaction.user.id, 
        data: Date.now() 
    });
    pagamentos.set(`${interaction.channel.id}.pagamentos`, { 
        id: txid, 
        cp: pix_copia_cola, 
        method: 'misticpay', 
        data: Date.now(), 
        generated: 'Command-Generate' 
    });

    await interaction.channel.send({ embeds: [embed], files: [attachment], components: [row] }).then(msg => {
        pagamentos.set(`${interaction.channel.id}.message`, { messageid: msg.id, channelid: msg.channel.id });
    });

    interaction.editReply({ content: `${Emojis.get(`checker`)} Pagamento gerado com sucesso via Mistic Pay!`, ephemeral: true });

    
    verificarPagamentoGerado(client, interaction, txid, 'misticpay', price, description, user);
}


async function gerarEvoPay(client, interaction, price, description, user) {
    const EvoPay = require('../../Functions/EvoPayAPI');

    const cob = await EvoPay.criarCobranca({
        amount: Number(price.toFixed(2)),
        payerName: user.username,
        externalReference: `GERADO_${interaction.channel.id}_${Date.now()}`
    });

    const pix_copia_cola = cob.qrCodeText;
    const txid = cob.id;
    if (!pix_copia_cola || !txid) throw new Error('A API nao retornou o codigo Pix (qrCodeText).');

    const buffer = await EvoPay.qrBuffer(cob);
    const attachment = buffer ? new AttachmentBuilder(buffer, { name: "payment.png" }) : null;

    const embed = criarEmbedPagamento(interaction, user, pix_copia_cola, 'EvoPay');
    if (attachment) embed.setImage('attachment://payment.png');

    const row = criarBotoesPagamento();

    pagamentos.set(`${interaction.channel.id}`, {
        method: 'evopay',
        tipo: 'gerado',
        user: user.id,
        price: price,
        description: description,
        staff: interaction.user.id,
        data: Date.now()
    });
    pagamentos.set(`${interaction.channel.id}.pagamentos`, {
        id: txid,
        cp: pix_copia_cola,
        method: 'evopay',
        data: Date.now(),
        generated: 'Command-Generate'
    });

    const payload = { embeds: [embed], components: [row] };
    if (attachment) payload.files = [attachment];
    await interaction.channel.send(payload).then(msg => {
        pagamentos.set(`${interaction.channel.id}.message`, { messageid: msg.id, channelid: msg.channel.id });
    });

    interaction.editReply({ content: `${Emojis.get(`checker`)} Pagamento gerado com sucesso via EvoPay!`, ephemeral: true });

    verificarPagamentoGerado(client, interaction, txid, 'evopay', price, description, user);
}


async function gerarKavroPay(client, interaction, price, description, user) {
    const KavroPay = require('../../Functions/KavroPayAPI');

    const cob = await KavroPay.criarCobranca({
        amount: Number(price.toFixed(2)),
        description: String(description || `Pagamento ${user.username}`).slice(0, 140),
        externalId: `GERADO_${interaction.channel.id}_${Date.now()}`,
        expiresInMinutes: 10
    });

    const pix_copia_cola = cob.pix_copy_paste;
    const txid = cob.id;
    if (!pix_copia_cola || !txid) throw new Error('A API nao retornou o codigo Pix (pix_copy_paste).');

    const buffer = await KavroPay.qrBuffer(cob);
    const attachment = buffer ? new AttachmentBuilder(buffer, { name: "payment.png" }) : null;

    const embed = criarEmbedPagamento(interaction, user, pix_copia_cola, 'KavroPay');
    if (attachment) embed.setImage('attachment://payment.png');

    const row = criarBotoesPagamento();

    pagamentos.set(`${interaction.channel.id}`, {
        method: 'kavropay',
        tipo: 'gerado',
        user: user.id,
        price: price,
        description: description,
        staff: interaction.user.id,
        data: Date.now()
    });
    pagamentos.set(`${interaction.channel.id}.pagamentos`, {
        id: txid,
        cp: pix_copia_cola,
        method: 'kavropay',
        data: Date.now(),
        generated: 'Command-Generate'
    });

    const payload = { embeds: [embed], components: [row] };
    if (attachment) payload.files = [attachment];
    await interaction.channel.send(payload).then(msg => {
        pagamentos.set(`${interaction.channel.id}.message`, { messageid: msg.id, channelid: msg.channel.id });
    });

    interaction.editReply({ content: `${Emojis.get(`checker`)} Pagamento gerado com sucesso via KavroPay!`, ephemeral: true });

    verificarPagamentoGerado(client, interaction, txid, 'kavropay', price, description, user);
}


async function gerarGoatPay(client, interaction, price, description, user) {
    const GoatPay = require('../../Functions/GoatPayAPI');

    const cob = await GoatPay.criarCobranca({
        amount: Number(price.toFixed(2)),
        description: String(description || `Pagamento ${user.username}`).slice(0, 140),
        externalReference: `GERADO_${interaction.channel.id}_${Date.now()}`,
        expirationSeconds: 600
    });

    const pix_copia_cola = cob.copyPaste;
    const txid = cob.id;
    if (!pix_copia_cola || !txid) throw new Error('A API nao retornou o codigo Pix (copyPaste).');

    const buffer = await GoatPay.qrBuffer(cob);
    const attachment = buffer ? new AttachmentBuilder(buffer, { name: "payment.png" }) : null;

    const embed = criarEmbedPagamento(interaction, user, pix_copia_cola, 'GoatPay');
    if (attachment) embed.setImage('attachment://payment.png');

    const row = criarBotoesPagamento();

    pagamentos.set(`${interaction.channel.id}`, {
        method: 'goatpay',
        tipo: 'gerado',
        user: user.id,
        price: price,
        description: description,
        staff: interaction.user.id,
        data: Date.now()
    });
    pagamentos.set(`${interaction.channel.id}.pagamentos`, {
        id: txid,
        cp: pix_copia_cola,
        method: 'goatpay',
        data: Date.now(),
        generated: 'Command-Generate'
    });

    const payload = { embeds: [embed], components: [row] };
    if (attachment) payload.files = [attachment];
    await interaction.channel.send(payload).then(msg => {
        pagamentos.set(`${interaction.channel.id}.message`, { messageid: msg.id, channelid: msg.channel.id });
    });

    interaction.editReply({ content: `${Emojis.get(`checker`)} Pagamento gerado com sucesso via GoatPay!`, ephemeral: true });

    verificarPagamentoGerado(client, interaction, txid, 'goatpay', price, description, user);
}


async function gerarImap(client, interaction, price, description, user) {
    const pixChave = configuracao.get(`pagamentos.imap.chavepiximap`);
    const v = price.toFixed(2).toString();
    const n = "PIX IMAP".toUpperCase();
    const p = ["000201", `26${(22 + pixChave.length).toString().padStart(2, `0`)}0014br.gov.bcb.pix01${pixChave.length.toString().padStart(2, `0`)}${pixChave}`, "52040000", "5303986", `54${v.length.toString().padStart(2, `0`)}${v}`, "5802BR", `59${n.length.toString().padStart(2, `0`)}${n}`, "6008BRASILIA", "62070503***"].join("");
    const pix_copia_cola = p + "6304" + crc16(p + "6304");

    const { qrGenerator } = require('../../Lib/QRCodeLib.js');
    const path = require('path');
    const qr = new qrGenerator({ imagePath: path.resolve(__dirname, '../../Lib/aaaaa.png') });
    const qrcode = await qr.generate(pix_copia_cola);

    const buffer = Buffer.from(qrcode.response, "base64");
    const attachment = new AttachmentBuilder(buffer, { name: "payment.png" });

    const txid = `IMAP_${Date.now()}`;
    const embed = criarEmbedPagamento(interaction, user, pix_copia_cola, 'IMAP');
    embed.setImage('attachment://payment.png');

    const row = criarBotoesPagamento();

    pagamentos.set(`${interaction.channel.id}`, { 
        method: 'imap', 
        tipo: 'gerado', 
        user: user.id, 
        price: price, 
        description: description, 
        staff: interaction.user.id, 
        data: Date.now() 
    });
    pagamentos.set(`${interaction.channel.id}.pagamentos`, { 
        id: txid, 
        cp: pix_copia_cola, 
        valor: price.toFixed(2),
        pagador: user.username,
        method: 'imap', 
        data: Date.now(), 
        generated: 'Command-Generate' 
    });

    await interaction.channel.send({ embeds: [embed], files: [attachment], components: [row] }).then(msg => {
        pagamentos.set(`${interaction.channel.id}.message`, { messageid: msg.id, channelid: msg.channel.id });
    });

    interaction.editReply({ content: `${Emojis.get(`checker`)} Pagamento gerado com sucesso via IMAP!`, ephemeral: true });
}


async function gerarEfiBank(client, interaction, price, description, user) {
    let certificado = fs.readFileSync(`./Lib/${configuracao.get("pagamentos.certificado")}.p12`);

    const httpsAgent = new https.Agent({ pfx: certificado, passphrase: "" });

    var data = JSON.stringify({ grant_type: "client_credentials" });
    var data_credentials = configuracao.get(`pagamentos.secret_id`) + ":" + configuracao.get(`pagamentos.secret_token`);
    var auth = Buffer.from(data_credentials).toString("base64");

    var config = {
        method: "POST",
        url: "https://pix.api.efipay.com.br/oauth/token",
        headers: { Authorization: "Basic " + auth, "Content-Type": "application/json" },
        httpsAgent: httpsAgent,
        data: data,
    };

    let access_token = await axios(config).then(res => res.data.access_token);

    var dataCob = JSON.stringify({
        "calendario": { "expiracao": 10 * 60 },
        "devedor": { "cpf": "12345678909", "nome": user.username },
        "valor": { "original": price.toFixed(2) },
        "chave": configuracao.get(`pagamentos.chavepix`),
        "solicitacaoPagador": description
    });

    var configCob = {
        method: "post",
        url: "https://pix.api.efipay.com.br/v2/cob",
        headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
        httpsAgent: httpsAgent,
        data: dataCob,
    };

    let response = await axios(configCob).then(res => res.data);

    const { qrGenerator } = require('../../Lib/QRCodeLib.js');
    const path = require('path');
    const qr = new qrGenerator({ imagePath: path.resolve(__dirname, '../../Lib/aaaaa.png') });
    const qrcode = await qr.generate(response.pixCopiaECola);

    const buffer = Buffer.from(qrcode.response, "base64");
    const attachment = new AttachmentBuilder(buffer, { name: "payment.png" });

    const embed = criarEmbedPagamento(interaction, user, response.pixCopiaECola, 'Efi Bank');
    embed.setImage('attachment://payment.png');

    const row = criarBotoesPagamento();

    pagamentos.set(`${interaction.channel.id}`, { 
        method: 'efibank', 
        tipo: 'gerado', 
        user: user.id, 
        price: price, 
        description: description, 
        staff: interaction.user.id, 
        data: Date.now() 
    });
    pagamentos.set(`${interaction.channel.id}.pagamentos`, { 
        id: response.txid, 
        cp: response.pixCopiaECola, 
        method: 'efibank', 
        data: Date.now(), 
        generated: 'Command-Generate' 
    });

    await interaction.channel.send({ embeds: [embed], files: [attachment], components: [row] }).then(msg => {
        pagamentos.set(`${interaction.channel.id}.message`, { messageid: msg.id, channelid: msg.channel.id });
    });

    interaction.editReply({ content: `${Emojis.get(`checker`)} Pagamento gerado com sucesso via Efi Bank!`, ephemeral: true });

    verificarPagamentoGerado(client, interaction, response.txid, 'efibank', price, description, user);
}


async function gerarMercadoPago(client, interaction, price, description, user) {
    var agora = new Date();
    agora.setMinutes(agora.getMinutes() + 10);
    agora.setMinutes(agora.getMinutes() - agora.getTimezoneOffset() + 240);
    agora.setHours(agora.getHours() - 5);
    var novaDataFormatada = agora.toISOString().replace('Z', '-04:00');

    var payment_data = {
        transaction_amount: Number(price),
        description: description,
        date_of_expiration: novaDataFormatada,
        payment_method_id: 'pix',
        payer: {
            email: `${user.id}@gmail.com`,
            first_name: user.username,
            last_name: user.id,
            identification: { type: 'CPF', number: '12345678909' },
            address: { zip_code: '86063190', street_name: 'Rua Jacomo Piccinin', street_number: '168', neighborhood: 'Pinheiros', city: 'Londrina', federal_unit: 'PR' }
        }
    };

    mercadopago.configurations.setAccessToken(configuracao.get('pagamentos.MpAPI'));
    const data = await mercadopago.payment.create(payment_data);

    const pix_copia_cola = data.body.point_of_interaction.transaction_data.qr_code;
    const txid = data.body.id;

    const { qrGenerator } = require('../../Lib/QRCodeLib.js');
    const path = require('path');
    const qr = new qrGenerator({ imagePath: path.resolve(__dirname, '../../Lib/aaaaa.png') });
    const qrcode = await qr.generate(pix_copia_cola);

    const buffer = Buffer.from(qrcode.response, "base64");
    const attachment = new AttachmentBuilder(buffer, { name: "payment.png" });

    const embed = criarEmbedPagamento(interaction, user, pix_copia_cola, 'Mercado Pago');
    embed.setImage('attachment://payment.png');

    const row = criarBotoesPagamento();

    pagamentos.set(`${interaction.channel.id}`, { 
        method: 'pix', 
        tipo: 'gerado', 
        user: user.id, 
        price: price, 
        description: description, 
        staff: interaction.user.id, 
        data: Date.now() 
    });
    pagamentos.set(`${interaction.channel.id}.pagamentos`, { 
        id: txid, 
        cp: pix_copia_cola, 
        method: 'pix', 
        data: Date.now(), 
        generated: 'Command-Generate' 
    });

    await interaction.channel.send({ embeds: [embed], files: [attachment], components: [row] }).then(msg => {
        pagamentos.set(`${interaction.channel.id}.message`, { messageid: msg.id, channelid: msg.channel.id });
    });

    interaction.editReply({ content: `${Emojis.get(`checker`)} Pagamento gerado com sucesso via Mercado Pago!`, ephemeral: true });

    verificarPagamentoGerado(client, interaction, txid, 'pix', price, description, user);
}


function criarEmbedPagamento(interaction, user, pixCode, gateway) {
    return new EmbedBuilder()
        .setColor(configuracao.get(`Cores.Principal`) || '#2b2d31')
        .setAuthor({ name: user.username, iconURL: user.displayAvatarURL({ dynamic: true }) })
        .setTitle(`${Emojis.get(`pix_stamp_emoji`)} Pagamento via PIX criado`)
        .addFields(
            { name: `${Emojis.get(`time_emoji`)} Expira em:`, value: `<t:${Math.floor(Date.now() / 1000) + 600}:R>` },
            { name: `${Emojis.get(`information_emoji`)} Copiar chave Pix`, value: `\`\`\`${pixCode}\`\`\`` }
        )
        .setFooter({ text: `${interaction.guild.name} • ${gateway}`, iconURL: interaction.guild.iconURL({ dynamic: true }) })
        .setTimestamp();
}

function criarBotoesPagamento() {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("codigocopiaecola_gerado")
            .setLabel('Copiar chave Pix')
            .setEmoji(Emojis.get(`checker`) || '')
            .setStyle(2)
    );
}


// Edita a mensagem do Pix (embed + QR + botao) para mostrar que foi paga.
// Se a mensagem original nao existir mais (apagada), manda uma unica mensagem de aprovacao como fallback.
async function atualizarMensagemPixPaga(channel, msgRef, { price, description, user, banco, txid }) {
    const valorFmt = Number(price).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const embed = new EmbedBuilder()
        .setColor(configuracao.get('Cores.Sucesso') || '#40fc04')
        .setAuthor({ name: user.username, iconURL: user.displayAvatarURL({ dynamic: true }) })
        .setTitle(`${Emojis.get('checker') || '✅'} Pagamento Aprovado!`)
        .setDescription(`Pagamento de **R$ ${valorFmt}** realizado por ${user} foi aprovado com sucesso!`)
        .addFields(
            { name: 'Descricao', value: `\`${description}\`` },
            { name: 'Banco', value: `\`${banco}\`` },
            { name: 'ID do pagamento', value: `\`${txid}\`` }
        )
        .setFooter({ text: channel.guild?.name || 'Pagamento', iconURL: channel.guild?.iconURL?.({ dynamic: true }) || undefined })
        .setTimestamp();

    try {
        const ch = msgRef?.channelid && msgRef.channelid !== channel.id
            ? await channel.client.channels.fetch(msgRef.channelid).catch(() => null)
            : channel;
        const msg = msgRef?.messageid && ch ? await ch.messages.fetch(msgRef.messageid).catch(() => null) : null;
        if (msg) {
            // components: [] tira o botao "Copiar chave Pix"; attachments: [] tira o QR Code antigo.
            await msg.edit({ content: '', embeds: [embed], components: [], attachments: [] });
            return;
        }
    } catch (e) {
        console.error('[GERAR_PIX] Nao consegui editar a mensagem do Pix, enviando aviso:', e.message);
    }
    await channel.send({ embeds: [embed] }).catch(() => {});
}

async function verificarPagamentoGerado(client, interaction, txid, method, price, description, user) {
    const channelId = interaction.channel.id;
    const guildId = interaction.guild.id;
    const guildName = interaction.guild.name;
    const guildIcon = interaction.guild.iconURL({ dynamic: true });
    
    let tentativas = 0;
    let verificacaoEmAndamento = false;
    const maxTentativas = 60;
    // Guarda a referencia da mensagem do Pix em memoria: o registro do pagamento pode ser limpo por outro verificador
    // antes deste confirmar, e sem a referencia a mensagem nao poderia ser editada.
    let msgRef = pagamentos.get(`${channelId}.message`) || null;

    const interval = setInterval(async () => {
        if (verificacaoEmAndamento) return;
        tentativas++;
        
        if (tentativas > maxTentativas) {
            clearInterval(interval);
            pagamentos.delete(channelId);
            return;
        }

        verificacaoEmAndamento = true;
        try {
            let aprovado = false;
            let banco = 'Pix';

            if (method === `pix`) {
                const res = await axios.get(`https://api.mercadopago.com/v1/payments/${txid}`, {
                    headers: { Authorization: `Bearer ${configuracao.get(`pagamentos.MpAPI`)}` },
                    timeout: 8000
                });
                if (res.data.status === 'approved') {
                    aprovado = true;
                    banco = res.data.point_of_interaction?.transaction_data?.bank_info?.payer?.long_name || 'Mercado Pago';
                }
            } else if (method === 'misticpay') {
                const clientId = configuracao.get('pagamentos.mistclientid');
                const clientSecret = configuracao.get('pagamentos.misticsecret');
                const res = await axios.post('https://api.misticpay.com/api/transactions/check', {
                    transactionId: txid
                }, {
                    headers: { 'ci': clientId, 'cs': clientSecret, 'Content-Type': 'application/json' },
                    timeout: 5000
                });
                if (res.data?.transaction?.transactionState === 'COMPLETO') {
                    aprovado = true;
                    banco = res.data?.transaction?.payerBank || 'Mistic Pay';
                }
            } else if (method === 'goatpay') {
                const GoatPay = require('../../Functions/GoatPayAPI');
                const tx = await GoatPay.consultarCobranca(txid, { timeout: 5000, maxRetries: 0 });
                if (GoatPay.isPaid(tx)) {
                    aprovado = true;
                    banco = 'GoatPay';
                }
            } else if (method === 'kavropay') {
                const KavroPay = require('../../Functions/KavroPayAPI');
                const tx = await KavroPay.consultarCobranca(txid, { timeout: 5000, maxRetries: 0 });
                if (KavroPay.isPaid(tx)) {
                    aprovado = true;
                    banco = 'KavroPay';
                }
            } else if (method === 'evopay') {
                const EvoPay = require('../../Functions/EvoPayAPI');
                const tx = await EvoPay.consultarCobranca(txid, { timeout: 5000, maxRetries: 0 });
                if (tx?.status === EvoPay.EvoStatus.COMPLETED) {
                    aprovado = true;
                    banco = 'EvoPay';
                }
            } else if (method === 'efibank') {
                let certificado = fs.readFileSync(`./Lib/${configuracao.get("pagamentos.certificado")}.p12`);
                const httpsAgent = new https.Agent({ pfx: certificado, passphrase: "" });
                
                var data_credentials = configuracao.get(`pagamentos.secret_id`) + ":" + configuracao.get(`pagamentos.secret_token`);
                var auth = Buffer.from(data_credentials).toString("base64");
                
                const tokenRes = await axios.post("https://pix.api.efipay.com.br/oauth/token", 
                    { grant_type: "client_credentials" },
                    { headers: { Authorization: "Basic " + auth, "Content-Type": "application/json" }, httpsAgent, timeout: 8000 }
                );
                
                const res = await axios.get(`https://pix.api.efipay.com.br/v2/cob/${txid}`, {
                    headers: { Authorization: `Bearer ${tokenRes.data.access_token}` },
                    httpsAgent,
                    timeout: 8000
                });
                
                if (res.data.status === 'CONCLUIDA') {
                    aprovado = true;
                    banco = `Efi Bank`;
                }
            } else if (method === 'orynwallet') {
                const OrynWallet = require('../../Lib/OrynWallet');
                const status = await OrynWallet.consultarPix(txid);
                if (status.ok && status.status === 'PAID') {
                    aprovado = true;
                    banco = 'Open Wallet';
                }
            }

            if (aprovado) {
                clearInterval(interval);
                msgRef = pagamentos.get(`${channelId}.message`) || msgRef;
                pagamentos.delete(channelId);

                const channel = await client.channels.fetch(channelId);

                // Atualiza a propria mensagem do Pix para "pago" (nao cria mensagem nova).
                await atualizarMensagemPixPaga(channel, msgRef, { price, description, user, banco, txid });

                
                const eventChannel = await client.channels.fetch(configuracao.get(`ConfigChannels.eventbuy`)).catch(() => null);
                if (eventChannel) {
                    const embedVenda = new EmbedBuilder()
                        .setColor(configuracao.get(`Cores.Sucesso`) || '#00FF00')
                        .setAuthor({ 
                            name: 'Pagamento Aprovado', 
                            iconURL: 'https://images-ext-1.discordapp.net/external/CjyTPdl-laCV1ZOHeYVVHvqcGAyZL70PEVz9MRkQEqI/%3Fsize%3D2048/https/cdn.discordapp.com/emojis/1249486723520397314.png?format=webp&quality=lossless' 
                        })
                        .setThumbnail(guildIcon)
                        .setDescription(`${Emojis.get(`neworder_emoji`)} O usuario ${user} realizou um pagamento no servidor`)
                        .addFields(
                            { name: '**Descricao**', value: `\`${description}\`` },
                            { name: '**Valor pago**', value: `\`R$ ${price.toFixed(2)}\`` },
                            { name: '**Gerado por**', value: `${interaction.user}` }
                        )
                        .setFooter({ text: guildName, iconURL: guildIcon })
                        .setTimestamp();

                    await eventChannel.send({ embeds: [embedVenda] });
                }

                
                try {
                    const embedDM = new EmbedBuilder()
                        .setColor(configuracao.get(`Cores.Sucesso`) || '#40fc04')
                        .setAuthor({ 
                            name: `Pagamento #${txid}`, 
                            iconURL: 'https://images-ext-1.discordapp.net/external/CjyTPdl-laCV1ZOHeYVVHvqcGAyZL70PEVz9MRkQEqI/%3Fsize%3D2048/https/cdn.discordapp.com/emojis/1249486723520397314.png?format=webp&quality=lossless' 
                        })
                        .setDescription(`Seu pagamento foi aprovado com sucesso!`)
                        .addFields(
                            { name: '**Descricao**', value: `\`${description}\`` },
                            { name: '**Valor**', value: `\`R$ ${price.toFixed(2)}\`` }
                        )
                        .setFooter({ text: guildName, iconURL: guildIcon })
                        .setTimestamp();

                    await user.send({ embeds: [embedDM] });
                } catch (e) {}
            }
        } catch (error) {
            // Falhas temporárias de API não devem derrubar o bot nem interromper a próxima verificação.
            console.error(`[Pagamento] Erro ao consultar ${method} (${txid}):`, error.message);
        } finally {
            verificacaoEmAndamento = false;
        }
    }, 10000); 
}
