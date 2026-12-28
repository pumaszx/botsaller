const { ActionRowBuilder, ButtonBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { configuracao, Emojis } = require("../DataBaseJson");
const { res } = require("../res");

async function mpConfigs(interaction) {
    const blockedBanksArray = configuracao.get(`pagamentos.BancosBloqueados`) || [];
    const BancosBloqueados = blockedBanksArray.map(bank => `${bank}`).join(', ') || 'Nenhum';
    
    const accessToken = configuracao.get(`pagamentos.MpAPI`);
    const tokenDisplay = !accessToken || accessToken === "" 
        ? `APP_USR-000000000000000-XXXXXXX` 
        : `${accessToken.slice(0, 30)}*****************`;

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("formasdepagamentos")
            .setLabel(`Voltar`)
            .setEmoji(eAuto("_back_emoji"))
            .setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `**${Emojis.get(`_mp_emoji`)} Configurar Mercado Pago**` },
        { type: 14 },
        { type: 10, content: `Aqui, voce pode configurar tudo referente ao Mercado Pago. Pode definir ou redefinir seu access token, bloquear ou desbloquear bancos que nao deseja aceitar pagamentos.` },
        { type: 14 },
        { type: 10, content: `> ${Emojis.get(`_mp_emoji`)} **Access Token**\n> -# *Nao compartilhe com ninguem*\n\`\`\`${tokenDisplay}\`\`\`` },
        { type: 14 },
        { type: 10, content: `> ${Emojis.get(`_fixe_emoji`)} **Bancos Bloqueados**\n> \`${BancosBloqueados}\`` },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 2,
                    style: 2,
                    label: "Definir Access Token",
                    custom_id: "+18porra",
                    emoji: eAuto("_settings_emoji")
                },
                {
                    type: 2,
                    style: 2,
                    label: "Bloquear Banco",
                    custom_id: "bloquearbancos",
                    emoji: eAuto("bloqueado")
                },
                {
                    type: 2,
                    style: 2,
                    label: "Liberar Banco",
                    custom_id: "liberarbanco",
                    disabled: blockedBanksArray.length <= 0,
                    emoji: Emojis.get('_trash_emoji') ? { id: Emojis.get('_trash_emoji').match(/\d+/)?.[0] } : undefined
                }
            ]
        },
        {
            type: 1,
            components: [
                {
                    type: 2,
                    style: configuracao.get(`pagamentos.MpSite`) == true ? 3 : 4,
                    label: configuracao.get(`pagamentos.MpSite`) == true ? "Pagamento pelo Site: Ativado" : "Pagamento pelo Site: Desativado",
                    custom_id: "alterarSiteMp",
                    emoji: Emojis.get('card_stamp_emoji') ? { id: Emojis.get('card_stamp_emoji').match(/\d+/)?.[0] } : undefined
                }
            ]
        }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    await interaction.update(containerContent);
}

async function BloquearConta(client, interaction) {
    const { res } = require("../res");
    
    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("configurarmercadopago")
            .setLabel('Voltar')
            .setEmoji(eAuto("_back_emoji"))
            .setStyle(2)
    );

    const containerContent = res.main(
        { type: 10, content: `**Contas Bloqueadas**` },
        { type: 14 },
        { type: 10, content: `Configure as contas que serao bloqueadas no sistema de pagamento Mercado Pago, caso o seu bot receba pagamentos de alguma dessas contas, a transacao sera recusada.` },
        { type: 14 },
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: "bloquearcontaselect",
                placeholder: "Selecione uma opcao",
                options: [
                    {
                        label: "Bloquear Conta",
                        value: "bloquearConta",
                        description: "Bloqueie contas especificas de depositarem",
                        emoji: Emojis.get('_silueta_emoji') ? { id: Emojis.get('_silueta_emoji').match(/\d+/)?.[0] } : undefined
                    },
                    {
                        label: "Desbloquear Conta",
                        value: "desbloquearConta",
                        description: "Desbloqueie contas especificas de depositarem",
                        emoji: Emojis.get('_multi_silueta_emoji') ? { id: Emojis.get('_multi_silueta_emoji').match(/\d+/)?.[0] } : undefined
                    },
                    {
                        label: "Ver Contas Bloqueadas",
                        value: "verContas",
                        description: "Veja as contas que estao bloqueadas",
                        emoji: Emojis.get('_folder_emoji') ? { id: Emojis.get(`_folder_emoji`).match(/\d+/)?.[0] } : undefined
                    }
                ]
            }]
        }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    await interaction.update(containerContent);
}

async function BloquearBancos(client, interaction) {
    const { refounds } = require("../DataBaseJson");
    const { res } = require("../res");
    
    let refunded = await refounds.fetchAll();
    let opcoes = {};

    for (const element of refunded) {
        let banco = element.data.banco;
        let valor = element.data.transaction_amount;
        let quantidade = element.data.quantidade || 1;

        if (opcoes[banco]) {
            opcoes[banco].value += valor;
            opcoes[banco].quantidade += quantidade;
        } else {
            opcoes[banco] = { emoji: eAuto("banco"),
                label: banco,
                value: valor,
                quantidade: quantidade
            };
        }
    }

    let opcoesArray = Object.values(opcoes).map(({ label, value, quantidade }) => {
        return {
            label: label,
            value: label,
            description: `${quantidade} fraudes, total de ${Number(value).toLocaleString(`pt-BR`, { style: 'currency', currency: 'BRL' })}`
        };
    });

    opcoesArray.sort((a, b) => {
        const totalA = opcoes[a.value]?.value;
        const totalB = opcoes[b.value]?.value;
        return totalB - totalA;
    });

    const blockedBanksArray = configuracao.get(`pagamentos.BancosBloqueados`) || [];

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId("configurarmercadopago")
            .setLabel(`Voltar`)
            .setEmoji(eAuto("_back_emoji"))
            .setStyle(2)
    );

    if (opcoesArray.length === 0) {
        const containerContent = res.main(
            { type: 10, content: `**Bloquear Bancos**` },
            { type: 14 },
            { type: 10, content: `${Emojis.get(`negative`)} Nenhum banco com fraude registrada para bloquear.` }
        ).with({
            components: [rowVoltar],
            flags: [64]
        });
        await interaction.update(containerContent);
        return;
    }

    const containerContent = res.main(
        { type: 10, content: `**Bloquear Bancos**` },
        { type: 14 },
        { type: 10, content: `Selecione os bancos que deseja bloquear:` },
        { type: 14 },
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: "bloquearbancosselect",
                placeholder: "Selecione um banco para bloquear",
                max_values: opcoesArray.length,
                options: opcoesArray
            }]
        },
        { type: 14 },
        {
            type: 1,
            components: [{
                type: 2,
                style: 2,
                label: "Liberar Banco",
                custom_id: "liberarbanco",
                disabled: blockedBanksArray.length <= 0,
                emoji: Emojis.get('_trash_emoji') ? { id: Emojis.get('_trash_emoji').match(/\d+/)?.[0] } : undefined
            }]
        }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    await interaction.update(containerContent);
}

module.exports = {
    mpConfigs,
    BloquearBancos,
    BloquearConta
}
