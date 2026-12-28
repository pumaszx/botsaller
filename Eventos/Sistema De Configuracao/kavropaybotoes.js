const {
    ModalBuilder,
    TextInputBuilder,
    ActionRowBuilder,
    InteractionType,
} = require("discord.js");
const { configuracao, Emojis } = require("../../DataBaseJson/index");
const { kavroPayConfigs } = require("../../Functions/kavropayconfig.js");
const KavroPay = require("../../Functions/KavroPayAPI.js");

module.exports = {
    name: 'interactionCreate',

    async run(interaction, client) {

        // ───────────────────────── MODAIS ─────────────────────────
        if (interaction.type === InteractionType.ModalSubmit) {

            // Salvar chave (valida na API antes de gravar)
            if (interaction.customId === 'modal_set_kavropay_token') {
                await interaction.deferReply({ ephemeral: true });
                const token = interaction.fields.getTextInputValue('kavropay_token_input').trim();

                if (!KavroPay.isValidKeyFormat(token)) {
                    return interaction.editReply({ content: `${Emojis.get(`negative`)} | Chave invalida. A chave da KavroPay comeca com \`kvk_live_\` ou \`sk_live_\` (producao) e \`kvk_test_\` ou \`sk_test_\` (sandbox).` });
                }
                try {
                    await KavroPay.buscarSaldo(token, { maxRetries: 0 });
                } catch (error) {
                    const st = error?.response?.status;
                    const dica = st === 403 ? `\nA chave precisa dos escopos \`payments:write\` e \`payments:read\`.` : '';
                    return interaction.editReply({ content: `${Emojis.get(`negative`)} | Nao foi possivel validar a chave: \`${KavroPay.extractError(error)}\`${dica}` });
                }

                configuracao.set('pagamentos.kavropaytoken', token);
                const aviso = KavroPay.isTestKey(token) ? `\n${Emojis.get(`warn_emoji`) || ''} Essa e uma chave de **sandbox**: os pagamentos nao sao reais.` : '';
                return interaction.editReply({ content: `${Emojis.get(`checker`)} | Chave da **KavroPay** validada e configurada com sucesso!${aviso}` });
            }
        }

        // ───────────────────────── BOTOES ─────────────────────────
        if (interaction.isButton()) {

            if (interaction.customId === 'setKavroPayToken') {
                const modal = new ModalBuilder()
                    .setCustomId('modal_set_kavropay_token')
                    .setTitle('Configurar KavroPay')
                    .addComponents(
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('kavropay_token_input')
                                .setLabel('CHAVE DA API (SECRET KEY)')
                                .setPlaceholder('kvk_live_...')
                                .setStyle(2)
                                .setRequired(true)
                        )
                    );
                return interaction.showModal(modal);
            }

            if (interaction.customId === 'toggleKavroPayStatus') {
                const statusAtual = configuracao.get('pagamentos.KavroPaySystem') ?? false;
                if (!statusAtual && !KavroPay.getToken()) {
                    return interaction.reply({ content: `${Emojis.get(`negative`)} | Configure a chave da KavroPay antes de ativar o gateway.`, ephemeral: true });
                }
                configuracao.set('pagamentos.KavroPaySystem', !statusAtual);
                return kavroPayConfigs(interaction);
            }
        }
    }
};
