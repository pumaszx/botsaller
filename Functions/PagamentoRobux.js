const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, AttachmentBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js")
const { eAuto } = require("./EmojiAuto");
const { configuracao } = require("../DataBaseJson")
const { JsonDatabase } = require("wio.db");
const mercadopago = require("mercadopago");
const axios = require("axios");
const emojis = require("../DataBaseJson/emojis.json");

const Emojis = {
    get: (name) => emojis[name] || ""
};

const robuxConfig = new JsonDatabase({
    databasePath: "./DataBaseJson/configuracaorobux.json"
});

const carrinhosRobux = new JsonDatabase({
    databasePath: "./DataBaseJson/carrinhosrobux.json"
});

const pagamentosRobux = new JsonDatabase({
    databasePath: "./DataBaseJson/pagamentosrobux.json"
});
const { res: _res } = require(`../res`);

// A mensagem do carrinho de Robux e enviada em Components V2 (flag IS_COMPONENTS_V2),
// e essa flag NAO pode ser removida numa edicao. Por isso todo editReply/edit nela tem
// que continuar em V2 (res.main), nunca `content`/`embeds` puros (Discord da erro 50035).
function _v2Texto(texto) {
    return _res.main({ type: 10, content: texto }).with({ components: [], allowedMentions: { parse: [] } });
}

function _v2Pix(texto, userCard, copiarId, attachment) {
    return _res.main(
        userCard,
        { type: 14 },
        { type: 12, items: [{ media: { url: 'attachment://payment.png' }, spoiler: false }] },
        { type: 14 },
        { type: 10, content: texto }
    ).with({
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setEmoji(eAuto("copiar")).setCustomId(copiarId).setLabel('Copiar chave Pix').setStyle(2),
            new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId('robux_cancelar_compra').setLabel('Cancelar').setStyle(2)
        )],
        files: [attachment],
        allowedMentions: { parse: [] }
    });
}


async function gerarPagamentoRobuxMP(interaction, client) {
    await interaction.deferUpdate();

    const carrinho = carrinhosRobux.get(`${interaction.user.id}`);
    if (!carrinho) {
        return interaction.followUp({ 
            content: `${Emojis.get(`negative`) || ``} | Carrinho nao encontrado!`, 
            ephemeral: true 
        });
    }

    
    await interaction.editReply(_v2Texto(`${Emojis.get('loading') || '⏳'} | Estamos preparando seu pagamento Pix. Aguarde um instante...`));

    try {
        const valor = parseFloat(carrinho.valorFinal);
        const mpAccessToken = configuracao.get('pagamentos.MpAPI');

        if (!mpAccessToken) {
            throw new Error('Token do Mercado Pago nao configurado');
        }

        mercadopago.configurations.setAccessToken(mpAccessToken);

        
        var agora = new Date();
        agora.setMinutes(agora.getMinutes() + 10);
        agora.setMinutes(agora.getMinutes() - agora.getTimezoneOffset() + 240);
        agora.setHours(agora.getHours() - 5);
        var novaDataFormatada = agora.toISOString().replace('Z', '-04:00');

        const payment_data = {
            transaction_amount: Number(valor),
            description: `Robux - ${carrinho.robuxFinal}R$ - ${interaction.user.username}`,
            date_of_expiration: novaDataFormatada,
            payment_method_id: 'pix',
            payer: {
                email: `${interaction.user.id}@discord-user.com`,
                first_name: interaction.user.username,
                last_name: 'Discord',
                identification: {
                    type: 'CPF',
                    number: '12345678909'
                }
            }
        };

        const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Timeout: requisicao excedeu 20 segundos')), 20000)
        );

        const data = await Promise.race([
            mercadopago.payment.create(payment_data),
            timeoutPromise
        ]);

        const txid = data.body.id;
        const pix_copia_cola = data.body.point_of_interaction.transaction_data.qr_code;

        
        const { qrGenerator } = require('../Lib/QRCodeLib');
        const qr = new qrGenerator({ imagePath: './Lib/aaaaa.png' });
        const qrcode = await qr.generate(pix_copia_cola);

        const buffer = Buffer.from(qrcode.response, "base64");
        const attachment = new AttachmentBuilder(buffer, { name: "payment.png" });

        
        carrinho.pagamento = {
            id: txid,
            pixCopiaCola: pix_copia_cola,
            method: 'mercadopago',
            valor: valor,
            criadoEm: Date.now()
        };
        carrinho.status = 'aguardando_pagamento';
        carrinhosRobux.set(`${interaction.user.id}`, carrinho);

        
        pagamentosRobux.set(`${interaction.channel.id}`, {
            oderId: interaction.user.id,
            pagamento: {
                id: txid,
                method: `mercadopago`,
                data: Date.now()
            },
            carrinho: carrinho
        });

        
        const _mpAv = carrinho.robloxUser.avatar;
        const _mpUC = _mpAv ? { type: 9, components: [{ type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\` — ID: \`${carrinho.robloxUser.id}\`)` }], accessory: { type: 11, media: { url: _mpAv }, spoiler: false } } : { type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\` — ID: \`${carrinho.robloxUser.id}\`)` };
        await interaction.editReply(_v2Pix(`${Emojis.get('pix_stamp_emoji') || '💠'} | **Pagamento Pix criado**\n\n${Emojis.get('dinheiro') || '💰'} | Valor: **R$ ${Number(valor).toFixed(2)}**\n${Emojis.get('controller') || '🎮'} | Robux: **${carrinho.robuxFinal}**\n${Emojis.get('relogio') || '⏳'} | Expira em: <t:${Math.floor(Date.now() / 1000) + 600}:R>\n\n${Emojis.get('information_emoji') || '📋'} | Use o QR Code ou toque em **Copiar chave Pix**.\nO pagamento será confirmado automaticamente.`, _mpUC, 'robux_copiar_pix', attachment));

        await enviarLogPagamentoRobux(interaction.guild, 'iniciadas', {
            usuario: interaction.user,
            carrinho: carrinho,
            txid: txid,
            acao: 'Pagamento Gerado'
        }, client);

    } catch (error) {
        console.error(`[Robux Pagamento] Erro:`, error);
        await interaction.editReply(_v2Texto(`${Emojis.get('negative') || '⚠️'} | Ocorreu um erro da nossa parte ao criar o pagamento. Acesse https://discord.gg/fluxpps e fale com a equipe.`)).catch(() => {});
    }
}



