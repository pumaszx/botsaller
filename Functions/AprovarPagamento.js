const { EmbedBuilder, ActionRowBuilder, ButtonBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const {
    pedidos, carrinhos, produtos, configuracao, estatisticas, Emojis, configuracaorobux
} = require("../DataBaseJson");
const { enviarLogJogo } = require("./GamepassProdutos");
const { UpdateMessageProduto } = require("./SenderMessagesOrUpdates");
const { isInfinito, estoqueDisponivel, estoqueLabel, retirarItens } = require("./EstoqueInfinito");
const { CheckPosition } = require("./PosicoesFunction");
const { creditarComissaoAfiliado } = require("./Afiliados");
const { gerarReciboVenda } = require("./ReciboVenda");
const { enviarLogPublicoCompra } = require("./LogCompraPublico");
const { reportSale } = require("../Lib/DashboardSales");
const { notify: notifyEvento, eventId: idEvento } = require("../Lib/DashboardNotifications");
const { aplicarCargosDoCampo } = require("./CargosCompra");
const { res } = require("../res");
const MensagensBot = require("./MensagensBot");
const {
    CONFIG, LockManager, Limiter,
    markOrderDelivering, markOrderDelivered, markOrderFailed,
    recoverStuckOrders, isDelivered,
} = require("./PaymentsCore");

const orderLock = new LockManager();
const deliverLimiter = new Limiter(CONFIG.MAX_CONCURRENT_DELIVER);
let _ordersRecovered = false;

// ---- Controle de reentrega (anti-duplicidade) ----
// Antes: um pedido que falhava era reprocessado a cada 8s para sempre e, a cada tentativa, repetia log de venda,
// log publico de compra, comissao de afiliado e cargos. Agora: efeitos rodam UMA vez (flags no pedido),
// as tentativas tem espera crescente e, passando do limite, o pedido e parado e a staff e avisada.
const BACKOFF_BASE_MS = 8000;
const BACKOFF_MAX_MS = 10 * 60 * 1000;
const MAX_TENTATIVAS = 25;
const MAX_TENTATIVAS_SEM_CARRINHO = 3;
const STATUS_PARADO = 'delivery_failed';

const flagFeita = (id, nome) => pedidos.get(`${id}.${nome}`) === true;
const marcarFlag = (id, nome) => pedidos.set(`${id}.${nome}`, true);

async function falhaPedido(client, entrega, motivo, { limite = MAX_TENTATIVAS, extra = '' } = {}) {
    await markOrderFailed(pedidos, entrega.ID, motivo);
    const atual = pedidos.get(entrega.ID) || {};
    const tentativas = atual.deliverAttempts || 1;
    const parar = tentativas >= limite;
    try {
        notifyEvento({
            client, eventId: idEvento('delivery', 'failed', entrega.ID, tentativas),
            category: 'delivery', type: parar ? 'delivery.stopped' : 'delivery.failed', status: 'FAILED', priority: parar ? 'urgent' : 'high',
            title: parar ? 'Entrega parou — ação necessária' : 'Falha ao entregar pedido',
            message: `Pedido #${entrega.data?.id || entrega.ID}: ${String(motivo).slice(0, 200)}`,
            entityType: 'order', entityId: entrega.ID, metadata: { attempts: tentativas, stopped: parar },
        });
    } catch (e) {}
    if (parar) {
        await pedidos.set(`${entrega.ID}.deliverStatus`, STATUS_PARADO);
        try { await pedidos.delete(`${entrega.ID}.deliverNextAttempt`); } catch (e) {}
    } else {
        const espera = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * Math.pow(2, Math.min(tentativas, 10)));
        await pedidos.set(`${entrega.ID}.deliverNextAttempt`, Date.now() + espera);
    }
    if (parar) {
        try { require('./ErrorWebhook').reportar('Pedido parado (entrega)', `Pedido ${entrega.data?.id || entrega.ID} (ticket ${entrega.ID}) parou apos ${tentativas} tentativa(s): ${motivo}`); } catch (e) {}
    }
    if (tentativas === 1 || parar) {
        try {
            const logId = configuracao.get('ConfigChannels.systemlogs');
            const logCh = logId ? await client.channels.fetch(logId).catch(() => null) : null;
            if (logCh) {
                const aviso = parar
                    ? `Parei de tentar apos ${tentativas} tentativa(s); o pedido NAO sera mais reprocessado automaticamente. Resolva manualmente.`
                    : 'O pedido continuara tentando ser entregue com intervalo crescente; verifique o produto/estoque envolvido.';
                await logCh.send({
                    content: `${Emojis.get('warn_emoji') || ''} **Falha ao entregar pedido** \`#${entrega.data?.id || entrega.ID}\` no ticket <#${entrega.ID}>.\nMotivo: \`${String(motivo).slice(0, 300)}\`\n${aviso}${extra}`
                }).catch(() => {});
            }
        } catch (e) {}
    }
    return { ok: false, reason: motivo };
}

