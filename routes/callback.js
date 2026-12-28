const { EmojisHelper: Emojis } = require("../DataBaseJson");
const { Router } = require("express");
const router = Router();
const discordOauth = require("discord-oauth2");
const oauth = new discordOauth();
const requestIp = require("request-ip");
const axios = require("axios");
const { JsonDatabase } = require("wio.db");
const { EmbedBuilder } = require("discord.js");
const fs = require("fs");
const path = require("path");
const auth02 = require("../Lib/Auth02Client");


const users = new JsonDatabase({ databasePath: "./DataBaseJson/users.json" });
const configAuth02Path = path.join(__dirname, "..", "DataBaseJson", "configauth02api.json");
const configGeralPath = path.join(__dirname, "..", "DataBaseJson", "configauth.json");



// ── Helpers usados no callback de verificacao ───────────────────────────────
function getCreationDate(userId) {
    // Snowflake do Discord -> data de criacao (epoch do Discord: 2015-01-01)
    return new Date(Number((BigInt(userId) >> 22n) + 1420070400000n));
}

function getTempoDesdeCriacao(data) {
    const diffMs = Date.now() - data.getTime();
    const dias = Math.floor(diffMs / 86400000);
    if (dias < 1) return "menos de 1 dia";
    if (dias < 30) return `${dias} dia${dias > 1 ? "s" : ""}`;
    const meses = Math.floor(dias / 30);
    if (meses < 12) return `${meses} ${meses > 1 ? "meses" : "mes"}`;
    const anos = Math.floor(dias / 365);
    return `${anos} ano${anos > 1 ? "s" : ""}`;
}

function parseUserAgent(ua) {
    if (!ua) return "Desconhecido";
    let so = "Desconhecido";
    if (/Windows/i.test(ua)) so = "Windows";
    else if (/Android/i.test(ua)) so = "Android";
    else if (/iPhone|iPad|iOS/i.test(ua)) so = "iOS";
    else if (/Mac OS X|Macintosh/i.test(ua)) so = "macOS";
    else if (/Linux/i.test(ua)) so = "Linux";
    let nav = "Navegador desconhecido";
    if (/Edg\//i.test(ua)) nav = "Edge";
    else if (/OPR\/|Opera/i.test(ua)) nav = "Opera";
    else if (/Firefox/i.test(ua)) nav = "Firefox";
    else if (/Chrome/i.test(ua)) nav = "Chrome";
    else if (/Safari/i.test(ua)) nav = "Safari";
    return `${nav} em ${so}`;
}

router.get("/auth02/verify", async (req, res) => {
    const ip = requestIp.getClientIp(req);
    const { code } = req.query;

    if (!code) {
        return res.status(400).send("Codigo de autenticacao ausente.");
    }

    try {
        
        if (!fs.existsSync(configAuth02Path)) {
            return res.status(500).send("Configuracao do Bot Auth02 nao encontrada.");
        }
        const authData = JSON.parse(fs.readFileSync(configAuth02Path, "utf-8"));
        
        
        const configGeral = JSON.parse(fs.readFileSync(configGeralPath, "utf-8"));

        // Este caminho é o legado (credenciais guardadas NO bot). No fluxo atual o segredo fica só na Dashboard,
        // que é quem recebe /auth02/verify. Sem client_id/secret locais não há o que trocar: nunca enviar "undefined" ao Discord.
        if (!authData.bot_id || !authData.secret || !authData.token) {
            console.error("Callback Auth02 (bot): credenciais OAuth2 locais ausentes; a verificação é concluída pela Dashboard. Gere um novo botão de verificação.");
            return res.status(410).send("Este endereço de verificação não é mais usado. Peça um novo botão de verificação à administração do servidor.");
        }

        // O redirect_uri da TROCA do code precisa ser idêntico ao da AUTORIZAÇÃO. A autorização é gerada por
        // Auth02Client.authorizeLink() a partir do link.json; por isso a troca usa a mesma função (fonte única).
        // Só se a Dashboard não estiver configurada cai no domínio público/host desta requisição.
        let oauthRedirectUri = auth02.redirectUrl();
        let publicBase = oauthRedirectUri ? new URL(oauthRedirectUri).origin : "";
        if (!oauthRedirectUri) {
            publicBase = String(process.env.DASHBOARD_PUBLIC_URL || `https://${req.get("host") || ""}`).trim().replace(/\/+$/, "");
            if (!publicBase || !/^https:\/\//i.test(publicBase)) {
                return res.status(500).send("Domínio público inválido. Configure o link.json com o domínio HTTPS da Dashboard.");
            }
            oauthRedirectUri = `${publicBase}${auth02.VERIFY_PATH}`;
        }
        const tokenResponse = await axios.post(
            'https://discord.com/api/oauth2/token',
            new URLSearchParams({
                client_id: authData.bot_id,
                client_secret: authData.secret,
                code,
                grant_type: 'authorization_code',
                redirect_uri: oauthRedirectUri,
                scope: 'identify guilds.join'
            }),
            { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
        );

        const tokenData = tokenResponse.data;

        
        const userResponse = await axios.get('https://discord.com/api/users/@me', {
            headers: { Authorization: `Bearer ${tokenData.access_token}` }
        });

        const user = userResponse.data;
        const dataCriacao = getCreationDate(user.id);
        const idadeConta = getTempoDesdeCriacao(dataCriacao);
        const userAgent = req.get('User-Agent') || "";
        const dispositivo = parseUserAgent(userAgent);

        
        await users.set(user.id, {
            username: user.username,
            accessToken: tokenData.access_token,
            refreshToken: tokenData.refresh_token,
            date: new Date().toISOString()
        });

        
        
        
        try {
            await axios.put(
                `https://discord.com/api/v10/guilds/${configGeral.guild_id}/members/${user.id}/roles/${configGeral.role}`,
                {},
                { headers: { Authorization: `Bot ${authData.token}` } } 
            );
        } catch (roleErr) {
            console.error("Erro ao adicionar cargo:", roleErr.response?.data || roleErr.message);
        }

        
        if (configGeral.webhook_logs) {
            const embed = {
                title: `${Emojis.get('checker') || ''} | Usuario Verificado (Auth02)`,
                color: 0x0cd4cc,
                fields: [
                    { name: `${Emojis.get('_multi_silueta_emoji') || ''} Usuario`, value: `<@${user.id}> (\`${user.id}\`)`, inline: true },
                    { name: `${Emojis.get('planet') || ''} IP`, value: `||${ip}||`, inline: true },
                    { name: `${Emojis.get('date_emoji') || ''} Conta Criada`, value: `\`ha ${idadeConta}\``, inline: true },
                    { name: `${Emojis.get('command_emoji') || ''} Dispositivo`, value: `\`${dispositivo}\``, inline: false }
                ],
                timestamp: new Date()
            };

            await axios.post(configGeral.webhook_logs, {
                content: `${Emojis.get('_notify_emoji') || ''} Novo usuario autenticado: <@${user.id}>`,
                embeds: [embed]
            });
        }

        return res.redirect(`${publicBase}/sucesso`);
    } catch (err) {
        console.error("Erro no callback Auth02:", err.response?.data || err.message);
        if (!res.headersSent) return res.status(500).send("Falha ao concluir a verificação OAuth2. Confira os logs da aplicação.");
    }
});

module.exports = router;