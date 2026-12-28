'use strict';
const fs = require('fs');
const path = require('path');
// Catálogo 2: demais sistemas. Todas as chaves abaixo foram conferidas no código que as LÊ (não só onde são gravadas).
// Coleções (produtos, campos, cupons...) trabalham sobre os mesmos bancos que os painéis do Discord usam: o que for
// criado/editado aqui aparece no Discord e vice-versa. Depois de mexer em produto/campo/estoque o bot atualiza a
// mensagem publicada da loja (UpdateMessageProduto), como faz o painel.
module.exports = (b, { getPath, setPath, dbFor, UserError }) => {
  const { toggle, text, area, num, color, url, select, channel, voiceChannel, role, secret, channels, list, lines, stat } = b;
  void setPath;
  const parseKeyItems = (raw) => {
    if (typeof raw !== 'string') throw new UserError('O estoque manual precisa ser texto.');
    const items = raw.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (items.length > 500) throw new UserError('Uma key aceita no máximo 500 itens de estoque.');
    if (items.some((x) => x.length > 1000 || /[\u0000]/.test(x))) throw new UserError('Cada item de estoque deve ter até 1000 caracteres.');
    return items;
  };
  /* ───────────── Anúncios: botões (mesma estrutura do /anuncios) ───────────── */
  let announceClient = null; // atualizado a cada sincronização pelo módulo "anuncios"
  const announceDraft = () => dbFor('anuncios').get('dashboardDraft') || { canal: '', tipo: 'v2', titulo: '', texto: '', cor: '', banner: '', thumb: '', rodape: '', botoes: [] };
  const announceButtons = () => { const d = announceDraft(); return Array.isArray(d.botoes) ? d.botoes.map((b) => ({ ...b })) : []; };
  const announceSave = (d, list) => dbFor('anuncios').set('dashboardDraft', { ...d, botoes: list });
  const announceTypeName = (t) => ({ link: 'Link', resposta: 'Resposta', cargo: 'Cargo', marketplace: 'Marketplace no Discord', site: 'Marketplace no site' })[t] || 'Botão';
  const announceStyleName = (e) => ({ primary: 'azul', secondary: 'cinza', success: 'verde', danger: 'vermelho' })[e] || 'cinza';
  function announceFinalize(o) {
    const An = require('../Functions/Anuncios');
    if (!An.BOTAO_TIPOS[o.tipo]) throw new UserError('Tipo de botão inválido.');
    o.label = String(o.label || '').trim().slice(0, 80);
    if (!o.label) { if (o.tipo === 'marketplace' || o.tipo === 'site') o.label = 'Marketplace'; else throw new UserError('O botão precisa de um texto.'); }
    const em = An.lerEmoji(o.emoji);
    if (!em.ok) throw new UserError('Emoji inválido. Use o nome de um emoji do bot (ex.: _cart_emoji) ou <:nome:id>. Emoji comum não é aceito.');
    o.emoji = em.valor;
    const es = An.lerEstilo(o.estilo, o.tipo === 'marketplace' ? 'success' : 'secondary');
    if (!es) throw new UserError('Cor inválida.');
    o.estilo = es;
    const mp = require('../Lib/Marketplace');
    if (o.tipo === 'link') {
      if (!/^https:\/\/[^\s]{3,480}$/.test(String(o.url || ''))) throw new UserError('Link inválido. Use um link completo que comece com https://');
      delete o.resposta; delete o.cargoId; delete o.cargoNome;
    } else if (o.tipo === 'resposta') {
      o.resposta = String(o.resposta || '').trim().slice(0, 1800);
      if (!o.resposta) throw new UserError('A resposta não pode ficar vazia.');
      delete o.url; delete o.cargoId; delete o.cargoNome;
    } else if (o.tipo === 'cargo') {
      const guild = announceClient?.guilds?.cache?.first();
      const role = guild?.roles?.cache?.get(String(o.cargoId || ''));
      if (!guild) throw new UserError('O bot ainda não carregou o servidor. Tente de novo em instantes.');
      const problem = An.cargoProblema(guild, role);
      if (problem) throw new UserError(problem.replace(/`/g, ''));
      o.cargoNome = String(role.name).slice(0, 60); delete o.url; delete o.resposta;
    } else if (o.tipo === 'marketplace') {
      if (!mp.isConfigured()) throw new UserError('O Marketplace não está configurado neste bot.');
      delete o.url; delete o.resposta; delete o.cargoId; delete o.cargoNome;
    } else {
      const origin = mp.dashboardOrigin();
      if (!origin) throw new UserError('O Marketplace não está configurado neste bot.');
      o.url = `${origin}/marketplace`; delete o.resposta; delete o.cargoId; delete o.cargoNome;
    }
  }

  const validateKeyReward = (obj) => {
    const reward = obj.recompensa || {};
    if (reward.tipo === 'cargo') {
      if (!/^\d{15,25}$/.test(String(reward.cargoId || ''))) throw new UserError('Selecione o cargo que a key deve entregar.');
      return;
    }
    if (reward.tipo !== 'produto') throw new UserError('Tipo de recompensa inválido.');
    const perUse = Number(reward.porResgate) || 1;
    if (perUse < 1 || perUse > 100) throw new UserError('Unidades por resgate deve ficar entre 1 e 100.');
    if (reward.origem === 'manual') {
      if (!Array.isArray(reward.itens) || reward.itens.length < (Number(obj.usosMax) || 1) * perUse) throw new UserError('Estoque insuficiente: informe usos máximos × unidades por resgate, um item por linha.');
    } else if (reward.origem === 'cadastrado') {
      const product = dbFor('produtos').get(reward.produto);
      if (!product || !Array.isArray(product.Campos) || !product.Campos.some((f) => f && f.Nome === reward.campo)) throw new UserError('Selecione um produto e um campo existentes.');
    } else throw new UserError('Selecione a origem da recompensa do produto.');
  };

  const validateTicketHours = (h) => {
    h.diaInicio = Number(h.diaInicio); h.diaFim = Number(h.diaFim);
    if (!Number.isInteger(Number(h.diaInicio)) || Number(h.diaInicio) < 0 || Number(h.diaInicio) > 6 || !Number.isInteger(Number(h.diaFim)) || Number(h.diaFim) < 0 || Number(h.diaFim) > 6) throw new UserError('Os dias do horário de atendimento devem ser de domingo (0) a sábado (6).');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(h.abertura || '')) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(h.fechamento || ''))) throw new UserError('Informe os horários no formato HH:mm.');
    try { new Intl.DateTimeFormat('en-US', { timeZone: h.fuso || 'America/Sao_Paulo' }); } catch { throw new UserError('O fuso horário deve ser um identificador IANA válido.'); }
  };
  const parseTicketFunctions = (raw) => {
    if (typeof raw !== 'string') throw new UserError('Informe as categorias do painel.');
    const out = {};
    for (const line of raw.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) {
      const [idRaw, nameRaw, ...descriptionParts] = line.split('|');
      const id = String(idRaw || '').trim(); const name = String(nameRaw || '').trim(); const description = descriptionParts.join('|').trim();
      if (!/^[A-Za-z0-9_-]{1,50}$/.test(id) || !name || name.length > 100 || description.length > 500) throw new UserError('Cada categoria precisa seguir ID|Nome|Descrição; ID até 50, nome até 100 e descrição até 500 caracteres.');
      if (out[id]) throw new UserError(`A categoria ${id} está duplicada.`);
      if (Object.keys(out).length >= 25) throw new UserError('Cada painel pode ter no máximo 25 categorias.');
      out[id] = { nome: name, descricao: description };
    }
    return out;
  };

  /* ───────────── Lock Automático: horários e canais por servidor ───────────── */
  const autoLockModule = {
    id: 'autolock',
    label: 'Lock Automático',
    description: 'Configure horários de bloqueio e desbloqueio dos canais de texto. A configuração é gravada no autolock.json usado pelo agendador original do bot.',
    icon: 'lock',
    read(client) {
      const guild = client && client.guilds && client.guilds.cache && client.guilds.cache.first();
      if (!guild) return {};
      const cfg = dbFor('autolock').get(guild.id) || {};
      return {
        'autolock.ativo': !!(cfg.abrir && cfg.fechar && Array.isArray(cfg.channels) && cfg.channels.length),
        'autolock.abrir': cfg.abrir || '',
        'autolock.fechar': cfg.fechar || '',
        'autolock.channels': Array.isArray(cfg.channels) ? cfg.channels.map(String) : [],
        'autolock.status': cfg.abrir && cfg.fechar && Array.isArray(cfg.channels) && cfg.channels.length ? `Ativo · ${cfg.channels.length} canal(is)` : 'Desativado ou incompleto',
      };
    },
    apply(client, values) {
      const guild = client && client.guilds && client.guilds.cache && client.guilds.cache.first();
      if (!guild) throw new Error('O bot precisa estar conectado a um servidor para configurar o Lock Automático.');
      const db = dbFor('autolock');
      const current = db.get(guild.id) || {};
      if (Object.prototype.hasOwnProperty.call(values, 'autolock.ativo') && values['autolock.ativo'] === false) {
        db.delete(guild.id);
        return ['autolock.ativo'];
      }
      const next = {
        abrir: Object.prototype.hasOwnProperty.call(values, 'autolock.abrir') ? values['autolock.abrir'] : (current.abrir || ''),
        fechar: Object.prototype.hasOwnProperty.call(values, 'autolock.fechar') ? values['autolock.fechar'] : (current.fechar || ''),
        channels: Object.prototype.hasOwnProperty.call(values, 'autolock.channels') ? values['autolock.channels'] : (Array.isArray(current.channels) ? current.channels : []),
        serverid: guild.id,
      };
      const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;
      if (!timePattern.test(next.abrir) || !timePattern.test(next.fechar)) throw new Error('Informe os horários de bloqueio e desbloqueio no formato HH:mm.');
      if (!Array.isArray(next.channels) || next.channels.length < 1 || next.channels.length > 25) throw new Error('Selecione de 1 a 25 canais de texto.');
      const cache = guild.channels && guild.channels.cache;
      for (const id of next.channels) {
        const ch = cache && cache.get(id);
        if (!ch || (typeof ch.isTextBased === 'function' && !ch.isTextBased()) || (ch.type !== undefined && ![0, 5].includes(ch.type))) {
          throw new Error('Um dos canais selecionados não é um canal de texto válido deste servidor.');
        }
      }
      db.set(guild.id, next);
      return Object.keys(values);
    },
    sections: [
      { title: 'Agendamento diário (horário de Brasília)', fields: [
        toggle('autolock.ativo', 'Lock Automático ativo', { virtual: true, help: 'Desativar remove a configuração deste servidor do agendador.' }),
        text('autolock.abrir', 'Horário de bloqueio (HH:mm)', { maxLength: 5, pattern: '^([01]\\d|2[0-3]):([0-5]\\d)$', patternHint: 'Use o formato de 24 horas HH:mm, por exemplo 22:00.', virtual: true }),
        text('autolock.fechar', 'Horário de desbloqueio (HH:mm)', { maxLength: 5, pattern: '^([01]\\d|2[0-3]):([0-5]\\d)$', patternHint: 'Use o formato de 24 horas HH:mm, por exemplo 08:00.', virtual: true }),
        channels('autolock.channels', 'Canais de texto', { maxItems: 25, virtual: true, help: 'O bot bloqueará e desbloqueará o envio de mensagens nos canais escolhidos.' }),
        stat('autolock.status', 'Estado atual'),
      ]},
    ],
  };

  /* ───────────── Mensagens Automáticas: usa o mesmo msgauto.json do agendador ───────────── */
  const msgAutoPath = path.resolve(__dirname, '../DataBaseJson/msgauto.json');
  const readAutoMessages = () => {
    try {
      const raw = fs.readFileSync(msgAutoPath, 'utf8').trim();
      const data = raw ? JSON.parse(raw) : [];
      return Array.isArray(data) ? data.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : [];
    } catch (error) {
      if (error && error.code === 'ENOENT') return [];
      throw new Error('Não foi possível ler as mensagens automáticas.');
    }
  };
  const saveAutoMessages = (rows) => {
    fs.mkdirSync(path.dirname(msgAutoPath), { recursive: true });
    const tmp = `${msgAutoPath}.dashboard-tmp`;
    fs.writeFileSync(tmp, JSON.stringify(rows, null, 2));
    fs.renameSync(tmp, msgAutoPath);
  };
  const ensureAutoMessageIds = () => {
    const rows = readAutoMessages();
    let changed = false;
    for (const row of rows) {
      if (typeof row.id !== 'string' || !row.id) {
        row.id = `msg-${require('crypto').randomUUID()}`;
        changed = true;
      }
    }
    if (changed) saveAutoMessages(rows);
    return rows;
  };
  const autoMessagesModule = {
    id: 'mensagens_automaticas',
    label: 'Mensagens Automáticas',
    description: 'Crie e edite mensagens periódicas enviadas pelo agendador existente do bot.',
    icon: 'messages-square',
    collection: {
      itemLabel: 'mensagem automática', canCreate: true, canDelete: true,
      createKeys: ['ativo', 'tipo', 'intervalo', 'canais', 'content', 'embed.titulo', 'embed.descricao', 'embed.cor', 'embed.imagem', 'container.titulo', 'container.conteudo', 'botao.texto', 'botao.url'],
      handlers: {
        idRule: (id) => (/^[A-Za-z0-9_-]{1,100}$/.test(id) ? null : 'Use apenas letras, números, hífen e sublinhado no identificador.'),
        list: () => ensureAutoMessageIds().map((obj) => ({ id: obj.id, obj })),
        title: (obj, id) => String(obj.embed?.titulo || obj.container?.titulo || obj.content || id).slice(0, 120),
        subtitle: (obj) => `${obj.ativo ? 'Ativa' : 'Pausada'} · ${obj.tipo || 'content'} · intervalo ${Number(obj.intervalo) || 0}s`,
        exists: (id) => ensureAutoMessageIds().some((obj) => obj.id === id),
        mutate(id, fn) {
          const rows = ensureAutoMessageIds();
          const obj = rows.find((row) => row.id === id);
          if (!obj) return false;
          fn(obj);
          saveAutoMessages(rows);
          return true;
        },
        create(id, clean, fill) {
          const rows = ensureAutoMessageIds();
          const obj = { id, ativo: false, tipo: 'content', intervalo: 3600, canais: [], content: '', embed: { titulo: '', descricao: '', cor: '#2b2d31', imagem: '' }, container: { titulo: '', conteudo: '' }, botao: { texto: '', url: '' }, lastSent: 0, lastMessageIds: {} };
          fill(obj);
          rows.push(obj);
          saveAutoMessages(rows);
        },
        remove(id) {
          const rows = ensureAutoMessageIds();
          const next = rows.filter((obj) => obj.id !== id);
          if (next.length === rows.length) return false;
          saveAutoMessages(next);
          return true;
        },
      },
    },
    sections: [
      { title: 'Agendamento', fields: [
        toggle('ativo', 'Mensagem ativa'),
        select('tipo', 'Formato da mensagem', [{ value: 'content', label: 'Texto simples' }, { value: 'embed', label: 'Embed' }, { value: 'container', label: 'Componentes V2' }]),
        num('intervalo', 'Intervalo (segundos)', { min: 30, max: 604800, integer: true, help: 'O agendador verifica mensagens a cada 30 segundos; mínimo de 30s e máximo de 7 dias.' }),
        channels('canais', 'Canais de envio', { maxItems: 25 }),
      ]},
      { title: 'Texto simples', fields: [ area('content', 'Conteúdo', { maxLength: 2000 }) ] },
      { title: 'Embed', fields: [
        text('embed.titulo', 'Título do embed', { maxLength: 256 }),
        area('embed.descricao', 'Descrição do embed', { maxLength: 4000 }),
        color('embed.cor', 'Cor do embed', { default: '#2b2d31' }),
        url('embed.imagem', 'Imagem do embed (URL HTTPS)', { maxLength: 500 }),
      ]},
      { title: 'Componentes V2', fields: [
        text('container.titulo', 'Título do container', { maxLength: 256 }),
        area('container.conteudo', 'Conteúdo do container', { maxLength: 4000 }),
      ]},
      { title: 'Botão com link (opcional)', fields: [
        text('botao.texto', 'Texto do botão', { maxLength: 80 }),
        url('botao.url', 'Destino do botão (URL HTTPS)', { maxLength: 500 }),
      ]},
    ],
  };

  /* ───────────── Canais de Estatísticas: configura as métricas existentes ───────────── */
  const statMetricDefs = {
    vendas: ['Vendas', 'Vendas: {valor}'],
    faturado: ['Faturado', 'Faturado: R$ {valor}'],
    entregas: ['Entregas', 'Entregas: {valor}'],
    clientes: ['Clientes', 'Clientes: {valor}'],
    membros: ['Membros', 'Membros: {valor}'],
    tickets_resolvidos: ['Tickets resolvidos', 'Tickets resolvidos: {valor}'],
    tickets_abertos: ['Tickets abertos', 'Tickets abertos: {valor}'],
    sorteios: ['Sorteios feitos', 'Sorteios feitos: {valor}'],
  };
  const statChannelModule = {
    id: 'canais_estatisticas',
    label: 'Canais de Estatísticas',
    description: 'Configure os canais de voz que exibem vendas, faturamento, membros, tickets e outras métricas do servidor.',
    icon: 'chart-no-axes-combined',
    read() {
      const db = dbFor('configuracao');
      const cfg = db.get('CanaisEstatisticas') || {};
      const out = {
        'cest.ativo': !!cfg.ativo,
        'cest.intervalo': Number(cfg.intervalo) >= 5 && Number(cfg.intervalo) <= 60 ? Number(cfg.intervalo) : 10,
        'cest.status': cfg.ativo ? 'Ativo' : 'Desativado',
      };
      for (const [key, [label, template]] of Object.entries(statMetricDefs)) {
        const m = (cfg.metricas || {})[key] || {};
        out[`cest.${key}.ativo`] = !!m.ativo;
        out[`cest.${key}.canal`] = m.canal || '';
        out[`cest.${key}.nome`] = m.nome || template;
        out[`cest.${key}.emoji`] = m.emoji || '';
        out[`cest.${key}.status`] = `${m.ativo && m.canal ? 'Ativo' : 'Inativo'} · ${label}`;
      }
      return out;
    },
    apply(client, values) {
      const guild = client && client.guilds && client.guilds.cache && client.guilds.cache.first();
      if (!guild) throw new Error('O bot precisa estar conectado a um servidor para configurar os Canais de Estatísticas.');
      const db = dbFor('configuracao');
      const cfg = db.get('CanaisEstatisticas') || {};
      const written = [];
      if (Object.prototype.hasOwnProperty.call(values, 'cest.ativo')) {
        cfg.ativo = values['cest.ativo'];
        written.push('cest.ativo');
      }
      if (Object.prototype.hasOwnProperty.call(values, 'cest.intervalo')) {
        const interval = values['cest.intervalo'];
        if (!Number.isInteger(interval) || interval < 5 || interval > 60) throw new Error('O intervalo deve ser de 5 a 60 minutos.');
        cfg.intervalo = interval;
        written.push('cest.intervalo');
      }
      cfg.metricas = cfg.metricas || {};
      for (const [key] of Object.entries(statMetricDefs)) {
        const prefix = `cest.${key}.`;
        const m = cfg.metricas[key] || {};
        let changed = false;
        if (Object.prototype.hasOwnProperty.call(values, `${prefix}ativo`)) { m.ativo = values[`${prefix}ativo`]; changed = true; }
        if (Object.prototype.hasOwnProperty.call(values, `${prefix}canal`)) {
          const id = values[`${prefix}canal`];
          if (id) {
            const channelObj = guild.channels?.cache?.get(id);
            if (!/^\d{15,25}$/.test(id) || !channelObj || channelObj.type !== 2) throw new Error(`Selecione um canal de voz válido do servidor para ${statMetricDefs[key][0]}.`);
          }
          m.canal = id || null;
          changed = true;
        }
        if (Object.prototype.hasOwnProperty.call(values, `${prefix}nome`)) {
          const name = values[`${prefix}nome`];
          if (name && !name.includes('{valor}')) throw new Error(`O nome de ${statMetricDefs[key][0]} precisa conter {valor}.`);
          m.nome = name;
          changed = true;
        }
        if (Object.prototype.hasOwnProperty.call(values, `${prefix}emoji`)) { m.emoji = values[`${prefix}emoji`]; changed = true; }
        if (changed && m.ativo && !m.canal) throw new Error(`Escolha um canal de voz para ${statMetricDefs[key][0]} antes de ativar a métrica.`);
        if (changed) { cfg.metricas[key] = m; written.push(...Object.keys(values).filter((field) => field.startsWith(prefix))); }
      }
      db.set('CanaisEstatisticas', cfg);
      return [...new Set(written)];
    },
    sections: [
      { title: 'Sistema', fields: [
        toggle('cest.ativo', 'Atualização automática ativa', { virtual: true }),
        num('cest.intervalo', 'Intervalo de atualização (minutos)', { min: 5, max: 60, integer: true, virtual: true, help: 'O Discord limita renomeações de canais; use de 5 a 60 minutos.' }),
        stat('cest.status', 'Estado atual'),
      ]},
      ...Object.entries(statMetricDefs).map(([key, [label]]) => ({
        title: label,
        fields: [
          toggle(`cest.${key}.ativo`, 'Métrica ativa', { virtual: true }),
          voiceChannel(`cest.${key}.canal`, 'Canal de voz', { virtual: true, help: 'Selecione um canal de voz do servidor; o bot verifica o tipo novamente ao salvar.' }),
          text(`cest.${key}.nome`, 'Modelo do nome do canal', { maxLength: 100, virtual: true, help: 'Inclua {valor}; por exemplo: Vendas: {valor}.' }),
          text(`cest.${key}.emoji`, 'Emoji opcional', { maxLength: 100, virtual: true, help: 'Emoji Unicode ou emoji customizado; o Discord só exibe Unicode no nome do canal.' }),
          stat(`cest.${key}.status`, 'Estado da métrica'),
        ],
      })),
    ],
  };

  /* ───────────── Invite Tracker: configuração por servidor ───────────── */
  const inviteDb = () => dbFor('invitetracker');
  const inviteCfg = (client) => {
    const guild = client && client.guilds && client.guilds.cache && client.guilds.cache.first();
    if (!guild) return { guild: null, cfg: null };
    const Core = require('../Lib/InviteTrackerCore');
    return { guild, cfg: Core.normalizarCfg(inviteDb().get(`cfg_${guild.id}`)) };
  };
  const inviteMsgFields = (prefix, label) => [
    text(`${prefix}.titulo`, `${label}: título`, { maxLength: 100, virtual: true }),
    area(`${prefix}.texto`, `${label}: mensagem`, { maxLength: 4000, virtual: true }),
    color(`${prefix}.cor`, `${label}: cor`, { virtual: true }),
    url(`${prefix}.banner`, `${label}: banner (URL HTTPS)`, { maxLength: 500, virtual: true }),
    url(`${prefix}.thumb`, `${label}: miniatura (URL HTTPS)`, { maxLength: 500, virtual: true }),
    text(`${prefix}.rodape`, `${label}: rodapé`, { maxLength: 200, virtual: true }),
  ];
  const inviteTrackerModule = {
    id: 'invite_tracker',
    label: 'Invite Tracker',
    description: 'Configure o rastreamento de convites, mensagens de entrada, DM e anti-fake para o servidor conectado ao bot.',
    icon: 'users',
    read(client) {
      const { guild, cfg } = inviteCfg(client);
      if (!guild || !cfg) return {};
      const Core = require('../Lib/InviteTrackerCore');
      const livro = inviteDb().get(`mem_${guild.id}`) || {};
      const bonus = inviteDb().get(`bon_${guild.id}`) || {};
      const ranking = Core.ranking(livro, bonus);
      const variaveis = Core.VARIAVEIS.map(([nome, descricao]) => `${nome} — ${descricao}`).join('\n');
      const rankingTexto = ranking.slice(0, 10).map((r, i) => `${i + 1}. <@${r.id}> — ${r.validos} válidos | ${r.entradas} entradas | ${r.saiu} saíram | ${r.fake} fake | ${r.bonus} bônus`).join('\n') || 'Ainda não há convites registrados.';
      return {
        'tracker.stats.entradas': Object.keys(livro).length,
        'tracker.stats.convidadores': ranking.length,
        'tracker.stats.validos': ranking.reduce((total, r) => total + r.validos, 0),
        'tracker.stats.bonus': Object.values(bonus).reduce((total, n) => total + (Number.isFinite(Number(n)) ? Math.trunc(Number(n)) : 0), 0),
        'tracker.stats.ranking': rankingTexto,
        'tracker.variaveis': variaveis,
        'tracker.guild': guild.name,
        'tracker.ativo': cfg.ativo,
        'tracker.msgAtiva': cfg.msgAtiva,
        'tracker.canal': cfg.canal || '',
        'tracker.apagar': cfg.apagar,
        'tracker.fake.ativo': cfg.fake.ativo,
        'tracker.fake.dias': cfg.fake.dias,
        'tracker.dm.ativa': cfg.dm.ativa,
        'tracker.msg.tipo': cfg.msg.tipo,
        'tracker.dm.tipo': cfg.dm.tipo,
        'tracker.msg.titulo': cfg.msg.titulo,
        'tracker.msg.texto': cfg.msg.texto,
        'tracker.msg.cor': cfg.msg.cor || '#5865F2',
        'tracker.msg.banner': cfg.msg.banner,
        'tracker.msg.thumb': cfg.msg.thumb,
        'tracker.msg.rodape': cfg.msg.rodape,
        'tracker.dm.titulo': cfg.dm.titulo,
        'tracker.dm.texto': cfg.dm.texto,
        'tracker.dm.cor': cfg.dm.cor || '#5865F2',
        'tracker.dm.banner': cfg.dm.banner,
        'tracker.dm.thumb': cfg.dm.thumb,
        'tracker.dm.rodape': cfg.dm.rodape,
      };
    },
    apply(client, values) {
      const { guild, cfg } = inviteCfg(client);
      if (!guild || !cfg) throw new Error('O bot precisa estar conectado a um servidor para configurar o Invite Tracker.');
      const map = {
        'tracker.ativo': (v) => { cfg.ativo = v; },
        'tracker.msgAtiva': (v) => { cfg.msgAtiva = v; },
        'tracker.canal': (v) => { cfg.canal = v || null; },
        'tracker.apagar': (v) => { cfg.apagar = v; },
        'tracker.fake.ativo': (v) => { cfg.fake.ativo = v; },
        'tracker.fake.dias': (v) => { cfg.fake.dias = v; },
        'tracker.dm.ativa': (v) => { cfg.dm.ativa = v; },
      };
      for (const prefix of ['tracker.msg', 'tracker.dm']) {
        const key = prefix === 'tracker.msg' ? 'msg' : 'dm';
        for (const field of ['tipo', 'titulo', 'texto', 'cor', 'banner', 'thumb', 'rodape']) {
          const full = `${prefix}.${field}`;
          if (Object.prototype.hasOwnProperty.call(values, full)) cfg[key][field] = values[full];
        }
      }
      const written = [];
      for (const [key, value] of Object.entries(values)) {
        if (!Object.prototype.hasOwnProperty.call(map, key)) continue;
        map[key](value); written.push(key);
      }
      for (const prefix of ['tracker.msg', 'tracker.dm']) {
        const key = prefix === 'tracker.msg' ? 'msg' : 'dm';
        for (const field of ['tipo', 'titulo', 'texto', 'cor', 'banner', 'thumb', 'rodape']) {
          const full = `${prefix}.${field}`;
          if (Object.prototype.hasOwnProperty.call(values, full)) written.push(full);
        }
      }
      inviteDb().set(`cfg_${guild.id}`, cfg);
      return written;
    },
    sections: [
      { title: 'Rastreamento e anti-fake', fields: [
        stat('tracker.guild', 'Servidor conectado'),
        toggle('tracker.ativo', 'Rastreamento de convites ativo', { virtual: true }),
        toggle('tracker.msgAtiva', 'Enviar mensagem no canal', { virtual: true }),
        channel('tracker.canal', 'Canal de entrada', { virtual: true }),
        num('tracker.apagar', 'Apagar mensagem após (segundos)', { min: 0, max: 604800, integer: true, virtual: true, help: '0 mantém a mensagem no canal; máximo de 7 dias.' }),
        toggle('tracker.fake.ativo', 'Anti-fake ativo', { virtual: true }),
        num('tracker.fake.dias', 'Idade mínima da conta (dias)', { min: 1, max: 365, integer: true, virtual: true }),
      ]},
      { title: 'Mensagem no canal', fields: [
        select('tracker.msg.tipo', 'Formato', [{ value: 'v2', label: 'Componentes V2' }, { value: 'embed', label: 'Embed' }, { value: 'content', label: 'Texto simples' }], { virtual: true }),
        ...inviteMsgFields('tracker.msg', 'Canal'),
      ]},
      { title: 'Mensagem privada', fields: [
        toggle('tracker.dm.ativa', 'Enviar mensagem privada', { virtual: true }),
        select('tracker.dm.tipo', 'Formato da DM', [{ value: 'v2', label: 'Componentes V2' }, { value: 'embed', label: 'Embed' }, { value: 'content', label: 'Texto simples' }], { virtual: true }),
        ...inviteMsgFields('tracker.dm', 'DM'),
      ]},
      { title: 'Estatísticas e variáveis', fields: [
        stat('tracker.stats.entradas', 'Entradas registradas'),
        stat('tracker.stats.convidadores', 'Convidadores no ranking'),
        stat('tracker.stats.validos', 'Convites válidos somados'),
        stat('tracker.stats.bonus', 'Bônus manuais somados'),
        area('tracker.stats.ranking', 'Top 10 de convites', { readonly: true, maxLength: 1500, virtual: true }),
        area('tracker.variaveis', 'Variáveis disponíveis nas mensagens', { readonly: true, maxLength: 3000, virtual: true }),
      ]},
    ],
  };

  /* ───────────── helpers de produtos ───────────── */
  const P = () => dbFor('produtos');
  let pendingRestock = null; // estoque recém-adicionado pela Dashboard (para o aviso de reestoque)
  const products = () => (P().all() || []).filter((e) => e && typeof e.ID === 'string' && !e.ID.includes('.') && e.data && typeof e.data === 'object');
  const productExists = (name) => typeof name === 'string' && !name.includes('.') && P().get(name) != null;
  const refresh = (client, produto) => {
    if (!client || !produto) return;
    try {
      const p = require('../Functions/SenderMessagesOrUpdates').UpdateMessageProduto(client, produto);
      if (p && typeof p.catch === 'function') p.catch(() => {}); // erro ao atualizar a mensagem não desfaz o que já foi salvo
    } catch (_) { /* idem */ }
  };
  const fmtDate = (ms) => new Date(ms).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const stripEmpty = (o, keys) => { for (const k of keys) if (o[k] === '') delete o[k]; };

  /* Itens que vivem dentro de um array de cada produto (Campos / Cupom). O id do item é o Nome (único no bot todo). */
  function perProductArray(prop, { build, afterCreate, afterMutate, afterRefresh }) {
    let last = null; // produto tocado pela última operação (para atualizar a mensagem, inclusive depois de apagar)
    const find = (id) => {
      for (const { ID, data } of products()) {
        const arr = data[prop];
        if (Array.isArray(arr) && arr.some((x) => x && x.Nome === id)) return ID;
      }
      return null;
    };
    return {
      list: () => products().flatMap(({ ID, data }) => (Array.isArray(data[prop]) ? data[prop] : [])
        .filter((x) => x && typeof x.Nome === 'string').map((x) => ({ id: x.Nome, obj: { ...x, __produto: ID } }))),
      exists: (id) => find(id) !== null,
      mutate(id, fn, clean) {
        const prod = find(id); if (!prod) return false;
        const arr = P().get(`${prod}.${prop}`);
        const item = arr.find((x) => x && x.Nome === id);
        fn(item);
        P().set(`${prod}.${prop}`, arr);
        last = prod;
        afterMutate?.(prod, item, clean);
        return true;
      },
      create(id, clean, fill) {
        const prod = clean.produto;
        const obj = build(id, clean);
        fill(obj);
        afterCreate?.(obj, clean);
        const arr = P().get(`${prod}.${prop}`) || [];
        arr.push(obj);
        P().set(`${prod}.${prop}`, arr);
        last = prod;
      },
      remove(id) {
        const prod = find(id); if (!prod) return false;
        P().set(`${prod}.${prop}`, P().get(`${prod}.${prop}`).filter((x) => !(x && x.Nome === id)));
        last = prod; return true;
      },
      afterApply: (client) => { refresh(client, last); afterRefresh?.(client, last); },
    };
  }

  const refProduto = (o = {}) => select('produto', 'Produto', [], {
    optionsFrom: 'produtos', createOnly: true, virtual: true, required: true,
    compute: (obj) => obj.__produto, check: (v) => (productExists(v) ? null : 'Produto não encontrado.'), ...o,
  });

  /* ───────────── Boas-vindas por canal: array de { id, msg, tempo } ───────────── */
  const WELCOME = 'Entradas.canaisConfig';
  const welcomeArr = () => { const a = dbFor('configuracao').get(WELCOME); return Array.isArray(a) ? a : []; };

  const fmtBRL = (n) => `R$ ${Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const readRankingCompradores = () => {
    const all = dbFor('pedidos').all() || [];
    const stats = new Map();
    for (const entry of all) {
      const d = entry && entry.data;
      if (!d || typeof d !== 'object') continue;
      const uid = d.userId || d.user;
      if (!uid) continue;
      const cur = stats.get(String(uid)) || { total: 0, pedidos: 0 };
      cur.total += Number(d.valor || d.total || d.preco || 0) || 0;
      cur.pedidos += 1;
      stats.set(String(uid), cur);
    }
    const top = [...stats.entries()].sort((a, b) => b[1].total - a[1].total).slice(0, 10);
    return {
      totalCompradores: String(stats.size),
      totalPedidos: String([...stats.values()].reduce((n, x) => n + x.pedidos, 0)),
      top10: top.length ? top.map(([id, x], i) => `${i + 1}. ${id} — ${fmtBRL(x.total)} (${x.pedidos} pedido(s))`).join('\n') : 'Nenhuma compra registrada.',
    };
  };
  const readRendimentos = () => {
    const all = dbFor('estatisticas').all() || [];
    const now = Date.now();
    const valid = all.map((e) => e && e.data).filter((d) => d && Number.isFinite(Number(d.data)) && Number(d.data) <= now);
    const total = (arr) => arr.reduce((acc, d) => ({ valor: acc.valor + (Number(d.valor) || 0), pedidos: acc.pedidos + 1, produtos: acc.produtos + (Number(d.quantidade) || 0) }), { valor: 0, pedidos: 0, produtos: 0 });
    const today = total(valid.filter((d) => now - Number(d.data) <= 86400000));
    const week = total(valid.filter((d) => now - Number(d.data) <= 7 * 86400000));
    const month = total(valid.filter((d) => now - Number(d.data) <= 30 * 86400000));
    const allTime = total(valid);
    return {
      hoje: `${fmtBRL(today.valor)} · ${today.pedidos} pedido(s) · ${today.produtos} produto(s)`,
      seteDias: `${fmtBRL(week.valor)} · ${week.pedidos} pedido(s) · ${week.produtos} produto(s)`,
      trintaDias: `${fmtBRL(month.valor)} · ${month.pedidos} pedido(s) · ${month.produtos} produto(s)`,
      total: `${fmtBRL(allTime.valor)} · ${allTime.pedidos} pedido(s) · ${allTime.produtos} produto(s)`,
    };
  };

  const readOpenCloud = () => {
    // Mostra apenas diagnóstico sem segredos. Nunca devolve client_secret, webhook ou api_key.
    const readJson = (name) => {
      try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'DataBaseJson', name), 'utf8')); }
      catch (_) { return {}; }
    };
    const root = path.join(__dirname, '..');
    const readRootJson = (name) => {
      try { return JSON.parse(fs.readFileSync(path.join(root, name), 'utf8')); }
      catch (_) { return {}; }
    };
    const link = readRootJson('link.json');
    const keyFile = readRootJson('api_key.json');
    const envKey = String(process.env.DASHBOARD_API_KEY || '').trim();
    let autoKey = ''; try { autoKey = require('./Auth02Client').chaveAtual(); } catch (_) { /* sem cliente Auth02 */ }
    const apiKey = String(autoKey || keyFile.apiKey || keyFile.api_key || keyFile.dashboardApiKey || keyFile.key || envKey).trim();
    const legacy = readRootJson('config.json');
    let idDoToken = ''; try { idDoToken = require('./Auth02Client').botIdDoToken(process.env.DISCORD_TOKEN || process.env.TOKEN || legacy.token); } catch (_) { /* sem cliente Auth02 */ }
    const botId = String(process.env.CLIENT_ID || legacy.CLIENT_ID || legacy.clientId || legacy.botid || idDoToken || '').trim();
    const urlRaw = String(link.dashboardUrl || link.dashboardURL || link.dashboardApiUrl || link.url || link.link || process.env.DASHBOARD_API_URL || legacy.dashboardApiUrl || legacy.dashboardUrl || '').trim();
    let origin = '';
    try {
      const u = new URL(urlRaw);
      if (u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) origin = u.origin;
    } catch (_) { /* configuração ausente/inválida */ }
    const authConfig = readJson('configauth02api.json');
    const auth = authConfig.bot_id ? authConfig : Object.values(authConfig).find((x) => x && typeof x === 'object' && x.bot_id) || {};
    const oauthConfig = readJson('configauth.json');
    const configured = !!(origin && /^[0-9a-f]{64}$/i.test(apiKey) && /^\d{15,25}$/.test(botId));
    return {
      dashboardStatus: configured ? 'Conexão configurada' : 'Configuração incompleta',
      dashboardUrl: origin || 'Não definida ou inválida',
      redirectUri: origin ? `${origin}/auth02/verify` : 'Indisponível até configurar o domínio',
      apiKeyStatus: /^[0-9a-f]{64}$/i.test(apiKey) ? 'Chave presente (oculta)' : 'Chave ausente ou inválida',
      botIdStatus: /^\d{15,25}$/.test(botId) ? 'ID do bot configurado' : 'ID do bot ausente ou inválido',
      authBotStatus: /^\d{15,25}$/.test(String(auth.bot_id || '')) ? 'Bot Auth02 vinculado' : 'Bot Auth02 não vinculado',
      authRoleStatus: /^\d{15,25}$/.test(String(auth.role_id || '')) ? 'Cargo de verificado configurado' : 'Cargo de verificado não configurado',
      oauthStatus: oauthConfig.clientid && oauthConfig.secret && oauthConfig.url ? 'Configuração OAuth2 legada presente (segredos ocultos)' : 'Configuração OAuth2 legada incompleta',
      webhookStatus: oauthConfig.webhook_logs ? 'Webhook de logs configurado' : 'Webhook de logs não configurado',
      redirectConflicts: 'Para evitar expor segredos, revise os arquivos de configuração no servidor antes de trocar credenciais.',
    };
  };

  return [
    { id: 'acoes-automaticas-lock-dashboard', label: 'Ações Automáticas', description: 'Agendamentos automáticos do servidor.', icon: 'zap', modules: [autoLockModule] },
    { id: 'acoes-automaticas-mensagens-dashboard', label: 'Ações Automáticas', description: 'Mensagens periódicas enviadas pelo bot.', icon: 'messages-square', modules: [autoMessagesModule] },
    { id: 'acoes-automaticas-estatisticas-dashboard', label: 'Ações Automáticas', description: 'Canais de voz com estatísticas atualizadas pelo bot.', icon: 'chart-no-axes-combined', modules: [statChannelModule] },
    /* ════════════════════════ Personalizar Bot ════════════════════════ */
    {
      id: 'personalizar-bot-dashboard',
      label: 'Perfil do bot',
      description: 'Altere o nome, o avatar, o banner e o status do bot pela Dashboard. As alterações respeitam os limites impostos pelo Discord.',
      icon: 'bot',
      modules: [
        {
          id: 'personalizar_bot',
          label: 'Perfil e status',
          description: 'O nome e o avatar são aplicados imediatamente pelo Discord. Os textos de status são salvos nas mesmas chaves usadas pelo painel do bot.',
          icon: 'palette',
          afterApply(client, written) {
            const cfg = dbFor('configuracao');
            if (!client || !client.user) return;
            const PerfilBot = require('../Functions/PerfilBot');
            const pegar = (chave) => (written.includes(chave) && typeof cfg.get(chave) === 'string') ? cfg.get(chave).trim() : '';
            PerfilBot.aplicarPerfil(client, {
              nome: pegar('DashboardProfile.Nome'),
              avatar: pegar('DashboardProfile.Avatar'),
              banner: pegar('DashboardProfile.Banner'),
            }).then(({ erros }) => erros.forEach((e) => console.warn('[Dashboard] Perfil do bot:', e)))
              .catch((e) => console.warn('[Dashboard] Perfil do bot:', e.message));
            if (written.includes('Status1') || written.includes('Status2')) PerfilBot.atualizarStatusAgora(client);
          },
          sections: [
            {
              title: 'Identidade do bot',
              fields: [
                text('DashboardProfile.Nome', 'Nome de usuário', { maxLength: 32, help: 'O Discord pode limitar a frequência de alterações. Deixe vazio para não alterar.' }),
                url('DashboardProfile.Avatar', 'Avatar (URL HTTPS)', { help: 'Use um link HTTPS direto para a imagem. Deixe vazio para não alterar.' }),
                url('DashboardProfile.Banner', 'Banner (URL HTTPS)', { help: 'Use um link HTTPS direto para a imagem. Deixe vazio para não alterar.' }),
              ],
            },
            {
              title: 'Textos de status',
              fields: [
                text('Status1', 'Status 1', { maxLength: 128, help: 'Salvo na mesma configuração usada pelo painel do Discord.' }),
                text('Status2', 'Status 2', { maxLength: 128, help: 'Salvo na mesma configuração usada pelo painel do Discord.' }),
              ],
            },
          ],
        },
      ],
    },
    /* ════════════════════════ Ranking Compradores ════════════════════════ */
    {
      id: 'ranking-compradores-dashboard', label: 'Ranking Compradores', description: 'Ranking de compradores calculado a partir dos pedidos existentes.', icon: 'trophy',
      modules: [{
        id: 'ranking_compradores_dashboard', label: 'Ranking de compradores', description: 'Exibe os 10 maiores compradores com base nos mesmos dados de pedidos usados pelo comando administrativo do bot. Consulta somente leitura.', icon: 'trophy', read: readRankingCompradores,
        sections: [{ title: 'Resumo', fields: [stat('totalCompradores', 'Compradores registrados'), stat('totalPedidos', 'Pedidos contabilizados'), area('top10', 'Top 10 compradores', { readonly: true, maxLength: 1500 })] }],
      }],
    },
    /* ════════════════════════ Rendimentos ════════════════════════ */
    {
      id: 'rendimentos-dashboard', label: 'Rendimentos', description: 'Faturamento calculado a partir dos registros de vendas do bot.', icon: 'chart-no-axes-combined',
      modules: [{
        id: 'rendimentos_dashboard', label: 'Resumo de rendimentos', description: 'Valores de hoje (janela de 24 horas), 7 dias, 30 dias e total, calculados do banco de estatísticas de vendas. Consulta somente leitura.', icon: 'chart-no-axes-combined', read: readRendimentos,
        sections: [{ title: 'Faturamento', fields: [stat('hoje', 'Hoje (últimas 24 horas)'), stat('seteDias', 'Últimos 7 dias'), stat('trintaDias', 'Últimos 30 dias'), stat('total', 'Total histórico')] }],
      }],
    },
    /* ════════════════════════ Flux Cloud ════════════════════════ */
    {
      id: 'open-cloud-dashboard',
      label: 'Flux Cloud',
      description: 'Diagnóstico seguro da conexão com a Dashboard e do OAuth2/Auth02.',
      icon: 'cloud',
      modules: [{
        id: 'open_cloud_status',
        label: 'Conexão e OAuth2',
        description: 'Consulta somente leitura. Exibe o estado das configurações sem revelar API keys, client secrets ou URLs privadas de webhook.',
        icon: 'shield-check',
        read: readOpenCloud,
        sections: [
          { title: 'Conexão com a Dashboard', fields: [
            stat('dashboardStatus', 'Estado da conexão'),
            stat('dashboardUrl', 'Domínio configurado'),
            stat('redirectUri', 'Redirect URI do Auth02'),
            stat('apiKeyStatus', 'Chave da API'),
            stat('botIdStatus', 'Identificação do bot'),
          ]},
          { title: 'Auth02 / OAuth2', fields: [
            stat('authBotStatus', 'Bot Auth02'),
            stat('authRoleStatus', 'Cargo de verificado'),
            stat('oauthStatus', 'Configuração OAuth2'),
            stat('webhookStatus', 'Webhook de logs'),
            area('redirectConflicts', 'Observação de segurança', { readonly: true, maxLength: 250 }),
          ]},
        ],
      }],
    },
    /* ════════════════════════ Separador de Login ════════════════════════ */
    {
      id: 'separador-login-dashboard',
      label: 'Separador de Login',
      description: 'Configuração do painel separador de login.',
      icon: 'layers',
      modules: [
        {
          id: 'separador_login',
          label: 'Painel Separador de Login',
          description: 'Edite os textos, botões, banner, canal e envio por mensagem privada. As alterações são gravadas no mesmo banco usado pelo painel do Discord; para atualizar uma mensagem já publicada, use Atualizar Painel no bot.',
          icon: 'panel-top',
          sections: [
            { title: 'Textos do painel', fields: [
              text('separadorlogin.titulo', 'Título', { maxLength: 100 }),
              area('separadorlogin.descricao', 'Descrição', { maxLength: 500 }),
              area('separadorlogin.como', 'Como funciona', { maxLength: 500 }),
              area('separadorlogin.privacidade', 'Texto de privacidade', { maxLength: 500 }),
              text('separadorlogin.rodape', 'Rodapé', { maxLength: 200 }),
              toggle('separadorlogin.rodapeVazio', 'Ocultar rodapé'),
            ]},
            { title: 'Botões e banner', fields: [
              text('separadorlogin.btnSeparar', 'Texto do botão Separar Login', { maxLength: 80 }),
              text('separadorlogin.btnTxt', 'Texto do botão Enviar .txt', { maxLength: 80 }),
              url('separadorlogin.banner', 'Banner (URL HTTPS)', { maxLength: 500 }),
            ]},
            { title: 'Publicação', fields: [
              channel('separadorlogin.canal', 'Canal do painel'),
              toggle('separadorlogin.pv', 'Enviar resultado também por mensagem privada', { default: true }),
              stat('separadorlogin.msgId', 'ID da mensagem publicada'),
              stat('separadorlogin.msgCanal', 'ID do canal publicado'),
            ]},
          ],
        },
      ],
    },
    /* ════════════════════════ Sorteios ════════════════════════ */
    {
      id: 'sorteios-dashboard',
      label: 'Sistema de Sorteios',
      description: 'Consulta dos sorteios existentes no banco do bot.',
      icon: 'gift',
      modules: [
        {
          id: 'sorteios',
          label: 'Sorteios cadastrados',
          description: 'Crie sorteios, acompanhe os participantes e finalize, sorteie de novo ou cancele.',
          icon: 'trophy',
          collection: {
            itemLabel: 'sorteio', canCreate: true, canDelete: false,
            createKeys: ['titulo', 'descricao', 'vencedores', 'duracaoMinutos', 'canalId'],
            handlers: {
              idRule: (id) => (/^[A-Za-z0-9_-]{1,100}$/.test(id) ? null : 'Use letras, números, hífen ou sublinhado no identificador.'),
              list: () => (dbFor('sorteios').all() || []).filter((e) => e && typeof e.ID === 'string' && e.data && typeof e.data === 'object').map((e) => ({ id: e.ID, obj: e.data })),
              title: (o, id) => o.titulo || id,
              subtitle: (o) => `${o.status || 'sem status'} · ${(Array.isArray(o.participantes) ? o.participantes.length : 0)} participantes`,
              exists: (id) => dbFor('sorteios').get(id) != null,
              mutate: () => false,
              create(id, clean, fill) {
                const obj = { id, titulo: id, descricao: '', vencedores: 1, duracao: 60 * 60_000, canalId: '', participantes: [], status: 'rascunho', criadoEm: Date.now(), criadoPor: 'dashboard' };
                fill(obj); obj.id = id; obj.duracao = Number(clean.duracaoMinutos) * 60_000; obj.participantes = []; obj.status = 'rascunho'; obj.criadoEm = Date.now();
                dbFor('sorteios').set(id, obj);
              },
              remove: () => false,
              async afterApply(client, op, id) {
                if (op !== 'create') return;
                const db = dbFor('sorteios'); const item = db.get(id);
                const guild = client?.guilds?.cache?.first();
                const channel = item?.canalId ? await client.channels.fetch(item.canalId).catch(() => null) : null;
                if (!item || !guild || !channel || channel.guild?.id !== guild.id || ![0, 5].includes(channel.type) || !channel.isTextBased?.()) {
                  db.delete(id); throw new UserError('Não foi possível publicar o sorteio. Confira o canal selecionado e as permissões do bot.');
                }
                try {
                  const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
                  const { criarEmbedSorteio, agendarFinalizacao } = require('../Functions/PainelSorteios');
                  const ModoPublico = require('../Functions/ModoPublico');
                  item.finalizaEm = Date.now() + item.duracao; item.status = 'ativo';
                  db.set(id, item);
                  const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(`sorteio_participar_${id}`).setLabel('Participar').setEmoji('1387981763522854982').setStyle(ButtonStyle.Primary),
                    new ButtonBuilder().setCustomId(`sorteio_lista_${id}`).setLabel('Lista Participantes').setEmoji('1384035207598051431').setStyle(ButtonStyle.Secondary),
                  );
                  const message = await channel.send(ModoPublico.adaptar('sorteio', { embeds: [criarEmbedSorteio(item)], components: [row] }));
                  item.mensagemId = message.id; db.set(id, item);
                  agendarFinalizacao(id, item.duracao, client);
                } catch (error) {
                  db.delete(id);
                  throw new UserError('Não foi possível publicar o sorteio. Confira o canal e as permissões do bot.');
                }
              },
            },
          },
          sections: [
            { title: 'Criar sorteio', fields: [
              text('titulo', 'Título', { required: true, maxLength: 100 }),
              area('descricao', 'Descrição', { required: true, maxLength: 1000 }),
              num('vencedores', 'Quantidade de vencedores', { min: 1, max: 25, integer: true, required: true }),
              num('duracaoMinutos', 'Duração (minutos)', { min: 1, max: 43200, integer: true, required: true, virtual: true, compute: (o) => Math.max(1, Math.ceil(Number(o.duracao || 60_000) / 60_000)) }),
              channel('canalId', 'Canal do sorteio', { required: true }),
              stat('status', 'Status atual', { compute: (o) => o.status || 'Não definido' }),
              stat('participantes', 'Participantes', { compute: (o) => Array.isArray(o.participantes) ? o.participantes.length : 0 }),
              stat('duracao', 'Duração (ms)', { compute: (o) => Number(o.duracao) || 0 }),
            ]},
          ],
        },
      ],
    },
    /* ════════════════════════ Gift Cards ════════════════════════ */
    {
      id: 'giftcards-dashboard',
      label: 'Gift Cards',
      description: 'Cartões-presente do servidor.',
      icon: 'credit-card',
      modules: [
        {
          id: 'giftcards',
          label: 'Cartões-presente',
          description: 'Gerencie códigos e recompensas usados pelos membros no sistema de Gift Cards do bot.',
          icon: 'ticket',
          collection: {
            itemLabel: 'gift card', canCreate: true, canDelete: true,
            createKeys: ['recompensa', 'limiteUsos', 'descricao', 'ativo'],
            handlers: {
              idRule: (id) => (/^[A-Z0-9-]{3,30}$/.test(id) ? null : 'Use um código de 3 a 30 caracteres, apenas letras, números e hífen.'),
              list: () => (dbFor('giftcards').all() || []).filter((e) => e && typeof e.ID === 'string' && e.data && typeof e.data === 'object').map((e) => ({ id: e.ID, obj: e.data })),
              title: (o, id) => o.descricao || id,
              subtitle: (o) => `${Number(o.usosAtual) || 0}/${Number(o.limiteUsos) || 0} usos · ${o.ativo ? 'Ativo' : 'Desativado'}`,
              exists: (id) => dbFor('giftcards').get(id) != null,
              mutate(id, fn) { const db = dbFor('giftcards'); const obj = db.get(id); if (!obj) return false; fn(obj); db.set(id, obj); return true; },
              create(id, clean, fill) {
                const obj = { codigo: id, recompensa: '', limiteUsos: 1, usosAtual: 0, usados: [], descricao: 'Gift Card', ativo: true, criadoEm: Date.now(), criadoPor: 'dashboard' };
                fill(obj); obj.codigo = id; obj.usosAtual = 0; obj.usados = []; obj.criadoEm = Date.now();
                dbFor('giftcards').set(id, obj);
              },
              remove(id) { const db = dbFor('giftcards'); if (db.get(id) == null) return false; db.delete(id); return true; },
            },
          },
          sections: [
            { title: 'Dados do Gift Card', fields: [
              area('recompensa', 'Recompensa entregue ao resgatar', { required: true, maxLength: 500 }),
              num('limiteUsos', 'Limite total de usos', { min: 1, max: 1000000, integer: true, required: true }),
              text('descricao', 'Descrição interna', { maxLength: 100 }),
              toggle('ativo', 'Gift Card ativo'),
            ]},
            { title: 'Uso', fields: [
              stat('usosAtual', 'Resgates realizados', { compute: (o) => Number(o.usosAtual) || 0 }),
              stat('criadoEm', 'Criado em', { compute: (o) => o.criadoEm ? new Date(o.criadoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—' }),
            ]},
          ],
        },
      ],
    },
    /* ════════════════════════ Sistema de Vendas ════════════════════════ */
    {
      id: 'vendas',
      label: 'Sistema de Vendas',
      modules: [
        {
          id: 'produtos',
          label: 'Produtos',
          description: 'Crie, edite e apague produtos da loja.',
          icon: 'package',
          collection: {
            itemLabel: 'produto', canCreate: true, canDelete: true,
            createKeys: ['Config.desc', 'Config.entrega', 'Config.icon', 'Config.banner'],
            handlers: {
              idRule: (id) => (id.includes('.') ? 'O nome do produto não pode ter ponto (.).' : null),
              list: () => products().map(({ ID, data }) => ({ id: ID, obj: data })),
              title: (o, id) => (o.Config && o.Config.name) || id,
              subtitle: (o) => `${(o.Campos || []).length} campos · ${(o.Cupom || []).length} cupons`,
              exists: (id) => P().get(id) != null,
              mutate(id, fn) { const o = P().get(id); if (!o) return false; fn(o); P().set(id, o); return true; },
              create(id, clean, fill) {
                const o = { Config: { name: id, dataCriacao: Date.now() }, Campos: [], Cupom: [] };
                fill(o); stripEmpty(o.Config, ['desc', 'icon', 'banner']); P().set(id, o);
              },
              remove(id) { if (P().get(id) == null) return false; P().delete(id); return true; },
              afterApply: (client, op, id) => { if (op !== 'delete') refresh(client, id); },
            },
          },
          sections: [{
            fields: [
              stat('Config.name', 'Nome'),
              area('Config.desc', 'Descrição', { maxLength: 1000 }),
              toggle('Config.entrega', 'Entrega automática', { onValue: 'Sim', offValue: 'Nao', help: 'Ligado: o bot entrega o estoque assim que o pagamento é aprovado.' }),
              url('Config.icon', 'Ícone (URL da imagem)'),
              url('Config.banner', 'Banner (URL da imagem)'),
              stat('__campos', 'Campos', { compute: (o) => (o.Campos || []).length }),
              stat('__cupons', 'Cupons', { compute: (o) => (o.Cupom || []).length }),
            ],
          }],
        },
        {
          id: 'campos',
          label: 'Campos e estoque',
          description: 'Preço, estoque e condições de compra de cada campo.',
          icon: 'boxes',
          collection: {
            itemLabel: 'campo', canCreate: true, canDelete: true,
            createKeys: ['produto', 'valor', 'desc', 'emoji'],
            handlers: {
              ...perProductArray('Campos', {
                build: (id, c) => ({ estoque: [], valor: Number(c.valor ?? 0), Nome: id, desc: '', emoji: '', criado: Date.now() }),
                // Mesmo que o fluxo do Discord ao adicionar estoque: marca a última reposição e avisa o canal de reestoque.
                afterMutate(prod, item, clean) {
                  if (clean && Array.isArray(clean.estoque) && clean.estoque.length > 0) {
                    P().set(`${prod}.UltimaReposicao`, Date.now());
                    pendingRestock = { prod, campo: item.Nome, qtd: clean.estoque.length, total: Array.isArray(item.estoque) ? item.estoque.length : 0 };
                  }
                },
                afterRefresh(client) {
                  const r = pendingRestock; pendingRestock = null;
                  if (!r || !client) return;
                  try {
                    const { notificarStockAdicionado } = require('../Functions/StockAutoNotify');
                    const p = notificarStockAdicionado(client, r.prod, r.campo, r.qtd, r.total, P().get(`${r.prod}.mensagens`) || []);
                    if (p && typeof p.catch === 'function') p.catch(() => {}); // aviso é opcional: não desfaz o que já foi salvo
                  } catch (_) { /* idem */ }
                },
              }),
              title: (o, id) => id,
              subtitle: (o) => `${o.__produto} · R$ ${Number(o.valor || 0).toFixed(2).replace('.', ',')} · estoque ${o.estoqueInfinito === true ? '∞' : (o.estoque || []).length}`,
            },
          },
          sections: [
            {
              title: 'Campo',
              fields: [
                refProduto(),
                num('valor', 'Preço (R$)', { min: 0, max: 10000000, required: true }),
                area('desc', 'Descrição', { maxLength: 500 }),
                text('emoji', 'Emoji', { maxLength: 100 }),
              ],
            },
            {
              title: 'Estoque',
              description: 'Cada linha vira um item entregue ao cliente. O conteúdo fica protegido: nunca é exibido de volta.',
              fields: [
                stat('estoqueTotal', 'Itens em estoque', { compute: (o) => (o.estoqueInfinito === true ? '∞' : (o.estoque || []).length) }),
                lines('estoque', 'Adicionar itens ao estoque', { help: 'Um item por linha.' }),
                toggle('estoqueInfinito', 'Estoque infinito', { help: 'Entrega sempre o conteúdo abaixo, sem acabar.' }),
                lines('itemInfinito', 'Conteúdo entregue no estoque infinito', { join: '\n', append: false, maxItems: 50 }),
              ],
            },
            {
              title: 'Condições de compra',
              fields: [
                role('condicao.idcargo', 'Cargo exigido'),
                num('condicao.valorminimo', 'Mínimo de unidades por compra', { min: 0, max: 1000, integer: true, help: '0 = sem mínimo.' }),
                num('condicao.valormaximo', 'Máximo de unidades por compra', { min: 0, max: 1000, integer: true, help: '0 = sem máximo.' }),
              ],
            },
          ],
        },
        {
          id: 'cupons',
          label: 'Cupons de desconto',
          description: 'Cupons por produto, com desconto em % e validade.',
          icon: 'ticket-percent',
          collection: {
            itemLabel: 'cupom', canCreate: true, canDelete: true,
            createKeys: ['produto', 'desconto', 'dias'],
            handlers: {
              ...perProductArray('Cupom', {
                build: (id) => ({ usos: 0, desconto: 0, Nome: id, criado: Date.now() }),
                afterCreate: (o, c) => { const d = Number(c.dias || 0); if (d > 0) { o.diasvalidos = Date.now() + d * 86400000; o.diasvalidos2 = d; } },
              }),
              title: (o, id) => id,
              subtitle: (o) => `${o.__produto} · ${o.desconto}% · ${o.usos || 0} usos`,
            },
          },
          sections: [{
            fields: [
              refProduto(),
              num('desconto', 'Desconto (%)', { min: 1, max: 100, required: true }),
              num('dias', 'Validade em dias', { min: 0, max: 3650, integer: true, createOnly: true, virtual: true, help: '0 = nunca expira.' }),
              stat('usos', 'Usos'),
              stat('validade', 'Expira em', { compute: (o) => (o.diasvalidos ? fmtDate(o.diasvalidos) : 'Nunca') }),
            ],
          }],
        },
        {
          id: 'robux',
          label: 'Robux',
          description: 'Venda de Robux e Gamepass: preços, limites e canais.',
          icon: 'gem',
          sections: [
            {
              title: 'Funcionamento',
              fields: [
                toggle('config.status', 'Venda de Robux ativa', { db: 'configuracaorobux' }),
                toggle('config.statusGamepass', 'Venda por Gamepass ativa', { db: 'configuracaorobux' }),
              ],
            },
            {
              title: 'Preços (R$ por 1.000)',
              fields: [
                num('config.valores.robux', 'Robux', { db: 'configuracaorobux', min: 0, max: 100000, storage: 'string' }),
                num('config.valores.gamepass', 'Gamepass', { db: 'configuracaorobux', min: 0, max: 100000, storage: 'string' }),
                num('config.valores.robuxGrupo', 'Robux (grupo)', { db: 'configuracaorobux', min: 0, max: 100000, storage: 'string' }),
              ],
            },
            {
              title: 'Limites por pedido',
              fields: [
                num('config.limites.robux', 'Máximo de Robux', { db: 'configuracaorobux', min: 0, max: 10000000, integer: true, storage: 'string' }),
                num('config.limites.minimoRobux', 'Mínimo de Robux', { db: 'configuracaorobux', min: 0, max: 10000000, integer: true, storage: 'string' }),
                num('config.limites.gamepass', 'Máximo de Gamepass', { db: 'configuracaorobux', min: 0, max: 10000000, integer: true, storage: 'string' }),
                num('config.limites.minimoGamepass', 'Mínimo de Gamepass', { db: 'configuracaorobux', min: 0, max: 10000000, integer: true, storage: 'string' }),
              ],
            },
            {
              title: 'Canais',
              fields: [
                channel('config.canais.iniciadas', 'Compras iniciadas', { db: 'configuracaorobux' }),
                channel('config.canais.aprovadas', 'Compras aprovadas', { db: 'configuracaorobux' }),
                channel('config.canais.canceladas', 'Compras canceladas', { db: 'configuracaorobux' }),
                channel('config.canais.publicas', 'Compras públicas', { db: 'configuracaorobux' }),
                channel('config.canais.logRobux', 'Logs de Robux', { db: 'configuracaorobux' }),
                channel('config.canais.gamepass', 'Gamepass', { db: 'configuracaorobux' }),
              ],
            },
          ],
        },
        {
          id: 'cupons_robux',
          label: 'Cupons de Robux',
          description: 'Códigos de desconto usados na compra de Robux.',
          icon: 'ticket-percent',
          collection: {
            itemLabel: 'cupom', canCreate: true, canDelete: true,
            createKeys: ['desconto', 'maxTotalUsos', 'maxUsoPorUsuario', 'dias'],
            handlers: {
              idRule: (id) => (/^[A-Za-z0-9_-]{2,30}$/.test(id) ? null : 'Use de 2 a 30 letras, números, _ ou -.'),
              list: () => Object.entries(dbFor('configuracaorobux').get('config.cupons') || {}).filter(([, v]) => v && typeof v === 'object').map(([id, obj]) => ({ id, obj })),
              title: (o, id) => id,
              subtitle: (o) => `${o.desconto}% · ${o.usoTotal || 0}${o.maxTotalUsos ? '/' + o.maxTotalUsos : ''} usos`,
              exists: (id) => !!(dbFor('configuracaorobux').get('config.cupons') || {})[id],
              mutate(id, fn) {
                const all = dbFor('configuracaorobux').get('config.cupons') || {};
                if (!all[id]) return false;
                fn(all[id]);
                for (const k of ['maxTotalUsos', 'maxUsoPorUsuario']) if (!all[id][k]) all[id][k] = null; // 0 = sem limite
                dbFor('configuracaorobux').set('config.cupons', all); return true;
              },
              create(id, clean, fill) {
                const all = dbFor('configuracaorobux').get('config.cupons') || {};
                const o = { desconto: 0, validade: clean.dias > 0 ? Date.now() + clean.dias * 86400000 : null, maxUsoPorUsuario: null, maxTotalUsos: null, usoTotal: 0, usuarios: {} };
                fill(o);
                for (const k of ['maxTotalUsos', 'maxUsoPorUsuario']) if (!o[k]) o[k] = null;
                all[id] = o; dbFor('configuracaorobux').set('config.cupons', all);
              },
              remove(id) {
                const all = dbFor('configuracaorobux').get('config.cupons') || {};
                if (!all[id]) return false;
                delete all[id]; dbFor('configuracaorobux').set('config.cupons', all); return true;
              },
            },
          },
          sections: [{
            fields: [
              num('desconto', 'Desconto (%)', { min: 1, max: 100, required: true }),
              num('maxTotalUsos', 'Limite total de usos', { min: 0, max: 1000000, integer: true, help: '0 = sem limite.' }),
              num('maxUsoPorUsuario', 'Limite por pessoa', { min: 0, max: 1000, integer: true, help: '0 = sem limite.' }),
              num('dias', 'Validade em dias', { min: 0, max: 3650, integer: true, createOnly: true, virtual: true, help: '0 = nunca expira.' }),
              stat('usoTotal', 'Usos até agora'),
            ],
          }],
        },
        {
          id: 'calculadora',
          label: 'Calculadora de Robux',
          description: 'Responde cálculos de Robux automaticamente em um canal.',
          icon: 'calculator',
          sections: [{
            fields: [
              toggle('status', 'Calculadora ativa', { db: 'calcConfig' }),
              channel('canal', 'Canal da calculadora', { db: 'calcConfig' }),
            ],
          }],
        },
        {
          id: 'restock',
          label: 'Aviso de restock',
          description: 'Mensagem automática quando um campo recebe estoque.',
          icon: 'bell-ring',
          sections: [{
            fields: [
              toggle('config.status', 'Aviso de restock ativo', { db: 'stockAutoConfig' }),
              channel('config.canal', 'Canal dos avisos', { db: 'stockAutoConfig' }),
              select('config.formato', 'Formato', [
                { value: 'compv2', label: 'Componentes V2 (moderno)' },
                { value: 'embed', label: 'Embed' },
                { value: 'mensagem', label: 'Mensagem padrão' },
              ], { db: 'stockAutoConfig', default: 'compv2' }),
              text('config.titulo', 'Título', { db: 'stockAutoConfig', maxLength: 256 }),
              area('config.mensagem', 'Mensagem', { db: 'stockAutoConfig', maxLength: 1800, help: 'Variáveis: {Campo}, {Stock}, {StockTotal}.' }),
              color('config.corEmbed', 'Cor do embed', { db: 'stockAutoConfig' }),
              text('config.botaoNome', 'Texto do botão', { db: 'stockAutoConfig', maxLength: 80 }),
              url('config.imagem', 'Imagem (URL)', { db: 'stockAutoConfig' }),
            ],
          }],
        },
        {
          id: 'saldo',
          label: 'Saldo e bônus',
          description: 'Recarga de saldo dos clientes com bônus.',
          icon: 'wallet',
          sections: [{
            fields: [
              toggle('Saldo.ativo', 'Sistema de saldo ativo'),
              num('Saldo.min', 'Recarga mínima (R$)', { min: 0, max: 1000000 }),
              num('Saldo.max', 'Recarga máxima (R$)', { min: 0, max: 100000000 }),
              num('Saldo.bonusPercent', 'Bônus (%)', { min: 0, max: 1000 }),
              num('Saldo.bonusMinimo', 'Valor mínimo para ganhar bônus (R$)', { min: 0, max: 100000000 }),
              channel('Saldo.canalLogs', 'Canal de logs do saldo'),
            ],
          }],
        },
        {
          id: 'pix_imap',
          label: 'Pix por e-mail e bloqueios',
          description: 'Confirmação de Pix por e-mail (IMAP), bancos e contas bloqueados.',
          icon: 'mail',
          sensitive: true,
          sections: [
            {
              title: 'Pix por e-mail (IMAP)',
              description: 'Cuidado: o bot aprova pedidos lendo os e-mails desta caixa. Use uma caixa só sua.',
              fields: [
                toggle('pagamentos.imap.status', 'Ativar aprovação por e-mail'),
                toggle('pagamentos.imap.aprovarPorValorUnico', 'Aprovar pelo valor se o nome estiver errado (só quando for o único pedido daquele valor)', { default: true }),
                text('pagamentos.imap.host', 'Servidor IMAP', { maxLength: 120 }),
                text('pagamentos.imap.user', 'Usuário (e-mail)', { maxLength: 120 }),
                secret('pagamentos.imap.password', 'Senha'),
                text('pagamentos.imap.chavepiximap', 'Chave Pix', { maxLength: 140 }),
                text('pagamentos.imap.banco_atual', 'Banco', { maxLength: 60 }),
              ],
            },
            {
              title: 'Bloqueios',
              fields: [
                list('pagamentos.BancosBloqueados', 'Bancos bloqueados', { help: 'Pagamentos desses bancos são reembolsados. Um por linha.', itemMax: 60 }),
                list('pagamentos.ContasBloqueadas', 'Contas bloqueadas', { help: 'Formato: ID:motivo. Um por linha.', itemMax: 160 }),
              ],
            },
          ],
        },
      ],
    },

    /* ════════════════════════ Comunidade e Segurança ════════════════════════ */
    {
      id: 'comunidade',
      label: 'Comunidade e Segurança',
      modules: [
        {
          id: 'antifake',
          label: 'Anti-fake',
          description: 'Bloqueia contas novas ou com nomes suspeitos ao entrar.',
          icon: 'shield-alert',
          sections: [{
            fields: [
              toggle('AntiFake.status', 'Anti-fake ativo'),
              num('AntiFake.diasminimos', 'Idade mínima da conta (dias)', { min: 0, max: 3650, integer: true }),
              list('AntiFake.nomes', 'Nomes proibidos', { help: 'Um por linha.', itemMax: 60 }),
            ],
          }],
        },
        {
          id: 'boasvindas',
          label: 'Boas-vindas por canal',
          description: 'Mensagem enviada em cada canal quando alguém entra.',
          icon: 'hand-heart',
          collection: {
            itemLabel: 'canal', canCreate: true, canDelete: true,
            createKeys: ['msg', 'tempo'],
            handlers: {
              idRule: (id) => (/^\d{15,25}$/.test(id) ? null : 'Escolha um canal.'),
              list: () => welcomeArr().filter((x) => x && typeof x.id === 'string').map((x) => ({ id: x.id, obj: x })),
              title: (o, id) => `Canal ${id}`,
              subtitle: (o) => String(o.msg || '').slice(0, 80),
              exists: (id) => welcomeArr().some((x) => x && x.id === id),
              mutate(id, fn) { const a = welcomeArr(); const it = a.find((x) => x && x.id === id); if (!it) return false; fn(it); dbFor('configuracao').set(WELCOME, a); return true; },
              create(id, clean, fill) { const a = welcomeArr(); const o = { id, msg: '', tempo: 0 }; fill(o); a.push(o); dbFor('configuracao').set(WELCOME, a); },
              remove(id) { const a = welcomeArr(); const n = a.filter((x) => !(x && x.id === id)); if (n.length === a.length) return false; dbFor('configuracao').set(WELCOME, n); return true; },
            },
          },
          sections: [{
            fields: [
              area('msg', 'Mensagem', { maxLength: 1800, required: true, help: 'Variáveis disponíveis são as do painel de boas-vindas do bot.' }),
              num('tempo', 'Apagar após (segundos)', { min: 0, max: 86400, integer: true, help: '0 = não apagar.' }),
            ],
          }],
        },
        {
          id: 'feedback',
          label: 'Monitor de feedback',
          description: 'Reage a mensagens de feedback em canais escolhidos.',
          icon: 'message-square-heart',
          sections: [{
            fields: [
              toggle('config.status', 'Monitor ativo', { db: 'feedbackConfig' }),
              channels('config.canais', 'Canais monitorados', { db: 'feedbackConfig' }),
              list('config.palavras', 'Palavras-chave', { db: 'feedbackConfig', help: 'Um por linha.', itemMax: 60 }),
              text('config.emoji', 'Emoji da reação', { db: 'feedbackConfig', maxLength: 100 }),
              channel('config.canalLogs', 'Canal de logs', { db: 'feedbackConfig' }),
            ],
          }],
        },
      ],
    },

    /* ════════════════════════ Invite Tracker ════════════════════════ */
    {
      id: 'invite-tracker-dashboard', label: 'Invite Tracker', description: 'Rastreamento de convites e mensagens de entrada por servidor.', icon: 'users',
      modules: [inviteTrackerModule],
    },

    /* ════════════════════════ Ranking de afiliados ════════════════════════ */
    {
      id: 'afiliados-ranking-dashboard', label: 'Sistema de Venda', description: 'Ranking de afiliados calculado pelos ganhos registrados.', icon: 'trophy',
      modules: [{
        id: 'afiliados_ranking', label: 'Ranking de Afiliados', description: 'Top 10 afiliados por total ganho, conforme a mesma base usada pelo comando nativo. Consulta somente leitura.', icon: 'trophy',
        collection: {
          itemLabel: 'afiliado', canCreate: false, canDelete: false,
          handlers: {
            idRule: (id) => (/^\d{15,25}$/.test(id) ? null : 'O ID do afiliado deve ser um ID de usuário do Discord.'),
            list: () => require('../DataBaseJson').afiliados.fetchAll().filter((a) => a?.ID && a.data && Number(a.data.totalGanho || 0) > 0).sort((a, b) => Number(b.data.totalGanho || 0) - Number(a.data.totalGanho || 0)).slice(0, 10).map((a) => ({ id: a.ID, obj: { ...a.data, id: a.ID } })),
            title: (o, id) => String(o.codigo || id),
            subtitle: (o) => `${Number(o.totalVendas || 0)} venda(s) · R$ ${(Number(o.totalGanho || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ganhos`,
            exists: (id) => !!require('../DataBaseJson').afiliados.get(id),
            mutate: () => false,
            create: () => { throw new UserError('O cadastro de afiliados é feito pelo fluxo nativo do bot.'); },
            remove: () => false,
          },
        },
        sections: [{ title: 'Desempenho do afiliado', fields: [
          stat('id', 'ID do usuário', { compute: (o) => o.id || '' }),
          stat('codigo', 'Código de afiliado', { compute: (o) => o.codigo || '—' }),
          stat('totalVendas', 'Vendas atribuídas', { compute: (o) => Number(o.totalVendas) || 0 }),
          stat('totalGanho', 'Total ganho', { compute: (o) => `R$ ${(Number(o.totalGanho || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }),
          stat('saldo', 'Comissão disponível', { compute: (o) => `R$ ${(Number(o.saldo || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }),
          stat('totalSacado', 'Total sacado', { compute: (o) => `R$ ${(Number(o.totalSacado || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }),
          stat('indicados', 'Pessoas indicadas', { compute: (o) => Array.isArray(o.indicados) ? o.indicados.length : 0 }),
          stat('saquePendente', 'Saque pendente', { compute: (o) => o.saquePendente ? 'Sim' : 'Não' }),
        ]}],
      }],
    },

    /* ════════════════════════ Contas de saldo ════════════════════════ */
    {
      id: 'saldo-usuarios-dashboard', label: 'Sistema de Saldo', description: 'Consulta de contas e extratos do saldo dos usuários.', icon: 'wallet',
      modules: [{
        id: 'saldo_usuarios', label: 'Usuários e extratos', description: 'Consulta somente leitura de saldo.json. Para ajustar um saldo, use o formulário de ajuste com confirmação explícita e registro no canal de logs.', icon: 'wallet',
        collection: {
          itemLabel: 'conta', canCreate: false, canDelete: false,
          handlers: {
            idRule: (id) => (/^\d{15,25}$/.test(id) ? null : 'O ID da conta deve ser um ID de usuário do Discord.'),
            list: () => Object.entries(dbFor('saldo').get('contas') || {}).map(([id, obj]) => ({ id, obj: { ...(obj || {}), id } })),
            title: (o, id) => String(o.nome || id),
            subtitle: (o) => `Saldo: R$ ${(Number(o.saldo || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · ${(Array.isArray(o.historico) ? o.historico.length : 0)} movimentação(ões)`,
            exists: (id) => dbFor('saldo').get(`contas.${id}`) != null,
            mutate: () => false,
            create: () => { throw new UserError('As contas de saldo são criadas pelo sistema nativo.'); },
            remove: () => false,
          },
        },
        sections: [{ title: 'Conta e extrato', fields: [
          stat('id', 'ID do usuário', { compute: (o) => o.id || '' }),
          stat('saldo', 'Saldo atual', { compute: (o) => `R$ ${(Number(o.saldo || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }),
          area('historicoResumo', 'Últimas movimentações', { readonly: true, maxLength: 3500, compute: (o) => (Array.isArray(o.historico) ? o.historico.slice(0, 15) : []).map((h) => `${h.t ? new Date(h.t).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—'} | ${h.tipo || 'movimentação'} | R$ ${(Number(h.valor || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | saldo após: R$ ${(Number(h.saldoApos || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} | ${String(h.desc || '').slice(0, 100)}`).join('\n') }),
        ]}],
      }],
    },

    /* ════════════════════════ Sistema de Keys ════════════════════════ */
    {
      id: 'sistema-keys-dashboard', label: 'Sistema de Keys', description: 'Gerenciamento de códigos de resgate e recompensas.', icon: 'key-round',
      modules: [{
        id: 'keys', label: 'Sistema de Keys', description: 'Gerencie códigos de resgate no mesmo keys.json usado pelo bot. Keys já resgatadas não podem ser excluídas para preservar o histórico.', icon: 'key-round',
        collection: {
          itemLabel: 'key', canCreate: true, canDelete: true,
          createKeys: ['nome', 'ativa', 'usosMax', 'recompensa.tipo', 'recompensa.cargoId', 'recompensa.origem', 'recompensa.produto', 'recompensa.campo', 'recompensa.porResgate', 'recompensa.itensText'],
          handlers: {
            idRule: (id) => (/^[A-Z0-9_-]{5,60}$/.test(id) ? null : 'Use um código de 5 a 60 caracteres em maiúsculas, números, hífen ou sublinhado.'),
            list: () => (dbFor('keys').all() || []).filter((e) => e && typeof e.ID === 'string' && e.data && typeof e.data === 'object' && e.data.codigo).map((e) => ({ id: e.ID, obj: e.data })),
            title: (o, id) => String(o.nome || id),
            subtitle: (o) => `${o.ativa === false ? 'Desativada' : 'Ativa'} · ${(Array.isArray(o.usos) ? o.usos.length : 0)}/${Number(o.usosMax) || 0} usos`,
            exists: (id) => dbFor('keys').get(id) != null,
            mutate(id, fn, clean) {
              const db = dbFor('keys'); const obj = db.get(id); if (!obj || typeof obj !== 'object') return false;
              const uses = Array.isArray(obj.usos) ? obj.usos : []; const createdAt = obj.criadaEm; const createdBy = obj.criadaPor;
              const itemLines = Object.prototype.hasOwnProperty.call(clean || {}, 'recompensa.itensText') ? parseKeyItems(clean['recompensa.itensText']) : null;
              fn(obj); obj.codigo = id; obj.usos = uses; obj.criadaEm = createdAt; obj.criadaPor = createdBy;
              if (itemLines !== null) obj.recompensa.itens = itemLines;
              validateKeyReward(obj);
              db.set(id, obj); return true;
            },
            create(id, clean, fill) {
              const obj = { codigo: id, nome: id, ativa: true, usosMax: 1, usos: [], recompensa: { tipo: 'cargo', cargoId: '', origem: 'manual', itens: [], porResgate: 1 }, criadaEm: Date.now(), criadaPor: 'dashboard' };
              fill(obj); obj.codigo = id; obj.usos = []; obj.criadaEm = Date.now(); obj.criadaPor = 'dashboard';
              if (!obj.recompensa || typeof obj.recompensa !== 'object') obj.recompensa = { tipo: 'cargo', cargoId: '', origem: 'manual', itens: [], porResgate: 1 };
              obj.recompensa.itens = parseKeyItems(clean['recompensa.itensText'] || '');
              validateKeyReward(obj);
              dbFor('keys').set(id, obj);
            },
            remove(id) {
              const db = dbFor('keys'); const obj = db.get(id); if (obj == null) return false;
              if (Array.isArray(obj.usos) && obj.usos.length) throw new UserError('Esta key já foi resgatada. Desative-a para preservar o histórico em vez de excluí-la.');
              db.delete(id); return true;
            },
          },
        },
        sections: [
          { title: 'Identificação e uso', fields: [
            text('nome', 'Nome da key', { required: true, maxLength: 100 }),
            toggle('ativa', 'Key ativa'),
            num('usosMax', 'Limite total de resgates', { min: 1, max: 10000, integer: true, required: true }),
            stat('codigo', 'Código', { compute: (o) => o.codigo || '' }),
            stat('usos', 'Resgates realizados', { compute: (o) => Array.isArray(o.usos) ? o.usos.length : 0 }),
          ]},
          { title: 'Recompensa', fields: [
            select('recompensa.tipo', 'Tipo de recompensa', [{ value: 'cargo', label: 'Cargo' }, { value: 'produto', label: 'Produto' }], { default: 'cargo' }),
            role('recompensa.cargoId', 'Cargo entregue (recompensa de cargo)'),
            select('recompensa.origem', 'Origem do produto', [{ value: 'manual', label: 'Estoque digitado' }, { value: 'cadastrado', label: 'Produto cadastrado' }], { default: 'manual' }),
            select('recompensa.produto', 'Produto vinculado', [], { optionsFrom: 'produtos' }),
            text('recompensa.campo', 'Campo/opção do produto', { maxLength: 100 }),
            num('recompensa.porResgate', 'Unidades por resgate', { min: 1, max: 100, integer: true, default: 1 }),
            area('recompensa.itensText', 'Itens do estoque manual (um por linha)', { virtual: true, maxLength: 12000, compute: (o) => Array.isArray(o.recompensa?.itens) ? o.recompensa.itens.join('\n') : '', help: 'Obrigatório para produto com estoque digitado. Informe pelo menos usos máximos × unidades por resgate.' }),
          ]},
        ],
      }],
    },

    /* ════════════════════════ Venda de Designers ════════════════════════ */
    {
      id: 'venda-designers-dashboard', label: 'Venda de Designers', description: 'Serviços e preços usados pelo fluxo de pedidos de design.', icon: 'palette',
      modules: [{
        id: 'designer_servicos', label: 'Serviços de Designers', description: 'Gerencie serviços no mesmo arquivo loja_servicos.json usado pela venda de designers.', icon: 'palette',
        collection: {
          itemLabel: 'serviço', canCreate: true, canDelete: true,
          createKeys: ['name', 'price', 'category', 'description', 'active'],
          handlers: {
            idRule: (id) => (/^[A-Za-z0-9_-]{1,80}$/.test(id) ? null : 'Use letras, números, hífen ou sublinhado no identificador.'),
            list: () => (dbFor('loja_servicos').all() || []).filter((e) => e && typeof e.ID === 'string' && e.data && typeof e.data === 'object' && e.data.id).map((e) => ({ id: e.ID, obj: e.data })),
            title: (o, id) => String(o.name || id),
            subtitle: (o) => `R$ ${Number(o.price || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} · ${o.active === false ? 'Inativo' : 'Ativo'}`,
            exists: (id) => dbFor('loja_servicos').get(id) != null,
            mutate(id, fn) { const db = dbFor('loja_servicos'); const obj = db.get(id); if (!obj) return false; fn(obj); obj.id = id; db.set(id, obj); return true; },
            create(id, clean, fill) { const obj = { id, name: id, price: 0, category: 'Geral', description: '', active: true, createdAt: Date.now() }; fill(obj); obj.id = id; dbFor('loja_servicos').set(id, obj); },
            remove(id) { const db = dbFor('loja_servicos'); if (db.get(id) == null) return false; db.delete(id); return true; },
          },
        },
        sections: [{ title: 'Dados do serviço', fields: [
          text('name', 'Nome do serviço', { required: true, maxLength: 100 }),
          num('price', 'Preço em reais', { min: 0, max: 1000000, required: true }),
          text('category', 'Categoria', { maxLength: 60 }),
          area('description', 'Descrição', { maxLength: 1000 }),
          toggle('active', 'Serviço disponível para venda'),
          stat('createdAt', 'Criado em', { compute: (o) => o.createdAt ? new Date(o.createdAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—' }),
        ]}],
      }],
    },

    /* ════════════════════════ Painéis Públicos ════════════════════════ */
    {
      id: 'paineis-publicos-dashboard', label: 'Personalizar Bot', description: 'Formato de exibição dos painéis públicos, conforme ModoPublico.js.', icon: 'panels-top-left',
      modules: [{
        id: 'paineis_publicos', label: 'Painéis Públicos', description: 'Escolha Embed ou Componentes V2 para cada tipo de mensagem pública. O bot aplica a preferência nos próximos envios e nas sincronizações suportadas.', icon: 'panels-top-left',
        read() { const api = require('../Functions/ModoPublico'); return Object.fromEntries(Object.entries(api.CATALOGO).map(([id]) => [id, api.modo(id)])); },
        apply(client, values) {
          const api = require('../Functions/ModoPublico');
          for (const [id, value] of Object.entries(values)) {
            if (!api.CATALOGO[id] || !['embed', 'container'].includes(value)) throw new UserError('Um dos modos de painel é inválido.');
            api.definirModo(id, value);
          }
          return Object.keys(values);
        },
        sections: Object.entries(require('../Functions/ModoPublico').CATALOGO).map(([id, cfg]) => ({
          title: cfg.nome,
          description: `${cfg.quando}${cfg.nota ? ` ${cfg.nota}` : ''}`,
          fields: [select(id, 'Formato', [{ value: 'embed', label: 'Embed' }, { value: 'container', label: 'Componentes V2' }], { default: cfg.padrao })],
        })),
      }],
    },

    /* ════════════════════════ Mensagens do Bot ════════════════════════ */
    {
      id: 'mensagens-bot-dashboard', label: 'Personalizar Bot', description: 'Textos e aparência das mensagens enviadas pelo bot em tickets, carrinho, moderação e Auth.', icon: 'message-square',
      modules: [{
        id: 'mensagens_bot', label: 'Mensagens do Bot', description: 'Edite os textos registrados em MensagensBot.js. Os campos são salvos pela mesma função nativa usada no painel do Discord.', icon: 'message-square',
        read() {
          const api = require('../Functions/MensagensBot'); const out = {};
          for (const def of Object.values(api.REGISTRO)) {
            const value = api.obter(def.id) || {};
            out[`${def.id}.ativo`] = value.ativo !== false;
            for (const campo of def.campos || []) out[`${def.id}.${campo}`] = typeof value[campo] === 'string' ? value[campo] : '';
          }
          return out;
        },
        apply(client, values) {
          const api = require('../Functions/MensagensBot'); const defs = new Map(Object.values(api.REGISTRO).map((d) => [d.id, d]));
          for (const [key, value] of Object.entries(values)) {
            const dot = key.lastIndexOf('.'); const id = key.slice(0, dot); const campo = key.slice(dot + 1); const def = defs.get(id);
            if (!def || (!(def.campos || []).includes(campo) && campo !== 'ativo')) throw new UserError('Um dos campos de mensagem não existe no registro nativo.');
            if (campo === 'ativo') api.salvarCampo(id, 'ativo', value === false ? false : undefined);
            else {
              const defaultValue = def.padrao?.[campo];
              if (campo === 'cor' && value && !/^#?[0-9a-fA-F]{6}$/.test(value) && !['principal', 'sucesso', 'erro'].includes(value)) throw new UserError(`A cor de ${def.nome} deve estar no formato #RRGGBB.`);
              if ((campo === 'banner' || campo === 'thumbnail') && value && value !== '-' && !/^https?:\/\/\S+$/i.test(value) && !(campo === 'thumbnail' && /^\{[A-Za-z0-9_.]+\}$/.test(value))) throw new UserError(`A URL de ${def.nome} é inválida.`);
              api.salvarCampo(id, campo, value === defaultValue ? undefined : value);
            }
          }
          return Object.keys(values);
        },
        sections: Object.values(require('../Functions/MensagensBot').REGISTRO).map((def) => ({
          title: def.nome,
          description: def.quando,
          fields: [toggle(`${def.id}.ativo`, 'Mensagem ativa'), ...(def.campos || []).map((campo) => {
            const key = `${def.id}.${campo}`;
            if (campo === 'cor') return text(key, 'Cor (#RRGGBB)', { maxLength: 7, pattern: '^$|^#?[0-9a-fA-F]{6}$|^(principal|sucesso|erro)$', patternHint: 'Use #RRGGBB, principal, sucesso, erro ou deixe vazio.' });
            if (campo === 'banner') return text(key, 'Banner (HTTPS)', { maxLength: 500, pattern: '^$|^-?$|^https?:\/\/\S+$', patternHint: 'Use uma URL HTTP/HTTPS, - ou deixe vazio.' });
            if (campo === 'thumbnail') return text(key, 'Miniatura (HTTPS ou variável)', { maxLength: 500, pattern: '^$|^-?$|^https?:\/\/\S+$|^\{[A-Za-z0-9_.]+\}$', patternHint: 'Use URL HTTP/HTTPS, -, uma variável entre chaves ou deixe vazio.' });
            if (campo === 'descricao') return area(key, 'Descrição', { maxLength: 4000 });
            if (campo === 'rodape') return text(key, 'Rodapé', { maxLength: 200 });
            if (campo === 'botao') return text(key, 'Texto do botão', { maxLength: 80 });
            if (campo === 'titulo') return text(key, 'Título', { maxLength: 256 });
            return area(key, campo, { maxLength: 2000 });
          })],
        })),
      }],
    },

    /* ════════════════════════ Mensagem de Key ════════════════════════ */
    {
      id: 'mensagem-key-dashboard', label: 'Personalizar Bot', description: 'Mensagem de resgate e painel público do sistema de Keys.', icon: 'key-round',
      modules: [{
        id: 'mensagem_key', label: 'Mensagem de Key', description: 'Configura o painel de resgate e a mensagem enviada quando uma key é resgatada, usando keysConfig.json.', icon: 'key-round',
        read() {
          const db = dbFor('keysConfig'); const panel = db.get('painel') || {};
          return {
            'painel.titulo': panel.titulo || 'Resgate sua Key', 'painel.descricao': panel.descricao || 'Possui uma key? Clique no botão abaixo, informe seu código e receba a recompensa na hora.',
            'painel.botao': panel.botao || 'Resgatar Key', 'painel.cor': panel.cor || '#7464ff', 'painel.banner': panel.banner || '',
            estilo: db.get('estilo') || 'container', mensagemEvento: db.get('mensagemEvento') || '{emoji} {usuario} resgatou a key {key} e recebeu {recompensa}.',
            corEvento: db.get('corEvento') || '', bannerEvento: db.get('bannerEvento') || '', canalEventos: db.get('canalEventos') || '',
          };
        },
        apply(client, values) {
          const db = dbFor('keysConfig'); const guild = client?.guilds?.cache?.first();
          if (values.canalEventos && !guild?.channels?.cache?.has(values.canalEventos)) throw new UserError('O canal de eventos não pertence a este servidor.');
          const current = db.get('painel') || { titulo: 'Resgate sua Key', descricao: 'Possui uma key? Clique no botão abaixo, informe seu código e receba a recompensa na hora.', botao: 'Resgatar Key', cor: '#7464ff', banner: '' };
          const next = { ...current };
          for (const [key, value] of Object.entries(values)) if (key.startsWith('painel.')) next[key.slice(7)] = value;
          if (next.cor && !/^#[0-9a-fA-F]{6}$/.test(next.cor)) throw new UserError('A cor do painel deve estar no formato #RRGGBB.');
          db.set('painel', next);
          for (const key of ['estilo', 'mensagemEvento', 'corEvento', 'bannerEvento', 'canalEventos']) if (Object.prototype.hasOwnProperty.call(values, key)) db.set(key, values[key]);
          return Object.keys(values);
        },
        sections: [
          { title: 'Painel público de resgate', fields: [ text('painel.titulo', 'Título', { maxLength: 100 }), area('painel.descricao', 'Descrição', { maxLength: 1500 }), text('painel.botao', 'Texto do botão', { maxLength: 80 }), text('painel.cor', 'Cor (#RRGGBB)', { pattern: '^#[0-9a-fA-F]{6}$', patternHint: 'Use #RRGGBB.', maxLength: 7 }), url('painel.banner', 'Banner (HTTPS)', { maxLength: 500 }) ] },
          { title: 'Mensagem de resgate', fields: [ select('estilo', 'Estilo visual', [{ value: 'embed', label: 'Embed' }, { value: 'embed_foto', label: 'Embed com foto' }, { value: 'container', label: 'Componentes V2' }, { value: 'container_foto', label: 'Componentes V2 com foto' }, { value: 'so_foto', label: 'Somente foto' }, { value: 'personalizado', label: 'Personalizado (editor visual)' }]), area('mensagemEvento', 'Mensagem enviada no resgate', { maxLength: 1000, help: 'Use as variáveis do sistema de Keys, como {usuario}, {key}, {recompensa} e {emoji}.' }), text('corEvento', 'Cor do evento (#RRGGBB)', { pattern: '^$|^#[0-9a-fA-F]{6}$', patternHint: 'Use #RRGGBB ou deixe vazio.', maxLength: 7 }), url('bannerEvento', 'Banner do evento (HTTPS)', { maxLength: 500 }), channel('canalEventos', 'Canal de logs/eventos') ] },
        ],
      }],
    },

    /* ════════════════════════ Logs de pedidos ════════════════════════ */
    {
      id: 'pedidos-logs-dashboard', label: 'Rendimentos', description: 'Consulta de pedidos registrados no banco da loja.', icon: 'receipt-text',
      modules: [{
        id: 'pedidos_logs', label: 'Logs de pedidos', description: 'Histórico de pedidos em modo somente leitura. Nenhum status, pagamento ou registro financeiro é alterado por esta tela.', icon: 'receipt-text',
        collection: {
          itemLabel: 'pedido', canCreate: false, canDelete: false,
          handlers: {
            idRule: (id) => (String(id).length > 0 && String(id).length <= 120 ? null : 'Identificador do pedido inválido.'),
            list: () => (dbFor('loja_pedidos').all() || []).filter((e) => e && typeof e.ID === 'string' && e.data && typeof e.data === 'object').map((e) => ({ id: e.ID, obj: { ...e.data, id: e.ID } })),
            title: (o, id) => `${String(o.produto || o.nomeProduto || o.item || 'Pedido')} · ${String(o.cliente || o.userId || o.usuario || id)}`.slice(0, 180),
            subtitle: (o) => `${String(o.status || o.step || 'sem status')} · ${Number(o.total || o.valorTotal || o.price || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`,
            exists: (id) => dbFor('loja_pedidos').get(id) != null,
            mutate: () => false,
            create: () => { throw new UserError('Os pedidos são criados pelo fluxo de venda do bot.'); },
            remove: () => false,
          },
        },
        sections: [{ title: 'Detalhes do pedido', fields: [
          stat('id', 'ID do pedido', { compute: (o) => o.id || o.ID || '' }),
          stat('status', 'Status', { compute: (o) => o.status || o.step || 'Não informado' }),
          stat('cliente', 'Cliente', { compute: (o) => o.cliente || o.usuario || o.userId || o.discordId || 'Não informado' }),
          stat('produto', 'Produto', { compute: (o) => o.produto || o.nomeProduto || o.item || 'Não informado' }),
          stat('campo', 'Campo/opção', { compute: (o) => o.campo || o.opcao || o.option || '—' }),
          stat('quantidade', 'Quantidade', { compute: (o) => Number(o.quantidade || o.qtd || 1) }),
          stat('valor', 'Valor registrado', { compute: (o) => `R$ ${Number(o.total || o.valorTotal || o.price || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }),
          stat('criadoEm', 'Criado em', { compute: (o) => o.criadoEm || o.createdAt || o.data || '—' }),
          area('observacao', 'Observação', { readonly: true, maxLength: 1000, compute: (o) => String(o.observacao || o.mensagem || o.motivo || '') }),
        ]}],
      }],
    },

    /* ════════════════════════ Mensagens de venda ════════════════════════ */
    {
      id: 'mensagens-venda-dashboard', label: 'Sistema de Venda', description: 'Personalização do anúncio público de compra aprovada.', icon: 'message-square',
      modules: [{
        id: 'mensagens_venda', label: 'Mensagens de Venda', description: 'Define o estilo e o texto que o bot usa nos avisos públicos de compra aprovada, lendo e gravando logCompraPublico.json.', icon: 'message-square',
        read() { const api = require('../Functions/LogCompraPublico'); const out = { estilo: api.getEstilo(), mensagem: api.getMensagem() }; if (typeof api.getDesign === 'function') { const bp = require('../Functions/BannerPersonalizado'); out.design = typeof bp.serializarDesign === 'function' ? bp.serializarDesign(api.getDesign()) : JSON.stringify(api.getDesign()); } return out; },
        apply(client, values) {
          const api = require('../Functions/LogCompraPublico');
          if (Object.prototype.hasOwnProperty.call(values, 'estilo')) api.setEstilo(values.estilo);
          if (Object.prototype.hasOwnProperty.call(values, 'mensagem')) api.setMensagem(values.mensagem);
          if (Object.prototype.hasOwnProperty.call(values, 'design')) {
            let parsed; try { parsed = JSON.parse(String(values.design || '')); } catch { throw new UserError('O design enviado esta corrompido. Salve de novo pelo editor.'); }
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new UserError('Design invalido.');
            api.setDesign(parsed);
          }
          return Object.keys(values);
        },
        sections: [{ title: 'Anúncio de compra aprovada', fields: [
          select('estilo', 'Estilo visual', [{ value: 'antigo', label: 'Embed simples' }, { value: 'embed_foto', label: 'Embed com foto do recibo' }, { value: 'novo', label: 'Componentes V2 com recibo' }, { value: 'so_foto', label: 'Somente foto do recibo' }, { value: 'personalizado', label: 'Personalizado (editor visual)' }], { default: 'antigo' }),
          area('design', 'Design personalizado (JSON do editor visual)', { maxLength: 24000, help: 'Gerado pelo editor visual da dashboard. Nao precisa editar na mao.' }),
          area('mensagem', 'Mensagem pública', { required: true, maxLength: 1000, help: 'Variáveis: {usuario}, {produto}, {campo}, {quantidade}, {valor}, {servidor}, {emoji}.' }),
        ]}],
      }, {
        id: 'recibo_venda', label: 'Foto do recibo de compra', description: 'Cores e banner da foto do recibo enviada quando uma compra é aprovada (mesmas opções de Personalizar Bot > Mensagem de Venda no Discord).', icon: 'receipt-text',
        read() { const c = require('../Functions/PersonalizarRecibo').config(); return { accent: c.accent, background: c.background, usarBanner: c.usarBanner !== false }; },
        apply(client, values) {
          const api = require('../Functions/PersonalizarRecibo'); const patch = {};
          const hex = (v) => /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(String(v));
          if (Object.prototype.hasOwnProperty.call(values, 'accent')) { if (!hex(values.accent)) throw new UserError('Cor de destaque inválida. Use #RRGGBB.'); patch.accent = String(values.accent).toUpperCase(); }
          if (Object.prototype.hasOwnProperty.call(values, 'background')) { if (!hex(values.background)) throw new UserError('Cor de fundo inválida. Use #RRGGBB.'); patch.background = String(values.background).toUpperCase(); }
          if (Object.prototype.hasOwnProperty.call(values, 'usarBanner')) patch.usarBanner = values.usarBanner === true;
          api.salvar(patch); return Object.keys(values);
        },
        sections: [{ title: 'Foto do recibo', description: 'Vale para os estilos "Embed com foto do recibo", "Componentes V2 com recibo" e "Somente foto do recibo".', fields: [
          color('accent', 'Cor de destaque'),
          color('background', 'Cor de fundo'),
          toggle('usarBanner', 'Usar o banner do produto como fundo', { help: 'Desligado: usa só a cor de fundo.' }),
        ] }],
      }, {
        id: 'evento_design', label: 'Evento de compra de design', description: 'Editor visual do anúncio público de pedido de design pago (loja_config.json > eventoCompra).', icon: 'message-square',
        read() {
          const api = require('../Functions/LojaDesignEvento'); const bp = require('../Functions/BannerPersonalizado');
          const ev = dbFor('loja_config').get('eventoCompra') || {}; const cfg = api.configCompleta(ev);
          return { estilo: cfg.estilo, mensagem: cfg.mensagem, design: bp.serializarDesign(bp.normalizarDesign(ev.design)) };
        },
        apply(client, values) {
          const api = require('../Functions/LojaDesignEvento'); const bp = require('../Functions/BannerPersonalizado');
          const db = dbFor('loja_config'); const ev = { ...(db.get('eventoCompra') || {}) };
          if (Object.prototype.hasOwnProperty.call(values, 'estilo')) { if (!api.ESTILOS[values.estilo]) throw new UserError('Estilo inválido.'); ev.estilo = values.estilo; }
          if (Object.prototype.hasOwnProperty.call(values, 'mensagem')) ev.mensagem = String(values.mensagem || '');
          if (Object.prototype.hasOwnProperty.call(values, 'design')) {
            let parsed; try { parsed = JSON.parse(String(values.design || '')); } catch { throw new UserError('O design enviado esta corrompido. Salve de novo pelo editor.'); }
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new UserError('Design invalido.');
            ev.design = bp.normalizarDesign(parsed);
          }
          db.set('eventoCompra', ev);
          return Object.keys(values);
        },
        sections: [{ title: 'Anúncio de pedido de design pago', fields: [
          select('estilo', 'Estilo visual', [{ value: 'embed', label: 'Embed' }, { value: 'container', label: 'Container (V2)' }, { value: 'embed_foto', label: 'Embed com foto' }, { value: 'container_foto', label: 'Container com foto' }, { value: 'so_foto', label: 'Só a foto' }, { value: 'personalizado', label: 'Personalizado (editor visual)' }], { default: 'embed' }),
          area('design', 'Design personalizado (JSON do editor visual)', { maxLength: 24000, help: 'Gerado pelo editor visual da dashboard. Nao precisa editar na mao.' }),
          area('mensagem', 'Mensagem pública', { required: true, maxLength: 1000, help: 'Variáveis: {usuario}, {servico}, {valor}, {pedido}, {quantidade}, {servidor}, {emoji}.' }),
        ]}],
      }, {
        id: 'evento_key', label: 'Evento de key resgatada', description: 'Editor visual do aviso público de key resgatada (keysConfig.json).', icon: 'key-round',
        read() {
          const bp = require('../Functions/BannerPersonalizado'); const db = dbFor('keysConfig');
          return { estilo: db.get('estilo') || 'container', mensagem: db.get('mensagemEvento') || '{emoji} {usuario} resgatou a key {key} e recebeu {recompensa}.', design: bp.serializarDesign(bp.normalizarDesign(db.get('design'))) };
        },
        apply(client, values) {
          const bp = require('../Functions/BannerPersonalizado'); const db = dbFor('keysConfig');
          if (Object.prototype.hasOwnProperty.call(values, 'estilo')) { if (!['embed', 'embed_foto', 'container', 'container_foto', 'so_foto', 'personalizado'].includes(values.estilo)) throw new UserError('Estilo inválido.'); db.set('estilo', values.estilo); }
          if (Object.prototype.hasOwnProperty.call(values, 'mensagem')) db.set('mensagemEvento', String(values.mensagem || ''));
          if (Object.prototype.hasOwnProperty.call(values, 'design')) {
            let parsed; try { parsed = JSON.parse(String(values.design || '')); } catch { throw new UserError('O design enviado esta corrompido. Salve de novo pelo editor.'); }
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new UserError('Design invalido.');
            db.set('design', bp.normalizarDesign(parsed));
          }
          return Object.keys(values);
        },
        sections: [{ title: 'Aviso de key resgatada', fields: [
          select('estilo', 'Estilo visual', [{ value: 'embed', label: 'Embed' }, { value: 'embed_foto', label: 'Embed com foto' }, { value: 'container', label: 'Componentes V2' }, { value: 'container_foto', label: 'Componentes V2 com foto' }, { value: 'so_foto', label: 'Somente foto' }, { value: 'personalizado', label: 'Personalizado (editor visual)' }], { default: 'container' }),
          area('design', 'Design personalizado (JSON do editor visual)', { maxLength: 24000, help: 'Gerado pelo editor visual da dashboard. Nao precisa editar na mao.' }),
          area('mensagem', 'Mensagem enviada no resgate', { required: true, maxLength: 1000, help: 'Variáveis: {usuario}, {usuario_nome}, {key}, {recompensa}, {servidor}, {emoji}.' }),
        ]}],
      }],
    },

    /* ════════════════════════ Anúncios ════════════════════════ */
    {
      id: 'anuncios-dashboard', label: 'Anúncios', description: 'Monte e envie anúncios pelo bot, usando o mesmo montador de mensagens de /anuncios.', icon: 'megaphone',
      modules: [{
        id: 'anuncios', label: 'Criador de anúncios', description: 'Configure o rascunho e use a ação Enviar anúncio. O conteúdo é validado pelo montador nativo antes do envio.', icon: 'megaphone',
        read(client) { if (client) announceClient = client; const d = dbFor('anuncios').get('dashboardDraft') || { canal: '', tipo: 'v2', titulo: '', texto: '', cor: '', banner: '', thumb: '', rodape: '', botoes: [] }; const n = Array.isArray(d.botoes) ? d.botoes.length : 0; return { ...d, botaoInfo: n ? `${n} botão(ões) configurado(s). Edite em Anúncios > Botões.` : 'Nenhum botão ainda. Adicione em Anúncios > Botões (link, resposta, cargo ou Marketplace).' }; },
        apply(client, values) {
          const db = dbFor('anuncios'); const current = db.get('dashboardDraft') || { botoes: [] }; const next = { ...current, ...values, botoes: Array.isArray(current.botoes) ? current.botoes : [] }; delete next.botaoInfo;
          if (next.canal) { const guild = client?.guilds?.cache?.first(); const ch = guild?.channels?.cache?.get(next.canal); if (!ch || ![0, 5].includes(ch.type)) throw new UserError('Escolha um canal de texto deste servidor.'); }
          db.set('dashboardDraft', next); return Object.keys(values);
        },
        sections: [{ title: 'Destino e formato', fields: [ channel('canal', 'Canal do anúncio', { required: true }), select('tipo', 'Formato', [{ value: 'v2', label: 'Componentes V2' }, { value: 'embed', label: 'Embed' }, { value: 'content', label: 'Texto simples' }], { default: 'v2' }) ] },
          { title: 'Conteúdo', fields: [ text('titulo', 'Título', { maxLength: 100 }), area('texto', 'Texto do anúncio', { required: true, maxLength: 4000 }), text('cor', 'Cor (opcional)', { pattern: '^#[0-9A-Fa-f]{6}$', patternHint: 'Use #RRGGBB ou deixe vazio.', maxLength: 7 }), url('banner', 'Banner (HTTPS)', { maxLength: 500 }), url('thumb', 'Miniatura (HTTPS)', { maxLength: 500 }), text('rodape', 'Rodapé', { maxLength: 200 }) ] },
          { title: 'Botões', fields: [ stat('botaoInfo', 'Botões do anúncio') ] },
        ],
      }, {
        id: 'anuncios_botoes', label: 'Botões do anúncio', description: 'Os mesmos botões do /anuncios: link, resposta, cargo e Marketplace (no Discord ou no site). Valem para o próximo anúncio enviado.', icon: 'mouse-pointer-click',
        collection: {
          itemLabel: 'botão', canCreate: true, canDelete: true,
          createKeys: ['tipo', 'label', 'estilo', 'emoji', 'url', 'resposta', 'cargoId'],
          handlers: {
            idRule: (id) => (/^[A-Za-z0-9_-]{1,40}$/.test(id) ? null : 'Use só letras, números, - e _ (até 40) no nome do botão.'),
            list: () => announceButtons().map((b, i) => ({ id: b.id || `botao-${i + 1}`, obj: b })),
            title: (o, id) => o.label || id,
            subtitle: (o) => `${announceTypeName(o.tipo)}${o.tipo === 'link' || o.tipo === 'site' ? '' : ` · ${announceStyleName(o.estilo)}`}`,
            exists: (id) => announceButtons().some((b, i) => (b.id || `botao-${i + 1}`) === id),
            mutate(id, fn) {
              const d = announceDraft(); const list = announceButtons(); const i = list.findIndex((b, k) => (b.id || `botao-${k + 1}`) === id);
              if (i < 0) return false;
              const copy = { ...list[i], id }; fn(copy); announceFinalize(copy); list[i] = copy; announceSave(d, list); return true;
            },
            create(id, clean, fill) {
              const d = announceDraft(); const list = announceButtons(); const max = require('../Functions/Anuncios').MAX_BOTOES;
              if (list.length >= max) throw new UserError(`Limite de ${max} botões por anúncio atingido.`);
              const o = { id, tipo: 'link', label: '', emoji: '', estilo: 'secondary' }; fill(o); announceFinalize(o); list.push(o); announceSave(d, list);
            },
            remove(id) { const d = announceDraft(); const list = announceButtons(); const next = list.filter((b, k) => (b.id || `botao-${k + 1}`) !== id); if (next.length === list.length) return false; announceSave(d, next); return true; },
          },
        },
        sections: [{ title: 'Botão', fields: [
          select('tipo', 'Tipo do botão', [{ value: 'link', label: 'Link (abre um site)' }, { value: 'resposta', label: 'Resposta (só quem clicar vê)' }, { value: 'cargo', label: 'Cargo (dá ou tira ao clicar)' }, { value: 'marketplace', label: 'Marketplace no Discord' }, { value: 'site', label: 'Marketplace no site' }], { default: 'link', required: true }),
          text('label', 'Texto do botão', { maxLength: 80, help: 'Em branco vale "Marketplace" nos botões de Marketplace.' }),
          select('estilo', 'Cor do botão', [{ value: 'secondary', label: 'Cinza' }, { value: 'primary', label: 'Azul' }, { value: 'success', label: 'Verde' }, { value: 'danger', label: 'Vermelho' }], { default: 'secondary', help: 'Botões de link e de Marketplace no site não mudam de cor (limite do Discord).' }),
          text('emoji', 'Emoji do botão (opcional)', { maxLength: 80, help: 'Nome de um emoji do bot (ex.: _cart_emoji) ou <:nome:id>. Emoji comum (Unicode) não é aceito.' }),
          url('url', 'Link (só no botão de link)', { maxLength: 500 }),
          area('resposta', 'Resposta (só no botão de resposta)', { maxLength: 1800 }),
          role('cargoId', 'Cargo (só no botão de cargo)', { help: 'Cargos com permissão de administração ou moderação não são aceitos.' }),
        ] }],
      }],
    },

    /* ════════════════════════ Diagnóstico de Configurações ════════════════════════ */
    {
      id: 'configuracoes-basicas-dashboard', label: 'Configurações Gerais', description: 'Informações básicas do bot e do servidor.', icon: 'settings',
      modules: [{
        id: 'configuracoes_basicas', label: 'Informações do sistema', description: 'Diagnóstico somente leitura. Não altera credenciais nem configurações sensíveis.', icon: 'settings',
        read(client) { const guild = client?.guilds?.cache?.first(); const marketplace = require('../Lib/Marketplace'); return { nomeServidor: guild?.name || 'Servidor não disponível', idServidor: guild?.id || '—', nomeBot: client?.user?.username || 'Bot não conectado', idBot: client?.user?.id || '—', marketplace: marketplace.isConfigured() ? 'Conectado' : 'Não configurado' }; },
        sections: [{ title: 'Sistema', fields: [ stat('nomeServidor', 'Servidor'), stat('idServidor', 'ID do servidor'), stat('nomeBot', 'Bot conectado'), stat('idBot', 'ID do bot'), stat('marketplace', 'Conexão Marketplace') ] }],
      }],
    },

    /* ════════════════════════ Jogos / Gamepasses ════════════════════════ */
    {
      id: 'jogos-dashboard', label: 'Jogos', description: 'Catálogo de jogos Roblox usado no sistema de Gamepasses.', icon: 'gamepad-2',
      modules: [{
        id: 'gamepass_jogos', label: 'Jogos Roblox', description: 'Gerencie os jogos cadastrados em gamepassJogos.json. Um jogo só pode ser removido se não possuir categorias, produtos ou painéis associados.', icon: 'gamepad-2',
        collection: {
          itemLabel: 'jogo', canCreate: true, canDelete: true, createKeys: ['nome'],
          handlers: {
            idRule: (id) => (/^jogo_[0-9]{1,20}$/.test(id) ? null : 'Use o formato jogo_ID, por exemplo jogo_606849621.'),
            list: () => (dbFor('gamepassJogos').all() || []).filter((e) => e && typeof e.ID === 'string' && e.data && typeof e.data === 'object' && (e.data.universeId || e.data.id)).map((e) => ({ id: e.ID, obj: e.data })),
            title: (o, id) => String(o.nome || id),
            subtitle: (o) => `${(o.categorias || []).length} categoria(s) · ${(o.produtos || []).length} produto(s) · ${(o.paineis || []).length} painel(is)`,
            exists: (id) => dbFor('gamepassJogos').get(id) != null,
            mutate(id, fn) { const db = dbFor('gamepassJogos'); const obj = db.get(id); if (!obj) return false; fn(obj); obj.id = obj.universeId || id.replace(/^jogo_/, ''); db.set(id, obj); return true; },
            create(id, clean, fill) { const universeId = id.replace(/^jogo_/, ''); const obj = { id: universeId, universeId, nome: universeId, categorias: [], produtos: [], paineis: [], criadoEm: Date.now() }; fill(obj); obj.id = universeId; obj.universeId = universeId; obj.categorias = []; obj.produtos = []; obj.paineis = []; dbFor('gamepassJogos').set(id, obj); },
            remove(id) { const db = dbFor('gamepassJogos'); const obj = db.get(id); if (!obj) return false; if ((obj.produtos || []).length || (obj.categorias || []).length || (obj.paineis || []).length) throw new UserError('Este jogo possui categorias, produtos ou painéis. Remova esses itens antes de excluir o jogo.'); return db.delete(id); },
          },
        },
        sections: [{ title: 'Jogo', fields: [
          text('nome', 'Nome do jogo', { required: true, maxLength: 100 }),
          stat('universeId', 'Universe ID', { compute: (o) => String(o.universeId || o.id || '') }),
          stat('categorias', 'Categorias cadastradas', { compute: (o) => Array.isArray(o.categorias) ? o.categorias.length : 0 }),
          stat('produtos', 'Produtos cadastrados', { compute: (o) => Array.isArray(o.produtos) ? o.produtos.length : 0 }),
          stat('paineis', 'Painéis publicados', { compute: (o) => Array.isArray(o.paineis) ? o.paineis.length : 0 }),
        ]}],
      }],
    },

    /* ════════════════════════ Painéis de Ticket ════════════════════════ */
    {
      id: 'ticket-paineis-dashboard', label: 'Sistema Ticket', description: 'Criação e gerenciamento de painéis de ticket já utilizados pelo bot.', icon: 'ticket',
      modules: [{
        id: 'ticket_paineis', label: 'Painéis de Ticket', description: 'Crie e gerencie seus painéis de ticket: categorias, horário de atendimento, sistemas e envio para o Discord.', icon: 'ticket',
        collection: {
          itemLabel: 'painel de ticket', canCreate: true, canDelete: true,
          createKeys: ['titulo', 'descricao', 'cor', 'banner', 'modoExibicao', 'funcoesText', 'horario.ativo', 'horario.diaInicio', 'horario.diaFim', 'horario.abertura', 'horario.fechamento', 'horario.fuso', 'horario.permitirForaHorario', 'horario.mensagemForaHorario'],
          handlers: {
            idRule: (id) => (/^ticket_[A-Za-z0-9_-]{1,80}$/.test(id) ? null : 'O identificador deve começar com ticket_ e conter letras, números, hífen ou sublinhado.'),
            list: () => Object.entries(dbFor('tickets').get('tickets.paineis') || {}).filter(([, obj]) => obj && typeof obj === 'object').map(([id, obj]) => ({ id, obj })),
            title: (o, id) => String(o.titulo || id),
            subtitle: (o) => `${Object.keys(o.funcoes || {}).length} categoria(s) · ${(o.mensagens || []).length} publicação(ões) · ${o.modoExibicao || 'embed'}`,
            exists: (id) => !!dbFor('tickets').get(`tickets.paineis.${id}`),
            mutate(id, fn, clean) {
              const db = dbFor('tickets'); const obj = db.get(`tickets.paineis.${id}`); if (!obj) return false;
              let funcs = null;
              if (Object.prototype.hasOwnProperty.call(clean || {}, 'funcoesText')) funcs = parseTicketFunctions(clean.funcoesText);
              // Verificação obrigatória exige o cargo de verificado configurado, igual ao painel do Discord.
              if (clean && clean.verificacaoObrigatoria === true && !dbFor('configuracao').get('verificacao.cargoVerificado')) {
                throw new UserError('Configure o cargo de verificado em Verificação Captcha antes de exigir verificação nos tickets.');
              }
              fn(obj);
              if (funcs) {
                // O texto da Dashboard não carrega o emoji da categoria: mantém o que já existe para não apagar.
                for (const [fid, f] of Object.entries(funcs)) { const prev = obj.funcoes && obj.funcoes[fid]; if (prev && prev.emoji) f.emoji = prev.emoji; }
                obj.funcoes = funcs;
              }
              obj.horario = { ativo: false, diaInicio: 1, diaFim: 5, abertura: '09:00', fechamento: '18:00', fuso: 'America/Sao_Paulo', permitirForaHorario: false, mensagemForaHorario: '', ...(obj.horario || {}) };
              validateTicketHours(obj.horario);
              obj.id = id;
              db.set(`tickets.paineis.${id}`, obj); return true;
            },
            create(id, clean, fill) {
              // Como no Discord: o painel nasce só com título/descrição/banner e as categorias entram depois.
              const funcs = clean.funcoesText === undefined ? {} : parseTicketFunctions(clean.funcoesText);
              const obj = { id, titulo: id, descricao: '', cor: '#5865F2', funcoes: {}, mensagens: [], modoExibicao: 'container', horario: { ativo: false, diaInicio: 1, diaFim: 5, abertura: '09:00', fechamento: '18:00', fuso: 'America/Sao_Paulo', permitirForaHorario: false, mensagemForaHorario: '' }, criadoEm: Date.now(), criadoPor: 'dashboard' };
              fill(obj); obj.funcoes = funcs; obj.mensagens = []; obj.id = id;
              validateTicketHours(obj.horario);
              dbFor('tickets').set(`tickets.paineis.${id}`, obj);
            },
            remove(id, client) {
              const db = dbFor('tickets'); const obj = db.get(`tickets.paineis.${id}`); if (!obj) return false;
              for (const posted of Array.isArray(obj.mensagens) ? obj.mensagens : []) {
                if (!client?.channels?.fetch || !posted?.channelId || !posted?.messageId) continue;
                void client.channels.fetch(posted.channelId).then((ch) => ch?.messages?.fetch(posted.messageId)).then((msg) => msg?.delete()).catch(() => {});
              }
              db.delete(`tickets.paineis.${id}`); return true;
            },
          },
        },
        sections: [{ title: 'Painel e categorias', fields: [
          text('titulo', 'Título do painel', { required: true, maxLength: 256 }),
          area('descricao', 'Descrição', { required: true, maxLength: 4000 }),
          color('cor', 'Cor do embed', { default: '#5865F2' }),
          url('banner', 'Banner (URL HTTPS)', { maxLength: 500 }),
          select('modoExibicao', 'Modo de exibição', [{ value: 'container', label: 'Componentes V2' }, { value: 'embed', label: 'Embed' }], { default: 'container' }),
          area('funcoesText', 'Categorias (ID|Nome|Descrição, uma por linha)', { virtual: true, compute: (o) => Object.entries(o.funcoes || {}).map(([id, f]) => `${id}|${f.nome || ''}|${f.descricao || ''}`).join('\n'), maxLength: 3500, help: 'Exemplo: suporte|Suporte|Dúvidas gerais\ncompras|Compras|Ajuda com pedidos. Use IDs únicos.' }),
          stat('mensagensCount', 'Mensagens publicadas', { compute: (o) => Array.isArray(o.mensagens) ? o.mensagens.length : 0 }),
        ]}, { title: 'Sistemas do ticket', fields: [
          toggle('motivoFechar', 'Motivo ao fechar', { default: true, help: 'A equipe informa o motivo ao fechar o ticket.' }),
          toggle('motivoAbrir', 'Motivo ao abrir', { help: 'O cliente descreve o motivo antes do ticket ser criado.' }),
          toggle('verificacaoObrigatoria', 'Verificação obrigatória', { help: 'Só abre ticket quem tem o cargo de verificado.' }),
        ]}, { title: 'Horário de atendimento', fields: [
          toggle('horario.ativo', 'Restringir abertura por horário'),
          select('horario.diaInicio', 'Dia inicial', [{ value: '0', label: 'Domingo' }, { value: '1', label: 'Segunda-feira' }, { value: '2', label: 'Terça-feira' }, { value: '3', label: 'Quarta-feira' }, { value: '4', label: 'Quinta-feira' }, { value: '5', label: 'Sexta-feira' }, { value: '6', label: 'Sábado' }], { default: 1 }),
          select('horario.diaFim', 'Dia final', [{ value: '0', label: 'Domingo' }, { value: '1', label: 'Segunda-feira' }, { value: '2', label: 'Terça-feira' }, { value: '3', label: 'Quarta-feira' }, { value: '4', label: 'Quinta-feira' }, { value: '5', label: 'Sexta-feira' }, { value: '6', label: 'Sábado' }], { default: 5 }),
          text('horario.abertura', 'Horário de abertura (HH:mm)', { pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', patternHint: 'Use HH:mm, por exemplo 09:00.', maxLength: 5 }),
          text('horario.fechamento', 'Horário de fechamento (HH:mm)', { pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', patternHint: 'Use HH:mm, por exemplo 18:00.', maxLength: 5 }),
          text('horario.fuso', 'Fuso horário IANA', { maxLength: 100, help: 'Exemplo: America/Sao_Paulo.' }),
          toggle('horario.permitirForaHorario', 'Permitir abertura fora do horário'),
          area('horario.mensagemForaHorario', 'Mensagem fora do horário', { maxLength: 1000 }),
        ]}],
      }],
    },

    /* ════════════════════════ Configuração da Venda de Designers ════════════════════════ */
    {
      id: 'venda-designers-config-dashboard', label: 'Venda de Designers', description: 'Equipe, comissões, canais e mensagens do sistema de designers.', icon: 'palette',
      modules: [{
        id: 'designer_config', label: 'Configuração de Designers', description: 'Configura a equipe e os canais no mesmo loja_config.json usado pela venda de designers.', icon: 'users',
        read() {
          const db = dbFor('loja_config');
          return {
            designerRole: db.get('designerRole') || '', designers: Array.isArray(db.get('designers')) ? db.get('designers').map(String) : [],
            'commission.studio': Number(db.get('commission.studio') ?? db.get('commission')?.studio ?? 30),
            'commission.designer': Number(db.get('commission.designer') ?? db.get('commission')?.designer ?? 70),
            'logs.adminChannel': db.get('logs.adminChannel') || '', 'logs.eventChannel': db.get('logs.eventChannel') || '',
            'panelConfig.channelId': db.get('panelConfig.channelId') || '', 'panelConfig.title': db.get('panelConfig.title') || '',
            'panelConfig.description': db.get('panelConfig.description') || '', 'panelConfig.banner': db.get('panelConfig.banner') || '',
            'panelConfig.color': db.get('panelConfig.color') || '#2b2d31', 'panelConfig.buttonLabel': db.get('panelConfig.buttonLabel') || 'Comprar',
            'eventoCompra.ativo': !!db.get('eventoCompra.ativo'), 'eventoCompra.titulo': db.get('eventoCompra.titulo') || '',
            'eventoCompra.mensagem': db.get('eventoCompra.mensagem') || '', 'eventoCompra.rodape': db.get('eventoCompra.rodape') || '',
            'eventoCompra.cor': db.get('eventoCompra.cor') || '#2b2d31', 'eventoCompra.imagem': db.get('eventoCompra.imagem') || '',
            'eventoCompra.botao': db.get('eventoCompra.botao') || 'Ver pedido',
          };
        },
        apply(client, values) {
          const db = dbFor('loja_config');
          const nextStudio = Object.prototype.hasOwnProperty.call(values, 'commission.studio') ? Number(values['commission.studio']) : Number(db.get('commission.studio') ?? db.get('commission')?.studio ?? 30);
          const nextDesigner = Object.prototype.hasOwnProperty.call(values, 'commission.designer') ? Number(values['commission.designer']) : Number(db.get('commission.designer') ?? db.get('commission')?.designer ?? 70);
          if (nextStudio < 0 || nextDesigner < 0 || nextStudio > 100 || nextDesigner > 100 || Math.round(nextStudio + nextDesigner) !== 100) throw new UserError('As comissões do estúdio e do designer precisam somar exatamente 100%.');
          const channelKeys = ['logs.adminChannel', 'logs.eventChannel', 'panelConfig.channelId'];
          const guild = client?.guilds?.cache?.first();
          for (const key of channelKeys) if (Object.prototype.hasOwnProperty.call(values, key) && values[key]) {
            const ch = guild?.channels?.cache?.get(values[key]);
            if (!ch || ![0, 5].includes(ch.type)) throw new UserError('Um dos canais selecionados não é um canal de texto válido deste servidor.');
          }
          for (const [key, value] of Object.entries(values)) db.set(key, value);
          // O código nativo usa o objeto completo para as comissões/logs/configuração dos painéis.
          db.set('commission', { studio: nextStudio, designer: nextDesigner });
          db.set('logs', { adminChannel: db.get('logs.adminChannel') || '', eventChannel: db.get('logs.eventChannel') || '' });
          db.set('panelConfig', { ...(db.get('panelConfig') || {}), channelId: db.get('panelConfig.channelId') || '', title: db.get('panelConfig.title') || '', description: db.get('panelConfig.description') || '', banner: db.get('panelConfig.banner') || '', color: db.get('panelConfig.color') || '#2b2d31', buttonLabel: db.get('panelConfig.buttonLabel') || 'Comprar' });
          db.set('eventoCompra', { ...(db.get('eventoCompra') || {}), ativo: !!db.get('eventoCompra.ativo'), titulo: db.get('eventoCompra.titulo') || '', mensagem: db.get('eventoCompra.mensagem') || '', rodape: db.get('eventoCompra.rodape') || '', cor: db.get('eventoCompra.cor') || '#2b2d31', imagem: db.get('eventoCompra.imagem') || '', botao: db.get('eventoCompra.botao') || 'Ver pedido' });
          return Object.keys(values);
        },
        sections: [
          { title: 'Equipe', fields: [ role('designerRole', 'Cargo de designer'), list('designers', 'IDs de designers autorizados', { itemMax: 25, maxItems: 100, help: 'Um ID de usuário do Discord por linha. O cargo também pode autorizar designers.' }) ] },
          { title: 'Comissões', fields: [ num('commission.studio', 'Percentual do estúdio', { min: 0, max: 100, integer: true }), num('commission.designer', 'Percentual do designer', { min: 0, max: 100, integer: true }) ] },
          { title: 'Logs e eventos', fields: [ channel('logs.adminChannel', 'Canal de logs administrativos'), channel('logs.eventChannel', 'Canal de eventos/compra'), toggle('eventoCompra.ativo', 'Evento de compra ativo'), text('eventoCompra.titulo', 'Título do evento', { maxLength: 100 }), area('eventoCompra.mensagem', 'Mensagem do evento', { maxLength: 1500 }), text('eventoCompra.rodape', 'Rodapé do evento', { maxLength: 200 }), color('eventoCompra.cor', 'Cor do evento'), url('eventoCompra.imagem', 'Imagem do evento (HTTPS)', { maxLength: 500 }), text('eventoCompra.botao', 'Texto do botão', { maxLength: 80 }) ] },
          { title: 'Painel público', fields: [ channel('panelConfig.channelId', 'Canal do painel público'), text('panelConfig.title', 'Título do painel', { maxLength: 100 }), area('panelConfig.description', 'Descrição do painel', { maxLength: 1500 }), url('panelConfig.banner', 'Banner (HTTPS)', { maxLength: 500 }), color('panelConfig.color', 'Cor do painel'), text('panelConfig.buttonLabel', 'Texto do botão de compra', { maxLength: 80 }) ] },
        ],
      }, {
        id: 'designer_relatorios', label: 'Relatórios de Designers', description: 'Resumo de pedidos e valores registrado pelo sistema de designers. Consulta somente leitura.', icon: 'chart-no-axes-combined',
        read() {
          const rows = (dbFor('loja_pedidos').all() || []).map((x) => x?.data).filter((x) => x && typeof x === 'object');
          const paid = rows.filter((o) => ['pago', 'paid', 'aguardando-design', 'em-producao', 'concluido', 'completed'].includes(String(o.status || o.step || '').toLowerCase()));
          const total = rows.reduce((n, o) => n + Number(o.total || o.valorTotal || o.price || 0), 0);
          const byStatus = rows.reduce((acc, o) => { const k = String(o.status || o.step || 'sem status'); acc[k] = (acc[k] || 0) + 1; return acc; }, {});
          return { totalPedidos: rows.length, pedidosAtivos: rows.filter((o) => !['concluido', 'completed', 'cancelado', 'cancelled'].includes(String(o.status || o.step || '').toLowerCase())).length, pedidosPagos: paid.length, valorRegistrado: `R$ ${total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, resumoStatus: Object.entries(byStatus).map(([k,v]) => `${k}: ${v}`).join('\n').slice(0, 1400) };
        },
        sections: [{ title: 'Visão geral', fields: [ stat('totalPedidos', 'Pedidos registrados'), stat('pedidosAtivos', 'Pedidos não finalizados'), stat('pedidosPagos', 'Pedidos com status de pagamento/produção'), stat('valorRegistrado', 'Valor registrado no banco'), area('resumoStatus', 'Pedidos por status', { readonly: true, maxLength: 1500 }) ] }],
      }],
    },

    /* ════════════════════════ Proteções do servidor ════════════════════════ */
    {
      id: 'protecoes-dashboard', label: 'Proteções', description: 'Regras de Anti-Raid, Anti-Nuke, Anti-Flood e Anti-Selfbot do arquivo protecoes.json.', icon: 'shield-check',
      modules: [{
        id: 'protecoes', label: 'Proteções avançadas', description: 'Configure as proteções por servidor. As alterações atualizam o cache que os eventos de segurança usam.', icon: 'shield-check',
        read(client) {
          const guild = client?.guilds?.cache?.first(); if (!guild) return {};
          const c = require('../Functions/Protecoes')._test.cfg(guild.id);
          const out = { log: c.log || '' };
          for (const k of ['selfbot', 'flood', 'raid', 'nuke']) {
            const v = c[k] || {};
            for (const [key, value] of Object.entries(v)) if (key !== 'regras' && key !== 'imunes') {
              if (key === 'punicao' && value && typeof value === 'object') { out[`${k}.punicao.tipo`] = value.tipo || 'timeout'; out[`${k}.punicao.minutos`] = Number(value.minutos) || 10; }
              else if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string' || value === null) out[`${k}.${key}`] = value ?? '';
            }
            if (v.regras) for (const [rk, rule] of Object.entries(v.regras)) for (const [key, value] of Object.entries(rule || {})) out[`${k}.regras.${rk}.${key}`] = value;
          }
          return out;
        },
        apply(client, values) {
          const guild = client?.guilds?.cache?.first(); if (!guild) throw new UserError('O bot precisa estar conectado ao servidor.');
          const engine = require('../Functions/Protecoes')._test;
          const cfg = engine.cfg(guild.id);
          const setNested = (obj, path, value) => { const parts = path.split('.'); let cur = obj; for (const part of parts.slice(0, -1)) { if (!cur[part] || typeof cur[part] !== 'object') cur[part] = {}; cur = cur[part]; } cur[parts[parts.length - 1]] = value; };
          for (const [key, value] of Object.entries(values)) {
            if (key === 'log' && value && !guild.channels.cache.has(value)) throw new UserError('O canal de logs não pertence a este servidor.');
            if (/\.canal$/.test(key) && value && !guild.channels.cache.has(value)) throw new UserError('Um dos canais configurados não pertence a este servidor.');
            setNested(cfg, key, value);
          }
          const bounds = [['selfbot.dupCanais', 2, 25], ['selfbot.dupSegundos', 2, 120], ['flood.msgs', 2, 100], ['flood.segundos', 1, 60], ['raid.entradas', 2, 100], ['raid.segundos', 1, 300], ['raid.duracao', 1, 1440], ['raid.idadeMinDias', 0, 3650]];
          for (const [key, min, max] of bounds) { const v = Number(key.split('.').reduce((o, k) => o?.[k], cfg)); if (!Number.isFinite(v) || v < min || v > max) throw new UserError(`O campo ${key} precisa ficar entre ${min} e ${max}.`); }
          for (const rule of Object.values(cfg.nuke.regras || {})) { if (!Number.isInteger(Number(rule.limite)) || Number(rule.limite) < 1 || Number(rule.limite) > 50 || !Number.isInteger(Number(rule.segundos)) || Number(rule.segundos) < 3 || Number(rule.segundos) > 300) throw new UserError('As regras Anti-Nuke precisam ter limite de 1–50 ações e janela de 3–300 segundos.'); }
          engine.db.set(`g.${guild.id}`, cfg);
          return Object.keys(values);
        },
        sections: [
          { title: 'Geral e Anti-Selfbot', fields: [ channel('log', 'Canal de logs'), toggle('selfbot.ativo', 'Ativar Anti-Selfbot'), channel('selfbot.canal', 'Canal armadilha'), area('selfbot.msg', 'Mensagem da armadilha', { maxLength: 1000 }), toggle('selfbot.dupAtivo', 'Detectar mensagens repetidas'), num('selfbot.dupCanais', 'Canais para detectar repetição', { min: 2, max: 25, integer: true }), num('selfbot.dupSegundos', 'Janela de repetição (segundos)', { min: 2, max: 120, integer: true }) ] },
          { title: 'Anti-Flood', fields: [ toggle('flood.ativo', 'Ativar Anti-Flood'), num('flood.msgs', 'Mensagens para disparar', { min: 2, max: 100, integer: true }), num('flood.segundos', 'Janela (segundos)', { min: 1, max: 60, integer: true }), select('flood.punicao.tipo', 'Punição', [{ value: 'timeout', label: 'Silenciar' }, { value: 'kick', label: 'Expulsar' }, { value: 'ban', label: 'Banir' }, { value: 'cargos', label: 'Remover cargos' }]), num('flood.punicao.minutos', 'Duração do timeout (minutos)', { min: 1, max: 10080, integer: true }) ] },
          { title: 'Anti-Raid', fields: [ toggle('raid.ativo', 'Ativar Anti-Raid'), num('raid.entradas', 'Entradas para disparar', { min: 2, max: 100, integer: true }), num('raid.segundos', 'Janela (segundos)', { min: 1, max: 300, integer: true }), num('raid.duracao', 'Duração do modo raid (minutos)', { min: 1, max: 1440, integer: true }), num('raid.idadeMinDias', 'Idade mínima da conta (dias)', { min: 0, max: 3650, integer: true }), select('raid.punicao.tipo', 'Punição', [{ value: 'timeout', label: 'Silenciar' }, { value: 'kick', label: 'Expulsar' }, { value: 'ban', label: 'Banir' }, { value: 'cargos', label: 'Remover cargos' }]), num('raid.punicao.minutos', 'Duração do timeout (minutos)', { min: 1, max: 10080, integer: true }) ] },
          { title: 'Anti-Nuke', fields: [ toggle('nuke.ativo', 'Ativar Anti-Nuke'), toggle('nuke.desfazer', 'Desfazer alterações destrutivas quando possível'), select('nuke.punicao.tipo', 'Punição', [{ value: 'timeout', label: 'Silenciar' }, { value: 'kick', label: 'Expulsar' }, { value: 'ban', label: 'Banir' }, { value: 'cargos', label: 'Remover cargos' }]), ...['canaisCriar','canaisApagar','cargosCriar','cargosApagar','bans','kicks'].flatMap((key) => [toggle(`nuke.regras.${key}.ativo`, `Regra ativa: ${key}`), num(`nuke.regras.${key}.limite`, `Limite: ${key}`, { min: 1, max: 50, integer: true }), num(`nuke.regras.${key}.segundos`, `Janela (segundos): ${key}`, { min: 3, max: 300, integer: true })]) ] },
        ],
      }],
    },

    /* ════════════════════════ Vera IA (tickets) ════════════════════════ */
    {
      id: 'vera-ia-dashboard', label: 'Sistema Ticket', description: 'Configuração, aprendizado e fatos da Vera IA.', icon: 'brain',
      modules: [
        {
          id: 'vera_ia', label: 'Vera (IA dos tickets)', description: 'A IA que ajuda no atendimento dentro dos tickets: ligar, modelo, aprendizado e chave Groq. A chave nunca é devolvida à Dashboard.', icon: 'brain', sensitive: true,
          read() { const api = require('../Functions/VeraIA'); const c = api.getConfigDashboard(); return { status: c.status, continuo: c.continuo, modelo: c.modelo, modelo_reserva: c.modelo_reserva, meta: c.meta, keyConfigurada: c.keyConfigurada ? 'Chave configurada' : 'Chave ausente', groq_key: c.keyConfigurada ? 'configured' : '' }; },
          apply(client, values) {
            const api = require('../Functions/VeraIA'); const current = api.getConfigDashboard();
            if (Object.prototype.hasOwnProperty.call(values, 'status')) api.definirStatus(values.status);
            if (Object.prototype.hasOwnProperty.call(values, 'continuo')) api.definirContinuo(values.continuo);
            if (Object.prototype.hasOwnProperty.call(values, 'modelo') || Object.prototype.hasOwnProperty.call(values, 'modelo_reserva')) api.salvarModelos(values.modelo ?? current.modelo, values.modelo_reserva ?? current.modelo_reserva);
            if (Object.prototype.hasOwnProperty.call(values, 'meta')) { const meta = Number(values.meta); if (!Number.isInteger(meta) || meta < 3 || meta > 50) throw new UserError('A meta de treino deve ficar entre 3 e 50 tickets.'); api.salvarMeta(meta); }
            if (typeof values.groq_key === 'string' && values.groq_key.trim()) api.salvarKey(values.groq_key.trim());
            return Object.keys(values).filter((k) => k !== 'groq_key');
          },
          sections: [{ title: 'Funcionamento', fields: [ toggle('status', 'Ativar a Vera IA'), toggle('continuo', 'Aprendizado contínuo'), text('modelo', 'Modelo principal', { required: true, maxLength: 100 }), text('modelo_reserva', 'Modelo reserva (texto)', { maxLength: 100 }), num('meta', 'Meta de tickets para treino', { min: 3, max: 50, integer: true }), stat('keyConfigurada', 'Chave Groq') ] },
            { title: 'Credenciais', fields: [ secret('groq_key', 'Substituir chave Groq', { help: 'Deixe vazio para manter a chave atual. O valor salvo nunca é mostrado novamente.' }) ] }],
        },
        {
          id: 'vera_fatos', label: 'Fatos da Vera', description: 'Informações fixas que a Vera consulta nos atendimentos (preços, regras, prazos). Editar o valor preserva o histórico.', icon: 'book-open',
          collection: {
            itemLabel: 'fato', canCreate: true, canDelete: true, createKeys: ['topico', 'valor'],
            handlers: {
              idRule: (id) => (/^f[a-z0-9_-]{4,60}$/i.test(id) ? null : 'Use um ID começando com f e contendo 5–61 caracteres alfanuméricos, hífen ou sublinhado.'),
              list: () => require('../Functions/VeraIA').getFatos().map((obj) => ({ id: obj.id, obj })),
              title: (o, id) => String(o.topico || id),
              subtitle: (o) => `Confirmações: ${Number(o.confirmacoes) || 1} · Alterações: ${Number(o.mudancas) || 0}`,
              exists: (id) => require('../Functions/VeraIA').getFatos().some((f) => f.id === id),
              mutate(id, fn) { const api = require('../Functions/VeraIA'); const found = api.getFatos().find((f) => f.id === id); if (!found) return false; const obj = { ...found, historico: Array.isArray(found.historico) ? [...found.historico] : [] }; fn(obj); api.salvarFato(id, obj.topico, obj.valor); return true; },
              create(id, clean, fill) { const obj = { id, topico: '', valor: '' }; fill(obj); require('../Functions/VeraIA').salvarFato(id, obj.topico, obj.valor); },
              remove(id) { return require('../Functions/VeraIA').removerFato(id); },
            },
          },
          sections: [{ title: 'Conhecimento', fields: [ text('topico', 'Tópico', { required: true, maxLength: 70 }), area('valor', 'Fato / informação', { required: true, maxLength: 240 }), stat('confirmacoes', 'Confirmações', { compute: (o) => Number(o.confirmacoes) || 1 }), stat('mudancas', 'Alterações', { compute: (o) => Number(o.mudancas) || 0 }), stat('atualizado', 'Última atualização', { compute: (o) => o.atualizado ? new Date(o.atualizado).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—' }) ] }],
        },
      ],
    },

    /* ════════════════════════ Diagnóstico do Marketplace ════════════════════════ */
    {
      id: 'marketplace-dashboard', label: 'Marketplace', description: 'Estado da conexão do Marketplace com a Dashboard e Open Wallet.', icon: 'store',
      modules: [{
        id: 'marketplace_config', label: 'Conexão do Marketplace', description: 'Diagnóstico somente leitura; as operações de vendedor e catálogo continuam usando a API oficial do Marketplace.', icon: 'store',
        read() { const m = require('../Lib/Marketplace'); const imp = dbFor('configuracao').get('marketplace.ultimaImportacao'); return { status: m.isConfigured() ? 'Conectado' : 'Não configurado', dashboardUrl: m.dashboardOrigin() || 'Não definido', importacao: imp && imp.resumo ? `${imp.resumo} (${new Date(imp.em).toLocaleString('pt-BR')})` : 'Nenhuma importação feita ainda.', instructions: m.isConfigured() ? 'A integração está configurada. Gerencie produtos e pedidos pelo fluxo do Marketplace.' : 'Configure DASHBOARD_API_URL, DASHBOARD_API_KEY e o ID do bot no arquivo de configuração do servidor.' }; },
        sections: [{ title: 'Conexão', fields: [ stat('status', 'Estado da integração'), stat('dashboardUrl', 'Domínio da Dashboard'), stat('importacao', 'Última importação de produtos'), area('instructions', 'Orientações', { readonly: true, maxLength: 500 }) ] }],
      }],
    },

    /* ════════════════════════ Atendimento e IA ════════════════════════ */
    {
      id: 'atendimento',
      label: 'Atendimento e IA',
      description: 'Tickets e assistente de IA.',
      icon: 'headset',
      modules: [
        {
          id: 'tickets',
          label: 'Tickets',
          description: 'Aparência e texto do painel de suporte.',
          icon: 'life-buoy',
          sections: [
            {
              title: 'Mensagem do painel',
              fields: [
                toggle('tickets.config.modoContent', 'Mostrar texto do painel', { db: 'tickets' }),
                area('tickets.config.textContent', 'Texto do painel', { db: 'tickets', maxLength: 1800 }),
              ],
            },
            {
              title: 'Aparência',
              fields: [
                text('tickets.aparencia.title', 'Título', { db: 'tickets', maxLength: 256 }),
                area('tickets.aparencia.description', 'Descrição', { db: 'tickets', maxLength: 1800 }),
                color('tickets.aparencia.color', 'Cor', { db: 'tickets' }),
                url('tickets.aparencia.banner', 'Banner (URL)', { db: 'tickets' }),
              ],
            },
          ],
        },
        {
          id: 'ia',
          label: 'Assistente de IA (canal)',
          description: 'Responde dúvidas dos clientes em um canal do servidor, com Groq ou ChatGPT (texto, imagens e áudios). A IA dos tickets (Vera) fica em Sistema Ticket.',
          icon: 'sparkles',
          sensitive: true,
          sections: [
            {
              fields: [
                toggle('status', 'Assistente ativo', { db: 'iaConfig' }),
                channel('canal', 'Canal do assistente', { db: 'iaConfig' }),
                select('provedor', 'IA em uso', [{ value: 'groq', label: 'Groq (Llama + Whisper)' }, { value: 'openai', label: 'ChatGPT (OpenAI)' }], { db: 'iaConfig', default: 'groq', help: 'As duas leem texto, imagens, áudios e arquivos de texto. Se a escolhida não tiver chave, o bot usa a que tiver.' }),
                area('systemPrompt', 'Instruções do assistente (parte 1)', { db: 'iaConfig', maxLength: 4000, help: 'Como a IA deve se comportar e o que pode responder. Se precisar de mais espaço, continue nas partes 2 a 5 (até 20.000 caracteres no total).' }),
                area('systemPrompt2', 'Instruções do assistente (parte 2)', { db: 'iaConfig', maxLength: 4000, help: 'Continuação da parte 1 (opcional).' }),
                area('systemPrompt3', 'Instruções do assistente (parte 3)', { db: 'iaConfig', maxLength: 4000, help: 'Continuação (opcional).' }),
                area('systemPrompt4', 'Instruções do assistente (parte 4)', { db: 'iaConfig', maxLength: 4000, help: 'Continuação (opcional).' }),
                area('systemPrompt5', 'Instruções do assistente (parte 5)', { db: 'iaConfig', maxLength: 4000, help: 'Continuação (opcional).' }),
              ],
            },
            {
              title: 'Chaves de API',
              fields: [
                secret('groq_key', 'Chave Groq', { db: 'iaConfig' }),
                secret('chatgpt_key', 'Chave ChatGPT (OpenAI)', { db: 'iaConfig', help: 'Começa com sk-. Deixe vazio para manter a atual.' }),
              ],
            },
            {
              title: 'Modelos (avançado, opcional)',
              fields: [
                text('modelo_groq', 'Texto - Groq', { db: 'iaConfig', maxLength: 100, help: 'Vazio = padrão (openai/gpt-oss-120b).' }),
                text('modelo_visao_groq', 'Imagens - Groq', { db: 'iaConfig', maxLength: 100, help: 'Vazio = padrão (qwen/qwen3.8-27b).' }),
                text('modelo_audio_groq', 'Áudio - Groq', { db: 'iaConfig', maxLength: 100, help: 'Vazio = padrão (whisper-large-v3-turbo).' }),
                text('modelo_openai', 'Texto - ChatGPT', { db: 'iaConfig', maxLength: 100, help: 'Vazio = padrão (gpt-4o-mini).' }),
                text('modelo_visao_openai', 'Imagens - ChatGPT', { db: 'iaConfig', maxLength: 100, help: 'Vazio = padrão (gpt-4o-mini).' }),
                text('modelo_audio_openai', 'Áudio - ChatGPT', { db: 'iaConfig', maxLength: 100, help: 'Vazio = padrão (whisper-1).' }),
              ],
            },
          ],
        },
      ],
    },
  ];
};
