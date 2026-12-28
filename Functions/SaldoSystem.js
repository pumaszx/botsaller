/**
 * Sistema de Saldo
 * /panel > Sistema de Vendas > Sistema de Saldo
 *
 * - Cliente adiciona saldo por PIX (mesmas formas de pagamento do carrinho),
 *   ve saldo e extrato, e paga compras com o saldo.
 * - Admin liga/desliga, define limites, bonus de recarga, canal de logs,
 *   gerencia o saldo de usuarios e envia o painel publico.
 * - Valores guardados em CENTAVOS (inteiros) para nao ter erro de ponto flutuante.
 *
 * Botoes, selects e textos do painel usam SOMENTE emojis do bot.
 */

const {
    ActionRowBuilder,
    ButtonBuilder,
    ChannelSelectMenuBuilder,
    UserSelectMenuBuilder,
    ChannelType,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    AttachmentBuilder,
} = require("discord.js");
const { eAutoBotao } = require("./EmojiAuto");
const { JsonDatabase } = require("wio.db");
const crypto = require("crypto");
const axios = require("axios");
const { configuracao, carrinhos, produtos, pagamentos, pedidos, estatisticas, EmojisHelper } = require("../DataBaseJson");
const { res } = require("../res");

const saldoDb = new JsonDatabase({ databasePath: "./DataBaseJson/saldo.json" });

const CFG = "Saldo";
const MIN_PADRAO = 500;      // R$ 5,00 (centavos)
const MAX_PADRAO = 100000;   // R$ 1.000,00 (centavos)
const CARENCIA_MS = 5 * 60 * 1000;

// ── Emojis do bot ────────────────────────────────────────────────────────────
const E = (n) => {
    const v = EmojisHelper.get(n);
    return (v && String(v).trim()) ? String(v).trim() : "";
};

function btn(id, label, style, emojiNome, disabled = false) {
    const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(!!disabled);
    const e = emojiNome ? E(emojiNome) : "";
    // Emoji e enfeite: se for invalido o botao NAO pode sumir (antes o erro era engolido e o botao "Saldo" nao aparecia no carrinho)
    try { if (e) b.setEmoji(e); else { const auto = eAutoBotao(b); if (auto) b.setEmoji(auto); } } catch { /* segue sem emoji */ }
    return b;
}

// ── Valores ──────────────────────────────────────────────────────────────────
const fmt = (cents) => `R$ ${(Number(cents) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const toCents = (reais) => Math.round(Number(reais) * 100);

// Aceita "10", "10,50", "R$ 10,50", "1.000,50", "10.50"
function parseValor(txt) {
    let s = String(txt || "").replace(/R\$/gi, "").replace(/\s/g, "");
    if (!s) return NaN;
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
    const c = Math.round(parseFloat(s) * 100);
    return Number.isSafeInteger(c) ? c : NaN;
}

// ── Config ───────────────────────────────────────────────────────────────────
function getCfg() { return configuracao.get(CFG) || {}; }
const isAtivo = () => getCfg().ativo === true;
const getMin = () => Number(getCfg().min) > 0 ? Number(getCfg().min) : MIN_PADRAO;
const getMax = () => Number(getCfg().max) > 0 ? Number(getCfg().max) : MAX_PADRAO;
const getBonusPct = () => Number(getCfg().bonusPercent) || 0;
const getBonusMin = () => Number(getCfg().bonusMinimo) || 0;
const DESC_PADRAO = "Adicione saldo por PIX e use nas suas compras";
const DESC_MAX = 1500;
const getDescricao = () => { const d = getCfg().descricao; return typeof d === "string" && d.trim() ? d.trim() : ""; };
const getCanalLogs = () => getCfg().canalLogs || configuracao.get("ConfigChannels.systemlogs") || null;

function calcBonus(valorCents) {
    const pct = getBonusPct();
    if (pct <= 0 || valorCents < getBonusMin()) return 0;
    return Math.floor(valorCents * pct / 100);
}

// ── Contas (saldo + extrato) ─────────────────────────────────────────────────
function getConta(uid) {
    const c = saldoDb.get(`contas.${uid}`);
    return c && typeof c === "object" ? { saldo: Number(c.saldo) || 0, historico: Array.isArray(c.historico) ? c.historico : [] } : { saldo: 0, historico: [] };
}
const getSaldo = (uid) => getConta(uid).saldo;

function movimentar(uid, delta, tipo, desc) {
    const c = getConta(uid);
    c.saldo += delta;
    c.historico.unshift({ t: Date.now(), tipo, valor: delta, desc: String(desc || "").slice(0, 120), saldoApos: c.saldo });
    c.historico = c.historico.slice(0, 50);
    saldoDb.set(`contas.${uid}`, c);
    return c.saldo;
}

function creditar(uid, cents, { tipo = "deposito", desc = "" } = {}) {
    if (!Number.isSafeInteger(cents) || cents <= 0) return null;
    return movimentar(uid, cents, tipo, desc);
}

// Debito atomico: checagem e gravacao no mesmo tick (sem await no meio)
function debitar(uid, cents, { tipo = "compra", desc = "" } = {}) {
    if (!Number.isSafeInteger(cents) || cents <= 0) return false;
    if (getConta(uid).saldo < cents) return false;
    movimentar(uid, -cents, tipo, desc);
    return true;
}

function definirSaldo(uid, cents, desc) {
    const atual = getSaldo(uid);
    return movimentar(uid, cents - atual, "ajuste", desc);
}

function totais() {
    const contas = saldoDb.get("contas") || {};
    let total = 0, qtd = 0;
    for (const c of Object.values(contas)) {
        const s = Number(c && c.saldo) || 0;
        if (s > 0) { total += s; qtd++; }
    }
    return { total, qtd };
}

const NOME_TIPO = { deposito: "Deposito", bonus: "Bonus", compra: "Compra", ajuste: "Ajuste", estorno: "Estorno" };

function linhasExtrato(uid, limite = 10) {
    const h = getConta(uid).historico.slice(0, limite);
    if (!h.length) return "`Nenhuma movimentacao ainda.`";
    return h.map((m) => {
        const sinal = m.valor >= 0 ? "+" : "-";
        return `> \`${sinal} ${fmt(Math.abs(m.valor))}\` **${NOME_TIPO[m.tipo] || m.tipo}** <t:${Math.floor(m.t / 1000)}:R>${m.desc ? `\n> -# ${m.desc}` : ""}`;
    }).join("\n");
}

// ── Permissao de admin (mesma lista do bot) ──────────────────────────────────
async function ehAdmin(userId) {
    try {
        const { getPermissions } = require("./PermissionsCache");
        const lista = await getPermissions();
        return lista.includes(userId);
    } catch { return false; }
}

// ── Helpers de resposta ──────────────────────────────────────────────────────
function responder(interaction, payload) {
    if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
    if (interaction.message && typeof interaction.update === "function") return interaction.update(payload);
    return interaction.reply(payload);
}

function erroEfemero(interaction, texto) {
    const payload = { content: `${E("negative")} ${texto}`.trim(), flags: [64] };
    if (interaction.deferred || interaction.replied) return interaction.followUp(payload).catch(() => {});
    return interaction.reply(payload).catch(() => {});
}

function texto(t) { return { type: 10, content: t }; }
const SEP = { type: 14 };

