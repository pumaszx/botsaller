// ─────────────────────────────────────────────────────────────────────────────
// TICKET - NOMES DO TOPICO
//
// Centraliza os nomes que o bot coloca no topico do ticket:
//   - produto escolhido:  <produto>・<usuario>・<id>      (sem emoji, igual ao padrao do ticket)
//   - resolvido:          ✅ ・resolvido・<usuario>・<id>  (troque NOME_RESOLVIDO abaixo se quiser outro texto)
//
// O Discord limita a renomeacao de canais/topicos a 2 vezes a cada 10 minutos (por topico).
// Passando disso o pedido fica preso na fila do discord.js por minutos. Por isso toda renomeacao
// feita pelo bot passa por renomear(): se o limite foi atingido, o nome e agendado e aplicado
// assim que o Discord liberar (o ultimo nome pedido sempre vence).
// ─────────────────────────────────────────────────────────────────────────────
const { Temporario } = require("../DataBaseJson");

const JANELA_MS = 10 * 60 * 1000;
const LIMITE = 2;
const FOLGA_MS = 2000;

// Texto que aparece no inicio do nome quando o ticket e marcado como resolvido.
const NOME_RESOLVIDO = "✅ ・resolvido";

const agendados = new Map(); // ticketId -> timeout

function limparTexto(txt) {
    return String(txt || "")
        .replace(/[・\r\n]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

// "<base>・<usuario>・<id>" sempre com no maximo 100 caracteres (limite do Discord).
// bruto=true: usa o texto exatamente como esta (para o NOME_RESOLVIDO, que ja tem o "・" de proposito).
function comSufixo(base, { username, id }, bruto = false) {
    const sufixo = `・${limparTexto(username) || "usuario"}・${id}`;
    const topo = (bruto ? String(base || "").trim() : limparTexto(base)) || "ticket";
    return `${topo.slice(0, Math.max(1, 100 - sufixo.length))}${sufixo}`.slice(0, 100);
}

function nomeProduto(produto, dono) {
    return comSufixo(produto, dono);
}

function nomeResolvido(dono) {
    return comSufixo(NOME_RESOLVIDO, dono, true);
}

// Usuario e id do dono do ticket (para montar o nome). Sem o usuario, usa o que ja esta no nome do topico.
async function dadosDono(thread, ownerId) {
    let username = null;
    try {
        const u = await thread.client.users.fetch(ownerId);
        username = u?.username || null;
    } catch {}
    if (!username) {
        const partes = String(thread.name || "").split("・");
        if (partes.length >= 3) username = partes[partes.length - 2];
    }
    return { username: username || "usuario", id: String(ownerId) };
}

function historico(ticketId) {
    const agora = Date.now();
    const lista = Temporario.get(`ticket_renames_${ticketId}`);
    return (Array.isArray(lista) ? lista : []).filter(t => agora - t < JANELA_MS);
}

function registrar(ticketId) {
    const lista = historico(ticketId);
    lista.push(Date.now());
    Temporario.set(`ticket_renames_${ticketId}`, lista);
}

function cancelar(ticketId) {
    const t = agendados.get(ticketId);
    if (t) clearTimeout(t);
    agendados.delete(ticketId);
}

function agendar(thread, nome, esperaMs) {
    cancelar(thread.id);
    const t = setTimeout(async () => {
        agendados.delete(thread.id);
        try {
            if (thread.name === nome) return;
            await thread.setName(nome);
            registrar(thread.id);
        } catch (e) {
            console.error("[TicketNome] Nao foi possivel aplicar o nome agendado:", e.message);
        }
    }, Math.max(1000, esperaMs));
    if (typeof t.unref === "function") t.unref();
    agendados.set(thread.id, t);
}

/**
 * Renomeia o topico respeitando o limite do Discord.
 * Retorna: { ok: true }                          nome aplicado agora (ou ja era esse)
 *          { ok: false, agendado: true, quando } limite atingido; sera aplicado em `quando` (timestamp em segundos)
 *          { ok: false, erro }                   falhou (ex: sem permissao)
 */
async function renomear(thread, nome) {
    const alvo = String(nome || "").slice(0, 100);
    if (!alvo) return { ok: false, erro: new Error("nome vazio") };

    if (thread.name === alvo) {
        cancelar(thread.id);
        return { ok: true };
    }

    const hist = historico(thread.id);
    if (hist.length >= LIMITE) {
        const liberaEm = hist[0] + JANELA_MS + FOLGA_MS;
        agendar(thread, alvo, liberaEm - Date.now());
        return { ok: false, agendado: true, quando: Math.ceil(liberaEm / 1000) };
    }

    try {
        await thread.setName(alvo);
        cancelar(thread.id);
        registrar(thread.id);
        return { ok: true };
    } catch (erro) {
        return { ok: false, erro };
    }
}

function limpar(ticketId) {
    cancelar(ticketId);
    Temporario.delete(`ticket_renames_${ticketId}`);
    Temporario.delete(`ticket_nome_base_${ticketId}`);
    Temporario.delete(`ticket_resolvido_${ticketId}`);
}

module.exports = {
    NOME_RESOLVIDO,
    nomeProduto,
    nomeResolvido,
    dadosDono,
    renomear,
    limpar,
};
