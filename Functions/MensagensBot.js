// ─────────────────────────────────────────────────────────────────────────────
// MENSAGENS DO BOT (personalizaveis em /panel > Personalizar > Mensagens do Bot)
//
// Aqui ficam:
//   1) o CATALOGO de mensagens secundarias do bot (ticket, carrinho, entrega, DMs...)
//   2) o armazenamento das personalizacoes (configuracao -> MensagensBot.<id>)
//   3) o construtor Components V2 usado por todas essas mensagens (montar)
//   4) as telas do painel (select menu, edicao, preview) e o roteador de interacoes
//
// Regras: somente Components V2 e somente emojis do proprio bot ({e:nome}).
// ─────────────────────────────────────────────────────────────────────────────
const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, MessageFlags } = require("discord.js");
const { eAutoRaw, eAuto } = require("./EmojiAuto");
const { configuracao, EmojisHelper } = require("../DataBaseJson");
const { res, container } = require("../res");
const ModoPublico = require("./ModoPublico");

const PREFIXO = "mbot_";
const FLAG_V2 = MessageFlags.IsComponentsV2;
const FLAG_EFEMERA = MessageFlags.Ephemeral;

// ───────────────────────────── helpers de emoji / componentes ─────────────────────────────

function E(nome) {
    try {
        const v = EmojisHelper.get(nome);
        return v && String(v).trim() ? String(v).trim() : "";
    } catch {
        return "";
    }
}

function emojiObj(nome) {
    const m = /^<(a?):([^:>]+):(\d+)>$/.exec(E(nome));
    return m ? { id: m[3], name: m[2], animated: m[1] === "a" } : undefined;
}

function btn({ id, label, estilo = 2, emoji, url, desabilitado = false }) {
    const b = { type: 2, style: url ? 5 : estilo, label: String(label).slice(0, 80) };
    if (url) b.url = url;
    else b.custom_id = id;
    const e = emoji ? emojiObj(emoji) : undefined;
    if (e) b.emoji = e; else b.emoji = eAutoRaw(b);
    if (desabilitado) b.disabled = true;
    return b;
}

function linha(...componentes) {
    return { type: 1, components: componentes.filter(Boolean) };
}

let _noop = 0;
function btnPreview(label, estilo = 2, emoji) {
    _noop += 1;
    return btn({ id: `${PREFIXO}noop_${_noop}`, label, estilo, emoji, desabilitado: true });
}

// ───────────────────────────── cores / urls / variaveis ─────────────────────────────

function hexValido(c) {
    return typeof c === "string" && /^#?[0-9a-fA-F]{6}$/.test(c.trim());
}

function normalizarHex(c) {
    const s = String(c).trim();
    return s.startsWith("#") ? s.toLowerCase() : `#${s.toLowerCase()}`;
}

function resolverCor(token) {
    if (hexValido(token)) return normalizarHex(token);
    const mapa = {
        principal: () => configuracao.get("Cores.Principal"),
        sucesso: () => configuracao.get("Cores.Sucesso"),
        erro: () => configuracao.get("Cores.Erro"),
    };
    const fallback = { principal: "#2b2d31", sucesso: "#7464ff", erro: "#ff0000" };
    if (mapa[token]) {
        const c = mapa[token]();
        return hexValido(c) ? normalizarHex(c) : fallback[token];
    }
    return "#2f3136";
}

function urlValida(u) {
    return typeof u === "string" && /^https?:\/\/\S+$/i.test(u.trim());
}

// {variavel} -> valor | {e:nome} -> emoji do bot. Passada unica (o valor inserido nao e reprocessado).
function aplicar(texto, vars = {}) {
    if (texto === undefined || texto === null) return "";
    return String(texto).replace(/\{(e:)?([A-Za-z0-9_]+)\}/g, (m, ehEmoji, chave) => {
        if (ehEmoji) return E(chave);
        if (Object.prototype.hasOwnProperty.call(vars, chave)) {
            const v = vars[chave];
            return v === undefined || v === null ? "" : String(v);
        }
        return m;
    });
}

// ───────────────────────────── CATALOGO ─────────────────────────────

const GRUPOS = {
    ticket: { nome: "Ticket", emoji: "ticketpanel" },
    carrinho: { nome: "Carrinho e Entrega", emoji: "_cart_emoji" },
    moderacao: { nome: "Moderacao", emoji: "_staff_emoji" },
    auth: { nome: "Verificacao (Auth)", emoji: "paneloauth02" },
};

const REGISTRO = {};
function definir(def) {
    REGISTRO[def.id] = def;
}

const CAMPOS_TODOS = ["titulo", "descricao", "rodape", "cor", "banner", "thumbnail"];
const CAMPOS_DM = ["titulo", "descricao", "rodape", "cor", "banner", "thumbnail"];
const CAMPOS_BOTAO = [...CAMPOS_DM, "botao"];

const V_MOD = {
    usuario: "Mencao do usuario punido",
    usuario_nome: "Nome do usuario punido",
    servidor: "Nome do servidor",
    motivo: "Motivo informado pelo moderador",
    moderador: "Nome do moderador",
};

// ── TICKET ──
definir({
    id: "ticket_aberto",
    grupo: "ticket",
    nome: "Abertura do ticket",
    quando: "Enviada dentro do topico assim que um membro abre um ticket (com os botoes de atendimento).",
    campos: CAMPOS_TODOS,
    opcional: false,
    variaveis: {
        usuario: "Mencao de quem abriu o ticket",
        usuario_nome: "Nome de quem abriu o ticket",
        avatar_usuario: "URL do avatar de quem abriu o ticket",
        categoria: "Nome da categoria do ticket",
        descricao_categoria: "Descricao configurada na categoria do ticket",
        descricao_categoria_bloco: "Descricao da categoria ja em citacao (so aparece se a categoria tiver descricao)",
        staff_responsavel: "Staff que assumiu o ticket (ou 'Nenhum staff assumiu')",
        servidor: "Nome do servidor",
        icone_servidor: "URL do icone do servidor",
    },
    exemplo: {
        categoria: "Suporte",
        descricao_categoria: "Aguarde um momento, nossa equipe ja ira lhe atender.",
        descricao_categoria_bloco: "",
        staff_responsavel: "Nenhum staff assumiu",
    },
    padrao: {
        titulo: "Ticket Aberto",
        descricao: "Olá {usuario}, a equipe de atendimento já foi informada da abertura do seu ticket. Enquanto aguarda um staff, sinta-se à vontade para informar seu problema.{descricao_categoria_bloco}",
        rodape: "",
        cor: "neutra",
        banner: "",
        thumbnail: "",
    },
    linhasFora: true,
    extrasExemplo: () => [{
        type: 10,
        content: `${E("perfil")} **Criado por**\nVoce\n\n${E("_staff_emoji")} **Staff responsável**\n\`Nenhum staff assumiu\`\n\n${E("_folder_emoji")} **Categoria**\n\`Suporte\``,
    }],
    linhasExemplo: () => [
        linha(btnPreview("Assumir Ticket", 3, "concluido"), btnPreview("Fechar Ticket", 4, "_trash_emoji")),
        linha(btnPreview("Painel do Atendente", 2, "_staff_emoji"), btnPreview("Painel do Usuário", 2, "perfil")),
        linha(btnPreview("Informações", 2, "informacao")),
    ],
});

