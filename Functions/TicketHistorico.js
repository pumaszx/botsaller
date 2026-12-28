// ─────────────────────────────────────────────────────────────────────────────
// HISTÓRICO DE TICKETS (usado pelo comando !logs)
//
// Quando um ticket é fechado (TicketFechar.js) guardamos:
//   - os dados do ticket em DataBaseJson/transcript.json  (chave "u_<idDoUsuario>" = lista, mais recente primeiro)
//   - o transcript em HTML compactado em DataBaseJson/transcripts/<idDoTicket>.html.gz
//   - o transcript no formato da Dashboard (JSON compactado) em DataBaseJson/transcripts/<idDoTicket>.json.gz:
//     permite gerar de novo o link ONLINE (30 min) de um ticket antigo pelo !logs
//
// Só entram aqui os tickets fechados a partir desta versão.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { transcript, Temporario } = require("../DataBaseJson");

const DIR = path.join(process.cwd(), "DataBaseJson", "transcripts");
const MAX_POR_USUARIO = 25; // registros mais antigos (e seus arquivos) são removidos

function garantirPasta() {
    if (!fs.existsSync(DIR)) fs.mkdirSync(DIR, { recursive: true });
}

function caminho(arquivo) {
    // só o nome do arquivo, nunca um caminho vindo do banco
    return path.join(DIR, path.basename(String(arquivo)));
}

function apagarArquivo(arquivo) {
    try { if (arquivo) fs.unlinkSync(caminho(arquivo)); } catch {}
}

function apagarRegistro(reg) {
    apagarArquivo(reg && reg.arquivo);
    apagarArquivo(reg && reg.arquivoJson);
}

function lista(userId) {
    const l = transcript.get(`u_${userId}`);
    return Array.isArray(l) ? l : [];
}

/**
 * Registra um ticket fechado.
 * dados: { channel, ownerId, categoria, produto, motivoAbrir, motivoFechar, fechadoPorId, fechadoPorTag, mensagens, html (Buffer|string),
 *           json (objeto do transcript no formato da Dashboard, opcional) }
 */
function registrar(dados) {
    const { channel, ownerId } = dados;
    if (!channel || !ownerId) return null;

    let arquivo = null;
    if (dados.html) {
        try {
            garantirPasta();
            arquivo = `${channel.id}.html.gz`;
            fs.writeFileSync(caminho(arquivo), zlib.gzipSync(Buffer.isBuffer(dados.html) ? dados.html : Buffer.from(String(dados.html), "utf8")));
        } catch (e) {
            console.error("[TicketHistorico] Não foi possível salvar o transcript:", e.message);
            arquivo = null;
        }
    }

    // Copia no formato da Dashboard (para o link online do !logs). Falhar aqui nunca impede o registro.
    let arquivoJson = null;
    if (dados.json && Array.isArray(dados.json.messages)) {
        try {
            garantirPasta();
            const { reduzir, MAX_BYTES_HISTORICO } = require("../Lib/DashboardTranscript");
            const copia = reduzir(JSON.parse(JSON.stringify(dados.json)), MAX_BYTES_HISTORICO);
            arquivoJson = `${channel.id}.json.gz`;
            fs.writeFileSync(caminho(arquivoJson), zlib.gzipSync(Buffer.from(JSON.stringify(copia), "utf8")));
        } catch (e) {
            console.error("[TicketHistorico] Não foi possível salvar a cópia online:", e.message);
            arquivoJson = null;
        }
    }

    const registro = {
        id: channel.id,
        userid: String(ownerId),
        categoria: dados.categoria || "Ticket",
        produto: dados.produto || null,
        motivoAbrir: dados.motivoAbrir || null,
        motivoFechar: dados.motivoFechar || null,
        abertoEm: channel.createdTimestamp || null,
        fechadoEm: Date.now(),
        fechadoPorId: dados.fechadoPorId || null,
        fechadoPorTag: dados.fechadoPorTag || null,
        mensagens: Number(dados.mensagens) || 0,
        arquivo,
        arquivoJson,
    };

    const atual = lista(ownerId).filter(r => r.id !== registro.id);
    atual.unshift(registro);
    for (const velho of atual.splice(MAX_POR_USUARIO)) apagarRegistro(velho);
    transcript.set(`u_${ownerId}`, atual);
    return registro;
}

// Tickets fechados do usuário (mais recentes primeiro).
function fechados(userId, limite = 10) {
    return lista(userId).slice(0, limite);
}

function buscar(userId, ticketId) {
    return lista(userId).find(r => r.id === ticketId) || null;
}

// HTML do transcript (Buffer) ou null se o arquivo não existir mais.
function lerHtml(registro) {
    if (!registro || !registro.arquivo) return null;
    try {
        return zlib.gunzipSync(fs.readFileSync(caminho(registro.arquivo)));
    } catch {
        return null;
    }
}

// Transcript no formato da Dashboard (objeto) ou null se não houver cópia (tickets fechados antes desta versão).
function lerJson(registro) {
    if (!registro || !registro.arquivoJson) return null;
    try {
        return JSON.parse(zlib.gunzipSync(fs.readFileSync(caminho(registro.arquivoJson))).toString("utf8"));
    } catch {
        return null;
    }
}

// Tickets ainda abertos do usuário neste servidor.
function abertos(guild, userId) {
    const out = [];
    let regs = [];
    try { regs = Temporario.fetchAll() || []; } catch { return out; }
    for (const r of regs) {
        const chave = String(r.ID || "");
        if (!chave.startsWith("ticket_owner_") || String(r.data) !== String(userId)) continue;
        const tid = chave.slice("ticket_owner_".length);
        const canal = guild && guild.channels && guild.channels.cache.get(tid);
        if (!canal) continue;
        out.push({
            id: tid,
            categoria: Temporario.get(`ticket_categoria_${tid}`) || String(canal.name || "").split("・")[0] || "Ticket",
            produto: Temporario.get(`ticket_produto_escolhido_${tid}`) || null,
            abertoEm: canal.createdTimestamp || null,
        });
    }
    return out.sort((a, b) => (b.abertoEm || 0) - (a.abertoEm || 0));
}

module.exports = { registrar, fechados, buscar, lerHtml, lerJson, abertos };
