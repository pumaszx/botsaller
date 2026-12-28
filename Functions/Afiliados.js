const { ButtonBuilder, ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, EmbedBuilder, ChannelSelectMenuBuilder, ChannelType, RoleSelectMenuBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { afiliados, configuracao, estatisticas } = require("../DataBaseJson");
const { JsonDatabase } = require("wio.db");
const { res } = require("../res");
const emojisDb = require("../DataBaseJson/emojis.json");
const Emojis = { get: (name) => emojisDb[name] || "" };

// pedidosrobux nao e exportado pelo indice central — instanciamos localmente
// apontando para o mesmo arquivo usado em VerificarPagamentoRobux.js.
const pedidosRobux = new JsonDatabase({ databasePath: "./DataBaseJson/pedidosrobux.json" });

const DEFAULTS = {
    ativo: true,
    comissaoPercent: 5,
    minimoSaque: 20
};

function getConfig() {
    return {
        ativo: configuracao.get('afiliados.ativo') !== undefined ? configuracao.get('afiliados.ativo') : DEFAULTS.ativo,
        comissaoPercent: configuracao.get('afiliados.comissaoPercent') || DEFAULTS.comissaoPercent,
        minimoSaque: configuracao.get('afiliados.minimoSaque') || DEFAULTS.minimoSaque,
        canalSolicitacoes: configuracao.get('afiliados.canalSolicitacoes') || null,
        cargoId: configuracao.get('afiliados.cargoId') || null
    };
}

async function garantirCargoAfiliado(member) {
    try {
        const cfg = getConfig();
        if (!cfg.cargoId || !member) return;
        if (member.roles.cache.has(cfg.cargoId)) return;
        await member.roles.add(cfg.cargoId).catch(() => {});
    } catch (e) {}
}

function formatarValor(valor) {
    return Number(valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function gerarCodigo(base) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const limpo = (base || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'USER';
    let tentativa;
    let tentativas = 0;
    do {
        let sufixo = '';
        for (let i = 0; i < 4; i++) sufixo += chars[Math.floor(Math.random() * chars.length)];
        tentativa = `${limpo}-${sufixo}`;
        tentativas++;
    } while (codigoExiste(tentativa) && tentativas < 25);
    return tentativa;
}

function codigoExiste(codigo) {
    return afiliados.fetchAll().some(a => a.data.codigo === codigo);
}

function buscarPorCodigo(codigo) {
    const codigoNormalizado = (codigo || '').trim().toUpperCase();
    return afiliados.fetchAll().find(a => a.data.codigo === codigoNormalizado) || null;
}

function obterOuCriarAfiliado(userId, username) {
    let registro = afiliados.get(userId);
    if (!registro) {
        registro = {
            codigo: gerarCodigo(username),
            criadoEm: Date.now(),
            indicadoPor: null,
            indicadoEm: null,
            indicados: [],
            saldo: 0,
            totalGanho: 0,
            totalSacado: 0,
            totalVendas: 0,
            saquePendente: null
        };
        afiliados.set(userId, registro);
    }
    return registro;
}

function usuarioJaComprou(userId) {
    try {
        const compraLoja = estatisticas.fetchAll().some(e => e.data.userid === userId);
        if (compraLoja) return true;
    } catch (e) {}
    try {
        const compraRobux = pedidosRobux.fetchAll().some(p => p.data.oderId === userId);
        if (compraRobux) return true;
    } catch (e) {}
    return false;
}

// ─────────────────────────────────────────────────────────────────────────
// Painel do usuario (/afiliado-comissao)
// ─────────────────────────────────────────────────────────────────────────
async function painelAfiliadoUsuario(interaction) {
    const cfg = getConfig();
    const registro = obterOuCriarAfiliado(interaction.user.id, interaction.user.username);
    if (interaction.member) garantirCargoAfiliado(interaction.member).catch(() => {});

    if (!cfg.ativo) {
        const containerContent = res.main(
            { type: 10, content: `-# Sistema de Afiliados` },
            { type: 14 },
            { type: 10, content: `${Emojis.get('negative') || ''} **O sistema de afiliados esta desativado no momento.**` }
        ).with({ flags: [64] });
        return interaction.reply(containerContent);
    }

    const temSaquePendente = !!registro.saquePendente;
    const podeSacar = !temSaquePendente && registro.saldo >= cfg.minimoSaque;
    const jaComprou = usuarioJaComprou(interaction.user.id);

    const botoes = [
        {
            type: 2, style: temSaquePendente ? 2 : 1, label: temSaquePendente ? "Saque em analise" : "Solicitar saque", custom_id: "afil_saque",
            disabled: !podeSacar,
            emoji: eAuto("carteirasaque")
        }
    ];

    const statusIndicacao = registro.indicadoPor
        ? `<@${registro.indicadoPor}>`
        : (jaComprou ? `\`Indisponivel (voce ja realizou uma compra)\`` : `\`Nenhum ainda\``);

    const containerContent = res.main(
        { type: 10, content: `-# Sistema de Afiliados` },
        { type: 14 },
        { type: 10, content: `**${Emojis.get('gift') || ''} Seu Codigo de Afiliado**\n> \`${registro.codigo}\`\n> Compartilhe esse codigo com seus indicados — a cada compra aprovada deles, voce recebe **${cfg.comissaoPercent}%** de comissao.` },
        { type: 14 },
        { type: 10, content: `${Emojis.get('user') || ''} **Indicado por:** ${statusIndicacao}\n${Emojis.get('caixagrande') || ''} **Pessoas indicadas:** \`${registro.indicados.length}\`\n${Emojis.get('caixagrande') || ''} **Vendas geradas:** \`${registro.totalVendas}\`` },
        { type: 10, content: `${Emojis.get('dinheiro') || ''} **Saldo disponivel:** \`R$ ${formatarValor(registro.saldo)}\`\n${Emojis.get('dinheiro') || ''} **Total ja ganho:** \`R$ ${formatarValor(registro.totalGanho)}\`\n${Emojis.get('dinheiro') || ''} **Total ja sacado:** \`R$ ${formatarValor(registro.totalSacado)}\`` },
        { type: 14 },
        { type: 10, content: `-# Saque minimo: R$ ${formatarValor(cfg.minimoSaque)}${temSaquePendente ? `\n-# Voce tem um saque de R$ ${formatarValor(registro.saquePendente.valor)} aguardando aprovacao.` : ''}` },
        { type: 1, components: botoes }
    ).with({ flags: [64] });

    // Sempre responde com uma nova mensagem efemera — este painel e aberto a partir
    // de um botao fixado numa mensagem PUBLICA (menu de vendas), entao nunca deve
    // usar .update(), que substituiria essa mensagem publica para todos os usuarios.
    await interaction.reply(containerContent);
}

async function modalUsarCodigo(interaction) {
    const registro = obterOuCriarAfiliado(interaction.user.id, interaction.user.username);
    if (registro.indicadoPor) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Voce ja possui um afiliado registrado.`, ephemeral: true });
    }
    if (usuarioJaComprou(interaction.user.id)) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Voce nao pode registrar um codigo de indicacao pois ja realizou uma compra anteriormente.`, ephemeral: true });
    }

    const modal = new ModalBuilder()
        .setCustomId('afil_modal_usarcodigo')
        .setTitle('Usar codigo de indicacao');

    const inputCodigo = new TextInputBuilder()
        .setCustomId('afil_codigo_input')
        .setLabel('Codigo de afiliado')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Ex: JAPAO-9X3K')
        .setMinLength(4)
        .setMaxLength(30)
        .setRequired(true);

    modal.addComponents(new ActionRowBuilder().addComponents(inputCodigo));
    await interaction.showModal(modal);
}

async function handleModalUsarCodigo(interaction) {
    const codigoDigitado = interaction.fields.getTextInputValue('afil_codigo_input');
    const alvo = buscarPorCodigo(codigoDigitado);

    if (!alvo) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Codigo de afiliado invalido.`, ephemeral: true });
    }
    if (alvo.ID === interaction.user.id) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Voce nao pode usar seu proprio codigo.`, ephemeral: true });
    }

    const registro = obterOuCriarAfiliado(interaction.user.id, interaction.user.username);
    if (registro.indicadoPor) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Voce ja possui um afiliado registrado.`, ephemeral: true });
    }
    if (usuarioJaComprou(interaction.user.id)) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Voce nao pode registrar um codigo de indicacao pois ja realizou uma compra anteriormente.`, ephemeral: true });
    }

    registro.indicadoPor = alvo.ID;
    registro.indicadoEm = Date.now();
    afiliados.set(interaction.user.id, registro);

    const referrer = alvo.data;
    if (!referrer.indicados.includes(interaction.user.id)) {
        referrer.indicados.push(interaction.user.id);
    }
    afiliados.set(alvo.ID, referrer);

    await interaction.reply({ content: `${Emojis.get('checker') || ''} | Codigo aplicado! Voce agora esta vinculado a <@${alvo.ID}>.`, ephemeral: true });

    try {
        const usuarioAlvo = await interaction.client.users.fetch(alvo.ID);
        await usuarioAlvo.send(`${Emojis.get('gift') || ''} | **${interaction.user.tag}** usou seu codigo de afiliado! Voce recebera comissao sobre as compras futuras dele(a).`).catch(() => {});
    } catch (e) {}

    // Se o codigo foi usado durante o carrinho de Robux, atualiza a tela do carrinho
    // no lugar de deixar apenas a confirmacao avulsa (mesmo padrao usado pelo cupom).
    try {
        const { carrinhosRobux, mostrarCarrinhoRobuxPrincipal } = require("./CarrinhoRobux");
        if (carrinhosRobux.get(`${interaction.user.id}`)) {
            await mostrarCarrinhoRobuxPrincipal(interaction);
        }
    } catch (e) {}
}

