const { ActionRowBuilder, ButtonBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { configuracao, Emojis } = require("../DataBaseJson");
const { res } = require("../res");
const GoatPay = require("./GoatPayAPI");

function emojiObj(name) {
    const e = Emojis.get(name);
    const id = e && String(e).match(/\d+/)?.[0];
    return { id: id || "1501288015195144233" };
}

async function goatPayConfigs(interaction) {
    const token = GoatPay.getToken();
    const status = configuracao.get(`pagamentos.GoatPaySystem`) ?? false;

    let saldoDisplay = `${Emojis.get(`negative`)} Chave nao configurada`;
    let pendenteDisplay = "—";
    let credenciaisStatus = `${Emojis.get(`negative`)} A chave de API nao foi configurada ainda.`;

    const maskKey = (key) => {
        if (!key || key.length < 12) return "Nao definida";
        return `${key.substring(0, 8)}********`;
    };
    const brl = (n) => `R$ ${Number(n || 0).toLocaleString(`pt-BR`, { minimumFractionDigits: 2 })}`;

    if (token) {
        credenciaisStatus = `${Emojis.get(`checker`)} Chave configurada!`;
        try {
            const saldo = await GoatPay.buscarSaldo(token);
            saldoDisplay = brl(saldo?.availableAmount ?? saldo?.padrao?.available);
            pendenteDisplay = brl(saldo?.pendingAmount ?? saldo?.padrao?.pending);
        } catch (error) {
            console.error("Erro GoatPay:", GoatPay.extractError(error));
            saldoDisplay = `${Emojis.get(`warn_emoji`)} Erro (Verifique a chave)`;
            pendenteDisplay = "—";
            credenciaisStatus = `${Emojis.get(`warn_emoji`)} ${GoatPay.extractError(error)}`;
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
        { type: 10, content: `**${Emojis.get(`pix_stamp_emoji`)} Configurar GoatPay**` },
        { type: 14 },
        { type: 10, content: `Central de Controle GoatPay. Por aqui voce configura a chave da API, ativa ou desativa o gateway Pix e acompanha o saldo. Os pagamentos sao aprovados automaticamente assim que a GoatPay confirma o Pix. Reembolsos devem ser feitos pelo painel da GoatPay.` },
        { type: 14 },
        { type: 10, content: `> ${Emojis.get(`credencias`)} **Chave da API:** \`${maskKey(token)}\`\n> ${credenciaisStatus}\n> ${Emojis.get(`carteirasaque`)} **Saldo Disponivel:** \`${saldoDisplay}\`\n> ${Emojis.get(`carteirasaque`)} **Saldo Pendente:** \`${pendenteDisplay}\`\n> ${Emojis.get(`_fixe_emoji`)} **Status Gateway:** \`${status ? "Habilitado" : "Desativado"}\`` },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 2,
                    style: 2,
                    label: "Configurar Chave",
                    custom_id: "setGoatPayToken",
                    emoji: emojiObj('_lapis_emoji')
                },
                {
                    type: 2,
                    style: status ? 4 : 3,
                    label: status ? "Desativar Gateway" : "Ativar Gateway",
                    custom_id: "toggleGoatPayStatus",
                    emoji: eAuto("_settings_emoji")
                }
            ]
        }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    await interaction.update(containerContent);
}

module.exports = { goatPayConfigs };
