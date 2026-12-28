const {
    ModalBuilder,
    TextInputBuilder,
    ActionRowBuilder,
    InteractionType,
} = require("discord.js");
const { configuracao, Emojis } = require("../../DataBaseJson/index");
const { goatPayConfigs } = require("../../Functions/goatpayconfig.js");
const GoatPay = require("../../Functions/GoatPayAPI.js");

module.exports = {
    name: 'interactionCreate',

    async run(interaction, client) {

        // ───────────────────────── MODAIS ─────────────────────────
        if (interaction.type === InteractionType.ModalSubmit) {

            // Salvar chave (valida na API antes de gravar)
            if (interaction.customId === 'modal_set_goatpay_token') {
                await interaction.deferReply({ ephemeral: true });
                const token = interaction.fields.getTextInputValue('goatpay_token_input').trim();

                if (!GoatPay.isValidKeyFormat(token)) {
                    return interaction.editReply({ content: `${Emojis.get(`negative`)} | Chave invalida. A chave da GoatPay comeca com \`gp_live_\`. Crie em Integracoes > Chaves de API no painel da GoatPay.` });
                }
                try {
                    await GoatPay.buscarSaldo(token, { maxRetries: 0 });
                } catch (error) {
                    const st = error?.response?.status;
                    const dica = st === 403 ? `\nA chave precisa das permissoes \`payment-pix/create\`, \`payment-pix/get\` e \`account/balance\` (e o IP do bot deve estar liberado, se voce usa IP allowlist).` : '';
                    return interaction.editReply({ content: `${Emojis.get(`negative`)} | Nao foi possivel validar a chave: \`${GoatPay.extractError(error)}\`${dica}` });
                }

                configuracao.set('pagamentos.goatpaytoken', token);
                return interaction.editReply({ content: `${Emojis.get(`checker`)} | Chave da **GoatPay** validada e configurada com sucesso!` });
            }
        }

        // ───────────────────────── BOTOES ─────────────────────────
        if (interaction.isButton()) {

            if (interaction.customId === 'setGoatPayToken') {
                const modal = new ModalBuilder()
                    .setCustomId('modal_set_goatpay_token')
                    .setTitle('Configurar GoatPay')
                    .addComponents(
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('goatpay_token_input')
                                .setLabel('CHAVE DA API (X-API-KEY)')
                                .setPlaceholder('gp_live_...')
                                .setStyle(2)
                                .setRequired(true)
                        )
                    );
                return interaction.showModal(modal);
            }

            if (interaction.customId === 'toggleGoatPayStatus') {
                const statusAtual = configuracao.get('pagamentos.GoatPaySystem') ?? false;
                if (!statusAtual && !GoatPay.getToken()) {
                    return interaction.reply({ content: `${Emojis.get(`negative`)} | Configure a chave da GoatPay antes de ativar o gateway.`, ephemeral: true });
                }
                configuracao.set('pagamentos.GoatPaySystem', !statusAtual);
                return goatPayConfigs(interaction);
            }
        }
    }
};