async function gerarPagamentoRobuxEfi(interaction, client) {
    await interaction.deferUpdate();

    const carrinho = carrinhosRobux.get(`${interaction.user.id}`);
    if (!carrinho) {
        return interaction.followUp({ 
            content: `${Emojis.get(`negative`) || ``} | Carrinho nao encontrado!`, 
            ephemeral: true 
        });
    }

    await interaction.editReply(_v2Texto(`${Emojis.get('loading') || '⏳'} | Estamos preparando seu pagamento Pix. Aguarde um instante...`));

    try {
        const valor = parseFloat(carrinho.valorFinal);
        const fs = require('fs');
        const https = require('https');

        let certificado = fs.readFileSync(`./Lib/${configuracao.get("pagamentos.certificado")}.p12`);

        const httpsAgent = new https.Agent({
            pfx: certificado,
            passphrase: "",
        });

        var data = JSON.stringify({ grant_type: "client_credentials" });
        var data_credentials = configuracao.get(`pagamentos.secret_id`) + ":" + configuracao.get(`pagamentos.secret_token`);
        var auth = Buffer.from(data_credentials).toString("base64");

        var config = {
            method: "POST",
            url: "https://pix.api.efipay.com.br/oauth/token",
            headers: {
                Authorization: "Basic " + auth,
                "Content-Type": "application/json",
            },
            httpsAgent: httpsAgent,
            data: data,
        };

        let access_token = await axios(config).then(function (response) {
            return response.data.access_token;
        });

        var pixData = JSON.stringify({
            "calendario": { "expiracao": 10 * 60 },
            "devedor": {
                "cpf": "12345678909",
                "nome": interaction.user.username,
            },
            "valor": { "original": valor.toFixed(2) },
            "chave": configuracao.get(`pagamentos.chavepix`),
            "solicitacaoPagador": `Robux - ${carrinho.robuxFinal}R$`
        });

        var configPix = {
            method: "post",
            url: "https://pix.api.efipay.com.br/v2/cob",
            headers: {
                Authorization: `Bearer ${access_token}`,
                "Content-Type": "application/json"
            },
            httpsAgent: httpsAgent,
            data: pixData,
        };

        let response = await axios(configPix).then(function (response) {
            return response.data;
        });

        const txid = response.txid;
        const pix_copia_cola = response.pixCopiaECola;

        
        const { qrGenerator } = require('../Lib/QRCodeLib');
        const qr = new qrGenerator({ imagePath: './Lib/aaaaa.png' });
        const qrcode = await qr.generate(pix_copia_cola);

        const buffer = Buffer.from(qrcode.response, "base64");
        const attachment = new AttachmentBuilder(buffer, { name: "payment.png" });

        
        carrinho.pagamento = {
            id: txid,
            pixCopiaCola: pix_copia_cola,
            method: 'efibank',
            valor: valor,
            criadoEm: Date.now()
        };
        carrinho.status = 'aguardando_pagamento';
        carrinhosRobux.set(`${interaction.user.id}`, carrinho);

        
        pagamentosRobux.set(`${interaction.channel.id}`, {
            oderId: interaction.user.id,
            pagamento: {
                id: txid,
                method: `efibank`,
                data: Date.now()
            },
            carrinho: carrinho
        });

        
        const _efiAv = carrinho.robloxUser.avatar;
        const _efiUC = _efiAv ? { type: 9, components: [{ type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\` — ID: \`${carrinho.robloxUser.id}\`)` }], accessory: { type: 11, media: { url: _efiAv }, spoiler: false } } : { type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\`)` };
        await interaction.editReply(_v2Pix(`${Emojis.get('pix_stamp_emoji') || '💠'} | **Pagamento Pix criado**\n\n${Emojis.get('dinheiro') || '💰'} | Valor: **R$ ${Number(valor).toFixed(2)}**\n${Emojis.get('controller') || '🎮'} | Robux: **${carrinho.robuxFinal}**\n${Emojis.get('relogio') || '⏳'} | Expira em: <t:${Math.floor(Date.now() / 1000) + 600}:R>\n\n${Emojis.get('information_emoji') || '📋'} | Use o QR Code ou toque em **Copiar chave Pix**.\nO pagamento será confirmado automaticamente.`, _efiUC, 'robux_copiar_pix', attachment));

        await enviarLogPagamentoRobux(interaction.guild, 'iniciadas', {
            usuario: interaction.user,
            carrinho: carrinho,
            txid: txid,
            acao: 'Pagamento Gerado'
        }, client);

    } catch (error) {
        console.error(`[Robux Pagamento EFI] Erro:`, error);
        await interaction.editReply(_v2Texto(`${Emojis.get('negative') || '⚠️'} | Ocorreu um erro da nossa parte ao criar o pagamento. Acesse https://discord.gg/fluxpps e fale com a equipe.`)).catch(() => {});
    }
}



