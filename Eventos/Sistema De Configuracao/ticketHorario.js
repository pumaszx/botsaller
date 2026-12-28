const Discord = require("discord.js");
const { tickets } = require("../../DataBaseJson");
const {
    getHorario, setHorarioCampo, fusoValido, parseHora,
    PaginaHorario, ModalHoras, ModalMensagem
} = require("../../Functions/TicketHorario");
const emojis = require("../../DataBaseJson/emojis.json");

const Emojis = { get: (name) => emojis[name] || "" };

const P = "ticket_horario_";

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        try {
            const id = interaction.customId;
            if (!id) return;

            // ---- abrir a pagina a partir do menu do painel de ticket ----
            if (interaction.isStringSelectMenu() && id === "ticket_acoes_select") {
                const valor = interaction.values[0] || "";
                if (!valor.startsWith("horario_")) return;
                await PaginaHorario(interaction, valor.replace("horario_", ""));
                return;
            }

            if (!id.startsWith(P)) return;

            // ---- dia inicial / final ----
            if (interaction.isStringSelectMenu() && (id.startsWith(`${P}diaini_`) || id.startsWith(`${P}diafim_`))) {
                const inicio = id.startsWith(`${P}diaini_`);
                const painelId = id.slice(inicio ? `${P}diaini_`.length : `${P}diafim_`.length);
                if (!tickets.get(`tickets.paineis.${painelId}`)) return;
                setHorarioCampo(painelId, inicio ? "diaInicio" : "diaFim", Number(interaction.values[0]));
                await PaginaHorario(interaction, painelId);
                return;
            }

            // ---- botoes ----
            if (interaction.isButton()) {
                const [acao, painelId] = (() => {
                    for (const a of ["toggle", "horas", "fora", "msg", "voltar"]) {
                        if (id.startsWith(`${P}${a}_`)) return [a, id.slice(`${P}${a}_`.length)];
                    }
                    return [null, null];
                })();
                if (!acao) return;
                if (!tickets.get(`tickets.paineis.${painelId}`)) {
                    return interaction.reply({ content: `${Emojis.get("negative")} | Painel nao encontrado!`, ephemeral: true });
                }

                if (acao === "toggle") {
                    const h = getHorario(painelId);
                    setHorarioCampo(painelId, "ativo", !h.ativo);
                    return PaginaHorario(interaction, painelId);
                }
                if (acao === "fora") {
                    const h = getHorario(painelId);
                    setHorarioCampo(painelId, "permitirForaHorario", !h.permitirForaHorario);
                    return PaginaHorario(interaction, painelId);
                }
                if (acao === "horas") return ModalHoras(interaction, painelId);
                if (acao === "msg") return ModalMensagem(interaction, painelId);
                if (acao === "voltar") {
                    const { PaginaGerenciarPainel } = require("../../Functions/PainelTickets.js");
                    return PaginaGerenciarPainel(interaction, painelId);
                }
                return;
            }

            // ---- modais ----
            if (interaction.type === Discord.InteractionType.ModalSubmit) {
                if (id.startsWith(`${P}modal_horas_`)) {
                    const painelId = id.slice(`${P}modal_horas_`.length);
                    const ini = parseHora(interaction.fields.getTextInputValue("abertura"));
                    const fim = parseHora(interaction.fields.getTextInputValue("fechamento"));
                    const fuso = interaction.fields.getTextInputValue("fuso").trim();

                    if (!ini || !fim) {
                        return interaction.reply({ content: `${Emojis.get("negative")} | Horario invalido! Use o formato **HH:MM** (ex: 09:00 e 18:00).`, ephemeral: true });
                    }
                    if (!fusoValido(fuso)) {
                        return interaction.reply({ content: `${Emojis.get("negative")} | Fuso horario invalido! Use o formato **Continente/Cidade** (ex: America/Sao_Paulo).`, ephemeral: true });
                    }
                    const h = getHorario(painelId);
                    tickets.set(`tickets.paineis.${painelId}.horario`, { ...h, abertura: ini.texto, fechamento: fim.texto, fuso });
                    return PaginaHorario(interaction, painelId);
                }

                if (id.startsWith(`${P}modal_msg_`)) {
                    const painelId = id.slice(`${P}modal_msg_`.length);
                    const msg = interaction.fields.getTextInputValue("mensagem").trim();
                    setHorarioCampo(painelId, "mensagemForaHorario", msg);
                    return PaginaHorario(interaction, painelId);
                }
            }
        } catch (error) {
            console.error("[TicketHorario] Erro:", error);
            const payload = { content: `${Emojis.get("negative")} | Ocorreu um erro no sistema de horario.`, ephemeral: true };
            if (interaction.deferred || interaction.replied) interaction.followUp(payload).catch(() => {});
            else interaction.reply(payload).catch(() => {});
        }
    }
};
