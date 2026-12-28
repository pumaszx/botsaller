const { EmbedBuilder, ActionRowBuilder, ButtonBuilder } = require("discord.js");
const { eAuto } = require("./EmojiAuto");
const { pagamentos, carrinhos, pedidos, produtos, configuracao, Emojis } = require("../DataBaseJson");
const { BloquearBanco } = require("./BloquearBanco");
const { CheckPosition } = require("./PosicoesFunction");
const { EntregarPagamentos } = require("./AprovarPagamento");
const {
    PaymentStatus, CONFIG, LockManager, Limiter,
    httpRequest,
    recoverStuckPayments,
} = require('./PaymentsCore');

const verifyLock = new LockManager();
const verifyLimiter = new Limiter(CONFIG.MAX_CONCURRENT_VERIFY);
let _recovered = false;

function calcularValorCarrinho(c) {
    if (c.infos.tipo === 'jogo') return c.infos.preco * (c.quantidadeselecionada || 1);
    const campos = produtos.get(`${c.infos.produto}.Campos`);
    const item = campos ? campos.find(x => x.Nome === c.infos.campo) : null;
    if (!item) return 0;
    let v = item.valor * c.quantidadeselecionada;
    if (c.cupomadicionado) {
        const cupons = produtos.get(`${c.infos.produto}.Cupom`);
        const cupom = cupons ? cupons.find(x => x.Nome === c.cupomadicionado) : null;
        if (cupom) v = v * (1 - cupom.desconto / 100);
    }
    return v;
}

async function handleExpired(client, payment) {
    const method = payment.data?.pagamentos?.method;
    const date = payment.data?.pagamentos?.data || 0;
    const timeout = (method === 'imap') ? CONFIG.PAYMENT_IMAP_TIMEOUT_MS : CONFIG.PAYMENT_TIMEOUT_MS;
    if (Date.now() <= date + timeout) return false;

    const carrinho = carrinhos.get(payment.ID);

    try {
        const ch = await client.channels.fetch(payment.ID).catch(() => null);
        if (ch) await ch.delete().catch(() => {});
    } catch (e) {}

    pagamentos.delete(payment.ID);
    carrinhos.delete(payment.ID);

    if (carrinho) {
        try {
            const logCh = await client.channels.fetch(configuracao.get("ConfigChannels.systemlogs")).catch(() => null);
            if (logCh) {
                await logCh.send({ embeds: [new EmbedBuilder()
                    .setColor(configuracao.get(`Cores.Erro`) || `#ff0000`)
                    .setAuthor({ name: `Pedido #${payment.ID}` })
                    .setTitle(`${Emojis.get('negative') || ''} Pagamento expirado`)
                    .setFooter({ text: carrinho.guild?.name, iconURL: carrinho.guild?.iconURL?.() })
                    .setTimestamp()
                    .setDescription(`Usuario <@!${carrinho.user?.id}> deixou o pagamento expirar.`)] }).catch(() => {});
            }
        } catch (e) {}
    }
    return true;
}

async function aprovarPagamentoAtomico(paymentId, externalId, metodo, banco) {
    const p = pagamentos.get(paymentId);
    if (!p) return false;
    const w = p.data !== undefined ? p.data : p;
    w.status = PaymentStatus.PAID;
    w.statusAt = Date.now();
    delete w.lockedAt;
    delete w.lockedBy;
    pagamentos.set(paymentId, p);

    pedidos.set(paymentId, {
        id: externalId,
        method: metodo,
        bank: banco,
        status: PaymentStatus.PAID,
        deliverStatus: 'pending_delivery',
        paidAt: Date.now(),
    });

    pagamentos.delete(paymentId);
    return true;
}

// Emoji de "certinho" para pagamento concluido (emoji do bot; se nao existir, usa o Unicode)
const okEmoji = () => { try { return Emojis.get('checker') || '\u2705'; } catch (e) { return '\u2705'; } };

