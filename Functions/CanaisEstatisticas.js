/**
 * Canais de Estatisticas
 * /panel > Acoes Automaticas > Canais de Estatisticas
 *
 * Cria/atualiza canais de VOZ cujo nome mostra um numero do servidor
 * (vendas, faturado, entregas, clientes, membros, tickets, sorteios).
 * A atualizacao NAO e em tempo real: roda a cada X minutos (padrao 10),
 * porque o Discord limita a troca de nome de canal a 2 vezes por 10 minutos.
 *
 * Emojis: botoes, selects e textos do painel usam SOMENTE emojis do bot.
 * Nome do canal e emoji de personalizacao sao livres (Unicode ou ID/customizado).
 */

const {
    ActionRowBuilder,
    ButtonBuilder,
    StringSelectMenuBuilder,
    ChannelSelectMenuBuilder,
    ChannelType,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    PermissionFlagsBits,
} = require("discord.js");
const { eAutoBotao, eAuto } = require("./EmojiAuto");
const { configuracao, estatisticas, Temporario, sorteios, EmojisHelper } = require("../DataBaseJson");
const { res } = require("../res");

const CFG = "CanaisEstatisticas";
const INTERVALO_PADRAO = 10;      // minutos
const INTERVALO_MIN = 5;          // minutos
const INTERVALO_MAX = 60;         // minutos
const GUARDA_RENAME_MS = 5 * 60 * 1000; // limite do Discord: 2 renomeios / 10 min por canal

// ── Emojis do bot ────────────────────────────────────────────────────────────
const E = (n) => {
    const v = EmojisHelper.get(n);
    return (v && String(v).trim()) ? String(v).trim() : "";
};

// Objeto { id } para select menu (so emoji do bot)
function emojiObj(nome) {
    const m = String(EmojisHelper.get(nome) || "").match(/:(\d+)>/);
    return m ? { id: m[1] } : undefined;
}

function btn(id, label, style, emojiNome, disabled = false) {
    const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(!!disabled);
    const e = emojiNome ? E(emojiNome) : "";
    if (e) b.setEmoji(e); else b.setEmoji(eAutoBotao(b));
    return b;
}

// ── Metricas ─────────────────────────────────────────────────────────────────
const METRICAS = {
    vendas: {
        nome: "Vendas", emoji: "_cart_emoji", padrao: "Vendas: {valor}",
        desc: "Total de vendas aprovadas",
    },
    faturado: {
        nome: "Faturado", emoji: "_money_emoji", padrao: "Faturado: R$ {valor}",
        desc: "Total faturado em reais",
    },
    entregas: {
        nome: "Entregas", emoji: "entrega", padrao: "Entregas: {valor}",
        desc: "Total de produtos entregues",
    },
    clientes: {
        nome: "Clientes", emoji: "_people_emoji", padrao: "Clientes: {valor}",
        desc: "Clientes unicos que ja compraram",
    },
    membros: {
        nome: "Membros", emoji: "_multi_silueta_emoji", padrao: "Membros: {valor}",
        desc: "Membros do servidor",
    },
    tickets_resolvidos: {
        nome: "Tickets resolvidos", emoji: "_support_emoji", padrao: "Tickets resolvidos: {valor}",
        desc: "Tickets fechados pelo bot (conta a partir de agora)",
    },
    tickets_abertos: {
        nome: "Tickets abertos", emoji: "_ticket_emoji", padrao: "Tickets abertos: {valor}",
        desc: "Tickets em atendimento agora",
    },
    sorteios: {
        nome: "Sorteios feitos", emoji: "_star_emoji", padrao: "Sorteios feitos: {valor}",
        desc: "Sorteios finalizados",
    },
};
const CHAVES = Object.keys(METRICAS);

function lerVendas() {
    try {
        return estatisticas.fetchAll().map((x) => x && x.data).filter(Boolean);
    } catch { return []; }
}

const ehRobux = (d) => /^robux/i.test(String(d.produto || ""));

