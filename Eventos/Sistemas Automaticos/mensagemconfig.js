const {
    ActionRowBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
} = require("discord.js");
const { eAuto } = require("../../Functions/EmojiAuto");
const { res } = require('../../res');
const core = require('../../Functions/MensagemAutoCore');

const pendentes = new Map(); // criacao em andamento: `${guildId}:${userId}` -> { tipo, valores, minutos, t }
const PENDENTE_TTL = 15 * 60_000;

const TIPO_INFO = {
    content: { label: 'Texto simples (content)', desc: 'Mensagem de texto normal, com cores de texto opcionais.' },
    embed: { label: 'Embed', desc: 'Caixa com título, descrição, cor lateral, imagem e rodapé.' },
    container: { label: 'Componentes V2', desc: 'Container moderno com título, texto, imagem e cor de destaque.' },
};

// ───────────────────────────── utilidades ─────────────────────────────

const txt = (content) => ({ type: 10, content });
const sep = () => ({ type: 14 });
const btn = (style, custom_id, label, emoji, disabled = false) => ({ type: 2, style, custom_id, label, emoji, disabled });

function limparPendentes() {
    const agora = Date.now();
    for (const [k, v] of pendentes) if (agora - v.t > PENDENTE_TTL) pendentes.delete(k);
}

function fmtMin(segundos) {
    const min = Number(segundos) / 60;
    return Number.isInteger(min) ? String(min) : min.toFixed(1).replace('.', ',');
}

function resumo(m) {
    const bruto = m.tipo === 'embed' ? (m.embed.titulo || m.embed.descricao)
        : m.tipo === 'container' ? (m.container.titulo || m.container.conteudo)
        : m.content;
    const t = String(bruto || '').replace(/\s+/g, ' ').trim() || 'Sem texto';
    return t.length > 70 ? t.slice(0, 67) + '...' : t;
}

function listaCanais(m) {
    const ids = m.canais || [];
    if (!ids.length) return '`Nenhum canal`';
    const vis = ids.slice(0, 8).map(id => `<#${id}>`).join(' ');
    return ids.length > 8 ? `${vis} +${ids.length - 8}` : vis;
}

async function render(interaction, payload) {
    if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
    if (interaction.isMessageComponent?.() || interaction.isFromMessage?.()) return interaction.update(payload);
    return interaction.reply(payload);
}

function rowVoltar(customId = 'voltar_msg_auto') {
    return {
        type: 1,
        components: [btn(2, customId, 'Voltar', eAuto("_back_emoji"))],
    };
}

function erroEfemero(interaction, texto) {
    const dados = { content: texto, flags: core.FLAG_EPHEMERAL };
    return (interaction.deferred || interaction.replied) ? interaction.followUp(dados) : interaction.reply(dados);
}

// ───────────────────────────── painéis ─────────────────────────────

async function painelPrincipal(interaction) {
    const lista = core.loadAll();
    const total = lista.length;
    const ativos = lista.filter(m => m.ativo).length;
    const canais = new Set(lista.flatMap(m => m.canais)).size;

    const payload = res.main(
        txt(`-# Painel > Mensagens Automaticas`),
        sep(),
        txt(`**Sistema de Mensagens Automaticas**\n-# Mensagens repostadas automaticamente em intervalos definidos. Escolha entre texto simples, embed ou Componentes V2.`),
        sep(),
        txt(`**Total de Mensagens Criadas:** ${total}\n**Mensagens Ativas:** ${ativos}\n**Mensagens Desativadas:** ${total - ativos}\n**Canais Configurados:** ${canais}`),
        sep(),
        {
            type: 1,
            components: [
                btn(2, 'ma_criar', 'Criar Mensagem', eAuto("_add_emoji")),
                btn(2, 'ma_ger', 'Gerenciar', eAuto("_messages_emoji"), total === 0),
                btn(4, 'ma_del', 'Deletar', eAuto("_trash_emoji"), total === 0),
            ],
        }
    ).with({ components: [{ type: 1, components: [btn(2, 'voltar_painel_principal', 'Voltar', eAuto("_back_emoji"))] }], flags: [64] });

    await render(interaction, payload);
}