// ─────────────────────────────────────────────────────────────────────────
// Credito de comissao — chamado quando uma venda e aprovada/entregue
// ─────────────────────────────────────────────────────────────────────────
async function creditarComissaoAfiliado(client, compradorId, valorVenda, guildId) {
    try {
        const cfg = getConfig();
        if (!cfg.ativo) return;
        if (!valorVenda || valorVenda <= 0) return;

        const compradorRegistro = afiliados.get(compradorId);
        if (!compradorRegistro || !compradorRegistro.indicadoPor) return;

        const referrerId = compradorRegistro.indicadoPor;
        if (referrerId === compradorId) return;

        const referrer = afiliados.get(referrerId);
        if (!referrer) return;

        const comissao = Number((valorVenda * (cfg.comissaoPercent / 100)).toFixed(2));
        if (comissao <= 0) return;

        referrer.saldo = Number((Number(referrer.saldo || 0) + comissao).toFixed(2));
        referrer.totalGanho = Number((Number(referrer.totalGanho || 0) + comissao).toFixed(2));
        referrer.totalVendas = Number(referrer.totalVendas || 0) + 1;
        afiliados.set(referrerId, referrer);

        try {
            const usuarioReferrer = await client.users.fetch(referrerId);
            await usuarioReferrer.send(
                `${Emojis.get('dinheiro') || ''} | Seu indicado(a) fez uma compra e voce recebeu **R$ ${formatarValor(comissao)}** de comissao!\n` +
                `Saldo atual: \`R$ ${formatarValor(referrer.saldo)}\``
            ).catch(() => {});
        } catch (e) {}
    } catch (error) {
        console.error('[Afiliados] Erro ao creditar comissao:', error);
    }
}

