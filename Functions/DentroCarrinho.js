
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, AttachmentBuilder,InteractionType, ButtonStyle } = require("discord.js")
const { eAuto, eAutoBotao } = require("./EmojiAuto");
const { produtos, carrinhos, pagamentos, configuracao, gamepassJogos } = require("../DataBaseJson")
const { QuickDB } = require("../Lib/quickdb-shim");
const { isInfinito, estoqueDisponivel, estoqueLabel, retirarItens } = require("./EstoqueInfinito");
const mercadopago = require("mercadopago");
const db = new QuickDB();
const fs = require("fs");
const https = require("https");
const axios = require("axios")
const { EmojisHelper } = require("../DataBaseJson");
const { validateBankNameWithAI } = require("./ImapMonitor");

const Emojis = EmojisHelper;

// Retorna o emoji se valido, ou o fallback, ou null
function safeEmoji(name, fallback) {
    const e = EmojisHelper.get(name);
    if (e && e.trim().length > 0) return e;
    return (fallback && fallback.trim().length > 0) ? fallback : null;
}

// So chama .setEmoji() se o emoji for valido
function applyEmoji(btn, name, fallback) {
    const e = safeEmoji(name, fallback);
    if (e) btn.setEmoji(e); else btn.setEmoji(eAutoBotao(btn));
    return btn;
}



// ── Layout personalizado pela Dashboard (Lib/LayoutVenda.js) ──────────────────────────────────────────────
// Se nao houver layout ativo (ou der qualquer erro) devolvem null e o carrinho segue com o visual de sempre.
const brlCarrinho = (n) => `R$ ${Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function numeroPedidoCurto(c) {
    const base = String(c?.threadid || c?.channelid || c?.threadId || c?.id || '0').replace(/\D/g, '');
    const n = Number(base.slice(-6) || 0);
    return String((n % 90000) + 10000);
}

function precoUnitarioCarrinho(c) {
    if (!c || !c.infos) return 0;
    if (c.infos.tipo === 'jogo') return Number(c.infos.preco || 0);
    const campo = (produtos.get(`${c.infos.produto}.Campos`) || []).find((x) => x.Nome === c.infos.campo);
    return Number(campo ? campo.valor : 0);
}

function totalCarrinhoAtual(c) {
    if (!c || !c.infos) return 0;
    const qtd = Number(c.quantidadeselecionada) || 1;
    let total = precoUnitarioCarrinho(c) * qtd;
    if (c.infos.tipo !== 'jogo' && c.cupomadicionado !== undefined) {
        const cp = (produtos.get(`${c.infos.produto}.Cupom`) || []).find((x) => x.Nome === c.cupomadicionado);
        if (cp) total = total * (1 - Number(cp.desconto || 0) / 100);
    }
    return Number(total || 0);
}

function passosCheckout(etapa = 'carrinho') {
    if (etapa === 'pagamento') return '~~1~~ Carrinho · **2 Pagamento** · 3 Pronto';
    if (etapa === 'pronto') return '~~1~~ Carrinho · ~~2~~ Pagamento · **3 Pronto**';
    return '**1 Carrinho** · 2 Pagamento · 3 Pronto';
}

// Valores do carrinho (produto normal ou jogo), ja com cupom quando houver.
function valoresCarrinho(c) {
    const qtd = Number(c.quantidadeselecionada) || 1;
    if (c.infos.tipo === 'jogo') {
        const t = Number(c.infos.preco) * qtd;
        return { produto: String(c.infos.nome || ''), campo: '', qtd, total: t, final: t, cupom: '', estoque: 'Disponivel' };
    }
    const campo = (produtos.get(`${c.infos.produto}.Campos`) || []).find((x) => x.Nome === c.infos.campo);
    const total = Number(campo ? campo.valor : 0) * qtd;
    let final = total, cupom = '';
    if (c.cupomadicionado !== undefined) {
        const cp = (produtos.get(`${c.infos.produto}.Cupom`) || []).find((x) => x.Nome === c.cupomadicionado);
        if (cp) { final = total * (1 - cp.desconto / 100); cupom = String(c.cupomadicionado); }
    }
    return { produto: String(c.infos.produto), campo: String(c.infos.campo), qtd, total, final, cupom, estoque: campo ? String(estoqueLabel(campo)) : '' };
}

function dataBR() {
    const a = new Date();
    return `${a.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} ${a.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false })}`;
}

function layoutCarrinhoRevisao(ggg, thread, { infoTexto, descProduto, temDescricao, bannerProduto, iconeProduto, botoes }) {
    try {
        const L = require('../Lib/LayoutVenda');
        if (!L.ativo('carrinho_revisao')) return null;
        const v = valoresCarrinho(ggg);
        return L.renderizar('carrinho_revisao', {
            vars: {
                usuario: ggg.user?.username || 'Cliente', produto: v.produto, campo: v.campo, descricao: temDescricao ? descProduto : '',
                quantidade: v.qtd, valor: brlCarrinho(v.final), valor_original: brlCarrinho(v.total), cupom: v.cupom, estoque: v.estoque,
                carrinho: `${v.qtd}x ${v.produto} - ${v.campo}`, info: infoTexto,
                servidor: thread.guild?.name || thread.channel?.guild?.name || '', data: dataBR()
            },
            banner: bannerProduto || '', icone: iconeProduto || '', buttons: typeof botoes === 'function' ? botoes() : botoes
        });
    } catch (e) { console.error('[Layout] carrinho (revisao) usando o visual padrao:', e.message); return null; }
}

function layoutCarrinhoPagamento(interaction, botoesBuilders) {
    try {
        const L = require('../Lib/LayoutVenda');
        if (!L.ativo('carrinho_pagamento')) return null;
        const c = carrinhos.get(interaction.channel.id);
        if (!c || !c.infos) return null;
        const v = valoresCarrinho(c);
        const conhecidos = new Set(['pagarpix', 'pagarcrypto', 'voltarcarrinho']);
        const botoes = {};
        for (const b of botoesBuilders) {
            const j = typeof b.toJSON === 'function' ? b.toJSON() : b;
            botoes[conhecidos.has(j.custom_id) ? j.custom_id : 'pagarsaldo'] = j;
        }
        return L.renderizar('carrinho_pagamento', {
            vars: {
                usuario: c.user?.username || 'Cliente', produto: v.produto, campo: v.campo, quantidade: v.qtd, valor: brlCarrinho(v.final),
                carrinho_resumo: `${v.qtd}x ${v.produto}${v.campo ? ` - ${v.campo}` : ''} | ${brlCarrinho(v.final)}`,
                servidor: interaction.guild?.name || '', data: dataBR()
            },
            banner: '', icone: '', buttons: botoes
        });
    } catch (e) { console.error('[Layout] carrinho (pagamento) usando o visual padrao:', e.message); return null; }
}

// A mensagem do carrinho/formas de pagamento e Components V2: o Discord NAO aceita `content` ao editar uma mensagem V2
// (erro 50035 MESSAGE_CANNOT_USE_LEGACY_FIELDS_WITH_COMPONENTS_V2) e a flag V2 nao pode ser removida.
// Por isso o "Gerando seu pagamento..." vai numa mensagem nova (comum) e a antiga e apagada; o resto do fluxo edita a nova.
async function substituirMensagemCarrinho(interaction, options) {
    const antiga = interaction.message;
    const nova = await interaction.channel.send(options);
    if (antiga) antiga.delete().catch(() => {});
    return nova;
}

// Envia/edita a mensagem de pagamento em Components V2 (mesmo padrao do pagamento manual).
// Se a mensagem atual ja e V2, edita no lugar; se for uma mensagem comum, nao da para virar V2 editando:
// manda uma nova e apaga a antiga. Devolve a mensagem V2 para os proximos edits.
async function enviarV2Carrinho(interaction, payloadV2) {
    const antiga = interaction.message;
    const jaEhV2 = !!antiga?.flags?.has?.(32768);
    if (jaEhV2) {
        try { return await antiga.edit(payloadV2); } catch (e) { if (erroUploadLimitado(e)) throw e; /* cai para mensagem nova */ }
    }
    const nova = await interaction.channel.send(payloadV2);
    if (antiga) antiga.delete().catch(() => {});
    return nova;
}

// Mensagens de pagamento usam content + botoes comuns (sem embed/Components V2).
function pagamentoEmbedParaContent(embed) {
    const data = embed?.data || {};
    const linhas = [];
    if (data.author?.name) linhas.push(`🛒 | **${data.author.name}**`);
    if (data.title) linhas.push(`${Emojis.get('pix_stamp_emoji') || '💠'} | **${data.title}**`);
    if (data.description) linhas.push(String(data.description));
    for (const field of (data.fields || [])) {
        const nome = String(field.name || '').replace(/\s+/g, ' ').trim();
        const valor = String(field.value || '').trim();
        if (nome && valor) linhas.push(`${nome} | ${valor}`);
    }
    if (data.footer?.text) linhas.push(`-# ${data.footer.text}`);
    return linhas.filter(Boolean).join('\n');
}


