const { ActionRowBuilder, ButtonBuilder, AttachmentBuilder, MessageFlags } = require("discord.js");
const { eAuto, eAutoBotao, eAutoTexto } = require("./EmojiAuto");
const { produtos, EmojisHelper } = require("../DataBaseJson");
const { res } = require("../res");
const fs = require("fs");
const path = require("path");
const startTime = Date.now();

const Emojis = EmojisHelper;

function safeEmoji(name) {
    const e = EmojisHelper.get(name);
    return (e && e.trim().length > 0) ? e : null;
}

function applyEmoji(btn, name, fallback) {
    const e = safeEmoji(name);
    const f = e || fallback;
    if (f && f.trim().length > 0) btn.setEmoji(f); else btn.setEmoji(eAutoBotao(btn));
    return btn;
}

function getEmojiObject(emojiStr) {
    if (!emojiStr || emojiStr === "") return undefined;
    if (/^\d+$/.test(emojiStr)) return { id: emojiStr };
    const match = emojiStr.match(/<a?:(\w+):(\d+)>/);
    if (match) return { id: match[2], name: match[1], animated: emojiStr.startsWith('<a:') };
    return { name: emojiStr };
}

function getSaudacao() {
    const brazilTime = new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" });
    const hora = new Date(brazilTime).getHours();
    if (hora < 12) return 'Bom dia';
    else if (hora < 18) return 'Boa tarde';
    else return 'Boa noite';
}

function getSaudacaoComEmoji() {
    const brazilTime = new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" });
    const hora = new Date(brazilTime).getHours();
    if (hora < 12) return { texto: 'Bom dia', emoji: `${Emojis.get('light') || ''}` };
    else if (hora < 18) return { texto: 'Boa tarde', emoji: `${Emojis.get('light') || ''}` };
    else return { texto: 'Boa noite', emoji: `${Emojis.get('moon') || ''}` };
}

// Menus organizados do /panel. Os values apontam para os handlers existentes.
const BTN_EXTRAS_ID = "painel_extras_abrir";
const BTN_MODULOS_ID = "painel_modulos_abrir";
const BTN_CONFIG_ID = "painel_configuracoes_abrir";
const BTN_SEGURANCA_ID = "painel_seguranca_abrir";
const MENU_MODULOS_ID = "painel_menu_modulos";
const MENU_CONFIG_ID = "painel_menu_configuracoes";
const MENU_SEGURANCA_ID = "painel_menu_seguranca";

function getEmojiObject(emojiStr) {
    if (!emojiStr || emojiStr === "") return undefined;
    if (/^\d+$/.test(emojiStr)) return { id: emojiStr };
    const match = emojiStr.match(/<a?:(\w+):(\d+)>/);
    if (match) return { id: match[2], name: match[1], animated: emojiStr.startsWith('<a:') };
    return { name: emojiStr };
}

function opcao(label, description, value, emojiName, fallback) {
    const o = { label, description, value };
    const e = getEmojiObject(safeEmoji(emojiName) || fallback || "");
    if (e) o.emoji = e;
    return o;
}