async function gerarQR(cp) {
    try {
        const QRCode = require("qrcode");
        const buf = await QRCode.toBuffer(String(cp), { margin: 1, width: 400 });
        return new AttachmentBuilder(buf, { name: "payment.png" });
    } catch { return null; }
}

// ── Formas de pagamento (mesma ordem do carrinho) ────────────────────────────
function provedorAtual() {
    const semi = configuracao.get("pagamentos.SemiAutomatico");
    if (semi && semi.status == true && typeof semi.pix === "string" && semi.pix.trim()) return "manual";
    try {
        if (require("../Lib/OrynWallet").isEnabled() && configuracao.get("pagamentos.OrynWalletSystem") !== false) return "orynwallet";
    } catch {}
    if (configuracao.get("pagamentos.GoatPaySystem") && configuracao.get("pagamentos.goatpaytoken")) return "goatpay";
    if (configuracao.get("pagamentos.KavroPaySystem") && configuracao.get("pagamentos.kavropaytoken")) return "kavropay";
    if (configuracao.get("pagamentos.EvoPaySystem") && configuracao.get("pagamentos.evopaytoken")) return "evopay";
    if (configuracao.get("pagamentos.MisticSystem")) return "misticpay";
    const mp = configuracao.get("pagamentos.MpAPI");
    if (typeof mp === "string" && mp.trim()) return "pix";
    return null;
}

const NOME_PROVEDOR = {
    manual: "Pix manual (aprovacao por admin)", orynwallet: "Open Wallet", goatpay: "GoatPay",
    kavropay: "KavroPay", evopay: "EvoPay", misticpay: "Mistic Pay", pix: "Mercado Pago",
};

function erroApi(api, e) {
    try { if (api && api.extractError) return api.extractError(e); } catch {}
    return (e && e.message) || "erro desconhecido";
}

// Cria a cobranca PIX no provedor. Retorna { metodo, txid, cp, validadeMin }
async function criarCobranca(dep, user, guild) {
    const metodo = provedorAtual();
    const valor = dep.valor / 100;
    const ref = `SALDO_${dep.id}`;
    const desc = `Deposito de saldo - ${user.username}`;

    if (!metodo) throw new Error("Nenhuma forma de pagamento compativel esta configurada. Avise a administracao.");

    if (metodo === "manual") {
        if (!getCanalLogs()) throw new Error("Defina um canal de logs no painel de saldo para aprovar depositos manuais.");
        const semi = configuracao.get("pagamentos.SemiAutomatico");
        const { QrCodePix } = require("qrcode-pix");
        const cp = QrCodePix({ version: "01", key: semi.pix, name: semi.pix, city: "BRASILIA", cep: "28360000", value: Number(valor.toFixed(2)) }).payload();
        return { metodo, txid: ref, cp, validadeMin: 30 };
    }

    if (metodo === "orynwallet") {
        const OW = require("../Lib/OrynWallet");
        const r = await OW.criarPix({ orderId: ref, customerId: String(user.id), product: "Deposito de saldo", variant: null, quantity: 1, amountCents: dep.valor, guildId: guild?.id });
        if (!r.ok || !r.payment?.copia_e_cola) throw new Error(`Open Wallet: ${r.error || "nao retornou o codigo Pix"}`);
        return { metodo, txid: r.payment.id, cp: r.payment.copia_e_cola, validadeMin: 10 };
    }

    if (metodo === "goatpay") {
        const G = require("./GoatPayAPI");
        try {
            const cob = await G.criarCobranca({ amount: valor, description: desc, externalReference: ref, expirationSeconds: 600 });
            if (!cob?.copyPaste || !cob?.id) throw new Error("A API nao retornou o codigo Pix.");
            return { metodo, txid: cob.id, cp: cob.copyPaste, validadeMin: 10 };
        } catch (e) { throw new Error(erroApi(G, e)); }
    }

    if (metodo === "kavropay") {
        const K = require("./KavroPayAPI");
        try {
            const cob = await K.criarCobranca({ amount: valor, description: desc, externalId: ref, expiresInMinutes: 10 });
            if (!cob?.pix_copy_paste || !cob?.id) throw new Error("A API nao retornou o codigo Pix.");
            return { metodo, txid: cob.id, cp: cob.pix_copy_paste, validadeMin: 10 };
        } catch (e) { throw new Error(erroApi(K, e)); }
    }

    if (metodo === "evopay") {
        const Evo = require("./EvoPayAPI");
        try {
            const cob = await Evo.criarCobranca({ amount: valor, payerName: user.username, externalReference: ref });
            if (!cob?.qrCodeText || !cob?.id) throw new Error("A API nao retornou o codigo Pix.");
            return { metodo, txid: cob.id, cp: cob.qrCodeText, validadeMin: 15 };
        } catch (e) { throw new Error(erroApi(Evo, e)); }
    }

    if (metodo === "misticpay") {
        const r = await axios.post("https://api.misticpay.com/api/transactions/create", {
            amount: Number(valor.toFixed(2)),
            payerName: user.username,
            payerDocument: "15084299872",
            transactionId: `${ref}_${user.id}`,
            description: "Deposito de saldo",
        }, {
            headers: { ci: configuracao.get("pagamentos.mistclientid"), cs: configuracao.get("pagamentos.misticsecret"), "Content-Type": "application/json" },
            timeout: 15000,
        });
        const d = r.data?.data;
        if (!d?.copyPaste || !d?.transactionId) throw new Error("A API nao retornou o codigo Pix.");
        return { metodo, txid: d.transactionId, cp: d.copyPaste, validadeMin: 15 };
    }

    // Mercado Pago
    const exp = new Date(Date.now() + 30 * 60 * 1000);
    const expStr = new Date(exp.getTime() - 3 * 60 * 60 * 1000).toISOString().replace("Z", "-03:00");
    const r = await axios.post("https://api.mercadopago.com/v1/payments", {
        transaction_amount: Number(valor.toFixed(2)),
        description: desc,
        date_of_expiration: expStr,
        payment_method_id: "pix",
        external_reference: ref,
        payer: {
            email: `${user.id}@discord-user.com`,
            first_name: "Victor Andre",
            last_name: "Ricardo Almeida",
            identification: { type: "CPF", number: "15084299872" },
            address: { zip_code: "86063190", street_name: "Rua Jacomo Piccinin", street_number: "971", neighborhood: "Pinheiros", city: "Londrina", federal_unit: "PR" },
        },
    }, {
        headers: { Authorization: `Bearer ${String(configuracao.get("pagamentos.MpAPI")).trim()}`, "X-Idempotency-Key": crypto.randomUUID(), "Content-Type": "application/json" },
        timeout: 20000,
    });
    const td = r.data?.point_of_interaction?.transaction_data;
    if (!td?.qr_code || !r.data?.id) throw new Error("A API nao retornou o codigo Pix.");
    return { metodo, txid: String(r.data.id), cp: td.qr_code, validadeMin: 30 };
}