let copiarProdutosListenerRegistered = false;
// Variaveis do pedido para as mensagens personalizaveis (MensagensBot).
function varsDoPedido(client, yy, entrega, valor, jogo = false) {
    const guildReal = client.guilds.cache.get(yy.guild.id) || yy.guild;
    const produtoNome = jogo ? yy.infos.nome : yy.infos.produto;
    const campoNome = jogo ? "" : yy.infos.campo;
    return {
        ...MensagensBot.varsBase({ guild: guildReal, user: yy.user }),
        pedido: String(entrega.data.id),
        item: jogo ? `${yy.quantidadeselecionada}x ${produtoNome}` : `${yy.quantidadeselecionada}x ${produtoNome} - ${campoNome}`,
        quantidade: String(yy.quantidadeselecionada),
        produto: produtoNome,
        campo: campoNome,
        valor: Number(valor).toLocaleString(`pt-BR`, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    };
}

// Procura, nos componentes de uma mensagem Components V2, o bloco com os produtos entregues.
const ID_BLOCO_PRODUTOS = 7701;
const ROTULO_PRODUTOS = '**Segue abaixo seus produtos:**';
function extrairProdutosV2(componentes) {
    const visitar = (lista) => {
        if (!lista) return null;
        for (const c of Array.from(lista)) {
            const texto = typeof c?.content === 'string' ? c.content : null;
            if (texto !== null && (c.id === ID_BLOCO_PRODUTOS || texto.startsWith(ROTULO_PRODUTOS))) {
                const quebra = texto.indexOf('\n');
                return quebra >= 0 ? texto.slice(quebra + 1) : null;
            }
            const achado = visitar(c?.components);
            if (achado) return achado;
        }
        return null;
    };
    return visitar(componentes);
}

function registerCopiarProdutosListener(client) {
    if (copiarProdutosListenerRegistered) return;
    copiarProdutosListenerRegistered = true;
    client.on('interactionCreate', async interaction => {
        if (!interaction.isButton()) return;
        if (!interaction.customId.startsWith('copiarprodutos_')) return;
        try {
            const message = await interaction.channel.messages.fetch(interaction.message.id);
            // DMs antigas (embed) e novas (Components V2) sao suportadas.
            let produtosEntregues = null;
            const embed = message.embeds[0];
            if (embed) {
                const detalhesField = embed.fields.find(field => field.name === 'Segue abaixo seus produtos:');
                if (detalhesField) produtosEntregues = detalhesField.value;
                // Modo Embed (Paineis Publicos): o produto vem no fim da descricao, depois do rotulo
                else if (typeof embed.description === 'string' && embed.description.includes(ROTULO_PRODUTOS)) {
                    produtosEntregues = embed.description.slice(embed.description.indexOf(ROTULO_PRODUTOS) + ROTULO_PRODUTOS.length).replace(/^\n/, '');
                }
            }
            if (produtosEntregues === null) produtosEntregues = extrairProdutosV2(message.components);

            if (produtosEntregues) {
                await interaction.reply({ content: `${produtosEntregues}`, ephemeral: true });
            } else {
                await interaction.reply({
                    content: `**${Emojis.get(`checker`) || ''} | Seu produto nao foi encontrado na mensagem, verifique se nao foi enviado em um .txt.**`,
                    ephemeral: true
                });
            }
        } catch (error) {
            await interaction.reply({
                content: `**${Emojis.get(`negative`) || ''} | Houve um erro ao tentar copiar o produto.**`,
                ephemeral: true
            }).catch(() => {});
        }
    });
}

function gerarUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        const r = Math.random() * 16 | 0;
        const v = c === `x` ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

function tempo24(tempo) {
    const regex = /^(\d+)(S|M|H)$/i;
    const m = regex.exec(tempo);
    if (!m) return null;
    const q = parseInt(m[1], 10);
    const u = m[2].toUpperCase();
    if (u === 'S') return q * 1000;
    if (u === 'M') return q * 60 * 1000;
    if (u === 'H') return q * 60 * 60 * 1000;
    return null;
}

function calcularValor(carrinho) {
    if (carrinho.infos.tipo === 'jogo') {
        return carrinho.infos.preco * (carrinho.quantidadeselecionada || 1);
    }
    const campos = produtos.get(`${carrinho.infos.produto}.Campos`);
    const item = campos ? campos.find(c => c.Nome === carrinho.infos.campo) : null;
    if (!item) return 0;
    let valor = item.valor * carrinho.quantidadeselecionada;
    if (carrinho.cupomadicionado) {
        const cupons = produtos.get(`${carrinho.infos.produto}.Cupom`);
        const cupom = cupons ? cupons.find(c => c.Nome === carrinho.cupomadicionado) : null;
        if (cupom) valor = valor * (1 - cupom.desconto / 100);
    }
    return valor;
}

async function entregarUmPedido(client, entrega) {
    const pedidoRaw = pedidos.get(entrega.ID);
    if (!pedidoRaw) return { ok: true, reason: 'gone' };

    if (isDelivered(pedidoRaw)) {
        pedidos.delete(entrega.ID);
        return { ok: true, reason: 'already-delivered' };
    }

    if (pedidoRaw.deliverStatus === STATUS_PARADO) return { ok: false, reason: 'parado' };
    if (pedidoRaw.deliverNextAttempt && Date.now() < pedidoRaw.deliverNextAttempt) return { ok: false, reason: 'aguardando-nova-tentativa' };

    const lockKey = `order:${entrega.ID}`;
    if (!orderLock.tryAcquire(lockKey, 'deliver')) {
        return { ok: false, reason: 'locked' };
    }

    try {
        await markOrderDelivering(pedidos, entrega.ID, 'deliver');

        const carrinho = carrinhos.get(entrega.ID);
        if (!carrinho) {
            console.warn(`[EntregarPagamentos] carrinho ausente para ${entrega.ID} - sem como entregar`);
            return await falhaPedido(client, entrega, 'carrinho ausente em carrinhos.json', { limite: MAX_TENTATIVAS_SEM_CARRINHO });
        }

        if (!carrinho.infos || !carrinho.user || !carrinho.guild) {
            console.warn(`[EntregarPagamentos] carrinho invalido para ${entrega.ID} - campos faltando`);
            return await falhaPedido(client, entrega, 'carrinho sem infos/user/guild', { limite: MAX_TENTATIVAS_SEM_CARRINHO });
        }

        let autoentrega = false;
        if (carrinho.infos.tipo === 'jogo') {
            autoentrega = false;
        } else {
            const prod = produtos.get(carrinho.infos.produto);
            autoentrega = prod?.Config?.entrega === 'Sim';
        }

        const valor = calcularValor(carrinho);
        if (!valor || valor <= 0) {
            console.warn(`[EntregarPagamentos] valor zero para ${entrega.ID} - produto/campo nao encontrado`);
        }

        if (!flagFeita(entrega.ID, 'fxVenda')) {
            try {
                const jaExiste = estatisticas.fetchAll().some(e => e.data && e.data.id === entrega.ID);
                if (!jaExiste) {
                    await estatisticas.set(gerarUUID(), {
                        produto: carrinho.infos.tipo === "jogo" ? carrinho.infos.nome : carrinho.infos.produto,
                        campo: carrinho.infos.tipo === "jogo" ? "Roblox" : carrinho.infos.campo,
                        quantidade: Number(carrinho.quantidadeselecionada),
                        valor: Number(valor),
                        cupomaplicado: carrinho.cupomadicionado,
                        data: Date.now(),
                        guild: carrinho.guild.id,
                        userid: carrinho.user.id,
                        id: entrega.ID,
                        idpagamento: entrega.data?.id,
                    });
                }
            } catch (e) {}

            // Envia a venda para a Dashboard (fila em disco + reenvio; nunca atrapalha a entrega).
            // order_id = id do canal/carrinho (o mesmo "Pedido #" que o cliente vê). A Dashboard ignora repetidos.
            try {
                const ehJogo = carrinho.infos.tipo === "jogo";
                // Open Notifications: venda aprovada (id estável = anti-duplicidade). Sem dados pessoais do cliente.
                notifyEvento({
                    client,
                    eventId: idEvento('sale', entrega.ID),
                    category: 'sales', type: 'sale.approved', status: 'PAID', priority: 'normal',
                    title: `Venda aprovada · R$ ${Number(valor).toFixed(2).replace('.', ',')}`,
                    message: `${ehJogo ? carrinho.infos.nome : carrinho.infos.produto} · ${ehJogo ? 'Roblox' : carrinho.infos.campo} × ${Number(carrinho.quantidadeselecionada) || 1}`,
                    entityType: 'order', entityId: entrega.ID,
                    at: entrega.data?.paidAt,
                    metadata: { amount_cents: Math.round(Number(valor) * 100), quantity: Number(carrinho.quantidadeselecionada) || 1, method: entrega.data?.method || null, payment_id: entrega.data?.id != null ? String(entrega.data.id) : null },
                });
                reportSale({
                    client,
                    orderId: entrega.ID,
                    customerId: carrinho.user.id,
                    product: ehJogo ? carrinho.infos.nome : carrinho.infos.produto,
                    variant: ehJogo ? "Roblox" : carrinho.infos.campo,
                    value: Number(valor),
                    quantity: Number(carrinho.quantidadeselecionada) || 1,
                    paidAt: entrega.data?.paidAt,
                    metadata: {
                        payment_id: entrega.data?.id != null ? String(entrega.data.id) : null,
                        method: entrega.data?.method || null,
                        bank: entrega.data?.bank || null,
                        coupon: carrinho.cupomadicionado || null,
                        guild_id: carrinho.guild.id,
                        kind: ehJogo ? "game" : "product",
                    },
                });
            } catch (e) {}

            try {
                await creditarComissaoAfiliado(client, carrinho.user.id, Number(valor), carrinho.guild.id).catch(() => {});
            } catch (e) {}

            CheckPosition(client);
            await marcarFlag(entrega.ID, 'fxVenda');
        }

        if (!flagFeita(entrega.ID, 'fxLogAprovada')) {
            try {
                const logCanalId = configuracaorobux.get("canais.aprovadas");
                if (logCanalId) {
                    const ch = await client.channels.fetch(logCanalId).catch(() => null);
                    if (ch) {
                        const nomeProduto = carrinho.infos.tipo === "jogo" ? carrinho.infos.nome : carrinho.infos.produto;
                        const itemLabel = `${carrinho.quantidadeselecionada || 1}x ${nomeProduto}${carrinho.infos.campo ? ` - ${carrinho.infos.campo}` : ``}`;
                        const bannerURL = carrinho.infos.tipo !== "jogo"
                            ? produtos.get(`${carrinho.infos.produto}.Config.banner`)
                            : null;
                        const comprador = await client.users.fetch(carrinho.user.id).catch(() => null);

                        let anexoRecibo = null;
                        try {
                            anexoRecibo = await gerarReciboVenda({
                                username: comprador?.username || `Cliente`,
                                avatarURL: comprador?.displayAvatarURL?.({ extension: `png`, size: 128 }),
                                itemLabel,
                                subtotal: Number(valor),
                                valorPago: Number(valor),
                                bannerURL,
                            });
                        } catch (e) {}

                        if (anexoRecibo) {
                            // Log em Componentes V2 (galeria de midia com o recibo gerado).
                            const msgOptions = res.main(
                                { type: 12, items: [{ media: { url: `attachment://recibo-venda.png` }, spoiler: false }] },
                                { type: 14 },
                                { type: 10, content: `-# Pedido #${entrega.data?.id} • Flux Applications` }
                            ).with({ files: [anexoRecibo] });
                            await ch.send(msgOptions).catch(() => {});
                        } else {
                            // Fallback em Componentes V2 caso o canvas nao esteja disponivel no ambiente.
                            const fallbackOptions = res.main(
                                { type: 10, content: `## ${Emojis.get(`checker`) || ``} Venda Aprovada` },
                                { type: 14 },
                                { type: 10, content: `${Emojis.get(`user`) || ``} **Cliente:** <@${carrinho.user.id}> (\`${carrinho.user.id}\`)\n${Emojis.get(`caixagrande`) || ``} **Produto:** \`${nomeProduto}\`\n${Emojis.get(`dinheiro`) || ``} **Valor:** \`R$ ${Number(valor).toLocaleString(`pt-BR`, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\`\n**Pedido:** \`#${entrega.data?.id}\`` },
                                { type: 14 },
                                { type: 10, content: `-# Flux Applications - Sincronizacao` }
                            );
                            await ch.send(fallbackOptions).catch(() => {});
                        }
                    }
                }
            } catch (e) {}
            await marcarFlag(entrega.ID, 'fxLogAprovada');
        }

        let deliveryResult;
        if (autoentrega === true) {
            deliveryResult = await entregaAutomatica(client, entrega, carrinho, valor);
        } else {
            deliveryResult = await entregaManual(client, entrega, carrinho, valor);
        }

        if (!deliveryResult || deliveryResult.ok !== true) {
            const motivo = (deliveryResult && deliveryResult.reason) || 'motivo desconhecido (a funcao de entrega retornou sem confirmar sucesso)';
            console.error(`[EntregarPagamentos] PEDIDO NAO ENTREGUE (${entrega.ID} / #${entrega.data?.id}): ${motivo}`);
            return await falhaPedido(client, entrega, motivo);
        }

        try {
            notifyEvento({
                client, eventId: idEvento('delivery', 'done', entrega.ID),
                category: 'delivery', type: 'delivery.completed', status: 'DELIVERED', priority: 'normal',
                title: 'Produto entregue', message: `Pedido #${entrega.data?.id || entrega.ID} entregue ao cliente.`,
                entityType: 'order', entityId: entrega.ID,
            });
        } catch (e) {}
        await markOrderDelivered(pedidos, entrega.ID);
        pedidos.delete(entrega.ID);
        return { ok: true };

    } catch (error) {
        console.error(`[EntregarPagamentos] erro ${entrega.ID}:`, error);
        await markOrderFailed(pedidos, entrega.ID, error.message).catch(() => {});
        return { ok: false, reason: 'error' };
    } finally {
        orderLock.release(lockKey);
    }
}

async function entregaAutomatica(client, entrega, yy, valor) {
    const hhhh = produtos.get(`${yy.infos.produto}.Campos`);
    const gggaaa = hhhh ? hhhh.find(c => c.Nome === yy.infos.campo) : null;

    if (!gggaaa) {
        console.error(`[EntregarPagamentos] entregaAutomatica: campo "${yy.infos.campo}" nao encontrado no produto "${yy.infos.produto}" (pedido ${entrega.ID}). Nada foi entregue.`);
        return { ok: false, reason: `campo "${yy.infos.campo}" nao encontrado no produto "${yy.infos.produto}"` };
    }

    // IDEMPOTENTE: os itens retirados ficam gravados no pedido. Se a entrega falhar depois (DM/ticket) e for tentada de novo,
    // reaproveita os MESMOS itens em vez de retirar do estoque outra vez (antes: estoque descontado em dobro a cada tentativa).
    let removedProducts = pedidos.get(`${entrega.ID}.itensRetirados`);
    if (!Array.isArray(removedProducts) || removedProducts.length === 0) {
        if (estoqueDisponivel(gggaaa) < yy.quantidadeselecionada) {
            console.error(`[EntregarPagamentos] entregaAutomatica: estoque insuficiente em "${yy.infos.produto} - ${yy.infos.campo}" (pedido ${entrega.ID}). Nada foi entregue.`);
            return { ok: false, reason: `estoque insuficiente em "${yy.infos.produto} - ${yy.infos.campo}"` };
        }
        removedProducts = retirarItens(gggaaa, yy.quantidadeselecionada);
        await produtos.set(`${yy.infos.produto}.Campos`, hhhh);
        await pedidos.set(`${entrega.ID}.itensRetirados`, removedProducts);
        UpdateMessageProduto(client, yy.infos.produto);
        try {
            if (!isInfinito(gggaaa)) {
                const restante = estoqueDisponivel(gggaaa);
                const limite = Number(process.env.NOTIFY_STOCK_LOW) || 3; // padrão: 3 unidades (ajuste pela env NOTIFY_STOCK_LOW)
                if (restante <= limite) {
                    const dia = new Date().toISOString().slice(0, 10);
                    notifyEvento({
                        client, eventId: idEvento('stock', restante === 0 ? 'out' : 'low', yy.infos.produto, yy.infos.campo, dia),
                        category: 'stock', type: restante === 0 ? 'stock.out' : 'stock.low', status: restante === 0 ? 'OUT' : 'LOW',
                        priority: restante === 0 ? 'urgent' : 'high',
                        title: restante === 0 ? 'Estoque esgotado' : 'Estoque baixo',
                        message: `${yy.infos.produto} · ${yy.infos.campo}: ${restante} restante(s).`,
                        entityType: 'product', entityId: `${yy.infos.produto}:${yy.infos.campo}`.slice(0, 128), metadata: { remaining: restante },
                    });
                }
            }
        } catch (e) {}
    }

    const fileContent = removedProducts.join(`\n`);

    // Variaveis das mensagens personalizaveis (/panel > Personalizar > Mensagens do Bot)
    const varsPedido = varsDoPedido(client, yy, entrega, valor, false);

    const row4 = new ActionRowBuilder().addComponents(
        (() => { const b = new ButtonBuilder().setCustomId(`foraestoquealarme_${yy.infos.produto}_${yy.infos.campo}_1`).setLabel('Avisar atualizacoes de estoque').setStyle(2); const e = Emojis.get('_notify_emoji'); if (e) b.setEmoji(e); return b; })()
    );
    const row5 = new ActionRowBuilder().addComponents(
        (() => { const b = new ButtonBuilder().setCustomId(`copiarprodutos_${entrega.data.id}`).setLabel('Copiar produto entregue').setStyle(2); const e = Emojis.get('_mail_emoji'); if (e) b.setEmoji(e); return b; })()
    );

    const prod = produtos.get(yy.infos.produto);
    const row6 = new ActionRowBuilder();
    if (prod && prod.mensagens && prod.mensagens[0]) {
        const { guildid, channelid, mesageid } = prod.mensagens[0];
        row6.addComponents(new ButtonBuilder().setEmoji(eAuto("comprar"))
            .setURL(`https://discord.com/channels/${guildid}/${channelid}/${mesageid}`)
            .setLabel(`Comprar novamente`).setStyle(5));
    }

    if (!flagFeita(entrega.ID, 'fxLogPublico')) {
        try {
            const eventChannel = await client.channels.fetch(configuracao.get(`ConfigChannels.eventbuy`)).catch(() => null);
            if (eventChannel && prod && prod.mensagens && prod.mensagens[0]) {
                const comprador = await client.users.fetch(yy.user.id).catch(() => null);
                await enviarLogPublicoCompra(eventChannel, {
                    userId: yy.user.id,
                    produto: yy.infos.produto,
                    campo: yy.infos.campo,
                    quantidade: yy.quantidadeselecionada,
                    valor,
                    guild: yy.guild,
                    bannerURL: prod?.Config?.banner,
                    produtoImagemURL: prod?.Config?.thumbnail || prod?.Config?.icon || prod?.Config?.imagem || prod?.Config?.banner,
                    compradorUsername: comprador?.username,
                    compradorNome: comprador?.globalName || comprador?.username,
                    compradorAvatarURL: comprador?.displayAvatarURL?.({ extension: `png`, size: 128 }),
                    compraLink: `https://discord.com/channels/${prod.mensagens[0].guildid}/${prod.mensagens[0].channelid}/${prod.mensagens[0].mesageid}`,
                });
            }
        } catch (e) {}
        await marcarFlag(entrega.ID, 'fxLogPublico');
    }

    // Cargos do campo (dar / remover / temporario). Falhas aparecem no console e no canal de logs (antes eram engolidas).
    if (!flagFeita(entrega.ID, 'fxCargos')) {
        await aplicarCargosDoCampo(client, { guildId: yy.guild.id, userId: yy.user.id, campo: gggaaa, pedido: entrega.data?.id || entrega.ID });
        await marcarFlag(entrega.ID, 'fxCargos');
    }

    const member = await client.users.fetch(yy.user.id);
    // Discord rejeita ActionRow vazia (erro 50035) e isso derrubava a DM caindo no fallback do ticket
    const dmRows = [row4, row5, row6].filter(r => r.components && r.components.length > 0);
    // Nome do .txt vira attachment://nome no Components V2: espaco/# no nome (ex.: "Aprovado Manualmente") invalida a URL e derrubava a DM
    const nomeTxt = `${String(entrega.data.id).replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'entrega'}.txt`;
    // Produto inline so quando cabe com folga; senao vai em .txt (limite de texto do Components V2)
    const usarAnexo = yy.quantidadeselecionada > 5 || fileContent.length > 1500;
    // A DM so e enviada UMA vez: se ja foi (tentativa anterior que falhou depois), nao envia de novo.
    let dmFeita = flagFeita(entrega.ID, 'entregaDmOk');
    let dmErr = null;
    if (!dmFeita) {
        let sent = null;
        try {
            const extrasDM = usarAnexo
                ? [{ type: 10, content: `**Seu produto foi anexado abaixo:**` }, { type: 13, file: { url: `attachment://${nomeTxt}` } }]
                : [{ type: 10, id: ID_BLOCO_PRODUTOS, content: `${ROTULO_PRODUTOS}\n${fileContent}` }];
            sent = await member.send(MensagensBot.montar('entrega_dm', varsPedido, {
                extras: extrasDM,
                rows: dmRows.map(r => r.toJSON()),
                files: usarAnexo ? [{ name: nomeTxt, attachment: Buffer.from(fileContent, 'utf-8') }] : []
            }));
        } catch (e) {
            dmErr = e;
            const tent = pedidos.get(`${entrega.ID}.deliverAttempts`) || 1;
            console.error(`[EntregarPagamentos] DM falhou para ${yy.user.id} (pedido ${entrega.data?.id}): codigo=${e?.code} msg=${e?.message}`);
            if (tent <= 1 && e?.stack) console.error(e.stack);
            // Sem codigo = erro ao MONTAR a mensagem (validacao do discord.js), nao a DM fechada: tenta uma mensagem simples.
            if (e?.code === undefined) {
                try {
                    const textoSimples = `**Pedido #${entrega.data.id}** - ${yy.quantidadeselecionada}x ${yy.infos.produto} - ${yy.infos.campo}\n${ROTULO_PRODUTOS}\n${fileContent}`;
                    sent = await member.send(usarAnexo || textoSimples.length > 1900
                        ? { content: `**Pedido #${entrega.data.id}** - seu produto foi anexado abaixo:`, files: [{ name: nomeTxt, attachment: Buffer.from(fileContent, 'utf-8') }] }
                        : { content: textoSimples });
                    dmErr = null;
                } catch (e2) {
                    dmErr = e2;
                    console.error(`[EntregarPagamentos] DM simples tambem falhou (pedido ${entrega.data?.id}): codigo=${e2?.code} msg=${e2?.message}`);
                }
            }
        }
        if (sent && !dmErr) {
            dmFeita = true;
            await marcarFlag(entrega.ID, 'entregaDmOk');
            try { await postarNoTicket(client, entrega.ID, sent, '\u001a', varsPedido); } catch (e) {}
            setTimeout(async () => {
                try {
                    const dd = configuracao.get(`ConfigChannels.feedback`);
                    if (dd && MensagensBot.ativa('feedback_dm')) {
                        const rowFeedback = MensagensBot.linhaBotaoLink('feedback_dm', `https://discord.com/channels/${yy.guild.id}/${dd}`, varsPedido);
                        await member.send(MensagensBot.montar('feedback_dm', varsPedido, { rows: rowFeedback ? [rowFeedback] : [] })).catch(() => {});
                    }
                } catch (e) {}
            }, 60000);
        }
    }

    if (!dmFeita) {
        const threadChannel = await client.channels.fetch(entrega.ID).catch(() => null);
        if (!threadChannel) {
            console.error(`[EntregarPagamentos] entregaAutomatica: DM falhou (${dmErr?.message}) e canal do ticket ${entrega.ID} nao foi encontrado. Estoque ja foi retirado mas o produto nao foi enviado a ninguem (pedido ${entrega.data?.id}).`);
            return { ok: false, reason: `DM falhou e canal do ticket nao encontrado (estoque ja retirado, verifique manualmente o pedido #${entrega.data?.id})` };
        }
        const msgs = await threadChannel.messages.fetch({ limit: 100 }).catch(() => null);
        if (msgs) await threadChannel.bulkDelete(msgs).catch(() => {});

        let extrasFb;
        let filesFb = [];
        if (usarAnexo) {
            extrasFb = [{ type: 10, content: `**Seu produto foi anexado abaixo:**` }, { type: 13, file: { url: `attachment://${nomeTxt}` } }];
            filesFb = [{ name: nomeTxt, attachment: Buffer.from(fileContent, `utf-8`) }];
        } else {
            const Entrega = configuracao.get(`Emojis_EntregAbaixo`);
            let msg2 = ``;
            if (Array.isArray(Entrega)) {
                Entrega.sort((a, b) => parseInt(a.name.replace('eb', ''), 10) - parseInt(b.name.replace('eb', ''), 10));
                Entrega.forEach(el => { msg2 += `<:${el.name}:${el.id}>`; });
            }
            extrasFb = [{ type: 10, content: `${msg2 || ROTULO_PRODUTOS}\n${fileContent}` }];
        }
        // Mensagem personalizavel em /panel > Personalizar > Mensagens do Bot (Components V2); se falhar a montagem, texto simples.
        let enviouNoTicket = await threadChannel.send(MensagensBot.montar('entrega_fallback', varsPedido, { extras: extrasFb, files: filesFb })).then(() => true).catch(() => false);
        if (!enviouNoTicket) {
            const textoTicket = `**Pedido #${entrega.data.id}** <@${yy.user.id}>\n${ROTULO_PRODUTOS}\n${fileContent}`;
            enviouNoTicket = await threadChannel.send(usarAnexo || textoTicket.length > 1900
                ? { content: `**Pedido #${entrega.data.id}** <@${yy.user.id}> - produto anexado:`, files: [{ name: nomeTxt, attachment: Buffer.from(fileContent, 'utf-8') }] }
                : { content: textoTicket }).then(() => true).catch(() => false);
        }
        if (!enviouNoTicket) {
            // DM fechada E o ticket recusou a mensagem: NAO conta como entregue. O pedido volta para a fila com os mesmos itens (itensRetirados).
            return { ok: false, reason: `DM falhou e o ticket nao aceitou a mensagem (pedido #${entrega.data?.id}); itens guardados para nova tentativa` };
        }
        threadChannel.setName(`\u001a\u001a${yy.user.username}\u001a${yy.user.id}`).catch(() => {});
        setTimeout(() => threadChannel.delete().catch(() => {}), 120000);
    }

    try {
        const lk = carrinhos.get(`${entrega.ID}.replys`);
        if (lk) {
            const channela = await client.channels.fetch(lk.channelid).catch(() => null);
            const yuyu = channela ? await channela.messages.fetch(lk.idmsg).catch(() => null) : null;
            if (yuyu) {
                const row3 = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setEmoji(eAuto("caixa")).setCustomId(`editestoque_${yy.infos.produto}_${yy.infos.campo}`).setLabel('Editar estoque').setStyle(2)
                );
                await yuyu.reply({
                    files: [{ name: `${entrega.data.id}.txt`, attachment: Buffer.from(fileContent, `utf-8`) }],
                    embeds: [new EmbedBuilder()
                        .setColor(configuracao.get(`Cores.Sucesso`) || `#7464fc`)
                        .setAuthor({ name: `Pedido #${entrega.data.id}` })
                        .setDescription(`Usuario <@!${yy.user.id}> teve seu pedido entregue.`)
                        .addFields({ name: `**Detalhes**`, value: `\`${yy.quantidadeselecionada}x ${yy.infos.produto} - ${yy.infos.campo} | R$ ${Number(valor).toLocaleString(`pt-BR`, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\`` })
                        .setFooter({ text: yy.guild.name, iconURL: yy.guild.iconURL })
                        .setTimestamp()],
                    components: [row3]
                }).catch(() => {});
            }
        }
    } catch (e) {}

    return { ok: true };
}

