const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { configuracao, Emojis } = require("../DataBaseJson");
const { res } = require("../res");
const core = require("./ImapCore");

// <:nome:123> -> { id: "123" }  (so emoji do proprio bot; sem emoji se nao existir)
function emojiBtn(nome) {
    const m = String(Emojis.get(nome) || "").match(/<(a?):[^:]+:(\d+)>/);
    return m ? { id: m[2], animated: m[1] === "a" } : undefined;
}

function quando(ts) {
    if (!ts) return "nunca";
    return `<t:${Math.floor(ts / 1000)}:R>`;
}

// 2o parametro: painel.js ainda chama imapConfigs(interaction, client) — so vale se vier { aviso }
async function imapConfigs(interaction, opts) {
    const aviso = opts && typeof opts.aviso === "string" ? opts.aviso : "";
    const cfg = core.lerConfig();
    const user = cfg.user || "Nao configurado";
    const status = cfg.status;
    const banco = cfg.banco;
    const chavePix = cfg.chavePix || "Nao configurada";

    let st = {};
    try { st = require("./ImapMonitor").getStatus(); } catch (e) { st = {}; }

    const nomeBanco = core.BANCOS[banco] ? core.BANCOS[banco].nome : banco;
    const bancoEmojis = {
        nubank: `${Emojis.get('nubank') || ''} ${nomeBanco}`,
        inter: `${Emojis.get('inter') || ''} ${nomeBanco}`,
        picpay: `${Emojis.get('picpay') || ''} ${nomeBanco}`,
        outro: nomeBanco,
    };
    const remetentes = core.dominiosAceitos(cfg);
    const remetentesTxt = remetentes.length ? remetentes.join(", ") : "NENHUM (clique em Remetentes)";

    let conexaoTxt;
    if (!cfg.pronto) conexaoTxt = "Credenciais incompletas";
    else if (st.ultimoErro) conexaoTxt = `Erro: ${st.ultimoErro.mensagem}`;
    else if (st.ultimaConexaoOk) conexaoTxt = `OK, ultima leitura ${quando(st.ultimaConexaoOk)}`;
    else conexaoTxt = "Sem pedidos pendentes para ler (use Testar conexao)";

    const rowVoltar = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("_back_emoji"))
            .setCustomId("formasdepagamentos")
            .setLabel(`Voltar`)
            .setStyle(ButtonStyle.Secondary)
    );

    const blocos = [
        { type: 10, content: `**${Emojis.get(`banco`) || ''} Monitoramento via IMAP (E-mail)**` },
        { type: 14 },
        { type: 10, content: `Configure o bot para ler notificacoes de Pix do seu e-mail.\n\n**Como funciona:** o bot le sua caixa de entrada e aprova a venda quando chega o e-mail do banco com o **mesmo valor** e o **mesmo nome do pagador**. Cada e-mail aprova um unico pedido.` },
        { type: 14 },
        { type: 10, content: `> ${Emojis.get(`email`) || ''} **E-mail:** \`${user}\`\n> ${Emojis.get(`banco`) || ''} **Banco Ativo:** ${bancoEmojis[banco] || nomeBanco}\n> ${Emojis.get(`_fixe_emoji`) || ''} **Status:** \`${status ? "Sistema Ativo!" : "Sistema Desativado"}\`\n> ${Emojis.get(`pix`) || ''} **Chave Pix:** \`${chavePix}\`\n> ${Emojis.get(`information_emoji`) || ''} **Servidor:** \`${cfg.host}:${cfg.porta}\`\n> ${Emojis.get(`information_emoji`) || ''} **Remetentes aceitos:** \`${remetentesTxt}\`` },
        { type: 14 },
        { type: 10, content: `**Conexao:** ${conexaoTxt}\n**Pedidos IMAP aguardando:** \`${st.pendentes || 0}\`  |  **Aprovados automaticamente (desde o ultimo reinicio):** \`${st.aprovacoes || 0}\`${st.ultimaAprovacao ? `  |  **Ultima aprovacao:** ${quando(st.ultimaAprovacao)}` : ""}` },
    ];
    if (aviso) blocos.push({ type: 14 }, { type: 10, content: aviso });
    blocos.push(
        { type: 14 },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Editar Credenciais", custom_id: "setImapCreds", emoji: emojiBtn('_lapis_emoji') },
                { type: 2, style: 2, label: "Testar conexao", custom_id: "testImapConn", emoji: emojiBtn('checker') },
                { type: 2, style: 2, label: "Remetentes", custom_id: "setImapRemetentes", emoji: emojiBtn('information_emoji') },
                { type: 2, style: status ? 4 : 3, label: status ? "Desativar IMAP" : "Ativar IMAP", custom_id: "toggleImapStatus", emoji: emojiBtn('_change_emoji') },
                { type: 2, style: 2, label: `Valor unico: ${cfg.valorUnico ? "Ligado" : "Desligado"}`, custom_id: "toggleImapValorUnico" },
            ].map((b) => (b.emoji ? b : { ...b, emoji: undefined }))
        },
        { type: 14 },
        { type: 10, content: `-# Use 'Senha de App' (Gmail, Outlook, Yahoo). Chave Pix, remetentes e senha sao conferidos ao salvar.\n-# **Valor unico:** se o cliente digitar o nome errado, o pedido ainda e aprovado quando e o unico pedido daquele valor nos ultimos 30 min. Se houver dois pedidos iguais, so aprova pelo nome.` }
    );

    const containerContent = res.main(...blocos).with({
        components: [rowVoltar],
        flags: [64]
    });

    // depois de deferUpdate (teste/salvar credenciais) a resposta vai por editReply; clique normal usa update
    if (interaction.deferred || interaction.replied) return interaction.editReply(containerContent);
    return interaction.update(containerContent);
}

module.exports = { imapConfigs };