function montarMenus() {
    return {
        modulos: {
            type: 3, custom_id: MENU_MODULOS_ID,
            placeholder: "Escolha um módulo de vendas",
            options: [
                opcao("Vendas de Designer", "Produtos digitais, estoque e configurações da loja", "painelconfigvendas", "sacola", Emojis.get('_cart_emoji')),
                opcao("Vendas de Robux", "Configure o módulo Open Bux / Robux", "painelconfigrobux", "robux", Emojis.get('diamond')),
                opcao("Sistema de Keys", "Crie keys de cargo ou produto, painel de resgate e mensagem de key", "keys_painel", "codigo", Emojis.get('codigo') || Emojis.get('credencias')),
            ]
        },
        configuracoes: {
            type: 3, custom_id: MENU_CONFIG_ID,
            placeholder: "Escolha o que deseja configurar",
            options: [
                opcao("Canais", "Configure os canais do servidor", "personalizarcanais", "logss", Emojis.get('_settings_emoji')),
                opcao("Cargos", "Configure os cargos do bot", "configcargos", "cargovery", Emojis.get('_settings_emoji')),
                opcao("Anti-fake", "Proteção contra contas falsas", "personalizarantifake", "defense_emoji", Emojis.get('permissions_emoji')),
                opcao("Formas de pagamento", "Configure os métodos de pagamento da loja", "formasdepagamentos", "pagamentos", Emojis.get('pix')),
                opcao("Personalização", "Aparência, cores e mensagens do bot", "painelpersonalizar", "_pincel_emoji", Emojis.get('_pincel_emoji')),
            ]
        },
        seguranca: {
            type: 3, custom_id: MENU_SEGURANCA_ID,
            placeholder: "Escolha uma área de segurança",
            options: [
                opcao("Moderação", "Logs, denúncias, cargos e punições", "sistemamoderacao", "negative", ""),
                opcao("Verificação de membros", "Configuração de verificação e captcha", "painelverificacao", "sucesso", ""),
            ]
        },
        extras: {
            type: 3, custom_id: "painel_menu_extras",
            placeholder: "Escolha uma ferramenta extra",
            options: [
                opcao("Separador de Login", "Organize credenciais em blocos individuais", "painelseparadorlogin", "codigo", Emojis.get('codigo')),
                opcao("Sistema 2FA", "Ferramentas de autenticação em dois fatores", "painelsistema2fa", "sucesso", Emojis.get('permissions_emoji')),
                opcao("Custos e margem", "Controle custos de estoque e margem", "painelcustos", "dinheiro", Emojis.get('dinheiro')),
                opcao("Sistema IA", "Configure o assistente de inteligência artificial", "painelistema", "robotemoji", Emojis.get('robot')),
                opcao("Sorteios", "Crie e gerencie sorteios", "sistemasorteios", "configpanel", Emojis.get('gift')),
                opcao("Gift Cards", "Gerencie cartões-presente", "painelgiftcard", "codigo", Emojis.get('gift')),
                opcao("Sistema de Impulsos", "Estoque, keys, painel de resgate e entrega de impulsos", "painelimpulsos", "codigo", Emojis.get('codigo')),
                opcao("Tools da Conta", "Ferramentas para gerenciar sua conta Discord", "paineltoolsconta", "configpanel", Emojis.get('codigo')),
                opcao("Ranking de compradores", "Veja os maiores compradores", "painelrankingcompras", "ranking", "1500295256271360030"),
            ]
        }
    };
}

function botao(customId, label, emojiName, fallback) {
    const b = { type: 2, style: 2, custom_id: customId, label };
    const emoji = getEmojiObject(safeEmoji(emojiName) || fallback || "");
    if (emoji) b.emoji = emoji;
    return b;
}

async function renderMenu(interaction, titulo, descricao, menu, voltar = "painel_voltar_principal") {
    const containerContent = res.main(
        { type: 10, content: `-# Flux Applications • Painel > ${titulo}` },
        { type: 14 },
        { type: 10, content: `## ${titulo}\n${descricao}` },
        { type: 14 },
        { type: 1, components: [menu] }
    ).with({
        components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(voltar).setLabel("Voltar ao painel").setStyle(2).setEmoji(eAuto("_back_emoji")))],
        flags: [64], attachments: []
    });
    if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate().catch(() => {});
    await interaction.editReply(containerContent);
}

