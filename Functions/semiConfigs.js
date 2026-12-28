const { ActionRowBuilder, ButtonBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { configuracao } = require("../DataBaseJson");
const { res } = require("../res");
const emojis = require("../DataBaseJson/emojis.json");

const Emojis = {
    get: (name) => emojis[name] || ""
};

async function semiConfigs(interaction, client) {
    const statusSemi = configuracao.get("pagamentos.SemiAutomatico.status");
    const chavePix = configuracao.get("pagamentos.SemiAutomatico.pix") || "Nao configurado";
    const msgAuxilio = configuracao.get("pagamentos.SemiAutomatico.msg") || "Nao configurado";

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("formasdepagamentos")
            .setLabel(`Voltar`)
            .setEmoji(eAuto("_back_emoji"))
            .setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `**${Emojis.get(`pix_stamp_emoji`)} Configurar Pagamento Manual - ${statusSemi === false ? "Desabilitado" : "Habilitado"}**` },
        { type: 14 },
        { type: 10, content: `Aqui, voce pode definir uma chave Pix e uma mensagem para o seu ${client.user.username} enviar quando a forma de pagamento "Pix" for selecionada. Ele ira gerar um QR Code com o valor exato do carrinho para essa chave.` },
        { type: 14 },
        { type: 10, content: `> ${Emojis.get(`pix_stamp_emoji`)} **Chave PIX:** \`${chavePix}\`\n> ${Emojis.get(`cargovery`)} **Status:** \`${statusSemi === false ? "Desabilitado" : "Habilitado"}\`\n> ${Emojis.get(`_mail_emoji`)} **Mensagem De Auxilio:** \`${msgAuxilio}\`` },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 2,
                    style: 2,
                    label: "Editar Configuracoes",
                    custom_id: "editConfigSemi",
                    emoji: eAuto("_lapis_emoji")
                },
                {
                    type: 2,
                    style: statusSemi !== false ? 3 : 4,
                    label: statusSemi !== false ? "Habilitado" : "Desativado",
                    custom_id: "onOffSemi",
                    emoji: eAuto("_settings_emoji")
                }
            ]
        },
        { type: 14 },
        { type: 10, content: `-# Aviso: Manter esta funcao habilitada sobrescrevera a funcao automatica do Mercado Pago e do Efi Bank.` }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    await interaction.update(containerContent);
}

module.exports = {
    semiConfigs
};