definir({
    id: "ticket_chamar_staff",
    grupo: "ticket",
    nome: "Cliente chamou a staff",
    quando: "Enviada no topico quando o cliente clica em Chamar Staff dentro do ticket.",
    campos: ["titulo", "descricao", "rodape", "cor"],
    opcional: false,
    variaveis: {
        usuario: "Mencao de quem chamou a staff",
        usuario_nome: "Nome de quem chamou a staff",
        alvo: "Mencao do cargo de suporte (ou do staff que assumiu o ticket)",
        servidor: "Nome do servidor",
    },
    exemplo: { alvo: "@Suporte" },
    padrao: {
        titulo: "",
        descricao: "{e:_notify_emoji} {usuario} esta solicitando atendimento. {alvo}",
        rodape: "",
        cor: "neutra",
        banner: "",
        thumbnail: "",
    },
});

definir({
    id: "ticket_lembrar_dm",
    grupo: "ticket",
    nome: "Lembrete de ticket pendente (DM)",
    quando: "Enviada na DM do cliente quando a staff clica em Lembrar Usuario.",
    campos: CAMPOS_BOTAO,
    opcional: false,
    variaveis: {
        saudacao: "Bom dia, Boa tarde ou Boa noite (horario de Brasilia)",
        usuario: "Mencao do dono do ticket",
        usuario_nome: "Nome do dono do ticket",
        servidor: "Nome do servidor",
        icone_servidor: "URL do icone do servidor",
    },
    exemplo: { saudacao: "Boa tarde" },
    padrao: {
        titulo: "{e:_notify_emoji} Ticket Pendente",
        descricao: "{saudacao} {usuario}, voce possui um ticket pendente de resposta; se nao for respondido, podera ser fechado.",
        rodape: "{servidor}",
        cor: "principal",
        banner: "",
        thumbnail: "",
        botao: "Ir para o Ticket",
    },
    botaoPreview: true,
});

definir({
    id: "ticket_fechado_dm",
    grupo: "ticket",
    nome: "Ticket fechado (DM do cliente)",
    quando: "Enviada na DM do cliente quando o ticket e encerrado (com o transcript anexado).",
    campos: CAMPOS_TODOS,
    opcional: true,
    variaveis: {
        categoria: "Nome da categoria do ticket",
        fechado_por: "Quem fechou o ticket",
        data: "Data e hora do fechamento",
        motivo: "Motivo do fechamento (pode ficar vazio)",
        motivo_bloco: "Bloco 'Motivo' pronto (so aparece se houver motivo)",
        usuario: "Mencao do dono do ticket",
        servidor: "Nome do servidor",
        icone_servidor: "URL do icone do servidor",
    },
    exemplo: { categoria: "Suporte", fechado_por: "Atendente", data: "<t:1767225600:f>", motivo: "", motivo_bloco: "" },
    padrao: {
        titulo: "{e:_trash_emoji} Ticket Fechado",
        descricao: "> Seu ticket de **{categoria}** foi encerrado.\n\n**Fechado por**\n{fechado_por}\n\n**Data**\n{data}{motivo_bloco}",
        rodape: "O transcript completo do atendimento esta anexado abaixo.",
        cor: "neutra",
        banner: "",
        thumbnail: "",
    },
});

definir({
    id: "ticket_fechado_log",
    grupo: "ticket",
    nome: "Ticket fechado (log da staff)",
    quando: "Enviada no canal de logs de ticket quando um ticket e fechado (com o transcript).",
    campos: CAMPOS_TODOS,
    opcional: true,
    variaveis: {
        categoria: "Nome da categoria do ticket",
        fechado_por: "Mencao de quem fechou",
        fechado_por_id: "ID de quem fechou",
        usuario: "Mencao do dono do ticket",
        canal: "Nome do topico do ticket",
        mensagens: "Quantidade de mensagens registradas",
        motivo_linha: "Linha 'Motivo' pronta (so aparece se houver motivo)",
        data: "Data e hora do fechamento",
        servidor: "Nome do servidor",
    },
    exemplo: { categoria: "Suporte", fechado_por_id: "000000000000000000", canal: "Suporte-usuario", mensagens: "12", motivo_linha: "", data: "<t:1767225600:f>" },
    padrao: {
        titulo: "{e:_trash_emoji} Ticket Fechado: {categoria}",
        descricao: "Fechado por {fechado_por} `({fechado_por_id})`\n**Usuario:** {usuario}\n**Canal:** `{canal}`\n**Mensagens registradas:** {mensagens}{motivo_linha}",
        rodape: "{data}",
        cor: "#ff0000",
        banner: "",
        thumbnail: "",
    },
});

// ── VERIFICACAO (AUTH) ──
// Mensagem publica enviada no canal escolhido em /panel > Flux Cloud > Auth > Enviar Verificacao.
// Embed ou Container: definido em Personalizar > Paineis Publicos > Painel de verificacao.
definir({
    id: "auth_verificacao",
    grupo: "auth",
    nome: "Painel de verificacao (Auth)",
    quando: "Mensagem publica enviada no canal escolhido, com o botao para o membro se verificar.",
    trilha: "Painel > Flux Cloud > Auth > Mensagem de Verificacao",
    voltarId: "auth02_voltar_painel",
    campos: CAMPOS_BOTAO,
    opcional: false,
    variaveis: {
        servidor: "Nome do servidor",
        cargo: "Mencao do cargo de verificado (se ja configurado)",
        icone_servidor: "Link do icone do servidor (usado na miniatura)",
    },
    exemplo: { cargo: "@Verificado" },
    padrao: {
        titulo: "{e:checker} Verificacao",
        descricao: "> Para liberar o acesso completo ao **{servidor}**, confirme a sua conta no botao abaixo.\n> Ao concluir, voce recebe o cargo {cargo} em poucos segundos.",
        rodape: "{servidor} | Verificacao segura",
        cor: "principal",
        banner: "",
        thumbnail: "{icone_servidor}",
        botao: "Verificar-se",
    },
    botaoPreview: true,
});