const CALC = {
    vendas: () => lerVendas().length,
    faturado: () => lerVendas().reduce((a, d) => a + (Number(d.valor) || 0), 0),
    // Robux: cada pedido conta 1 entrega (a "quantidade" dele e o total de Robux)
    entregas: () => lerVendas().reduce((a, d) => a + (ehRobux(d) ? 1 : (Number(d.quantidade) || 1)), 0),
    clientes: () => new Set(lerVendas().map((d) => d.userid).filter(Boolean)).size,
    membros: (guild) => Number(guild?.memberCount) || 0,
    tickets_resolvidos: () => Number(configuracao.get(`${CFG}.contadores.ticketsResolvidos`)) || 0,
    tickets_abertos: (guild, client) => {
        try {
            return Temporario.fetchAll().filter((x) => {
                const id = String(x.ID || "");
                return id.startsWith("ticket_owner_") && client.channels.cache.has(id.replace("ticket_owner_", ""));
            }).length;
        } catch { return 0; }
    },
    sorteios: () => {
        try {
            return sorteios.fetchAll().filter((x) => x.data && x.data.status === "finalizado").length;
        } catch { return 0; }
    },
};

function calcular(chave, guild, client) {
    try { return CALC[chave](guild, client); } catch { return 0; }
}

function formatar(chave, n) {
    if (chave === "faturado") {
        return Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return Number(n).toLocaleString("pt-BR");
}

// ── Emoji de personalizacao (livre: Unicode ou ID/customizado) ──────────────
function parseEmoji(txt) {
    const s = String(txt || "").trim();
    if (!s) return null;

    const custom = s.match(/^<(a?):(\w+):(\d{5,25})>$/);
    if (custom) return { tipo: "custom", raw: `<${custom[1]}:${custom[2]}:${custom[3]}>` };

    if (/^\d{17,25}$/.test(s)) return { tipo: "custom", raw: `<:e:${s}>` };

    const unicode = /\p{Extended_Pictographic}/u.test(s)
        || /[\u{1F1E6}-\u{1F1FF}]{2}/u.test(s)
        || /[0-9#*]\uFE0F?\u20E3/u.test(s);
    if (unicode && Array.from(s).length <= 8) return { tipo: "unicode", raw: s };

    return null;
}

// ── Config ───────────────────────────────────────────────────────────────────
function getCfg() { return configuracao.get(CFG) || {}; }
function getMetrica(chave) { return (getCfg().metricas || {})[chave] || {}; }
function setMetrica(chave, patch) {
    for (const [k, v] of Object.entries(patch)) {
        configuracao.set(`${CFG}.metricas.${chave}.${k}`, v);
    }
}
function intervaloAtual() {
    const v = Number(getCfg().intervalo);
    return v >= INTERVALO_MIN && v <= INTERVALO_MAX ? v : INTERVALO_PADRAO;
}

function montarNome(chave, valor) {
    const m = getMetrica(chave);
    const tpl = m.nome || METRICAS[chave].padrao;
    let nome = tpl.replace(/\{valor\}/gi, formatar(chave, valor));
    const em = parseEmoji(m.emoji);
    // Emoji customizado nao renderiza em nome de canal; so Unicode entra no nome.
    if (em && em.tipo === "unicode") nome = `${em.raw} ${nome}`;
    return Array.from(nome).slice(0, 100).join("");
}

// ── Atualizacao dos canais ───────────────────────────────────────────────────
async function atualizarMetrica(client, chave, { forcar = false } = {}) {
    const m = getMetrica(chave);
    if (!m.ativo || !m.canal) return { ok: false, motivo: "inativo" };

    const agora = Date.now();
    if (!forcar && agora - (Number(m.ultimaChecagem) || 0) < intervaloAtual() * 60 * 1000) {
        return { ok: true, pulou: true };
    }

    let canal;
    try {
        canal = await client.channels.fetch(m.canal);
    } catch (e) {
        if (e && (e.code === 10003 || e.status === 404)) {
            setMetrica(chave, { canal: null, ativo: false });
        }
        return { ok: false, motivo: "canal" };
    }
    if (!canal) return { ok: false, motivo: "canal" };

    setMetrica(chave, { ultimaChecagem: agora });

    const valor = calcular(chave, canal.guild, client);
    const nome = montarNome(chave, valor);
    if (canal.name === nome) return { ok: true, alterado: false };

    if (agora - (Number(m.ultimaAlteracao) || 0) < GUARDA_RENAME_MS) {
        return { ok: true, alterado: false, espera: true };
    }

    try {
        await canal.setName(nome, "Canais de estatisticas: atualizacao automatica");
        setMetrica(chave, { ultimaAlteracao: Date.now() });
        return { ok: true, alterado: true };
    } catch (e) {
        console.error(`[Canais Estatisticas] Falha ao renomear ${chave}:`, e.message);
        return { ok: false, motivo: "permissao" };
    }
}

async function atualizarTodas(client, { forcar = false } = {}) {
    const cfg = getCfg();
    if (!cfg.ativo) return;
    for (const chave of CHAVES) {
        try { await atualizarMetrica(client, chave, { forcar }); } catch (e) {
            console.error(`[Canais Estatisticas] Erro em ${chave}:`, e.message);
        }
    }
    configuracao.set(`${CFG}.ultimaAtualizacao`, Date.now());
}

let timer = null;
let rodando = false;
function iniciarAgendador(client) {
    if (timer) return;
    const tick = async () => {
        if (rodando) return;
        rodando = true;
        try { await atualizarTodas(client); } catch (e) {
            console.error("[Canais Estatisticas] Erro no agendador:", e.message);
        } finally { rodando = false; }
    };
    setTimeout(tick, 20 * 1000);
    timer = setInterval(tick, 60 * 1000);
    console.log("\x1b[36m[Canais Estatisticas]\x1b[35m Agendador iniciado.");
}

// ── Criacao de canais ────────────────────────────────────────────────────────
function overwritesTravados(guild) {
    return [{
        id: guild.roles.everyone.id,
        allow: [PermissionFlagsBits.ViewChannel],
        deny: [PermissionFlagsBits.Connect],
    }];
}

async function garantirCategoria(guild) {
    const cfg = getCfg();
    let cat = cfg.categoria ? guild.channels.cache.get(cfg.categoria) : null;
    if (cat) return cat;
    cat = await guild.channels.create({
        name: "Estatisticas",
        type: ChannelType.GuildCategory,
        position: 0,
        permissionOverwrites: overwritesTravados(guild),
        reason: "Canais de estatisticas",
    });
    configuracao.set(`${CFG}.categoria`, cat.id);
    return cat;
}

async function criarCanalMetrica(guild, client, chave) {
    const cat = await garantirCategoria(guild);
    const nome = montarNome(chave, calcular(chave, guild, client));
    const canal = await guild.channels.create({
        name: nome,
        type: ChannelType.GuildVoice,
        parent: cat.id,
        permissionOverwrites: overwritesTravados(guild),
        reason: `Canal de estatistica: ${METRICAS[chave].nome}`,
    });
    setMetrica(chave, {
        canal: canal.id,
        ativo: true,
        ultimaChecagem: Date.now(),
        ultimaAlteracao: Date.now(),
    });
    configuracao.set(`${CFG}.ativo`, true);
    return canal;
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

function textoEmojiPersonal(m) {
    const em = parseEmoji(m.emoji);
    return em ? em.raw : "";
}

// ── Painel principal ─────────────────────────────────────────────────────────
async function PainelCanaisEstatisticas(interaction, client, aviso = null) {
    const cfg = getCfg();
    const ativo = !!cfg.ativo;
    const intervalo = intervaloAtual();
    const categoria = cfg.categoria && interaction.guild?.channels.cache.has(cfg.categoria)
        ? `<#${cfg.categoria}>` : "`Nao criada`";
    const ultima = cfg.ultimaAtualizacao ? `<t:${Math.floor(cfg.ultimaAtualizacao / 1000)}:R>` : "`Ainda nao atualizou`";

    const linhas = CHAVES.map((k) => {
        const m = getMetrica(k);
        const on = m.ativo && m.canal;
        const pessoal = textoEmojiPersonal(m);
        const canal = m.canal ? `<#${m.canal}>` : "`Sem canal`";
        return `> ${on ? E("ligado") : E("desligado")} **${METRICAS[k].nome}** ${pessoal} - ${canal}`;
    }).join("\n");

    const opcoes = CHAVES.map((k) => {
        const o = { label: METRICAS[k].nome, value: k, description: METRICAS[k].desc.slice(0, 100) };
        const em = emojiObj(METRICAS[k].emoji);
        if (em) o.emoji = em; else o.emoji = eAuto("monitoramento");
        return o;
    });

    const comps = [
        { type: 10, content: `-# Painel > Acoes Automaticas > Canais de Estatisticas` },
        { type: 14 },
        { type: 10, content: `### ${E("_settings_emoji")} Canais de Estatisticas\nCrie canais de voz que mostram os numeros do seu servidor, como vendas, faturado, membros e tickets.` },
        { type: 14 },
        { type: 10, content: `> **Status:** ${ativo ? `${E("ligado")} Ligado` : `${E("desligado")} Desligado`}\n> **Atualiza a cada:** \`${intervalo} minutos\`\n> **Ultima atualizacao:** ${ultima}\n> **Categoria:** ${categoria}` },
        { type: 14 },
        { type: 10, content: `**Estatisticas**\n${linhas}` },
    ];
    if (aviso) comps.push({ type: 14 }, { type: 10, content: aviso });
    comps.push(
        { type: 14 },
        { type: 10, content: `-# O Discord limita a troca de nome de canal, por isso a atualizacao nao e em tempo real.` },
        {
            type: 1,
            components: [{
                type: 3,
                custom_id: "cest_sel_metrica",
                placeholder: "Selecione uma estatistica para configurar",
                options: opcoes,
            }],
        }
    );

    const row1 = new ActionRowBuilder().addComponents(
        btn("cest_toggle", ativo ? "Desligar Sistema" : "Ligar Sistema", ativo ? 4 : 3, ativo ? "desligado" : "ligado"),
        btn("cest_criar", "Criar Canais", 1, "_add_emoji"),
        btn("cest_atualizar", "Atualizar Agora", 2, "_change_emoji"),
    );
    const row2 = new ActionRowBuilder().addComponents(
        btn("cest_intervalo", "Intervalo", 2, "clock_emoji"),
        btn("voltarautomaticos", "Voltar", 2, "_back_emoji"),
    );

    return responder(interaction, res.main(...comps).with({ components: [row1, row2], flags: [64] }));
}

// ── Painel de uma estatistica ────────────────────────────────────────────────
async function PainelMetrica(interaction, client, chave) {
    const def = METRICAS[chave];
    const m = getMetrica(chave);
    const guild = interaction.guild;
    const valor = calcular(chave, guild, client);
    const tpl = m.nome || def.padrao;
    const pessoal = textoEmojiPersonal(m);

    const texto = [
        `> **Status:** ${m.ativo && m.canal ? `${E("ligado")} Ativo` : `${E("desligado")} Inativo`}`,
        `> **Canal:** ${m.canal ? `<#${m.canal}>` : "`Nao definido`"}`,
        `> **Nome do canal:** \`${tpl}\``,
        `> **Emoji de personalizacao:** ${pessoal || "`Nenhum`"}`,
        `> **Valor atual:** \`${formatar(chave, valor)}\``,
        `> **Previa do nome:** \`${montarNome(chave, valor)}\``,
    ].join("\n");

    const row1 = new ActionRowBuilder().addComponents(
        btn(`cest_m_toggle_${chave}`, m.ativo ? "Desativar" : "Ativar", m.ativo ? 4 : 3, m.ativo ? "desligado" : "ligado", !m.canal),
        btn(`cest_m_criar_${chave}`, "Criar Canal", 3, "_add_emoji"),
        btn(`cest_m_canal_${chave}`, "Escolher Canal", 2, "_folder_emoji"),
    );
    const row2 = new ActionRowBuilder().addComponents(
        btn(`cest_m_nome_${chave}`, "Editar Nome", 1, "_lapis_emoji"),
        btn(`cest_m_remover_${chave}`, "Desvincular Canal", 4, "_trash_emoji", !m.canal),
        btn("cest_voltar", "Voltar", 2, "_back_emoji"),
    );

    return responder(interaction, res.main(
        { type: 10, content: `-# Painel > Acoes Automaticas > Canais de Estatisticas > ${def.nome}` },
        { type: 14 },
        { type: 10, content: `### ${E(def.emoji)} ${def.nome}\n${def.desc}.` },
        { type: 14 },
        { type: 10, content: texto },
        { type: 14 },
        { type: 10, content: `-# Use {valor} no nome para mostrar o numero. No nome do canal e no emoji de personalizacao voce pode usar qualquer emoji Unicode. Emoji customizado (ID) aparece somente no painel, pois o Discord nao exibe emoji customizado em nome de canal.` },
    ).with({ components: [row1, row2], flags: [64] }));
}

async function PainelEscolherCanal(interaction, chave) {
    const def = METRICAS[chave];
    const select = new ChannelSelectMenuBuilder()
        .setCustomId(`cest_sel_canal_${chave}`)
        .setPlaceholder("Selecione um canal de voz")
        .setChannelTypes(ChannelType.GuildVoice);
    const voltar = new ActionRowBuilder().addComponents(btn(`cest_m_voltar_${chave}`, "Voltar", 2, "_back_emoji"));

    return responder(interaction, res.main(
        { type: 10, content: `-# Painel > Acoes Automaticas > Canais de Estatisticas > ${def.nome} > Canal` },
        { type: 14 },
        { type: 10, content: `### ${E("_folder_emoji")} Escolher canal de voz\nSelecione o canal de voz que vai mostrar **${def.nome}**. O nome dele sera trocado pelo bot.` },
    ).with({ components: [new ActionRowBuilder().addComponents(select), voltar], flags: [64] }));
}

async function PainelEscolherCriar(interaction) {
    const faltando = CHAVES.filter((k) => !getMetrica(k).canal);
    const voltar = new ActionRowBuilder().addComponents(btn("cest_voltar", "Voltar", 2, "_back_emoji"));

    if (!faltando.length) {
        return responder(interaction, res.main(
            { type: 10, content: `-# Painel > Acoes Automaticas > Canais de Estatisticas > Criar` },
            { type: 14 },
            { type: 10, content: `### ${E("checker")} Tudo criado\nTodas as estatisticas ja possuem um canal. Use o menu do painel para trocar ou desvincular algum.` },
        ).with({ components: [voltar], flags: [64] }));
    }

    const select = new StringSelectMenuBuilder()
        .setCustomId("cest_sel_criar")
        .setPlaceholder("Escolha quais canais criar")
        .setMinValues(1)
        .setMaxValues(faltando.length)
        .addOptions(faltando.map((k) => {
            const o = { label: METRICAS[k].nome, value: k, description: METRICAS[k].desc.slice(0, 100) };
            const em = emojiObj(METRICAS[k].emoji);
            if (em) o.emoji = em; else o.emoji = eAuto("monitoramento");
            return o;
        }));

    return responder(interaction, res.main(
        { type: 10, content: `-# Painel > Acoes Automaticas > Canais de Estatisticas > Criar` },
        { type: 14 },
        { type: 10, content: `### ${E("_add_emoji")} Criar canais\nEscolha quais estatisticas voce quer. O bot cria a categoria **Estatisticas** e um canal de voz para cada uma (ninguem consegue entrar neles).` },
    ).with({ components: [new ActionRowBuilder().addComponents(select), voltar], flags: [64] }));
}

// ── Modais ───────────────────────────────────────────────────────────────────
function modalNome(interaction, chave) {
    const m = getMetrica(chave);
    const modal = new ModalBuilder()
        .setCustomId(`cest_modal_nome_${chave}`)
        .setTitle(`Nome: ${METRICAS[chave].nome}`.slice(0, 45))
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("nome")
                    .setLabel("Nome do canal (use {valor})")
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setMaxLength(80)
                    .setValue((m.nome || METRICAS[chave].padrao).slice(0, 80))
            ),
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("emoji")
                    .setLabel("Emoji de personalizacao (opcional)")
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false)
                    .setMaxLength(60)
                    .setPlaceholder("Emoji Unicode, ID ou <:nome:id>. Vazio remove.")
                    .setValue(textoEmojiPersonal(m).slice(0, 60))
            ),
        );
    return interaction.showModal(modal);
}

