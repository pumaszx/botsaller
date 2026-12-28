'use strict';
// Cargos dados/removidos por uma compra (cargo do cliente, cargo do campo/produto).
// Antes, toda falha era engolida por `.catch(() => {})`: o comprador pagava, não recebia o cargo e ninguém ficava sabendo.
// Agora a falha é conferida ANTES (cargo acima do bot, cargo gerenciado, bot sem "Gerenciar Cargos", membro fora do servidor),
// aparece no console e no canal de logs do sistema (no máximo 1 aviso por cargo/usuário a cada 10 min). Nunca derruba a entrega.
const { configuracao } = require('../DataBaseJson');

const avisados = new Map();
const JANELA_AVISO_MS = 10 * 60 * 1000;

async function avisarAdmin(client, texto, chave) {
    const agora = Date.now();
    if (avisados.has(chave) && agora - avisados.get(chave) < JANELA_AVISO_MS) return;
    avisados.set(chave, agora);
    if (avisados.size > 500) for (const [k, t] of avisados) if (agora - t > JANELA_AVISO_MS) avisados.delete(k);
    try {
        const id = configuracao.get('ConfigChannels.systemlogs');
        if (!id) return;
        const ch = await client.channels.fetch(id).catch(() => null);
        if (ch) await ch.send({ content: texto.slice(0, 1800), allowedMentions: { parse: [] } }).catch(() => {});
    } catch (e) { /* aviso nunca derruba nada */ }
}

/**
 * @param {import('discord.js').Client} client
 * @param {{guildId:string, userId:string, roleId:string, acao?:'add'|'remove', motivo?:string}} p
 * @returns {Promise<{ok:boolean, reason?:string}>}
 */
async function alterarCargo(client, { guildId, userId, roleId, acao = 'add', motivo = 'Compra' }) {
    const verbo = acao === 'remove' ? 'remover' : 'dar';
    const falha = async (reason) => {
        console.error(`[CargosCompra] nao consegui ${verbo} o cargo ${roleId} ao usuario ${userId}: ${reason}`);
        await avisarAdmin(client, `⚠️ **Cargo nao aplicado na compra** (${motivo})\nNao consegui ${verbo} o cargo \`${roleId}\` ao usuario <@${userId}> (\`${userId}\`).\nMotivo: ${reason}`, `${acao}:${roleId}:${userId}`);
        return { ok: false, reason };
    };
    try {
        if (!guildId || !userId || !roleId) return { ok: false, reason: 'dados incompletos' };
        const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
        if (!guild) return await falha('servidor nao encontrado');
        const role = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null);
        if (!role) return await falha('o cargo configurado nao existe mais (reconfigure o campo/produto)');
        if (role.managed) return await falha('cargo gerenciado por integracao nao pode ser dado por bot');
        const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
        if (!me || !me.permissions.has('ManageRoles')) return await falha('o bot esta sem a permissao "Gerenciar Cargos"');
        if (me.roles.highest.comparePositionTo(role) <= 0) return await falha('o cargo esta ACIMA (ou igual) ao maior cargo do bot: suba o cargo do bot na lista de cargos');
        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member) return await falha('o usuario nao esta mais no servidor');
        if (acao === 'remove') {
            if (member.roles.cache.has(roleId)) await member.roles.remove(roleId, motivo);
        } else if (!member.roles.cache.has(roleId)) {
            await member.roles.add(roleId, motivo);
        }
        return { ok: true };
    } catch (e) {
        return await falha(`erro do Discord (${e && (e.code || e.message)})`);
    }
}

/** Cargos configurados no CAMPO comprado (roleadd / rolerem / temprole24). Idempotente: seguro repetir numa nova tentativa de entrega. */
async function aplicarCargosDoCampo(client, { guildId, userId, campo, pedido }) {
    if (!campo) return;
    const motivo = `Compra #${pedido}`;
    if (campo.roleadd) await alterarCargo(client, { guildId, userId, roleId: String(campo.roleadd), acao: 'add', motivo });
    if (campo.rolerem) await alterarCargo(client, { guildId, userId, roleId: String(campo.rolerem), acao: 'remove', motivo });
    if (campo.temprole24 && campo.roleadd) {
        const m = /^(\d+)(S|M|H)$/i.exec(String(campo.temprole24));
        if (m) {
            const ms = Number(m[1]) * ({ S: 1000, M: 60_000, H: 3_600_000 }[m[2].toUpperCase()]);
            // setTimeout nao sobrevive a reinicio do bot (limite conhecido): em 24 h+ o cargo temporario pode nao ser removido sozinho.
            const t = setTimeout(() => alterarCargo(client, { guildId, userId, roleId: String(campo.roleadd), acao: 'remove', motivo: `Cargo temporario expirou (#${pedido})` }).catch(() => {}), Math.min(ms, 2_147_000_000));
            t.unref?.();
        }
    }
}

module.exports = { alterarCargo, aplicarCargosDoCampo, avisarAdmin };
