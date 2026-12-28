// Open Notifications: queda de conexão com o Discord (o aviso sai quando a conexão/Dashboard voltar, via fila em disco).
const { notify } = require('../../Lib/DashboardNotifications');
module.exports = {
    name: 'shardDisconnect',
    run: async (event, shardId, client) => {
        try {
            const code = event && event.code != null ? event.code : 'desconhecido';
            notify({
                client, eventId: `bot:disconnect:${client.user && client.user.id}:${shardId}:${Math.floor(Date.now() / 60000)}`,
                category: 'bots', type: 'bot.disconnected', status: 'OFFLINE', priority: 'urgent',
                title: 'Bot desconectado do Discord', message: `Conexão perdida (código ${code}). O bot tenta reconectar sozinho.`,
                entityType: 'bot', entityId: client.user && client.user.id, metadata: { shard: shardId, code },
            });
        } catch (e) {}
    },
};