async function painelFormato(interaction, { titulo = 'Criar Mensagem', selectId = 'ma_novo_tipo', voltar = 'voltar_msg_auto', atual = null, extra = '' } = {}) {
    const payload = res.main(
        txt(`-# Painel > Mensagens Automaticas > ${titulo}`),
        sep(),
        txt(`**Escolha o formato da mensagem**\n-# ${extra || 'Depois de escolher, um formulário abre para você preencher o conteúdo.'}`),
        sep(),
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: selectId,
                placeholder: 'Selecione o formato',
                options: Object.entries(TIPO_INFO).map(([value, i]) => ({ label: i.label, description: i.desc.slice(0, 100), value, default: value === atual })),
            }],
        }
    ).with({ components: [rowVoltar(voltar)], flags: [64] });
    await render(interaction, payload);
}

async function painelCanaisNovo(interaction) {
    const payload = res.main(
        txt(`-# Painel > Mensagens Automaticas > Criar Mensagem`),
        sep(),
        txt(`**Quase lá!**\n-# Selecione os canais onde a mensagem será repostada (até 25).`),
        sep(),
        {
            type: 1,
            components: [{ type: 8, custom_id: 'ma_novo_canais', placeholder: 'Pesquise e selecione os canais', channel_types: [0, 5], min_values: 1, max_values: 25 }],
        }
    ).with({ components: [rowVoltar()], flags: [64] });
    await render(interaction, payload);
}

async function painelCanaisEditar(interaction, m) {
    const payload = res.main(
        txt(`-# Painel > Mensagens Automaticas > Gerenciar > #${m.id} > Canais`),
        sep(),
        txt(`**Canais da Mensagem #${m.id}**\n-# Atuais: ${listaCanais(m)}\n-# Selecione os novos canais (substitui a lista atual).`),
        sep(),
        {
            type: 1,
            components: [{
                type: 8, custom_id: `ma_canaissel:${m.id}`, placeholder: 'Pesquise e selecione os canais', channel_types: [0, 5], min_values: 1, max_values: 25,
                default_values: m.canais.slice(0, 25).map(id => ({ id, type: 'channel' })),
            }],
        }
    ).with({ components: [rowVoltar(`ma_ver:${m.id}`)], flags: [64] });
    await render(interaction, payload);
}

function opcoesMensagens(lista, emojiPadrao) {
    return lista.slice(0, 25).map(m => ({
        label: `#${m.id} · ${core.TIPOS[m.tipo].curto}`.slice(0, 100),
        description: resumo(m).slice(0, 100),
        value: String(m.id),
        emoji: emojiPadrao || (m.ativo ? eAuto('ligado') : eAuto('desligado')),
    }));
}

