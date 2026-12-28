const { AttachmentBuilder } = require('discord.js');

function escapeHtml(text) {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

async function fetchAllMessages(channel) {
    const collected = [];
    let lastId = null;
    while (true) {
        const opts = { limit: 100 };
        if (lastId) opts.before = lastId;
        const batch = await channel.messages.fetch(opts);
        if (!batch.size) break;
        collected.push(...batch.values());
        lastId = batch.last().id;
    }
    return collected.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
}


// Converte o texto (ja escapado) com markdown basico do Discord para HTML.
function formatarTexto(bruto, msg) {
    let t = escapeHtml(bruto || '');

    // emojis customizados <:nome:id> / <a:nome:id>
    t = t.replace(/&lt;(a?):([A-Za-z0-9_]+):(\d+)&gt;/g, (m, anim, nome, id) =>
        `<img class="emoji" src="https://cdn.discordapp.com/emojis/${id}.${anim ? 'gif' : 'png'}?size=32" alt=":${nome}:">`);

    // mencoes de usuario / cargo / canal
    t = t.replace(/&lt;@!?(\d+)&gt;/g, (m, id) => {
        const nome = msg?.guild?.members?.cache?.get(id)?.displayName || msg?.client?.users?.cache?.get(id)?.username;
        return `<span class="mention">@${escapeHtml(nome || id)}</span>`;
    });
    t = t.replace(/&lt;@&amp;(\d+)&gt;/g, (m, id) => {
        const nome = msg?.guild?.roles?.cache?.get(id)?.name;
        return `<span class="mention">@${escapeHtml(nome || 'cargo')}</span>`;
    });
    t = t.replace(/&lt;#(\d+)&gt;/g, (m, id) => {
        const nome = msg?.guild?.channels?.cache?.get(id)?.name;
        return `<span class="mention">#${escapeHtml(nome || 'canal')}</span>`;
    });
    // timestamps <t:123:f>
    t = t.replace(/&lt;t:(\d+)(?::[a-zA-Z])?&gt;/g, (m, ts) =>
        escapeHtml(new Date(Number(ts) * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })));

    const linhas = t.split('\n').map((linha) => {
        let l = linha;
        let classe = '';
        if (/^-# /.test(l)) { l = l.slice(3); classe = 'small'; }
        else if (/^#{1,3} /.test(l)) { l = l.replace(/^#{1,3} /, ''); classe = 'heading'; }
        else if (/^&gt; /.test(l)) { l = l.slice(5); classe = 'quote'; }
        l = l
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/__(.+?)__/g, '<u>$1</u>')
            .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>')
            .replace(/`([^`]+)`/g, '<code>$1</code>');
        return classe ? `<span class="${classe}">${l}</span>` : l;
    });
    return linhas.join('<br>');
}

// Extrai o texto de mensagens em Components V2 (container, secao, texto, galeria).
function extrairV2(componentes) {
    const textos = [];
    const imagens = [];
    const visitar = (c) => {
        if (!c) return;
        const j = typeof c.toJSON === 'function' ? c.toJSON() : c;
        if (!j || typeof j !== 'object') return;
        if (j.type === 10 && typeof j.content === 'string') textos.push(j.content);
        if (j.type === 11 && j.media?.url) imagens.push(j.media.url);
        if (j.type === 12) (j.items || []).forEach((i) => i?.media?.url && imagens.push(i.media.url));
        if (j.accessory) visitar(j.accessory);
        if (Array.isArray(j.components)) j.components.forEach(visitar);
    };
    Array.from(componentes || []).forEach(visitar);
    return { textos, imagens };
}

function renderEmbed(embed, msg) {
    const e = typeof embed.toJSON === 'function' ? embed.toJSON() : embed;
    const cor = typeof e.color === 'number' ? `#${e.color.toString(16).padStart(6, '0')}` : '#4f545c';
    const partes = [];
    if (e.author?.name) partes.push(`<div class="e-author">${escapeHtml(e.author.name)}</div>`);
    if (e.title) partes.push(`<div class="e-title">${formatarTexto(e.title, msg)}</div>`);
    if (e.description) partes.push(`<div class="e-desc">${formatarTexto(e.description, msg)}</div>`);
    for (const f of e.fields || []) {
        partes.push(`<div class="e-field"><div class="e-field-name">${formatarTexto(f.name, msg)}</div><div>${formatarTexto(f.value, msg)}</div></div>`);
    }
    if (e.image?.url) partes.push(`<img class="attach-img" src="${escapeHtml(e.image.url)}" alt="">`);
    if (e.footer?.text) partes.push(`<div class="e-footer">${escapeHtml(e.footer.text)}</div>`);
    const thumb = e.thumbnail?.url ? `<img class="e-thumb" src="${escapeHtml(e.thumbnail.url)}" alt="">` : '';
    return `<div class="embed" style="border-left-color:${cor}"><div class="embed-body">${partes.join('')}</div>${thumb}</div>`;
}

function renderMessage(msg) {
    const authorName = escapeHtml(msg.member?.displayName || msg.author.globalName || msg.author.username);
    const avatarUrl = escapeHtml(
        (msg.member?.displayAvatarURL?.({ extension: 'png', size: 128 })) ||
        msg.author.displayAvatarURL({ extension: 'png', size: 128 })
    );
    const v2 = extrairV2(msg.components);
    const temV2 = v2.textos.length > 0 || v2.imagens.length > 0;
    const temEmbed = (msg.embeds?.length || 0) > 0;
    const temAnexo = msg.attachments?.size > 0;
    const conteudoTexto = msg.content || '';
    const content = conteudoTexto
        ? formatarTexto(conteudoTexto, msg)
        : (temV2 || temEmbed || temAnexo ? '' : '[sem conteudo]');

    const blocoV2 = temV2
        ? `<div class="v2-card">${v2.textos.map((t) => `<div class="v2-text">${formatarTexto(t, msg)}</div>`).join('')}${v2.imagens.map((u) => `<img class="attach-img" src="${escapeHtml(u)}" alt="">`).join('')}</div>`
        : '';
    const blocoEmbeds = temEmbed ? (msg.embeds || []).map((e) => renderEmbed(e, msg)).join('') : '';
    const time = new Date(msg.createdTimestamp).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const botBadge = msg.author.bot ? '<span class="badge-bot">BOT</span>' : '';

    const attachments = [...msg.attachments.values()].map(a => {
        const isImage = a.contentType?.startsWith('image/') || /\.(png|jpg|jpeg|gif|webp)$/i.test(a.name || '');
        if (isImage) {
            return `<div class="attachment"><a href="${escapeHtml(a.url)}" target="_blank"><img class="attach-img" src="${escapeHtml(a.url)}" alt="${escapeHtml(a.name || 'imagem')}"></a></div>`;
        }
        return `<div class="attachment"><a href="${escapeHtml(a.url)}" target="_blank">📎 ${escapeHtml(a.name || 'arquivo')}</a></div>`;
    }).join('');


    return `
    <article class="message">
      <img class="avatar" src="${avatarUrl}" alt="" onerror="this.src='https://cdn.discordapp.com/embed/avatars/0.png'">
      <div class="body">
        <div class="head">
          <span class="author">${authorName}</span>
          ${botBadge}
          <span class="time">${time}</span>
        </div>
        ${content ? `<div class="content">${content}</div>` : ''}
        ${blocoV2}
        ${blocoEmbeds}
        ${attachments}
      </div>
    </article>`;
}

function buildHtml(channel, categoria, fechadoPor, messages, rotulo = 'Fechado por') {
    const body = messages.map(renderMessage).join('\n');
    const agora = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });

    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>Transcript — ${escapeHtml(channel.name)}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{background:#0f1115;color:#e8ecf1;font-family:Inter,'Segoe UI',Arial,sans-serif;padding:24px}
    .card{max-width:1100px;margin:0 auto;background:#181c23;border:1px solid #2a3140;border-radius:18px;overflow:hidden}
    .header{padding:28px 32px;border-bottom:1px solid #2a3140;background:#11151b}
    .header h1{font-size:20px;font-weight:700;margin-bottom:14px;color:#fff}
    .meta{color:#9aa4b2;line-height:2;font-size:14px}
    .meta span{color:#c9d1d9;font-weight:600}
    .messages{padding:20px 24px 28px}
    .message{display:flex;gap:14px;padding:14px 0;border-bottom:1px solid rgba(255,255,255,.05)}
    .message:last-child{border-bottom:0}
    .avatar{width:42px;height:42px;border-radius:50%;flex:0 0 auto;object-fit:cover}
    .head{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px}
    .author{font-weight:700;font-size:15px}
    .badge-bot{background:#5865f2;color:#fff;font-size:10px;padding:2px 6px;border-radius:4px;font-weight:700;text-transform:uppercase;letter-spacing:.5px}
    .time{color:#72767d;font-size:12px}
    .content{line-height:1.75;white-space:normal;word-break:break-word;color:#dcddde;font-size:14px}
    .attachment{margin-top:8px}
    .attach-img{max-width:400px;max-height:300px;border-radius:8px;display:block;margin-top:4px}
    .embed-note{color:#72767d;font-size:12px;font-style:italic;margin-top:4px}
    .emoji{width:20px;height:20px;vertical-align:-4px}
    .mention{background:rgba(88,101,242,.3);color:#c9cdfb;padding:0 3px;border-radius:4px}
    .content code,.v2-text code,.e-desc code,.e-field code{background:#0f1115;border:1px solid #2a3140;padding:1px 5px;border-radius:4px;font-size:13px}
    .heading{font-size:17px;font-weight:700;color:#fff}
    .small{font-size:12px;color:#8e9297}
    .quote{border-left:3px solid #4f545c;padding-left:8px;display:inline-block}
    .v2-card{margin-top:6px;max-width:520px;background:#11151b;border:1px solid #2a3140;border-left:4px solid #5865f2;border-radius:8px;padding:12px 14px}
    .v2-text{line-height:1.7;margin-bottom:8px;font-size:14px}
    .v2-text:last-child{margin-bottom:0}
    .embed{margin-top:6px;max-width:520px;display:flex;gap:12px;background:#11151b;border:1px solid #2a3140;border-left:4px solid #4f545c;border-radius:8px;padding:12px 14px}
    .embed-body{flex:1;min-width:0}
    .e-author{font-size:13px;font-weight:600;color:#c9d1d9;margin-bottom:4px}
    .e-title{font-weight:700;font-size:15px;color:#fff;margin-bottom:6px}
    .e-desc{line-height:1.7;font-size:14px;margin-bottom:8px}
    .e-field{margin-bottom:8px;font-size:14px;line-height:1.6}
    .e-field-name{font-weight:700;color:#fff}
    .e-footer{font-size:12px;color:#8e9297;margin-top:6px}
    .e-thumb{width:72px;height:72px;border-radius:8px;object-fit:cover;flex:0 0 auto}
    a{color:#7ab8ff;text-decoration:none}
    a:hover{text-decoration:underline}
    .footer{padding:16px 32px;border-top:1px solid #2a3140;background:#11151b;color:#72767d;font-size:12px;text-align:center}
  </style>
</head>
<body>
  <section class="card">
    <header class="header">
      <h1>📋 Transcript do Ticket</h1>
      <div class="meta">
        Servidor: <span>${escapeHtml(channel.guild?.name || '')}</span><br>
        Canal: <span>${escapeHtml(channel.name)}</span><br>
        Categoria: <span>${escapeHtml(categoria)}</span><br>
        ${escapeHtml(rotulo)}: <span>${escapeHtml(fechadoPor)}</span><br>
        Data: <span>${agora}</span><br>
        Total de mensagens: <span>${messages.length}</span>
      </div>
    </header>
    <main class="messages">
      ${body || '<p style="color:#72767d;padding:20px 0">Nenhuma mensagem encontrada.</p>'}
    </main>
    <div class="footer">Gerado automaticamente pelo sistema de tickets — ${agora}</div>
  </section>
</body>
</html>`;
}

// opts.rotulo: texto do "Fechado por/Gerado por" no HTML.
// opts.online: (opcional) gera tambem a versao ONLINE na Dashboard (valida por 30 min) e devolve `link` (ou null) e `dados`
//   (o transcript no formato da Dashboard, para guardar no historico). Campos: { kind, orderId?, title, buyer:{id,name},
//   closedBy:{id,name}, closedLabel?, reason?, item?, value? }. Nunca lanca erro e espera no maximo 20 s.
async function createHtmlTranscript(channel, categoria, fechadoPor, opts = {}) {
    const messages = await fetchAllMessages(channel);
    const html = buildHtml(channel, categoria, fechadoPor, messages, opts.rotulo || 'Fechado por');
    const safeName = `transcript_${channel.id}_${Date.now()}.html`;
    let online = { link: null, dados: null };
    if (opts.online && messages.length) {
        try {
            const { criarOnline } = require('../Lib/DashboardTranscript');
            online = await Promise.race([
                criarOnline(channel.client, channel.guild, messages, {
                    closedLabel: opts.rotulo || 'Fechado por',
                    ...opts.online,
                    channelId: channel.id,
                    channelName: channel.name,
                    category: opts.online.category || categoria,
                }),
                new Promise((resolve) => setTimeout(() => resolve({ link: null, dados: null }), 20_000)),
            ]);
        } catch (e) {
            console.error('[Transcript] versao online falhou:', e.message);
        }
    }
    return {
        attachment: new AttachmentBuilder(Buffer.from(html, 'utf8'), { name: safeName }),
        messageCount: messages.length,
        messages,
        link: online.link || null,
        dados: online.dados || null
    };
}

module.exports = { createHtmlTranscript };