async function gerarQRCodeSeguro(pixCode) {
    try {
        const { qrGenerator } = require('../Lib/QRCodeLib');
        const qr = new qrGenerator({ imagePath: './Lib/aaaaa.png' });
        const qrcode = await qr.generate(pixCode);
        const buffer = Buffer.from(qrcode.response, "base64");
        return new AttachmentBuilder(buffer, { name: "payment.png" });
    } catch (error) {
        console.log('[QR CODE] Servidor limitado ou erro ao gerar imagem, usando apenas codigo copia e cola');
        return null;
    }
}

// Servidor com upload de arquivos limitado pelo Discord (erro 400001): reenvia sem o QR Code,
// mantendo somente o Pix copia e cola em texto.
function erroUploadLimitado(err) {
    return !!err && (err.code === 400001 || /file uploads has been limited/i.test(String(err.message || '')));
}

async function enviarPagamentoComFallbackQR(alvo, opcoes, pixCode, metodo = 'edit') {
    try {
        return await alvo[metodo](opcoes);
    } catch (err) {
        if (!opcoes || !opcoes.files || !erroUploadLimitado(err)) throw err;
        console.log('[QR CODE] Upload de arquivos limitado neste servidor, enviando somente o Pix copia e cola.');
        const { files, ...resto } = opcoes;
        if (pixCode && !String(resto.content || '').includes(pixCode)) {
            resto.content = `${resto.content || ''}\n\n**Pix copia e cola:**\n\`\`\`${pixCode}\`\`\``;
        }
        return await alvo[metodo](resto);
    }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// CONTAINER DE PAGAMENTO PIX (Components V2) - visual UNICO para todas as formas de pagamento do carrinho
// (Mercado Pago, Efi Bank, MisticPay, EvoPay, KavroPay, GoatPay, Imap e Open Wallet).
// Para mudar o visual de todas de uma vez, mexa so em montarContainerPix().
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const _fmtBRL = (n) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function linhasValorPix(valor) {
    return `${Emojis.get('dinheiro') || '💰'} **Valor da Compra**\n\`R$ ${_fmtBRL(valor)}\``;
}

// Tela "Gerando seu pagamento Pix..." ja em V2 (assim o resultado final edita a mesma mensagem, sem piscar).
async function iniciarPagamentoV2(interaction) {
    const { res } = require('../res');
    const carrinho = carrinhos.get(interaction.channel.id);
    const pedido = numeroPedidoCurto(carrinho || { id: interaction.channel.id });
    const total = totalCarrinhoAtual(carrinho || { infos: { tipo: 'jogo', preco: 0 }, quantidadeselecionada: 1 });
    return enviarV2Carrinho(interaction,
        res.main(
            { type: 10, content: `**FLUX CHECKOUT**
${passosCheckout('pagamento')}
Preparando seu PIX
Pedido \`${pedido}\`` },
            { type: 14 },
            { type: 10, content: `**Total do pedido**
# ${brlCarrinho(total)}` },
            { type: 14 },
            { type: 10, content: `${Emojis.get('loading') || ''} Estamos conectando ao provedor de pagamento. Isso normalmente leva poucos segundos.` },
            { type: 14 },
            { type: 10, content: `-# Pagamento seguro pela Flux
-# Entrega automatica
-# Nao feche esta tela` }
        ).with({ components: [] })
    );
}

function montarContainerPix({ interaction, valorLinhas, expiraEm, pixCode, rows, attachment, comQR, extraLinhas }) {
    const { res } = require('../res');
    const minutos = Math.max(1, Math.round((expiraEm - Math.floor(Date.now() / 1000)) / 60));
    const carrinho = carrinhos.get(interaction.channel.id);
    const pedido = numeroPedidoCurto(carrinho || { id: interaction.channel.id });
    return res.main(
        { type: 10, content: `**FLUX CHECKOUT**
${passosCheckout('pagamento')}
PIX criado · aguardando pagamento
Pedido \`${pedido}\`` },
        { type: 14 },
        { type: 10, content: valorLinhas },
        ...(extraLinhas ? [{ type: 10, content: extraLinhas }] : []),
        { type: 10, content: `**Status:** Aguardando pagamento
**Expira em:** ${minutos} minuto(s)` },
        { type: 14 },
        ...(comQR ? [
            { type: 12, items: [{ media: { url: 'attachment://payment.png' }, spoiler: false }] },
            { type: 14 },
        ] : []),
        ...(!comQR ? [
            { type: 10, content: `**Pix copia e cola**
\`\`\`${pixCode}\`\`\`` },
        ] : [
            { type: 10, content: `Aponte a camera do celular no QR acima — ou use **Copiar codigo PIX**.` },
        ]),
        { type: 10, content: `A entrega inicia automaticamente apos a confirmacao.` },
        { type: 14 },
        { type: 10, content: `-# Pagamento seguro pela Flux
-# Entrega automatica
-# Nao compartilhe o codigo com desconhecidos` }
    ).with({
        components: rows,
        allowedMentions: { parse: [] },
        ...(comQR ? { files: [attachment] } : {})
    });
}

// Envia o container. Se `tt` ja e uma mensagem V2, edita no lugar; se for mensagem comum (ex.: "aguarde..." do Imap),
// manda uma nova e apaga a antiga. Se o servidor limitar upload de arquivos (erro 400001), reenvia sem o QR Code.
async function enviarContainerPix(tt, interaction, { valor, valorLinhas, pixCode, attachment, rows, expiraEm, extraLinhas }) {
    const dados = {
        interaction, pixCode, rows, attachment, extraLinhas,
        valorLinhas: valorLinhas || linhasValorPix(valor),
        expiraEm: expiraEm || (Math.floor(Date.now() / 1000) + 600),
    };
    const ehV2 = !!tt?.flags?.has?.(32768);
    const enviar = async (payload) => {
        if (ehV2) return tt.edit(payload);
        const nova = await interaction.channel.send(payload);
        tt.delete().catch(() => {});
        return nova;
    };
    try {
        return await enviar(montarContainerPix({ ...dados, comQR: !!attachment }));
    } catch (err) {
        if (!attachment || !erroUploadLimitado(err)) throw err;
        console.log('[QR CODE] Upload de arquivos limitado neste servidor, enviando somente o Pix copia e cola (sem QR Code).');
        return await enviar(montarContainerPix({ ...dados, comQR: false }));
    }
}

// Erro de pagamento no mesmo estilo (V2). `mensagem` e mostrada ao cliente: nunca passe token/stack aqui.
async function mostrarErroPagamentoV2(tt, mensagem) {
    const { res } = require('../res');
    const texto = (typeof mensagem === 'string' && mensagem.trim())
        ? mensagem.trim().slice(0, 350)
        : 'Nao foi possivel criar o pagamento. Tente novamente em alguns instantes.';
    const rowErro = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setEmoji(eAuto("suporte")).setLabel('Falar com o suporte').setStyle(5).setURL('https://discord.gg/fluxpps'),
        applyEmoji(new ButtonBuilder().setCustomId("pagarpix").setLabel('Tentar novamente').setStyle(2), 'pix_stamp_emoji', ''),
        applyEmoji(new ButtonBuilder().setCustomId("voltarcarrinho").setLabel('Voltar').setStyle(2), '_back_emoji', '')
    );
    const payload = res.main(
        { type: 10, content: `## ${Emojis.get('negative') || '⚠️'} Nao foi possivel gerar o pagamento` },
        { type: 14 },
        { type: 10, content: texto },
        { type: 14 },
        { type: 10, content: `-# Se o problema continuar, acesse https://discord.gg/fluxpps e fale com a equipe.` }
    ).with({ components: [rowErro], allowedMentions: { parse: [] } });
    const ehV2 = !!tt?.flags?.has?.(32768);
    try {
        if (ehV2) return await tt.edit(payload);
        const nova = await tt.channel.send(payload);
        tt.delete().catch(() => {});
        return nova;
    } catch (e2) { console.error('[PAGAMENTO] Nao consegui mostrar a mensagem de erro:', e2 && e2.message); }
}

function crc16(data) {
    let crc = 0xFFFF;
    for (let i = 0; i < data.length; i++) {
        crc ^= data.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) {
            if ((crc & 0x8000) !== 0) crc = (crc << 1) ^ 0x1021;
            else crc <<= 1;
        }
    }
    return (crc & 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
}

