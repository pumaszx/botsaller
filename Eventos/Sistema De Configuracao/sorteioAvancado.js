// Sorteio - requisitos e extras (convites minimos, minimo de participantes, entradas extras por cargo) e botao "Sair do sorteio".
// customIds com prefixo "sorteioadv:"  ->  sorteioadv:<acao>:<idDoSorteio>[:<idDoCargo>]
const { EmojisHelper: Emojis } = require("../../DataBaseJson");
const { sorteios } = require("../../DataBaseJson");
const { getPermissions } = require("../../Functions/PermissionsCache");
const Core = require("../../Lib/SorteioCore");
const P = require("../../Functions/PainelSorteios.js");

const nok = (txt) => ({ content: `${Emojis.get('negative') || ''} | ${txt}`, ephemeral: true });

async function podeGerenciar(client, s, userId) {
    if (s.criador === userId) return true;
    const donos = await getPermissions(client.user.id).catch(() => []);
    return (donos || []).includes(userId);
}

module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {
        const cid = interaction.customId;
        if (typeof cid !== 'string' || !cid.startsWith('sorteioadv:')) return;

        try {
            const [, acao, sorteioId, extra] = cid.split(':');

            // qualquer participante pode sair do proprio sorteio
            if (acao === 'sair') {
                if (interaction.isButton()) await P.sairSorteio(interaction, sorteioId, client);
                return;
            }

            const s = sorteios.get(sorteioId);
            if (!s) return interaction.reply(nok('Sorteio nao encontrado!'));
            if (!(await podeGerenciar(client, s, interaction.user.id))) return interaction.reply(nok('Voce nao tem permissao para configurar este sorteio.'));
            if (s.status !== 'configurando') return interaction.reply(nok('Este sorteio ja foi publicado e nao pode mais ser configurado.'));

            /* ---------------------------------------------------------------- botoes */
            if (interaction.isButton()) {
                if (acao === 'home') return P.PaginaAvancado(interaction, sorteioId);
                if (acao === 'voltar') return P.PaginaGerenciarCargos(interaction, sorteioId);
                if (acao === 'inv') return P.ModalInvitesMin(interaction, sorteioId);
                if (acao === 'min') return P.ModalMinimoParticipantes(interaction, sorteioId);
                if (acao === 'cargos') return P.PaginaEntradasCargos(interaction, sorteioId);
                if (acao === 'modo') {
                    sorteios.set(`${sorteioId}.bonusModo`, Core.normalizar(s).bonusModo === 'soma' ? 'maior' : 'soma');
                    return P.PaginaEntradasCargos(interaction, sorteioId);
                }
                if (acao === 'limpar') {
                    sorteios.set(`${sorteioId}.bonusCargos`, []);
                    return P.PaginaEntradasCargos(interaction, sorteioId);
                }
                return;
            }

            /* ---------------------------------------------------------------- seletor de cargo */
            if (interaction.isRoleSelectMenu() && acao === 'role') {
                const roleId = interaction.values[0];
                if (roleId === interaction.guildId) return interaction.reply(nok('O cargo @everyone nao pode receber entradas extras (todos ja o tem).'));
                const cfg = Core.normalizar(s);
                if (!cfg.bonusCargos.some(b => b.id === roleId) && cfg.bonusCargos.length >= Core.MAX_CARGOS_BONUS) {
                    return interaction.reply(nok(`Limite de ${Core.MAX_CARGOS_BONUS} cargos com entradas extras atingido. Remova algum antes.`));
                }
                return P.ModalBonusCargo(interaction, sorteioId, roleId);
            }

            /* ---------------------------------------------------------------- formularios */
            if (interaction.isModalSubmit()) {
                if (acao === 'minv') {
                    const r = Core.lerInteiro(interaction.fields.getTextInputValue('invites'), 0, Core.MAX_INVITES);
                    if (!r.ok) return interaction.reply(nok(r.erro));
                    sorteios.set(`${sorteioId}.invitesMin`, r.valor);
                    return P.PaginaAvancado(interaction, sorteioId);
                }

                if (acao === 'mmin') {
                    const r = Core.lerInteiro(interaction.fields.getTextInputValue('minimo'), 0, Core.MAX_MIN_PARTICIPANTES);
                    if (!r.ok) return interaction.reply(nok(r.erro));
                    const a = Core.lerAcaoMinimo(interaction.fields.getTextInputValue('acao'));
                    if (!a.ok) return interaction.reply(nok(a.erro));
                    if (r.valor > 0 && r.valor < Number(s.vencedores || 1)) {
                        return interaction.reply(nok(`O minimo (${r.valor}) nao pode ser menor que o numero de vencedores (${s.vencedores}).`));
                    }
                    sorteios.set(`${sorteioId}.minParticipantes`, r.valor);
                    sorteios.set(`${sorteioId}.acaoMinimo`, a.valor);
                    return P.PaginaAvancado(interaction, sorteioId);
                }

                if (acao === 'mrole') {
                    const roleId = extra;
                    if (!/^\d{5,25}$/.test(String(roleId))) return interaction.reply(nok('Cargo invalido.'));
                    const r = Core.lerInteiro(interaction.fields.getTextInputValue('extra'), 0, Core.MAX_BONUS);
                    if (!r.ok) return interaction.reply(nok(r.erro));
                    const lista = Core.normalizar(s).bonusCargos.filter(b => b.id !== roleId);
                    if (r.valor > 0) {
                        if (lista.length >= Core.MAX_CARGOS_BONUS) return interaction.reply(nok(`Limite de ${Core.MAX_CARGOS_BONUS} cargos atingido.`));
                        lista.push({ id: roleId, extra: r.valor });
                    }
                    sorteios.set(`${sorteioId}.bonusCargos`, lista);
                    return P.PaginaEntradasCargos(interaction, sorteioId);
                }
            }
        } catch (e) {
            console.error('[Sorteio] requisitos e extras:', e?.stack || e);
            const aviso = nok('Ocorreu um erro ao processar. Tente de novo.');
            if (interaction.replied || interaction.deferred) interaction.followUp(aviso).catch(() => {});
            else interaction.reply(aviso).catch(() => {});
        }
    },
};
