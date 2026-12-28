const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const { JsonDatabase } = require("wio.db");
const { gerarEmbedCalculadora, gerarImagemCalculadoraReply, painelCalculadora, calcularPrecos, enviarPainelCalculadora, abrirModalCalculadora, responderModalCalculadora } = require("../../Functions/CalculadoraRobux");

const calcConfig = new JsonDatabase({ databasePath: "./DataBaseJson/calculadoraConfig.json" });

module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {

        // ====== BOTOES ======
        if (interaction.isButton()) {

            // Abrir painel admin da calculadora
            if (interaction.customId === 'painel_calculadora') {
                return painelCalculadora(interaction);
            }

            // Ativar/desativar sistema
            if (interaction.customId === 'calc_toggle_status') {
                const atual = calcConfig.get('status') || false;
                calcConfig.set(`status`, !atual);
                await painelCalculadora(interaction);
                return interaction.followUp({
                    content: `${!atual ? Emojis.get(`checker`) || '' : Emojis.get('negative') || ``} | Sistema da Calculadora ${!atual ? `ativado` : 'desativado'}!`,
                    ephemeral: true
                });
            }

            // Configurar canal
            if (interaction.customId === 'calc_config_canal') {
                const row = new ActionRowBuilder().addComponents(
                    new ChannelSelectMenuBuilder()
                        .setCustomId('calc_select_canal')
                        .setPlaceholder('Pesquise e selecione o canal')
                        .setChannelTypes(ChannelType.GuildText)
                        .setMinValues(1)
                        .setMaxValues(1)
                );
                return interaction.reply({
                    content: 'Selecione o canal em que a calculadora deve detectar os numeros.',
                    components: [row],
                    ephemeral: true
                });
            }

            // Personalizar visual da imagem
            if (interaction.customId === 'calc_personalizar') {
                const v = calcConfig.get('visual') || {};
                const campo = (id, label, value, ph, max, req = false) => new ActionRowBuilder().addComponents(
                    new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short)
                        .setRequired(req).setMaxLength(max).setPlaceholder(ph).setValue(String(value || '').slice(0, max))
                );
                const modal = new ModalBuilder().setCustomId('calc_modal_visual').setTitle('Personalizar Calculadora')
                    .addComponents(
                        campo('v_nome', 'Nome da loja (vazio = nome do servidor)', v.nome, 'Ex: Minha Loja Robux', 40),
                        campo('v_titulo', 'Título da imagem', v.titulo, 'Calculadora Robux', 40),
                        campo('v_cor', 'Cor do tema (hex)', v.cor, '#e53935', 7),
                        campo('v_logo', 'Logo: URL da imagem ou "servidor"', v.logo, 'https://... (vazio = sem logo)', 300),
                        campo('v_rodape', 'Texto do rodapé (opcional)', v.rodape, 'Ex: Atendimento 24h', 80)
                    );
                return interaction.showModal(modal);
            }

            // Pre-visualizar
            if (interaction.customId === 'calc_preview') {
                return gerarImagemCalculadoraReply(interaction, 1000);
            }

            // Resetar visual
            if (interaction.customId === 'calc_resetar_visual') {
                calcConfig.delete('visual');
                await painelCalculadora(interaction);
                return interaction.followUp({ content: `${Emojis.get('checker') || ''} | Visual da calculadora resetado para o padrão.`, ephemeral: true });
            }

            // Enviar painel publico da calculadora: escolher Embed ou Container
            if (interaction.customId === 'calc_enviar_painel') {
                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('calc_enviar_tipo_embed').setLabel('Enviar como Embed').setStyle(ButtonStyle.Primary),
                    new ButtonBuilder().setCustomId('calc_enviar_tipo_container').setLabel('Enviar como Container').setStyle(ButtonStyle.Secondary)
                );
                return interaction.reply({
                    content: 'Como você quer enviar a calculadora? A mensagem terá um botão **Calcular Robux** que abre um formulário para a pessoa informar a quantidade.',
                    components: [row],
                    ephemeral: true
                });
            }

            // Escolheu o tipo -> escolher o canal
            if (interaction.customId === 'calc_enviar_tipo_embed' || interaction.customId === 'calc_enviar_tipo_container') {
                const tipo = interaction.customId.replace('calc_enviar_tipo_', '');
                const row = new ActionRowBuilder().addComponents(
                    new ChannelSelectMenuBuilder()
                        .setCustomId(`calc_enviar_canal_${tipo}`)
                        .setPlaceholder('Selecione o canal para enviar a calculadora')
                        .setChannelTypes(ChannelType.GuildText)
                        .setMinValues(1)
                        .setMaxValues(1)
                );
                return interaction.update({
                    content: `Selecione o canal onde a calculadora (${tipo === 'embed' ? 'Embed' : 'Container'}) será enviada.`,
                    components: [row]
                });
            }

            // Botao publico "Calcular Robux" -> abre o modal
            if (interaction.customId === 'calc_abrir_modal') {
                return abrirModalCalculadora(interaction);
            }

            // Gerar imagem (botao do usuario) - calc_imagem_quantidade
            if (interaction.customId.startsWith('calc_imagem_')) {
                const quantidade = parseInt(interaction.customId.replace('calc_imagem_', ''));
                if (!isNaN(quantidade) && quantidade > 0) {
                    return gerarImagemCalculadoraReply(interaction, quantidade);
                }
            }

            // Gerar embed (botao do usuario) - calc_embed_quantidade
            if (interaction.customId.startsWith('calc_embed_')) {
                const quantidade = parseInt(interaction.customId.replace('calc_embed_', ''));
                if (!isNaN(quantidade) && quantidade > 0) {
                    return gerarEmbedCalculadoraAtualizar(interaction, quantidade);
                }
            }
        }

        // Modal publico: pessoa informa a quantidade e o bot responde com o calculo
        if (interaction.isModalSubmit() && interaction.customId === 'calc_modal_quantidade') {
            return responderModalCalculadora(interaction);
        }

        if (interaction.isModalSubmit() && interaction.customId === 'calc_modal_visual') {
            const get = (id) => interaction.fields.getTextInputValue(id).trim();
            const corRaw = get('v_cor').replace('#', '');
            if (corRaw && !/^[0-9a-f]{6}$/i.test(corRaw)) {
                return interaction.reply({ content: `${Emojis.get('negative') || ''} | Cor inválida. Use o formato hex com 6 dígitos, ex: \`#e53935\`.`, ephemeral: true });
            }
            const logo = get('v_logo');
            if (logo && logo.toLowerCase() !== 'servidor' && !/^https?:\/\/\S+$/i.test(logo)) {
                return interaction.reply({ content: `${Emojis.get('negative') || ''} | Logo inválido. Envie um link http(s) de imagem ou escreva \`servidor\`.`, ephemeral: true });
            }
            calcConfig.set('visual', {
                nome: get('v_nome'),
                titulo: get('v_titulo'),
                cor: corRaw ? `#${corRaw}` : '',
                logo,
                rodape: get('v_rodape')
            });
            return interaction.reply({ content: `${Emojis.get('checker') || ''} | Visual salvo! Use **Pré-visualizar** no painel para conferir.`, ephemeral: true });
        }

        if (interaction.isChannelSelectMenu() && interaction.customId.startsWith('calc_enviar_canal_')) {
            const tipo = interaction.customId.replace('calc_enviar_canal_', '') === 'embed' ? 'embed' : 'container';
            const canalId = interaction.values[0];
            await interaction.update({ content: `${Emojis.get('loading') || ''} | Enviando calculadora...`, components: [] });
            const ok = await enviarPainelCalculadora(interaction, canalId, tipo);
            return interaction.editReply({
                content: ok
                    ? `${Emojis.get('checker') || ''} | Calculadora enviada com sucesso em <#${canalId}>!`
                    : `${Emojis.get('negative') || ''} | Erro ao enviar a calculadora. Verifique se o bot tem permissão para enviar mensagens nesse canal.`
            });
        }

        if (interaction.isChannelSelectMenu() && interaction.customId === 'calc_select_canal') {
            const canal = interaction.channels.first();
            if (!canal || canal.type !== 0) {
                return interaction.reply({ content: `${Emojis.get('negative') || ''} | Selecione um canal de texto valido.`, ephemeral: true });
            }
            calcConfig.set('canal', canal.id);
            return interaction.update({
                content: `${Emojis.get('checker') || ''} | Canal automatico definido como <#${canal.id}>!\n> Agora, quando alguem digitar um numero nesse canal, a calculadora sera gerada automaticamente.`,
                components: []
            });
        }
    }
};