// ── CARRINHO / ENTREGA ──
definir({
    id: "verificacao_obrigatoria",
    grupo: "carrinho",
    nome: "Verificacao obrigatoria para comprar",
    quando: "Enviada quando o membro tenta comprar sem estar verificado (se a verificacao for obrigatoria).",
    campos: CAMPOS_BOTAO,
    opcional: false,
    variaveis: { usuario: "Mencao do membro", usuario_nome: "Nome do membro", servidor: "Nome do servidor" },
    exemplo: {},
    padrao: {
        titulo: "{e:aviso} Verificacao nao Detectada",
        descricao: "> Este servidor requer que os membros estejam verificados para realizar compras. Clique no botao abaixo e, apos concluir a verificacao, tente comprar o produto novamente.",
        rodape: "Sistema de Seguranca",
        cor: "neutra",
        banner: "",
        thumbnail: "",
        botao: "Clique aqui para se verificar",
    },
    botaoPreview: true,
    extrasExemplo: () => [{ type: 10, content: "-# Aviso de autorizacao do sistema de verificacao (texto fixo)." }],
});

definir({
    id: "carrinho_dm",
    grupo: "carrinho",
    nome: "Carrinho criado (DM)",
    quando: "Enviada na DM do cliente quando ele abre um carrinho.",
    campos: CAMPOS_BOTAO,
    opcional: true,
    variaveis: {
        usuario: "Mencao do cliente",
        usuario_nome: "Nome do cliente",
        produto: "Produto e campo (ou nome do jogo) do carrinho",
        servidor: "Nome do servidor",
        icone_servidor: "URL do icone do servidor",
    },
    exemplo: { produto: "Produto Exemplo - Plano Mensal" },
    padrao: {
        titulo: "{e:_cart_emoji} Carrinho Criado com Sucesso!",
        descricao: "Seu carrinho foi criado com sucesso e os seus produtos ja estao nele. Verifique os detalhes abaixo.\n\n**Informacoes do Pedido**\n> `{produto}`",
        rodape: "{servidor} | Entrega automatica apos pagamento",
        cor: "neutra",
        banner: "",
        thumbnail: "{icone_servidor}",
        botao: "Ir para o carrinho",
    },
    botaoPreview: true,
});

definir({
    id: "carrinho_inatividade_aviso",
    grupo: "carrinho",
    nome: "Aviso de inatividade no carrinho (DM)",
    quando: "Enviada na DM apos 10 minutos de inatividade no carrinho.",
    campos: CAMPOS_TODOS,
    opcional: true,
    variaveis: { usuario: "Mencao do cliente", usuario_nome: "Nome do cliente", servidor: "Nome do servidor", icone_servidor: "URL do icone do servidor" },
    exemplo: {},
    padrao: {
        titulo: "{e:warn_emoji} Inatividade Detectada no Carrinho",
        descricao: "Seu carrinho esta aberto ha **10 minutos** sem atividade.\n\n> Retorne ao carrinho para continuar a compra.\n> **Se nao houver atividade em 2 minutos, o carrinho sera fechado automaticamente.**",
        rodape: "{servidor}",
        cor: "erro",
        banner: "",
        thumbnail: "",
    },
});

definir({
    id: "carrinho_inatividade_fechado",
    grupo: "carrinho",
    nome: "Carrinho fechado por inatividade (DM)",
    quando: "Enviada na DM quando o carrinho e fechado automaticamente (12 minutos sem atividade).",
    campos: CAMPOS_TODOS,
    opcional: true,
    variaveis: { usuario: "Mencao do cliente", usuario_nome: "Nome do cliente", servidor: "Nome do servidor", icone_servidor: "URL do icone do servidor" },
    exemplo: {},
    padrao: {
        titulo: "{e:negative} Carrinho Fechado por Inatividade",
        descricao: "Seu carrinho foi **fechado por inatividade** (12 minutos sem atividade).\n\n> Voce pode abrir um novo carrinho a qualquer momento para continuar.",
        rodape: "{servidor}",
        cor: "erro",
        banner: "",
        thumbnail: "",
    },
});

const V_PEDIDO = {
    usuario: "Mencao do cliente",
    usuario_nome: "Nome do cliente",
    pedido: "Numero do pedido",
    item: "Resumo do item (ex: 2x Produto - Campo)",
    quantidade: "Quantidade comprada",
    produto: "Nome do produto",
    campo: "Nome do campo/variacao",
    valor: "Valor pago (ex: 19,90)",
    servidor: "Nome do servidor",
    icone_servidor: "URL do icone do servidor",
};
const EX_PEDIDO = { pedido: "123456", item: "1x Produto Exemplo - Plano Mensal", quantidade: "1", produto: "Produto Exemplo", campo: "Plano Mensal", valor: "19,90" };

definir({
    id: "pagamento_confirmado",
    grupo: "carrinho",
    nome: "Pagamento confirmado (entrega manual)",
    quando: "Enviada no carrinho quando o pagamento e aprovado e a entrega depende da equipe.",
    campos: CAMPOS_TODOS,
    opcional: false,
    variaveis: V_PEDIDO,
    exemplo: EX_PEDIDO,
    padrao: {
        titulo: "{e:checker} Pagamento Confirmado",
        descricao: "{usuario} aguarde a entrega, ela sera realizada nesse mesmo canal.\n\n**Pedido:** `#{pedido}`\n**Detalhes:** `{item} | R$ {valor}`\n**Status:** Pagamento confirmado, aguardando entrega",
        rodape: "{servidor}",
        cor: "principal",
        banner: "",
        thumbnail: "",
    },
});

definir({
    id: "entrega_dm",
    grupo: "carrinho",
    nome: "Produto entregue (DM)",
    quando: "Enviada na DM do cliente com o produto, logo apos a aprovacao do pagamento.",
    campos: CAMPOS_TODOS,
    opcional: false,
    variaveis: V_PEDIDO,
    exemplo: EX_PEDIDO,
    padrao: {
        titulo: "{e:caixagrande} Pedido #{pedido}",
        descricao: "Seu pedido foi entregue com sucesso, obrigado pela compra!\n\n**Carrinho**\n`{item}`\n\n**Valor pago**\n`R$ {valor}`",
        rodape: "{servidor}",
        cor: "sucesso",
        banner: "",
        thumbnail: "{icone_servidor}",
    },
    extrasExemplo: () => [{ type: 10, content: "**Segue abaixo seus produtos:**\nlogin@exemplo.com:senha123" }],
    linhasExemplo: () => [
        linha(btnPreview("Avisar atualizacoes de estoque", 1, "_notify_emoji")),
        linha(btnPreview("Copiar produto entregue", 1, "_mail_emoji")),
        linha(btn({ id: `${PREFIXO}noop_link`, label: "Comprar novamente", desabilitado: true })),
    ],
});

