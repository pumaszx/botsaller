// Reenvia produtos de pedidos que foram entregues "em branco" (item vazio no estoque).
//
// COMO USAR (na pasta do bot, com o BOT PARADO para nao haver escrita ao mesmo tempo nos .json):
//   node Scripts/reenviar_entregas_vazias.js            -> so mostra quem foi afetado (nao altera nada)
//   node Scripts/reenviar_entregas_vazias.js --enviar   -> tira itens validos do estoque e manda na DM de cada cliente
//
// Funciona assim: acha pedidos cujo `itensRetirados` tem item vazio, descobre o cliente/produto/campo em `estatisticas`,
// retira do estoque atual a mesma quantidade de itens validos e envia por DM. Se a DM falhar (DM fechada),
// os itens voltam para o inicio do estoque e o cliente aparece no relatorio para voce chamar manualmente.
const path = require("path");
process.chdir(path.join(__dirname, ".."));
const { Client, GatewayIntentBits } = require("discord.js");
const { pedidos, produtos, estatisticas } = require("../DataBaseJson");
const { retirarItens, itemValido } = require("../Functions/EstoqueInfinito");
const config = require("../config.json");

const ENVIAR = process.argv.includes("--enviar");

function achar() {
    const vendas = new Map();
    for (const e of estatisticas.fetchAll()) if (e && e.data && e.data.id) vendas.set(String(e.data.id), e.data);
    const lista = [];
    for (const p of pedidos.fetchAll()) {
        const d = p && p.data;
        if (!d || !Array.isArray(d.itensRetirados) || d.reenvioVazios === true) continue;
        const vazios = d.itensRetirados.filter(i => !itemValido(i)).length;
        if (vazios === 0) continue;
        const v = vendas.get(String(p.ID));
        lista.push({ pedido: p.ID, vazios, venda: v || null, validosJaEntregues: d.itensRetirados.filter(itemValido) });
    }
    return lista;
}

(async () => {
    const afetados = achar();
    console.log(`Pedidos com item em branco: ${afetados.length}`);
    for (const a of afetados) {
        console.log(`- pedido ${a.pedido} | cliente ${a.venda?.userid || "?"} | ${a.venda?.produto || "?"} / ${a.venda?.campo || "?"} | itens em branco: ${a.vazios}`);
    }
    if (!ENVIAR || afetados.length === 0) {
        if (!ENVIAR && afetados.length) console.log("\nNada foi alterado. Rode com --enviar para reenviar os produtos.");
        process.exit(0);
    }

    const client = new Client({ intents: [GatewayIntentBits.Guilds] });
    await client.login(config.token);
    const resumo = { ok: 0, falha: [] };

    for (const a of afetados) {
        const v = a.venda;
        if (!v || !v.userid || !v.produto || !v.campo) { resumo.falha.push(`${a.pedido}: sem dados da venda em estatisticas`); continue; }
        const campos = produtos.get(`${v.produto}.Campos`);
        const campo = Array.isArray(campos) ? campos.find(c => c.Nome === v.campo) : null;
        if (!campo) { resumo.falha.push(`${a.pedido}: produto/campo nao existe mais (${v.produto} / ${v.campo})`); continue; }
        const novos = retirarItens(campo, a.vazios);
        if (!novos) { resumo.falha.push(`${a.pedido}: estoque insuficiente (${v.produto} / ${v.campo}) para repor ${a.vazios} item(ns)`); continue; }

        let enviado = false;
        try {
            const user = await client.users.fetch(v.userid);
            const texto = `**Pedido #${a.pedido}** - ${v.produto} - ${v.campo}\nSua entrega anterior chegou incompleta. Segue o produto:\n\`\`\`\n${novos.join("\n")}\n\`\`\``;
            if (texto.length > 1900) await user.send({ content: `**Pedido #${a.pedido}** - sua entrega anterior chegou incompleta. Produto anexado:`, files: [{ name: `${a.pedido}.txt`, attachment: Buffer.from(novos.join("\n"), "utf-8") }] });
            else await user.send({ content: texto });
            enviado = true;
        } catch (e) {
            resumo.falha.push(`${a.pedido}: DM falhou para ${v.userid} (${e.code || e.message}); itens devolvidos ao estoque`);
        }

        if (enviado) {
            // grava o estoque ja sem os itens e marca o pedido para nao reenviar de novo
            await produtos.set(`${v.produto}.Campos`, campos);
            await pedidos.set(`${a.pedido}.itensRetirados`, [...a.validosJaEntregues, ...novos]);
            await pedidos.set(`${a.pedido}.reenvioVazios`, true);
            resumo.ok++;
            console.log(`  enviado: pedido ${a.pedido} -> ${v.userid}`);
        } else {
            campo.estoque.unshift(...novos); // devolve
            await produtos.set(`${v.produto}.Campos`, campos);
        }
    }
    console.log(`\nReenviados: ${resumo.ok} | Pendentes: ${resumo.falha.length}`);
    resumo.falha.forEach(f => console.log("  ! " + f));
    await client.destroy();
    process.exit(0);
})().catch(e => { console.error("Erro:", e); process.exit(1); });
