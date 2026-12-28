const {
    ModalBuilder,
    TextInputBuilder,
    ActionRowBuilder,
    EmbedBuilder,
    InteractionType,
} = require("discord.js");
const { configuracao, Emojis, refounds, estatisticas } = require("../../DataBaseJson/index");
const { evoPayConfigs } = require("../../Functions/evopayconfig.js");
const EvoPay = require("../../Functions/EvoPayAPI.js");

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function parseValor(txt) {
    const n = Number(String(txt || '').replace(/\s/g, '').replace(/^R\$/i, '').replace(',', '.'));
    return Number.isFinite(n) ? n : NaN;
}

module.exports = {
    name: 'interactionCreate',

    async run(interaction, client) {

        // ───────────────────────── MODAIS ─────────────────────────
        if (interaction.type === InteractionType.ModalSubmit) {

            // Salvar token (valida na API antes de gravar)
            if (interaction.customId === 'modal_set_evopay_token') {
                await interaction.deferReply({ ephemeral: true });
                const token = interaction.fields.getTextInputValue('evopay_token_input').trim();

                if (!UUID_V4.test(token)) {
                    return interaction.editReply({ content: `${Emojis.get(`negative`)} | Token invalido. O token da EvoPay e um UUID (ex: \`550e8400-e29b-41d4-a716-446655440000\`).` });
                }
                try {
                    await EvoPay.buscarSaldo(token, { maxRetries: 0 });
                } catch (error) {
                    return interaction.editReply({ content: `${Emojis.get(`negative`)} | Nao foi possivel validar o token: \`${EvoPay.extractError(error)}\`` });
                }

                configuracao.set('pagamentos.evopaytoken', token);
                return interaction.editReply({ content: `${Emojis.get(`checker`)} | Token da **EvoPay** validado e configurado com sucesso!` });
            }

            // Saque manual da carteira EvoPay
            if (interaction.customId === 'modal_evopay_withdraw') {
                await interaction.deferReply({ ephemeral: true });

                const amount = parseValor(interaction.fields.getTextInputValue('withdraw_amount'));
                const pixKey = interaction.fields.getTextInputValue('withdraw_key').trim();
                const pixType = interaction.fields.getTextInputValue('withdraw_type').trim().toLowerCase();

                if (!(amount > 0)) return interaction.editReply({ content: `${Emojis.get(`negative`)} | Valor invalido.` });
                if (!EvoPay.PIX_TYPES.includes(pixType)) {
                    return interaction.editReply({ content: `${Emojis.get(`negative`)} | Tipo de chave invalido. Use: \`${EvoPay.PIX_TYPES.join(', ')}\`.` });
                }

                try {
                    const r = await EvoPay.criarSaque({ amount, pixKey, pixType });

                    await interaction.editReply({
                        content: `${Emojis.get(`checker`)} | Saque de **R$ ${brl(amount)}** solicitado com sucesso!\nStatus: \`${r?.status || 'PENDING'}\` | Total debitado (com taxa): \`R$ ${brl(r?.amountWithTax ?? amount)}\``
                    });

                    const logContent =
                        `# ${Emojis.get(`saquindin`)} Saque Solicitado - EvoPay\n\n` +
                        `> - **Valor:** R$ ${brl(amount)}\n` +
                        `> - **Chave Pix:** \`${pixKey}\`\n` +
                        `> - **ID:** \`${r?.id || r?.transactionId || 'N/A'}\`\n` +
                        `> - **Data:** <t:${Math.floor(Date.now() / 1000)}:f>\n` +
                        `> - **Status:** \`${r?.status || 'PENDING'}\``;
                    await interaction.user.send({ content: logContent }).catch(() => {
                        console.log(`[EVOPAY] DM fechada para ${interaction.user.tag}`);
                    });
                } catch (error) {
                    const errorMsg = EvoPay.extractError(error);
                    console.error("[EVOPAY WITHDRAW ERROR]:", errorMsg);
                    return interaction.editReply({ content: `${Emojis.get(`negative`)} | Falha ao solicitar saque: \`${errorMsg}\`` });
                }
                return;
            }

            // Reembolso de uma venda paga via EvoPay (envia o valor de volta por saque Pix)
            if (interaction.customId.startsWith('modal_evorefund_')) {
                const id = interaction.customId.slice('modal_evorefund_'.length);
                const confirma = interaction.fields.getTextInputValue('evo_refund_confirm').trim().toLowerCase();
                if (confirma !== 'sim') {
                    return interaction.reply({ content: `${Emojis.get(`negative`)} | Acao nao validada para realizar reembolso.`, ephemeral: true });
                }

                const pixKey = interaction.fields.getTextInputValue('evo_refund_key').trim();
                const pixType = interaction.fields.getTextInputValue('evo_refund_type').trim().toLowerCase();
                if (!pixKey || !EvoPay.PIX_TYPES.includes(pixType)) {
                    return interaction.reply({ content: `${Emojis.get(`negative`)} | Chave/tipo invalido. Tipos aceitos: \`${EvoPay.PIX_TYPES.join(', ')}\`.`, ephemeral: true });
                }

                const refKey = `evopay_${id}`;
                if (refounds.get(refKey)) {
                    return interaction.reply({ content: `${Emojis.get(`negative`)} | Este pagamento ja foi reembolsado (ou esta sendo reembolsado).`, ephemeral: true });
                }

                await interaction.reply({ content: `${Emojis.get(`loading`)} | Estornando pagamento...`, ephemeral: true });

                // trava contra clique duplo
                refounds.set(refKey, 'Reembolsando');
                try {
                    const tx = await EvoPay.consultarCobranca(id);
                    if (!tx || tx.status !== EvoPay.EvoStatus.COMPLETED) {
                        refounds.delete(refKey);
                        return interaction.editReply({ content: `${Emojis.get(`negative`)} | So e possivel reembolsar pagamentos concluidos. Status atual: \`${tx?.status || 'desconhecido'}\`.` });
                    }

                    const saque = await EvoPay.criarSaque({ amount: tx.amount, pixKey, pixType });
                    refounds.set(refKey, 'Reembolsado');

                    // remove a venda das estatisticas (igual a varredura)
                    try {
                        for (const st of estatisticas.fetchAll()) {
                            if (st.data && st.data.idpagamento === id) estatisticas.delete(st.ID);
                        }
                    } catch (e) {}

                    const texto = `${Emojis.get(`checker`)} | Pagamento estornado com sucesso (R$ ${brl(tx.amount)} enviados para \`${pixKey}\`). ( Responsavel: ${interaction.user} )`;
                    await interaction.message?.edit({ content: texto, components: [] }).catch(() => {});
                    await interaction.editReply({ content: texto });

                    try {
                        const logCh = await client.channels.fetch(configuracao.get('ConfigChannels.systemlogs')).catch(() => null);
                        if (logCh) {
                            await logCh.send({ embeds: [new EmbedBuilder()
                                .setColor('#ff0000')
                                .setTitle(`${Emojis.get('negative') || ''} Reembolso realizado (EvoPay)`)
                                .addFields(
                                    { name: `**ID do pagamento**`, value: `\`${id}\``, inline: true },
                                    { name: `**Valor**`, value: `\`R$ ${brl(tx.amount)}\``, inline: true },
                                    { name: `**Saque**`, value: `\`${saque?.id || saque?.transactionId || 'N/A'}\``, inline: true },
                                    { name: `**Responsavel**`, value: `${interaction.user}`, inline: true },
                                )
                                .setTimestamp()] }).catch(() => {});
                        }
                    } catch (e) {}
                } catch (error) {
                    refounds.delete(refKey);
                    const msg = EvoPay.extractError(error);
                    console.error('[EVOPAY REFUND ERROR]:', msg);
                    return interaction.editReply({ content: `${Emojis.get(`negative`)} | Falha ao reembolsar: \`${msg}\`` });
                }
                return;
            }
        }

        // ───────────────────────── BOTOES ─────────────────────────
        if (interaction.isButton()) {

            if (interaction.customId === 'setEvoPayToken') {
                const modal = new ModalBuilder()
                    .setCustomId('modal_set_evopay_token')
                    .setTitle('Configurar EvoPay')
                    .addComponents(
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('evopay_token_input')
                                .setLabel('API TOKEN')
                                .setPlaceholder('550e8400-e29b-41d4-a716-446655440000')
                                .setStyle(2)
                                .setRequired(true)
                        )
                    );
                return interaction.showModal(modal);
            }

            if (interaction.customId === 'requestEvoPayWithdraw') {
                const modal = new ModalBuilder()
                    .setCustomId('modal_evopay_withdraw')
                    .setTitle('Solicitar Saque - EvoPay')
                    .addComponents(
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('withdraw_amount')
                                .setLabel('VALOR (Ex: 100.50)')
                                .setPlaceholder('Quanto deseja sacar?')
                                .setStyle(2)
                                .setRequired(true)
                        ),
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('withdraw_key')
                                .setLabel('CHAVE PIX')
                                .setPlaceholder('Sua chave Pix (telefone: +5511999999999)')
                                .setStyle(2)
                                .setRequired(true)
                        ),
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('withdraw_type')
                                .setLabel('TIPO DE CHAVE')
                                .setPlaceholder('cpf, cnpj, email, phone ou evp')
                                .setStyle(2)
                                .setRequired(true)
                        )
                    );
                return interaction.showModal(modal);
            }

            if (interaction.customId === 'toggleEvoPayStatus') {
                const statusAtual = configuracao.get('pagamentos.EvoPaySystem') ?? false;
                if (!statusAtual && !EvoPay.getToken()) {
                    return interaction.reply({ content: `${Emojis.get(`negative`)} | Configure o token da EvoPay antes de ativar o gateway.`, ephemeral: true });
                }
                configuracao.set('pagamentos.EvoPaySystem', !statusAtual);
                return evoPayConfigs(interaction);
            }

            // Botao "Reembolsar" do log de venda (pagamentos EvoPay)
            if (interaction.customId.startsWith('evorefund_')) {
                const id = interaction.customId.slice('evorefund_'.length);

                if (refounds.get(`evopay_${id}`)) {
                    return interaction.reply({ content: `${Emojis.get(`negative`)} | Este pagamento ja foi reembolsado.`, ephemeral: true });
                }

                // sugestao de chave: documento do pagador (se a EvoPay retornar). Tem que ser rapido (modal precisa abrir em <3s).
                let sugKey = '', sugType = '';
                try {
                    const tx = await EvoPay.consultarCobranca(id, { timeout: 2000, maxRetries: 0 });
                    const doc = String(tx?.payerDocument || '').replace(/\D/g, '');
                    if (doc.length === 11) { sugKey = doc; sugType = 'cpf'; }
                    else if (doc.length === 14) { sugKey = doc; sugType = 'cnpj'; }
                } catch (e) {}

                const keyInput = new TextInputBuilder()
                    .setCustomId('evo_refund_key')
                    .setLabel('Chave Pix do cliente (destino)')
                    .setPlaceholder('CPF, CNPJ, e-mail, +55... ou chave aleatoria')
                    .setStyle(2)
                    .setRequired(true);
                if (sugKey) keyInput.setValue(sugKey);

                const typeInput = new TextInputBuilder()
                    .setCustomId('evo_refund_type')
                    .setLabel('Tipo da chave')
                    .setPlaceholder('cpf, cnpj, email, phone ou evp')
                    .setStyle(2)
                    .setRequired(true);
                if (sugType) typeInput.setValue(sugType);

                const modal = new ModalBuilder()
                    .setCustomId(`modal_evorefund_${id}`)
                    .setTitle('Estorno de pagamento')
                    .addComponents(
                        new ActionRowBuilder().addComponents(keyInput),
                        new ActionRowBuilder().addComponents(typeInput),
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder()
                                .setCustomId('evo_refund_confirm')
                                .setLabel('Confirmacao de estorno')
                                .setPlaceholder(`digite 'sim' para confirmar.`)
                                .setStyle(2)
                                .setRequired(true)
                        )
                    );
                return interaction.showModal(modal);
            }
        }
    }
};