// ─────────────────────────────────────────────────────────────────────────
// Solicitacao de saque
// ─────────────────────────────────────────────────────────────────────────
async function handleSolicitarSaque(interaction) {
    const cfg = getConfig();
    const registro = obterOuCriarAfiliado(interaction.user.id, interaction.user.username);

    if (registro.saquePendente) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Voce ja possui um saque em analise.`, ephemeral: true });
    }
    if (registro.saldo < cfg.minimoSaque) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Saldo insuficiente. O saque minimo e de \`R$ ${formatarValor(cfg.minimoSaque)}\`.`, ephemeral: true });
    }

    registro.saquePendente = { valor: registro.saldo, data: Date.now() };
    afiliados.set(interaction.user.id, registro);

    await interaction.reply({ content: `${Emojis.get('checker') || ''} | Saque de \`R$ ${formatarValor(registro.saquePendente.valor)}\` solicitado! Aguarde a analise da nossa equipe.`, ephemeral: true });

    if (!cfg.canalSolicitacoes) return;

    try {
        const canal = await interaction.client.channels.fetch(cfg.canalSolicitacoes);
        const embed = new EmbedBuilder()
            .setColor(configuracao.get('Cores.Sucesso') || '#2ecc71')
            .setAuthor({ name: 'Nova solicitacao de saque — Afiliados' })
            .setDescription(
                `${Emojis.get('user') || ''} **Afiliado:** <@${interaction.user.id}> (\`${interaction.user.id}\`)\n` +
                `${Emojis.get('dinheiro') || ''} **Valor solicitado:** \`R$ ${formatarValor(registro.saquePendente.valor)}\`\n` +
                `${Emojis.get('caixagrande') || ''} **Total de vendas geradas:** \`${registro.totalVendas}\``
            )
            .setTimestamp();

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setEmoji(eAuto("_confirm_emoji")).setCustomId(`afil_saque_aprovar_${interaction.user.id}`).setLabel('Aprovar').setStyle(2),
            new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId(`afil_saque_rejeitar_${interaction.user.id}`).setLabel('Rejeitar').setStyle(2)
        );

        await canal.send({ embeds: [embed], components: [row] });
    } catch (error) {
        console.error('[Afiliados] Erro ao enviar solicitacao de saque:', error);
    }
}