definir({
    id: "entrega_aviso_carrinho",
    grupo: "carrinho",
    nome: "Aviso de entrega no carrinho",
    quando: "Enviada no carrinho avisando o cliente para verificar a DM com o pedido.",
    campos: CAMPOS_BOTAO,
    opcional: false,
    variaveis: {
        usuario: "Mencao do cliente",
        usuario_nome: "Nome do cliente",
        pedido: "Numero do pedido",
        exclusao: "Tempo restante ate o carrinho ser excluido (contagem regressiva)",
        servidor: "Nome do servidor",
    },
    exemplo: { pedido: "123456", exclusao: "<t:1767225600:R>" },
    padrao: {
        titulo: "",
        descricao: "{e:caixagrande} Entrega realizada! Verifique seu privado, esse carrinho sera excluido {exclusao}",
        rodape: "",
        cor: "sucesso",
        banner: "",
        thumbnail: "",
        botao: "Ir para o pedido entregue",
    },
    botaoPreview: true,
});

definir({
    id: "entrega_fallback",
    grupo: "carrinho",
    nome: "Entrega no carrinho (DM fechada)",
    quando: "Enviada no carrinho quando nao foi possivel mandar o pedido na DM do cliente.",
    campos: CAMPOS_TODOS,
    opcional: false,
    variaveis: V_PEDIDO,
    exemplo: EX_PEDIDO,
    padrao: {
        titulo: "{e:_cart_emoji} Entrega realizada!",
        descricao: "{usuario} nao foi possivel enviar seu pedido na sua DM, entao ele foi anexado abaixo, esse ticket sera excluido.\n\n**Pedido:** `#{pedido}`\n**Detalhes:** `{item} | R$ {valor}`",
        rodape: "{servidor}",
        cor: "sucesso",
        banner: "",
        thumbnail: "",
    },
    extrasExemplo: () => [{ type: 10, content: "**Segue abaixo seus produtos:**\nlogin@exemplo.com:senha123" }],
});

definir({
    id: "feedback_dm",
    grupo: "carrinho",
    nome: "Pedido de feedback (DM)",
    quando: "Enviada na DM do cliente 1 minuto depois da entrega, convidando para deixar um feedback.",
    campos: CAMPOS_BOTAO,
    opcional: true,
    variaveis: { usuario: "Mencao do cliente", usuario_nome: "Nome do cliente", servidor: "Nome do servidor", icone_servidor: "URL do icone do servidor" },
    exemplo: {},
    padrao: {
        titulo: "",
        descricao: "Ola {usuario}, esperamos que esteja aproveitando sua compra!",
        rodape: "{servidor}",
        cor: "principal",
        banner: "",
        thumbnail: "",
        botao: "Deixar meu feedback",
    },
    botaoPreview: true,
});

// ── MODERACAO (DMs) ──
function definirModDM({ id, nome, quando, titulo, descricao, cor = "erro", extraVars = {}, exemplo = {} }) {
    definir({
        id,
        grupo: "moderacao",
        nome,
        quando,
        campos: CAMPOS_TODOS,
        opcional: true,
        variaveis: { ...V_MOD, ...extraVars },
        exemplo: { motivo: "Descumprimento das regras", moderador: "Moderador", ...exemplo },
        padrao: { titulo, descricao, rodape: "", cor, banner: "", thumbnail: "" },
    });
}

definirModDM({
    id: "mod_warn_dm",
    nome: "Aviso (warn) aplicado",
    quando: "DM enviada ao usuario quando recebe um aviso com /warn.",
    titulo: "{e:negative} Voce recebeu um aviso",
    descricao: "Voce recebeu um **aviso** no servidor **{servidor}**.\n\n**Motivo:** {motivo}\n**Total de avisos:** {total_avisos}",
    extraVars: { total_avisos: "Quantidade total de avisos do usuario" },
    exemplo: { total_avisos: "1" },
});
definirModDM({
    id: "mod_mute_dm",
    nome: "Silenciamento (mute)",
    quando: "DM enviada ao usuario quando e silenciado com /mute.",
    titulo: "{e:negative} Voce foi silenciado",
    descricao: "Voce foi **silenciado** no servidor **{servidor}** por `{duracao}`.\n\n**Motivo:** {motivo}",
    extraVars: { duracao: "Duracao do silenciamento" },
    exemplo: { duracao: "1 hora" },
});
definirModDM({
    id: "mod_unmute_dm",
    nome: "Silenciamento removido (unmute)",
    quando: "DM enviada ao usuario quando o silenciamento e removido com /unmute.",
    titulo: "{e:checker} Silenciamento removido",
    descricao: "Seu silenciamento foi removido no servidor **{servidor}**.\n\n**Motivo:** {motivo}",
    cor: "sucesso",
});
definirModDM({
    id: "mod_kick_dm",
    nome: "Expulsao (kick)",
    quando: "DM enviada ao usuario quando e expulso com /kick.",
    titulo: "{e:negative} Voce foi expulso",
    descricao: "Voce foi **expulso** do servidor **{servidor}**.\n\n**Motivo:** {motivo}",
});
definirModDM({
    id: "mod_ban_dm",
    nome: "Banimento (ban)",
    quando: "DM enviada ao usuario quando e banido com /ban.",
    titulo: "{e:negative} Voce foi banido",
    descricao: "Voce foi **banido** do servidor **{servidor}**.\n\n**Motivo:** {motivo}",
});
definirModDM({
    id: "mod_tempban_dm",
    nome: "Banimento temporario (tempban)",
    quando: "DM enviada ao usuario quando e banido temporariamente com /tempban.",
    titulo: "{e:negative} Voce foi banido temporariamente",
    descricao: "Voce foi **banido temporariamente** do servidor **{servidor}** por `{duracao}`.\n\n**Motivo:** {motivo}",
    extraVars: { duracao: "Duracao do banimento" },
    exemplo: { duracao: "7 dias" },
});
definirModDM({
    id: "mod_softban_dm",
    nome: "Softban",
    quando: "DM enviada ao usuario quando recebe um softban com /softban.",
    titulo: "{e:negative} Voce recebeu um softban",
    descricao: "Voce recebeu um **softban** no servidor **{servidor}**.\n\n**Motivo:** {motivo}",
});

// ───────────────────────────── armazenamento ─────────────────────────────

const chaveDb = (id) => `MensagensBot.${id}`;

function lerSalvo(id) {
    const salvo = configuracao.get(chaveDb(id));
    return salvo && typeof salvo === "object" ? { ...salvo } : {};
}

