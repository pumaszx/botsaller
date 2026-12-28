const { EmojisHelper: Emojis } = require("../DataBaseJson");
const { EmbedBuilder } = require('discord.js');
const { carrinhos, pagamentos, configuracao } = require('../DataBaseJson');
const MensagensBot = require('./MensagensBot');

// Rastreia os carrinhos que ja receberam aviso de inatividade
const avisosEnviados = new Set();

function CloseThreds(client) {
    client.guilds.cache.forEach((guild) => {
        const hilos = guild.channels.cache.filter((channel) => {
            return channel.isThread() && channel.name.includes('🛒');
        });

        hilos.forEach(async element => {
            try {
                const carrinho = carrinhos.get(element.id);
                if (!carrinho) return; // Sem dados, ignora

                const lastActivity = carrinho.lastActivity || carrinho.criadoEm || element._createdTimestamp;
                const inatividade = Date.now() - lastActivity;
                const DEZ_MINUTOS = 10 * 60 * 1000;
                const DOZE_MINUTOS = 12 * 60 * 1000;

                // Entre 10 e 12 minutos: manda aviso de inatividade (uma vez so)
                if (inatividade >= DEZ_MINUTOS && inatividade < DOZE_MINUTOS && !avisosEnviados.has(element.id)) {
                    avisosEnviados.add(element.id);

                    const texto = element.name;
                    const partes = texto.split('・');
                    const userId = partes[partes.length - 1];

                    try {
                        const user = await client.users.fetch(userId);
                        // Mensagem personalizavel em /panel > Personalizar > Mensagens do Bot (Components V2)
                        if (MensagensBot.ativa('carrinho_inatividade_aviso')) {
                            await user.send(MensagensBot.montar('carrinho_inatividade_aviso', MensagensBot.varsBase({ guild, user })));
                        }
                    } catch (e) {}

                    return; // Aguarda 2 min antes de fechar
                }

                // Apos 12 minutos sem atividade: fecha o carrinho
                if (inatividade >= DOZE_MINUTOS) {
                    avisosEnviados.delete(element.id);
                    pagamentos.delete(element.id);
                    carrinhos.delete(element.id);

                    const texto = element.name;
                    const partes = texto.split('・');
                    const userId = partes[partes.length - 1];

                    // DM de fechamento
                    try {
                        const user = await client.users.fetch(userId);
                        if (MensagensBot.ativa('carrinho_inatividade_fechado')) {
                            await user.send(MensagensBot.montar('carrinho_inatividade_fechado', MensagensBot.varsBase({ guild, user })));
                        }
                    } catch (e) {}

                    // Log do servidor
                    try {
                        const channela = await client.channels.fetch(configuracao.get('ConfigChannels.logpedidos'));
                        if (channela) {
                            const embed = new EmbedBuilder()
                                .setColor(configuracao.get('Cores.Erro') || '#ff0000')
                                .setTitle('Carrinho expirado.')
                                .setDescription(`O carrinho de <@!${userId}> foi fechado por inatividade (12 minutos).`);
                            await channela.send({ embeds: [embed] });
                        }
                    } catch (e) {}

                    try {
                        require('../Lib/DashboardNotifications').notify({
                            client, eventId: `cart:expired:${element.id}`,
                            category: 'payments', type: 'cart.expired', status: 'EXPIRED', priority: 'low',
                            title: 'Carrinho expirado', message: 'Um carrinho foi fechado após 12 minutos sem atividade, sem pagamento.',
                            entityType: 'order', entityId: element.id,
                        });
                    } catch (e) {}

                    // Deleta o thread
                    try { await element.delete(); } catch (e) {}
                }
            } catch (err) {}
        });
    });
}

module.exports = { CloseThreds };
