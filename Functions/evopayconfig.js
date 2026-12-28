const { ActionRowBuilder, ButtonBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { configuracao, Emojis } = require("../DataBaseJson");
const { res } = require("../res");
const EvoPay = require("./EvoPayAPI");

function emojiObj(name) {
    const e = Emojis.get(name);
    const id = e && String(e).match(/\d+/)?.[0];
    return { id: id || "1501288015195144233" };
}

async function evoPayConfigs(interaction) {
    const token = EvoPay.getToken();
    const status = configuracao.get(`pagamentos.EvoPaySystem`) ?? false;

    let saldoDisplay = `${Emojis.get(`negative`)} Token nao configurado`;
    let elegivelDisplay = "—";
    let credenciaisStatus = `${Emojis.get(`negative`)} O token nao foi configurado ainda.`;

    const maskKey = (key) => {
        if (!key || key.length < 8) return "Nao definido";
        return `${key.substring(0, 4)}********`;
    };
    const brl = (n) => `R$ ${Number(n || 0).toLocaleString(`pt-BR`, { minimumFractionDigits: 2 })}`;

    if (token) {
        credenciaisStatus = `${Emojis.get(`checker`)} Token configurado!`;
        try {
            const saldo = await EvoPay.buscarSaldo(token);
            saldoDisplay = brl(saldo?.balance);
            elegivelDisplay = brl(saldo?.eligibleWithdraw);
        } catch (error) {
            console.error("Erro EvoPay:", EvoPay.extractError(error));
            saldoDisplay = `${Emojis.get(`warn_emoji`)} Erro (Verifique o token)`;
            elegivelDisplay = "—";
            credenciaisStatus = `${Emojis.get(`warn_emoji`)} Erro de autenticacao na API`;
        }
    }

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("formasdepagamentos")
            .setLabel(`Voltar ao Menu`)
            .setEmoji(eAuto("_back_emoji"))
            .setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `**${Emojis.get(`pix_stamp_emoji`)} Configurar EvoPay**` },
        { type: 14 },
        { type: 10, content: `Central de Controle EvoPay. Por aqui voce configura o token da API, ativa ou desativa o gateway Pix, acompanha o saldo e realiza saques. Os pagamentos sao aprovados automaticamente e os reembolsos sao feitos pelo botao **Reembolsar** do log de venda.` },
        { type: 14 },
        { type: 10, content: `> ${Emojis.get(`credencias`)} **API Token:** \`${maskKey(token)}\`\n> ${credenciaisStatus}\n> ${Emojis.get(`carteirasaque`)} **Saldo na Carteira:** \`${saldoDisplay}\`\n> ${Emojis.get(`carteirasaque`)} **Elegivel para Saque:** \`${elegivelDisplay}\`\n> ${Emojis.get(`_fixe_emoji`)} **Status Gateway:** \`${status ? "Habilitado" : "Desativado"}\`` },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 2,
                    style: 2,
                    label: "Configurar Token",
                    custom_id: "setEvoPayToken",
                    emoji: emojiObj('_lapis_emoji')
                },
                {
                    type: 2,
                    style: status ? 4 : 3,
                    label: status ? "Desativar Gateway" : "Ativar Gateway",
                    custom_id: "toggleEvoPayStatus",
                    emoji: eAuto("_settings_emoji")
                },
                {
                    type: 2,
                    style: 2,
                    label: "Sacar Saldo",
                    custom_id: "requestEvoPayWithdraw",
                    emoji: emojiObj('carteirasaque')
                }
            ]
        }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    await interaction.update(containerContent);
}

module.exports = { evoPayConfigs };
