// ─────────────────────────────────────────────────────────────────────────────
// AUTH02 | Envio e personalizacao da mensagem de verificacao + verificacao obrigatoria
//
// Fluxo (/panel > Flux Cloud > Auth):
//   Enviar Verificacao  -> escolhe o canal -> a mensagem e enviada com o visual salvo
//   Personalizar        -> editor do catalogo "Mensagens do Bot" (titulo, descricao, cor, banner...)
//   Visualizar          -> previa so para voce
//   Atualizar enviadas  -> reaplica o visual atual nas mensagens ja postadas
// Embed ou Container: Personalizar > Paineis Publicos > Painel de verificacao.
// ─────────────────────────────────────────────────────────────────────────────
const { Emojis, configuracao } = require("../../DataBaseJson/index");
const { eAuto, eAutoRaw } = require("../../Functions/EmojiAuto");
const { res } = require("../../res");
const Auth02Mensagem = require("../../Functions/Auth02Mensagem");
const MensagensBot = require("../../Functions/MensagensBot");

const E = (nome) => {
    try { return Emojis.get(nome) || ""; } catch { return ""; }
};

function emojiObj(nome) {
    const m = /^<(a?):([^:>]+):(\d+)>$/.exec(E(nome));
    return m ? { id: m[3], name: m[2], animated: m[1] === "a" } : undefined;
}

function botao(label, customId, style = 2, emoji) {
    const b = { type: 2, style, label, custom_id: customId };
    const e = emoji ? emojiObj(emoji) : undefined;
    if (e) b.emoji = e; else b.emoji = eAutoRaw(b);
    return b;
}

const linha = (...c) => ({ type: 1, components: c });

const BOTOES = new Set(["mensagem_auth02", "auth02_msg_editar", "auth02_msg_prev", "auth02_msg_atualizar", "auth02_voltar_painel"]);

async function temPermissao(interaction, client) {
    try {
        const { getPermissions } = require("../../Functions/PermissionsCache.js");
        const perm = await getPermissions(client.user.id);
        return Array.isArray(perm) && perm.includes(interaction.user.id);
    } catch {
        return false;
    }
}

function rowVoltarEnvio() {
    return linha(botao("Voltar", "auth02_voltar_painel", 2, "_back_emoji"));
}

function telaEnvio() {
    const n = Auth02Mensagem.enviados().length;
    return res.main(
        { type: 10, content: "-# Painel > Flux Cloud > Auth > Enviar Verificacao" },
        { type: 14 },
        { type: 10, content: `## ${E("paneloauth02")} Enviar Verificacao` },
        { type: 10, content: "> Escolha o canal onde a mensagem com o botao **Verificar-se** sera enviada.\n> O visual (titulo, descricao, cor, banner, miniatura e botao) e editado em **Personalizar Mensagem**." },
        { type: 14 },
        { type: 10, content: `### Mensagens enviadas\n> **Registradas:** \`${n}\` | use **Atualizar enviadas** para aplicar mudancas de visual nelas.` },
        { type: 14 },
        { type: 1, components: [{ type: 8, custom_id: "selecionar_canal_auth", placeholder: "Selecione o canal de destino", channel_types: [0, 5], min_values: 1, max_values: 1 }] },
        linha(
            botao("Personalizar Mensagem", "auth02_msg_editar", 1, "_pincel_emoji"),
            botao("Visualizar", "auth02_msg_prev", 2, "_search_emoji"),
            botao("Atualizar enviadas", "auth02_msg_atualizar", 2, "_change_emoji")
        )
    ).with({ components: [rowVoltarEnvio()], flags: [64] });
}

function telaResultado(ok, texto, url) {
    const botoes = [];
    if (ok && url) botoes.push({ emoji: eAuto("_messages_emoji"), type: 2, style: 5, label: "Ver mensagem", url });
    botoes.push(botao("Enviar em outro canal", "mensagem_auth02", 2, "_change_emoji"));
    return res.main(
        { type: 10, content: "-# Painel > Flux Cloud > Auth > Enviar Verificacao" },
        { type: 14 },
        { type: 10, content: `## ${E(ok ? "checker" : "negative")} ${ok ? "Verificacao enviada" : "Nao foi possivel enviar"}` },
        { type: 10, content: `> ${texto}` },
        { type: 14 },
        linha(...botoes)
    ).with({ components: [rowVoltarEnvio()], flags: [64] });
}

async function voltarAoPainel(interaction) {
    const { auth02api } = require("../../Functions/configurarauth02.js");
    return auth02api(interaction);
}