// Consulta o provedor. Retorna { pago: bool, banco?: string }
async function consultarPagamento(dep) {
    try {
        switch (dep.metodo) {
            case "manual": return { pago: false };
            case "orynwallet": {
                const r = await require("../Lib/OrynWallet").consultarPix(dep.txid);
                return { pago: !!(r.ok && r.status === "PAID"), banco: "Open Wallet" };
            }
            case "goatpay": {
                const G = require("./GoatPayAPI");
                return { pago: G.isPaid(await G.consultarCobranca(dep.txid, { timeout: 8000, maxRetries: 2 })), banco: "GoatPay" };
            }
            case "kavropay": {
                const K = require("./KavroPayAPI");
                return { pago: K.isPaid(await K.consultarCobranca(dep.txid, { timeout: 8000, maxRetries: 2 })), banco: "KavroPay" };
            }
            case "evopay": {
                const Evo = require("./EvoPayAPI");
                const tx = await Evo.consultarCobranca(dep.txid, { timeout: 8000, maxRetries: 2 });
                return { pago: tx?.status === Evo.EvoStatus.COMPLETED, banco: "EvoPay" };
            }
            case "misticpay": {
                const r = await axios.post("https://api.misticpay.com/api/transactions/check", { transactionId: dep.txid }, {
                    headers: { ci: configuracao.get("pagamentos.mistclientid"), cs: configuracao.get("pagamentos.misticsecret"), "Content-Type": "application/json" },
                    timeout: 8000,
                });
                return { pago: r.data?.transaction?.transactionState === "COMPLETO", banco: r.data?.transaction?.payerBank || "Mistic Pay" };
            }
            case "pix": {
                const r = await axios.get(`https://api.mercadopago.com/v1/payments/${dep.txid}`, {
                    headers: { Authorization: `Bearer ${String(configuracao.get("pagamentos.MpAPI")).trim()}` },
                    timeout: 10000,
                });
                const banco = r.data?.point_of_interaction?.transaction_data?.bank_info?.payer?.long_name || "Mercado Pago";
                return { pago: r.data?.status === "approved", banco };
            }
        }
    } catch { /* tenta de novo no proximo ciclo */ }
    return { pago: false };
}

// ── Depositos ────────────────────────────────────────────────────────────────
const painelAtivo = new Map();   // depId -> interaction (para editar a mensagem do cliente)
const processando = new Set();

function depositosPendentes() {
    const d = saldoDb.get("depositos") || {};
    return Object.values(d).filter((x) => x && x.id);
}
const depositoDoUsuario = (uid) => depositosPendentes().find((d) => d.userId === uid);

async function logar(client, conteudo) {
    try {
        const id = getCanalLogs();
        if (!id) return null;
        const ch = await client.channels.fetch(id).catch(() => null);
        if (!ch) return null;
        return await ch.send(res.main(...conteudo));
    } catch { return null; }
}

async function avisarCliente(client, depId, userId, titulo, corpo) {
    const payload = res.main(texto(`### ${titulo}`), SEP, texto(corpo));
    const inter = painelAtivo.get(depId);
    if (inter) {
        painelAtivo.delete(depId);
        try {
            await inter.editReply(res.main(texto(`### ${titulo}`), SEP, texto(corpo)).with({ components: [], files: [], flags: [64] }));
            return;
        } catch { /* token expirou: cai para DM */ }
    }
    try {
        const u = await client.users.fetch(userId);
        await u.send(payload);
    } catch { /* DM fechada */ }
}

async function aprovarDeposito(client, depId, { banco = "Pix", aprovadoPor = null } = {}) {
    if (processando.has(depId)) return false;
    processando.add(depId);
    try {
        const dep = saldoDb.get(`depositos.${depId}`);
        if (!dep) return false;

        // Remove ANTES de creditar: se rodar duas vezes, a segunda nao encontra o deposito
        saldoDb.delete(`depositos.${depId}`);
        creditar(dep.userId, dep.valor, { tipo: "deposito", desc: `Deposito via PIX (${banco})` });
        if (dep.bonus > 0) creditar(dep.userId, dep.bonus, { tipo: "bonus", desc: "Bonus de recarga" });
        const novo = getSaldo(dep.userId);

        await avisarCliente(client, depId, dep.userId,
            `${E("checker")} Deposito aprovado!`,
            `> **Valor:** \`${fmt(dep.valor)}\`${dep.bonus > 0 ? `\n> **Bonus:** \`${fmt(dep.bonus)}\`` : ""}\n> **Saldo atual:** \`${fmt(novo)}\``);

        await logar(client, [
            texto(`-# Saldo > Log`),
            SEP,
            texto(`### ${E("checker")} Deposito aprovado\n> **Usuario:** <@${dep.userId}> (\`${dep.userId}\`)\n> **Valor:** \`${fmt(dep.valor)}\`${dep.bonus > 0 ? ` + bonus \`${fmt(dep.bonus)}\`` : ""}\n> **Forma:** \`${banco}\`${aprovadoPor ? `\n> **Aprovado por:** <@${aprovadoPor}>` : ""}\n> **Quando:** <t:${Math.floor(Date.now() / 1000)}:R>`),
        ]);
        return true;
    } finally {
        processando.delete(depId);
    }
}

async function verificarDepositos(client) {
    const agora = Date.now();
    for (const dep of depositosPendentes()) {
        try {
            if (agora > dep.expiraEm + CARENCIA_MS) {
                saldoDb.delete(`depositos.${dep.id}`);
                await avisarCliente(client, dep.id, dep.userId, `${E("negative")} Deposito expirado`, "O PIX expirou sem pagamento. Gere um novo deposito se ainda quiser adicionar saldo.");
                continue;
            }
            if (dep.metodo === "manual") continue;

            const r = await consultarPagamento(dep);
            if (!r.pago) continue;

            // Mercado Pago: respeita a lista de bancos bloqueados da loja
            if (dep.metodo === "pix" && configuracao.get("pagamentos.BancosBloqueados")) {
                const { BloquearBanco } = require("./BloquearBanco");
                const b = await BloquearBanco(client, r.banco, dep.txid, null, null).catch(() => null);
                if (b && b.status === 400) {
                    saldoDb.delete(`depositos.${dep.id}`);
                    await avisarCliente(client, dep.id, dep.userId, `${E("negative")} Banco bloqueado`, `O banco \`${r.banco}\` nao e aceito pela loja. O valor foi reembolsado.`);
                    continue;
                }
            }
            await aprovarDeposito(client, dep.id, { banco: r.banco || "Pix" });
        } catch (e) {
            console.error("[Saldo] Erro ao verificar deposito:", e.message);
        }
    }
}

let timer = null;
let rodando = false;
function iniciarAgendador(client) {
    if (timer) return;
    timer = setInterval(async () => {
        if (rodando) return;
        rodando = true;
        try { await verificarDepositos(client); } finally { rodando = false; }
    }, 12 * 1000);
    if (timer.unref) timer.unref();
    console.log("\x1b[36m[Saldo]\x1b[35m Verificacao de depositos iniciada.");
}

// ── Painel publico (cliente) ─────────────────────────────────────────────────
function descricaoPublica() {
    const bonus = getBonusPct() > 0 ? `ganhe **${getBonusPct()}% de bonus** em recargas a partir de **${fmt(getBonusMin())}**` : "";
    const custom = getDescricao();
    if (!custom) return `${DESC_PADRAO}${bonus ? ` - ${bonus}` : ""}.`;
    const txt = custom
        .replace(/\{minimo\}/gi, fmt(getMin()))
        .replace(/\{maximo\}/gi, fmt(getMax()))
        .replace(/\{bonus\}/gi, getBonusPct() > 0 ? `${getBonusPct()}%` : "0%");
    return txt;
}

