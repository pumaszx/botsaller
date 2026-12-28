// ─────────────────────────────────────────────────────────────────────────────
// SEPARADOR DE LOGIN — parser (sem dependências, só texto → dados)
//
// Formatos suportados (um por linha):
//   LOGIN:SENHA
//   LOGIN:SENHA:TOKEN
//   LOGIN:SENHADC:SENHASITE:TOKEN
//
// Regras:
//   - Cookie do Roblox (começa com "_|WARNING") é sempre tratado como TOKEN
//     inteiro, mesmo tendo ":" dentro dele.
//   - Sem cookie Roblox: 2 campos = login+senha | 3 campos = login+senha+token
//     | 4+ campos = login+senhaDC+senhaSite+token (o resto vira token).
// ─────────────────────────────────────────────────────────────────────────────

const MARCADOR_ROBLOX = "_|WARNING";

function limpar(s) {
    return String(s ?? "").replace(/^\uFEFF/, "").replace(/\u200B/g, "").trim();
}

function ehEmail(s) {
    return /^[^\s@:]+@[^\s@:]+\.[^\s@:]+$/.test(String(s || ""));
}

function classificarLinha(linhaBruta) {
    const raw = limpar(linhaBruta);
    if (!raw) return null;

    let head = raw;
    let token = null;

    const idx = raw.indexOf(MARCADOR_ROBLOX);
    if (idx > 0) {
        head = raw.slice(0, idx).replace(/:+\s*$/, "");
        token = raw.slice(idx).trim();
    } else if (idx === 0) {
        return { erro: "só tem o token, falta login e senha" };
    }

    const partes = head.split(":").map(p => p.trim());
    const login = partes[0];
    if (!login) return { erro: "login vazio" };

    const conta = { login, senha: null, senhaDc: null, senhaSite: null, token: null };

    if (token !== null) {
        // Cookie Roblox encontrado: tudo depois do login/senha(s) já é o token.
        if (partes.length === 1) {
            conta.token = token;                      // LOGIN:COOKIE (sem senha)
        } else if (partes.length === 2) {
            conta.senha = partes[1];
            conta.token = token;
        } else if (partes.length === 3) {
            conta.senhaDc = partes[1];
            conta.senhaSite = partes[2];
            conta.token = token;
        } else {
            conta.senhaDc = partes[1];
            conta.senhaSite = partes.slice(2).join(":");
            conta.token = token;
        }
    } else {
        if (partes.length < 2) return { erro: "faltou o ':' entre login e senha" };
        if (partes.length === 2) {
            conta.senha = partes[1];
        } else if (partes.length === 3) {
            conta.senha = partes[1];
            conta.token = partes[2];
        } else {
            conta.senhaDc = partes[1];
            conta.senhaSite = partes[2];
            conta.token = partes.slice(3).join(":");
        }
    }

    if (conta.senha === "" || conta.senhaDc === "" || conta.senhaSite === "") return { erro: "senha vazia" };
    if (conta.token === "") conta.token = null;
    if (!conta.senha && !conta.senhaDc && !conta.token) return { erro: "nenhum dado além do login" };

    return { conta };
}

function parseContas(texto) {
    const linhas = String(texto ?? "").split(/\r?\n/);
    const contas = [];
    const invalidas = [];

    linhas.forEach((l, i) => {
        const r = classificarLinha(l);
        if (r === null) return;
        if (r.erro) invalidas.push({ n: i + 1, motivo: r.erro });
        else contas.push({ ...r.conta, n: i + 1 });
    });

    return { contas, invalidas };
}

// Lista de campos na ordem de exibição: [{ rotulo, valor }]
function camposDaConta(c) {
    const campos = [{ rotulo: ehEmail(c.login) ? "E-mail" : "Login", valor: c.login }];
    if (c.senha) campos.push({ rotulo: "Senha", valor: c.senha });
    if (c.senhaDc) campos.push({ rotulo: "Senha DC", valor: c.senhaDc });
    if (c.senhaSite) campos.push({ rotulo: "Senha do site", valor: c.senhaSite });
    if (c.token) campos.push({ rotulo: "Token", valor: c.token });
    return campos;
}

// Versão em texto puro (para o .txt devolvido)
function contasParaTxt(contas) {
    return contas.map((c, i) => {
        const linhas = [`===== CONTA ${i + 1} =====`];
        for (const { rotulo, valor } of camposDaConta(c)) linhas.push(`${rotulo}: ${valor}`);
        return linhas.join("\n");
    }).join("\n\n") + "\n";
}

module.exports = { parseContas, classificarLinha, camposDaConta, contasParaTxt, ehEmail };