async function gerarPagamentoRobuxMistic(interaction, client) {
    await interaction.deferUpdate();

    const carrinho = carrinhosRobux.get(`${interaction.user.id}`);
    if (!carrinho) {
        return interaction.followUp({ 
            content: `${Emojis.get(`negative`) || ``} | Carrinho nao encontrado!`, 
            ephemeral: true 
        });
    }

    await interaction.editReply(_v2Texto(`${Emojis.get('loading') || '⏳'} | Estamos preparando seu pagamento Pix. Aguarde um instante...`));

    try {
        const valor = parseFloat(carrinho.valorFinal);
        const clientId = configuracao.get('pagamentos.mistclientid');
        const clientSecret = configuracao.get('pagamentos.misticsecret');

        const response = await axios.post('https://api.misticpay.com/api/transactions/create', {
            amount: Number(valor.toFixed(2)),
            payerName: interaction.user.username,
            payerDocument: '12345678909',
            transactionId: `ROBUX_${Date.now()}_${interaction.user.id}`,
            description: `Robux - ${carrinho.robuxFinal}R$`
        }, {
            headers: { 
                'ci': clientId,
                'cs': clientSecret,
                'Content-Type': 'application/json'
            }
        });

        const misticData = response.data.data;
        const pix_copia_cola = misticData.copyPaste;
        const txid = misticData.transactionId;
        const qrCodeBase64 = misticData.qrCodeBase64;

        if (!pix_copia_cola) throw new Error("API nao retornou o codigo PIX");

        const base64Data = qrCodeBase64.replace(/^data:image\/png;base64,/, "");
        const buffer = Buffer.from(base64Data, "base64");
        const attachment = new AttachmentBuilder(buffer, { name: "payment.png" });

        
        carrinho.pagamento = {
            id: txid,
            pixCopiaCola: pix_copia_cola,
            method: 'misticpay',
            valor: valor,
            criadoEm: Date.now()
        };
        carrinho.status = 'aguardando_pagamento';
        carrinhosRobux.set(`${interaction.user.id}`, carrinho);

        
        pagamentosRobux.set(`${interaction.channel.id}`, {
            oderId: interaction.user.id,
            pagamento: {
                id: txid,
                method: `misticpay`,
                data: Date.now()
            },
            carrinho: carrinho
        });

        
        const _mAv = carrinho.robloxUser.avatar;
        const _mUC = _mAv ? { type: 9, components: [{ type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\` — ID: \`${carrinho.robloxUser.id}\`)` }], accessory: { type: 11, media: { url: _mAv }, spoiler: false } } : { type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\`)` };
        await interaction.editReply(_v2Pix(`${Emojis.get('pix_stamp_emoji') || '💠'} | **Pagamento Pix criado**\n\n${Emojis.get('dinheiro') || '💰'} | Valor: **R$ ${Number(valor).toFixed(2)}**\n${Emojis.get('controller') || '🎮'} | Robux: **${carrinho.robuxFinal}**\n${Emojis.get('relogio') || '⏳'} | Expira em: <t:${Math.floor(Date.now() / 1000) + 600}:R>\n\n${Emojis.get('information_emoji') || '📋'} | Use o QR Code ou toque em **Copiar chave Pix**.\nO pagamento será confirmado automaticamente.`, _mUC, 'robux_copiar_pix', attachment));

        await enviarLogPagamentoRobux(interaction.guild, 'iniciadas', {
            usuario: interaction.user,
            carrinho: carrinho,
            txid: txid,
            acao: 'Pagamento Gerado'
        }, client);

    } catch (error) {
        console.error(`[Robux Pagamento Mistic] Erro:`, error);
        await interaction.editReply(_v2Texto(`${Emojis.get('negative') || '⚠️'} | Ocorreu um erro da nossa parte ao criar o pagamento. Acesse https://discord.gg/fluxpps e fale com a equipe.`)).catch(() => {});
    }
}


async function gerarPagamentoRobuxEvoPay(interaction, client) {
    await interaction.deferUpdate();

    const EvoPay = require('./EvoPayAPI');
    const carrinho = carrinhosRobux.get(`${interaction.user.id}`);
    if (!carrinho) {
        return interaction.followUp({
            content: `${Emojis.get(`negative`) || ``} | Carrinho nao encontrado!`,
            ephemeral: true
        });
    }

    await interaction.editReply(_v2Texto(`${Emojis.get('loading') || '⏳'} | Estamos preparando seu pagamento Pix. Aguarde um instante...`));

    try {
        const valor = parseFloat(carrinho.valorFinal);

        const cob = await EvoPay.criarCobranca({
            amount: Number(valor.toFixed(2)),
            payerName: interaction.user.username,
            externalReference: `ROBUX_${interaction.user.id}_${Date.now()}`
        });

        const pix_copia_cola = cob.qrCodeText;
        const txid = cob.id;

        if (!pix_copia_cola || !txid) throw new Error("API nao retornou o codigo PIX");

        const buffer = await EvoPay.qrBuffer(cob);
        if (!buffer) throw new Error("Nao foi possivel gerar o QR Code do pagamento");
        const attachment = new AttachmentBuilder(buffer, { name: "payment.png" });

        carrinho.pagamento = {
            id: txid,
            pixCopiaCola: pix_copia_cola,
            method: 'evopay',
            valor: valor,
            criadoEm: Date.now()
        };
        carrinho.status = 'aguardando_pagamento';
        carrinhosRobux.set(`${interaction.user.id}`, carrinho);

        pagamentosRobux.set(`${interaction.channel.id}`, {
            oderId: interaction.user.id,
            pagamento: {
                id: txid,
                method: `evopay`,
                data: Date.now()
            },
            carrinho: carrinho
        });

        const _mAv = carrinho.robloxUser.avatar;
        const _mUC = _mAv ? { type: 9, components: [{ type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\` — ID: \`${carrinho.robloxUser.id}\`)` }], accessory: { type: 11, media: { url: _mAv }, spoiler: false } } : { type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\`)` };
        await interaction.editReply(_v2Pix(`${Emojis.get('pix_stamp_emoji') || '💠'} | **Pagamento Pix criado**\n\n${Emojis.get('dinheiro') || '💰'} | Valor: **R$ ${Number(valor).toFixed(2)}**\n${Emojis.get('controller') || '🎮'} | Robux: **${carrinho.robuxFinal}**\n${Emojis.get('relogio') || '⏳'} | Expira em: <t:${Math.floor(Date.now() / 1000) + 600}:R>\n\n${Emojis.get('information_emoji') || '📋'} | Use o QR Code ou toque em **Copiar chave Pix**.\nO pagamento será confirmado automaticamente.`, _mUC, 'robux_copiar_pix', attachment));

        await enviarLogPagamentoRobux(interaction.guild, 'iniciadas', {
            usuario: interaction.user,
            carrinho: carrinho,
            txid: txid,
            acao: 'Pagamento Gerado'
        }, client);

    } catch (error) {
        const motivo = require('./EvoPayAPI').extractError(error);
        console.error(`[Robux Pagamento EvoPay] Erro:`, motivo);
        await interaction.editReply(_v2Texto(`${Emojis.get('negative') || '⚠️'} | Ocorreu um erro da nossa parte ao criar o pagamento. Acesse https://discord.gg/fluxpps e fale com a equipe.`)).catch(() => {});
    }
}