function montarPainelPublico(guildName) {
    const row = new ActionRowBuilder().addComponents(
        btn("saldo_ver", "Ver Saldo", 2, "_search_emoji"),
        btn("saldo_add", "Adicionar Saldo", 3, "_add_emoji"),
        btn("saldo_extrato", "Extrato", 2, "_messages_emoji"),
    );
    return res.main(
        texto(`### ${E("_money_emoji")} Saldo`),
        SEP,
        texto(`${descricaoPublica()}\n\n> **Deposito minimo:** \`${fmt(getMin())}\`\n> **Deposito maximo:** \`${fmt(getMax())}\``),
        SEP,
        texto(`-# ${guildName || ""} - O saldo e valido somente nesta loja e nao pode ser sacado.`),
    ).with({ components: [row] });
}

function exigirAtivo(interaction) {
    if (!isAtivo()) {
        erroEfemero(interaction, "O sistema de saldo esta desativado no momento.");
        return false;
    }
    return true;
}

async function verSaldo(interaction) {
    const saldo = getSaldo(interaction.user.id);
    const row = new ActionRowBuilder().addComponents(
        btn("saldo_add", "Adicionar Saldo", 3, "_add_emoji"),
        btn("saldo_extrato", "Extrato", 2, "_messages_emoji"),
    );
    return interaction.reply(res.main(
        texto(`### ${E("_money_emoji")} Seu saldo`),
        SEP,
        texto(`> **Disponivel:** \`${fmt(saldo)}\``),
    ).with({ components: [row], flags: [64] }));
}

async function verExtrato(interaction) {
    return interaction.reply(res.main(
        texto(`### ${E("_messages_emoji")} Extrato`),
        SEP,
        texto(`${linhasExtrato(interaction.user.id, 10)}\n\n> **Saldo atual:** \`${fmt(getSaldo(interaction.user.id))}\``),
    ).with({ flags: [64] }));
}

function abrirModalDeposito(interaction) {
    const modal = new ModalBuilder()
        .setCustomId("saldo_modal_add")
        .setTitle("Adicionar saldo")
        .addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId("valor")
                .setLabel(`Valor (${fmt(getMin())} a ${fmt(getMax())})`.slice(0, 45))
                .setStyle(TextInputStyle.Short)
                .setRequired(true)
                .setMaxLength(12)
                .setPlaceholder("Exemplo: 25,00")
        ));
    return interaction.showModal(modal);
}

function painelDeposito(dep, qr, { manual }) {
    const linhas = [
        `> **Valor:** \`${fmt(dep.valor)}\``,
        dep.bonus > 0 ? `> **Bonus:** \`${fmt(dep.bonus)}\`` : null,
        dep.bonus > 0 ? `> **Voce recebe:** \`${fmt(dep.valor + dep.bonus)}\`` : null,
        `> **Expira:** <t:${Math.floor(dep.expiraEm / 1000)}:R>`,
    ].filter(Boolean).join("\n");

    const comps = [
        texto(`-# Saldo > Adicionar`),
        SEP,
        texto(`### ${E("pix_stamp_emoji")} Pagamento via PIX criado\n${linhas}`),
        SEP,
        ...(qr ? [{ type: 12, items: [{ media: { url: "attachment://payment.png" }, spoiler: false }] }, SEP] : []),
        texto(`**Codigo copia e cola**\n\`\`\`${dep.cp}\`\`\``),
        SEP,
        texto(manual
            ? `-# Depois de pagar, clique em **Ja paguei**. Um administrador vai confirmar e o saldo cai na sua conta.`
            : `-# O saldo e creditado automaticamente assim que o pagamento for confirmado.`),
    ];

    const row = new ActionRowBuilder().addComponents(
        btn(`saldo_copia_${dep.id}`, "Codigo copia e cola", 2, "codigocopia"),
        ...(manual ? [btn(`saldo_paguei_${dep.id}`, "Ja paguei", 3, "checker")] : []),
        btn(`saldo_cancelar_${dep.id}`, "Cancelar", 4, "_trash_emoji"),
    );
    return res.main(...comps).with({ components: [row], files: qr ? [qr] : [], flags: [64] });
}

async function processarModalDeposito(interaction, client) {
    if (!exigirAtivo(interaction)) return;

    const valor = parseValor(interaction.fields.getTextInputValue("valor"));
    if (!Number.isFinite(valor)) return erroEfemero(interaction, "Valor invalido. Use o formato `25,00`.");
    if (valor < getMin()) return erroEfemero(interaction, `O deposito minimo e **${fmt(getMin())}**.`);
    if (valor > getMax()) return erroEfemero(interaction, `O deposito maximo e **${fmt(getMax())}**.`);

    const existente = depositoDoUsuario(interaction.user.id);
    if (existente && Date.now() < existente.expiraEm + CARENCIA_MS) {
        const row = new ActionRowBuilder().addComponents(
            btn(`saldo_copia_${existente.id}`, "Codigo copia e cola", 2, "codigocopia"),
            btn(`saldo_cancelar_${existente.id}`, "Cancelar deposito", 4, "_trash_emoji"),
        );
        return interaction.reply(res.main(
            texto(`### ${E("warn_emoji")} Deposito pendente`),
            SEP,
            texto(`Voce ja tem um deposito de \`${fmt(existente.valor)}\` aguardando pagamento (expira <t:${Math.floor(existente.expiraEm / 1000)}:R>). Pague ou cancele para criar outro.`),
        ).with({ components: [row], flags: [64] }));
    }

    await interaction.deferReply({ flags: [64] });

    const dep = {
        id: crypto.randomBytes(5).toString("hex"),
        userId: interaction.user.id,
        valor,
        bonus: calcBonus(valor),
        criadoEm: Date.now(),
    };

    try {
        const cob = await criarCobranca(dep, interaction.user, interaction.guild);
        dep.metodo = cob.metodo;
        dep.txid = cob.txid;
        dep.cp = cob.cp;
        dep.expiraEm = Date.now() + cob.validadeMin * 60 * 1000;
        saldoDb.set(`depositos.${dep.id}`, dep);
    } catch (e) {
        console.error("[Saldo] Erro ao criar deposito:", e.message);
        return interaction.editReply({ content: `${E('negative') || '⚠️'} | Ocorreu um erro da nossa parte ao criar o pagamento. Acesse https://discord.gg/fluxpps e fale com a equipe.`, flags: [64] }).catch(() => {});
    }

    const qr = await gerarQR(dep.cp);
    let payload = painelDeposito(dep, qr, { manual: dep.metodo === "manual" });
    // Servidor com upload de arquivos limitado (erro 400001): envia sem o QR Code, so com o Pix copia e cola.
    const uploadLimitado = (err) => !!err && (err.code === 400001 || /file uploads has been limited/i.test(String(err.message || "")));
    try {
        await interaction.editReply(payload);
    } catch (e) {
        if (qr && uploadLimitado(e)) {
            console.log("[Saldo] Upload de arquivos limitado neste servidor, enviando somente o Pix copia e cola (sem QR Code).");
            payload = painelDeposito(dep, null, { manual: dep.metodo === "manual" });
            try { await interaction.editReply(payload); return painelAtivo.set(dep.id, interaction); }
            catch (e3) { console.error("[Saldo] Falha ao exibir o PIX sem QR:", e3.message); }
        }
        try {
            await interaction.deleteReply().catch(() => {});
            await interaction.followUp(payload);
        } catch (e2) { console.error("[Saldo] Falha ao exibir o PIX:", e2.message); }
    }
    painelAtivo.set(dep.id, interaction);
}

