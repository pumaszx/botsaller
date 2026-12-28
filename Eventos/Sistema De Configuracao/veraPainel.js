const Discord = require("discord.js");
const Vera = require("../../Functions/VeraIA");

const { E } = Vera;

function semPermissao(interaction) {
    return interaction.reply({
        content: `${E("negative")} | Voce nao tem permissao para configurar a Vera.`,
        ephemeral: true
    });
}

// Atualiza a mesma mensagem do painel (botoes/selects) ou a edita (apos modal/defer)
async function mostrar(interaction, payload) {
    if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
    return interaction.update(payload);
}

async function aviso(interaction, texto, ok = true) {
    const conteudo = `${E(ok ? "checker" : "negative")} | ${texto}`;
    if (interaction.deferred || interaction.replied) return interaction.followUp({ content: conteudo, ephemeral: true });
    return interaction.reply({ content: conteudo, ephemeral: true });
}

// De qual painel de ticket (Sistemas do Ticket) cada admin abriu a Vera, para o botão Voltar.
const painelDe = new Map();

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        try {
            const id = interaction.customId;
            if (typeof id !== "string" || !id.startsWith("vera_")) return;
            if (!Vera.podeGerenciar(interaction)) return await semPermissao(interaction);

            // Entrada pela tela Sistemas do Ticket: vera_painel_<idDoPainel>
            if (interaction.isButton() && id.startsWith("vera_painel_")) {
                const painelId = id.slice("vera_painel_".length);
                painelDe.set(interaction.user.id, painelId);
                return await mostrar(interaction, Vera.montarPainel(painelId));
            }
            const voltarPara = () => painelDe.get(interaction.user.id);

            // ---------------- BOTOES ----------------
            if (interaction.isButton()) {
                if (id === "vera_painel") return await mostrar(interaction, Vera.montarPainel(voltarPara()));
                if (id === "vera_config_key") return await interaction.showModal(Vera.modalKey());
                if (id === "vera_config_modelo") return await interaction.showModal(Vera.modalModelo());
                if (id === "vera_config_meta") return await interaction.showModal(Vera.modalMeta());
                if (id === "vera_ver_aprendizado") return await mostrar(interaction, Vera.montarAprendizado());
                if (id === "vera_ver_fatos") return await mostrar(interaction, Vera.montarFatos());

                if (id === "vera_continuo_toggle") {
                    const ligar = !Vera.continuo();
                    Vera.definirContinuo(ligar);
                    await mostrar(interaction, Vera.montarPainel(voltarPara()));
                    return await aviso(interaction, ligar
                        ? "Aprendizado continuo ligado. A Vera nao precisa mais de fase de treino: aprende com cada ticket e atualiza sozinha o que a equipe mudar."
                        : "Aprendizado continuo desligado. A Vera volta a seguir a meta de treino antes de atender.");
                }
                if (id === "vera_reset") return await mostrar(interaction, Vera.montarConfirmarReset());

                if (id === "vera_reset_sim") {
                    Vera.resetarAprendizado();
                    await mostrar(interaction, Vera.montarPainel(voltarPara()));
                    return await aviso(interaction, "Aprendizado da Vera resetado. Ela voltou para a fase de treino.");
                }

                if (id === "vera_reconsolidar") {
                    await interaction.deferUpdate();
                    if (!Vera.getLicoes().length && !Vera.getFatos().length) {
                        await interaction.editReply(Vera.montarAprendizado());
                        return await aviso(interaction, "A Vera ainda nao tem aprendizados para gerar o manual.", false);
                    }
                    let gerou = false;
                    try { gerou = await Vera.consolidarPerfil(); } catch (e) { Vera.registrarErro(e); }
                    await interaction.editReply(Vera.montarAprendizado());
                    return await aviso(interaction, gerou ? "Manual de atendimento atualizado." : "Nao foi possivel gerar o manual agora. Confira a API Key e tente de novo.", gerou);
                }
            }

            // ---------------- SELECT: REMOVER FATO ----------------
            if (interaction.isStringSelectMenu() && id === "vera_fato_remover") {
                const removeu = Vera.removerFato(interaction.values[0]);
                await mostrar(interaction, Vera.montarFatos());
                return await aviso(interaction, removeu ? "Fato removido. Se ele aparecer de novo nos atendimentos da equipe, a Vera volta a aprender." : "Esse fato ja tinha sido removido.", removeu);
            }

            // ---------------- SELECT: LIGAR / DESLIGAR ----------------
            if (interaction.isStringSelectMenu() && id === "vera_status_select") {
                const ligar = interaction.values[0] === "ligar";
                if (ligar && !Vera.getKey()) {
                    return await aviso(interaction, "Defina a API Key da Groq antes de ligar a Vera.", false);
                }
                Vera.definirStatus(ligar);
                await mostrar(interaction, Vera.montarPainel(voltarPara()));
                return await aviso(interaction, ligar
                    ? (Vera.continuo() ? "Vera ligada em aprendizado continuo. Ela aprende com cada ticket e ja atende o que souber." : "Vera ligada. Ela aprende com os tickets e atende depois da meta de treino.")
                    : "Vera desligada.");
            }

            // ---------------- MODAIS ----------------
            if (interaction.type === Discord.InteractionType.ModalSubmit) {
                if (id === "vera_modal_key") {
                    const chave = interaction.fields.getTextInputValue("api_key").trim();
                    await interaction.deferUpdate();
                    if (/\s/.test(chave)) return await aviso(interaction, "A chave nao pode ter espacos.", false);
                    const teste = await Vera.validarKey(chave);
                    if (!teste.ok) return await aviso(interaction, teste.motivo, false);
                    Vera.salvarKey(chave);
                    await interaction.editReply(Vera.montarPainel(voltarPara()));
                    return await aviso(interaction, teste.aviso || "API Key validada e salva. Cada servidor usa a propria chave.");
                }

                if (id === "vera_modal_modelo") {
                    const modelo = interaction.fields.getTextInputValue("modelo").trim();
                    const reserva = (interaction.fields.getTextInputValue("reserva") || "").trim();
                    const ok = (m) => /^[\w.\/:-]{3,100}$/.test(m);
                    await interaction.deferUpdate();
                    if (!ok(modelo) || (reserva && !ok(reserva))) return await aviso(interaction, "Nome de modelo invalido.", false);
                    Vera.salvarModelos(modelo, reserva);
                    await interaction.editReply(Vera.montarPainel(voltarPara()));
                    return await aviso(interaction, "Modelos atualizados.");
                }

                if (id === "vera_modal_meta") {
                    const meta = parseInt(interaction.fields.getTextInputValue("meta").trim(), 10);
                    await interaction.deferUpdate();
                    if (!Number.isInteger(meta) || meta < 3 || meta > 50) return await aviso(interaction, "Informe um numero entre 3 e 50.", false);
                    Vera.salvarMeta(meta);
                    await interaction.editReply(Vera.montarPainel(voltarPara()));
                    return await aviso(interaction, `Meta de treino definida para ${meta} tickets.`);
                }
            }
        } catch (error) {
            console.error("[VeraPainel] Erro:", error);
            const payload = { content: `${E("negative")} | Ocorreu um erro no painel da Vera.`, ephemeral: true };
            try {
                if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
                else await interaction.reply(payload);
            } catch {}
        }
    }
};