async function concluirAprovacao(client, payment, carrinho, { metodo, banco, externalId }) {
    const OK_EMOJI = okEmoji(); // lido na hora (o cache de emojis carrega depois do boot)
    if (pedidos.get(payment.ID)) {
        pagamentos.delete(payment.ID);
        return;
    }

    const ok = await aprovarPagamentoAtomico(payment.ID, externalId, metodo, banco);
    if (!ok) return;

    try {
        const ch = await client.channels.fetch(payment.ID).catch(() => null);
        if (ch) {
            const msgs = await ch.messages.fetch({ limit: 100 }).catch(() => null);
            if (msgs) await ch.bulkDelete(msgs).catch(() => {});
            await ch.send({ content: `${OK_EMOJI} **Pagamento concluido!** Seu pagamento foi confirmado, iniciando a entrega...` }).catch(() => {});
        }
    } catch (e) {}

    const valor = calcularValorCarrinho(carrinho);
    const valorFmt = Number(valor).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    try {
        const u = await client.users.fetch(carrinho.user.id);
        await u.send({ embeds: [new EmbedBuilder()
            .setColor(configuracao.get(`Cores.Sucesso`) || `#40fc04`)
            .setTitle(`${OK_EMOJI} Pagamento concluido`)
            .setDescription(`Seu pagamento foi **confirmado com sucesso** e o processo de entrega ja foi iniciado.\n\nObrigado pela compra!`)
            .addFields(
                { name: `Pedido`, value: `\`#${payment.ID}\``, inline: true },
                { name: `Valor pago`, value: `\`R$ ${valorFmt}\``, inline: true },
                { name: `Produto`, value: `\`${carrinho.quantidadeselecionada}x ${carrinho.infos.produto}${carrinho.infos.campo ? ` - ${carrinho.infos.campo}` : ''}\`` }
            )
            .setFooter({ text: carrinho.guild?.name, iconURL: carrinho.guild?.iconURL?.() })
            .setTimestamp()] }).catch(() => {});
    } catch (e) {}

    try {
        const cargoId = configuracao.get('ConfigRoles.cargoCliente');
        if (cargoId) {
            const g = client.guilds.cache.get(carrinho.guild.id);
            if (g) {
                const m = await g.members.fetch(carrinho.user.id).catch(() => null);
                if (m) await m.roles.add(cargoId).catch(() => {});
            }
        }
    } catch (e) {}

    try {
        const lk = carrinhos.get(`${payment.ID}.replys`);
        if (lk) {
            const cha = await client.channels.fetch(lk.channelid).catch(() => null);
            const yuyu = cha ? await cha.messages.fetch(lk.idmsg).catch(() => null) : null;
            if (yuyu) {
                const row222 = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setEmoji(eAuto("transferencia")).setCustomId(`${metodo === 'evopay' ? 'evorefund_' : 'refoundd_'}${externalId}`).setLabel('Reembolsar').setStyle(2)
                );
                let avatarCli = null;
                try { const uc = await client.users.fetch(carrinho.user.id).catch(() => null); avatarCli = uc ? uc.displayAvatarURL({ size: 128 }) : null; } catch (e) {}
                const emb = new EmbedBuilder()
                    .setColor(configuracao.get(`Cores.Sucesso`) || `#40fc04`)
                    .setTitle(`${OK_EMOJI} Pagamento concluido`)
                    .setDescription(`O pagamento de <@!${carrinho.user.id}> foi **confirmado** e a entrega ja foi iniciada.`)
                    .addFields(
                        { name: `Cliente`, value: `<@!${carrinho.user.id}>\n\`${carrinho.user.id}\``, inline: true },
                        { name: `Pedido`, value: `\`#${payment.ID}\``, inline: true },
                        { name: `Valor`, value: `\`R$ ${valorFmt}\``, inline: true },
                        { name: `Produto`, value: `\`${carrinho.quantidadeselecionada}x ${carrinho.infos.produto}${carrinho.infos.campo ? ` - ${carrinho.infos.campo}` : ''}\`` },
                        { name: `Forma de pagamento`, value: `\`${banco}\``, inline: true },
                        { name: `Quando`, value: `<t:${Math.floor(Date.now() / 1000)}:R>`, inline: true }
                    )
                    .setFooter({ text: carrinho.guild?.name, iconURL: carrinho.guild?.iconURL?.() })
                    .setTimestamp();
                if (avatarCli) emb.setThumbnail(avatarCli);

                // Reembolso pelo provedor (nao existe para Saldo/Wallet/Kavro/Goat) + estorno como saldo (sistema de saldo)
                const semReembolsoProvedor = (metodo === 'orynwallet' || metodo === 'kavropay' || metodo === 'goatpay' || metodo === 'saldo');
                const rowReembolso = new ActionRowBuilder();
                if (!semReembolsoProvedor) rowReembolso.addComponents(row222.components[0]);
                try {
                    const btnEstorno = require('./SaldoSystem').botaoEstorno(payment.ID);
                    if (btnEstorno) rowReembolso.addComponents(btnEstorno);
                } catch (e) {}
                await yuyu.reply({ embeds: [emb], components: rowReembolso.components.length ? [rowReembolso] : [] }).catch(() => {});
            }
        }
    } catch (e) {}

    CheckPosition(client);
    EntregarPagamentos(client).catch(() => {});
}