async function painelGerenciar(interaction) {
    const lista = core.loadAll();
    if (!lista.length) return painelPrincipal(interaction);

    const payload = res.main(
        txt(`-# Painel > Mensagens Automaticas > Gerenciar`),
        sep(),
        txt(`**Gerenciar Mensagens**\n-# Selecione uma mensagem para editar, trocar o formato, ver o preview ou ativar/desativar.${lista.length > 25 ? `\n-# Mostrando as 25 primeiras de ${lista.length}.` : ''}`),
        sep(),
        { type: 1, components: [{ type: 3, custom_id: 'ma_sel_ger', placeholder: 'Selecione uma mensagem', options: opcoesMensagens(lista) }] }
    ).with({ components: [rowVoltar()], flags: [64] });
    await render(interaction, payload);
}

async function painelGerenciarMensagem(interaction, id) {
    const lista = core.loadAll();
    const m = core.find(lista, id);
    if (!m) return lista.length ? painelGerenciar(interaction) : painelPrincipal(interaction);

    const botoes = core.botoesDe(m);
    const ligado = core.eTextoSeguro(m.ativo ? 'ligado' : 'desligado');
    const proximo = !m.ativo ? null : (m.lastSent ? Math.floor((m.lastSent + m.intervalo * 1000) / 1000) : null);
    const teste = core.montar(m);

    const info = [
        `${ligado} **Status:** ${m.ativo ? 'Ativa' : 'Desativada'}`,
        `**Formato:** ${TIPO_INFO[m.tipo].label}`,
        `**Intervalo de Repostagem:** ${fmtMin(m.intervalo)} minuto(s)`,
        `**Canais:** ${listaCanais(m)}`,
        `**Botoes com Link:** ${botoes.length}/5${botoes.length ? ` (${botoes.map(b => b.label).join(', ').slice(0, 120)})` : ''}`,
        `**Ultimo envio:** ${m.lastSent ? `<t:${Math.floor(m.lastSent / 1000)}:R>` : 'Ainda nao enviada'}`,
        m.ativo ? `**Proximo envio:** ${proximo ? `<t:${proximo}:R>` : 'No proximo ciclo (ate 30s)'}` : null,
        !teste.ok ? `\n⚠️ **Incompleta:** ${teste.motivo} Clique em Editar.` : null,
        !m.canais.length ? `\n⚠️ **Sem canais:** clique em Canais para escolher onde enviar.` : null,
    ].filter(Boolean).join('\n');

    const linha2 = [
        btn(2, `ma_fmt:${m.id}`, 'Trocar Formato', eAuto('automatizar')),
        btn(2, `ma_canais:${m.id}`, 'Canais', eAuto('links')),
    ];
    if (m.tipo === 'embed') linha2.push(btn(2, `ma_extras:${m.id}`, 'Extras do Embed', eAuto('_diamond_emoji')));
    linha2.push(btn(2, `ma_dup:${m.id}`, 'Duplicar', eAuto('_messages_emoji')));

    const payload = res.main(
        txt(`-# Painel > Mensagens Automaticas > Gerenciar > #${m.id}`),
        sep(),
        txt(`**Gerenciando Mensagem #${m.id}**`),
        sep(),
        txt(info),
        sep(),
        {
            type: 1,
            components: [
                btn(m.ativo ? 4 : 3, `ma_tog:${m.id}`, m.ativo ? 'Desativar' : 'Ativar', m.ativo ? eAuto('desligado') : eAuto('ligado')),
                btn(2, `ma_edit:${m.id}`, 'Editar', eAuto("_lapis_emoji")),
                btn(2, `ma_prev:${m.id}`, 'Preview', eAuto("visivel")),
                btn(1, `ma_now:${m.id}`, 'Enviar Agora', eAuto("sino")),
            ],
        },
        { type: 1, components: linha2 },
        {
            type: 1,
            components: [
                btn(2, `ma_addbtn:${m.id}`, 'Adicionar Botao', eAuto("_add_emoji"), botoes.length >= 5),
                btn(4, `ma_rembtn:${m.id}`, 'Excluir Botao', eAuto("_trash_emoji"), botoes.length === 0),
                btn(2, 'ma_cores', 'Cores de Texto', eAuto("neon")),
            ],
        }
    ).with({ components: [rowVoltar('ma_ger')], flags: [64] });

    await render(interaction, payload);
}

async function painelDeletar(interaction) {
    const lista = core.loadAll();
    if (!lista.length) return painelPrincipal(interaction);

    const payload = res.main(
        txt(`-# Painel > Mensagens Automaticas > Deletar`),
        sep(),
        txt(`**Deletar Mensagem**\n-# Selecione uma mensagem para remover permanentemente.`),
        sep(),
        { type: 1, components: [{ type: 3, custom_id: 'ma_sel_del', placeholder: 'Selecione para deletar', options: opcoesMensagens(lista, eAuto('_trash_emoji')) }] }
    ).with({ components: [rowVoltar()], flags: [64] });
    await render(interaction, payload);
}

async function painelConfirmarDelete(interaction, id) {
    const m = core.find(core.loadAll(), id);
    if (!m) return painelDeletar(interaction);
    const payload = res.main(
        txt(`-# Painel > Mensagens Automaticas > Deletar > #${m.id}`),
        sep(),
        txt(`**Deletar a Mensagem #${m.id}?**\n**Formato:** ${TIPO_INFO[m.tipo].label}\n**Texto:** ${resumo(m)}\n-# Isso remove a configuração e apaga as últimas mensagens que o bot postou nos canais. Não dá para desfazer.`),
        sep(),
        { type: 1, components: [btn(4, `ma_delok:${m.id}`, 'Confirmar e Deletar', eAuto('_trash_emoji')), btn(2, 'ma_del', 'Cancelar', eAuto('_back_emoji'))] }
    ).with({ components: [rowVoltar('ma_del')], flags: [64] });
    await render(interaction, payload);
}

// ───────────────────────────── modais ─────────────────────────────

function input(id, label, { style = TextInputStyle.Short, value, placeholder, required = true, max } = {}) {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label.slice(0, 45)).setStyle(style).setRequired(required);
    if (value) t.setValue(String(value).slice(0, max || 4000));
    if (placeholder) t.setPlaceholder(placeholder.slice(0, 100));
    if (max) t.setMaxLength(max);
    return t;
}

