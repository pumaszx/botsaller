// ─────────────────────────────────────────────────────────────────────────────
// /logs-pedidos
//
// Histórico de TODOS os pedidos da loja de designers (Functions/LojaDesign.js),
// lidos de DataBaseJson/loja_pedidos.json. Só leitura: este comando nunca grava nada.
//
//   /logs-pedidos                          -> lista paginada (mais recentes primeiro) + resumo
//   /logs-pedidos usuario:@alguem          -> só os pedidos desse comprador
//   /logs-pedidos status:Finalizado        -> só os pedidos nesse status
//   /logs-pedidos pedido:OA-XXXX-XXXX      -> detalhe completo de um pedido
//
// Resposta sempre efêmera (tem valores e dados de clientes).
// Cor do container: Cores.Principal (/panel > Personalizar > Cores dos embeds).
// Se ainda não foi configurada, o container fica sem cor.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const { eAuto } = require("../../Functions/EmojiAuto");
const path = require('path');
const {
  ApplicationCommandType, ApplicationCommandOptionType, PermissionsBitField, MessageFlags,
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle
} = require('discord.js');
const config = require('../../config.json');
const { EmojisHelper: Emojis, configuracao } = require('../../DataBaseJson');
const { getPermissions } = require('../../Functions/PermissionsCache.js');

const ARQUIVO = path.join(__dirname, '..', '..', 'DataBaseJson', 'loja_pedidos.json');
const POR_PAGINA = 5;
const TEMPO_PAINEL_MS = 5 * 60 * 1000;

const STATUS = [
  'Configurando', 'Aguardando pagamento', 'Comprovante enviado', 'Pago', 'Em Produção',
  'Prévia enviada', 'Prévia aprovada', 'Finalizado', 'Cancelado', 'Pagamento expirado',
  'Pagamento recusado', 'Falha ao gerar pagamento'
];
const METODOS = { pixManual: 'Pix manual', pixAuto: 'Pix automático', card: 'Cartão', orynwallet: 'Open Wallet', goatpay: 'GoatPay', kavropay: 'KavroPay', evopay: 'EvoPay' };

// ───────────────────────────── utilidades ─────────────────────────────

const money = n => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const code = s => String(s ?? '').replace(/`/g, "'");
const cortar = (s, n) => { s = String(s ?? ''); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const ts = (ms, fmt = 'f') => (ms ? `<t:${Math.floor(Number(ms) / 1000)}:${fmt}>` : '—');
const emoji = nome => { try { const e = Emojis.get(nome); return e ? `${e} ` : ''; } catch { return ''; } };

function lerPedidos() {
  let bruto;
  try { bruto = JSON.parse(fs.readFileSync(ARQUIVO, 'utf8')); } catch { return []; }
  if (!bruto || typeof bruto !== 'object') return [];
  return Object.values(bruto)
    .map(v => (v && typeof v === 'object' && v.data && typeof v.data === 'object' ? v.data : v))
    .filter(o => o && typeof o === 'object' && o.id && o.userId);
}

// Cor principal configurada pelo dono; null = sem cor.
function corPrincipal() {
  try {
    const c = configuracao.get('Cores.Principal');
    return typeof c === 'string' && /^#?[0-9a-fA-F]{6}$/.test(c.trim()) ? parseInt(c.trim().replace('#', ''), 16) : null;
  } catch { return null; }
}

function novoContainer() {
  const c = new ContainerBuilder();
  const cor = corPrincipal();
  if (cor !== null) c.setAccentColor(cor);
  return c;
}
const texto = s => new TextDisplayBuilder().setContent(String(s).slice(0, 3900));

async function temPermissao(client, interaction) {
  if (config.owner && interaction.user.id === String(config.owner)) return true;
  if (interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator)) return true;
  try {
    const perm = await getPermissions(client.user.id);
    return Array.isArray(perm) && perm.includes(interaction.user.id);
  } catch { return false; }
}

// ───────────────────────────── resumo e linhas ─────────────────────────────

function resumo(lista) {
  const pagos = lista.filter(o => o.paidAt);
  const recebido = pagos.reduce((t, o) => t + Number(o.price || 0), 0);
  const finalizados = lista.filter(o => o.status === 'Finalizado').length;
  const encerradosSemEntrega = lista.filter(o => ['Cancelado', 'Pagamento expirado', 'Pagamento recusado', 'Falha ao gerar pagamento'].includes(o.status)).length;
  const andamento = lista.length - finalizados - encerradosSemEntrega;
  return [
    `> **Pedidos:** \`${lista.length}\` · **Pagos:** \`${pagos.length}\``,
    `> **Total recebido:** \`${money(recebido)}\``,
    `> **Finalizados:** \`${finalizados}\` · **Em andamento:** \`${andamento}\` · **Cancelados/expirados:** \`${encerradosSemEntrega}\``
  ].join('\n');
}