async function alternarVerificacaoObrigatoria(interaction) {
    const config = Auth02Mensagem.lerConfig();
    if (!config) {
        return interaction.reply({ content: `${E("negative")} Configuracao do Bot Auth nao encontrada.`, ephemeral: true });
    }
    if (!config.role_id) {
        return interaction.reply({
            content: `${E("negative")} **Acao negada!** Voce precisa configurar o **Cargo de Verificado** no Bot Auth antes de habilitar esta opcao.`,
            ephemeral: true
        });
    }

    const novo = configuracao.get("Verificacaobrigatoria") === "true" ? "false" : "true";
    configuracao.set("Verificacaobrigatoria", novo);

    await voltarAoPainel(interaction);
    const cargo = `<@&${config.role_id}>`;
    return interaction.followUp({
        content: novo === "true"
            ? `${E("checker")} **Verificacao obrigatoria ativada!** Agora apenas quem for verificado e tiver o cargo ${cargo} podera abrir carrinhos e efetuar compras!`
            : `${E("checker")} **Verificacao obrigatoria desativada!** Abertura de carrinhos e compras agora estao liberadas para todos os usuarios.`,
        ephemeral: true
    });
}

module.exports = {
    name: "interactionCreate",

    async run(interaction, client) {
        const cid = interaction.customId;
        if (typeof cid !== "string") return;

        const meu = (interaction.isButton() && (BOTOES.has(cid) || cid === "configurar_venda_membro"))
            || (interaction.isChannelSelectMenu() && cid === "selecionar_canal_auth");
        if (!meu) return;

        try {
            if (cid === "configurar_venda_membro") return await alternarVerificacaoObrigatoria(interaction);

            if (!(await temPermissao(interaction, client))) {
                return await interaction.reply({ content: `${E("negative")} | Voce nao possui permissao para usar isso.`, ephemeral: true });
            }

            // ---- tela de envio ----
            if (cid === "mensagem_auth02") {
                const config = Auth02Mensagem.lerConfig();
                if (!config || !config.bot_id) {
                    return await interaction.reply({ content: `${E("negative")} Configure o Bot Auth02 primeiro!`, ephemeral: true });
                }
                return await interaction.update(telaEnvio());
            }

            if (cid === "auth02_voltar_painel") return await voltarAoPainel(interaction);

            // ---- canal escolhido: envia ----
            if (cid === "selecionar_canal_auth") {
                await interaction.deferUpdate();
                const canal = (interaction.channels && interaction.channels.first()) || interaction.guild.channels.cache.get(interaction.values[0]);
                const r = await Auth02Mensagem.enviar(interaction.guild, canal);
                if (!r.ok) return await interaction.editReply(telaResultado(false, r.motivo));
                return await interaction.editReply(telaResultado(true, `A mensagem de verificacao foi enviada em <#${canal.id}>.`, r.mensagem.url));
            }

            // ---- personalizar / visualizar / atualizar ----
            if (cid === "auth02_msg_editar") return await MensagensBot.PaginaMensagem(interaction, Auth02Mensagem.ID_MSG);

            if (cid === "auth02_msg_prev") {
                const montada = Auth02Mensagem.montar(interaction.guild, Auth02Mensagem.lerConfig(), { preview: true });
                if (montada.erro) return await interaction.reply({ content: `${E("negative")} ${montada.erro}`, ephemeral: true });
                return await interaction.reply(montada.payload);
            }

            if (cid === "auth02_msg_atualizar") {
                await interaction.deferReply({ ephemeral: true });
                if (!Auth02Mensagem.enviados().some((e) => e.guildId === interaction.guild.id)) {
                    return await interaction.editReply({ content: `${E("information_emoji")} Nenhuma mensagem de verificacao foi enviada por aqui ainda.` });
                }
                const r = await Auth02Mensagem.atualizarEnviadas(client, interaction.guild);
                if (r.erro) return await interaction.editReply({ content: `${E("negative")} ${r.erro}` });
                const linhas = [`${E("checker")} **${r.atualizadas}** mensagem(ns) atualizada(s).`];
                if (r.reenviar) linhas.push(`${E("information_emoji")} **${r.reenviar}** esta(ao) no outro formato (Embed/Container) e nao da(o) para editar. Envie de novo para trocar.`);
                if (r.removidas) linhas.push(`> ${r.removidas} mensagem(ns) apagada(s) saiu(ram) da lista.`);
                if (r.falhas) linhas.push(`${E("negative")} **${r.falhas}** falhou(aram). Veja o console do bot.`);
                return await interaction.editReply({ content: linhas.join("\n") });
            }
        } catch (err) {
            console.error("[Auth02] Erro na mensagem de verificacao:", err);
            const payload = { content: `${E("negative")} Ocorreu um erro ao processar sua solicitacao.`, ephemeral: true };
            try {
                if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
                else await interaction.reply(payload);
            } catch { /* interacao expirada */ }
        }
    }
};