async function postarNoTicket(client, entregaId, sentMsg, prefix, varsPedido = {}) {
    const threadChannel = await client.channels.fetch(entregaId).catch(() => null);
    if (!threadChannel) return;
    const msgs = await threadChannel.messages.fetch({ limit: 100 }).catch(() => null);
    if (msgs) await threadChannel.bulkDelete(msgs).catch(() => {});
    const timeStamp = Date.now() + 120000;
    // Mensagem personalizavel em /panel > Personalizar > Mensagens do Bot (Components V2)
    const varsAviso = { ...varsPedido, exclusao: `<t:${Math.ceil(timeStamp / 1000)}:R>` };
    const rowLink = MensagensBot.linhaBotaoLink('entrega_aviso_carrinho', sentMsg.url, varsAviso);
    await threadChannel.send(MensagensBot.montar('entrega_aviso_carrinho', varsAviso, { rows: rowLink ? [rowLink] : [] })).catch(() => {});
    setTimeout(() => threadChannel.delete().catch(() => {}), 120000);
    // Pagamento aprovado: o carrinho vira "✅・pago・usuario・pedido-123"
    try {
        const nome = String(varsPedido.usuario_nome || 'cliente').toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 30) || 'cliente';
        const ped = varsPedido.pedido ? `・pedido-${String(varsPedido.pedido).replace(/[^a-z0-9_-]/gi, '').slice(0, 20)}` : '';
        await threadChannel.setName(`✅・pago・${nome}${ped}`.slice(0, 100));
    } catch (e) {}
}

