const { ActionRowBuilder, ButtonBuilder, ButtonStyle, InteractionType } = require("discord.js");
const { eAuto } = require("../../Functions/EmojiAuto");
const { Emojis, configuracao } = require("../../DataBaseJson/index.js");
const { getPermissions } = require("../../Functions/PermissionsCache.js");
const { TIPOS, parseCor, parseUrl, validarTexto, montarMensagem, checarCanal } = require("../../Functions/MensagemBot.js");

module.exports = {
    name: "interactionCreate",

    async run(interaction, client) {
        if (interaction.type !== InteractionType.ModalSubmit) return;
        if (!interaction.customId.startsWith("msgbot:")) return;

        const neg = Emojis.get("negative");
        const erro = (msg) => interaction.reply({ content: `${neg} ${msg}`, ephemeral: true });

        // Confere a permissao de novo: o modal pode ter ficado aberto
        const perm = await getPermissions(client.user.id);
        if (perm === null || !perm.includes(interaction.user.id)) return erro("Faltam permissoes.");

        const [, tipo, canalId] = interaction.customId.split(":");
        if (!TIPOS[tipo]) return erro("Tipo de mensagem invalido.");

        const canal = interaction.guild?.channels.cache.get(canalId)
            || await interaction.guild?.channels.fetch(canalId).catch(() => null);
        if (!canal) return erro("Nao encontrei o canal escolhido. Ele foi apagado?");

        const erroCanal = checarCanal(canal);
        if (erroCanal) return erro(erroCanal);

        const campo = (id) => { try { return interaction.fields.getTextInputValue(id); } catch { return ""; } };
        const texto = campo("texto");
        const titulo = campo("titulo").trim();

        const erroTexto = validarTexto(tipo, texto);
        if (erroTexto) return erro(erroTexto);

        const cor = parseCor(campo("cor"));
        if (!cor.ok) return erro("Cor invalida. Use o formato hex, por exemplo `#5865F2`.");

        const imagem = parseUrl(campo("imagem"));
        if (!imagem.ok) return erro("Link de imagem invalido. Use um link completo que comece com `https://`.");

        const principal = parseCor(configuracao.get("Cores.Principal") || "");
        const payload = montarMensagem({
            tipo,
            texto,
            titulo,
            cor: cor.valor,
            imagem: imagem.valor,
            corPadrao: principal.ok ? principal.valor : null,
        });

        await interaction.deferReply({ ephemeral: true });

        let enviada;
        try {
            enviada = await canal.send(payload);
        } catch (e) {
            console.error("[/mensagem] Falha ao enviar:", e);
            const motivo = e?.code === 50013 ? "Sem permissao para enviar nesse canal."
                : e?.code === 50035 ? "O Discord recusou a mensagem (verifique os links e o formato)."
                : "Nao foi possivel enviar a mensagem.";
            return interaction.editReply({ content: `${neg} ${motivo}` });
        }

        const botao = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setEmoji(eAuto("_messages_emoji")).setStyle(ButtonStyle.Link).setLabel("Ver mensagem").setURL(enviada.url)
        );
        return interaction.editReply({
            content: `${Emojis.get("checker")} Mensagem (${TIPOS[tipo]}) enviada em ${canal}.`,
            components: [botao],
        });
    },
};