function obter(id) {
    const r = REGISTRO[id];
    if (!r) return null;
    const salvo = lerSalvo(id);
    const cfg = { ...r.padrao };
    for (const campo of [...CAMPOS_BOTAO]) {
        if (Object.prototype.hasOwnProperty.call(salvo, campo) && typeof salvo[campo] === "string") cfg[campo] = salvo[campo];
    }
    cfg.ativo = salvo.ativo === false ? false : true;
    return cfg;
}

function ativa(id) {
    const cfg = obter(id);
    return !cfg || cfg.ativo !== false;
}

function personalizada(id) {
    return Object.keys(lerSalvo(id)).length > 0;
}

function salvarCampo(id, campo, valor) {
    const atual = lerSalvo(id);
    if (valor === undefined) delete atual[campo];
    else atual[campo] = valor;
    if (Object.keys(atual).length === 0) configuracao.delete(chaveDb(id));
    else configuracao.set(chaveDb(id), atual);
}

function restaurar(id) {
    configuracao.delete(chaveDb(id));
}

// ───────────────────────────── construtor Components V2 ─────────────────────────────

function contarTexto(comps) {
    let total = 0;
    const visitar = (c) => {
        if (!c || typeof c !== "object") return;
        if (c.type === 10 && typeof c.content === "string") total += c.content.length;
        if (Array.isArray(c.components)) c.components.forEach(visitar);
    };
    comps.forEach(visitar);
    return total;
}

/**
 * Monta a mensagem em Components V2.
 * @param {string} id    id no catalogo
 * @param {object} vars  variaveis ({usuario}, {servidor}, ...)
 * @param {object} opts  extras:   componentes V2 inseridos entre a descricao e o banner
 *                       rows:     action rows (JSON) colocadas dentro do container
 *                       rowsFora: action rows (JSON) colocadas depois do container
 *                       modo:     'embed' | 'container' (padrao: configurado em Paineis Publicos)
 *                       antes:    componentes de topo (ex: texto com mencoes) colocados antes do container
 *                       banner / corPadrao: valores usados quando nada foi personalizado
 *                       files / ephemeral
 */
function montar(id, vars = {}, opts = {}) {
    const r = REGISTRO[id];
    if (!r) throw new Error(`[MensagensBot] mensagem desconhecida: ${id}`);
    const cfg = obter(id);
    const t = (s) => aplicar(s, vars).trim();

    const titulo = t(cfg.titulo).slice(0, 256);
    let descricao = t(cfg.descricao).slice(0, 3500);
    const rodape = t(cfg.rodape).replace(/\s*\n\s*/g, " ").slice(0, 300);

    let banner = t(cfg.banner);
    if (!urlValida(banner)) banner = urlValida(opts.banner) ? opts.banner.trim() : "";
    let thumb = t(cfg.thumbnail);
    if (!urlValida(thumb)) thumb = "";

    const salvo = lerSalvo(id);
    const corBase = hexValido(salvo.cor) ? salvo.cor : (opts.corPadrao && hexValido(opts.corPadrao) ? opts.corPadrao : cfg.cor);
    const cor = resolverCor(corBase);

    const montarComps = (desc) => {
        const comps = [];
        if (thumb && (titulo || desc)) {
            comps.push({
                type: 9,
                components: [{ type: 10, content: [titulo ? `## ${titulo}` : "", desc].filter(Boolean).join("\n") }],
                accessory: { type: 11, media: { url: thumb }, spoiler: false },
            });
        } else {
            if (titulo) comps.push({ type: 10, content: `## ${titulo}` });
            if (titulo && desc) comps.push({ type: 14 });
            if (desc) comps.push({ type: 10, content: desc });
        }
        if (Array.isArray(opts.extras) && opts.extras.length) {
            if (comps.length) comps.push({ type: 14 });
            comps.push(...opts.extras);
        }
        if (banner) {
            if (comps.length) comps.push({ type: 14 });
            comps.push({ type: 12, items: [{ media: { url: banner }, spoiler: false }] });
        }
        if (rodape) {
            if (comps.length) comps.push({ type: 14 });
            comps.push({ type: 10, content: `-# ${rodape}` });
        }
        if (Array.isArray(opts.rows) && opts.rows.length) {
            if (comps.length) comps.push({ type: 14 });
            comps.push(...opts.rows);
        }
        if (!comps.length) comps.push({ type: 10, content: `-# ${r.nome}` });
        return comps;
    };

    let comps = montarComps(descricao);
    // O Discord limita a ~4000 caracteres de texto por mensagem em Components V2.
    const excesso = contarTexto(comps) - 3900;
    if (excesso > 0 && descricao.length > 0) {
        descricao = descricao.slice(0, Math.max(0, descricao.length - excesso - 3)) + "...";
        comps = montarComps(descricao);
    }

    const base = container(cor, ...comps);
    const payloadV2 = {
        content: null,
        files: Array.isArray(opts.files) ? opts.files : [],
        flags: opts.ephemeral ? (FLAG_V2 | FLAG_EFEMERA) : FLAG_V2,
        components: [
            ...(Array.isArray(opts.antes) ? opts.antes : []),
            ...base.components,
            ...(Array.isArray(opts.rowsFora) ? opts.rowsFora : []),
        ],
        embeds: [],
    };
    // Embed ou Container: definido em /panel > Personalizar > Paineis Publicos
    const modoFinal = opts.modo || ModoPublico.modo(ModoPublico.MODO_DO_GRUPO[r.grupo]);
    return modoFinal === "embed" ? ModoPublico.adaptar(id, payloadV2, { modo: "embed" }) : payloadV2;
}

// Rotulo do botao ja com variaveis aplicadas (vazio = sem botao).
function rotuloBotao(id, vars = {}) {
    const cfg = obter(id);
    return cfg && cfg.botao ? aplicar(cfg.botao, vars).trim().slice(0, 80) : "";
}

// Linha com um botao de link usando o rotulo personalizado.
function linhaBotaoLink(id, url, vars = {}) {
    const label = rotuloBotao(id, vars);
    if (!label || !url) return null;
    return linha({ type: 2, style: 5, label, url, emoji: eAuto("links") });
}

// Variaveis comuns (servidor / usuario).
function varsBase({ guild, user } = {}) {
    const out = {};
    if (guild) {
        out.servidor = guild.name || "";
        let icone = "";
        try { icone = guild.iconURL?.({ extension: "png", size: 256 }) || ""; } catch {}
        out.icone_servidor = icone;
    }
    if (user) {
        out.usuario = `<@${user.id}>`;
        out.usuario_nome = user.username || user.tag || "";
        out.usuario_id = user.id;
        try { out.avatar_usuario = user.displayAvatarURL?.({ extension: "png", size: 256 }) || ""; } catch { out.avatar_usuario = ""; }
    }
    return out;
}