async function gerarPagamentoRobuxKavroPay(interaction, client) {
    await interaction.deferUpdate();

    const KavroPay = require('./KavroPayAPI');
    const carrinho = carrinhosRobux.get(`${interaction.user.id}`);
    if (!carrinho) {
        return interaction.followUp({
            content: `${Emojis.get(`negative`) || ``} | Carrinho nao encontrado!`,
            ephemeral: true
        });
    }

    await interaction.editReply(_v2Texto(`${Emojis.get('loading') || '⏳'} | Estamos preparando seu pagamento Pix. Aguarde um instante...`));

    try {
        const valor = parseFloat(carrinho.valorFinal);

        const cob = await KavroPay.criarCobranca({
            amount: Number(valor.toFixed(2)),
            description: `Robux - ${carrinho.robuxFinal} - ${interaction.user.username}`,
            externalId: `ROBUX_${interaction.user.id}_${Date.now()}`,
            expiresInMinutes: 10
        });

        const pix_copia_cola = cob.pix_copy_paste;
        const txid = cob.id;

        if (!pix_copia_cola || !txid) throw new Error("API nao retornou o codigo PIX");

        const buffer = await KavroPay.qrBuffer(cob);
        if (!buffer) throw new Error("Nao foi possivel gerar o QR Code do pagamento");
        const attachment = new AttachmentBuilder(buffer, { name: "payment.png" });

        carrinho.pagamento = {
            id: txid,
            pixCopiaCola: pix_copia_cola,
            method: 'kavropay',
            valor: valor,
            criadoEm: Date.now()
        };
        carrinho.status = 'aguardando_pagamento';
        carrinhosRobux.set(`${interaction.user.id}`, carrinho);

        pagamentosRobux.set(`${interaction.channel.id}`, {
            oderId: interaction.user.id,
            pagamento: {
                id: txid,
                method: `kavropay`,
                data: Date.now()
            },
            carrinho: carrinho
        });

        const _mAv = carrinho.robloxUser.avatar;
        const _mUC = _mAv ? { type: 9, components: [{ type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\` — ID: \`${carrinho.robloxUser.id}\`)` }], accessory: { type: 11, media: { url: _mAv }, spoiler: false } } : { type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\`)` };
        await interaction.editReply(_v2Pix(`${Emojis.get('pix_stamp_emoji') || '💠'} | **Pagamento Pix criado**\n\n${Emojis.get('dinheiro') || '💰'} | Valor: **R$ ${Number(valor).toFixed(2)}**\n${Emojis.get('controller') || '🎮'} | Robux: **${carrinho.robuxFinal}**\n${Emojis.get('relogio') || '⏳'} | Expira em: <t:${Math.floor(Date.now() / 1000) + 600}:R>\n\n${Emojis.get('information_emoji') || '📋'} | Use o QR Code ou toque em **Copiar chave Pix**.\nO pagamento será confirmado automaticamente.`, _mUC, 'robux_copiar_pix', attachment));

        await enviarLogPagamentoRobux(interaction.guild, 'iniciadas', {
            usuario: interaction.user,
            carrinho: carrinho,
            txid: txid,
            acao: 'Pagamento Gerado'
        }, client);

    } catch (error) {
        const motivo = require('./KavroPayAPI').extractError(error);
        console.error(`[Robux Pagamento KavroPay] Erro:`, motivo);
        await interaction.editReply(_v2Texto(`${Emojis.get('negative') || '⚠️'} | Ocorreu um erro da nossa parte ao criar o pagamento. Acesse https://discord.gg/fluxpps e fale com a equipe.`)).catch(() => {});
    }
}


async function gerarPagamentoRobuxGoatPay(interaction, client) {
    await interaction.deferUpdate();

    const GoatPay = require('./GoatPayAPI');
    const carrinho = carrinhosRobux.get(`${interaction.user.id}`);
    if (!carrinho) {
        return interaction.followUp({
            content: `${Emojis.get(`negative`) || ``} | Carrinho nao encontrado!`,
            ephemeral: true
        });
    }

    await interaction.editReply(_v2Texto(`${Emojis.get('loading') || '⏳'} | Estamos preparando seu pagamento Pix. Aguarde um instante...`));

    try {
        const valor = parseFloat(carrinho.valorFinal);

        const cob = await GoatPay.criarCobranca({
            amount: Number(valor.toFixed(2)),
            description: `Robux - ${carrinho.robuxFinal} - ${interaction.user.username}`,
            externalReference: `ROBUX_${interaction.user.id}_${Date.now()}`,
            expirationSeconds: 600
        });

        const pix_copia_cola = cob.copyPaste;
        const txid = cob.id;

        if (!pix_copia_cola || !txid) throw new Error("API nao retornou o codigo PIX");

        const buffer = await GoatPay.qrBuffer(cob);
        if (!buffer) throw new Error("Nao foi possivel gerar o QR Code do pagamento");
        const attachment = new AttachmentBuilder(buffer, { name: "payment.png" });

        carrinho.pagamento = {
            id: txid,
            pixCopiaCola: pix_copia_cola,
            method: 'goatpay',
            valor: valor,
            criadoEm: Date.now()
        };
        carrinho.status = 'aguardando_pagamento';
        carrinhosRobux.set(`${interaction.user.id}`, carrinho);

        pagamentosRobux.set(`${interaction.channel.id}`, {
            oderId: interaction.user.id,
            pagamento: {
                id: txid,
                method: `goatpay`,
                data: Date.now()
            },
            carrinho: carrinho
        });

        const _mAv = carrinho.robloxUser.avatar;
        const _mUC = _mAv ? { type: 9, components: [{ type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\` — ID: \`${carrinho.robloxUser.id}\`)` }], accessory: { type: 11, media: { url: _mAv }, spoiler: false } } : { type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\`)` };
        await interaction.editReply(_v2Pix(`${Emojis.get('pix_stamp_emoji') || '💠'} | **Pagamento Pix criado**\n\n${Emojis.get('dinheiro') || '💰'} | Valor: **R$ ${Number(valor).toFixed(2)}**\n${Emojis.get('controller') || '🎮'} | Robux: **${carrinho.robuxFinal}**\n${Emojis.get('relogio') || '⏳'} | Expira em: <t:${Math.floor(Date.now() / 1000) + 600}:R>\n\n${Emojis.get('information_emoji') || '📋'} | Use o QR Code ou toque em **Copiar chave Pix**.\nO pagamento será confirmado automaticamente.`, _mUC, 'robux_copiar_pix', attachment));

        await enviarLogPagamentoRobux(interaction.guild, 'iniciadas', {
            usuario: interaction.user,
            carrinho: carrinho,
            txid: txid,
            acao: 'Pagamento Gerado'
        }, client);

    } catch (error) {
        const motivo = require('./GoatPayAPI').extractError(error);
        console.error(`[Robux Pagamento GoatPay] Erro:`, motivo);
        await interaction.editReply(_v2Texto(`${Emojis.get('negative') || '⚠️'} | Ocorreu um erro da nossa parte ao criar o pagamento. Acesse https://discord.gg/fluxpps e fale com a equipe.`)).catch(() => {});
    }
}