async function handleAprovarSaque(interaction, alvoId) {
    const registro = afiliados.get(alvoId);
    if (!registro || !registro.saquePendente) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Essa solicitacao nao existe mais.`, ephemeral: true });
    }

    const valor = registro.saquePendente.valor;
    registro.saldo = Number((Number(registro.saldo || 0) - valor).toFixed(2));
    if (registro.saldo < 0) registro.saldo = 0;
    registro.totalSacado = Number((Number(registro.totalSacado || 0) + valor).toFixed(2));
    registro.saquePendente = null;
    afiliados.set(alvoId, registro);

    await interaction.update({ content: `${Emojis.get('checker') || ''} | Saque de \`R$ ${formatarValor(valor)}\` aprovado por <@${interaction.user.id}>.`, embeds: [], components: [] });

    try {
        const usuarioAlvo = await interaction.client.users.fetch(alvoId);
        await usuarioAlvo.send(`${Emojis.get('checker') || ''} | Seu saque de \`R$ ${formatarValor(valor)}\` foi **aprovado**! O pagamento sera processado pela nossa equipe em breve.`).catch(() => {});
    } catch (e) {}
}

async function handleRejeitarSaque(interaction, alvoId) {
    const registro = afiliados.get(alvoId);
    if (!registro || !registro.saquePendente) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Essa solicitacao nao existe mais.`, ephemeral: true });
    }

    const valor = registro.saquePendente.valor;
    registro.saquePendente = null;
    afiliados.set(alvoId, registro);

    await interaction.update({ content: `${Emojis.get('negative') || ''} | Saque de \`R$ ${formatarValor(valor)}\` rejeitado por <@${interaction.user.id}>. O saldo do afiliado foi mantido.`, embeds: [], components: [] });

    try {
        const usuarioAlvo = await interaction.client.users.fetch(alvoId);
        await usuarioAlvo.send(`${Emojis.get('negative') || ''} | Seu saque de \`R$ ${formatarValor(valor)}\` foi **rejeitado**. Seu saldo continua disponivel para uma nova solicitacao. Entre em contato com o suporte se tiver duvidas.`).catch(() => {});
    } catch (e) {}
}

