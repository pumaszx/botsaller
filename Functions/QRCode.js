const { ActionRowBuilder, ButtonBuilder, AttachmentBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { produtos, configuracao, Emojis } = require("../DataBaseJson");
const { res } = require("../res");
let Jimp = null;
try { Jimp = require("jimp"); } catch { console.warn("[QRCode] jimp nao disponivel."); } 
const QRCode = require("qrcode");

async function configqrcode(interaction, client) {

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`qrcode-button`)
      .setLabel(`Trocar Logo Qrcode`)
      .setEmoji(eAuto("qr_code"))
      .setStyle(2)
  )

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setEmoji(eAuto("_pincel_emoji"))
      .setCustomId(`qrcode-colors`)
      .setLabel(`Editar Cores`)
      .setStyle(2),
    new ButtonBuilder().setEmoji(eAuto("qr_code"))
      .setCustomId(`qrcode-teste`)
      .setLabel(`Testar`)
      .setStyle(2),
  )

  const botoesvoltar = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("voltar3")
      .setLabel('Voltar')
      .setEmoji(eAuto("_back_emoji"))
      .setStyle(2),
  )

  const containerContent = res.main(
    { type: 10, content: `Aqui, voce pode escolher o logo da sua marca, que sera exibido nos QRCodes de pagamento criados.` }
  ).with({
    components: [row1, row2, botoesvoltar],
    flags: [64]
  });

  if (interaction.message) {
    await interaction.update(containerContent)
  }
}

async function TestarQRCode(interaction, client) {
  await interaction.reply({
    content: `${Emojis.get(`loading`)} Aguarde...`,
    ephemeral: true,
    components: [],
    embeds: []
  });

  const valor = 10.00;
  const pixCode = `00020126580014BR.GOV.BCB.PIX0136teste@pix.com.br520400005303986540510.005802BR5913Nome Teste6009Sao Paulo62140510BOTDISCORD6304ABCD`;

  try {
    const qrBase64 = await QRCode.toDataURL(pixCode, {
      errorCorrectionLevel: 'H',
      width: 500
    });

    const qrImage = await Jimp.read(Buffer.from(qrBase64.split(',')[1], 'base64'));

    const logo = await Jimp.read('./Lib/aaaaa.png');
    logo.resize(100, 100);

    const x = (qrImage.bitmap.width / 2) - (logo.bitmap.width / 2);
    const y = (qrImage.bitmap.height / 2) - (logo.bitmap.height / 2);
    qrImage.composite(logo, x, y);

    const qrBuffer = await qrImage.getBufferAsync(Jimp.MIME_PNG);
    const attachment = new AttachmentBuilder(qrBuffer, { name: "qrcode.png" });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setEmoji(eAuto("copiar"))
        .setCustomId("codigocopiaecola")
        .setLabel("Copiar chave Pix")
        .setDisabled(true)
        .setStyle(2),
      new ButtonBuilder().setEmoji(eAuto("erro"))
        .setCustomId("cancelar_pagamento")
        .setLabel("Cancelar")
        .setDisabled(true)
        .setStyle(2)
    );

    const containerContent = {
      content: `${Emojis.get("pix_stamp_emoji") || '💠'} | **Teste do QR Code Pix**\n\n${Emojis.get("dinheiro") || '💰'} | Valor: **R$ ${valor.toFixed(2)}**\n${Emojis.get("time_emoji") || '⏳'} | Expira em: **15 segundos**\n\n${Emojis.get("information_emoji") || '📋'} | Codigo de teste (copia e cola):\n\`\`\`${pixCode}\`\`\``,
      components: [row],
      files: [attachment],
      flags: [64],
      allowedMentions: { parse: [] }
    };

    await interaction.editReply(containerContent);

    setTimeout(async () => {
      try {
        await interaction.deleteReply();
      } catch (err) {
        console.error("Erro ao apagar mensagem:", err);
      }
    }, 15000);

  } catch (err) {
    console.error("Erro ao gerar QR Code com logo:", err);
    return interaction.editReply({
      content: `${Emojis.get("negative")} Ocorreu um erro ao gerar o QR Code com logo.`,
      ephemeral: true
    });
  }
}

module.exports = {
  configqrcode,
  TestarQRCode
}