async function DentroCarrinhoPix(interaction, client) {
    
    await interaction.deferUpdate();

    const Entrega24 = configuracao.get(`Emojis_carrinho`);
    let msg = ``;

    if (Entrega24 !== null) {
        Entrega24.sort((a, b) => {
            const numA = parseInt(a.name.replace('ea', ''), 10);
            const numB = parseInt(b.name.replace('ea', ''), 10);
            return numA - numB;
        });
        
        Entrega24.forEach(element => {
            msg += `<a:${element.name}:${element.id}>`;
        });
    }

    
    const { res: resLoad } = require('../res');
    await iniciarPagamentoV2(interaction).then(async tt => {

        const yy = await carrinhos.get(interaction.channel.id);
        let valor = 0;

        if (yy.infos.tipo === "jogo") {
            valor = yy.infos.preco * yy.quantidadeselecionada;
        } else {
            const hhhh = produtos.get(`${yy.infos.produto}.Campos`);
            const gggaaa = hhhh.find(campo22 => campo22.Nome === yy.infos.campo);

            if (yy.cupomadicionado !== undefined) {
                const valor2 = gggaaa.valor * yy.quantidadeselecionada;
                const hhhh2 = produtos.get(`${yy.infos.produto}.Cupom`);
                const gggaaaawdwadwa = hhhh2.find(campo22 => campo22.Nome === yy.cupomadicionado);
                valor = valor2 * (1 - gggaaaawdwadwa.desconto / 100);
            } else {
                valor = gggaaa.valor * yy.quantidadeselecionada;
            }
        }

        const aaaa = Number(valor).toFixed(2);


        // Expiracao do Pix (minimo aceito pelo MP = 30 min), independente do fuso do servidor
        const expiraEm = new Date(Date.now() + 30 * 60 * 1000);
        const novaDataFormatada = new Date(expiraEm.getTime() - 3 * 60 * 60 * 1000)
            .toISOString()
            .replace('Z', '-03:00');


        var payment_data = {
            transaction_amount: Number(aaaa),
            description: `Pagamento - ${interaction.user.username}`,
            date_of_expiration: `${novaDataFormatada}`,
            payment_method_id: 'pix',
            payer: {
                email: `${interaction.user.id}@discord-user.com`, 
                first_name: `Victor Andre`,
                last_name: `Ricardo Almeida`,
                identification: {
                    type: 'CPF',
                    number: '15084299872'
                },
                address: {
                    zip_code: '86063190',
                    street_name: 'Rua Jacomo Piccinin',
                    street_number: '971',
                    neighborhood: 'Pinheiros',
                    city: 'Londrina',
                    federal_unit: 'PR'
                }
            }
        };
        
        const mpAccessToken = configuracao.get('pagamentos.MpAPI');
        const tokenMpValido = typeof mpAccessToken === 'string' && mpAccessToken.trim().length > 0;
        if (tokenMpValido) mercadopago.configurations.setAccessToken(mpAccessToken.trim());
        


        
        
        let timeoutId = null;

        try {
            if (!tokenMpValido) {
                throw new Error('MP_TOKEN_VAZIO');
            }

            // Timeout criado so depois de validar o token e sempre limpo no finally
            // (antes ficava solto e gerava unhandledRejection mesmo quando o erro ja tinha sido tratado)
            const timeoutPromise = new Promise((_, reject) => {
                timeoutId = setTimeout(() => reject(new Error(`TIMEOUT_MP_FATAL: A requisicao excedeu 20 segundos.`)), 20000);
            });

            const data = await Promise.race([
                mercadopago.payment.create(payment_data),
                timeoutPromise
            ]);
            clearTimeout(timeoutId);
            
            

            const txid = data.body.id; 
            const pix_copia_cola = data.body.point_of_interaction.transaction_data.qr_code;
            
            
            const attachment = await gerarQRCodeSeguro(pix_copia_cola);


            

            const row3 = new ActionRowBuilder()
                .addComponents(
                    applyEmoji(
                        new ButtonBuilder()
                            .setCustomId("codigocopiaecola")
                            .setLabel('Copiar chave Pix')
                            .setStyle(2),
                        'codigocopia', ''
                    ),
                    new ButtonBuilder().setEmoji(eAuto("erro"))
                        .setCustomId("deletchannel")
                        .setLabel(`Cancelar`)
                        .setStyle(2)
                );

            carrinhos.set(`${interaction.channel.id}.pagamentos`, { id: txid, cp: pix_copia_cola, method: `pix` });
            pagamentos.set(`${interaction.channel.id}.pagamentos`, { id: txid, cp: pix_copia_cola, method: `pix`, data: Date.now() });

            
            await enviarContainerPix(tt, interaction, { valor, pixCode: pix_copia_cola, attachment, rows: [row3] });


            
            
            const valorFormatado = Number(valor).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            
            
            const mandanopvdocara = new EmbedBuilder()
                .setColor(`${configuracao.get(`Cores.Processamento`) == null ? `#fcba03` : configuracao.get(`Cores.Processamento`)}`)
                .setTitle(`Pedido solicitado`)
                .setFooter({ text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) })
                .setTimestamp()
                .setDescription(`${Emojis.get(`completedcart_emoji`)} Seu pedido foi criado e agora esta aguardando a confirmacao do pagamento`)
                .addFields(
                    { name: `Detalhes`, value: `\`${yy.quantidadeselecionada}x ${yy.infos.produto} - ${yy.infos.campo} | R$ ${valorFormatado}\`` },
                    { name: `ID do Pedido`, value: `\`${txid}\`` },
                    { name: `Forma de Pagamento`, value: `\`Pix - Mercado Pago\`` }
                );

            try {
                await interaction.user.send({ embeds: [mandanopvdocara] });
            } catch (error) {
                console.error(`[PIX MP] - ERRO ao enviar DM para ${interaction.user.id}:`, error);
            }

            
                     const dsfjmsdfjnsdfj = new EmbedBuilder()
                    .setColor(configuracao.get("Cores.Processamento") || "#fcba03")
                    .setAuthor({ name: `Pedido Solicitado` })
                    .setTitle("Pedido solicitado")
                    .setDescription(` ${Emojis.get(`completedcart_emoji`)} Usuario ${interaction.user} solicitou um pedido`)
                    .addFields(
                        { name: `Detalhes`, value: `\`${yy.quantidadeselecionada}x ${yy.infos.produto} - ${yy.infos.campo} | R$ ${valorFormatado}\`` }, 
                        { name: "**ID do Pedido**", value: `\`${txid}\`` },
                        { name: "**Forma de pagamento**", value: "Pix - Mercado Pago" }
                    )
                    .setFooter({ text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) })
                    .setTimestamp();

                try {
                    const logChannelId = configuracao.get(`ConfigChannels.logpedidos`);
                    
                    
                    const channela = await interaction.client.channels.fetch(logChannelId); 

                    if (channela) {
                         await channela.send({ embeds: [dsfjmsdfjnsdfj] }).then(yyyyy => {
                            carrinhos.set(`${interaction.channel.id}.replys`, { channelid: yyyyy.channel.id, idmsg: yyyyy.id });
                        });
                    } else {
                        console.error(`[PIX MP] - ERRO: Canal de logs (ID: ${logChannelId}) nao foi encontrado. Verifique o ID.`);
                    }
                    
                } catch (error) {
                    console.error("[PIX MP] - ERRO ao enviar log de pedido (Permissao ou API):", error);
                }
            


        } catch (error) {
             
            
            let errorMessage = 'A requisicao falhou ou expirou. Verifique o Access Token ou os Dados do Pagador.';

            // O SDK v1 do Mercado Pago lanca { message, status, cause: [{ code, description }] } (sem error.response)
            const dadosMp = error?.response?.data || error;
            const causaMp = Array.isArray(dadosMp?.cause)
                ? dadosMp.cause.map(c => c?.description || c?.code).filter(Boolean).join('; ')
                : '';
            const statusMp = error?.status || dadosMp?.status || error?.response?.status;

            if (error?.message === 'MP_TOKEN_VAZIO') {
                errorMessage = 'O Access Token do Mercado Pago nao esta configurado. Configure em Painel > Pagamentos > Mercado Pago.';
            } else if (String(error?.message || '').startsWith('TIMEOUT_MP_FATAL')) {
                errorMessage = 'O Mercado Pago demorou mais de 20 segundos para responder. Tente novamente em instantes.';
            } else if (statusMp === 401 || statusMp === 403) {
                errorMessage = `O Mercado Pago recusou o Access Token (status ${statusMp}). Confira se e o token de PRODUCAO e se esta completo.`;
            } else if (dadosMp?.message || causaMp) {
                errorMessage = `${dadosMp?.message || 'Erro de validacao'}${causaMp ? ` - ${causaMp}` : ''}${statusMp ? ` (status ${statusMp})` : ''}`;
            }

            console.error(`[PIX MP] - FALHA CRITICA: ${errorMessage}`);
            console.error("[PIX MP] - Dados do erro:", JSON.stringify(dadosMp, Object.getOwnPropertyNames(Object(dadosMp)), 2));
            
            const mensagemCliente = (error?.message === 'MP_TOKEN_VAZIO' || statusMp === 401 || statusMp === 403)
                ? 'Esta forma de pagamento esta temporariamente indisponivel. Fale com a equipe.'
                : String(error?.message || '').startsWith('TIMEOUT_MP_FATAL')
                    ? 'O Mercado Pago demorou para responder. Tente novamente em alguns instantes.'
                    : 'Nao foi possivel criar o pagamento. Tente novamente em alguns instantes.';
            await mostrarErroPagamentoV2(tt, mensagemCliente);
        } finally {
            if (timeoutId) clearTimeout(timeoutId);
        }


    });
}
async function DentroCarrinhoEfiBank(client, interaction) {
    const Entrega24 = configuracao.get(`Emojis_carrinho`)

    let msg = ``

    if (Entrega24 !== null) {
        Entrega24.sort((a, b) => {
            const numA = parseInt(a.name.replace('ea', ''), 10);
            const numB = parseInt(b.name.replace('ea', ''), 10);
            return numA - numB;
        });
    
        Entrega24.forEach(element => {
            msg += `<a:${element.name}:${element.id}>`
        });
    }

    await interaction.deferUpdate();
    const tt = await iniciarPagamentoV2(interaction);

    try {
        let certificado = fs.readFileSync(`./Lib/${configuracao.get("pagamentos.certificado")}.p12`);

        const httpsAgent = new https.Agent({
            pfx: certificado,
            passphrase: "",
        });

        var data = JSON.stringify({ grant_type: "client_credentials" });
        var data_credentials = configuracao.get(`pagamentos.secret_id`) + ":" + configuracao.get(`pagamentos.secret_token`);
        var auth = Buffer.from(data_credentials).toString("base64");


        var config = {
            method: "POST",
            url: "https://pix.api.efipay.com.br/oauth/token",
            headers: {
                Authorization: "Basic " + auth,
                "Content-Type": "application/json",
            },
            httpsAgent: httpsAgent,
            data: data,
        };

        let access_token = await axios(config).then(function (response) {
            return response.data.access_token
        }).catch(function (error) {
            console.log(`[EFI] Erro ao obter token: ${error}`)
        })
        if (!access_token) throw new Error('EFI_SEM_TOKEN');

        const yy = await carrinhos.get(interaction.channel.id)
        let valor = 0
        if (yy.infos.tipo === 'jogo') {
            valor = yy.infos.preco * (yy.quantidadeselecionada || 1);
        } else {
            const hhhh = produtos.get(`${yy.infos.produto}.Campos`)
            const gggaaa = hhhh.find(campo22 => campo22.Nome === yy.infos.campo)
            if (yy.cupomadicionado !== undefined) {
                const valor2 = gggaaa.valor * yy.quantidadeselecionada
                const hhhh2 = produtos.get(`${yy.infos.produto}.Cupom`)
                const gggaaaawdwadwa = hhhh2.find(campo22 => campo22.Nome === yy.cupomadicionado)
                valor = valor2 * (1 - gggaaaawdwadwa.desconto / 100);
            } else {
                valor = gggaaa.valor * yy.quantidadeselecionada
            }
        }



        var data = JSON.stringify({
            "calendario": {
                "expiracao": 10 * 60
            },
            "devedor": {
                "cpf": "12345678909",
                "nome": `${interaction.user.username}`,
            },
            "valor": {
                "original": `${valor.toFixed(2)}`,
            },
            "chave": `${configuracao.get(`pagamentos.chavepix`)}`,
            "solicitacaoPagador": "Cobranca dos servicos prestados."
        });

        var config = {
            method: "post",
            url: "https://pix.api.efipay.com.br/v2/cob",
            headers: {
                Authorization: `Bearer ${access_token}`,
                "Content-Type": "application/json"
            },
            httpsAgent: httpsAgent,
            data: data,
        };

        let response = await axios(config).then(function (response) {
            return response.data
        }).catch(function (error) {
            console.log('[EFI] Erro ao criar cobranca:', error && error.response ? error.response.data : error)
        })
        if (!response || !response.pixCopiaECola) throw new Error('EFI_SEM_PIX');

        
        const attachment = await gerarQRCodeSeguro(response.pixCopiaECola);

        const row3 = new ActionRowBuilder()
            .addComponents(
                applyEmoji(
                    new ButtonBuilder()
                        .setCustomId("codigocopiaecola")
                        .setLabel('Copiar chave Pix')
                        .setStyle(2),
                    'codigocopia', ''
                ),
                new ButtonBuilder().setEmoji(eAuto("erro"))
                    .setCustomId("deletchannel")
                    .setLabel(`Cancelar`)
                    .setStyle(2)
            )


        carrinhos.set(`${interaction.channel.id}.pagamentos`, { id: response.txid, cp: response.pixCopiaECola, method: `efibank` })
        pagamentos.set(`${interaction.channel.id}.pagamentos`, { id: response.txid, cp: response.pixCopiaECola, method: `efibank`, data: Date.now() })

        
        await enviarContainerPix(tt, interaction, { valor, pixCode: response.pixCopiaECola, attachment, rows: [row3] });

        interaction.channel.setName(`💳・${interaction.user.username}・${interaction.user.id}`).catch(() => {})

        const mandanopvdocara = new EmbedBuilder()
            .setColor(`${configuracao.get(`Cores.Processamento`) == null ? `#fcba03` : configuracao.get(`Cores.Processamento`)}`)
            .setTitle(`Pedido solicitado`)
            .setFooter(
                { text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) }
            )
            .setTimestamp()
            .setDescription(`Seu pedido foi criado e agora esta aguardando a confirmacao do pagamento`)
            .addFields(
                { name: `Detalhes`, value: `\`${yy.quantidadeselecionada}x ${yy.infos.produto} - ${yy.infos.campo} | R$ ${Number(valor).toLocaleString(`pt-BR`, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\`` },
                { name: `ID do Pedido`, value: `\`${response.txid}\`` },
                { name: `Forma de Pagamento`, value: `\`Pix - Efi Bank\`` }
            )

        try {
            await interaction.user.send({ embeds: [mandanopvdocara] })
        } catch (error) {

        }

        const dsfjmsdfjnsdfj = new EmbedBuilder()
            .setColor(`${configuracao.get(`Cores.Processamento`) == null ? `#fcba03` : configuracao.get(`Cores.Processamento`)}`)
            .setTitle(`Pedido solicitado`)
            .setDescription(`Usuario ${interaction.user} solicitou um pedido.`)
            .addFields(
                { name: `Detalhes`, value: `\`${yy.quantidadeselecionada}x ${yy.infos.produto} - ${yy.infos.campo} | R$ ${Number(valor).toLocaleString(`pt-BR`, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\`` },
                { name: `ID do Pedido`, value: `\`${response.txid}\`` },
                { name: `Forma de pagamento`, value: `\`Pix - Efi Bank\`` }
            )
            .setFooter({ text: `${interaction.guild.name}`, iconURL: interaction.guild.iconURL({ dynamic: true }) ? interaction.guild.iconURL({ dynamic: true }) : null })
            .setTimestamp()

        try {
            const channela = await client.channels.fetch(configuracao.get(`ConfigChannels.logpedidos`));
            await channela.send({ embeds: [dsfjmsdfjnsdfj] }).then(yyyyy => {
                carrinhos.set(`${interaction.channel.id}.replys`, { channelid: yyyyy.channel.id, idmsg: yyyyy.id })
            })
        } catch (error) {

        }
    } catch (error) {
        console.error('[EFI] Falha ao criar pagamento:', error && (error.stack || error.message || error));
        await mostrarErroPagamentoV2(tt, 'Esta forma de pagamento esta temporariamente indisponivel. Tente novamente em alguns instantes.');
    }
}

async function DentroCarrinhoMisticPay(interaction, client) {
    await interaction.deferUpdate();

    const { res: resLoadMP } = require('../res');
    await iniciarPagamentoV2(interaction).then(async tt => {

        try {
            const yy = await carrinhos.get(interaction.channel.id);
            let valor = 0;

            if (yy.infos.tipo === "jogo") {
                valor = yy.infos.preco * yy.quantidadeselecionada;
            } else {
                const hhhh = produtos.get(`${yy.infos.produto}.Campos`);
                const gggaaa = hhhh.find(campo22 => campo22.Nome === yy.infos.campo);

                if (yy.cupomadicionado !== undefined) {
                    const valor2 = gggaaa.valor * yy.quantidadeselecionada;
                    const hhhh2 = produtos.get(`${yy.infos.produto}.Cupom`);
                    const cupomData = hhhh2.find(c => c.Nome === yy.cupomadicionado);
                    valor = valor2 * (1 - cupomData.desconto / 100);
                } else {
                    valor = gggaaa.valor * yy.quantidadeselecionada;
                }
            }

            const aaaa = Number(valor).toFixed(2);
            
            const clientId = configuracao.get('pagamentos.mistclientid');
            const clientSecret = configuracao.get('pagamentos.misticsecret');

            
            const response = await axios.post('https://api.misticpay.com/api/transactions/create', {
                amount: Number(aaaa), 
                payerName: interaction.user.username, 
                payerDocument: '15084299872', 
                transactionId: `ID_${Date.now()}_${interaction.user.id}`, 
                description: `Pagamento Produto: ${yy.infos.produto}` 
            }, {
                headers: { 
                    'ci': clientId, 
                    'cs': clientSecret, 
                    'Content-Type': 'application/json' 
                }
            });

            
            const misticData = response.data.data; 
            
            const pix_copia_cola = misticData.copyPaste; 
            const txid = misticData.transactionId; 
            const qrCodeBase64 = misticData.qrCodeBase64; 

            if (!pix_copia_cola) throw new Error("A API nao retornou o campo 'copyPaste'.");

            
            let attachment = null;
            try {
                if (qrCodeBase64) {
                    const base64Data = qrCodeBase64.replace(/^data:image\/png;base64,/, "");
                    const buffer = Buffer.from(base64Data, "base64");
                    attachment = new AttachmentBuilder(buffer, { name: "payment.png" });
                }
            } catch (imgError) {
                console.log('[MISTIC PAY] Servidor limitado ou erro ao processar imagem, usando apenas codigo copia e cola');
            }

            

            

            const rowSucesso = new ActionRowBuilder().addComponents(
                applyEmoji(
                    new ButtonBuilder().setCustomId("codigocopiaecola").setLabel('Copiar chave Pix').setStyle(2),
                    'codigocopia', ''
                ),
                new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId("deletchannel").setLabel(`Cancelar`).setStyle(2)
            );

            
            carrinhos.set(`${interaction.channel.id}.pagamentos`, { id: txid, cp: pix_copia_cola, method: `misticpay` });
            pagamentos.set(`${interaction.channel.id}.pagamentos`, { id: txid, cp: pix_copia_cola, method: `misticpay`, data: Date.now() });

            
            await enviarContainerPix(tt, interaction, { valor, pixCode: pix_copia_cola, attachment, rows: [rowSucesso] });

        } catch (error) {
            console.error("[MISTIC PAY] Erro:", error.response?.data || error.message);
            
            await mostrarErroPagamentoV2(tt);
        }
    });
}
async function DentroCarrinhoEvoPay(interaction, client) {
    await interaction.deferUpdate();

    const EvoPay = require('./EvoPayAPI');
    const { res: resLoadEvo } = require('../res');
    await iniciarPagamentoV2(interaction).then(async tt => {

        try {
            const yy = await carrinhos.get(interaction.channel.id);
            let valor = 0;

            if (yy.infos.tipo === "jogo") {
                valor = yy.infos.preco * yy.quantidadeselecionada;
            } else {
                const hhhh = produtos.get(`${yy.infos.produto}.Campos`);
                const gggaaa = hhhh.find(campo22 => campo22.Nome === yy.infos.campo);

                if (yy.cupomadicionado !== undefined) {
                    const valor2 = gggaaa.valor * yy.quantidadeselecionada;
                    const hhhh2 = produtos.get(`${yy.infos.produto}.Cupom`);
                    const cupomData = hhhh2.find(c => c.Nome === yy.cupomadicionado);
                    valor = valor2 * (1 - cupomData.desconto / 100);
                } else {
                    valor = gggaaa.valor * yy.quantidadeselecionada;
                }
            }

            const aaaa = Number(valor).toFixed(2);

            // EvoPay: valor em reais decimais (nunca centavos). externalReference = referencia do nosso sistema.
            const cob = await EvoPay.criarCobranca({
                amount: Number(aaaa),
                payerName: interaction.user.username,
                externalReference: `CART_${interaction.channel.id}_${Date.now()}`
            });

            const pix_copia_cola = cob.qrCodeText;
            const txid = cob.id;

            if (!pix_copia_cola || !txid) throw new Error("A API nao retornou o codigo Pix (qrCodeText).");

            let attachment = null;
            try {
                const buffer = await EvoPay.qrBuffer(cob);
                if (buffer) attachment = new AttachmentBuilder(buffer, { name: "payment.png" });
            } catch (imgError) {
                console.log('[EVOPAY] Erro ao processar imagem, usando apenas codigo copia e cola');
            }



            const rowSucesso = new ActionRowBuilder().addComponents(
                applyEmoji(
                    new ButtonBuilder().setCustomId("codigocopiaecola").setLabel('Copiar chave Pix').setStyle(2),
                    'codigocopia', ''
                ),
                new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId("deletchannel").setLabel(`Cancelar`).setStyle(2)
            );

            carrinhos.set(`${interaction.channel.id}.pagamentos`, { id: txid, cp: pix_copia_cola, method: `evopay` });
            pagamentos.set(`${interaction.channel.id}.pagamentos`, { id: txid, cp: pix_copia_cola, method: `evopay`, data: Date.now() });

            await enviarContainerPix(tt, interaction, { valor, pixCode: pix_copia_cola, attachment, rows: [rowSucesso] });

        } catch (error) {
            const motivo = require('./EvoPayAPI').extractError(error);
            console.error("[EVOPAY] Erro:", motivo);

            await mostrarErroPagamentoV2(tt);
        }
    });
}
async function DentroCarrinhoKavroPay(interaction, client) {
    await interaction.deferUpdate();

    const KavroPay = require('./KavroPayAPI');
    const { res: resLoadKavro } = require('../res');
    await iniciarPagamentoV2(interaction).then(async tt => {

        try {
            const yy = await carrinhos.get(interaction.channel.id);
            let valor = 0;

            if (yy.infos.tipo === "jogo") {
                valor = yy.infos.preco * yy.quantidadeselecionada;
            } else {
                const hhhh = produtos.get(`${yy.infos.produto}.Campos`);
                const gggaaa = hhhh.find(campo22 => campo22.Nome === yy.infos.campo);

                if (yy.cupomadicionado !== undefined) {
                    const valor2 = gggaaa.valor * yy.quantidadeselecionada;
                    const hhhh2 = produtos.get(`${yy.infos.produto}.Cupom`);
                    const cupomData = hhhh2.find(c => c.Nome === yy.cupomadicionado);
                    valor = valor2 * (1 - cupomData.desconto / 100);
                } else {
                    valor = gggaaa.valor * yy.quantidadeselecionada;
                }
            }

            const aaaa = Number(valor).toFixed(2);

            // KavroPay: amount como string com 2 casas (feito dentro de criarCobranca). externalId = referencia do nosso sistema.
            const cob = await KavroPay.criarCobranca({
                amount: Number(aaaa),
                description: `Pedido ${interaction.channel.id} - ${interaction.user.username}`,
                externalId: `CART_${interaction.channel.id}_${Date.now()}`,
                expiresInMinutes: 10
            });

            const pix_copia_cola = cob.pix_copy_paste;
            const txid = cob.id;

            if (!pix_copia_cola || !txid) throw new Error("A API nao retornou o codigo Pix (pix_copy_paste).");

            let attachment = null;
            try {
                const buffer = await KavroPay.qrBuffer(cob);
                if (buffer) attachment = new AttachmentBuilder(buffer, { name: "payment.png" });
            } catch (imgError) {
                console.log('[KAVROPAY] Erro ao processar imagem, usando apenas codigo copia e cola');
            }



            const rowSucesso = new ActionRowBuilder().addComponents(
                applyEmoji(
                    new ButtonBuilder().setCustomId("codigocopiaecola").setLabel('Copiar chave Pix').setStyle(2),
                    'codigocopia', ''
                ),
                new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId("deletchannel").setLabel(`Cancelar`).setStyle(2)
            );

            carrinhos.set(`${interaction.channel.id}.pagamentos`, { id: txid, cp: pix_copia_cola, method: `kavropay` });
            pagamentos.set(`${interaction.channel.id}.pagamentos`, { id: txid, cp: pix_copia_cola, method: `kavropay`, data: Date.now() });

            await enviarContainerPix(tt, interaction, { valor, pixCode: pix_copia_cola, attachment, rows: [rowSucesso] });

        } catch (error) {
            const motivo = require('./KavroPayAPI').extractError(error);
            console.error("[KAVROPAY] Erro:", motivo);

            await mostrarErroPagamentoV2(tt);
        }
    });
}
async function DentroCarrinhoGoatPay(interaction, client) {
    await interaction.deferUpdate();

    const GoatPay = require('./GoatPayAPI');
    const { res: resLoadGoat } = require('../res');
    await iniciarPagamentoV2(interaction).then(async tt => {

        try {
            const yy = await carrinhos.get(interaction.channel.id);
            let valor = 0;

            if (yy.infos.tipo === "jogo") {
                valor = yy.infos.preco * yy.quantidadeselecionada;
            } else {
                const hhhh = produtos.get(`${yy.infos.produto}.Campos`);
                const gggaaa = hhhh.find(campo22 => campo22.Nome === yy.infos.campo);

                if (yy.cupomadicionado !== undefined) {
                    const valor2 = gggaaa.valor * yy.quantidadeselecionada;
                    const hhhh2 = produtos.get(`${yy.infos.produto}.Cupom`);
                    const cupomData = hhhh2.find(c => c.Nome === yy.cupomadicionado);
                    valor = valor2 * (1 - cupomData.desconto / 100);
                } else {
                    valor = gggaaa.valor * yy.quantidadeselecionada;
                }
            }

            const aaaa = Number(valor).toFixed(2);

            // GoatPay: amount em reais (number, minimo R$ 1,00). externalReference = referencia do nosso sistema.
            const cob = await GoatPay.criarCobranca({
                amount: Number(aaaa),
                description: `Pedido ${interaction.channel.id} - ${interaction.user.username}`,
                externalReference: `CART_${interaction.channel.id}_${Date.now()}`,
                expirationSeconds: 600
            });

            const pix_copia_cola = cob.copyPaste;
            const txid = cob.id;

            if (!pix_copia_cola || !txid) throw new Error("A API nao retornou o codigo Pix (copyPaste).");

            let attachment = null;
            try {
                const buffer = await GoatPay.qrBuffer(cob);
                if (buffer) attachment = new AttachmentBuilder(buffer, { name: "payment.png" });
            } catch (imgError) {
                console.log('[GOATPAY] Erro ao processar imagem, usando apenas codigo copia e cola');
            }



            const rowSucesso = new ActionRowBuilder().addComponents(
                applyEmoji(
                    new ButtonBuilder().setCustomId("codigocopiaecola").setLabel('Copiar chave Pix').setStyle(2),
                    'codigocopia', ''
                ),
                new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId("deletchannel").setLabel(`Cancelar`).setStyle(2)
            );

            carrinhos.set(`${interaction.channel.id}.pagamentos`, { id: txid, cp: pix_copia_cola, method: `goatpay` });
            pagamentos.set(`${interaction.channel.id}.pagamentos`, { id: txid, cp: pix_copia_cola, method: `goatpay`, data: Date.now() });

            await enviarContainerPix(tt, interaction, { valor, pixCode: pix_copia_cola, attachment, rows: [rowSucesso] });

        } catch (error) {
            const motivo = require('./GoatPayAPI').extractError(error);
            console.error("[GOATPAY] Erro:", motivo);

            await mostrarErroPagamentoV2(tt);
        }
    });
}
async function DentroCarrinhoOrynWallet(interaction, client) {
    await interaction.deferUpdate();

    const OrynWallet = require('../Lib/OrynWallet');
    await iniciarPagamentoV2(interaction).then(async tt => {

        try {
            const yy = await carrinhos.get(interaction.channel.id);
            let valor = 0;
            let produtoNome, variante;

            if (yy.infos.tipo === "jogo") {
                valor = yy.infos.preco * yy.quantidadeselecionada;
                produtoNome = yy.infos.nome; variante = "Roblox";
            } else {
                const hhhh = produtos.get(`${yy.infos.produto}.Campos`);
                const gggaaa = hhhh.find(campo22 => campo22.Nome === yy.infos.campo);
                if (yy.cupomadicionado !== undefined) {
                    const valor2 = gggaaa.valor * yy.quantidadeselecionada;
                    const hhhh2 = produtos.get(`${yy.infos.produto}.Cupom`);
                    const cupomData = hhhh2.find(c => c.Nome === yy.cupomadicionado);
                    valor = valor2 * (1 - cupomData.desconto / 100);
                } else {
                    valor = gggaaa.valor * yy.quantidadeselecionada;
                }
                produtoNome = yy.infos.produto; variante = yy.infos.campo;
            }

            // Centavos INTEIROS (nunca float). order_id = id do canal: o mesmo "Pedido #" que o cliente ve e que a venda usa.
            const baseCents = OrynWallet.reaisParaCentavos(valor);
            // Opcao da Open Wallet: o cliente paga a taxa (calculada pela Dashboard e somada ao valor do carrinho).
            // A venda registrada continua com o valor do produto.
            const calc = await OrynWallet.somarTaxaAoValor(baseCents, {
                orderId: interaction.channel.id, customerId: interaction.user.id, product: produtoNome, quantity: Number(yy.quantidadeselecionada) || 1,
            });
            if (!calc.ok) {
                const taxaErros = {
                    rate_limited: 'A Open Wallet recebeu muitas solicitacoes em pouco tempo. Aguarde cerca de um minuto e tente novamente.',
                    unauthorized: 'A autenticacao da Open Wallet falhou. Fale com o suporte.',
                    server_configuration: 'A integracao da Open Wallet esta temporariamente mal configurada. Fale com o suporte.',
                    timeout: 'A Open Wallet demorou para responder. Tente novamente em alguns instantes.',
                    network: 'Nao foi possivel conectar a Open Wallet. Tente novamente em alguns instantes.',
                    fee_unstable: 'Nao foi possivel calcular a taxa com seguranca. Tente novamente em alguns instantes.',
                    fee_configuration: 'A configuracao de taxas da Open Wallet precisa ser verificada pelo suporte.',
                    fee_unavailable: 'A taxa da Open Wallet ainda nao foi configurada. Fale com o suporte.',
                    sem_chave: 'A Open Wallet esta indisponivel no momento. Fale com o suporte.',
                    chave_invalida: 'A Open Wallet esta indisponivel no momento. Fale com o suporte.',
                };
                throw new Error(taxaErros[calc.error] || `Nao foi possivel calcular a taxa da Open Wallet (${calc.error}).`);
            }
            const amountCents = calc.totalCents;
            const fmtBRL = (c) => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const r = await OrynWallet.criarPix({
                orderId: interaction.channel.id,
                customerId: interaction.user.id,
                product: produtoNome,
                variant: variante,
                quantity: Number(yy.quantidadeselecionada) || 1,
                amountCents,
                guildId: interaction.guild.id,
            });
            if (!r.ok) {
                const m = {
                    wallet_not_ready: 'A Wallet deste bot esta bloqueada. Fale com o suporte.',
                    wallet_not_found: 'A Open Wallet deste bot nao foi encontrada. Fale com o suporte.',
                    limit_exceeded: 'Valor acima do limite permitido para esta conta de recebimento.',
                    gateway_unavailable: 'Servico de pagamento indisponivel no momento. Tente novamente em alguns instantes.',
                    amount_conflict: 'Este pedido ja possui um Pix com outro valor. Abra um novo carrinho.',
                    invalid_amount: 'Valor invalido (minimo R$ 0,50).',
                    sem_chave: 'A Open Wallet esta indisponivel no momento. Fale com o suporte.',
                    chave_invalida: 'A Open Wallet esta indisponivel no momento. Fale com o suporte.',
                    rate_limited: 'A Open Wallet recebeu muitas solicitacoes em pouco tempo. Aguarde cerca de um minuto e tente novamente.',
                    unauthorized: 'A autenticacao da Open Wallet falhou. Fale com o suporte.',
                    server_configuration: 'A integracao da Open Wallet esta temporariamente mal configurada. Fale com o suporte.',
                    timeout: 'A Open Wallet demorou para responder. Tente novamente em alguns instantes.',
                    network: 'Nao foi possivel conectar a Open Wallet. Tente novamente em alguns instantes.',
                }[r.error] || `Nao foi possivel gerar o Pix (${r.error}).`;
                throw new Error(m);
            }

            const pix_copia_cola = r.payment.copia_e_cola;
            const paymentId = r.payment.id;
            if (!pix_copia_cola || !paymentId) throw new Error("A API nao retornou o codigo Pix.");

            let attachment = null;
            try {
                const { qrGenerator } = require('../Lib/QRCodeLib');
                const qr = new qrGenerator({ imagePath: './Lib/aaaaa.png' });
                const generated = await qr.generate(String(pix_copia_cola));
                const buffer = Buffer.from(generated.response, 'base64');
                if (buffer.length) attachment = new AttachmentBuilder(buffer, { name: 'payment.png' });
            } catch (imgError) {
                console.warn('[WALLET] QR estilizado indisponivel; usando codigo Pix.', imgError.message);
            }

            const expiraEm = r.payment.expires_at ? Math.floor(Date.parse(r.payment.expires_at) / 1000) : Math.floor(Date.now() / 1000) + 600;
            const rowSucesso = new ActionRowBuilder().addComponents(
                applyEmoji(new ButtonBuilder().setCustomId("codigocopiaecola").setLabel('Copiar chave Pix').setStyle(2), 'codigocopia', ''),
                new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId("deletchannel").setLabel(`Cancelar`).setStyle(2)
            );

            carrinhos.set(`${interaction.channel.id}.pagamentos`, { id: paymentId, cp: pix_copia_cola, method: `orynwallet` });
            pagamentos.set(`${interaction.channel.id}.pagamentos`, { id: paymentId, cp: pix_copia_cola, method: `orynwallet`, data: Date.now() });

            const valorLinhas = calc.aplicada
                ? `${Emojis.get('dinheiro') || '💰'} **Valor da Compra**\n\`R$ ${fmtBRL(calc.baseCents)}\`\n\n🧾 **Taxa Open Wallet**\n\`R$ ${fmtBRL(calc.taxaCents)}\`\n\n💳 **Total a pagar**\n\`R$ ${fmtBRL(calc.totalCents)}\``
                : `${Emojis.get('dinheiro') || '💰'} **Valor da Compra**\n\`R$ ${fmtBRL(calc.totalCents)}\``;

            await enviarContainerPix(tt, interaction, { valorLinhas, pixCode: pix_copia_cola, attachment, rows: [rowSucesso], expiraEm });

        } catch (error) {
            console.error("[WALLET] Falha ao criar pagamento:", error && (error.stack || error.message || error));
            await mostrarErroPagamentoV2(tt, error && error.message);
        }
    });
}

async function DentroCarrinhoImap(interaction, client) {
    const customIdModal = `modal_imap_${interaction.user.id}`;
    const modal = new ModalBuilder()
        .setCustomId(customIdModal)
        .setTitle('Identificacao do Pagador')
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId('nome_completo')
                    .setLabel('NOME DO TITULAR (IGUAL AO BANCO)')
                    .setPlaceholder('Ex: Victor Andre Ricardo Almeida')
                    .setStyle(2).setRequired(true)
            )
        );

    await interaction.showModal(modal);

    const filter = (i) => i.customId === customIdModal && i.user.id === interaction.user.id;
    interaction.awaitModalSubmit({ filter, time: 90000 }).then(async (submitted) => {
        await submitted.deferUpdate();
        const nomePagador = submitted.fields.getTextInputValue(`nome_completo`).trim();

        const { res: resLoadAI } = require('../res');
        const tt = await substituirMensagemCarrinho(interaction, 
            { content: `${Emojis.get('loading') || '⏳'} | Verificando os dados informados...`, embeds: [], components: [], allowedMentions: { parse: [] } }
        );

        const nomeValido = await validateBankNameWithAI(nomePagador).catch(() => true);
        if (!nomeValido) {
            await tt.edit({
                content: `${Emojis.get('negative') || '⚠️'} | Confira o nome completo do titular, exatamente como aparece no banco, e tente novamente.`,
                components: [new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId('pagarpix').setLabel('Tentar novamente').setStyle(2),
                    new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId('deletchannel').setLabel('Cancelar').setStyle(2)
                )],
                allowedMentions: { parse: [] }
            });
            return;
        }

        const { res: resLoadPix } = require('../res');
        await tt.edit({ content: `${Emojis.get('loading') || '⏳'} | Estamos preparando seu pagamento Pix. Aguarde um instante...`, embeds: [], components: [], allowedMentions: { parse: [] } });

        try {
            const yy = await carrinhos.get(interaction.channel.id);
            const pixChave = configuracao.get('pagamentos.imap.chavepiximap');

            // ── FIX: valida se a chave PIX IMAP esta configurada ──────────────
            if (!pixChave || String(pixChave).trim() === '') {
                await tt.edit({
                    content: `${Emojis.get('negative') || '⚠️'} | Esta forma de pagamento está temporariamente indisponível. Acesse https://discord.gg/fluxpps e fale com a equipe.`,
                    components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setEmoji(eAuto("bloqueado")).setCustomId('deletchannel').setLabel('Fechar').setStyle(2))],
                    allowedMentions: { parse: [] }
                });
                return;
            }

            const pixChaveStr = String(pixChave).trim();
            let valor = 0;

            if (yy.infos.tipo === "jogo") {
                valor = yy.infos.preco * yy.quantidadeselecionada;
            } else {
                const hhhh = produtos.get(`${yy.infos.produto}.Campos`);
                const gggaaa = hhhh ? hhhh.find(c => c.Nome === yy.infos.campo) : null;
                if (!gggaaa) {
                    await tt.edit({
                        content: `${Emojis.get('negative') || '⚠️'} | Não foi possível carregar este pedido. Acesse https://discord.gg/fluxpps e fale com a equipe.`,
                        components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setEmoji(eAuto("bloqueado")).setCustomId('deletchannel').setLabel('Fechar').setStyle(2))],
                        allowedMentions: { parse: [] }
                    });
                    return;
                }
                if (yy.cupomadicionado !== undefined) {
                    const valor2 = gggaaa.valor * yy.quantidadeselecionada;
                    const hhhh2 = produtos.get(`${yy.infos.produto}.Cupom`);
                    const cupomObj = hhhh2 ? hhhh2.find(c => c.Nome === yy.cupomadicionado) : null;
                    valor = cupomObj ? valor2 * (1 - cupomObj.desconto / 100) : valor2;
                } else {
                    valor = gggaaa.valor * yy.quantidadeselecionada;
                }
            }
            const aaaa = Number(valor).toFixed(2);

            function crc16local(data) {
                let crc = 0xFFFF;
                for (let i = 0; i < data.length; i++) {
                    crc ^= data.charCodeAt(i) << 8;
                    for (let j = 0; j < 8; j++) { if ((crc & 0x8000) !== 0) crc = (crc << 1) ^ 0x1021; else crc <<= 1; }
                }
                return (crc & 0xFFFF).toString(16).toUpperCase().padStart(4, `0`);
            }

            const v = aaaa.toString();
            const n = "PIX IMAP";
            const p = ["000201", `26${(22+pixChaveStr.length).toString().padStart(2,`0`)}0014br.gov.bcb.pix01${pixChaveStr.length.toString().padStart(2,`0`)}${pixChaveStr}`, "52040000", "5303986", `54${v.length.toString().padStart(2,`0`)}${v}`, "5802BR", `59${n.length.toString().padStart(2,`0`)}${n}`, "6008BRASILIA", "62070503***"].join("");
            const pix_copia_cola = p + "6304" + crc16local(p + "6304");

            const attachment = await gerarQRCodeSeguro(pix_copia_cola);

            const txid = `IMAP_${Date.now()}_${Math.floor(Math.random()*9999)}`;
            await carrinhos.set(`${interaction.channel.id}.pagamentos`, { id: txid, cp: pix_copia_cola, method: `imap`, pagador: nomePagador, valor: aaaa });
            await pagamentos.set(`${interaction.channel.id}.pagamentos`, { id: txid, cp: pix_copia_cola, method: `imap`, data: Date.now(), pagador: nomePagador, valor: aaaa });

            const expiresAt = Math.floor(Date.now() / 1000) + 600;
            const rows = [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setEmoji(eAuto("copiar")).setCustomId('codigocopiaecola').setLabel('Copiar chave Pix').setStyle(2),
                    new ButtonBuilder().setEmoji(eAuto("erro")).setCustomId('deletchannel').setLabel('Cancelar').setStyle(2)
                ),
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setEmoji(eAuto("manual")).setCustomId('confirmarpagamentomanual').setLabel('Aprovar manualmente').setStyle(2),
                    new ButtonBuilder().setCustomId('imap_corrigir_nome').setLabel('Corrigir nome do pagador').setStyle(2)
                )
            ];
            await enviarContainerPix(tt, interaction, {
                valor, pixCode: pix_copia_cola, attachment, rows, expiraEm: expiresAt,
                extraLinhas: `${Emojis.get('information_emoji') || ''} **Pagador registrado**\n\`${nomePagador}\``
            });

            const valorFormatado = Number(valor).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            await interaction.user.send({ embeds: [{ color: 0xfcba03, title: `Pedido IMAP solicitado`, description: `Aguardando confirmacao do titular: **${nomePagador}**`, fields: [{ name: `Detalhes`, value: `\`${yy.quantidadeselecionada}x ${yy.infos.produto||`Roblox`} | R$ ${valorFormatado}\`` }, { name: `ID`, value: `\`${txid}\`` }] }] }).catch(()=>{});

            const logChannelId = configuracao.get('ConfigChannels.logpedidos');
            const logChannel = await interaction.client.channels.fetch(logChannelId).catch(()=>null);
            if (logChannel) {
                await logChannel.send({ embeds: [{ color: 0xfcba03, title: `Pedido IMAP Solicitado`, description: `Usuario ${interaction.user} solicitou PIX via IMAP`, fields: [{ name: `Detalhes`, value: `\`${yy.quantidadeselecionada}x | R$ ${valorFormatado}\`` }, { name: `Titular`, value: `\`${nomePagador}\`` }, { name: `ID`, value: `\`${txid}\`` }] }] }).then(yyyyy => { carrinhos.set(`${interaction.channel.id}.replys`, { channelid: yyyyy.channel.id, idmsg: yyyyy.id }); });
            }
        } catch (error) {
            console.error(`[IMAP]`, error);
            await tt.edit({
                content: `${Emojis.get('negative') || '⚠️'} | Ocorreu um erro da nossa parte ao criar o pagamento. Acesse https://discord.gg/fluxpps e fale com a equipe.`,
                components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setEmoji(eAuto("bloqueado")).setCustomId('deletchannel').setLabel('Fechar').setStyle(2))],
                allowedMentions: { parse: [] }
            });
        }
    }).catch(() => { console.log('[IMAP] Modal expirou.'); });
}