function modalConteudo(tipo, customId, titulo, m = null) {
    const modal = new ModalBuilder().setCustomId(customId).setTitle(titulo.slice(0, 45));
    const P = TextInputStyle.Paragraph;
    const dica = 'Cores: <vermelho>texto</vermelho> (veja Cores de Texto)';
    const campos = [];
    if (tipo === 'content') {
        campos.push(input('f_content', 'Conteudo da Mensagem', { style: P, value: m?.content, placeholder: dica, max: 2000 }));
    } else if (tipo === 'embed') {
        campos.push(
            input('f_titulo', 'Titulo do Embed', { value: m?.embed.titulo, required: false, max: 256 }),
            input('f_corpo', 'Descricao do Embed', { style: P, value: m?.embed.descricao, placeholder: dica, required: false, max: 4000 }),
            input('f_cor', 'Cor da barra lateral (hex)', { value: m?.embed.cor, placeholder: '#2b2d31', required: false, max: 7 }),
            input('f_img', 'Imagem grande (URL https)', { value: m?.embed.imagem, required: false, max: 500 }),
        );
    } else {
        campos.push(
            input('f_titulo', 'Titulo do Container', { value: m?.container.titulo, required: false, max: 256 }),
            input('f_corpo', 'Conteudo do Container', { style: P, value: m?.container.conteudo, placeholder: dica, required: false, max: 3800 }),
            input('f_cor', 'Cor de destaque (hex)', { value: m?.container.cor, placeholder: '#2b2d31', required: false, max: 7 }),
            input('f_img', 'Imagem (URL https)', { value: m?.container.imagem, required: false, max: 500 }),
        );
    }
    campos.push(input('f_min', 'Intervalo de Repostagem (minutos)', { value: m ? fmtMin(m.intervalo) : '', placeholder: 'Ex: 30', max: 6 }));
    modal.addComponents(campos.map(c => new ActionRowBuilder().addComponents(c)));
    return modal;
}

// Le e valida os campos do modal. Devolve { erro } ou { valores, segundos }.
function lerCampos(interaction, tipo) {
    const get = (id) => { try { return interaction.fields.getTextInputValue(id) ?? ''; } catch { return ''; } };
    const minutos = Number(get('f_min').trim().replace(',', '.'));
    if (!Number.isFinite(minutos) || minutos < 0.5 || minutos > 10080) {
        return { erro: 'O intervalo deve ser um numero entre 0,5 e 10080 minutos (7 dias).' };
    }
    const segundos = Math.round(minutos * 60);
    if (tipo === 'content') {
        const content = get('f_content').trim();
        if (!content) return { erro: 'O conteudo nao pode ficar vazio.' };
        return { valores: { content }, segundos };
    }
    const titulo = get('f_titulo').trim();
    const corpo = get('f_corpo').trim();
    const cor = get('f_cor').trim();
    const img = get('f_img').trim();
    if (cor && core.parseCor(cor) == null) return { erro: 'Cor invalida. Use hexadecimal, por exemplo #5865F2.' };
    if (img && !core.urlHttp(img)) return { erro: 'A imagem precisa ser uma URL que comece com http:// ou https://' };
    if (!titulo && !corpo && !img) return { erro: 'Preencha pelo menos o titulo, o texto ou a imagem.' };
    const corFinal = cor ? (cor.startsWith('#') ? cor : `#${cor}`) : '#2b2d31';
    return { valores: { titulo, corpo, cor: corFinal, img }, segundos };
}

