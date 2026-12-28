'use strict';

// Ações explícitas da Dashboard. Não aceita customId arbitrário nem executa texto como código.
const { configuracao, produtos, tickets } = require('../DataBaseJson');
const { UserError } = require('./DashboardModules');

const ACTIONS = new Set([
  'publish-verification-panel',
  'publish-robux-panel',
  'publish-key-panel',
  'publish-separator-login-panel',
  'publish-auth02-verification',
  'update-auth02-messages',
  'publish-designer-panel',
  'publish-ticket-panel',
  'sync-ticket-panel',
  'publish-balance-panel',
  'publish-stock-request-panel',
  'publish-staff-form',
  'send-announcement',
  'reset-vera-learning',
  'adjust-user-balance',
  'finalize-giveaway',
  'reroll-giveaway',
  'cancel-giveaway',
  'refresh-product-panel',
  'publish-product-panel',
  'clear-field-stock',
  'add-ghost-stock',
  'notify-restock-waitlist',
  'import-products-marketplace',
]);

function textChannel(client, id) {
  if (typeof id !== 'string' || !/^\d{15,25}$/.test(id)) throw new UserError('Selecione um canal válido.');
  const guild = client.guilds.cache.first();
  const channel = guild?.channels.cache.get(id);
  if (!channel || ![0, 5].includes(channel.type) || !channel.isTextBased?.()) throw new UserError('O canal selecionado não é um canal de texto deste servidor.');
  return channel;
}

// Localiza um campo pelo produto + nome, sempre validando que os dois existem e batem.
function findField(values) {
  const productId = typeof values.productId === 'string' ? values.productId.trim() : '';
  const fieldId = typeof values.fieldId === 'string' ? values.fieldId.trim() : '';
  if (!productId || productId.length > 100 || !fieldId || fieldId.length > 100) throw new UserError('Selecione o produto e o campo.');
  const product = produtos.get(productId);
  if (!product) throw new UserError('O produto não existe mais. Atualize a lista e tente novamente.');
  const campos = produtos.get(`${productId}.Campos`);
  const campo = Array.isArray(campos) ? campos.find((c) => c && c.Nome === fieldId) : null;
  if (!campo) throw new UserError('O campo não existe mais neste produto. Atualize a lista e tente novamente.');
  if (!Array.isArray(campo.estoque)) campo.estoque = [];
  return { productId, fieldId, campos, campo };
}

async function refreshProductMessages(client, productId) {
  try {
    const { UpdateMessageProduto } = require('../Functions/SenderMessagesOrUpdates');
    await UpdateMessageProduto(client, productId);
  } catch (_) { /* o estoque já foi salvo; a atualização das mensagens é secundária */ }
}