function DentroCarrinho2(interaction) {

    const yd = carrinhos.get(interaction.channel.id)

    if (!yd || !yd.infos) {
        return interaction.reply({ content: `${Emojis.get(`negative`) || ''} | Carrinho nao encontrado.`, ephemeral: true })
    }

    if (yd.infos.tipo !== `jogo`) {
        const hhhh = produtos.get(`${yd.infos.produto}.Campos`)
        const gggaaa = hhhh ? hhhh.find(campo22 => campo22.Nome === yd.infos.campo) : null

        if (gggaaa) {
            if (yd.quantidadeselecionada > gggaaa.condicao?.valormaximo) return interaction.reply({ content: `${Emojis.get(`negative`) || ''} | Voce nao pode comprar mais de \`${gggaaa.condicao.valormaximo}x ${yd.infos.produto} - ${yd.infos.campo}\``, ephemeral: true })
            if (yd.quantidadeselecionada < gggaaa.condicao?.valorminimo) return interaction.reply({ content: `${Emojis.get(`negative`) || ''} | Voce nao pode comprar menos de \`${gggaaa.condicao.valorminimo}x ${yd.infos.produto} - ${yd.infos.campo}\``, ephemeral: true })
        }
    }

    interaction.deferUpdate().catch(() => {});

    const total = totalCarrinhoAtual(yd);
    const pedido = numeroPedidoCurto(yd);

    const row3 = new ActionRowBuilder()
        .addComponents(
            applyEmoji(
                new ButtonBuilder()
                    .setCustomId('pagarpix')
                    .setLabel('Gerar PIX')
                    .setStyle(3),
                'pix_stamp_emoji', ''
            ),
            applyEmoji(
                new ButtonBuilder()
                    .setCustomId('deletchannel')
                    .setLabel('Cancelar')
                    .setStyle(4),
                'erro', ''
            )
        )

    try {
        const _btnSaldo = require('./SaldoSystem').botaoPagarSaldo(true);
        if (_btnSaldo) { _btnSaldo.setStyle(2); row3.components.splice(1, 0, _btnSaldo); }
    } catch (e) {}

    const { res: resDC2 } = require('../res');
    const payloadFormas = resDC2.main(
        { type: 10, content: `**FLUX CHECKOUT**
${passosCheckout('pagamento')}
Pedido \`${pedido}\`

**Total a pagar**
# ${brlCarrinho(total)}

Selecione como deseja continuar o pagamento.` },
        { type: 14 },
        { type: 10, content: `-# Pagamento seguro pela Flux
-# Entrega automatica` }
    ).with({ components: [row3] });

    const jaEhV2 = !!interaction.message.flags?.has?.(32768);
    (jaEhV2
        ? interaction.message.edit(payloadFormas)
        : interaction.channel.send(payloadFormas).then(nova => { interaction.message.delete().catch(() => {}); return nova; }))
        .catch(err => {
            console.error('[DentroCarrinho2] Erro ao editar mensagem:', err.stack || err.message || err);
            interaction.channel.send({ content: `${Emojis.get('negative')||''} Ocorreu um erro ao abrir as formas de pagamento. Tente novamente ou contate um administrador.` }).catch(() => {});
        });
}