// Botao "Entrega concluida": a equipe clica quando terminar a entrega manual no carrinho.
// Quem trata o clique: Eventos/Sistema De Configuracao/entregaManualConcluir.js
function rowConcluirEntrega(canalId) {
    const b = new ButtonBuilder().setCustomId(`entregamanual_concluir_${canalId}`).setLabel('Entrega concluida').setStyle(2);
    const e = Emojis.get('checker');
    if (e) b.setEmoji(e);
    return new ActionRowBuilder().addComponents(b);
}

async function entregaManual(client, entrega, yy, valor) {
    // O pedido sai da fila (pedidos) assim que esta funcao retorna ok; guardamos no carrinho o que o botao
    // "Entrega concluida" vai precisar depois (numero do pedido e valor).
    try {
        await carrinhos.set(`${entrega.ID}.entregaManual`, {
            pedidoId: entrega.data?.id ?? entrega.ID,
            valor: Number(valor) || 0,
            jogo: yy.infos.tipo === 'jogo',
        });
    } catch (e) { console.error(`[EntregarPagamentos] nao foi possivel guardar dados da entrega manual (${entrega.ID}):`, e.message); }

    if (yy.infos.tipo === 'jogo') {
        let threadChannel;
        try {
            threadChannel = await client.channels.fetch(entrega.ID);
            const msgs = await threadChannel.messages.fetch({ limit: 100 });
            await threadChannel.bulkDelete(msgs);
        } catch (e) {}

        if (threadChannel) {
            await threadChannel.send(MensagensBot.montar('pagamento_confirmado', varsDoPedido(client, yy, entrega, valor, true), { rows: [rowConcluirEntrega(entrega.ID).toJSON()] })).catch(() => {});
            threadChannel.setName(`${yy.user.username}${yy.user.id}`).catch(() => {});
        }

        try {
            await enviarLogJogo(client, 'pagamento_efetuado', {
                userId: yy.user.id, userTag: yy.user.username || yy.user.tag,
                nome: yy.infos.nome, quantidade: yy.quantidadeselecionada,
                valor, pedidoId: entrega.data.id,
            });
            await enviarLogJogo(client, 'compra_publica', {
                nome: yy.infos.nome, quantidade: yy.quantidadeselecionada, valor,
            });
        } catch (e) {}
        return { ok: true };
    }

    const hhhh = produtos.get(`${yy.infos.produto}.Campos`);
    const gggaaa = hhhh ? hhhh.find(c => c.Nome === yy.infos.campo) : null;
    if (!gggaaa) {
        console.error(`[EntregarPagamentos] entregaManual: campo "${yy.infos.campo}" nao encontrado no produto "${yy.infos.produto}" (pedido ${entrega.data?.id || entrega.ID}). Nada foi retirado do estoque e nada foi entregue.`);
        return { ok: false, reason: `campo "${yy.infos.campo}" nao encontrado no produto "${yy.infos.produto}"` };
    }

    // Idempotente (ver entregaAutomatica): nova tentativa reaproveita os itens ja retirados.
    let removed = pedidos.get(`${entrega.ID}.itensRetirados`);
    if (!Array.isArray(removed) || removed.length === 0) {
        if (estoqueDisponivel(gggaaa) < yy.quantidadeselecionada) {
            console.error(`[EntregarPagamentos] entregaManual: estoque insuficiente em "${yy.infos.produto} - ${yy.infos.campo}" (pedido ${entrega.data?.id || entrega.ID}). Nada foi retirado do estoque.`);
            return { ok: false, reason: `estoque insuficiente em "${yy.infos.produto} - ${yy.infos.campo}"` };
        }
        removed = retirarItens(gggaaa, yy.quantidadeselecionada);
        await produtos.set(`${yy.infos.produto}.Campos`, hhhh);
        await pedidos.set(`${entrega.ID}.itensRetirados`, removed);
        await UpdateMessageProduto(client, yy.infos.produto);
    }

    // Cargos do campo tambem na entrega manual (antes so a automatica dava/removia cargo).
    if (!flagFeita(entrega.ID, 'fxCargos')) {
        await aplicarCargosDoCampo(client, { guildId: yy.guild.id, userId: yy.user.id, campo: gggaaa, pedido: entrega.data?.id || entrega.ID });
        await marcarFlag(entrega.ID, 'fxCargos');
    }

    const fileContent = removed.join(`\n`);

    const threadChannel = await client.channels.fetch(entrega.ID).catch(() => null);
    if (!threadChannel) {
        console.error(`[EntregarPagamentos] entregaManual: canal do ticket ${entrega.ID} nao encontrado (pedido ${entrega.data?.id}). O ESTOQUE JA FOI RETIRADO (${yy.infos.produto} - ${yy.infos.campo}), verifique manualmente.`);
        return { ok: false, reason: `estoque ja retirado mas canal do ticket nao encontrado (verifique manualmente o pedido #${entrega.data?.id})` };
    }
    const msgs = await threadChannel.messages.fetch({ limit: 100 }).catch(() => null);
    if (msgs) await threadChannel.bulkDelete(msgs).catch(() => {});

    await threadChannel.send(MensagensBot.montar('pagamento_confirmado', varsDoPedido(client, yy, entrega, valor, false), { rows: [rowConcluirEntrega(entrega.ID).toJSON()] })).catch(() => {});
    threadChannel.setName(`${yy.user.username}${yy.user.id}`).catch(() => {});

    try {
        const lk = carrinhos.get(`${entrega.ID}.replys`);
        if (lk) {
            const channela = await client.channels.fetch(lk.channelid).catch(() => null);
            const yuyu = channela ? await channela.messages.fetch(lk.idmsg).catch(() => null) : null;
            if (yuyu) {
                const embedLk = new EmbedBuilder()
                    .setAuthor({ name: `${yy.user.username} | Pedido: #${entrega.data.id}` })
                    .setTitle(`Informacao do pedido.`)
                    .setColor(configuracao.get(`Cores.Principal`) || `#008000`)
                    .setFields(
                        { name: `Detalhes:`, value: `\`${yy.quantidadeselecionada}x ${yy.infos.produto} - ${yy.infos.campo} | R$ ${Number(valor).toLocaleString(`pt-BR`, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\`` },
                        { name: 'Status:', value: `Pagamento confirmado, aguardando entrega` },
                        { name: 'UserID:', value: `${yy.user.id}`, inline: true }
                    )
                    .setFooter({ text: yy.guild.name, iconURL: yy.guild.iconURL })
                    .setTimestamp();
                await yuyu.reply({
                    embeds: [embedLk],
                    files: [{ name: `${entrega.data.id}.txt`, attachment: Buffer.from(fileContent, 'utf-8') }]
                }).catch(() => {});
            }
        }
    } catch (e) {}

    return { ok: true };
}

async function EntregarPagamentos(client) {
    registerCopiarProdutosListener(client);

    if (!_ordersRecovered) {
        recoverStuckOrders(pedidos, 'pedidos');
        _ordersRecovered = true;
    }

    const all = pedidos.fetchAll().filter(e => !(e.data && e.data.deliverStatus === STATUS_PARADO));
    if (!all.length) return;

    // BUG CORRIGIDO: era `all.map(entrega => () => deliverLimiter.run(...))`, um
    // array de funcoes nunca chamadas. Promise.all() nao invoca funcoes, so
    // espera promises, entao esse Promise.all resolvia na hora sem entregar nada.
    const tasks = all.map(entrega => deliverLimiter.run(() => entregarUmPedido(client, entrega)));
    await Promise.all(tasks);
}

module.exports = { EntregarPagamentos, varsDoPedido };