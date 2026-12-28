const { configuracao, EmojisHelper } = require("../../DataBaseJson");
const { res } = require("../../res");

const Emojis = EmojisHelper;

module.exports = {
    name: 'guildMemberAdd',
    run: async (member, client) => {
        try {
            const testando = configuracao.get(`ConfigChannels.entradas`);
            const canal_logs = member.guild.channels.cache.get(testando);
            if (canal_logs) {

            const nomeUsuario = member.user.username;
            const dataCriacao = new Date(member.user.createdAt.setHours(0, 0, 0, 0));
            const dataAtual = new Date();
            const diffEmMilissegundos = Math.abs(dataAtual - dataCriacao);
            const diffEmDias = Math.floor(diffEmMilissegundos / (1000 * 60 * 60 * 24));
            const tempoNoDiscord = `${diffEmDias} dias no Discord`;

            let tipoLink = "Vanity URL ou convite de uso unico.";
            if (nomeUsuario.includes(member.guild.name)) {
                tipoLink = "Vanity URL ou convite de uso unico.";
            } else if (member.user.bot) {
                tipoLink = "Convite de bot";
            } else {
                if (nomeUsuario.match(/discord\.gg\/[a-zA-Z0-9]+/i)) {
                    tipoLink = "Convite personalizado.";
                } else if (nomeUsuario.match(/discord.com\/invite\/[a-zA-Z0-9]+/i)) {
                    tipoLink = "Convite personalizado.";
                } else if (nomeUsuario.match(/[a-zA-Z0-9]+#[0-9]{4}/)) {
                    tipoLink = "Convite direto de servidor.";
                }
            }

            const iconEntrada = Emojis.get('members') || Emojis.get('_people_emoji') || '';

            const containerContent = res.main(
                { type: 10, content: `**${iconEntrada} Entrada**` },
                { type: 14 },
                { type: 10, content: `> **Usuario:** ${member}\n> **Tempo de conta:** ${tempoNoDiscord}\n> **Origem provavel:** ${tipoLink}` }
            ).with({});

            canal_logs.send(containerContent);
            }
        } catch (error) {
        }

        try {
            const cargoID = configuracao.get(`ConfigRoles.cargomembro`);
            const cargo = member.guild.roles.cache.get(cargoID);
            if (cargo) await member.roles.add(cargo);
            else console.error("Cargo nao encontrado.");
        } catch (error) {
        }

        try {
            await require("../../Functions/BemVindoVisual").enviarBoasVindas(member, client);
        } catch (error) {
            console.error("[BoasVindas]", error.message);
        }

        const iconAntiFake = Emojis.get('forbidden') || Emojis.get('negative') || '';

        const blacklistNomes = configuracao.get(`AntiFake.nomes`)

        if (blacklistNomes !== null && Array.isArray(blacklistNomes)) {

            const contemNome = blacklistNomes.some(nome => member.user.username.includes(nome))

            if (contemNome) {

                await member.kick()

                const containerContent = res.main(
                    { type: 10, content: `**${iconAntiFake} Anti-Fake**` },
                    { type: 14 },
                    { type: 10, content: `> **Usuario:** ${member.user.username} \`(${member.user.id})\`\n> **Motivo:** Nome \`${member.user.username}\` esta na blacklist.\n> **Conta criada:** <t:${Math.ceil(member.user.createdTimestamp / 1000)}:R>` }
                ).with({});

                try {
                    const channela = client.channels.cache.get(configuracao.get(`ConfigChannels.entradas`));
                    if (channela) channela.send(containerContent);
                } catch (error) {

                }

            }


        }

        const statusBlacklist = configuracao.get(`AntiFake.status`)

        if (statusBlacklist !== null && Array.isArray(statusBlacklist)) {

            try {
                await member.fetch(true)
                const presence = member.presence
                const customStatusActivity = presence?.activities?.find(activity => activity.type === 4);
                const customStatusState = customStatusActivity ? customStatusActivity.state : null;

                const contemNome = customStatusState ? statusBlacklist.some(nome => customStatusState.includes(nome)) : false;
                if (contemNome) {

                    await member.kick()

                    const containerContent = res.main(
                        { type: 10, content: `**${iconAntiFake} Anti-Fake**` },
                        { type: 14 },
                        { type: 10, content: `> **Usuario:** ${member.user.username} \`(${member.user.id})\`\n> **Motivo:** Status \`${customStatusState}\` esta na blacklist.\n> **Conta criada:** <t:${Math.ceil(member.user.createdTimestamp / 1000)}:R>` }
                    ).with({});

                    try {
                        const channela = client.channels.cache.get(configuracao.get(`ConfigChannels.entradas`));
                        if (channela) channela.send(containerContent);
                    } catch (error) {

                    }

                }
            } catch (error) {

            }
        }

        const diasMinimos = configuracao.get(`AntiFake.diasminimos`)

        if (diasMinimos !== null) {

            const diasDecorridos = Math.floor((Date.now() - member.user.createdTimestamp) / (1000 * 60 * 60 * 24));

            if (diasDecorridos < diasMinimos) {
                await member.kick()

                const containerContent = res.main(
                    { type: 10, content: `**${iconAntiFake} Anti-Fake**` },
                    { type: 14 },
                    { type: 10, content: `> **Usuario:** ${member.user.username} \`(${member.user.id})\`\n> **Motivo:** Conta com apenas \`${diasDecorridos}\` dia(s), abaixo do minimo (\`${diasMinimos}\`).\n> **Conta criada:** <t:${Math.ceil(member.user.createdTimestamp / 1000)}:R>` }
                ).with({});

                try {
                    const channela = client.channels.cache.get(configuracao.get(`ConfigChannels.entradas`));
                    if (channela) channela.send(containerContent);
                } catch (error) {

                }


            }
        }
    }
}