function linhaPedido(o) {
  const metodo = METODOS[o.method || o.paymentMode] || (o.method || o.paymentMode ? code(o.method || o.paymentMode) : '—');
  const designer = o.designerId ? `<@${o.designerId}>` : (o.designerName ? code(o.designerName) : '—');
  return [
    `**\`${code(o.id)}\`** · ${ts(o.createdAt, 'd')}`,
    `> **Comprador:** <@${o.userId}> (\`${cortar(code(o.userName || 'desconhecido'), 32)}\`)`,
    `> **Serviço:** ${cortar(code(o.serviceName || 'Ainda não escolhido'), 60)}${o.category ? ` · \`${cortar(code(o.category), 30)}\`` : ''}`,
    `> **Valor:** \`${o.price != null ? money(o.price) : '—'}\` · **Pagamento:** ${metodo}`,
    `> **Status:** \`${code(o.status || '—')}\` · **Designer:** ${designer}`,
    `> **Pago em:** ${o.paidAt ? ts(o.paidAt, 'f') : '—'}`
  ].join('\n');
}

// ───────────────────────────── telas ─────────────────────────────

function descreverFiltros(f) {
  const partes = [];
  if (f.usuario) partes.push(`comprador <@${f.usuario.id}>`);
  if (f.status) partes.push(`status \`${f.status}\``);
  return partes.length ? `Filtros: ${partes.join(' · ')}` : 'Sem filtros';
}

function telaLista(lista, pagina, totalPaginas, filtros) {
  const inicio = pagina * POR_PAGINA;
  const fatia = lista.slice(inicio, inicio + POR_PAGINA);

  const c = novoContainer()
    .addTextDisplayComponents(texto(`-# Painel > Logs de pedidos\n## ${emoji('_folder_emoji')}Logs de pedidos`))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addTextDisplayComponents(texto(resumo(lista)))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true));

  if (!fatia.length) {
    c.addTextDisplayComponents(texto('Nenhum pedido encontrado com esses filtros.'));
  } else {
    // um TextDisplay por pedido (o limite de 4000 caracteres vale pra mensagem inteira; 5 linhas cabem folgado)
    fatia.forEach((o, i) => {
      c.addTextDisplayComponents(texto(linhaPedido(o)));
      if (i < fatia.length - 1) c.addSeparatorComponents(new SeparatorBuilder().setDivider(false));
    });
  }

  c.addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addTextDisplayComponents(texto(`-# Página ${pagina + 1} de ${totalPaginas} · ${descreverFiltros(filtros)} · Use \`/logs-pedidos pedido:ID\` para ver os detalhes`));
  return c;
}

function botoes(pagina, totalPaginas, idBase, desativar = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setEmoji(eAuto("_left_emoji")).setCustomId(`${idBase}:prev`).setLabel('◀ Anterior').setStyle(ButtonStyle.Secondary).setDisabled(desativar || pagina <= 0),
    new ButtonBuilder().setEmoji(eAuto("_rigth_emoji")).setCustomId(`${idBase}:next`).setLabel('Próxima ▶').setStyle(ButtonStyle.Secondary).setDisabled(desativar || pagina >= totalPaginas - 1)
  );
}

function telaDetalhe(o) {
  const metodo = METODOS[o.method || o.paymentMode] || (o.method || o.paymentMode ? code(o.method || o.paymentMode) : '—');
  const brief = o.brief || {};
  const refs = Array.isArray(o.referencias) ? (o.referencias.length ? `${o.referencias.length} imagem(ns)` : 'Sem referência') : '—';
  const link = o.threadId && o.guildId ? `[Abrir tópico](https://discord.com/channels/${o.guildId}/${o.threadId})` : '—';

  const linhas = [
    ['Criado', ts(o.createdAt)],
    ['Pago', o.paidAt ? ts(o.paidAt) : null],
    ['Assumido pelo designer', o.claimedAt ? ts(o.claimedAt) : null],
    ['Prévia aprovada', o.approvedAt ? ts(o.approvedAt) : null],
    ['Finalizado', o.finishedAt ? ts(o.finishedAt) : null],
    ['Cancelado', o.canceledAt ? ts(o.canceledAt) : null],
    ['Fechado', o.closedAt ? `${ts(o.closedAt)}${o.closedBy ? ` por <@${o.closedBy}>` : ''}` : null]
  ].filter(([, v]) => v).map(([k, v]) => `> **${k}:** ${v}`).join('\n');

  return novoContainer()
    .addTextDisplayComponents(texto(`-# Painel > Logs de pedidos > Detalhe\n## ${emoji('_folder_emoji')}Pedido ${code(o.id)}`))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addTextDisplayComponents(texto([
      `> **Comprador:** <@${o.userId}> (\`${cortar(code(o.userName || 'desconhecido'), 32)}\` · \`${o.userId}\`)`,
      `> **Serviço:** ${cortar(code(o.serviceName || 'Ainda não escolhido'), 80)}${o.category ? ` · \`${cortar(code(o.category), 30)}\`` : ''}`,
      `> **Valor:** \`${o.price != null ? money(o.price) : '—'}\``,
      `> **Pagamento:** ${metodo}${o.paymentId ? ` · ID \`${code(o.paymentId)}\`` : ''}`,
      `> **Status:** \`${code(o.status || '—')}\``,
      `> **Designer:** ${o.designerId ? `<@${o.designerId}>` : (o.designerName ? code(o.designerName) : '—')}`,
      `> **Tópico:** ${link}`
    ].join('\n')))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addTextDisplayComponents(texto([
      '**Briefing**',
      `> **Projeto:** ${cortar(code(brief.project || '—'), 150)}`,
      `> **Cores:** ${cortar(code(brief.colors || '—'), 150)}`,
      `> **Diferenciais:** ${cortar(code(brief.diff || '—'), 400)}`,
      `> **Referência:** ${refs}`
    ].join('\n')))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addTextDisplayComponents(texto(`**Linha do tempo**\n${linhas || '> —'}${o.closeReason ? `\n> **Motivo do fechamento:** ${cortar(code(o.closeReason), 300)}` : ''}`));
}

