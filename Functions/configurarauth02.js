const auth02 = require("../Lib/Auth02Client");
const { eAutoRaw } = require("./EmojiAuto");
const { Emojis, configuracao } = require("../DataBaseJson");
const { res } = require("../res");
const Auth02Mensagem = require("./Auth02Mensagem");

const E = (nome) => {
    try { return Emojis.get(nome) || ""; } catch { return ""; }
};

function emojiObj(nome) {
    const m = /^<(a?):([^:>]+):(\d+)>$/.exec(E(nome));
    return m ? { id: m[3], name: m[2], animated: m[1] === "a" } : undefined;
}

function botao({ label, id, estilo = 2, emoji, desabilitado = false, url }) {
    const b = { type: 2, style: url ? 5 : estilo, label };
    if (url) b.url = url; else b.custom_id = id;
    const e = emoji ? emojiObj(emoji) : undefined;
    if (e) b.emoji = e; else b.emoji = eAutoRaw(b);
    if (desabilitado) b.disabled = true;
    return b;
}

const linha = (...c) => ({ type: 1, components: c });
const ok = (v) => `${E(v ? "ligado" : "desligado")} ${v ? "Sim" : "Nao"}`;

async function auth02api(interaction) {
    // Nunca quebra por arquivo ausente/vazio/corrompido: sem config, o painel abre com tudo "pendente".
    const config = Auth02Mensagem.lerConfig() || {};
    const botID = config.bot_id || null;
    const isVerificacaoAtiva = configuracao.get("Verificacaobrigatoria") === "true";

    let totalMembros = 0;
    let redirectStatus = null;
    let redirectEsperado = null;
    let apiOnline = null;
    let instalacao = null;
    if (botID) {
        const info = await auth02.call("info", { bot_id: botID, check_redirect: true }, 8000);
        apiOnline = !!info.ok;
        if (info.ok) {
            totalMembros = info.data.membros || 0;
            redirectStatus = info.data.redirect_status || null;
            redirectEsperado = info.data.redirect_uri || null;
            instalacao = info.data.instalacao || null;
        } else {
            console.error("[Auth02] Erro ao buscar info na API:", info.data && info.data.message);
        }
    }

    // Diagnostico do OAuth2: o que este bot envia ao Discord x o que a Dashboard espera x o que esta cadastrado no app.
    const redirectLocal = auth02.redirectUrl();
    let diagRedirect = "";
    if (redirectLocal && redirectEsperado && redirectEsperado !== redirectLocal) {
        diagRedirect = `\n> ${E("warn_emoji")} **Dominio divergente:** este bot gera \`${redirectLocal}\`, mas a Dashboard espera \`${redirectEsperado}\`. Atualize o link.json deste bot.`;
    } else if (redirectStatus === "missing") {
        diagRedirect = `\n> ${E("warn_emoji")} **Redirect nao cadastrado:** adicione a URL acima em **OAuth2 > Redirects** da aplicacao no Discord Developer Portal.`;
    } else if (redirectStatus === "ok") {
        diagRedirect = `\n> ${E("checker")} Redirect cadastrado no Discord.`;
    } else if (botID && apiOnline === false) {
        diagRedirect = `\n> ${E("warn_emoji")} Nao foi possivel falar com a Dashboard agora. As informacoes acima podem estar desatualizadas.`;
    }

    // Aviso: aplicacao privada ou com Code Grant nao pode ser adicionada a nenhum servidor (o Discord recusa o convite)
    if (instalacao && instalacao.bloqueio === "privado") {
        diagRedirect += `\n> ${E("warn_emoji")} **Bot privado:** em discord.com/developers/applications/${botID}/bot ligue **Public Bot**, senao o Discord nao deixa adicionar o bot a nenhum servidor.`;
    } else if (instalacao && instalacao.bloqueio === "code_grant") {
        diagRedirect += `\n> ${E("warn_emoji")} **OAuth2 Code Grant ativo:** em discord.com/developers/applications/${botID}/bot desligue **Requires OAuth2 Code Grant**, senao o bot nao pode ser adicionado.`;
    }

    // Resumo da mensagem publica
    let modoMsg = "Container";
    let personalizada = false;
    try {
        modoMsg = require("./ModoPublico").modo("verificacao") === "embed" ? "Embed" : "Container";
        personalizada = require("./MensagensBot").personalizada(Auth02Mensagem.ID_MSG);
    } catch { /* resumo e opcional */ }
    const enviadas = Auth02Mensagem.enviados().length;

    const status = botID ? `${E("ligado")} Ativo` : `${E("desligado")} Pendente`;
    const cargo = config.role_id ? `<@&${config.role_id}>` : "`Nao definido`";
    const webhook = config.webhook_logs ? `${E("checker")} Configurado` : `${E("negative")} Nao configurado`;

    const rowAdicionar = linha(botID
        ? botao({ label: "Adicionar Bot", url: `https://discord.com/oauth2/authorize?client_id=${botID}&permissions=268435457&scope=bot` })
        : botao({ label: "Adicionar Bot", id: "auth02_sem_bot", desabilitado: true }));
    const rowVoltar = linha(botao({ label: "Voltar ao Menu Principal", id: "voltar00", estilo: 2, emoji: "_back_emoji" }));

    const payload = res.main(
        { type: 10, content: "-# Painel > Flux Cloud > Auth" },
        { type: 14 },
        { type: 10, content: `## ${E("paneloauth02")} Gestao Auth02` },
        { type: 10, content: "> Verificacao OAuth2 do seu servidor: envie o painel de verificacao, personalize o visual e acompanhe os membros verificados." },
        { type: 14 },
        {
            type: 10,
            content: `### Sistema\n`
                + `> **Bot Auth02:** ${botID ? `<@${botID}>` : "`Nenhum bot vinculado`"}\n`
                + `> **Status:** ${status}\n`
                + `> **Verificados:** \`${totalMembros}\` usuarios\n`
                + `> **Cargo de verificado:** ${cargo}\n`
                + `> **Verificacao obrigatoria:** ${ok(isVerificacaoAtiva)}\n`
                + `> **Logs (webhook):** ${webhook}`
        },
        { type: 14 },
        {
            type: 10,
            content: `### Mensagem de verificacao\n`
                + `> **Formato:** \`${modoMsg}\` | **Visual:** ${personalizada ? "Personalizado" : "Padrao"} | **Enviadas:** \`${enviadas}\``
        },
        { type: 14 },
        { type: 10, content: `### Conexao\n> **Redirect (OAuth2):** \`${redirectLocal || "Dashboard nao configurada"}\`${diagRedirect}` },
        { type: 14 },
        linha(
            botao({ label: "Enviar Verificacao", id: "mensagem_auth02", estilo: 1, emoji: "_lapis_emoji", desabilitado: !botID }),
            botao({ label: "Personalizar Mensagem", id: "auth02_msg_editar", estilo: 2, emoji: "_pincel_emoji", desabilitado: !botID }),
            botao({ label: "Visualizar", id: "auth02_msg_prev", estilo: 2, emoji: "_search_emoji", desabilitado: !botID })
        ),
        linha(
            botao({ label: "Configurar Bot", id: "setAuth02Keys", estilo: 2, emoji: "_settings_emoji" }),
            botao({ label: "Logs Webhook", id: "logauth", estilo: 2, emoji: "_rigth_emoji" }),
            botao({
                label: isVerificacaoAtiva ? "Desativar Verificacao" : "Ativar Verificacao",
                id: "configurar_venda_membro",
                estilo: isVerificacaoAtiva ? 4 : 3,
                emoji: isVerificacaoAtiva ? "desligado" : "ligado",
                desabilitado: !botID
            })
        ),
        linha(
            botao({ label: "Recuperar Membros", id: "recuperarmembroauth", estilo: 3, emoji: "_change_emoji", desabilitado: !botID }),
            botao({ label: "Criar GIF de membro", id: "criar_gif_membro_auth02", estilo: 1, emoji: "gift", desabilitado: !botID }),
            botao({ label: "Configurar na Dashboard", id: "auth02_dashboard", estilo: 2, emoji: "_settings_emoji" })
        )
    ).with({
        components: [rowAdicionar, rowVoltar],
        flags: [64]
    });

    if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload);
    } else {
        await interaction.update(payload);
    }
}

module.exports = { auth02api };