async function copiarCodigo(interaction, depId) {
    const dep = saldoDb.get(`depositos.${depId}`);
    if (!dep || dep.userId !== interaction.user.id) return erroEfemero(interaction, "Deposito nao encontrado ou ja finalizado.");
    return interaction.reply({ content: dep.cp, flags: [64] });
}

async function cancelarDeposito(interaction, client, depId) {
    const dep = saldoDb.get(`depositos.${depId}`);
    if (!dep || dep.userId !== interaction.user.id) return erroEfemero(interaction, "Deposito nao encontrado ou ja finalizado.");

    await interaction.deferUpdate().catch(() => {});

    // Ultima checagem: se ja foi pago, credita em vez de cancelar
    const r = await consultarPagamento(dep);
    if (r.pago) {
        await aprovarDeposito(client, depId, { banco: r.banco || "Pix" });
        return;
    }

    saldoDb.delete(`depositos.${depId}`);
    painelAtivo.delete(depId);
    await interaction.editReply(res.main(
        texto(`### ${E("negative")} Deposito cancelado`),
        SEP,
        texto("O deposito foi cancelado. Nao pague o PIX gerado."),
    ).with({ components: [], files: [], flags: [64] })).catch(() => {});
}

// Pix manual: cliente avisa que pagou -> pedido de aprovacao no canal de logs
async function clientePagou(interaction, client, depId) {
    const dep = saldoDb.get(`depositos.${depId}`);
    if (!dep || dep.userId !== interaction.user.id) return erroEfemero(interaction, "Deposito nao encontrado ou ja finalizado.");
    if (dep.solicitado) return erroEfemero(interaction, "Voce ja avisou o pagamento. Aguarde um administrador confirmar.");

    const idCanal = getCanalLogs();
    const ch = idCanal ? await client.channels.fetch(idCanal).catch(() => null) : null;
    if (!ch) return erroEfemero(interaction, "Canal de logs indisponivel. Avise a administracao.");

    const row = new ActionRowBuilder().addComponents(
        btn(`saldo_aprovar_${dep.id}`, "Aprovar", 3, "checker"),
        btn(`saldo_recusar_${dep.id}`, "Recusar", 4, "negative"),
    );
    await ch.send(res.main(
        texto(`-# Saldo > Aprovacao manual`),
        SEP,
        texto(`### ${E("pix_stamp_emoji")} Deposito aguardando aprovacao\n> **Usuario:** <@${dep.userId}> (\`${dep.userId}\`)\n> **Valor:** \`${fmt(dep.valor)}\`${dep.bonus > 0 ? ` + bonus \`${fmt(dep.bonus)}\`` : ""}\n> **Pedido:** \`${dep.id}\``),
    ).with({ components: [row] }));

    saldoDb.set(`depositos.${dep.id}.solicitado`, true);
    return interaction.reply({ content: `${E("checker")} Aviso enviado! Assim que um administrador confirmar, o saldo cai na sua conta.`, flags: [64] });
}

async function aprovarManual(interaction, client, depId) {
    const dep = saldoDb.get(`depositos.${depId}`);
    if (!dep) return erroEfemero(interaction, "Esse deposito ja foi finalizado ou expirou.");
    const ok = await aprovarDeposito(client, depId, { banco: "Pix manual", aprovadoPor: interaction.user.id });
    if (!ok) return erroEfemero(interaction, "Nao foi possivel aprovar (ja processado).");
    return interaction.update(res.main(
        texto(`### ${E("checker")} Deposito aprovado`),
        SEP,
        texto(`> **Usuario:** <@${dep.userId}>\n> **Valor:** \`${fmt(dep.valor)}\`\n> **Aprovado por:** ${interaction.user}`),
    ).with({ components: [] })).catch(() => {});
}

async function recusarManual(interaction, client, depId) {
    const dep = saldoDb.get(`depositos.${depId}`);
    if (!dep) return erroEfemero(interaction, "Esse deposito ja foi finalizado ou expirou.");
    saldoDb.delete(`depositos.${depId}`);
    await avisarCliente(client, depId, dep.userId, `${E("negative")} Deposito recusado`, "Um administrador nao confirmou o seu pagamento. Se voce pagou, fale com a administracao.");
    return interaction.update(res.main(
        texto(`### ${E("negative")} Deposito recusado`),
        SEP,
        texto(`> **Usuario:** <@${dep.userId}>\n> **Valor:** \`${fmt(dep.valor)}\`\n> **Recusado por:** ${interaction.user}`),
    ).with({ components: [] })).catch(() => {});
}

// ── Pagamento de carrinho com saldo ──────────────────────────────────────────
function valorDoCarrinho(c) {
    if (!c || !c.infos) return 0;
    if (c.infos.tipo === "jogo") return Number(c.infos.preco) * (Number(c.quantidadeselecionada) || 1);
    const campos = produtos.get(`${c.infos.produto}.Campos`);
    const item = campos ? campos.find((x) => x.Nome === c.infos.campo) : null;
    if (!item) return 0;
    let valor = item.valor * c.quantidadeselecionada;
    if (c.cupomadicionado) {
        const cupons = produtos.get(`${c.infos.produto}.Cupom`);
        const cupom = cupons ? cupons.find((x) => x.Nome === c.cupomadicionado) : null;
        if (cupom) valor = valor * (1 - cupom.desconto / 100);
    }
    return valor;
}

function botaoPagarSaldo(sempreVisivel = false) {
    const ativo = isAtivo();
    if (!ativo && !sempreVisivel) return null;
    let b;
    try { b = btn("saldo_pagar", "Saldo", 3, "_money_emoji"); }
    catch (e) {
        console.error("[Saldo] Falha ao montar o botao de pagar com saldo:", e.message);
        try { b = new ButtonBuilder().setCustomId("saldo_pagar").setLabel("Saldo").setStyle(2); } catch { return null; }
    }
    // Garante o emoji no botao: se o emoji personalizado do bot nao existir/for invalido, usa o Unicode.
    try { if (!b.data || !b.data.emoji) b.setEmoji("\u{1F4B0}"); } catch { /* emoji e enfeite */ }
    // Na tela de escolha da forma de pagamento o botao sempre aparece; com o sistema desligado ele fica cinza (desabilitado).
    if (!ativo) { try { b.setDisabled(true); } catch { /* segue */ } }
    return b;
}

// Coloca o botao "Saldo" numa linha de botoes (telas de pagamento automatico). Silencioso: nunca derruba a tela de pagamento.
function adicionarBotaoSaldo(row) {
    try {
        if (!row || !Array.isArray(row.components)) return row;
        if (row.components.length >= 5) return row;
        if (row.components.some((c) => (c.data && c.data.custom_id) === "saldo_pagar")) return row;
        const b = botaoPagarSaldo();
        if (b) row.addComponents(b);
    } catch (e) { console.error("[Saldo] Nao consegui adicionar o botao de saldo:", e.message); }
    return row;
}

// As telas de Pix automatico sao mensagens comuns (content/botoes) e nao podem virar Components V2 editando:
// nesse caso manda uma mensagem nova no canal e apaga a antiga. Se ja for V2, edita no lugar.
async function atualizarMensagem(interaction, payload) {
    const antiga = interaction.message;
    if (antiga && antiga.flags && typeof antiga.flags.has === "function" && antiga.flags.has(32768)) {
        return interaction.update(payload);
    }
    await interaction.deferUpdate().catch(() => {});
    const nova = await interaction.channel.send(payload);
    if (antiga) antiga.delete().catch(() => {});
    return nova;
}