async function Painel(interaction, client) {
    client = client || interaction.client;
    const bannerPath = path.join(__dirname, '../Assets/painel_banner.png');
    let bannerAttachment = null;
    try { if (fs.existsSync(bannerPath)) bannerAttachment = new AttachmentBuilder(fs.readFileSync(bannerPath), { name: 'painel_banner.png' }); } catch {}

    const rows = [
        [botao("painelconfigvendas", "Configurar loja", "_cart_emoji", Emojis.get('carrinho') || Emojis.get('loja')), botao("painelconfigticket", "Configurar ticket", "ticketpanel", Emojis.get('_ticket_emoji')), botao("eaffaawwawa", "Ações automáticas", "comerciopanel", Emojis.get('_settings_emoji'))],
        [botao("painelprotecoes", "Proteções", "sucesso", Emojis.get('permissions_emoji')), botao(BTN_SEGURANCA_ID, "Segurança", "negative", ""), botao("sistemaauth", "Flux Cloud", "ecloud", Emojis.get('cloud'))],
        [botao(BTN_MODULOS_ID, "Módulos de vendas", "", Emojis.get("_cart_emoji") || Emojis.get("store_emoji")), botao("rendimento", "Rendimentos", "financepanel", Emojis.get('_rendimento_emoji') || Emojis.get('dinheiro')), botao("painelconfigbv", "Boas-vindas", "welcomepanel", Emojis.get('members'))],
        [botao(BTN_CONFIG_ID, "Configurações", "_settings_emoji", Emojis.get('_settings_emoji')), botao(BTN_EXTRAS_ID, "Extras", "panelpersonalizado", Emojis.get('_pincel_emoji'))]
    ];

    // Container unico: banner -> separador -> botoes -> fecha.
    const comps = [
        bannerAttachment
            ? { type: 12, items: [{ media: { url: 'attachment://painel_banner.png' } }] }
            : { type: 10, content: `## Painel de controle\n-# Flux Applications • Gerencie os sistemas do seu servidor` },
        { type: 14 },
        ...rows.map(components => ({ type: 1, components }))
    ];

    const payload = res.main(...comps).with({
        files: bannerAttachment ? [bannerAttachment] : [],
        flags: [MessageFlags.Ephemeral],
        attachments: []
    });

    try {
        if (interaction.message == undefined) await interaction.reply(payload);
        else await interaction.update(payload);
    } catch (err) {
        console.error('[Painel] Erro ao responder:', err.message);
        try { await interaction.reply({ content: `${Emojis.get('negative')||''} Ocorreu um erro ao abrir o painel.`, flags: [64] }); } catch {}
    }
}

async function Extras(interaction, client) {
    const { extras } = montarMenus();
    return renderMenu(interaction, "Extras", "Ferramentas adicionais para ampliar os recursos do bot.", extras);
}

async function Modulos(interaction) {
    const { modulos } = montarMenus();
    return renderMenu(interaction, "Módulos de vendas", "Selecione o módulo que deseja configurar.", modulos);
}

async function Configuracoes(interaction) {
    const { configuracoes } = montarMenus();
    return renderMenu(interaction, "Configurações", "Personalização e ajustes gerais do bot.", configuracoes);
}

async function Seguranca(interaction) {
    const { seguranca } = montarMenus();
    return renderMenu(interaction, "Segurança", "Acesse as ferramentas de moderação e verificação.", seguranca);
}