// ───────────────────────────── comando ─────────────────────────────

module.exports = {
  name: 'logs-pedidos',
  description: '[📜 | Logs] Consulta o histórico de todos os pedidos da loja de designers.',
  type: ApplicationCommandType.ChatInput,
  options: [
    { name: 'usuario', description: 'Mostrar só os pedidos deste comprador', type: ApplicationCommandOptionType.User, required: false },
    { name: 'status', description: 'Mostrar só os pedidos com este status', type: ApplicationCommandOptionType.String, required: false, choices: STATUS.map(s => ({ name: s, value: s })) },
    { name: 'pedido', description: 'ID de um pedido para ver os detalhes (ex.: OA-ABC123-XY12)', type: ApplicationCommandOptionType.String, required: false }
  ],

  run: async (client, interaction) => {
    if (!(await temPermissao(client, interaction))) {
      return interaction.reply({ content: `${emoji('negative')}| Você não possui permissão para usar esse comando.`, flags: MessageFlags.Ephemeral });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const todos = lerPedidos()
      .filter(o => !o.guildId || o.guildId === interaction.guildId)
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

    // ── detalhe de um pedido ──
    const idBusca = interaction.options.getString('pedido');
    if (idBusca) {
      const q = idBusca.trim().toUpperCase();
      const achados = todos.filter(o => String(o.id).toUpperCase() === q);
      const pedido = achados[0] || (todos.filter(o => String(o.id).toUpperCase().includes(q)).length === 1 ? todos.find(o => String(o.id).toUpperCase().includes(q)) : null);
      if (!pedido) {
        const c = novoContainer().addTextDisplayComponents(texto(`${emoji('negative')}Não encontrei um pedido único com o ID \`${code(idBusca)}\`. Confira o ID na lista de \`/logs-pedidos\`.`));
        return interaction.editReply({ components: [c], flags: MessageFlags.IsComponentsV2 });
      }
      return interaction.editReply({ components: [telaDetalhe(pedido)], flags: MessageFlags.IsComponentsV2 });
    }

    // ── lista paginada ──
    const filtros = { usuario: interaction.options.getUser('usuario'), status: interaction.options.getString('status') };
    let lista = todos;
    if (filtros.usuario) lista = lista.filter(o => o.userId === filtros.usuario.id);
    if (filtros.status) lista = lista.filter(o => o.status === filtros.status);

    const totalPaginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
    let pagina = 0;
    const idBase = `lp:${interaction.id}`;

    const montar = (desativar = false) => ({
      components: totalPaginas > 1
        ? [telaLista(lista, pagina, totalPaginas, filtros), botoes(pagina, totalPaginas, idBase, desativar)]
        : [telaLista(lista, pagina, totalPaginas, filtros)],
      flags: MessageFlags.IsComponentsV2
    });

    const mensagem = await interaction.editReply(montar());
    if (totalPaginas <= 1) return;

    const coletor = mensagem.createMessageComponentCollector({
      filter: i => i.user.id === interaction.user.id && i.customId.startsWith(`${idBase}:`),
      time: TEMPO_PAINEL_MS
    });
    coletor.on('collect', async i => {
      if (i.customId.endsWith(':next')) pagina = Math.min(totalPaginas - 1, pagina + 1);
      else pagina = Math.max(0, pagina - 1);
      await i.update(montar()).catch(() => {});
    });
    coletor.on('end', () => { interaction.editReply(montar(true)).catch(() => {}); });
  }
};