function botaoEstorno(orderId) {
    if (!isAtivo()) return null;
    return btn(`saldo_estorno_${orderId}`, "Estornar como Saldo", 2, "_money_emoji");
}

async function pagarComSaldo(interaction, client) {
    if (!exigirAtivo(interaction)) return;
    const carrinho = carrinhos.get(interaction.channel.id);
    if (!carrinho || !carrinho.infos) return erroEfemero(interaction, "Carrinho nao encontrado.");
    if (carrinho.user?.id && carrinho.user.id !== interaction.user.id) return erroEfemero(interaction, "Somente o dono do carrinho pode pagar com saldo.");

    const valor = toCents(valorDoCarrinho(carrinho));
    if (!valor || valor <= 0) return erroEfemero(interaction, "Nao consegui calcular o valor do carrinho.");

    const saldo = getSaldo(interaction.user.id);
    if (saldo < valor) {
        const row = new ActionRowBuilder().addComponents(btn("saldo_add", "Adicionar Saldo", 3, "_add_emoji"));
        return interaction.reply(res.main(
            texto(`### ${E("negative")} Saldo insuficiente`),
            SEP,
            texto(`> **Valor do pedido:** \`${fmt(valor)}\`\n> **Seu saldo:** \`${fmt(saldo)}\`\n> **Faltam:** \`${fmt(valor - saldo)}\``),
        ).with({ components: [row], flags: [64] }));
    }

    const row = new ActionRowBuilder().addComponents(
        btn("saldo_confirmar", "Confirmar pagamento", 3, "checker"),
        btn("voltarcarrinho", "Voltar", 2, "_back_emoji"),
    );
    return atualizarMensagem(interaction, res.main(
        texto(`### ${E("_money_emoji")} Pagar com saldo`),
        SEP,
        texto(`> **Valor do pedido:** \`${fmt(valor)}\`\n> **Seu saldo:** \`${fmt(saldo)}\`\n> **Saldo apos a compra:** \`${fmt(saldo - valor)}\``),
    ).with({ components: [row] })).catch((e) => { console.error("[Saldo] Erro ao abrir a confirmacao:", e.message); return erroEfemero(interaction, "Nao consegui abrir o pagamento com saldo. Tente novamente."); });
}

const emCompra = new Set();

async function confirmarPagamentoSaldo(interaction, client) {
    if (!exigirAtivo(interaction)) return;
    const canalId = interaction.channel.id;
    if (emCompra.has(canalId)) return interaction.deferUpdate().catch(() => {});
    emCompra.add(canalId);

    try {
        await interaction.deferUpdate().catch(() => {});

        const carrinho = carrinhos.get(canalId);
        if (!carrinho || !carrinho.infos) return erroEfemero(interaction, "Carrinho nao encontrado.");
        if (carrinho.user?.id && carrinho.user.id !== interaction.user.id) return erroEfemero(interaction, "Somente o dono do carrinho pode pagar com saldo.");
        if (pedidos.get(canalId)) return; // ja pago

        const valor = toCents(valorDoCarrinho(carrinho));
        if (!valor || valor <= 0) return erroEfemero(interaction, "Nao consegui calcular o valor do carrinho.");

        const ok = debitar(interaction.user.id, valor, { tipo: "compra", desc: `Pedido ${canalId}` });
        if (!ok) return erroEfemero(interaction, "Saldo insuficiente.");

        const externalId = `SALDO_${canalId}_${Date.now()}`;
        try {
            pagamentos.set(`${canalId}.pagamentos`, { id: externalId, method: "saldo", data: Date.now() });
            const { concluirAprovacao } = require("./VerficarPagamento");
            await concluirAprovacao(client, { ID: canalId }, carrinho, { metodo: "saldo", banco: "Saldo", externalId });
            if (!pedidos.get(canalId)) throw new Error("pedido nao foi registrado");
        } catch (e) {
            console.error("[Saldo] Falha ao concluir compra com saldo:", e.message);
            if (!pedidos.get(canalId)) {
                creditar(interaction.user.id, valor, { tipo: "estorno", desc: `Falha no pedido ${canalId}` });
                try { pagamentos.delete(canalId); } catch {}
                return erroEfemero(interaction, "Nao foi possivel concluir o pagamento. Seu saldo foi devolvido, tente novamente.");
            }
        }

        await logar(client, [
            texto(`-# Saldo > Log`),
            SEP,
            texto(`### ${E("_cart_emoji")} Compra paga com saldo\n> **Usuario:** <@${interaction.user.id}> (\`${interaction.user.id}\`)\n> **Valor:** \`${fmt(valor)}\`\n> **Pedido:** \`${canalId}\``),
        ]);
    } finally {
        emCompra.delete(canalId);
    }
}

// Admin: devolve o valor de um pedido como saldo
async function estornarComoSaldo(interaction, client, orderId) {
    if (!isAtivo()) return erroEfemero(interaction, "Ative o sistema de saldo para estornar como saldo.");
    if (saldoDb.get(`estornos.${orderId}`)) return erroEfemero(interaction, "Esse pedido ja foi estornado como saldo.");

    const venda = estatisticas.fetchAll().map((x) => x.data).find((d) => d && d.id === orderId);
    if (!venda || !venda.userid) return erroEfemero(interaction, "Pedido ainda nao entregue/registrado. Estorne depois da entrega.");

    const cents = toCents(venda.valor);
    if (!cents || cents <= 0) return erroEfemero(interaction, "Valor do pedido invalido.");

    saldoDb.set(`estornos.${orderId}`, { por: interaction.user.id, em: Date.now(), valor: cents });
    creditar(venda.userid, cents, { tipo: "estorno", desc: `Estorno do pedido ${orderId}` });

    try {
        const u = await client.users.fetch(venda.userid);
        await u.send(res.main(
            texto(`### ${E("checker")} Estorno em saldo`),
            SEP,
            texto(`> **Valor:** \`${fmt(cents)}\`\n> **Saldo atual:** \`${fmt(getSaldo(venda.userid))}\``),
        ));
    } catch {}

    await interaction.update({ components: [] }).catch(() => {});
    return interaction.followUp({ content: `${E("checker")} \`${fmt(cents)}\` devolvidos como saldo para <@${venda.userid}>.`, flags: [64] });
}

