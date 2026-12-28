// Varredura anti-fraude da EvoPay: detecta depositos com estorno (WAITING_FOR_REFUND / REFUNDED)
// feitos fora do bot (ex.: pelo painel da EvoPay) e avisa no canal de logs.
const { EmbedBuilder } = require('discord.js');
const { Emojis } = require('../DataBaseJson');
const EvoPay = require('./EvoPayAPI');

async function varrerEvoPay({ systemLogsChannel, refoundsDB, estatisticas, enviarMensagem }) {
    if (!EvoPay.isConfigured()) return;

    await enviarMensagem(systemLogsChannel, new EmbedBuilder()
        .setColor('#1c44ff')
        .setAuthor({ name: `Sistema Anti-Fraude (EvoPay)` })
        .setDescription(`Seu BOT esta realizando uma varredura nos pagamentos da **EvoPay** para verificar a existencia de estornos e reembolsos.`)
        .setTimestamp());

    try {
        let achou = 0;
        for (const status of [EvoPay.EvoStatus.WAITING_FOR_REFUND, EvoPay.EvoStatus.REFUNDED]) {
            for (let page = 1; page <= 5; page++) {
                const r = await EvoPay.listarTransacoes({ type: 'DEPOSIT', status, page, limit: 100 });
                const lista = r?.transactions || [];
                for (const tx of lista) {
                    const key = `evopay_${tx.id}`;
                    if (await refoundsDB.get(key)) continue;
                    await refoundsDB.set(key, status === EvoPay.EvoStatus.REFUNDED ? 'Reembolsado' : 'Aguardando estorno');
                    achou++;

                    await enviarMensagem(systemLogsChannel, new EmbedBuilder()
                        .setColor('#ff0000')
                        .setTitle(`${Emojis.get('alerta')} Reembolso Detectado (EvoPay)`)
                        .setDescription(`Um estorno foi detectado no sistema de pagamentos da EvoPay.`)
                        .addFields(
                            { name: `**ID do pagamento**`, value: `\`${tx.id}\``, inline: true },
                            { name: `**Valor**`, value: `\`R$ ${Number(tx.amount).toFixed(2)}\``, inline: true },
                            { name: `**Status**`, value: `\`${tx.status}\``, inline: true },
                            { name: `**Pagador**`, value: `\`${tx.payerName || 'N/A'}\``, inline: true },
                            { name: `**Data**`, value: `<t:${Math.ceil(new Date(tx.createdAt).getTime() / 1000)}:R>`, inline: true },
                        ));

                    for (const st of estatisticas.fetchAll()) {
                        if (st.data && st.data.idpagamento === tx.id) {
                            estatisticas.delete(st.ID);
                            console.log(`Estatistica do pagamento ${tx.id} removida devido a reembolso (EvoPay).`);
                        }
                    }
                }
                if (page >= (r?.pages || 1)) break;
            }
        }
        if (!achou) console.log('Nenhum reembolso detectado na EvoPay.');
    } catch (error) {
        console.error('Erro ao verificar reembolsos da EvoPay:', EvoPay.extractError(error));
        await enviarMensagem(systemLogsChannel, new EmbedBuilder().setColor('Red').setDescription(`:x: Erro ao verificar reembolsos da EvoPay: \`${EvoPay.extractError(error)}\``));
    }
}

module.exports = { varrerEvoPay };