// Envia uma mensagem do catalogo na DM do usuario. Retorna a mensagem enviada ou null.
async function enviarDM(user, id, vars = {}, opts = {}) {
    if (!ativa(id)) return null;
    try {
        return await user.send(montar(id, vars, opts));
    } catch {
        return null;
    }
}

// ───────────────────────────── telas do painel ─────────────────────────────

function resumo(valor, max = 90) {
    if (valor === undefined || valor === null || valor === "") return "`vazio`";
    let s = String(valor).replace(/\s*\n\s*/g, " / ");
    if (s.length > max) s = `${s.slice(0, max - 3)}...`;
    return `\`${s.replace(/`/g, "'")}\``;
}

// Responde a interacao atualizando a mensagem do painel (ou criando uma nova efemera).
async function responder(interaction, payload, modo = "auto") {
    const dados = { content: null, files: payload.files || [], components: payload.components, embeds: [], flags: FLAG_V2 | FLAG_EFEMERA };
    const deComponente = (typeof interaction.isMessageComponent === "function" && interaction.isMessageComponent())
        || (typeof interaction.isFromMessage === "function" && interaction.isFromMessage());
    if (interaction.deferred || interaction.replied) return interaction.editReply(dados);
    if (modo === "reply" || !deComponente) return interaction.reply(dados);
    return interaction.update(dados);
}

async function PaginaPersonalizar(interaction, modo = "auto") {
    const modoPublico = require("./ModoPublico");
    const atual = modoPublico.modoGlobal();
    const opcoesModo = [
        { label: "Container (Components V2)", description: "Aplicar Components V2 em todo o bot", value: "global_container" },
        { label: "Embed", description: "Aplicar embeds clássicos em todo o bot", value: "global_embed" },
    ];
    const menuPersonalizar = {
        type: 3,
        custom_id: "personalizar_menu_opcoes",
        placeholder: "Escolha o que deseja personalizar",
        options: [
            { label: "Cores dos embeds", description: "Ajuste as cores utilizadas nas mensagens", value: "coresembeds" },
            { label: "Configurações", description: "Ajustes gerais de personalização", value: "personalizarbot" },
            { label: "Mensagens do Bot", description: "Personalize textos e aparência das mensagens", value: `${PREFIXO}abrir` },
        ],
    };
    const rowVoltar = linha(btn({ id: "voltar1", label: "Voltar", estilo: 2, emoji: "_back_emoji" }));

    const payload = res.main(
        { type: 10, content: "-# Painel > Personalizar" },
        { type: 14 },
        { type: 10, content: "## Personalizar Bot" },
        { type: 10, content: "> Ajuste a aparência e as mensagens do bot. O modo de exibição abaixo aplica a alteração globalmente e atualiza esta tela imediatamente.\n> As mensagens de venda, key e design ficam em Sistema de Vendas > Personalizar Loja." },
        { type: 14 },
        { type: 10, content: `### Modo de exibição global\n**Atual:** ${atual === "embed" ? "Embed" : "Container (Components V2)"}\n-# A alteração vale para os painéis e mensagens públicas compatíveis.` },
        { type: 1, components: [{ type: 3, custom_id: "mpub_global_mode", placeholder: "Trocar o modo de exibição do bot", options: opcoesModo }] },
        { type: 14 },
        { type: 1, components: [menuPersonalizar] },
        rowVoltar,
    );
    return responder(interaction, payload, modo);
}

function opcoesMensagens() {
    return Object.values(REGISTRO).map((r) => {
        const o = {
            label: r.nome.slice(0, 100),
            description: `${GRUPOS[r.grupo].nome} | ${personalizada(r.id) ? "Personalizada" : "Padrao"}${r.opcional && !ativa(r.id) ? " | Desativada" : ""}`.slice(0, 100),
            value: r.id,
        };
        const e = emojiObj(GRUPOS[r.grupo].emoji);
        if (e) o.emoji = e;
        return o;
    });
}

async function PaginaMensagens(interaction, modo = "auto") {
    const todas = Object.values(REGISTRO);
    const custom = todas.filter((r) => personalizada(r.id)).length;
    const porGrupo = Object.entries(GRUPOS)
        .map(([g, info]) => `> ${E(info.emoji)} **${info.nome}:** ${todas.filter((r) => r.grupo === g).length} mensagens`)
        .join("\n");

    const payload = res.main(
        { type: 10, content: "-# Painel > Personalizar > Mensagens do Bot" },
        { type: 14 },
        { type: 10, content: "## Mensagens do Bot" },
        { type: 10, content: "> Escolha abaixo uma mensagem automatica do bot para personalizar titulo, descricao, cor, banner, miniatura, rodape e botao." },
        { type: 14 },
        { type: 10, content: `### Detalhes\n**Total:** ${todas.length} mensagens | **Personalizadas:** ${custom}\n${porGrupo}` },
        { type: 14 },
        { type: 1, components: [{ type: 3, custom_id: `${PREFIXO}sel`, placeholder: "Selecione uma mensagem para personalizar", options: opcoesMensagens() }] },
        linha(btn({ id: `${PREFIXO}voltar`, label: "Voltar", estilo: 2, emoji: "_back_emoji" })),
    );
    return responder(interaction, payload, modo);
}