// ── Painel do admin ──────────────────────────────────────────────────────────
async function PainelSaldo(interaction, client, voltarId = "painelconfigvendas") {
    const cfg = getCfg();
    const ativo = cfg.ativo === true;
    const { total, qtd } = totais();
    const prov = provedorAtual();
    const bonus = getBonusPct() > 0 ? `\`${getBonusPct()}% em depositos a partir de ${fmt(getBonusMin())}\`` : "`Desativado`";
    const logs = getCanalLogs();

    const row1 = new ActionRowBuilder().addComponents(
        btn("saldo_adm_toggle", ativo ? "Desligar Sistema" : "Ligar Sistema", ativo ? 4 : 3, ativo ? "desligado" : "ligado"),
        btn("saldo_adm_limites", "Limites", 2, "_settings_emoji"),
        btn("saldo_adm_bonus", "Bonus de Recarga", 2, "_star_emoji"),
    );
    const row2 = new ActionRowBuilder().addComponents(
        btn("saldo_adm_logs", "Canal de Logs", 2, "logss"),
        btn("saldo_adm_usuario", "Gerenciar Usuario", 1, "_people_emoji"),
        btn("saldo_adm_enviar", "Enviar Painel", 1, "_send_emoji"),
    );
    const row3 = new ActionRowBuilder().addComponents(
        btn("saldo_adm_descricao", "Descricao do Painel", 2, "_lapis_emoji"),
        btn(voltarId, "Voltar", 2, "_back_emoji"),
    );

    return responder(interaction, res.main(
        texto(`-# Painel > Sistema de Vendas > Saldo`),
        SEP,
        texto(`### ${E("_money_emoji")} Sistema de Saldo\nClientes adicionam saldo por PIX e usam nas compras da loja.`),
        SEP,
        texto([
            `> **Status:** ${ativo ? `${E("ligado")} Ligado` : `${E("desligado")} Desligado`}`,
            `> **Deposito minimo:** \`${fmt(getMin())}\``,
            `> **Deposito maximo:** \`${fmt(getMax())}\``,
            `> **Bonus de recarga:** ${bonus}`,
            `> **Canal de logs:** ${logs ? `<#${logs}>` : "`Nao definido`"}`,
            `> **Forma de deposito:** \`${prov ? NOME_PROVEDOR[prov] : "Nenhuma configurada"}\``,
            `> **Contas com saldo:** \`${qtd}\``,
            `> **Saldo em circulacao:** \`${fmt(total)}\``,
        ].join("\n")),
        SEP,
        texto(`-# Os depositos usam a mesma forma de pagamento do carrinho. Open Wallet, GoatPay, KavroPay, EvoPay, Mistic Pay, Mercado Pago e Pix manual sao compativeis.`),
    ).with({ components: [row1, row2, row3], flags: [64] }));
}

async function PainelUsuarioSaldo(interaction, client, uid) {
    const saldo = getSaldo(uid);
    const row = new ActionRowBuilder().addComponents(
        btn(`saldo_u_add_${uid}`, "Adicionar", 3, "_add_emoji"),
        btn(`saldo_u_rem_${uid}`, "Remover", 4, "_trash_emoji"),
        btn(`saldo_u_def_${uid}`, "Definir", 1, "_lapis_emoji"),
    );
    const row2 = new ActionRowBuilder().addComponents(btn("saldo_adm_voltar", "Voltar", 2, "_back_emoji"));

    return responder(interaction, res.main(
        texto(`-# Painel > Sistema de Vendas > Saldo > Usuario`),
        SEP,
        texto(`### ${E("_people_emoji")} <@${uid}>\n> **Saldo:** \`${fmt(saldo)}\``),
        SEP,
        texto(`**Ultimas movimentacoes**\n${linhasExtrato(uid, 8)}`),
    ).with({ components: [row, row2], flags: [64] }));
}

function modalValor(id, titulo, label, valorAtual = "") {
    const input = new TextInputBuilder().setCustomId("valor").setLabel(label.slice(0, 45)).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(12);
    if (valorAtual) input.setValue(valorAtual);
    return new ModalBuilder().setCustomId(id).setTitle(titulo.slice(0, 45)).addComponents(new ActionRowBuilder().addComponents(input));
}

const reaisTxt = (cents) => (Number(cents) / 100).toFixed(2).replace(".", ",");

// ── Roteador (customId comeca com "saldo_") ──────────────────────────────────
const ADMIN_PREFIXOS = ["saldo_adm_", "saldo_u_", "saldo_sel_", "saldo_modal_adm_", "saldo_modal_u_", "saldo_aprovar_", "saldo_recusar_", "saldo_estorno_"];

