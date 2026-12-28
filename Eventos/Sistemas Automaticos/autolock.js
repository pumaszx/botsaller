const { ChannelType, Permissions, EmbedBuilder, ActionRowBuilder, ButtonBuilder } = require('discord.js');
const { eAuto } = require("../../Functions/EmojiAuto");
const schedule = require('node-schedule');
const moment = require('moment-timezone');
const fs = require('fs');
const path = require('path');
const { configuracao } = require("../../DataBaseJson");
const LS = require("../../Functions/LockSystem");
const automaticosPath = path.resolve(__dirname, '../../DataBaseJson/autolock.json');


function readAutomaticos() {
    if (fs.existsSync(automaticosPath)) {
        const rawData = fs.readFileSync(automaticosPath);
        return JSON.parse(rawData);
    }
    return {};
}


const convertToCronExpression = (time) => {
    const [hour, minute] = time.split(':');
    return `${minute} ${hour} * * *`;
};


function scheduleJobs(client, automaticos) {
    
    const existingJobs = schedule.scheduledJobs;
    for (const job in existingJobs) {
        existingJobs[job].cancel();
    }

    console.log("Agendando tarefas no horario de Brasilia:", moment().tz("America/Sao_Paulo").format("YYYY-MM-DD HH:mm:ss"));

    for (const guildId in automaticos) {
        const { abrir: lockTime, fechar: unlockTime, channels } = automaticos[guildId];

        channels.forEach(async (channelId) => {
            const lockTimeExpression = convertToCronExpression(lockTime);
            const unlockTimeExpression = convertToCronExpression(unlockTime);

            
            schedule.scheduleJob({ rule: lockTimeExpression, tz: 'America/Sao_Paulo' }, async () => {
                const guild = client.guilds.cache.get(guildId);
                if (!guild) return;

                const channel = guild.channels.cache.get(channelId);
                if (!channel || channel.type !== ChannelType.GuildText) return;

                try {
                    const { anterior } = await LS.bloquear(channel, { motivo: 'Bloqueio automatico por horario', autor: 'Sistema' });

                    let messagesDeleted = 0;
                    let fetched;
                    do {
                        fetched = await channel.messages.fetch({ limit: 100 });
                        messagesDeleted += fetched.size;
                        await channel.bulkDelete(fetched);
                    } while (fetched.size >= 2);

                    await channel.send(LS.montarMensagem({
                        tipo: 'lock', canal: channel, moderador: 'Sistema automático',
                        motivo: 'Bloqueio automático por horário',
                        anterior: anterior === 't' ? 't' : 'n', bloqueadoEm: Math.floor(Date.now() / 1000),
                        extra: `Reabre automaticamente às **${unlockTime}**. ${messagesDeleted ? `(${messagesDeleted} mensagens limpas)` : ''}`.trim(),
                    }));
                } catch (error) {
                    console.error("Erro ao bloquear canal:", error);
                }
            });

            
            schedule.scheduleJob({ rule: unlockTimeExpression, tz: 'America/Sao_Paulo' }, async () => {
                const guild = client.guilds.cache.get(guildId);
                if (!guild) return;

                const channel = guild.channels.cache.get(channelId);
                if (!channel || channel.type !== ChannelType.GuildText) return;

                try {
                    await channel.permissionOverwrites.edit(guild.roles.everyone, {
                        SendMessages: true
                    });

                    let messagesDeleted = 0;
                    await channel.messages.fetch().then(messages => {
                        messagesDeleted = messages.size;
                        channel.bulkDelete(messages);
                    });

                    await channel.send(LS.montarMensagem({
                        tipo: 'unlock', canal: channel, moderador: 'Sistema automático',
                        motivo: 'Liberação automática por horário',
                        extra: `Fecha automaticamente às **${lockTime}**.`,
                    }));
                } catch (error) {
                    console.error("Erro ao desbloquear canal:", error);
                }
            });
        });
    }
}

module.exports = {
    name: "ready",
    run: async (client) => {
        let automaticos = readAutomaticos();
        scheduleJobs(client, automaticos);

        
        fs.watch(automaticosPath, (eventType, filename) => {
            if (eventType === 'change') {
                automaticos = readAutomaticos();
                scheduleJobs(client, automaticos);
            }
        });
    }
};
