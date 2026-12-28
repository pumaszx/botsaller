const { ActionRowBuilder, ButtonBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { configuracao, Emojis } = require("../DataBaseJson");
const { res } = require("../res");
const OrynWallet = require("../Lib/OrynWallet");

function emojiObj(name) {
    const e = Emojis.get(name);
    const id = e && String(e).match(/\d+/)?.[0];
    return { id: id || "1501288015195144233" };
}

async function orynWalletConfigs(interaction) {
    const st = OrynWallet.getState();
    const gateway = configuracao.get("pagamentos.OrynWalletSystem") !== false; // padrao: ligado
    const e = (n) => Emojis.get(n) || "";

    let conexao;
    if (!st.configured) conexao = `${e("negative")} Open Wallet nao configurada neste bot.`;
    else if (st.lastError === "chave_invalida") conexao = `${e("negative")} Open Wallet indisponivel: a conexao foi recusada.`;
    else if (st.lastError) conexao = `${e("warn_emoji")} Falha ao conectar a Open Wallet. O bot tenta reconectar sozinho; se quiser, clique em Atualizar status.`;
    else if (!st.walletId) {
        try { if (!st.checking) require("../Lib/OrynWallet").initWallet().catch(() => {}); } catch {}
        conexao = `${e("warn_emoji")} Conectando a Open Wallet automaticamente... aguarde alguns segundos (nao e erro).`;
    }
    else if (!st.enabled) conexao = `${e("warn_emoji")} Conta encontrada, mas nao esta ativa para receber.`;
    else conexao = `${e("checker")} Open Wallet conectada e pronta para vender.`;

    const taxaAtiva = configuracao.get("pagamentos.OrynWalletTaxaCliente") === true;
    const pronta = st.configured && st.enabled;
    const efetivo = pronta && gateway ? "Em uso (Pix automatico)" : gateway ? "Ligado, mas Wallet indisponivel" : "Desativado";

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("formasdepagamentos").setLabel("Voltar ao Menu").setEmoji(eAuto("_back_emoji")).setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `**${e("carteirasaque")} Open Wallet**` },
        { type: 14 },
        { type: 10, content: `Pix automatico pela Open Wallet. Veja o saldo e saque pelos botoes abaixo. Pagamentos sao aprovados automaticamente. Quando ligada e ativa, ela tem prioridade sobre os outros metodos no carrinho.` },
        { type: 14 },
        { type: 10, content: `> ${conexao}\n> ${e("_fixe_emoji")} **Gateway:** \`${gateway ? "Habilitado" : "Desativado"}\`\n> ${e("pix_stamp_emoji")} **Situacao no carrinho:** \`${efetivo}\`` },
        { type: 14 },
        { type: 10, content: `**Taxa paga pelo cliente**\n> ${taxaAtiva ? e("checker") : e("negative")} **Status:** \`${taxaAtiva ? "Ligado" : "Desligado"}\`\nLigado: a taxa do Pix e somada ao valor do carrinho e o cliente paga o total no Pix; voce recebe o valor cheio do produto. Desligado: a taxa sai do seu recebimento.` },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 2, style: gateway ? 4 : 3,
                    label: gateway ? "Desativar Wallet" : "Ativar Wallet",
                    custom_id: "toggleOrynWalletStatus",
                    emoji: eAuto("_settings_emoji")
                },
                { type: 2, style: 2, label: "Atualizar status", custom_id: "refreshOrynWallet", emoji: emojiObj("_lapis_emoji") },
                { type: 2, style: taxaAtiva ? 3 : 2, label: taxaAtiva ? "Cliente paga a taxa: ON" : "Cliente paga a taxa: OFF", custom_id: "toggleOrynWalletTaxa", emoji: eAuto(taxaAtiva ? "ligado" : "desligado") }
            ]
        },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Ver saldo", custom_id: "owallet_saldo", disabled: !pronta },
                { type: 2, style: 2, label: "Sacar", custom_id: "owallet_sacar", disabled: !pronta },
                { type: 2, style: 2, label: "Chave Pix de saque", custom_id: "owallet_chave", disabled: !pronta }
            ]
        }
    ).with({ components: [rowVoltar], flags: [64] });

    try {
        if (!interaction.deferred && !interaction.replied) await interaction.update(containerContent);
        else await interaction.editReply(containerContent);
    } catch (err) {
        try { await interaction.editReply(containerContent); } catch {}
    }
}

module.exports = { orynWalletConfigs };