async function irParaPagamentoRobux(interaction, client) {
    
    const mpAtivo = configuracao.get('pagamentos.MpAPI') ? true : false;
    const efiAtivo = configuracao.get('pagamentos.sistema_efi') && configuracao.get('pagamentos.secret_id') && configuracao.get('pagamentos.secret_token') ? true : false;
    const misticAtivo = configuracao.get('pagamentos.MisticSystem') && configuracao.get('pagamentos.mistclientid') && configuracao.get('pagamentos.misticsecret') ? true : false;
    const goatAtivo = configuracao.get('pagamentos.GoatPaySystem') && configuracao.get('pagamentos.goatpaytoken') ? true : false;
    const kavroAtivo = configuracao.get('pagamentos.KavroPaySystem') && configuracao.get('pagamentos.kavropaytoken') ? true : false;
    const evoAtivo = configuracao.get('pagamentos.EvoPaySystem') && configuracao.get('pagamentos.evopaytoken') ? true : false;
    const semiAutoAtivo = configuracao.get('pagamentos.SemiAutomatico.status') || false;
    const imapAtivo = (configuracao.get('pagamentos.imap.status') === true) && !!configuracao.get(`pagamentos.imap.chavepiximap`);

    
    if (goatAtivo) {
        await gerarPagamentoRobuxGoatPay(interaction, client);
    } else if (kavroAtivo) {
        await gerarPagamentoRobuxKavroPay(interaction, client);
    } else if (evoAtivo) {
        await gerarPagamentoRobuxEvoPay(interaction, client);
    } else if (misticAtivo) {
        await gerarPagamentoRobuxMistic(interaction, client);
    } else if (efiAtivo) {
        await gerarPagamentoRobuxEfi(interaction, client);
    } else if (mpAtivo) {
        await gerarPagamentoRobuxMP(interaction, client);
    } else if (imapAtivo) {
        await gerarPagamentoRobuxImap(interaction, client);
    } else if (semiAutoAtivo) {
        await gerarPagamentoRobuxSemiAuto(interaction, client);
    } else {
        await interaction.reply({
            content: `${Emojis.get(`negative`) || ``} | Nenhum metodo de pagamento esta configurado! Configure no painel de administracao.`,
            ephemeral: true
        });
    }
}



async function mostrarModalNomeBancoImap(interaction) {
    const carrinho = carrinhosRobux.get(`${interaction.user.id}`);
    if (!carrinho) {
        return interaction.reply({
            content: `${Emojis.get('negative') || ''} | Carrinho nao encontrado!`,
            ephemeral: true
        });
    }
    // Salva a referencia da mensagem do carrinho para deletar depois
    if (interaction.message?.id) {
        carrinho._cartMessageId = interaction.message.id;
        carrinho._cartChannelId = interaction.channelId;
        carrinhosRobux.set(`${interaction.user.id}`, carrinho);
    }
    const modal = new ModalBuilder()
        .setCustomId('robux_handle_nome_banco')
        .setTitle('Identificacao do Pagamento PIX');
    modal.addComponents(
        new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('nome_banco_input')
                .setLabel('Qual o nome completo registrado no seu banco?')
                .setPlaceholder('Ex: Joao Carlos Silva (exatamente como aparece no seu banco)')
                .setStyle(TextInputStyle.Short)
                .setRequired(true)
                .setMinLength(4)
                .setMaxLength(80)
        )
    );
    await interaction.showModal(modal);
}