function aplicarCampos(m, tipo, v) {
    if (tipo === 'content') { m.content = v.content; return; }
    const alvo = tipo === 'embed' ? m.embed : m.container;
    alvo.titulo = v.titulo;
    alvo[tipo === 'embed' ? 'descricao' : 'conteudo'] = v.corpo;
    alvo.cor = v.cor;
    alvo.imagem = v.img;
}

// Troca o formato levando junto o que ja foi escrito.
function converterTipo(m, novo) {
    const velho = m.tipo;
    if (velho === novo) return;
    const texto = velho === 'content' ? m.content : velho === 'embed' ? m.embed.descricao : m.container.conteudo;
    const titulo = velho === 'embed' ? m.embed.titulo : velho === 'container' ? m.container.titulo : '';
    const imagem = velho === 'embed' ? m.embed.imagem : velho === 'container' ? m.container.imagem : '';
    const cor = velho === 'embed' ? m.embed.cor : velho === 'container' ? m.container.cor : '';
    if (novo === 'content') {
        if (!m.content) m.content = [titulo ? `**${titulo}**` : '', texto].filter(Boolean).join('\n');
    } else {
        const alvo = novo === 'embed' ? m.embed : m.container;
        const chave = novo === 'embed' ? 'descricao' : 'conteudo';
        if (!alvo.titulo) alvo.titulo = titulo || '';
        if (!alvo[chave]) alvo[chave] = texto || '';
        if (!alvo.imagem) alvo.imagem = imagem || '';
        if (!alvo.cor || alvo.cor === '#2b2d31') alvo.cor = cor || alvo.cor || '#2b2d31';
        if (velho === 'content') m.content = ''; // o texto passou para dentro do embed/container
    }
    m.tipo = novo;
}

// ───────────────────────────── guia de cores ─────────────────────────────

function textoCores() {
    const exemplo = core.renderTexto('<vermelho>Vermelho</vermelho> <verde>Verde</verde> <amarelo>Amarelo</amarelo> <azul>Azul</azul> <rosa>Rosa</rosa> <ciano>Ciano</ciano> <negrito>Negrito</negrito>');
    return [
        '**Cores no texto**',
        'O Discord nao tem texto colorido nativo. O bot usa blocos ANSI: aparecem coloridos no computador/navegador (no celular pode aparecer sem cor, confira no Preview).',
        '',
        '**Como escrever:**',
        '```\n<vermelho>PROMOCAO</vermelho> so hoje!\nUse <verde>CUPOM10</verde> e ganhe <negrito>10% off</negrito>\n```',
        '**Tags:** vermelho, verde, amarelo, azul, rosa, ciano, branco, cinza, negrito, sublinhado.',
        'Abra e feche a tag na mesma linha. Linhas com cor viram bloco de codigo (emoji customizado e mencao nao funcionam nessas linhas).',
        '',
        '**Resultado:**',
        exemplo,
        '',
        '**Cor que funciona em qualquer lugar:** a barra lateral do Embed e a faixa de destaque do Container V2 (campo "Cor").',
    ].join('\n');
}

// ───────────────────────────── handler ─────────────────────────────

const LEGADOS = ['configmsgauto', 'voltar_msg_auto', 'voltar_painel_principal'];
const ANTIGOS = /^(criar_msg_auto|gerenciar_msg_auto|deletar_msg_auto|toggle_msg_|edit_msg_|preview_msg_|add_btn_msg_|rem_btn_msg_|select_gerenciar_msg|select_deletar_msg|msgauto_select_canais|modal_criar_msg_auto|modal_add_btn_|modal_edit_msg_)/;

function separar(customId) {
    const i = customId.indexOf(':');
    return i === -1 ? [customId, ''] : [customId.slice(0, i), customId.slice(i + 1)];
}

