// "Importar produto usando YAML": leitor de YAML (subconjunto) + conversao para o formato que
// Lib/ImportadorProdutos.js ja valida (normalizar -> planejar -> montarProduto).
// Logica pura (sem Discord e sem banco) para poder ser testada sozinha.
//
// Suporta: mapas (chave: valor), listas (- item), listas de mapas, textos entre aspas simples/duplas,
// blocos de texto (| e >), comentarios (#). NAO suporta ancoras, tags, listas/mapas inline ({} e []).

const MAX_LINHAS = 600;
const MAX_PROFUNDIDADE = 8;
const CHAVES_PROIBIDAS = new Set(["__proto__", "constructor", "prototype"]);

class YamlErro extends Error {
    constructor(mensagem, linha) {
        super(linha ? `Linha ${linha}: ${mensagem}` : mensagem);
        this.name = "YamlErro";
        this.linha = linha || null;
    }
}

// Tira comentario (# precedido de espaco) fora de aspas.
function semComentario(s) {
    let aspas = null;
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (aspas) {
            if (c === "\\" && aspas === '"') { i++; continue; }
            if (c === aspas) aspas = null;
        } else if (c === '"' || c === "'") {
            if (i === 0 || /[\s:\-\[{,]/.test(s[i - 1])) aspas = c;
        } else if (c === "#" && (i === 0 || /\s/.test(s[i - 1]))) {
            return s.slice(0, i);
        }
    }
    return s;
}

function lerTextoEntreAspas(s, linha) {
    const q = s[0];
    let out = "";
    let i = 1;
    for (; i < s.length; i++) {
        const c = s[i];
        if (q === '"' && c === "\\") {
            const n = s[++i];
            out += n === "n" ? "\n" : n === "t" ? "\t" : n === undefined ? "" : n;
        } else if (q === "'" && c === "'" && s[i + 1] === "'") {
            out += "'"; i++;
        } else if (c === q) {
            const resto = s.slice(i + 1).trim();
            if (resto) throw new YamlErro("texto sobrando depois das aspas.", linha);
            return out;
        } else out += c;
    }
    throw new YamlErro("aspas nao foram fechadas.", linha);
}

function lerEscalar(s, linha) {
    const t = s.trim();
    if (t === "" || t === "~" || /^null$/i.test(t)) return null;
    if (t[0] === '"' || t[0] === "'") return lerTextoEntreAspas(t, linha);
    return t; // numeros ficam como texto: o validador converte ("1.500" vira 1500, "9,90" vira 9.9)
}

const RX_CHAVE = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s:#'"\-\[\]{}][^:]*?|-[^\s:][^:]*?)\s*:(?:\s+(.*)|)$/;

function lerChave(bruta, linha) {
    const k = bruta.trim();
    const chave = k[0] === '"' || k[0] === "'" ? lerTextoEntreAspas(k, linha) : k;
    if (CHAVES_PROIBIDAS.has(String(chave).toLowerCase())) throw new YamlErro(`chave "${chave}" nao e permitida.`, linha);
    return chave;
}

function parseYaml(texto) {
    const brutas = String(texto ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
    if (brutas.length > MAX_LINHAS) throw new YamlErro(`o YAML tem mais de ${MAX_LINHAS} linhas.`);

    const linhas = brutas.map((raw, i) => {
        if (/^\s*\t/.test(raw) || /^ *\t/.test(raw)) throw new YamlErro("use espacos, nao TAB, para indentar.", i + 1);
        const semC = semComentario(raw).replace(/\s+$/, "");
        const indent = semC.length - semC.trimStart().length;
        return { n: i + 1, raw, texto: semC.trim(), indent, vazia: semC.trim() === "" };
    });

    let pos = 0;
    const proxima = () => { while (pos < linhas.length && linhas[pos].vazia) pos++; return pos < linhas.length ? linhas[pos] : null; };
    const ehItem = (l) => l.texto === "-" || l.texto.startsWith("- ");

    function blocoTexto(indentPai, estilo) {
        const partes = [];
        let indentBloco = null;
        while (pos < linhas.length) {
            const l = linhas[pos];
            if (l.vazia) { partes.push(""); pos++; continue; }
            if (l.indent <= indentPai) break;
            if (indentBloco === null) indentBloco = l.indent;
            partes.push(l.raw.slice(Math.min(indentBloco, l.indent)).replace(/\s+$/, ""));
            pos++;
        }
        while (partes.length && partes[partes.length - 1] === "") partes.pop();
        if (estilo === ">") return partes.join("\n").replace(/([^\n])\n(?!\n)/g, "$1 ").replace(/\n\n/g, "\n");
        return partes.join("\n");
    }

    function lerNo(indentMin, prof) {
        if (prof > MAX_PROFUNDIDADE) throw new YamlErro("estrutura muito aninhada.");
        const l = proxima();
        if (!l || l.indent < indentMin) return null;
        return ehItem(l) ? lerLista(l.indent, prof + 1) : lerMapa(l.indent, prof + 1);
    }

    function lerLista(indent, prof) {
        const itens = [];
        for (;;) {
            const l = proxima();
            if (!l || l.indent < indent) break;
            if (l.indent > indent) throw new YamlErro("indentacao inesperada na lista.", l.n);
            if (!ehItem(l)) break;
            const resto = l.texto.slice(1).trim();
            if (resto === "") {
                pos++;
                itens.push(lerNo(indent + 1, prof));
            } else if (RX_CHAVE.test(resto) && !/^["'].*["']$/.test(resto)) {
                const deslocamento = l.indent + (l.texto.length - resto.length);
                linhas[pos] = { ...l, texto: resto, indent: deslocamento };
                itens.push(lerMapa(deslocamento, prof + 1));
            } else {
                pos++;
                itens.push(lerEscalar(resto, l.n));
            }
        }
        return itens;
    }

    function lerMapa(indent, prof) {
        const obj = {};
        for (;;) {
            const l = proxima();
            if (!l || l.indent < indent) break;
            if (l.indent > indent) throw new YamlErro("indentacao inesperada.", l.n);
            if (ehItem(l)) break;
            const m = RX_CHAVE.exec(l.texto);
            if (!m) throw new YamlErro(`esperava "chave: valor" mas encontrei "${l.texto.slice(0, 40)}".`, l.n);
            const chave = lerChave(m[1], l.n);
            if (Object.prototype.hasOwnProperty.call(obj, chave)) throw new YamlErro(`a chave "${chave}" aparece duas vezes.`, l.n);
            const valor = (m[2] ?? "").trim();
            pos++;
            if (valor === "") {
                const prox = proxima();
                if (prox && (prox.indent > indent || (prox.indent === indent && ehItem(prox)))) obj[chave] = lerNo(prox.indent, prof);
                else obj[chave] = null;
            } else if (/^[|>][+-]?$/.test(valor)) {
                obj[chave] = blocoTexto(indent, valor[0]);
            } else {
                obj[chave] = lerEscalar(valor, l.n);
            }
        }
        return obj;
    }

    const raiz = lerNo(0, 0);
    const sobra = proxima();
    if (sobra) throw new YamlErro("conteudo fora do lugar (confira a indentacao).", sobra.n);
    return raiz;
}

// Converte o objeto lido do YAML para { produtos: [{ nome, descricao, campos: [{ nome, preco, descricao }] }] }.
// Aceita: raiz { produtos: [...] }, raiz { produto: {...} }, lista direta, ou um unico produto na raiz.
function paraCatalogo(raiz) {
    const erros = [];
    let lista;
    if (Array.isArray(raiz)) lista = raiz;
    else if (raiz && typeof raiz === "object") {
        if (Array.isArray(raiz.produtos)) lista = raiz.produtos;
        else if (raiz.produto && typeof raiz.produto === "object" && !Array.isArray(raiz.produto)) lista = [raiz.produto];
        else if (raiz.nome || raiz.titulo) lista = [raiz];
    }
    if (!lista) throw new YamlErro('nao achei produtos. Use "produtos:" com uma lista, ou "nome:" e "campos:" para um produto so.');

    const produtos = lista.map((p, i) => {
        if (!p || typeof p !== "object" || Array.isArray(p)) { erros.push(`Produto ${i + 1}: precisa ser um bloco com nome e campos.`); return null; }
        const nome = p.nome ?? p.titulo;
        let campos = p.campos ?? p.opcoes ?? p.variacoes;
        if (campos !== undefined && campos !== null && !Array.isArray(campos)) { erros.push(`Produto "${nome ?? i + 1}": "campos" precisa ser uma lista.`); campos = []; }
        if (!campos || campos.length === 0) campos = p.preco != null ? [{ nome, preco: p.preco, descricao: "" }] : [];
        return {
            nome,
            descricao: p.descricao ?? p.desc ?? "",
            campos: campos.map((c) => (c && typeof c === "object" && !Array.isArray(c)
                ? { nome: c.nome, preco: c.preco ?? c.valor, descricao: c.descricao ?? c.desc ?? "" }
                : { nome: null, preco: null, descricao: "" }))
        };
    }).filter(Boolean);
    return { bruto: { produtos }, erros };
}

const MODELO_YAML = [
    "produtos:",
    "  - nome: Conta Premium",
    "    descricao: Entrega automatica e garantia de 24h",
    "    campos:",
    "      - nome: Mensal",
    "        preco: 9,90",
    "        descricao: Valido por 30 dias",
    "      - nome: Trimestral",
    "        preco: 24,90",
    "  - nome: Pacote VIP",
    "    preco: 49,90"
].join("\n");

module.exports = { YamlErro, parseYaml, paraCatalogo, MODELO_YAML, MAX_LINHAS };
