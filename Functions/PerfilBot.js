// Perfil do bot: nome, avatar, banner e rotacao de status.
// Unico lugar que mexe nisso. Antes existiam DOIS setInterval de status (index.js e FunctionReady.js)
// com textos fixos no codigo, e os campos Status1/Status2 do painel eram salvos mas nunca lidos.
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { ActivityType } = require('discord.js');
const { configuracao } = require('../DataBaseJson');

const TWITCH_URL = 'https://www.twitch.tv/discord'; // exigido pelo Discord para o tipo "Streaming"
const PADRAO_STATUS1 = 'Vendas on';
const PADRAO_STATUS2 = 'Flux Applications';
const INTERVALO_MS = 30 * 1000;
const MAX_IMG_BYTES = 8 * 1024 * 1024;

let timer = null;
let idx = 0;

function lerStatus() {
    const lista = [];
    for (const [chave, padrao] of [['Status1', PADRAO_STATUS1], ['Status2', PADRAO_STATUS2]]) {
        let v = '';
        try { v = String(configuracao.get(chave) || '').trim(); } catch (e) {}
        lista.push((v || padrao).slice(0, 128));
    }
    // Se os dois forem iguais, nao ha o que alternar.
    return lista[0] === lista[1] ? [lista[0]] : lista;
}

function aplicarStatus(client) {
    if (!client || !client.user) return;
    const lista = lerStatus();
    if (idx >= lista.length) idx = 0;
    try {
        client.user.setPresence({
            status: 'online',
            activities: [{ name: lista[idx], type: ActivityType.Streaming, url: TWITCH_URL }],
        });
    } catch (e) {
        console.warn('[Status] Falha ao definir status:', e.message);
    }
    idx = (idx + 1) % lista.length;
}

// Idempotente: pode ser chamada varias vezes que so existe um timer.
function iniciarStatus(client) {
    if (timer) clearInterval(timer);
    idx = 0;
    aplicarStatus(client);
    timer = setInterval(() => aplicarStatus(client), INTERVALO_MS);
    if (timer.unref) timer.unref();
}

// Chamada logo apos salvar Status1/Status2 para o efeito ser imediato.
function atualizarStatusAgora(client) {
    idx = 0;
    aplicarStatus(client);
}

async function baixarImagem(valor, rotulo) {
    let u;
    try { u = new URL(String(valor).trim()); } catch (e) { throw new Error(`${rotulo}: link invalido.`); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error(`${rotulo}: use um link http(s) direto para a imagem.`);

    let resp;
    try {
        resp = await axios.get(u.toString(), {
            responseType: 'arraybuffer',
            timeout: 15000,
            maxContentLength: MAX_IMG_BYTES,
            maxBodyLength: MAX_IMG_BYTES,
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FluxApplicationsBot)' },
        });
    } catch (e) {
        throw new Error(`${rotulo}: nao consegui baixar a imagem (${e.response ? 'HTTP ' + e.response.status : e.message}).`);
    }
    const tipo = String(resp.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(tipo)) {
        throw new Error(`${rotulo}: o link nao e uma imagem direta (veio "${tipo || 'desconhecido'}"). Use um link que termine em .png/.jpg/.webp.`);
    }
    return Buffer.from(resp.data);
}

// Cada item e aplicado de forma independente: erro no nome nao impede avatar/banner.
// Retorna { ok: [..], erros: [..] } com mensagens legiveis.
async function aplicarPerfil(client, { nome, avatar, banner } = {}) {
    const ok = [];
    const erros = [];
    const u = client.user;
    nome = (nome || '').trim();
    avatar = (avatar || '').trim();
    banner = (banner || '').trim();

    if (nome && nome !== u.username) {
        try { await u.setUsername(nome); ok.push('nome'); }
        catch (e) { erros.push(`Nome: ${e.message} (o Discord limita a troca de nome a poucas vezes por hora).`); }
    }
    if (avatar) {
        try { await u.setAvatar(await baixarImagem(avatar, 'Avatar')); ok.push('avatar'); }
        catch (e) { erros.push(e.message.startsWith('Avatar') ? e.message : `Avatar: ${e.message}`); }
    }
    if (banner) {
        try {
            const buf = await baixarImagem(banner, 'Banner');
            if (typeof u.setBanner === 'function') await u.setBanner(buf);
            else await u.edit({ banner: buf });
            ok.push('banner');
        } catch (e) { erros.push(e.message.startsWith('Banner') ? e.message : `Banner: ${e.message}`); }
    }
    return { ok, erros };
}


// Perfil global do bot: foto e nome sao os mesmos em todos os servidores.
// Executado uma vez por processo; nao modifica perfis individuais por servidor.
let perfilInicializado = false;
async function iniciarPerfilFlux(client) {
    if (perfilInicializado || !client?.user) return;
    perfilInicializado = true;
    const avatarPath = path.join(__dirname, '../Assets/flux_avatar.png');
    try {
        if (fs.existsSync(avatarPath)) {
            const avatar = fs.readFileSync(avatarPath);
            // Atualiza apenas se a foto atual for diferente da enviada.
            const crypto = require('crypto');
            const hash = crypto.createHash('sha256').update(avatar).digest('hex');
            const cachePath = path.join(__dirname, '../DataBaseJson/.flux_avatar_hash');
            const anterior = fs.existsSync(cachePath) ? fs.readFileSync(cachePath, 'utf8').trim() : '';
            if (hash !== anterior) {
                await client.user.setAvatar(avatar);
                fs.writeFileSync(cachePath, hash);
                console.log('[Flux] Avatar atualizado.');
            }
        }
    } catch (e) { console.warn('[Flux] Nao foi possivel atualizar o avatar:', e.message); }
    // Nome global para todos os servidores (sujeito aos limites do Discord).
    try {
        if (client.user.username !== 'Flux Applications') {
            await client.user.setUsername('Flux Applications');
            console.log('[Flux] Nome global do bot atualizado.');
        }
    } catch (e) { console.warn('[Flux] Nome nao atualizado:', e.message); }
}

module.exports = { iniciarStatus, atualizarStatusAgora, aplicarPerfil, lerStatus, iniciarPerfilFlux };