async function gerarPagamentoRobuxImap(interaction, client) {
    // Modal submissions use deferReply; button clicks use deferUpdate
    if (interaction.isModalSubmit()) {
        await interaction.deferReply();
    } else {
        await interaction.deferUpdate();
    }

    const carrinho = carrinhosRobux.get(`${interaction.user.id}`);
    if (!carrinho) {
        return interaction.followUp({
            content: `${Emojis.get(`negative`) || ``} | Carrinho nao encontrado!`,
            ephemeral: true
        });
    }

    await interaction.editReply(_v2Texto(`${Emojis.get('loading') || '⏳'} | Estamos preparando seu pagamento Pix. Aguarde um instante...`));

    try {
        const valor = parseFloat(carrinho.valorFinal);
        const chavePix = configuracao.get('pagamentos.imap.chavepiximap');
        const banco = configuracao.get('pagamentos.imap.banco_atual') || 'inter';
        const pagador = carrinho.nomeBancoPagador || '';

        if (!chavePix) throw new Error('Chave PIX nao configurada no sistema IMAPS');

        const { QrCodePix } = require('qrcode-pix');
        const { qrGenerator } = require('../Lib/QRCodeLib');

        const valor2 = Number(valor.toFixed(2));
        const qrCodePix = QrCodePix({
            version: '01',
            key: chavePix,
            name: chavePix.substring(0, 25),
            city: 'BRASILIA',
            cep: '28360000',
            value: valor2,
        });

        const pixPayload = qrCodePix.payload();
        const qr = new qrGenerator({ imagePath: './Lib/aaaaa.png' });
        const qrcode = await qr.generate(pixPayload);
        const buffer = Buffer.from(qrcode.response, 'base64');
        const attachment = new AttachmentBuilder(buffer, { name: 'payment.png' });

        const txid = `IMAP_${Date.now()}_${interaction.user.id}`;

        carrinho.pagamento = {
            id: txid,
            pixCopiaCola: pixPayload,
            method: 'imap',
            valor: valor,
            pagador: pagador,
            criadoEm: Date.now()
        };
        carrinho.status = 'aguardando_pagamento_manual';
        carrinhosRobux.set(`${interaction.user.id}`, carrinho);

        pagamentosRobux.set(`${interaction.channel.id}`, {
            oderId: interaction.user.id,
            pagamento: {
                id: txid,
                method: 'imap',
                data: Date.now(),
                pagador: pagador,
                valor: valor
            },
            carrinho: carrinho
        });

        const nomeBanco = banco.charAt(0).toUpperCase() + banco.slice(1);
        const pagadorInfo = pagador ? `\n${Emojis.get('user')||''} **Pagador registrado:** \`${pagador}\`` : '';
        const _imapAv = carrinho.robloxUser.avatar;
        const _imapUC = _imapAv ? { type: 9, components: [{ type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\` — ID: \`${carrinho.robloxUser.id}\`)` }], accessory: { type: 11, media: { url: _imapAv }, spoiler: false } } : { type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\`)` };
        const channelIdForBtn = interaction.channel?.id || interaction.channelId || '';
        await interaction.editReply(_v2Pix(`${Emojis.get('pix_stamp_emoji') || '💠'} | **Pagamento Pix criado**\n\n${Emojis.get('dinheiro') || '💰'} | Valor: **R$ ${Number(valor).toFixed(2)}**\n${Emojis.get('controller') || '🎮'} | Robux: **${carrinho.robuxFinal}**\n${Emojis.get('relogio') || '⏳'} | Expira em: <t:${Math.floor(Date.now() / 1000) + 600}:R>\n\n${Emojis.get('information_emoji') || '📋'} | Use o QR Code ou toque em **Copiar chave Pix**.\nO pagamento será confirmado automaticamente.`, _imapUC, 'robux_copiar_pix', attachment));

        // Deleta a mensagem antiga do carrinho (se veio de modal)
        if (interaction.isModalSubmit() && carrinho._cartMessageId && carrinho._cartChannelId) {
            try {
                const ch = await client.channels.fetch(carrinho._cartChannelId).catch(() => null);
                if (ch) {
                    const oldMsg = await ch.messages.fetch(carrinho._cartMessageId).catch(() => null);
                    if (oldMsg) await oldMsg.delete().catch(() => {});
                }
            } catch (e) {}
            delete carrinho._cartMessageId;
            delete carrinho._cartChannelId;
            carrinhosRobux.set(`${interaction.user.id}`, carrinho);
        }

        await enviarLogPagamentoRobux(interaction.guild, 'iniciadas', {
            usuario: interaction.user, carrinho: carrinho, txid: txid, acao: 'Pagamento IMAPS Gerado'
        }, client);

    } catch (error) {
        console.error(`[Robux IMAP] Erro:`, error);
        await interaction.editReply(_v2Texto(`${Emojis.get('negative') || '⚠️'} | Ocorreu um erro da nossa parte ao criar o pagamento. Acesse https://discord.gg/fluxpps e fale com a equipe.`)).catch(() => {});
    }
}

async function gerarPagamentoRobuxSemiAuto(interaction, client) {
    await interaction.deferUpdate();

    const carrinho = carrinhosRobux.get(`${interaction.user.id}`);
    if (!carrinho) {
        return interaction.followUp({ 
            content: `${Emojis.get(`negative`) || ``} | Carrinho nao encontrado!`, 
            ephemeral: true 
        });
    }

    await interaction.editReply(_v2Texto(`${Emojis.get('loading') || '⏳'} | Estamos preparando seu pagamento Pix. Aguarde um instante...`));

    try {
        const valor = parseFloat(carrinho.valorFinal);
        const pagamento = configuracao.get(`pagamentos.SemiAutomatico`);

        if (!pagamento || !pagamento.pix) {
            throw new Error('Chave PIX nao configurada no pagamento semi-automatico');
        }

        
        const { QrCodePix } = require('qrcode-pix');
        const { qrGenerator } = require('../Lib/QRCodeLib');

        const valor2 = Number(valor.toFixed(2));
        const qrCodePix = QrCodePix({
            version: '01',
            key: pagamento.pix,
            name: pagamento.pix,
            city: 'BRASILIA',
            cep: '28360000',
            value: valor2,
        });

        const chavealeatorio = qrCodePix.payload();

        const qr = new qrGenerator({ imagePath: './Lib/aaaaa.png' });
        const qrcode = await qr.generate(chavealeatorio);

        const buffer = Buffer.from(qrcode.response, "base64");
        const attachment = new AttachmentBuilder(buffer, { name: "payment.png" });

        const txid = `SEMI_${Date.now()}_${interaction.user.id}`;

        
        carrinho.pagamento = {
            id: txid,
            pixCopiaCola: chavealeatorio,
            method: 'semiautomatico',
            valor: valor,
            criadoEm: Date.now()
        };
        carrinho.status = `aguardando_pagamento_manual`;
        carrinhosRobux.set(`${interaction.user.id}`, carrinho);

        
        const _saAv = carrinho.robloxUser.avatar;
        const _saUC = _saAv ? { type: 9, components: [{ type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\` — ID: \`${carrinho.robloxUser.id}\`)` }], accessory: { type: 11, media: { url: _saAv }, spoiler: false } } : { type: 10, content: `${Emojis.get(`user`)||``} **${carrinho.robloxUser.displayName}** (\`${carrinho.robloxUser.name}\`)` };
        await interaction.editReply(_v2Pix(`${Emojis.get('pix_stamp_emoji') || '💠'} | **Pagamento Pix criado**\n\n${Emojis.get('dinheiro') || '💰'} | Valor: **R$ ${Number(valor).toFixed(2)}**\n${Emojis.get('controller') || '🎮'} | Robux: **${carrinho.robuxFinal}**\n${Emojis.get('relogio') || '⏳'} | Expira em: <t:${Math.floor(Date.now() / 1000) + 600}:R>\n\n${Emojis.get('information_emoji') || '📋'} | Use o QR Code ou toque em **Copiar chave Pix**.\nEnvie o comprovante neste canal após pagar.`, _saUC, 'robux_copiar_pix_semi', attachment));

        
        if (pagamento.msg) {
            await interaction.channel.send({ content: `||${interaction.user}|| ${pagamento.msg}` });
        }

        
        try {
            await interaction.channel.setName(`🛒・${interaction.user.username}・robux`);
        } catch (e) {}

        await enviarLogPagamentoRobux(interaction.guild, 'iniciadas', {
            usuario: interaction.user,
            carrinho: carrinho,
            txid: txid,
            acao: 'Pagamento Semi-Auto Gerado'
        }, client);

    } catch (error) {
        console.error(`[Robux Pagamento Semi-Auto] Erro:`, error);

        await interaction.editReply(_v2Texto(`${Emojis.get('negative') || '⚠️'} | Ocorreu um erro da nossa parte ao criar o pagamento. Acesse https://discord.gg/fluxpps e fale com a equipe.`)).catch(() => {});
    }
}


