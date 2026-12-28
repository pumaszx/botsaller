const { EmojisHelper: Emojis } = require("../../DataBaseJson");
const { InteractionType } = require("discord.js");
const {
    handleModalUsarCodigo,
    handleSolicitarSaque,
    handleAprovarSaque,
    handleRejeitarSaque,
    painelAdminAfiliados,
    verRanking,
    modalDefinirComissao,
    handleModalComissao,
    modalDefinirMinimo,
    handleModalMinimo,
    modalDefinirCanal,
    handleModalCanal,
    modalDefinirCargo,
    handleModalCargo,
    toggleAtivo
} = require("../../Functions/Afiliados");
const { getPermissions } = require("../../Functions/PermissionsCache.js");

module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {

        if (interaction.isChannelSelectMenu() && interaction.customId === 'afil_select_canal') return handleModalCanal(interaction);
        if (interaction.isRoleSelectMenu() && interaction.customId === 'afil_select_cargo') return handleModalCargo(interaction);

        if (interaction.type === InteractionType.ModalSubmit) {
            // Submetido a partir do carrinho de Robux (opcao "Codigo de Afiliado")
            if (interaction.customId === 'afil_modal_usarcodigo') return handleModalUsarCodigo(interaction);
            if (interaction.customId === 'afil_modal_comissao') return handleModalComissao(interaction);
            if (interaction.customId === 'afil_modal_minimo') return handleModalMinimo(interaction);
        }

        if (interaction.isButton()) {
            // Solicitacao do proprio afiliado (painel /afiliado-comissao)
            if (interaction.customId === 'afil_saque') return handleSolicitarSaque(interaction);

            // Aprovacao/rejeicao de saque (canal de staff)
            if (interaction.customId.startsWith('afil_saque_aprovar_')) {
                const alvoId = interaction.customId.replace('afil_saque_aprovar_', '');
                const perm = await getPermissions(client.user.id);
                if (perm === null || !perm.includes(interaction.user.id)) {
                    return interaction.reply({ content: `${Emojis.get('negative') || ''} | Voce nao possui permissao para usar esse botao.`, ephemeral: true });
                }
                return handleAprovarSaque(interaction, alvoId);
            }
            if (interaction.customId.startsWith('afil_saque_rejeitar_')) {
                const alvoId = interaction.customId.replace('afil_saque_rejeitar_', '');
                const perm = await getPermissions(client.user.id);
                if (perm === null || !perm.includes(interaction.user.id)) {
                    return interaction.reply({ content: `${Emojis.get('negative') || ''} | Voce nao possui permissao para usar esse botao.`, ephemeral: true });
                }
                return handleRejeitarSaque(interaction, alvoId);
            }

            // Painel administrativo (Sistema de Vendas > Sistema de Afiliado)
            if (interaction.customId === 'afil_admin_toggle') return toggleAtivo(interaction);
            if (interaction.customId === 'afil_admin_comissao') return modalDefinirComissao(interaction);
            if (interaction.customId === 'afil_admin_minimo') return modalDefinirMinimo(interaction);
            if (interaction.customId === 'afil_admin_canal') return modalDefinirCanal(interaction);
            if (interaction.customId === 'afil_admin_cargo') return modalDefinirCargo(interaction);
            if (interaction.customId === 'afil_admin_ranking') return verRanking(interaction);
            if (interaction.customId === 'afil_admin_voltar') return painelAdminAfiliados(interaction);
        }
    }
};
