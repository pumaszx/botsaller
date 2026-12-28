// Open Notifications: conexão com o Discord restabelecida.
const { notify } = require('../../Lib/DashboardNotifications');
module.exports = {
    name: 'shardResume',
    run: async (shardId, replayedEvents, client) => {
        try {
            notify({
                client, eventId: `bot:resume:${client.user && client.user.id}:${shardId}:${Math.floor(Date.now() / 60000)}`,
                category: 'bots', type: 'bot.reconnected', status: 'ONLINE', priority: 'normal',
                title: 'Bot reconectado', message: 'A conexão com o Discord foi restabelecida.',
                entityType: 'bot', entityId: client.user && client.user.id, metadata: { shard: shardId },
            });
        } catch (e) {}
    },
};