// ─────────────────────────────────────────────────────────────────────────
// Painel administrativo
// ─────────────────────────────────────────────────────────────────────────
async function painelAdminAfiliados(interaction) {
    const cfg = getConfig();
    const todos = afiliados.fetchAll();
    const totalComissoesPagas = todos.reduce((acc, a) => acc + Number(a.data.totalSacado || 0), 0);
    const totalComissoesPendentes = todos.reduce((acc, a) => acc + Number(a.data.saldo || 0), 0);

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Sistema de Afiliados` },
        { type: 14 },
        { type: 10, content: `**Sistema de Afiliados**\nSeus clientes indicam outros clientes e ganham comissao automaticamente sobre as vendas geradas!` },
        { type: 14 },
        { type: 10, content: `> **Status:** ${cfg.ativo ? `${Emojis.get('checker') || ''} Ativado` : `${Emojis.get('negative') || ''} Desativado`}\n> **Comissao:** \`${cfg.comissaoPercent}%\`\n> **Saque minimo:** \`R$ ${formatarValor(cfg.minimoSaque)}\`\n> **Canal de solicitacoes:** ${cfg.canalSolicitacoes ? `<#${cfg.canalSolicitacoes}>` : '\`Nao configurado\`'}\n> **Cargo de afiliado:** ${cfg.cargoId ? `<@&${cfg.cargoId}>` : '\`Nao configurado\`'}` },
        { type: 10, content: `> **Afiliados cadastrados:** \`${todos.length}\`\n> **Comissoes pagas:** \`R$ ${formatarValor(totalComissoesPagas)}\`\n> **Comissoes pendentes:** \`R$ ${formatarValor(totalComissoesPendentes)}\`` },
        { type: 14 },
        {
            type: 1,
            components: [
                { emoji: eAuto("_settings_emoji"), type: 2, style: cfg.ativo ? 4 : 3, label: cfg.ativo ? "Desativar" : "Ativar", custom_id: "afil_admin_toggle" },
                { emoji: eAuto("_settings_emoji"), type: 2, style: 2, label: "Definir Comissao %", custom_id: "afil_admin_comissao" },
                { emoji: eAuto("carteirasaque"), type: 2, style: 2, label: "Definir Saque Minimo", custom_id: "afil_admin_minimo" }
            ]
        },
        {
            type: 1,
            components: [
                { emoji: eAuto("logss"), type: 2, style: 2, label: "Definir Canal de Solicitacoes", custom_id: "afil_admin_canal" },
                { emoji: eAuto("recompensas"), type: 2, style: 2, label: "Definir Cargo de Afiliado", custom_id: "afil_admin_cargo" },
                { emoji: eAuto("ranking"), type: 2, style: 2, label: "Ver Ranking", custom_id: "afil_admin_ranking" }
            ]
        },
        {
            type: 1,
            components: [
                (() => { const b = new ButtonBuilder().setCustomId("voltar3").setLabel('Voltar').setStyle(2); const e = Emojis.get('_back_emoji'); if (e) b.setEmoji(e); return b; })()
            ]
        }
    ).with({ flags: [64] });

    if (interaction.deferred || interaction.replied) {
        await interaction.editReply(containerContent);
    } else if (interaction.isMessageComponent && interaction.isMessageComponent()) {
        await interaction.update(containerContent);
    } else {
        await interaction.reply(containerContent);
    }
}

