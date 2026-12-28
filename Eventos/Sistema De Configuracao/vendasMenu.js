// Roteador das opcoes do /panel que antes nao tinham handler (e por isso "nao clicavam"):
//  - Sistema de Vendas > "Adicionar Produto"  (select gerenciar_produtos_menu = adicionarproduto_menu)
//  - Sistema de Vendas > "Personalizar Loja"  (gerenciar_produtos_menu / configgeral_vendas_menu = personalizar_loja_vendas)
//  - Personalizar > "Escolha o que deseja personalizar" (select personalizar_menu_opcoes)
//  - Rendimentos (ids rend_*)
const { ComponentType } = require("discord.js");
const { getPermissions } = require("../../Functions/PermissionsCache.js");

function reemitirComoBotao(interaction, client, customId) {
    interaction.customId = customId;
    interaction.componentType = ComponentType.Button;
    interaction.isButton = () => true;
    interaction.isStringSelectMenu = () => false;
    interaction.isSelectMenu = () => false;
    interaction.isAnySelectMenu = () => false;
    client.emit("interactionCreate", interaction);
}

async function temPermissao(interaction, client) {
    const perm = await getPermissions(client.user.id);
    return Array.isArray(perm) && perm.includes(interaction.user.id);
}

module.exports = {
    name: "interactionCreate",

    run: async (interaction, client) => {
        const id = interaction.customId;
        if (typeof id !== "string") return;
        const ehSelect = interaction.isStringSelectMenu?.();
        const valor = ehSelect ? interaction.values?.[0] : undefined;

        const meu =
            (ehSelect && id === "gerenciar_produtos_menu" && (valor === "adicionarproduto_menu" || valor === "personalizar_loja_vendas")) ||
            (ehSelect && id === "configgeral_vendas_menu" && valor === "personalizar_loja_vendas") ||
            (ehSelect && id === "personalizar_menu_opcoes") ||
            id.startsWith("addprod_") || id.startsWith("perslj_") || id.startsWith("rend_");
        if (!meu) return;

        try {
            if (!(await temPermissao(interaction, client))) {
                return interaction.reply({ content: "Você não possui permissão para usar esse painel.", flags: [64] }).catch(() => {});
            }

            if (ehSelect && valor === "adicionarproduto_menu" && id === "gerenciar_produtos_menu") {
                return require("../../Functions/AdicionarProduto").abrirMenu(interaction);
            }
            if (ehSelect && valor === "personalizar_loja_vendas") {
                return require("../../Functions/PersonalizarLoja").abrir(interaction);
            }
            if (ehSelect && id === "personalizar_menu_opcoes") {
                // Cada valor aponta para um handler ja existente.
                if (valor === "mbot_abrir") { require("../../Functions/PersonalizarLoja").setOrigem(interaction.user.id, null); }
                if (valor === "mbot_abrir") return require("../../Functions/MensagensBot.js").PaginaMensagens(interaction, "auto");
                if (valor === "coresembeds" || valor === "personalizarbot") return reemitirComoBotao(interaction, client, valor);
                return;
            }
            if (id.startsWith("addprod_")) return await require("../../Functions/AdicionarProduto").tratar(interaction, client);
            if (id.startsWith("perslj_")) return await require("../../Functions/PersonalizarLoja").tratar(interaction, client);
            if (id.startsWith("rend_")) return await require("../../Functions/Rendimentos").tratar(interaction);
        } catch (e) {
            console.error("[vendasMenu] Erro:", e);
            const p = { content: "Ocorreu um erro ao abrir essa opção. Tente novamente.", flags: [64] };
            if (interaction.deferred || interaction.replied) interaction.followUp(p).catch(() => {});
            else interaction.reply(p).catch(() => {});
        }
    },
};