// Gerar embed inline (para o botao calc_embed_)
const { res } = require("../../res");
const { JsonDatabase: JDB2 } = require("wio.db");
const emojisDb = require("../../DataBaseJson/emojis.json");
const Emojis = { get: (name) => emojisDb[name] || "" };

function formatBRL(v) {
    return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

async function gerarEmbedCalculadoraAtualizar(interaction, quantidade) {
    const robuxConfig = new JDB2({ databasePath: "./DataBaseJson/configuracaorobux.json" });
    const c = calcularPrecos(quantidade, robuxConfig);
    const precoSemTaxa = c.semTaxa.preco;
    const recebeSemTaxa = c.semTaxa.recebe;
    const precoComTaxa = c.comTaxa.preco;
    const gamepassNecessario = c.comTaxa.gamepassNecessario;
    const precoViaGrupo = c.viaGrupo.preco;
    const precoGamepassProduto = c.gamepassProduto.preco;

    const containerContent = res.main(
        { type: 10, content: `# ${Emojis.get(`robux`) || Emojis.get('diamond') || ``} Calculadora Robux` },
        { type: 14 },
        { type: 10, content: `-# Preco estimado para ${quantidade.toLocaleString(`pt-BR`)} Robux\n**${quantidade.toLocaleString(`pt-BR`)} Robux informado**` },
        { type: 14 },
        { type: 10, content: `**${Emojis.get(`negative`) || ``} Robux sem taxa**\n> Preco: \`R$ ${formatBRL(precoSemTaxa)}\`\n> Voce recebe: \`${recebeSemTaxa.toLocaleString(`pt-BR`)} Robux\` *(Roblox cobra 30%)*` },
        { type: 10, content: `**${Emojis.get(`checker`) || ``} Robux com taxa**\n> Preco: \`R$ ${formatBRL(precoComTaxa)}\`\n> Voce recebe: \`${quantidade.toLocaleString(`pt-BR`)} Robux\` aproximados\n> Crie uma gamepass de: \`${gamepassNecessario.toLocaleString(`pt-BR`)} Robux\`` },
        { type: 10, content: `**${Emojis.get(`dinheiro`) || ``} Robux via grupo**\n> Preco: \`R$ ${formatBRL(precoViaGrupo)}\`\n> Voce recebe: \`${quantidade.toLocaleString(`pt-BR`)} Robux\` exatos` },
        { type: 10, content: `**${Emojis.get(`robux`) || Emojis.get('diamond') || ''} Gamepass produto**\n> Preco: \`R$ ${formatBRL(precoGamepassProduto)}\`\n> Compra de gamepass pronta em produto` },
        { type: 14 },
        { type: 10, content: `-# Valores baseados no limite de 100.000 Robux` }
    ).with({ flags: [64] });

    try {
        await interaction.update(containerContent);
    } catch (e) {
        await interaction.reply(containerContent);
    }
}