async function handleMisticPayment(client, payment) {
    const ci = configuracao.get('pagamentos.mistclientid');
    const cs = configuracao.get('pagamentos.misticsecret');
    if (!ci || !cs) return;

    const isManual = payment.data.pagamentos.id === 'Aprovado Manualmente';
    let res = null;
    if (!isManual) {
        try {
            res = await httpRequest({
                method: 'post',
                url: 'https://api.misticpay.com/api/transactions/check',
                data: { transactionId: payment.data.pagamentos.id },
                headers: { ci, cs, 'Content-Type': 'application/json' }
            }, { timeout: 8000, maxRetries: 2 });
        } catch (e) { return; }
    }
    const st = res?.data?.transaction?.transactionState;
    if (st !== 'COMPLETO' && !isManual) return;

    const c = carrinhos.get(payment.ID);
    if (!c) { pagamentos.delete(payment.ID); return; }

    await concluirAprovacao(client, payment, c, {
        metodo: 'misticpay',
        banco: res?.data?.transaction?.payerBank || 'Mistic Pay (Pix)',
        externalId: isManual ? 'Aprovado Manualmente' : payment.data.pagamentos.id,
    });
}

async function handleEvoPayPayment(client, payment) {
    const EvoPay = require('./EvoPayAPI');
    if (!EvoPay.isConfigured()) return;

    const isManual = payment.data.pagamentos.id === 'Aprovado Manualmente';
    let tx = null;
    if (!isManual) {
        try {
            tx = await EvoPay.consultarCobranca(payment.data.pagamentos.id, { timeout: 8000, maxRetries: 2 });
        } catch (e) { return; }
    }
    // Aprova somente quando a EvoPay confirma COMPLETED (PENDING/EXPIRED/CANCELED/REFUNDED nao aprovam)
    if (!isManual && tx?.status !== EvoPay.EvoStatus.COMPLETED) return;

    const c = carrinhos.get(payment.ID);
    if (!c) { pagamentos.delete(payment.ID); return; }

    await concluirAprovacao(client, payment, c, {
        metodo: 'evopay',
        banco: 'EvoPay (Pix)',
        externalId: isManual ? 'Aprovado Manualmente' : payment.data.pagamentos.id,
    });
}

async function handleKavroPayPayment(client, payment) {
    const KavroPay = require('./KavroPayAPI');
    if (!KavroPay.isConfigured()) return;

    const isManual = payment.data.pagamentos.id === 'Aprovado Manualmente';
    let tx = null;
    if (!isManual) {
        try {
            tx = await KavroPay.consultarCobranca(payment.data.pagamentos.id, { timeout: 8000, maxRetries: 2 });
        } catch (e) { return; }
    }
    // Aprova somente quando a KavroPay confirma "paid" (waiting_payment/expired/cancelled nao aprovam)
    if (!isManual && !KavroPay.isPaid(tx)) return;

    const c = carrinhos.get(payment.ID);
    if (!c) { pagamentos.delete(payment.ID); return; }

    await concluirAprovacao(client, payment, c, {
        metodo: 'kavropay',
        banco: 'KavroPay (Pix)',
        externalId: isManual ? 'Aprovado Manualmente' : payment.data.pagamentos.id,
    });
}

async function handleGoatPayPayment(client, payment) {
    const GoatPay = require('./GoatPayAPI');
    if (!GoatPay.isConfigured()) return;

    const isManual = payment.data.pagamentos.id === 'Aprovado Manualmente';
    let tx = null;
    if (!isManual) {
        try {
            tx = await GoatPay.consultarCobranca(payment.data.pagamentos.id, { timeout: 8000, maxRetries: 2 });
        } catch (e) { return; }
    }
    // Aprova somente quando a GoatPay confirma "COMPLETED" (PENDING/CANCELED/FAILED nao aprovam)
    if (!isManual && !GoatPay.isPaid(tx)) return;

    const c = carrinhos.get(payment.ID);
    if (!c) { pagamentos.delete(payment.ID); return; }

    await concluirAprovacao(client, payment, c, {
        metodo: 'goatpay',
        banco: 'GoatPay (Pix)',
        externalId: isManual ? 'Aprovado Manualmente' : payment.data.pagamentos.id,
    });
}

async function handleOrynWalletPayment(client, payment) {
    const OrynWallet = require('../Lib/OrynWallet');

    const isManual = payment.data.pagamentos.id === 'Aprovado Manualmente';
    if (!isManual) {

        const r = await OrynWallet.consultarPix(payment.data.pagamentos.id);
        if (!r.ok || r.status !== 'PAID') return;
    }

    const c = carrinhos.get(payment.ID);
    if (!c) { pagamentos.delete(payment.ID); return; }

    await concluirAprovacao(client, payment, c, {
        metodo: 'orynwallet',
        banco: 'Open Wallet (Pix)',
        externalId: isManual ? 'Aprovado Manualmente' : payment.data.pagamentos.id,
    });
}