async function PaginaMensagem(interaction, id, modo = "auto") {
    const r = REGISTRO[id];
    if (!r) return PaginaMensagens(interaction, modo);
    const cfg = obter(id);
    const nomes = {
        titulo: "Titulo",
        descricao: "Descricao",
        rodape: "Rodape",
        banner: "Banner",
        thumbnail: "Miniatura",
        botao: "Botao",
    };
    const linhas = [];
    for (const campo of ["titulo", "descricao", "rodape"]) if (r.campos.includes(campo)) linhas.push(`**${nomes[campo]}:** ${resumo(cfg[campo], campo === "descricao" ? 220 : 90)}`);
    if (r.campos.includes("cor")) linhas.push(`**Cor:** ${resumo(hexValido(lerSalvo(id).cor) ? normalizarHex(lerSalvo(id).cor) : `${resolverCor(cfg.cor)} (padrao)`)}`);
    for (const campo of ["banner", "thumbnail"]) if (r.campos.includes(campo)) linhas.push(`**${nomes[campo]}:** ${resumo(cfg[campo])}`);
    if (r.campos.includes("botao")) linhas.push(`**${nomes.botao}:** ${resumo(cfg.botao)}`);
    linhas.push(`**Origem:** ${personalizada(id) ? "Personalizada" : "Padrao do bot"}`);
    if (r.opcional) linhas.push(`**Status:** ${cfg.ativo ? `${E("ligado")} Ativada` : `${E("desligado")} Desativada (o bot nao envia essa mensagem)`}`);

    const vars = Object.entries(r.variaveis).map(([k, d]) => `> \`{${k}}\` - ${d}`).join("\n");

    const rowEditar = linha(
        btn({ id: `${PREFIXO}txt_${id}`, label: "Editar Textos", estilo: 1, emoji: "_pincel_emoji" }),
        btn({ id: `${PREFIXO}vis_${id}`, label: "Editar Visual", estilo: 1, emoji: "_star_emoji" }),
        btn({ id: `${PREFIXO}prev_${id}`, label: "Visualizar", estilo: 2, emoji: "_search_emoji" }),
    );
    const botoes2 = [];
    if (r.opcional) botoes2.push(btn({ id: `${PREFIXO}tog_${id}`, label: cfg.ativo ? "Desativar" : "Ativar", estilo: cfg.ativo ? 4 : 3, emoji: cfg.ativo ? "desligado" : "ligado" }));
    botoes2.push(btn({ id: `${PREFIXO}rst_${id}`, label: "Restaurar Padrao", estilo: 2, emoji: "_clean_emoji", desabilitado: !personalizada(id) }));
    botoes2.push(btn({ id: r.voltarId || `${PREFIXO}home`, label: "Voltar", estilo: 2, emoji: "_back_emoji" }));

    const payload = res.main(
        { type: 10, content: `-# ${r.trilha || `Painel > Personalizar > Mensagens do Bot > ${GRUPOS[r.grupo].nome}`}` },
        { type: 14 },
        { type: 10, content: `## ${r.nome}` },
        { type: 10, content: `> ${r.quando}` },
        { type: 14 },
        { type: 10, content: `### Configuracao Atual\n${linhas.join("\n")}` },
        { type: 14 },
        { type: 10, content: `### Variaveis\n${vars}\n> \`{e:nome}\` - Emoji do proprio bot (ex: \`{e:checker}\`)` },
        { type: 14 },
        rowEditar,
        linha(...botoes2),
    );
    return responder(interaction, payload, modo);
}

function varsExemplo(r, interaction) {
    const base = varsBase({ guild: interaction.guild, user: interaction.user });
    return { servidor: "Seu Servidor", icone_servidor: "", ...base, ...r.exemplo };
}

async function Visualizar(interaction, id) {
    const r = REGISTRO[id];
    if (!r) return;
    const vars = varsExemplo(r, interaction);
    const cfg = obter(id);
    let rows = [];
    if (typeof r.linhasExemplo === "function") rows = r.linhasExemplo();
    else if (r.botaoPreview && cfg.botao) rows = [linha(btnPreview(aplicar(cfg.botao, vars).trim() || "Botao", 2))];
    const extras = typeof r.extrasExemplo === "function" ? r.extrasExemplo() : [];
    const msg = montar(id, vars, { extras, rowsFora: r.linhasFora ? rows : [], rows: r.linhasFora ? [] : rows, ephemeral: true });
    return interaction.reply(msg);
}

function inputTexto({ id, label, valor, estilo = TextInputStyle.Short, max = 256, placeholder }) {
    const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(estilo).setRequired(false).setMaxLength(max);
    if (placeholder) t.setPlaceholder(placeholder.slice(0, 100));
    if (typeof valor === "string" && valor.length > 0) t.setValue(valor.slice(0, max));
    return new ActionRowBuilder().addComponents(t);
}

async function ModalTextos(interaction, id) {
    const r = REGISTRO[id];
    if (!r) return;
    const cfg = obter(id);
    const mostrar = (v) => (v === "" ? "-" : v);
    const modal = new ModalBuilder().setCustomId(`${PREFIXO}mtxt_${id}`).setTitle("Editar Textos");
    if (r.campos.includes("titulo")) modal.addComponents(inputTexto({ id: "titulo", label: "Titulo", valor: mostrar(cfg.titulo), max: 256, placeholder: "Vazio = padrao | - = ocultar" }));
    if (r.campos.includes("descricao")) modal.addComponents(inputTexto({ id: "descricao", label: "Descricao", valor: mostrar(cfg.descricao), estilo: TextInputStyle.Paragraph, max: 3500, placeholder: "Vazio = padrao | - = ocultar | use {variaveis}" }));
    if (r.campos.includes("rodape")) modal.addComponents(inputTexto({ id: "rodape", label: "Rodape", valor: mostrar(cfg.rodape), max: 300, placeholder: "Vazio = padrao | - = ocultar" }));
    return interaction.showModal(modal);
}

async function ModalVisual(interaction, id) {
    const r = REGISTRO[id];
    if (!r) return;
    const salvo = lerSalvo(id);
    const cfg = obter(id);
    const modal = new ModalBuilder().setCustomId(`${PREFIXO}mvis_${id}`).setTitle("Editar Visual");
    if (r.campos.includes("cor")) modal.addComponents(inputTexto({ id: "cor", label: "Cor (hexadecimal)", valor: hexValido(salvo.cor) ? normalizarHex(salvo.cor) : "", max: 7, placeholder: "Ex: #5865F2 | vazio = padrao" }));
    if (r.campos.includes("banner")) modal.addComponents(inputTexto({ id: "banner", label: "Banner (URL da imagem)", valor: cfg.banner, max: 500, placeholder: "https://... | vazio = padrao | - = ocultar" }));
    if (r.campos.includes("thumbnail")) modal.addComponents(inputTexto({ id: "thumbnail", label: "Miniatura (URL da imagem)", valor: cfg.thumbnail, max: 500, placeholder: "https://... ou {icone_servidor} | - = ocultar" }));
    if (r.campos.includes("botao")) modal.addComponents(inputTexto({ id: "botao", label: "Texto do botao", valor: cfg.botao, max: 80, placeholder: "Vazio = padrao | - = sem botao" }));
    return interaction.showModal(modal);
}

function avisoErro(interaction, texto) {
    return interaction.reply({ content: `${E("negative")} | ${texto}`.trim(), flags: FLAG_EFEMERA });
}

async function SalvarTextos(interaction, id) {
    const r = REGISTRO[id];
    if (!r) return;
    for (const campo of ["titulo", "descricao", "rodape"]) {
        if (!r.campos.includes(campo)) continue;
        const bruto = interaction.fields.getTextInputValue(campo);
        const v = typeof bruto === "string" ? bruto.trim() : "";
        if (v === "") salvarCampo(id, campo, undefined);
        else {
            const novo = v === "-" ? "" : v;
            salvarCampo(id, campo, novo === r.padrao[campo] ? undefined : novo);
        }
    }
    return PaginaMensagem(interaction, id);
}