async function DentroCarrinho1(thread, status) {

    let ggg
    if (status == 1) {
        ggg = carrinhos.get(thread.channel.id)
    } else {
        ggg = carrinhos.get(thread.id)
    }

    const { res: resDC1 } = require('../res');

    function montarMencao(user) {
        const cargoadm = configuracao.get(`ConfigRoles.cargoadm`);
        const cargosup = configuracao.get(`ConfigRoles.cargosup`);
        return [
            user ? `<@${user.id}>` : ``,
            cargoadm ? `<@&${cargoadm}>` : ``,
            cargosup ? `<@&${cargosup}>` : ``
        ].filter(Boolean).join(' ');
    }

    if (!ggg) {
        const expiredContent = resDC1.main(
            { type: 10, content: `## ${Emojis.get(`negative`) || ''} Carrinho Expirado` },
            { type: 10, content: `Seu carrinho foi fechado por inatividade. Abra um novo carrinho para continuar.` }
        );
        try {
            if (status == 1) { thread.message?.edit(expiredContent).catch(() => {}); }
            else { thread.send(expiredContent).catch(() => {}); }
        } catch (e) {}
        return;
    }

    const mentionRoles = montarMencao(ggg.user);
    const produtoNome = ggg.infos.tipo === 'jogo' ? String(ggg.infos.nome || 'Produto') : String(ggg.infos.produto || 'Produto');
    const campoNome = ggg.infos.tipo === 'jogo' ? '' : String(ggg.infos.campo || '');
    let qtd = Number(carrinhos.get(`${ggg.threadid}.quantidadeselecionada`) || ggg.quantidadeselecionada || 1);
    if (!qtd || qtd < 1) qtd = 1;
    await carrinhos.set(`${ggg.threadid}.quantidadeselecionada`, qtd);
    ggg.quantidadeselecionada = qtd;

    const precoUnit = precoUnitarioCarrinho(ggg);
    const total = totalCarrinhoAtual(ggg);
    const pedido = numeroPedidoCurto(ggg);
    const camposProduto = ggg.infos.tipo === 'jogo' ? [] : (produtos.get(`${ggg.infos.produto}.Campos`) || []);
    const podeAdicionar = camposProduto.length >= 2;
    const descontoAtivo = ggg.cupomadicionado !== undefined;

    let resumo = `**FLUX CHECKOUT**
${passosCheckout('carrinho')}
Pedido \`${pedido}\`

**${produtoNome}**`;
    if (campoNome) resumo += `
${campoNome}`;
    resumo += `
\`${qtd}x\` × ${brlCarrinho(precoUnit)} · Subtotal **${brlCarrinho(precoUnit * qtd)}**`;
    if (descontoAtivo) resumo += `
Cupom aplicado: \`${ggg.cupomadicionado}\``;
    resumo += `

**Total a pagar**
# ${brlCarrinho(total)}

-# Pagamento seguro pela Flux
-# Entrega automatica`;

    const row2 = new ActionRowBuilder();
    row2.addComponents(
        applyEmoji(
            new ButtonBuilder()
                .setCustomId("irparapagamento")
                .setLabel('Continuar para pagamento')
                .setStyle(3),
            '_confirm_emoji', ''
        ),
        applyEmoji(
            new ButtonBuilder()
                .setCustomId("editarquantidade")
                .setLabel('Alterar quantidade')
                .setStyle(2),
            '_lapis_emoji', ''
        )
    );

    if (podeAdicionar) {
        row2.addComponents(
            applyEmoji(
                new ButtonBuilder()
                    .setCustomId("adicionaritens")
                    .setLabel('Adicionar')
                    .setStyle(2),
                '_add_emoji', ''
            )
        );
    }

    const row3 = new ActionRowBuilder().addComponents(
        applyEmoji(
            new ButtonBuilder()
                .setCustomId("usarcupom")
                .setLabel('Cupom')
                .setStyle(2),
            'cupom', ''
        )
    );

    const containerContent = resDC1.main(
        ...(mentionRoles ? [{ type: 10, content: mentionRoles }, { type: 14 }] : []),
        { type: 10, content: resumo }
    ).with({ components: [row2, row3] });

    if (status == 1) {
        thread.deferUpdate?.().catch(() => {});
        thread.message.edit(containerContent).catch(() => {});
    } else {
        thread.send(containerContent).catch(() => {});
    }
}

module.exports = {
    DentroCarrinho1,
    DentroCarrinho2,
    DentroCarrinhoPix,
    DentroCarrinhoEfiBank,
    DentroCarrinhoMisticPay,
    DentroCarrinhoEvoPay,
    DentroCarrinhoKavroPay,
    DentroCarrinhoGoatPay,
    DentroCarrinhoOrynWallet,
    DentroCarrinhoImap
}