module.exports = {
    name: 'interactionCreate',
    run: async (interaction, client) => {
        const customId = interaction.customId;
        if (typeof customId !== 'string') return;
        const dele = customId.startsWith('ma_') || LEGADOS.includes(customId);
        if (!dele && !ANTIGOS.test(customId)) return;

        try {
            if (!dele) {
                return await erroEfemero(interaction, 'Este painel esta desatualizado. Abra **Mensagens Automaticas** novamente no painel.');
            }
            const [acao, id] = separar(customId);

            // ───── botoes ─────
            if (interaction.isButton()) {
                switch (acao) {
                    case 'configmsgauto':
                    case 'voltar_msg_auto':
                        return await painelPrincipal(interaction);
                    case 'voltar_painel_principal': {
                        const { Painel } = require("../../Functions/Painel");
                        return await Painel(interaction, client);
                    }
                    case 'ma_criar': return await painelFormato(interaction);
                    case 'ma_ger': return await painelGerenciar(interaction);
                    case 'ma_del': return await painelDeletar(interaction);
                    case 'ma_ver': return await painelGerenciarMensagem(interaction, id);

                    case 'ma_tog': {
                        const lista = core.loadAll();
                        const m = core.find(lista, id);
                        if (m) {
                            m.ativo = !m.ativo;
                            core.saveAll(lista);
                        }
                        return await painelGerenciarMensagem(interaction, id);
                    }

                    case 'ma_edit': {
                        const m = core.find(core.loadAll(), id);
                        if (!m) return await painelGerenciar(interaction);
                        return await interaction.showModal(modalConteudo(m.tipo, `ma_medit:${m.id}`, `Editar #${m.id} (${core.TIPOS[m.tipo].curto})`, m));
                    }

                    case 'ma_extras': {
                        const m = core.find(core.loadAll(), id);
                        if (!m) return await painelGerenciar(interaction);
                        const modal = new ModalBuilder().setCustomId(`ma_mextras:${m.id}`).setTitle('Extras do Embed');
                        modal.addComponents(
                            new ActionRowBuilder().addComponents(input('f_thumb', 'Miniatura (URL https)', { value: m.embed.thumbnail, required: false, max: 500 })),
                            new ActionRowBuilder().addComponents(input('f_rodape', 'Rodape', { value: m.embed.rodape, required: false, max: 2048 })),
                            new ActionRowBuilder().addComponents(input('f_fora', 'Texto fora do embed (ex: mencao)', { style: TextInputStyle.Paragraph, value: m.content, required: false, max: 2000 })),
                        );
                        return await interaction.showModal(modal);
                    }

                    case 'ma_prev': {
                        const m = core.find(core.loadAll(), id);
                        if (!m) return await erroEfemero(interaction, 'Esta mensagem nao existe mais.');
                        const feito = core.montar(m, { preview: true });
                        if (!feito.ok) return await erroEfemero(interaction, `Nao da para gerar o preview: ${feito.motivo}`);
                        return await interaction.reply(feito.options);
                    }

                    case 'ma_now': {
                        await interaction.deferReply({ flags: core.FLAG_EPHEMERAL });
                        const lista = core.loadAll();
                        const m = core.find(lista, id);
                        if (!m) return await interaction.editReply({ content: 'Esta mensagem nao existe mais.' });
                        if (!m.canais.length) return await interaction.editReply({ content: 'Esta mensagem nao tem canais. Use o botao Canais primeiro.' });
                        const r = await core.enviar(client, m);
                        if (r.enviados.length) core.patchRuntime(m.id, { lastSent: Date.now(), lastMessageIds: m.lastMessageIds });
                        const linhas = [];
                        if (r.enviados.length) linhas.push(`Enviada em ${r.enviados.map(c => `<#${c}>`).join(', ')}. O contador do intervalo foi reiniciado.`);
                        for (const f of r.falhas) linhas.push(`Falhou em <#${f.canal}>: ${f.erro}`);
                        return await interaction.editReply({ content: linhas.join('\n') || 'Nada foi enviado.' });
                    }

                    case 'ma_fmt': {
                        const m = core.find(core.loadAll(), id);
                        if (!m) return await painelGerenciar(interaction);
                        return await painelFormato(interaction, {
                            titulo: `Gerenciar > #${m.id} > Formato`, selectId: `ma_fmtsel:${m.id}`, voltar: `ma_ver:${m.id}`, atual: m.tipo,
                            extra: 'O que você já escreveu é levado para o novo formato. Depois, um formulário abre para ajustar.',
                        });
                    }

                    case 'ma_canais': {
                        const m = core.find(core.loadAll(), id);
                        if (!m) return await painelGerenciar(interaction);
                        return await painelCanaisEditar(interaction, m);
                    }

                    case 'ma_dup': {
                        const lista = core.loadAll();
                        const m = core.find(lista, id);
                        if (!m) return await painelGerenciar(interaction);
                        const copia = JSON.parse(JSON.stringify(m));
                        copia.id = core.proximoId(lista);
                        copia.ativo = false;
                        copia.lastSent = 0;
                        copia.lastMessageIds = {};
                        lista.push(copia);
                        core.saveAll(lista);
                        return await painelGerenciarMensagem(interaction, copia.id);
                    }

                    case 'ma_addbtn': {
                        const modal = new ModalBuilder().setCustomId(`ma_madd:${id}`).setTitle('Adicionar Botao com Link');
                        modal.addComponents(
                            new ActionRowBuilder().addComponents(input('b_label', 'Texto do Botao', { placeholder: 'Ex: Acessar Site', max: 80 })),
                            new ActionRowBuilder().addComponents(input('b_url', 'URL do Link', { placeholder: 'https://exemplo.com', max: 500 })),
                            new ActionRowBuilder().addComponents(input('b_emoji', 'Emoji do Botao (opcional)', { placeholder: 'Emoji ou <:nome:id>. Vazio = padrao', required: false, max: 80 })),
                        );
                        return await interaction.showModal(modal);
                    }

                    case 'ma_rembtn': {
                        const lista = core.loadAll();
                        const m = core.find(lista, id);
                        if (m) {
                            core.materializarBotoes(m);
                            m.botoes.pop();
                            core.sincronizarBotao(m);
                            core.saveAll(lista);
                        }
                        return await painelGerenciarMensagem(interaction, id);
                    }

                    case 'ma_cores':
                        return await interaction.reply({ content: textoCores(), flags: core.FLAG_EPHEMERAL });

                    case 'ma_delok': {
                        const lista = core.loadAll();
                        const m = core.find(lista, id);
                        if (m) {
                            core.saveAll(lista.filter(x => x !== m));
                            await core.apagarUltimas(client, m);
                        }
                        return await painelPrincipal(interaction);
                    }
                }
                return;
            }

            // ───── selects de texto ─────
            if (interaction.isStringSelectMenu()) {
                const valor = interaction.values[0];
                switch (acao) {
                    case 'ma_sel_ger': return await painelGerenciarMensagem(interaction, valor);
                    case 'ma_sel_del': return await painelConfirmarDelete(interaction, valor);
                    case 'ma_novo_tipo': {
                        if (!core.TIPOS[valor]) return;
                        return await interaction.showModal(modalConteudo(valor, `ma_mnovo:${valor}`, `Criar Mensagem (${core.TIPOS[valor].curto})`));
                    }
                    case 'ma_fmtsel': {
                        const lista = core.loadAll();
                        const m = core.find(lista, id);
                        if (!m || !core.TIPOS[valor]) return await painelGerenciar(interaction);
                        converterTipo(m, valor);
                        core.saveAll(lista);
                        return await interaction.showModal(modalConteudo(m.tipo, `ma_medit:${m.id}`, `Editar #${m.id} (${core.TIPOS[m.tipo].curto})`, m));
                    }
                }
                return;
            }

            // ───── selects de canal ─────
            if (interaction.isChannelSelectMenu()) {
                const canais = [...interaction.values].map(String);
                if (!canais.length) return await erroEfemero(interaction, 'Selecione pelo menos um canal de texto valido.');

                if (acao === 'ma_novo_canais') {
                    const key = `${interaction.guildId}:${interaction.user.id}`;
                    const p = pendentes.get(key);
                    if (!p) return await erroEfemero(interaction, 'Esta selecao expirou. Crie a mensagem novamente.');
                    const lista = core.loadAll();
                    const m = core.novaMensagem(lista, p.tipo);
                    aplicarCampos(m, p.tipo, p.valores);
                    m.intervalo = p.segundos;
                    m.canais = canais;
                    lista.push(m);
                    core.saveAll(lista);
                    pendentes.delete(key);
                    return await painelGerenciarMensagem(interaction, m.id);
                }

                if (acao === 'ma_canaissel') {
                    const lista = core.loadAll();
                    const m = core.find(lista, id);
                    if (m) { m.canais = canais; core.saveAll(lista); }
                    return await painelGerenciarMensagem(interaction, id);
                }
                return;
            }

            // ───── modais ─────
            if (interaction.isModalSubmit()) {
                if (acao === 'ma_mnovo') {
                    const tipo = id;
                    if (!core.TIPOS[tipo]) return;
                    const r = lerCampos(interaction, tipo);
                    if (r.erro) return await erroEfemero(interaction, r.erro);
                    limparPendentes();
                    pendentes.set(`${interaction.guildId}:${interaction.user.id}`, { tipo, valores: r.valores, segundos: r.segundos, t: Date.now() });
                    return await painelCanaisNovo(interaction);
                }

                if (acao === 'ma_medit') {
                    const lista = core.loadAll();
                    const m = core.find(lista, id);
                    if (!m) return await erroEfemero(interaction, 'Esta mensagem nao existe mais.');
                    const r = lerCampos(interaction, m.tipo);
                    if (r.erro) return await erroEfemero(interaction, r.erro);
                    aplicarCampos(m, m.tipo, r.valores);
                    m.intervalo = r.segundos;
                    core.saveAll(lista);
                    return await painelGerenciarMensagem(interaction, id);
                }

                if (acao === 'ma_mextras') {
                    const lista = core.loadAll();
                    const m = core.find(lista, id);
                    if (!m) return await erroEfemero(interaction, 'Esta mensagem nao existe mais.');
                    const thumb = interaction.fields.getTextInputValue('f_thumb').trim();
                    if (thumb && !core.urlHttp(thumb)) return await erroEfemero(interaction, 'A miniatura precisa ser uma URL que comece com http:// ou https://');
                    m.embed.thumbnail = thumb;
                    m.embed.rodape = interaction.fields.getTextInputValue('f_rodape').trim();
                    m.content = interaction.fields.getTextInputValue('f_fora').trim();
                    core.saveAll(lista);
                    return await painelGerenciarMensagem(interaction, id);
                }

                if (acao === 'ma_madd') {
                    const label = interaction.fields.getTextInputValue('b_label').trim();
                    const url = interaction.fields.getTextInputValue('b_url').trim();
                    const emoji = interaction.fields.getTextInputValue('b_emoji').trim();
                    if (!label) return await erroEfemero(interaction, 'O texto do botao nao pode ficar vazio.');
                    if (!core.urlHttp(url)) return await erroEfemero(interaction, 'A URL deve comecar com http:// ou https://');
                    if (emoji && !/^<a?:[^:>]+:\d+>$/.test(emoji) && !/\p{Extended_Pictographic}/u.test(emoji)) {
                        return await erroEfemero(interaction, 'Emoji invalido. Use um emoji comum ou o formato <:nome:id>, ou deixe vazio.');
                    }
                    const lista = core.loadAll();
                    const m = core.find(lista, id);
                    if (!m) return await erroEfemero(interaction, 'Esta mensagem nao existe mais.');
                    core.materializarBotoes(m);
                    if (m.botoes.length >= 5) return await erroEfemero(interaction, 'Maximo de 5 botoes por mensagem.');
                    m.botoes.push({ label, url, emoji });
                    core.sincronizarBotao(m);
                    core.saveAll(lista);
                    return await painelGerenciarMensagem(interaction, id);
                }
            }
        } catch (error) {
            console.error('[MensagemConfig] Erro:', error);
            try { await erroEfemero(interaction, 'Ocorreu um erro ao processar esta acao. Veja o log do bot.'); } catch (_) {}
        }
    },
    painelPrincipal,
};
