// Open Notifications: bot online + encerramento controlado. Falha aqui nunca derruba o bot.
const { notify, flush } = require('../../Lib/DashboardNotifications');

let signalsBound = false;
function bindShutdown(client) {
    if (signalsBound) return;
    signalsBound = true;
    let leaving = false;
    for (const sig of ['SIGTERM', 'SIGINT']) {
        process.on(sig, () => {
            if (leaving) return;
            leaving = true;
            try {
                // Id por minuto: um reinício repetido no mesmo minuto não gera avisos duplicados.
                notify({
                    client, eventId: `bot:offline:${client.user && client.user.id}:${Math.floor(Date.now() / 60000)}`,
                    category: 'bots', type: 'bot.offline', status: 'OFFLINE', priority: 'urgent',
                    title: 'Bot desligado', message: `O bot recebeu ${sig} (reinício ou parada).`,
                    entityType: 'bot', entityId: client.user && client.user.id,
                });
            } catch (e) {}
            // Tenta enviar na hora (máx. 3 s). O que não sair fica na fila em disco e vai no próximo start.
            Promise.race([flush(), new Promise((r) => setTimeout(r, 3000))]).finally(() => process.exit(0));
        });
    }
}

module.exports = {
    name: 'ready',
    once: true,
    run: async (client) => {
        try {
            notify({
                client, eventId: `bot:online:${client.user.id}:${Math.floor(Date.now() / 60000)}`,
                category: 'bots', type: 'bot.online', status: 'ONLINE', priority: 'low',
                title: 'Bot online', message: 'O bot iniciou e está conectado ao Discord.',
                entityType: 'bot', entityId: client.user.id,
            });
            bindShutdown(client);
        } catch (e) {}
    },
};
