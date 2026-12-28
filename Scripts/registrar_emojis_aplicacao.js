/**
 * Script standalone para registrar/atualizar os emojis de aplicacao do bot Flux Applications
 * a partir do pacote em FunctionEmojis/emojis (PNGs) e/ou FunctionEmojis/emojis.json (base64).
 *
 * NAO roda dentro do sandbox do Claude (sem acesso a rede). Rode isso voce mesmo:
 *
 *   1. npm install discord.js
 *   2. Defina as variaveis de ambiente:
 *        DISCORD_TOKEN=seu_token_do_bot
 *        DISCORD_CLIENT_ID=id_da_aplicacao
 *   3. node Scripts/registrar_emojis_aplicacao.js
 *
 * O que ele faz:
 *   - Le todos os .png de FunctionEmojis/emojis (recursivo)
 *   - Para cada nome, verifica se ja existe um emoji de aplicacao com esse nome
 *   - Se existir, APAGA o antigo e sobe o novo no lugar (troca de verdade)
 *   - Se nao existir, so cria
 *   - Ao final, gera Scripts/emojis_mapeamento_resultado.json com
 *     { "nome_do_emoji": "<:nome_do_emoji:1234567890>" }
 *
 * Esse mapeamento e o formato que o resto do bot ja espera (o mesmo formato
 * que Emojis.get('nome') retorna hoje). Como o DataBaseJson.js/EmojisHelper
 * nao veio no zip que analisei, eu nao sei onde exatamente ele guarda esses
 * pares nome->emoji, entao nao dava pra eu ja deixar isso plugado sozinho.
 * Depois de rodar, cole o conteudo de emojis_mapeamento_resultado.json onde
 * o EmojisHelper le os dados (arquivo json, banco, etc.) e pronto, os _cart_emoji,
 * _lapis_emoji etc. passam a vir do pacote novo.
 */

const fs = require("fs");
const path = require("path");
const { REST } = require("discord.js");

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.DISCORD_CLIENT_ID;

if (!TOKEN || !CLIENT_ID) {
    console.error("Defina DISCORD_TOKEN e DISCORD_CLIENT_ID no ambiente antes de rodar.");
    process.exit(1);
}

const rest = new REST({ version: "10" }).setToken(TOKEN);
const EMOJIS_DIR = path.join(__dirname, "..", "FunctionEmojis", "emojis");

function listarPngsRecursivo(dir) {
    let resultado = [];
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, item.name);
        if (item.isDirectory()) {
            resultado = resultado.concat(listarPngsRecursivo(full));
        } else if (item.name.toLowerCase().endsWith(".png")) {
            resultado.push(full);
        }
    }
    return resultado;
}

function nomeValido(nomeArquivoSemExt) {
    // Discord exige 2-32 chars, so letras/numeros/underscore
    let nome = nomeArquivoSemExt.replace(/[^a-zA-Z0-9_]/g, "_");
    if (nome.length < 2) nome = nome + "_x";
    if (nome.length > 32) nome = nome.slice(0, 32);
    return nome;
}

async function main() {
    const arquivos = listarPngsRecursivo(EMOJIS_DIR);
    console.log(`Encontrados ${arquivos.length} PNGs em FunctionEmojis/emojis`);

    console.log("Buscando emojis de aplicacao ja existentes...");
    const existentes = await rest.get(`/applications/${CLIENT_ID}/emojis`);
    const porNome = new Map((existentes.items || existentes).map(e => [e.name, e]));

    const mapeamentoFinal = {};
    let criados = 0, trocados = 0, falhas = 0;

    for (const arquivo of arquivos) {
        const nomeBase = path.basename(arquivo, ".png");
        const nome = nomeValido(nomeBase);

        try {
            if (porNome.has(nome)) {
                await rest.delete(`/applications/${CLIENT_ID}/emojis/${porNome.get(nome).id}`);
                trocados++;
            } else {
                criados++;
            }

            const buffer = fs.readFileSync(arquivo);
            const base64 = `data:image/png;base64,${buffer.toString("base64")}`;

            const novo = await rest.post(`/applications/${CLIENT_ID}/emojis`, {
                body: { name: nome, image: base64 }
            });

            mapeamentoFinal[nome] = `<:${nome}:${novo.id}>`;
            console.log(`OK: ${nome} -> ${novo.id}`);
        } catch (err) {
            falhas++;
            console.error(`FALHOU: ${nome} (${arquivo}) -> ${err.message}`);
        }

        // Discord rate-limita criacao de emoji de aplicacao, entao respiramos um pouco
        await new Promise(r => setTimeout(r, 700));
    }

    const saida = path.join(__dirname, "emojis_mapeamento_resultado.json");
    fs.writeFileSync(saida, JSON.stringify(mapeamentoFinal, null, 2), "utf-8");

    console.log(`\nConcluido: ${criados} criados, ${trocados} trocados, ${falhas} falhas.`);
    console.log(`Mapeamento salvo em: ${saida}`);
}

main().catch(err => {
    console.error("Erro fatal:", err);
    process.exit(1);
});