async function SalvarVisual(interaction, id) {
    const r = REGISTRO[id];
    if (!r) return;
    const alteracoes = [];
    for (const campo of ["cor", "banner", "thumbnail", "botao"]) {
        if (!r.campos.includes(campo)) continue;
        const v = (interaction.fields.getTextInputValue(campo) || "").trim();
        if (campo === "cor") {
            if (v === "") alteracoes.push([campo, undefined]);
            else if (!hexValido(v)) return avisoErro(interaction, "Cor invalida! Use o formato hexadecimal, ex: **#5865F2**.");
            else alteracoes.push([campo, normalizarHex(v)]);
        } else if (campo === "banner" || campo === "thumbnail") {
            if (v === "") alteracoes.push([campo, undefined]);
            else if (v === "-") alteracoes.push([campo, ""]);
            else if (urlValida(v) || (campo === "thumbnail" && /^\{[A-Za-z0-9_]+\}$/.test(v))) alteracoes.push([campo, v === r.padrao[campo] ? undefined : v]);
            else return avisoErro(interaction, `URL invalida em **${campo === "banner" ? "Banner" : "Miniatura"}**! Use um link que comece com http:// ou https://.`);
        } else {
            if (v === "") alteracoes.push([campo, undefined]);
            else if (v === "-") alteracoes.push([campo, ""]);
            else alteracoes.push([campo, v === r.padrao[campo] ? undefined : v]);
        }
    }
    for (const [campo, valor] of alteracoes) salvarCampo(id, campo, valor);
    return PaginaMensagem(interaction, id);
}

async function temPermissao(interaction, client) {
    try {
        const { getPermissions } = require("./PermissionsCache.js");
        const perm = await getPermissions(client.user.id);
        return Array.isArray(perm) && perm.includes(interaction.user.id);
    } catch {
        return false;
    }
}

// Roteador: retorna true quando a interacao pertence a este sistema.
async function Tratar(interaction, client) {
    const cid = interaction.customId;
    if (typeof cid !== "string" || !cid.startsWith(PREFIXO)) return false;
    if (cid.startsWith(`${PREFIXO}noop_`)) return true;

    if (!(await temPermissao(interaction, client))) {
        await interaction.reply({ content: `${E("negative")} | Voce nao possui permissao para usar isso.`.trim(), flags: FLAG_EFEMERA }).catch(() => {});
        return true;
    }

    const idDe = (prefixo) => cid.slice(`${PREFIXO}${prefixo}_`.length);

    try {
        if (interaction.isButton()) {
            if (cid.startsWith("mbot_recibo_")) {
                const recibo = require("./PersonalizarRecibo.js");
                if (cid === "mbot_recibo_abrir") await recibo.Pagina(interaction);
                else if (cid === "mbot_recibo_cores") await recibo.ModalCores(interaction);
                else if (cid === "mbot_recibo_fundo") await recibo.AlternarFundo(interaction);
                else if (cid === "mbot_recibo_reset") await recibo.Resetar(interaction);
                else if (cid === "mbot_recibo_voltar") await require("./PersonalizarLoja.js").abrir(interaction);
                return true;
            }
            if (cid === `${PREFIXO}abrir`) return await PaginaMensagens(interaction), true;
            if (cid === `${PREFIXO}home`) {
                // Voltar de uma mensagem: volta para a lista de onde o usuario veio (carrinho/ticket) ou para a lista geral.
                const PL = require("./PersonalizarLoja.js");
                const o = PL.getOrigem(interaction.user.id);
                if (o === "carrinho" || o === "ticket") return await PL.listaGrupo(interaction, o), true;
                return await PaginaMensagens(interaction), true;
            }
            if (cid === `${PREFIXO}voltar`) {
                const PL = require("./PersonalizarLoja.js");
                if (PL.getOrigem(interaction.user.id)) { PL.setOrigem(interaction.user.id, null); return await PL.abrir(interaction), true; }
                return await PaginaPersonalizar(interaction), true;
            }
            if (cid.startsWith(`${PREFIXO}txt_`)) return await ModalTextos(interaction, idDe("txt")), true;
            if (cid.startsWith(`${PREFIXO}vis_`)) return await ModalVisual(interaction, idDe("vis")), true;
            if (cid.startsWith(`${PREFIXO}prev_`)) return await Visualizar(interaction, idDe("prev")), true;
            if (cid.startsWith(`${PREFIXO}tog_`)) {
                const id = idDe("tog");
                if (REGISTRO[id] && REGISTRO[id].opcional) salvarCampo(id, "ativo", ativa(id) ? false : undefined);
                return await PaginaMensagem(interaction, id), true;
            }
            if (cid.startsWith(`${PREFIXO}rst_`)) {
                const id = idDe("rst");
                if (REGISTRO[id]) restaurar(id);
                return await PaginaMensagem(interaction, id), true;
            }
            return true;
        }

        if (interaction.isStringSelectMenu() && cid === "mbot_recibo_entrega_cor") {
            // Cor da entrega automatica e um SELECT (antes so era tratada como botao e a tela travava).
            return await require("./PersonalizarRecibo.js").SalvarCorEntrega(interaction), true;
        }

        if (interaction.isStringSelectMenu() && cid === `${PREFIXO}sel`) {
            return await PaginaMensagem(interaction, interaction.values[0]), true;
        }

        if (interaction.isModalSubmit()) {
            if (cid === "mbot_recibo_modal_cores") {
                await require("./PersonalizarRecibo.js").SalvarCores(interaction);
                return true;
            }
            if (cid.startsWith(`${PREFIXO}mtxt_`)) return await SalvarTextos(interaction, idDe("mtxt")), true;
            if (cid.startsWith(`${PREFIXO}mvis_`)) return await SalvarVisual(interaction, idDe("mvis")), true;
        }
    } catch (error) {
        console.error("[MensagensBot] Erro:", error);
        const payload = { content: `${E("negative")} | Ocorreu um erro ao personalizar a mensagem.`.trim(), flags: FLAG_EFEMERA };
        if (interaction.deferred || interaction.replied) interaction.followUp(payload).catch(() => {});
        else interaction.reply(payload).catch(() => {});
    }
    return true;
}

module.exports = {
    REGISTRO,
    GRUPOS,
    montar,
    obter,
    ativa,
    personalizada,
    aplicar,
    resolverCor,
    urlValida,
    hexValido,
    lerSalvo,
    enviarDM,
    varsBase,
    rotuloBotao,
    linhaBotaoLink,
    PaginaPersonalizar,
    PaginaMensagens,
    PaginaMensagem,
    Tratar,
};
