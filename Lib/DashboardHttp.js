'use strict';
// POST assinado bot -> Dashboard, com plano B quando o proxy da hospedagem (Square Cloud/Cloudflare) devolve 403 em HTML
// para chamadas de servidor. Tenta variações de cabeçalho/formato; a Dashboard lê o corpo cru, então o conteúdo assinado
// é sempre o MESMO texto. Só repete quando a resposta NÃO é da API (sem JSON com "error"/"success"). Lembra a variação que funcionou.
const crypto = require('crypto');

const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function variants(origin) {
    return [
        { name: 'padrao', headers: { 'user-agent': 'OrynClient/1.0 (+' + origin + ')', accept: 'application/json', 'content-type': 'application/json' } },
        { name: 'navegador', headers: {
            'user-agent': CHROME_UA, accept: 'application/json, text/plain, */*', 'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8',
            origin, referer: origin + '/', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty',
            'content-type': 'application/json' } },
        { name: 'texto', headers: {
            'user-agent': CHROME_UA, accept: '*/*', 'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8', origin, referer: origin + '/',
            'content-type': 'text/plain;charset=UTF-8' } },
    ];
}

let good = 0; // índice da variação que funcionou por último

const looksLikeApi = (text) => { try { const j = JSON.parse(text); return !!j && typeof j === 'object'; } catch (e) { return false; } };

/**
 * @param {{url:string, key:string, botId:string, raw:string, timeoutMs?:number, onNote?:(m:string)=>void}} o
 * @returns {Promise<{status:number, text:string, server:string, variant:string}>}
 */
async function postSigned(o) {
    const origin = new URL(o.url).origin;
    const list = variants(origin);
    const order = [good, ...list.map((_, i) => i).filter((i) => i !== good)];
    let last = null;
    for (const i of order) {
        const ts = String(Date.now()); // assinatura nova a cada tentativa
        const sig = crypto.createHmac('sha256', o.key).update(`${ts}.${o.raw}`).digest('hex');
        const res = await fetch(o.url, {
            method: 'POST',
            headers: { ...list[i].headers, 'x-oryn-bot-id': o.botId, 'x-oryn-timestamp': ts, 'x-oryn-signature': sig },
            body: o.raw,
            signal: AbortSignal.timeout(o.timeoutMs || 15_000),
            redirect: 'error',
        });
        let text = '';
        try { text = await res.text(); } catch (e) { /* sem corpo */ }
        last = { status: res.status, text, server: String(res.headers.get('server') || ''), variant: list[i].name };
        const blockedByProxy = res.status === 403 && !looksLikeApi(text);
        if (!blockedByProxy) {
            if (i !== good && o.onNote) o.onNote(`conexão com a Dashboard funcionou com a variação "${list[i].name}".`);
            good = i;
            return last;
        }
    }
    return last;
}

module.exports = { postSigned };