async function confirmarPagamentoManualRobux(interaction, client) {
    
    const { getPermissions } = require('./PermissionsCache');
    const perm = await getPermissions(client.user.id);
    
    if (perm === null || !perm.includes(interaction.user.id)) {
        if (!interaction.member.permissions.has(`Administrator`)) {
            return interaction.reply({ 
                content: `${Emojis.get(`negative`) || ``} | Voce nao possui permissao para confirmar pagamentos.`, 
                ephemeral: true 
            });
        }
    }

    
    const allCarrinhos = carrinhosRobux.fetchAll();
    const carrinhoData = allCarrinhos.find(c => c.data.channelId === interaction.channel.id);

    if (!carrinhoData) {
        return interaction.reply({ 
            content: `${Emojis.get(`negative`) || ''} | Nao ha um carrinho de Robux aberto neste canal.`, 
            ephemeral: true 
        });
    }

    const carrinho = carrinhoData.data;
    const oderId = carrinhoData.ID;

    
    await interaction.message.delete().catch(() => {});

    
    const { pedidosRobux } = require('./VerificarPagamentoRobux');
    
    pedidosRobux.set(interaction.channel.id, {
        oderId: oderId,
        visao: carrinho.pagamento,
        carrinho: carrinho,
        banco: 'Semi-Automatico',
        aprovadoEm: Date.now()
    });

    
    const perfilRobloxLink = `https://www.roblox.com/users/${carrinho.robloxUser?.id}/profile`;
    const gamepassLink = `https://www.roblox.com/game-pass/${carrinho.gamepassSelecionado?.id}`;

    
    const embedAprovado = new EmbedBuilder()
        .setColor(configuracao.get(`Cores.Sucesso`) || `#2ecc71`)
        .setAuthor({ name: `Pedido Aprovado Manualmente`, iconURL: `https://images-ext-1.discordapp.net/external/CjyTPdl-laCV1ZOHeYVVHvqcGAyZL70PEVz9MRkQEqI/%3Fsize%3D2048/https/cdn.discordapp.com/emojis/1249486723520397314.png?format=webp&quality=lossless` })
        .setDescription(`${Emojis.get(`completedcart_emoji`) || Emojis.get('checker') || ``} O pagamento foi confirmado manualmente!\n\nAgora e necessario **comprar o GamePass** do cliente para entregar os Robux.`)
        .addFields(
            { name: `**Detalhes**`, value: `\`${carrinho.robuxFinal} Robux - ${carrinho.gamepassSelecionado?.name || `N/A`} | R$ ${carrinho.valorFinal}\`` }
        )
        .addFields(
            { name: `${Emojis.get('user')||''} Cliente Discord`, value: `<@${oderId}>`, inline: true },
            { name: `${Emojis.get('controller')||''} Cliente Roblox`, value: `\`${carrinho.robloxUser?.name || 'N/A'}\``, inline: true },
            { name: `${Emojis.get('bank')||''} Metodo`, value: `\`Pix - Semi-Automatico\``, inline: true }
        )
        .setFooter({ text: 'Clique nos botoes abaixo para acessar o perfil e o GamePass' })
        .setTimestamp();

    if (carrinho.robloxUser?.avatar) {
        embedAprovado.setThumbnail(carrinho.robloxUser.avatar);
    }

    const row = new ActionRowBuilder().addComponents(
        (() => { const b = new ButtonBuilder().setLabel('Perfil do Usuario').setURL(perfilRobloxLink).setStyle(5); const e = Emojis.get('user'); if (e) b.setEmoji(e); return b; })(),
        (() => { const b = new ButtonBuilder().setLabel('GamePass').setURL(gamepassLink).setStyle(5); const e = Emojis.get('_ticket_emoji'); if (e) b.setEmoji(e); return b; })(),
        (() => { const b = new ButtonBuilder().setCustomId(`robux_entrega_concluida_${interaction.channel.id}`).setLabel('Entrega Concluida').setStyle(2); const e = Emojis.get('checker'); if (e) b.setEmoji(e); return b; })()
    );

    await interaction.channel.send({ 
        content: `<@${oderId}>`,
        embeds: [embedAprovado], 
        components: [row] 
    });

    
    try {
        await interaction.channel.setName(`✅・${carrinho.robloxUser?.name || 'user'}・robux`);
    } catch (e) {}

    
    try {
        const user = await client.users.fetch(oderId);
        const embedDM = new EmbedBuilder()
            .setColor(configuracao.get(`Cores.Sucesso`) || `#2ecc71`)
            .setAuthor({ name: `Pedido Aprovado Manualmente`, iconURL: `https://images-ext-1.discordapp.net/external/CjyTPdl-laCV1ZOHeYVVHvqcGAyZL70PEVz9MRkQEqI/%3Fsize%3D2048/https/cdn.discordapp.com/emojis/1249486723520397314.png?format=webp&quality=lossless` })
            .setDescription(`${Emojis.get(`completedcart_emoji`) || Emojis.get('checker') || ``} Seu pagamento de **R$ ${carrinho.valorFinal}** foi aprovado!\n\nAguarde a entrega dos seus **${carrinho.robuxFinal} Robux**.`)
            .addFields(
                { name: `**Detalhes**`, value: `\`${carrinho.robuxFinal} Robux - ${carrinho.gamepassSelecionado?.name || `N/A`} | R$ ${carrinho.valorFinal}\`` },
                { name: `**Forma de Pagamento**`, value: `\`Pix - Semi-Automatico\`` }
            )
            .setTimestamp();

        await user.send({ embeds: [embedDM] }).catch(() => {});
    } catch (e) {}

    
    try {
        const canalLog = robuxConfig.get('config.canais.iniciadas');
        if (canalLog) {
            const canal = await client.channels.fetch(canalLog);
            const embedLog = new EmbedBuilder()
                .setColor(configuracao.get(`Cores.Processamento`) || `#f1c40f`)
                .setAuthor({ name: `Pedido Aprovado Manualmente - Aguardando Entrega` })
                .setDescription(`${Emojis.get(`completedcart_emoji`) || Emojis.get('checker') || ``} Usuario <@${oderId}> teve o pagamento aprovado manualmente e esta aguardando entrega.`)
                .addFields(
                    { name: `**Detalhes**`, value: `\`${carrinho.robuxFinal} Robux - ${carrinho.gamepassSelecionado?.name || `N/A`} | R$ ${carrinho.valorFinal}\`` },
                    { name: `**Aprovado por**`, value: `<@${interaction.user.id}>` },
                    { name: `**Forma de pagamento**`, value: `\`Pix - Semi-Automatico\`` }
                )
                .setFooter({ text: interaction.guild.name })
                .setTimestamp();

            if (carrinho.robloxUser?.avatar) {
                embedLog.setThumbnail(carrinho.robloxUser.avatar);
            }

            await canal.send({ embeds: [embedLog] });
        }
    } catch (e) {}

    await interaction.reply({ 
        content: `${Emojis.get(`checker`) || ''} | Pagamento aprovado manualmente. Aguarde...`, 
        ephemeral: true 
    });
}