async function handle(interaction, client) {
    const cid = interaction.customId;

    if (ADMIN_PREFIXOS.some((p) => cid.startsWith(p)) && !(await ehAdmin(interaction.user.id))) {
        return erroEfemero(interaction, "Voce nao tem permissao para usar isso.");
    }

    // ----- Botoes -----
    if (interaction.isButton()) {
        // Cliente
        if (cid === "saldo_ver") { if (!exigirAtivo(interaction)) return; return verSaldo(interaction); }
        if (cid === "saldo_extrato") { if (!exigirAtivo(interaction)) return; return verExtrato(interaction); }
        if (cid === "saldo_add") { if (!exigirAtivo(interaction)) return; return abrirModalDeposito(interaction); }
        if (cid === "saldo_pagar") return pagarComSaldo(interaction, client);
        if (cid === "saldo_confirmar") return confirmarPagamentoSaldo(interaction, client);
        if (cid.startsWith("saldo_copia_")) return copiarCodigo(interaction, cid.slice("saldo_copia_".length));
        if (cid.startsWith("saldo_cancelar_")) return cancelarDeposito(interaction, client, cid.slice("saldo_cancelar_".length));
        if (cid.startsWith("saldo_paguei_")) return clientePagou(interaction, client, cid.slice("saldo_paguei_".length));

        // Aprovacao manual / estorno (admin)
        if (cid.startsWith("saldo_aprovar_")) return aprovarManual(interaction, client, cid.slice("saldo_aprovar_".length));
        if (cid.startsWith("saldo_recusar_")) return recusarManual(interaction, client, cid.slice("saldo_recusar_".length));
        if (cid.startsWith("saldo_estorno_")) return estornarComoSaldo(interaction, client, cid.slice("saldo_estorno_".length));

        // Painel admin
        if (cid === "saldo_adm_voltar") return PainelSaldo(interaction, client);
        // Aberto por Formas de Pagamentos: o Voltar retorna para la
        if (cid === "saldo_adm_fp") return PainelSaldo(interaction, client, "formasdepagamentos");
        if (cid === "saldo_adm_toggle") {
            configuracao.set(`${CFG}.ativo`, !isAtivo());
            return PainelSaldo(interaction, client);
        }
        if (cid === "saldo_adm_limites") {
            const modal = new ModalBuilder().setCustomId("saldo_modal_adm_limites").setTitle("Limites de deposito").addComponents(
                new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("min").setLabel("Deposito minimo (R$)").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(12).setValue(reaisTxt(getMin()))),
                new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("max").setLabel("Deposito maximo (R$)").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(12).setValue(reaisTxt(getMax()))),
            );
            return interaction.showModal(modal);
        }
        if (cid === "saldo_adm_descricao") {
            const input = new TextInputBuilder().setCustomId("descricao").setLabel("Descricao do painel de saldo").setStyle(TextInputStyle.Paragraph)
                .setRequired(false).setMaxLength(DESC_MAX)
                .setPlaceholder(`Vazio = padrao. Variaveis: {minimo} {maximo} {bonus}`);
            if (getDescricao()) input.setValue(getDescricao().slice(0, DESC_MAX));
            const modal = new ModalBuilder().setCustomId("saldo_modal_adm_descricao").setTitle("Descricao do painel").addComponents(new ActionRowBuilder().addComponents(input));
            return interaction.showModal(modal);
        }
        if (cid === "saldo_adm_bonus") {
            const modal = new ModalBuilder().setCustomId("saldo_modal_adm_bonus").setTitle("Bonus de recarga").addComponents(
                new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("percent").setLabel("Bonus em % (0 desativa)").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3).setValue(String(getBonusPct()))),
                new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("minimo").setLabel("Depositos a partir de (R$)").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(12).setValue(reaisTxt(getBonusMin()))),
            );
            return interaction.showModal(modal);
        }
        if (cid === "saldo_adm_logs" || cid === "saldo_adm_enviar") {
            const logs = cid === "saldo_adm_logs";
            const select = new ChannelSelectMenuBuilder()
                .setCustomId(logs ? "saldo_sel_logs" : "saldo_sel_enviar")
                .setPlaceholder(logs ? "Selecione o canal de logs" : "Selecione o canal do painel de saldo")
                .setChannelTypes(ChannelType.GuildText);
            return interaction.update(res.main(
                texto(`-# Painel > Sistema de Vendas > Saldo > ${logs ? "Canal de Logs" : "Enviar Painel"}`),
                SEP,
                texto(`### ${E(logs ? "logss" : "_send_emoji")} ${logs ? "Canal de logs" : "Enviar painel de saldo"}\n${logs ? "Depositos, compras com saldo e ajustes serao registrados aqui." : "O painel publico (Ver saldo, Adicionar saldo, Extrato) sera enviado no canal escolhido."}`),
            ).with({
                components: [new ActionRowBuilder().addComponents(select), new ActionRowBuilder().addComponents(btn("saldo_adm_voltar", "Voltar", 2, "_back_emoji"))],
                flags: [64],
            }));
        }
        if (cid === "saldo_adm_usuario") {
            const select = new UserSelectMenuBuilder().setCustomId("saldo_sel_usuario").setPlaceholder("Selecione o usuario");
            return interaction.update(res.main(
                texto(`-# Painel > Sistema de Vendas > Saldo > Usuario`),
                SEP,
                texto(`### ${E("_people_emoji")} Gerenciar usuario\nSelecione quem voce quer consultar ou ajustar o saldo.`),
            ).with({
                components: [new ActionRowBuilder().addComponents(select), new ActionRowBuilder().addComponents(btn("saldo_adm_voltar", "Voltar", 2, "_back_emoji"))],
                flags: [64],
            }));
        }
        for (const [prefixo, acao, titulo, label] of [
            ["saldo_u_add_", "add", "Adicionar saldo", "Valor a adicionar (R$)"],
            ["saldo_u_rem_", "rem", "Remover saldo", "Valor a remover (R$)"],
            ["saldo_u_def_", "def", "Definir saldo", "Novo saldo (R$)"],
        ]) {
            if (cid.startsWith(prefixo)) {
                const uid = cid.slice(prefixo.length);
                return interaction.showModal(modalValor(`saldo_modal_u_${acao}_${uid}`, titulo, label));
            }
        }
        return;
    }

    // ----- Selects -----
    if (interaction.isChannelSelectMenu()) {
        if (cid === "saldo_sel_logs") {
            configuracao.set(`${CFG}.canalLogs`, interaction.values[0]);
            return PainelSaldo(interaction, client);
        }
        if (cid === "saldo_sel_enviar") {
            try {
                const ch = await client.channels.fetch(interaction.values[0]);
                await ch.send(montarPainelPublico(interaction.guild?.name));
            } catch (e) {
                return erroEfemero(interaction, `Nao consegui enviar o painel: \`${e.message}\``);
            }
            await PainelSaldo(interaction, client);
            return interaction.followUp({ content: `${E("checker")} Painel de saldo enviado em <#${interaction.values[0]}>.`, flags: [64] }).catch(() => {});
        }
        return;
    }

    if (interaction.isUserSelectMenu()) {
        if (cid === "saldo_sel_usuario") return PainelUsuarioSaldo(interaction, client, interaction.values[0]);
        return;
    }

    // ----- Modais -----
    if (interaction.isModalSubmit()) {
        if (cid === "saldo_modal_add") return processarModalDeposito(interaction, client);

        if (cid === "saldo_modal_adm_limites") {
            const min = parseValor(interaction.fields.getTextInputValue("min"));
            const max = parseValor(interaction.fields.getTextInputValue("max"));
            if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min) {
                return erroEfemero(interaction, "Valores invalidos. O maximo precisa ser maior ou igual ao minimo. Exemplo: `5,00`.");
            }
            configuracao.set(`${CFG}.min`, min);
            configuracao.set(`${CFG}.max`, max);
            return PainelSaldo(interaction, client);
        }

        if (cid === "saldo_modal_adm_descricao") {
            const txt = String(interaction.fields.getTextInputValue("descricao") || "").trim();
            if (txt) configuracao.set(`${CFG}.descricao`, txt.slice(0, DESC_MAX));
            else configuracao.delete(`${CFG}.descricao`);
            await PainelSaldo(interaction, client);
            return interaction.followUp({ content: `${E("checker")} ${txt ? "Descricao do painel atualizada. Use **Enviar Painel** para postar a nova versao." : "Descricao restaurada para o padrao."}`, flags: [64] }).catch(() => {});
        }

        if (cid === "saldo_modal_adm_bonus") {
            const pct = parseInt(interaction.fields.getTextInputValue("percent"), 10);
            const minimo = parseValor(interaction.fields.getTextInputValue("minimo"));
            if (!Number.isInteger(pct) || pct < 0 || pct > 100 || !Number.isFinite(minimo)) {
                return erroEfemero(interaction, "Informe um percentual de 0 a 100 e um valor minimo valido (exemplo: `50,00`).");
            }
            configuracao.set(`${CFG}.bonusPercent`, pct);
            configuracao.set(`${CFG}.bonusMinimo`, minimo);
            return PainelSaldo(interaction, client);
        }

        if (cid.startsWith("saldo_modal_u_")) {
            const [, , , acao, uid] = cid.split("_");
            const valor = parseValor(interaction.fields.getTextInputValue("valor"));
            if (!Number.isFinite(valor) || (acao !== "def" && valor <= 0)) return erroEfemero(interaction, "Valor invalido. Exemplo: `25,00`.");

            const por = `${interaction.user.username}`;
            if (acao === "add") creditar(uid, valor, { tipo: "ajuste", desc: `Adicionado por ${por}` });
            else if (acao === "rem") {
                if (!debitar(uid, valor, { tipo: "ajuste", desc: `Removido por ${por}` })) return erroEfemero(interaction, "O usuario nao tem saldo suficiente para remover esse valor.");
            } else if (acao === "def") definirSaldo(uid, valor, `Definido por ${por}`);
            else return;

            await logar(client, [
                texto(`-# Saldo > Log`),
                SEP,
                texto(`### ${E("_settings_emoji")} Saldo ajustado\n> **Usuario:** <@${uid}> (\`${uid}\`)\n> **Acao:** \`${acao === "add" ? "Adicionar" : acao === "rem" ? "Remover" : "Definir"} ${fmt(valor)}\`\n> **Novo saldo:** \`${fmt(getSaldo(uid))}\`\n> **Admin:** ${interaction.user}`),
            ]);
            return PainelUsuarioSaldo(interaction, client, uid);
        }
    }
}

module.exports = {
    PainelSaldo,
    handle,
    iniciarAgendador,
    botaoPagarSaldo,
    adicionarBotaoSaldo,
    botaoEstorno,
    isAtivo,
    montarPainelPublico,
    // expostos para teste/uso interno
    getSaldo,
    creditar,
    debitar,
    definirSaldo,
    parseValor,
};
