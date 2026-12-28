const { configuracao } = require("../DataBaseJson");
const { res } = require("../res");
const emojis = require("../DataBaseJson/emojis.json");

const Emojis = {
    get: (name) => emojis[name] || ""
};

function getEmojiObject(emojiStr) {
    if (!emojiStr || emojiStr === "") { const _id = String(Emojis.get('card_stamp_emoji') || '').match(/\d+/)?.[0]; return _id ? { id: _id } : undefined; }
    if (/^\d+$/.test(emojiStr)) return { id: emojiStr };
    const match = emojiStr.match(/<a?:\w+:(\d+)>/);
    if (match) return { id: match[1] };
    return { name: emojiStr };
}

// Emoji do botao a partir do nome no emojis.json (com fallback)
function emojiBtn(...nomes) {
    for (const n of nomes) {
        const v = Emojis.get(n);
        if (v) return getEmojiObject(v);
    }
    return getEmojiObject("");
}

function status(ativo) {
    return ativo
        ? `${Emojis.get('ligado') || ''} Ativo`.trim()
        : `${Emojis.get('desligado') || ''} Inativo`.trim();
}

async function FormasDePagamentos(interaction) {

    // Status de cada forma de pagamento (mesmas chaves usadas em cada tela de configuracao)
    const mpToken = !!configuracao.get(`pagamentos.MpAPI`);
    const efiOn = !!configuracao.get(`pagamentos.sistema_efi`);
    const efiCreds = !!(configuracao.get(`pagamentos.secret_token`) && configuracao.get(`pagamentos.secret_id`) && configuracao.get(`pagamentos.certificado`));
    const imapOn = !!configuracao.get(`pagamentos.imap.status`);
    const manualOn = configuracao.get(`pagamentos.SemiAutomatico.status`) !== false;
    const misticOn = !!configuracao.get(`pagamentos.MisticSystem`);
    const evoOn = !!configuracao.get(`pagamentos.EvoPaySystem`);
    const kavroOn = !!configuracao.get(`pagamentos.KavroPaySystem`);
    const goatOn = !!configuracao.get(`pagamentos.GoatPaySystem`);
    const walletOn = configuracao.get(`pagamentos.OrynWalletSystem`) !== false;
    const saldoOn = configuracao.get(`Saldo.ativo`) === true;

    const linhas = [
        `> ${Emojis.get('_mp_emoji')} **Mercado Pago:** ${mpToken ? `${Emojis.get('checker') || ''} Token definido` : `${Emojis.get('negative') || ''} Sem token`}`.replace(/\s+/g, ' '),
        `> ${Emojis.get('banco')} **Efi Bank:** ${status(efiOn)} ${efiCreds ? '' : '(credenciais incompletas)'}`.replace(/\s+/g, ' '),
        `> ${Emojis.get('email')} **Banco (IMAP):** ${status(imapOn)}`.replace(/\s+/g, ' '),
        `> ${Emojis.get('pix_stamp_emoji')} **Pagamento Manual:** ${status(manualOn)}`.replace(/\s+/g, ' '),
        `> ${Emojis.get('card_stamp_emoji')} **MisticPay:** ${status(misticOn)}`.replace(/\s+/g, ' '),
        `> ${Emojis.get('carteirasaque')} **EvoPay:** ${status(evoOn)}`.replace(/\s+/g, ' '),
        `> ${Emojis.get('carteirasaque')} **KavroPay:** ${status(kavroOn)}`.replace(/\s+/g, ' '),
        `> ${Emojis.get('carteirasaque')} **GoatPay:** ${status(goatOn)}`.replace(/\s+/g, ' '),
        `> ${Emojis.get('carteirasaque')} **Open Wallet:** ${status(walletOn)}`.replace(/\s+/g, ' '),
        `> ${Emojis.get('_money_emoji') || Emojis.get('carteirasaque')} **Pagar com Saldo:** ${status(saldoOn)}`.replace(/\s+/g, ' '),
    ].join('\n');

    const containerContent = res.main(
        { type: 10, content: `**Flux Applications - Formas de Pagamentos**` },
        { type: 14 },
        { type: 10, content: `> Gerencie suas formas de pagamentos de uma maneira simples e eficiente, ajuste as opcoes conforme necessario para atender as necessidades de seus clientes` },
        { type: 14 },
        { type: 10, content: linhas },
        { type: 14 },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Mercado Pago", custom_id: "fp_mp", emoji: emojiBtn('_mp_emoji') },
                { type: 2, style: 2, label: "Efi Bank", custom_id: "fp_efi", emoji: emojiBtn('banco') },
                { type: 2, style: 2, label: "Banco (IMAP)", custom_id: "fp_inter", emoji: emojiBtn('email') },
                { type: 2, style: 2, label: "Pagamento Manual", custom_id: "fp_manual", emoji: emojiBtn('pix_stamp_emoji') }
            ]
        },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "MisticPay", custom_id: "fp_mistic", emoji: emojiBtn('card_stamp_emoji') },
                { type: 2, style: 2, label: "EvoPay", custom_id: "fp_evopay", emoji: emojiBtn('carteirasaque') },
                { type: 2, style: 2, label: "KavroPay", custom_id: "fp_kavropay", emoji: emojiBtn('carteirasaque') },
                { type: 2, style: 2, label: "Open Wallet", custom_id: "btn_configurarorynwallet", emoji: emojiBtn('carteirasaque') }
            ]
        },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "GoatPay", custom_id: "fp_goatpay", emoji: emojiBtn('carteirasaque') },
                { type: 2, style: saldoOn ? 3 : 2, label: "Saldo", custom_id: "saldo_adm_fp", emoji: emojiBtn('_money_emoji', 'carteirasaque') }
            ]
        },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 2, style: 2,
                    label: "Voltar",
                    custom_id: "voltaradawdwa",
                    emoji: { id: "1178068047202893869" }
                }
            ]
        }
    ).with({
        flags: [64]
    });

    try {
        if (!interaction.deferred && !interaction.replied) await interaction.update(containerContent);
        else await interaction.editReply(containerContent);
    } catch (e) {
        try { await interaction.editReply(containerContent); } catch {}
    }
}

module.exports = {
    FormasDePagamentos
}