async function enviarLogPagamentoRobux(guild, tipo, dados, client) {
    const canalId = robuxConfig.get(`config.canais.${tipo}`);
    if (!canalId) return;

    const canal = guild.channels.cache.get(canalId);
    if (!canal) return;

    const cores = {
        iniciadas: configuracao.get(`Cores.Processamento`) || '#3498db',
        canceladas: configuracao.get(`Cores.Erro`) || '#e74c3c',
        aprovadas: configuracao.get(`Cores.Sucesso`) || '#2ecc71',
        publicas: configuracao.get(`Cores.Principal`) || '#9b59b6'
    };

    const embed = new EmbedBuilder()
        .setColor(cores[tipo] || `#7c3aed`)
        .setAuthor({ name: `Pedido Solicitado`, iconURL: `https://images-ext-1.discordapp.net/external/CjyTPdl-laCV1ZOHeYVVHvqcGAyZL70PEVz9MRkQEqI/%3Fsize%3D2048/https/cdn.discordapp.com/emojis/1249486723520397314.png?format=webp&quality=lossless` })
        .setDescription(`${Emojis.get(`completedcart_emoji`) || Emojis.get('codigocopia') || ``} Usuario ${dados.usuario} solicitou um pedido de Robux`)
        .addFields(
            { name: `**Detalhes**`, value: `\`${dados.carrinho.robuxFinal} Robux - ${dados.carrinho.gamepassSelecionado?.name || `N/A`} | R$ ${dados.carrinho.valorFinal}\`` },
            { name: `**ID do Pedido**`, value: `\`${dados.txid || `N/A`}\`` },
            { name: `**Forma de pagamento**`, value: `\`Pix\`` }
        )
        .setFooter({ text: guild.name, iconURL: guild.iconURL({ dynamic: true }) })
        .setTimestamp();

    if (dados.carrinho.robloxUser?.avatar) {
        embed.setThumbnail(dados.carrinho.robloxUser.avatar);
    }

    try {
        await canal.send({ embeds: [embed] });
    } catch (e) {
        console.error(`Erro ao enviar log:`, e);
    }
}


async function copiarPixRobux(interaction) {
    const carrinho = carrinhosRobux.get(`${interaction.user.id}`);
    
    if (!carrinho || !carrinho.pagamento?.pixCopiaCola) {
        return interaction.reply({
            content: `${Emojis.get(`negative`) || ''} | Codigo PIX nao encontrado!`,
            ephemeral: true
        });
    }

    await interaction.reply({
        content: `\`\`\`${carrinho.pagamento.pixCopiaCola}\`\`\``,
        ephemeral: true
    });
}

module.exports = {
    gerarPagamentoRobuxImap,
    gerarPagamentoRobuxMP,
    gerarPagamentoRobuxEfi,
    gerarPagamentoRobuxMistic,
    gerarPagamentoRobuxEvoPay,
    gerarPagamentoRobuxKavroPay,
    gerarPagamentoRobuxGoatPay,
    gerarPagamentoRobuxSemiAuto,
    irParaPagamentoRobux,
    mostrarModalNomeBancoImap,
    enviarLogPagamentoRobux,
    copiarPixRobux,
    confirmarPagamentoManualRobux,
    pagamentosRobux
}