async function executeAction(action, values, client, actorId = '') {
  if (!ACTIONS.has(action)) throw new UserError('Esta ação não está disponível nesta versão do bot.');
  if (!client?.guilds?.cache?.first()) throw new UserError('O bot precisa estar conectado ao servidor.');
  const guild = client.guilds.cache.first();

  if (action === 'publish-verification-panel') {
    const verifyChannel = configuracao.get('verificacao.canal');
    const verifiedRole = configuracao.get('verificacao.cargoVerificado');
    if (!verifyChannel || !verifiedRole) throw new UserError('Configure o canal e o cargo verificado antes de publicar o painel.');
    const { EnviarPainelVerificacao } = require('../Functions/VerificacaoSystem');
    const mock = { guild, guildId: guild.id, reply: async () => null, update: async () => null, editReply: async () => null, deferred: false, replied: false };
    await EnviarPainelVerificacao(mock, client);
    return 'Painel de verificação enviado no canal configurado.';
  }

  if (action === 'publish-robux-panel') {
    const channel = textChannel(client, values.channelId);
    const me = guild.members?.me;
    const perms = typeof channel.permissionsFor === 'function' && me ? channel.permissionsFor(me) : null;
    if (perms && !perms.has(['ViewChannel', 'SendMessages'])) throw new UserError(`O bot não tem permissão para ver e enviar mensagens em #${channel.name}.`);
    const { enviarMensagemRobux } = require('../Functions/PainelRobux');
    const ok = await enviarMensagemRobux({ guild }, channel.id, client);
    if (!ok) throw new UserError('Não foi possível publicar o painel de Robux nesse canal. Confira as permissões do bot e se o painel de Robux está configurado.');
    return `Painel de Robux enviado em #${channel.name}.`;
  }

  if (action === 'publish-key-panel') {
    const channel = textChannel(client, values.channelId);
    const { montarPainelResgate } = require('../Functions/SistemaKeys');
    await channel.send(montarPainelResgate());
    return `Painel de resgate de Keys enviado em #${channel.name}.`;
  }

  if (action === 'publish-separator-login-panel') {
    const channelId = configuracao.get('separadorlogin.canal');
    const channel = textChannel(client, channelId);
    const { montarPainelPublico } = require('../Functions/SeparadorLogin');
    const payload = montarPainelPublico();
    const msgId = configuracao.get('separadorlogin.msgId');
    const msgChannel = configuracao.get('separadorlogin.msgCanal');
    if (msgId && msgChannel === channel.id) {
      const previous = await channel.messages.fetch(msgId).catch(() => null);
      if (previous) {
        await previous.edit(payload);
        return `Painel Separador de Login atualizado em #${channel.name}.`;
      }
    }
    const sent = await channel.send(payload);
    configuracao.set('separadorlogin.msgId', sent.id);
    configuracao.set('separadorlogin.msgCanal', channel.id);
    return `Painel Separador de Login enviado em #${channel.name}.`;
  }

  if (action === 'publish-auth02-verification') {
    const channel = textChannel(client, values.channelId);
    const auth = require('../Functions/Auth02Mensagem');
    const result = await auth.enviar(guild, channel);
    if (!result.ok) throw new UserError(result.motivo || 'Não foi possível publicar a verificação Auth02.');
    return `Mensagem de verificação Auth02 enviada em #${channel.name}.`;
  }

  if (action === 'update-auth02-messages') {
    const result = await require('../Functions/Auth02Mensagem').atualizarEnviadas(client, guild);
    if (result.erro) throw new UserError(result.erro);
    return `Mensagens atualizadas: ${result.atualizadas}; reenviar: ${result.reenviar}; removidas: ${result.removidas}; falhas: ${result.falhas}.`;
  }

  if (action === 'publish-designer-panel') {
    const channel = textChannel(client, values.channelId);
    const result = await require('../Functions/LojaDesign').publishPublicPanel(client, guild, channel.id);
    return `Painel público de designers publicado em #${channel.name}.`;
  }

  if (action === 'publish-balance-panel') {
    const channel = textChannel(client, values.channelId);
    const { montarPainelPublico } = require('../Functions/SaldoSystem');
    await channel.send(montarPainelPublico(guild.name));
    return `Painel de saldo enviado em #${channel.name}.`;
  }

  if (action === 'publish-stock-request-panel') {
    const channel = textChannel(client, values.channelId);
    if (!configuracao.get('solicitarStock.canalLogs')) throw new UserError('Configure o canal de logs de solicitações de estoque no painel do bot antes de publicar.');
    const stockEmbed = configuracao.get('solicitarStock.embed') || {};
    if (!stockEmbed.titulo) throw new UserError('Configure o título da mensagem do painel de solicitar stock antes de publicar.');
    const { PostarPainelStock } = require('../Functions/PainelSolicitarStock');
    const mock = { reply: async () => null, update: async () => null, deferred: false, replied: false };
    await PostarPainelStock(mock, channel.id, client);
    return `Painel de solicitar stock enviado em #${channel.name}.`;
  }

  if (action === 'publish-staff-form') {
    const { EnviarPainelFormulario } = require('../Functions/FormularioSystem');
    const mock = { guild, guildId: guild.id, reply: async () => null, update: async () => null, editReply: async () => null, followUp: async () => null, deferred: false, replied: false };
    await EnviarPainelFormulario(mock, client);
    return 'Publicação do painel de candidatura de staff executada.';
  }

  if (action === 'reset-vera-learning') {
    if (values.confirmation !== 'RESET_VERA') throw new UserError('Confirme explicitamente o reset do aprendizado da Vera.');
    require('../Functions/VeraIA').resetarAprendizado();
    return 'Aprendizado e fatos da Vera foram resetados.';
  }

  if (action === 'adjust-user-balance') {
    if (values.confirmation !== 'ADJUST_BALANCE') throw new UserError('Confirme explicitamente o ajuste de saldo.');
    const userId = String(values.userId || '');
    if (!/^\d{15,25}$/.test(userId)) throw new UserError('Informe um ID de usuário Discord válido.');
    const operation = values.operation;
    if (!['add', 'remove', 'set'].includes(operation)) throw new UserError('Selecione uma operação de saldo válida.');
    let raw = String(values.amount || '').trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
    if (raw.includes(',')) raw = raw.replace(/\./g, '').replace(',', '.');
    if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) throw new UserError('Informe um valor em reais válido, por exemplo 25,50.');
    const cents = Math.round(Number(raw) * 100);
    if (!Number.isSafeInteger(cents) || cents > 100_000_000 || (operation !== 'set' && cents <= 0)) throw new UserError('O valor deve ser positivo para adicionar/remover e não pode passar de R$ 1.000.000,00.');
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member || member.user?.bot) throw new UserError('Não encontrei um usuário humano deste servidor com esse ID.');
    const { configuracao } = require('../DataBaseJson');
    const logId = configuracao.get('Saldo.canalLogs') || configuracao.get('ConfigChannels.systemlogs');
    if (!logId) throw new UserError('Configure um canal de logs do saldo antes de realizar ajustes pela Dashboard.');
    const logChannel = await client.channels.fetch(logId).catch(() => null);
    if (!logChannel?.isTextBased?.() || !logChannel.send) throw new UserError('O canal de logs do saldo não está disponível ou não é um canal de texto.');
    const api = require('../Functions/SaldoSystem');
    const before = api.getSaldo(userId);
    if (operation === 'add') api.creditar(userId, cents, { tipo: 'ajuste', desc: `Adicionado pela Dashboard por ${actorId || 'administrador'}` });
    else if (operation === 'remove') { if (!api.debitar(userId, cents, { tipo: 'ajuste', desc: `Removido pela Dashboard por ${actorId || 'administrador'}` })) throw new UserError('O usuário não tem saldo suficiente para remover esse valor.'); }
    else api.definirSaldo(userId, cents, `Definido pela Dashboard por ${actorId || 'administrador'}`);
    const after = api.getSaldo(userId);
    const money = (v) => `R$ ${(Number(v) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    let logOk = false;
    try { await logChannel.send({ content: `**Ajuste de saldo pela Dashboard**\nUsuário: <@${userId}> (\`${userId}\`)\nOperação: ${operation === 'add' ? 'Adicionar' : operation === 'remove' ? 'Remover' : 'Definir'} ${money(cents)}\nSaldo anterior: ${money(before)}\nSaldo atual: ${money(after)}\nAdministrador da Dashboard (ID interno): ${actorId || 'não identificado'}`, allowedMentions: { parse: [] } }); logOk = true; } catch { /* o ajuste já foi gravado; sinalizar log ausente no resultado */ }
    return `Saldo atualizado: ${money(after)}.${logOk ? ' Registro enviado ao canal de logs.' : ' Atenção: o saldo foi atualizado, mas o envio do log falhou.'}`;
  }

  if (action === 'send-announcement') {
    const db = require('./DashboardModules').dbFor('anuncios');
    const draft = db.get('dashboardDraft');
    if (!draft || !draft.canal) throw new UserError('Configure o canal do anúncio antes de enviar.');
    const channel = textChannel(client, draft.canal);
    const { montarAnuncio, validarConteudo } = require('../Functions/Anuncios');
    const error = validarConteudo(draft);
    if (error) throw new UserError(error.replace(/\*\*/g, '').replace(/`/g, '').slice(0, 300));
    const annId = `dash${Date.now().toString(36)}`;
    const message = await channel.send(montarAnuncio(draft, { annId }));
    // Botões de resposta, cargo e Marketplace precisam ficar registrados para continuarem funcionando (inclusive depois de reiniciar o bot).
    try { require('../Functions/Anuncios').registrarBotoes(annId, { guildId: guild.id, canalId: channel.id, mensagemId: message.id, autorId: actorId, botoes: draft.botoes }); } catch (_) { /* o anúncio já foi enviado */ }
    return `Anúncio enviado em #${channel.name} (mensagem ${message.id}).`;
  }


  if (action === 'import-products-marketplace') {
    // Copia os produtos cadastrados no bot para o Marketplace do vendedor (um produto do Marketplace por campo do bot).
    // Estoque e conteúdo entregue só vão se a pessoa pedir; produtos que já existem no Marketplace com o mesmo nome são pulados.
    const sellerId = typeof values.sellerId === 'string' ? values.sellerId.trim() : '';
    if (!/^\d{15,25}$/.test(sellerId)) throw new UserError('Sua conta da Dashboard não tem um Discord vinculado. Entre pelo Discord e tente de novo.');
    const withStock = values.withStock === 'sim';
    const mp = require('./Marketplace');
    if (!mp.isConfigured()) throw new UserError('O Marketplace ainda não está conectado à Dashboard deste bot.');
    const actor = { id: sellerId };
    const cats = await mp.api('categories', null);
    if (!cats.ok) throw new UserError(String(cats.message || 'Não consegui carregar as categorias do Marketplace.').slice(0, 200));
    const slugs = (Array.isArray(cats.data) ? cats.data : []).map((c) => String(c.slug || '')).filter(Boolean);
    const wanted = typeof values.category === 'string' ? values.category.trim().toLowerCase() : '';
    const category = slugs.includes(wanted) ? wanted : (slugs.find((x) => /outro|other|geral|diversos/.test(x)) || slugs[0]);
    if (!category) throw new UserError('O Marketplace ainda não tem categorias ativas.');
    const mine = await mp.api('product.list', actor);
    if (!mine.ok) throw new UserError(String(mine.message || 'Não consegui consultar seus produtos no Marketplace.').slice(0, 200));
    const taken = new Set((Array.isArray(mine.data) ? mine.data : []).map((p) => String(p.name || '').trim().toLowerCase()));
    const https = (u) => (typeof u === 'string' && /^https:\/\/[^\s]{3,480}$/.test(u.trim()) ? u.trim() : '');
    const all = (produtos.all() || []).filter((e) => e && typeof e.ID === 'string' && !e.ID.includes('.') && e.data && typeof e.data === 'object');
    const r = { criados: 0, pulados: 0, erros: 0, itens: 0 };
    let firstError = '';
    let stop = false;
    for (const { ID, data } of all) {
      if (stop) break;
      const cfg = data.Config || {};
      const base = String(cfg.name || ID).trim();
      const campos = Array.isArray(data.Campos) ? data.Campos.filter((c) => c && c.Nome) : [];
      if (campos.length === 0) { r.pulados += 1; continue; }
      const images = [https(cfg.banner), https(cfg.icon)].filter(Boolean).filter((u, i, arr) => arr.indexOf(u) === i).slice(0, 5);
      for (const campo of campos) {
        const name = (campos.length > 1 ? `${base} - ${campo.Nome}` : base).slice(0, 80);
        if (name.length < 3 || taken.has(name.toLowerCase())) { r.pulados += 1; continue; }
        const desc = String(campo.desc || cfg.desc || '').trim();
        const body = {
          name, price: Number(campo.valor || 0).toFixed(2).replace('.', ','),
          description: (desc.length >= 10 ? desc : `${name} - produto importado do bot da loja.`).slice(0, 4000),
          category, images,
        };
        const itens = Array.isArray(campo.estoque) ? campo.estoque.map(String).filter(Boolean) : [];
        const infinito = campo.estoqueInfinito === true && String(campo.itemInfinito || '').trim();
        if (cfg.entrega === 'Sim' && infinito && withStock) { body.delivery_type = 'STATIC'; body.static_content = String(campo.itemInfinito).trim().slice(0, 4000); body.unlimited_stock = true; }
        else if (cfg.entrega === 'Sim') body.delivery_type = 'AUTO_STOCK';
        else { body.delivery_type = 'MANUAL'; body.unlimited_stock = true; }
        const c = await mp.api('product.create', actor, body);
        if (!c.ok) {
          r.erros += 1; if (!firstError) firstError = `${name}: ${String(c.message || c.error || 'erro').slice(0, 140)}`;
          if (c.error === 'product_limit' || c.status === 401 || c.status === 503) stop = true;
          if (stop) break;
          continue;
        }
        taken.add(name.toLowerCase()); r.criados += 1;
        if (withStock && body.delivery_type === 'AUTO_STOCK' && itens.length) {
          for (let i = 0; i < itens.length; i += 500) {
            const s2 = await mp.api('stock.add', actor, { product_id: c.data.id, items: itens.slice(i, i + 500).join('\n') });
            if (s2.ok) r.itens += Number(s2.data && s2.data.added) || 0; else { if (!firstError) firstError = `${name}: ${String(s2.message || 'falha ao enviar o estoque').slice(0, 140)}`; break; }
          }
        }
      }
    }
    const resumo = `${r.criados} criado(s), ${r.pulados} já existente(s) ou sem campo, ${r.erros} com erro${withStock ? `, ${r.itens} item(ns) de estoque enviados` : ''}${firstError ? ` · ${firstError}` : ''}`.slice(0, 480);
    require('./DashboardModules').dbFor('configuracao').set('marketplace.ultimaImportacao', { em: Date.now(), resumo });
    if (r.criados === 0 && r.erros > 0) throw new UserError(firstError || 'Nenhum produto foi importado.');
    return `Importação concluída: ${resumo}`.slice(0, 200);
  }

  if (action === 'publish-ticket-panel') {
    const panelId = typeof values.panelId === 'string' ? values.panelId : '';
    if (!/^ticket_[A-Za-z0-9_-]{1,80}$/.test(panelId)) throw new UserError('Selecione um painel de ticket válido.');
    const panel = tickets.get(`tickets.paineis.${panelId}`);
    if (!panel) throw new UserError('Este painel de ticket não existe mais.');
    if (!Object.keys(panel.funcoes || {}).length) throw new UserError('Adicione pelo menos uma categoria ao painel antes de publicar.');
    const channel = textChannel(client, values.channelId);
    const mock = { guild, guildId: guild.id, editReply: async () => null, reply: async () => null, followUp: async () => null, deferUpdate: async () => null, deferred: false, replied: false };
    await require('../Functions/TicketAcoes').PostarTicket(mock, panelId, channel);
    const after = tickets.get(`tickets.paineis.${panelId}`);
    if (!Array.isArray(after?.mensagens) || !after.mensagens.some((m) => m.channelId === channel.id)) throw new UserError('O bot não conseguiu publicar o painel de ticket. Confira as permissões do canal.');
    return `Painel de ticket publicado em #${channel.name}.`;
  }

  if (action === 'sync-ticket-panel') {
    const panelId = typeof values.panelId === 'string' ? values.panelId : '';
    if (!/^ticket_[A-Za-z0-9_-]{1,80}$/.test(panelId)) throw new UserError('Selecione um painel de ticket válido.');
    const panel = tickets.get(`tickets.paineis.${panelId}`);
    if (!panel) throw new UserError('Este painel de ticket não existe mais.');
    if (!Array.isArray(panel.mensagens) || panel.mensagens.length === 0) throw new UserError('Este painel ainda não tem mensagens publicadas.');
    const mock = { guild, guildId: guild.id, editReply: async () => null, reply: async () => null, followUp: async () => null, deferUpdate: async () => null, deferred: false, replied: false };
    await require('../Functions/TicketAcoes').SincronizarTicket(mock, panelId, client);
    return 'Sincronização do painel de ticket executada. Confira se todas as mensagens publicadas foram atualizadas.';
  }

  if (['finalize-giveaway', 'reroll-giveaway', 'cancel-giveaway'].includes(action)) {
    const giveawayId = typeof values.giveawayId === 'string' ? values.giveawayId : '';
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(giveawayId)) throw new UserError('Selecione um sorteio válido.');
    const giveaway = require('../DataBaseJson').sorteios.get(giveawayId);
    if (!giveaway) throw new UserError('Este sorteio não existe mais.');
    const handlers = require('../Functions/PainelSorteios');
    if (action === 'finalize-giveaway') {
      if (giveaway.status !== 'ativo') throw new UserError('Só é possível finalizar um sorteio ativo.');
      await handlers.finalizarSorteio(giveawayId, client);
      return 'Sorteio finalizado.';
    }
    if (action === 'reroll-giveaway') {
      if (giveaway.status !== 'finalizado') throw new UserError('Só é possível sortear novamente um sorteio já finalizado.');
      const mock = { reply: async () => null, update: async () => null, editReply: async () => null, followUp: async () => null, deferred: false, replied: false };
      await handlers.rerollSorteio(mock, giveawayId, client);
      return 'Novo sorteio de vencedores realizado.';
    }
    if (giveaway.status !== 'ativo') throw new UserError('Só é possível cancelar um sorteio ativo.');
    const mock = { update: async () => null, reply: async () => null, editReply: async () => null, followUp: async () => null, deferred: false, replied: false };
    await handlers.descontinuarSorteio(mock, giveawayId, client);
    return 'Sorteio cancelado.';
  }

  if (action === 'publish-product-panel') {
    const productId = typeof values.productId === 'string' ? values.productId.trim() : '';
    if (!productId || productId.length > 100) throw new UserError('Selecione um produto válido.');
    const product = produtos.get(productId);
    if (!product) throw new UserError('O produto não existe mais. Atualize a lista e tente novamente.');
    if (!Array.isArray(product.Campos) || product.Campos.length === 0) throw new UserError('Adicione pelo menos um campo ao produto antes de publicar o painel de venda.');
    const channel = textChannel(client, values.channelId);

    // Personalização opcional do botão (igual ao modal do Discord; só vale para produto com 1 campo).
    const opts = {};
    if (values.buttonStyle !== undefined && values.buttonStyle !== '') {
      if (!['verde', 'azul', 'cinza', 'vermelho'].includes(values.buttonStyle)) throw new UserError('Estilo de botão inválido. Use verde, azul, cinza ou vermelho.');
      opts.style = values.buttonStyle;
    }
    if (values.buttonLabel !== undefined && String(values.buttonLabel).trim() !== '') {
      const label = String(values.buttonLabel).trim();
      if (label.length > 80) throw new UserError('O texto do botão pode ter no máximo 80 caracteres.');
      opts.label = label;
    }
    if (values.buttonEmoji !== undefined && String(values.buttonEmoji).trim() !== '') {
      const emoji = String(values.buttonEmoji).trim();
      if (!/^<a?:\w+:\d+>$|^\p{Emoji}$/u.test(emoji)) throw new UserError('Emoji inválido. Use um emoji padrão ou um emoji personalizado do servidor.');
      opts.emoji = emoji;
    }

    const me = guild.members?.me;
    const perms = typeof channel.permissionsFor === 'function' && me ? channel.permissionsFor(me) : null;
    if (perms && !perms.has(['ViewChannel', 'SendMessages'])) throw new UserError(`O bot não tem permissão para ver e enviar mensagens em #${channel.name}.`);

    const { publicarProdutoEmCanal } = require('../Functions/SenderMessagesOrUpdates');
    let message;
    try {
      message = await publicarProdutoEmCanal(client, productId, channel, opts);
    } catch (e) {
      if (e && e.message === 'PRODUTO_INEXISTENTE') throw new UserError('O produto não existe mais. Atualize a lista e tente novamente.');
      if (e && e.message === 'SEM_CAMPOS') throw new UserError('Adicione pelo menos um campo ao produto antes de publicar o painel de venda.');
      if (e && (e.code === 50013 || e.code === 50001)) throw new UserError(`O bot não tem permissão para enviar mensagens em #${channel.name}.`);
      throw e; // erro inesperado: o bot registra e a Dashboard mostra uma mensagem genérica
    }
    const registrado = (produtos.get(`${productId}.mensagens`) || []).some((m) => m && m.mesageid === message.id);
    if (!registrado) throw new UserError('O painel foi enviado, mas não consegui registrá-lo para futuras atualizações. Use “Publicar” novamente se precisar.');
    return `Painel do produto “${productId.slice(0, 80)}” publicado em #${channel.name}.`;
  }

  if (action === 'refresh-product-panel') {
    const productId = typeof values.productId === 'string' ? values.productId.trim() : '';
    if (!productId || productId.length > 100) throw new UserError('Selecione um produto válido.');
    const product = produtos.get(productId);
    if (!product) throw new UserError('O produto não existe mais. Atualize a lista e tente novamente.');
    if (!Array.isArray(product.mensagens) || product.mensagens.length === 0) throw new UserError('Este produto ainda não tem um painel publicado. Use “Publicar painel de venda” primeiro.');
    const { UpdateMessageProduto } = require('../Functions/SenderMessagesOrUpdates');
    const r = (await UpdateMessageProduto(client, productId)) || {};
    const ok = Number(r.atualizadas) || 0;
    const falhas = Number(r.falhas) || 0;
    if (ok === 0) throw new UserError('Não consegui atualizar nenhuma mensagem: elas podem ter sido apagadas ou o bot perdeu acesso ao canal. Publique o painel novamente.');
    return `Painel do produto “${productId.slice(0, 80)}” atualizado em ${ok} mensagem(ns)${falhas ? `; ${falhas} não encontrada(s)` : ''}.`;
  }

  if (action === 'clear-field-stock') {
    // Mesma regra do botão "Limpar estoque" do Discord: exige digitar "sim".
    if (String(values.confirmation || '').trim().toLowerCase() !== 'sim') throw new UserError('Confirmação não validada. Digite "sim" para apagar todo o estoque.');
    const { productId, fieldId, campos, campo } = findField(values);
    const removidos = campo.estoque.length;
    campo.estoque = [];
    campo.estoqueInfinito = false;
    delete campo.itemInfinito;
    await produtos.set(`${productId}.Campos`, campos);
    await refreshProductMessages(client, productId);
    return `Estoque do campo “${fieldId.slice(0, 80)}” limpo (${removidos} item(ns) removido(s)).`;
  }

  if (action === 'add-ghost-stock') {
    const qtd = Number(values.quantity);
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > 10000) throw new UserError('Informe uma quantidade inteira entre 1 e 10000.');
    const rotulo = typeof values.label === 'string' ? values.label.trim() : '';
    if (rotulo.length > 80) throw new UserError('O valor fantasma pode ter no máximo 80 caracteres.');
    const { productId, fieldId, campos, campo } = findField(values);
    const base = rotulo || 'Item fantasma';
    const itens = Array.from({ length: qtd }, (_, i) => `${base} ${i + 1}/${qtd}`);
    campo.estoque.push(...itens);
    await produtos.set(`${productId}.Campos`, campos);
    await produtos.set(`${productId}.UltimaReposicao`, Date.now());
    await refreshProductMessages(client, productId);
    try {
      const { notificarStockAdicionado } = require('../Functions/StockAutoNotify');
      const p = notificarStockAdicionado(client, productId, fieldId, qtd, campo.estoque.length, produtos.get(`${productId}.mensagens`) || []);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) { /* aviso opcional */ }
    return `${qtd} item(ns) fantasma adicionado(s) ao campo “${fieldId.slice(0, 80)}”.`;
  }

  if (action === 'notify-restock-waitlist') {
    const { productId, fieldId, campos, campo } = findField(values);
    const lista = Array.isArray(campo.avisar) ? [...new Set(campo.avisar.filter((x) => typeof x === 'string' && /^\d{15,25}$/.test(x)))] : [];
    if (lista.length === 0) throw new UserError('Nenhum usuário na lista de espera deste campo.');
    const mensagens = produtos.get(`${productId}.mensagens`) || [];
    const m = mensagens[0];
    if (!m || !m.guildid || !m.channelid || !m.mesageid) throw new UserError('Este produto não tem painel publicado para o botão de compra. Publique o painel primeiro.');
    const qtd = Number.isInteger(Number(values.quantity)) && Number(values.quantity) > 0 ? Number(values.quantity) : campo.estoque.length;
    const { ActionRowBuilder, ButtonBuilder } = require('discord.js');
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setURL(`https://discord.com/channels/${m.guildid}/${m.channelid}/${m.mesageid}`).setLabel('Comprar Produto').setEmoji(require('../Functions/EmojiAuto').eAuto('_cart_emoji')).setStyle(5));
    let enviados = 0;
    for (const userId of lista) {
      try {
        const user = await client.users.fetch(userId);
        await user.send({ components: [row], content: `# ${campo.Nome} foi reabastecido!\n- Olá <@${userId}>, o produto \`${campo.Nome}\` teve \`${qtd}\` item(ns) reabastecido(s).` });
        enviados++;
      } catch (_) { /* DM fechada ou usuário saiu: segue para o próximo */ }
    }
    campo.avisar = [];
    await produtos.set(`${productId}.Campos`, campos);
    return `Lista de espera avisada: ${enviados} de ${lista.length} usuário(s) receberam a mensagem.`;
  }

  throw new UserError('Ação desconhecida.');
}

module.exports = { ACTIONS, executeAction };