async function Gerenciar2(interaction, client) {

    const ggg = produtos.valueArray();

    const rowVoltar = new ActionRowBuilder()
        .addComponents(
            applyEmoji(
                new ButtonBuilder()
                    .setCustomId("voltar00")
                    .setLabel('Voltar')
                    .setStyle(2),
                '_back_emoji', ''
            )
        )

    const caixagrande = Emojis.get('caixagrande') || Emojis.get('caixagrande') || '';

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Sistema de Vendas` },
        { type: 14 },
        { type: 10, content: `${getSaudacao()} Senhor(a) **${interaction.user.username}**, aqui voce pode configurar e gerenciar todos os produtos de sua loja!` },
        { type: 14 },
        { type: 10, content: `> ${caixagrande} **Produtos Criados:** \`${ggg.length}\`` },
        { type: 14 },
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: "gerenciar_produtos_menu",
                placeholder: "Selecione uma opcao",
                options: [
                    { label: "Adicionar Produto", description: "Criar, importar com IA ou duplicar um produto", value: "adicionarproduto_menu", emoji: eAuto("_add_emoji") },
                    { label: "Gerenciar Produtos", description: "Gerenciar produtos existentes", value: "gerenciarotemae", emoji: eAuto("caixa") },
                                        { label: "Excluir Produtos em Massa", description: "Escolha varios produtos e exclua todos de uma vez", value: "excluirprodutosmassa", emoji: eAuto("_trash_emoji") },
                    { label: "Cargos Rank", description: "Configurar cargos de ranking", value: "gerenciarposicao", emoji: eAuto("cargovery") },
                                        { label: "Sistema de Saldo", description: "Depositos por PIX, bonus e pagamento com saldo", value: "sistemasaldo", emoji: eAuto("pix") },
                    { label: "Sistema de Afiliado", description: "Comissoes, saques e ranking de indicacoes", value: "sistemaafiliado", emoji: eAuto("recompensas") },
                                        { label: "Personalizar Loja", description: "Personalize carrinho, mensagens de venda, entrega e design", value: "personalizar_loja_vendas", emoji: getEmojiObject(Emojis.get('_cart_emoji') || Emojis.get('store_emoji') || '') || eAuto("loja") },
                    { label: "Configuracoes Gerais", description: "Configuracoes gerais do sistema de vendas", value: "configuracoesgeraisvendas", emoji: eAuto("_settings_emoji") }
                ]
            }]
        }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    try {
        if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate().catch(() => {});
        await interaction.editReply(containerContent);
    } catch (e) {
        try { await interaction.followUp({ content: `${Emojis.get('negative')||''} Erro ao abrir painel de vendas.`, flags: [64] }); } catch {}
    }
}

async function ConfiguracoesGeraisVendas(interaction, client) {
    const rowVoltar = new ActionRowBuilder()
        .addComponents(
            applyEmoji(
                new ButtonBuilder()
                    .setCustomId("painelconfigvendas")
                    .setLabel('Voltar')
                    .setStyle(2),
                '_back_emoji', ''
            )
        )

    const iconConfig = Emojis.get('_settings_emoji') || Emojis.get('config') || '';
    const iconMensagens = Emojis.get('receipt') || Emojis.get('logss') || '';

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Sistema de Vendas > Configuracoes Gerais` },
        { type: 14 },
        { type: 10, content: `${iconConfig} **Central de Configuracoes**\n-# Ajuste aqui o comportamento geral da sua loja. Selecione uma das opcoes abaixo para comecar a configurar.` },
        { type: 14 },
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: 'configgeral_vendas_menu',
                placeholder: 'Selecione uma opcao para configurar',
                options: [
                    { label: 'Personalizar Loja (carrinho e mensagens)', description: 'Mensagens do carrinho, venda aprovada, entrega e design', value: 'personalizar_loja_vendas', emoji: getEmojiObject(Emojis.get('_cart_emoji') || Emojis.get('store_emoji') || '') },
                    {
                        label: 'Mensagens de Venda',
                        description: 'Personalize o anuncio e o banner de compra aprovada',
                        value: 'configgeral_banner_sistema',
                        emoji: getEmojiObject(iconMensagens)
                    }
                ]
            }]
        }
    ).with({
        components: [rowVoltar],
        flags: [64]
    });

    try {
        if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate().catch(() => {});
        await interaction.editReply(containerContent);
    } catch (e) {
        try { await interaction.followUp({ content: `${Emojis.get('negative')||''} Erro ao abrir configuracoes gerais.`, flags: [64] }); } catch {}
    }
}

module.exports = { Painel, Extras, Modulos, Configuracoes, Seguranca, Gerenciar2, ConfiguracoesGeraisVendas, BTN_EXTRAS_ID, BTN_MODULOS_ID, BTN_CONFIG_ID, BTN_SEGURANCA_ID, MENU_MODULOS_ID, MENU_CONFIG_ID, MENU_SEGURANCA_ID }