async function handlePixPayment(client, payment) {
    const isManual = payment.data.pagamentos.id === 'Aprovado Manualmente';
    let res = null;
    if (!isManual) {
        try {
            res = await httpRequest({
                method: 'get',
                url: `https://api.mercadopago.com/v1/payments/${payment.data.pagamentos.id}`,
                headers: { Authorization: `Bearer ${configuracao.get('pagamentos.MpAPI')}` }
            }, { timeout: 10000, maxRetries: 3 });
        } catch (e) { return; }
    }
    if (!isManual && res?.data?.status !== 'approved') return;

    const c = carrinhos.get(payment.ID);
    if (!c) { pagamentos.delete(payment.ID); return; }

    const bank = res?.data?.point_of_interaction?.transaction_data?.bank_info?.payer?.long_name || 'Mercado Pago';

    if (configuracao.get('pagamentos.BancosBloqueados')) {
        const dd = await BloquearBanco(client, bank, payment.data.pagamentos.id, c, null).catch(() => null);
        if (dd?.status === 400) {
            pagamentos.delete(payment.ID);
            const ch = await client.channels.fetch(payment.ID).catch(() => null);
            if (ch) {
                await ch.send({ content: `${Emojis.get('negative') || ''} Banco \`${bank}\` bloqueado. Reembolsado.` }).catch(() => {});
                setTimeout(() => ch.delete().catch(() => {}), 10000);
            }
            return;
        }
    }

    await concluirAprovacao(client, payment, c, {
        metodo: 'pix', banco: bank,
        externalId: isManual ? 'Aprovado Manualmente' : payment.data.pagamentos.id,
    });
}

async function VerificarPagamento(client) {
    if (!_recovered) {
        recoverStuckPayments(pagamentos, 'pagamentos');
        _recovered = true;
    }

    const all = pagamentos.fetchAll();
    if (!all.length) return;

    const stillPending = [];
    for (const p of all) {
        const method = p.data?.pagamentos?.method;
        if (!method) continue;
        const expired = await handleExpired(client, p).catch(() => false);
        if (!expired) stillPending.push(p);
    }

    const misticList = [], pixList = [], evoList = [], kavroList = [], goatList = [], walletList = [];
    for (const p of stillPending) {
        const m = p.data.pagamentos.method;
        // 'imap' e aprovado por Functions/ImapMonitor.js (um unico leitor de e-mail para tudo); aqui so cuida da expiracao
        if (m === 'imap') continue;
        else if (m === 'misticpay') misticList.push(p);
        else if (m === 'evopay') evoList.push(p);
        else if (m === 'kavropay') kavroList.push(p);
        else if (m === 'goatpay') goatList.push(p);
        else if (m === 'orynwallet') walletList.push(p);
        else if (m === 'pix') pixList.push(p);
    }

    // BUG CORRIGIDO: antes empurravamos `() => verifyLimiter.run(...)` (uma funcao)
    // em vez do resultado de chama-la. Promise.all() nunca executa funcoes que
    // recebe como itens do array, so aguarda promises: nenhuma dessas tarefas
    // rodava. Isso derrubava 100% das confirmacoes (pix, misticpay e imap).
    const tasks = [];
    for (const p of misticList) {
        tasks.push(verifyLimiter.run(() =>
            verifyLock.withLock(`pay:${p.ID}`, 'mistic', () => handleMisticPayment(client, p))
        ));
    }
    for (const p of evoList) {
        tasks.push(verifyLimiter.run(() =>
            verifyLock.withLock(`pay:${p.ID}`, 'evopay', () => handleEvoPayPayment(client, p))
        ));
    }
    for (const p of kavroList) {
        tasks.push(verifyLimiter.run(() =>
            verifyLock.withLock(`pay:${p.ID}`, 'kavropay', () => handleKavroPayPayment(client, p))
        ));
    }
    for (const p of goatList) {
        tasks.push(verifyLimiter.run(() =>
            verifyLock.withLock(`pay:${p.ID}`, 'goatpay', () => handleGoatPayPayment(client, p))
        ));
    }
    for (const p of walletList) {
        tasks.push(verifyLimiter.run(() =>
            verifyLock.withLock(`pay:${p.ID}`, 'orynwallet', () => handleOrynWalletPayment(client, p))
        ));
    }
    for (const p of pixList) {
        tasks.push(verifyLimiter.run(() =>
            verifyLock.withLock(`pay:${p.ID}`, 'pix', () => handlePixPayment(client, p))
        ));
    }
    await Promise.all(tasks);
}

// usado pelo ImapMonitor: mesma trava do verificador, para nao aprovar e expirar/aprovar manualmente ao mesmo tempo
function comLockPagamento(id, worker, fn) { return verifyLock.withLock(`pay:${id}`, worker, fn); }

module.exports = { VerificarPagamento, concluirAprovacao, comLockPagamento };