async function verRanking(interaction) {
    const todos = afiliados.fetchAll()
        .filter(a => Number(a.data.totalGanho || 0) > 0)
        .sort((a, b) => Number(b.data.totalGanho || 0) - Number(a.data.totalGanho || 0))
        .slice(0, 10);

    let descricao = todos.length
        ? todos.map((a, i) => `**${i + 1}.** <@${a.ID}> — \`${a.data.totalVendas || 0}\` vendas — \`R$ ${formatarValor(a.data.totalGanho)}\` ganhos`).join('\n')
        : 'Nenhum afiliado gerou comissoes ainda.';

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Afiliados > Ranking` },
        { type: 14 },
        { type: 10, content: `**${Emojis.get('caixagrande') || ''} Top 10 Afiliados**\n\n${descricao}` },
        { type: 14 },
        { type: 1, components: [{ emoji: eAuto("_back_emoji"), type: 2, style: 2, label: "Voltar", custom_id: "afil_admin_voltar" }] }
    ).with({ flags: [64] });

    await interaction.update(containerContent);
}

async function modalDefinirComissao(interaction) {
    const cfg = getConfig();
    const modal = new ModalBuilder().setCustomId('afil_modal_comissao').setTitle('Definir comissao de afiliados');
    const input = new TextInputBuilder()
        .setCustomId('afil_comissao_input')
        .setLabel('Porcentagem de comissao (%)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Ex: 5')
        .setValue(String(cfg.comissaoPercent))
        .setRequired(true);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}

async function handleModalComissao(interaction) {
    const valor = parseFloat(String(interaction.fields.getTextInputValue('afil_comissao_input')).replace(',', '.'));
    if (isNaN(valor) || valor < 0 || valor > 100) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Informe um valor valido entre 0 e 100.`, ephemeral: true });
    }
    configuracao.set('afiliados.comissaoPercent', valor);
    await interaction.deferUpdate();
    await painelAdminAfiliados(interaction);
}

async function modalDefinirMinimo(interaction) {
    const cfg = getConfig();
    const modal = new ModalBuilder().setCustomId('afil_modal_minimo').setTitle('Definir saque minimo');
    const input = new TextInputBuilder()
        .setCustomId('afil_minimo_input')
        .setLabel('Valor minimo para saque (R$)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Ex: 20')
        .setValue(String(cfg.minimoSaque))
        .setRequired(true);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}

async function handleModalMinimo(interaction) {
    const valor = parseFloat(String(interaction.fields.getTextInputValue('afil_minimo_input')).replace(',', '.'));
    if (isNaN(valor) || valor < 0) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Informe um valor valido.`, ephemeral: true });
    }
    configuracao.set('afiliados.minimoSaque', valor);
    await interaction.deferUpdate();
    await painelAdminAfiliados(interaction);
}

async function modalDefinirCanal(interaction) {
    const row = new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder()
            .setCustomId('afil_select_canal')
            .setPlaceholder('Pesquise e selecione o canal de saques')
            .setChannelTypes(ChannelType.GuildText)
            .setMinValues(1).setMaxValues(1)
    );
    return interaction.reply({ content: 'Selecione o canal onde serao enviadas as solicitacoes de saque dos afiliados.', components: [row], ephemeral: true });
}

async function handleModalCanal(interaction) {
    const canal = interaction.channels.first();
    if (!canal || canal.type !== ChannelType.GuildText || canal.guildId !== interaction.guildId) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Selecione um canal de texto valido deste servidor.`, ephemeral: true });
    }
    configuracao.set('afiliados.canalSolicitacoes', canal.id);
    return interaction.update({ content: `${Emojis.get('checker') || ''} | Canal de solicitacoes de saque definido para <#${canal.id}>.`, components: [] });
}

async function modalDefinirCargo(interaction) {
    const row = new ActionRowBuilder().addComponents(
        new RoleSelectMenuBuilder()
            .setCustomId('afil_select_cargo')
            .setPlaceholder('Pesquise e selecione o cargo de afiliado')
            .setMinValues(1)
            .setMaxValues(1)
    );
    return interaction.reply({
        content: 'Selecione o cargo de afiliado na lista. Voce pode pesquisar pelo nome do cargo.',
        components: [row],
        ephemeral: true
    });
}

async function handleModalCargo(interaction) {
    const cargo = interaction.roles?.first();
    if (!cargo || cargo.guild.id !== interaction.guildId) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} | Selecione um cargo valido deste servidor.`, ephemeral: true });
    }
    configuracao.set('afiliados.cargoId', cargo.id);
    await painelAdminAfiliados(interaction);
}

async function toggleAtivo(interaction) {
    const cfg = getConfig();
    configuracao.set('afiliados.ativo', !cfg.ativo);
    await painelAdminAfiliados(interaction);
}

module.exports = {
    painelAfiliadoUsuario,
    modalUsarCodigo,
    handleModalUsarCodigo,
    creditarComissaoAfiliado,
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
    toggleAtivo,
    garantirCargoAfiliado,
    buscarPorCodigo
};