function modalIntervalo(interaction) {
    const modal = new ModalBuilder()
        .setCustomId("cest_modal_intervalo")
        .setTitle("Intervalo de atualizacao")
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder()
                    .setCustomId("minutos")
                    .setLabel(`Minutos (${INTERVALO_MIN} a ${INTERVALO_MAX})`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setMaxLength(3)
                    .setValue(String(intervaloAtual()))
            ),
        );
    return interaction.showModal(modal);
}

// ── Roteador de interacoes (customId comeca com "cest_") ─────────────────────
const chaveDe = (cid, prefixo) => {
    const k = cid.slice(prefixo.length);
    return METRICAS[k] ? k : null;
};

async function handle(interaction, client) {
    const cid = interaction.customId;

    // ----- Botoes -----
    if (interaction.isButton()) {
        if (cid === "cest_voltar") return PainelCanaisEstatisticas(interaction, client);

        if (cid === "cest_toggle") {
            const novo = !getCfg().ativo;
            configuracao.set(`${CFG}.ativo`, novo);
            if (novo) atualizarTodas(client, { forcar: false }).catch(() => {});
            return PainelCanaisEstatisticas(interaction, client);
        }

        if (cid === "cest_criar") return PainelEscolherCriar(interaction);

        if (cid === "cest_atualizar") {
            await interaction.deferUpdate().catch(() => {});
            if (!getCfg().ativo) {
                return PainelCanaisEstatisticas(interaction, client, `${E("warn_emoji")} O sistema esta desligado. Ligue para atualizar os canais.`);
            }
            await atualizarTodas(client, { forcar: true });
            return PainelCanaisEstatisticas(interaction, client);
        }

        if (cid === "cest_intervalo") return modalIntervalo(interaction);

        let k;
        if ((k = chaveDe(cid, "cest_m_voltar_"))) return PainelMetrica(interaction, client, k);

        if ((k = chaveDe(cid, "cest_m_toggle_"))) {
            const m = getMetrica(k);
            if (!m.canal) return erroEfemero(interaction, "Defina um canal antes de ativar.");
            setMetrica(k, { ativo: !m.ativo });
            if (!m.ativo) {
                configuracao.set(`${CFG}.ativo`, true);
                atualizarMetrica(client, k, { forcar: true }).catch(() => {});
            }
            return PainelMetrica(interaction, client, k);
        }

        if ((k = chaveDe(cid, "cest_m_canal_"))) return PainelEscolherCanal(interaction, k);

        if ((k = chaveDe(cid, "cest_m_nome_"))) return modalNome(interaction, k);

        if ((k = chaveDe(cid, "cest_m_remover_"))) {
            setMetrica(k, { canal: null, ativo: false });
            return PainelMetrica(interaction, client, k);
        }

        if ((k = chaveDe(cid, "cest_m_criar_"))) {
            await interaction.deferUpdate().catch(() => {});
            if (getMetrica(k).canal) {
                await erroEfemero(interaction, "Essa estatistica ja tem um canal. Desvincule antes de criar outro.");
                return PainelMetrica(interaction, client, k);
            }
            try {
                await criarCanalMetrica(interaction.guild, client, k);
            } catch (e) {
                await erroEfemero(interaction, `Nao consegui criar o canal: \`${e.message}\`. Confira a permissao **Gerenciar Canais** do bot.`);
            }
            return PainelMetrica(interaction, client, k);
        }
        return;
    }

    // ----- Select menus -----
    if (interaction.isStringSelectMenu()) {
        if (cid === "cest_sel_metrica") {
            const k = interaction.values[0];
            if (!METRICAS[k]) return;
            return PainelMetrica(interaction, client, k);
        }

        if (cid === "cest_sel_criar") {
            await interaction.deferUpdate().catch(() => {});
            const erros = [];
            for (const k of interaction.values) {
                if (!METRICAS[k] || getMetrica(k).canal) continue;
                try {
                    await criarCanalMetrica(interaction.guild, client, k);
                } catch (e) {
                    erros.push(`> ${E("negative")} **${METRICAS[k].nome}:** \`${e.message}\``);
                }
            }
            const aviso = erros.length
                ? `**Alguns canais nao foram criados**\n${erros.join("\n")}\n-# Confira a permissao Gerenciar Canais do bot.`
                : null;
            return PainelCanaisEstatisticas(interaction, client, aviso);
        }
        return;
    }

    if (interaction.isChannelSelectMenu()) {
        const k = chaveDe(cid, "cest_sel_canal_");
        if (!k) return;
        const canalId = interaction.values[0];
        setMetrica(k, { canal: canalId, ativo: true, ultimaChecagem: 0 });
        configuracao.set(`${CFG}.ativo`, true);
        atualizarMetrica(client, k, { forcar: true }).catch(() => {});
        return PainelMetrica(interaction, client, k);
    }

    // ----- Modais -----
    if (interaction.isModalSubmit()) {
        if (cid === "cest_modal_intervalo") {
            const n = parseInt(interaction.fields.getTextInputValue("minutos"), 10);
            if (!Number.isInteger(n) || n < INTERVALO_MIN || n > INTERVALO_MAX) {
                return erroEfemero(interaction, `Informe um numero entre ${INTERVALO_MIN} e ${INTERVALO_MAX} minutos.`);
            }
            configuracao.set(`${CFG}.intervalo`, n);
            return PainelCanaisEstatisticas(interaction, client);
        }

        const k = chaveDe(cid, "cest_modal_nome_");
        if (k) {
            const nome = interaction.fields.getTextInputValue("nome").trim();
            const emojiTxt = (interaction.fields.getTextInputValue("emoji") || "").trim();

            if (!/\{valor\}/i.test(nome)) {
                return erroEfemero(interaction, "O nome precisa ter **{valor}** onde o numero vai aparecer. Exemplo: `Vendas: {valor}`.");
            }
            if (/<a?:\w+:\d+>/.test(nome)) {
                return erroEfemero(interaction, "O Discord nao exibe emoji customizado no nome de canal. Use um emoji Unicode no nome, ou coloque o emoji customizado no campo de emoji (aparece no painel).");
            }

            let emoji = "";
            if (emojiTxt) {
                const em = parseEmoji(emojiTxt);
                if (!em) return erroEfemero(interaction, "Emoji invalido. Use um emoji Unicode, o ID do emoji ou o formato `<:nome:id>`.");
                emoji = em.raw;
            }

            setMetrica(k, { nome, emoji, ultimaChecagem: 0 });
            if (getMetrica(k).canal && getMetrica(k).ativo) {
                atualizarMetrica(client, k, { forcar: true }).catch(() => {});
            }
            return PainelMetrica(interaction, client, k);
        }
    }
}

module.exports = {
    PainelCanaisEstatisticas,
    handle,
    iniciarAgendador,
    atualizarTodas,
    METRICAS,
};
