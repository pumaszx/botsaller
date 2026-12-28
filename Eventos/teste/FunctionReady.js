const fs = require('fs');
const path = require('path');
const { ActivityType } = require('discord.js');
const { carregarCache } = require('../../Handler/EmojiFunctions');
const { VerificarPagamento } = require('../../Functions/VerficarPagamento');
const { EntregarPagamentos } = require('../../Functions/AprovarPagamento');
const { VerificarPagamentoRobux } = require('../../Functions/VerificarPagamentoRobux');
const { configuracao } = require('../../DataBaseJson');
const { SincronizarDados } = require('../../Functions/SincronizarDados.js');
const { restart } = require('../../Functions/Restart.js');
const { Varredura } = require('../../Functions/Varredura.js');
const { Scheduler, CONFIG } = require('../../Functions/PaymentsCore');

const INVITE_URL = 'https://discord.gg/fluxpps';

// Logo "Open" dividida em emojis (Open_logo_1..4) que se juntam e formam uma imagem so.
const LOGO_OPEN_EMOJIS = ['Open_logo_1', 'Open_logo_2', 'Open_logo_3', 'Open_logo_4'];

// Espera o UploadEmojis (index.js) criar os emojis da logo. Se nao aparecerem a tempo, cria na hora.
async function montarLogoOpen(client) {
    const axios = require('axios');
    const fs = require('fs');
    const path = require('path');
    const { GetEmoji } = require('../../FunctionEmojis/EmojisFunction');
    const markerPath = path.resolve(__dirname, '../../DataBaseJson/open_logo_emojis_v2.json');

    const buscarExistentes = async () => {
        const res = await axios.get(`https://discord.com/api/v10/applications/${client.application.id}/emojis`, {
            headers: { Authorization: `Bot ${client.token}` }
        });
        return res.data.items || [];
    };

    // Atualiza os emojis antigos uma única vez para que a bio use as novas imagens.
    // O marcador evita apagar e recriar os emojis em todo reinício do bot.
    if (!fs.existsSync(markerPath)) {
        try {
            const existentes = await buscarExistentes();
            for (const nome of LOGO_OPEN_EMOJIS) {
                const antigo = existentes.find(x => x.name === nome);
                if (antigo) {
                    await axios.delete(`https://discord.com/api/v10/applications/${client.application.id}/emojis/${antigo.id}`, {
                        headers: { Authorization: `Bot ${client.token}` }
                    });
                }
            }

            const partesNovas = [];
            for (const nome of LOGO_OPEN_EMOJIS) {
                const emoji = await GetEmoji(client, nome).catch(() => null);
                if (!emoji) throw new Error(`Não foi possível atualizar o emoji ${nome}`);
                partesNovas.push(emoji);
            }
            fs.writeFileSync(markerPath, JSON.stringify({ atualizado: true, data: new Date().toISOString() }, null, 2));
            return partesNovas.join('');
        } catch (e) {
            console.error('[BIO] Não foi possível atualizar os emojis da logo:', e.message);
            // Tenta usar os emojis que já existem, caso a substituição falhe parcialmente.
        }
    }

    for (let tentativa = 0; tentativa < 12; tentativa++) {
        try {
            const existentes = await buscarExistentes();
            const partes = LOGO_OPEN_EMOJIS.map(nome => {
                const e = existentes.find(x => x.name === nome);
                return e ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : null;
            });
            if (partes.every(Boolean)) return partes.join('');
        } catch (e) {}
        await new Promise(resolve => setTimeout(resolve, 2500));
    }

    const partes = [];
    for (const nome of LOGO_OPEN_EMOJIS) {
        const emoji = await GetEmoji(client, nome).catch(() => null);
        if (!emoji) return null;
        partes.push(emoji);
    }
    return partes.join('');
}

const C = {
    reset:   '\x1b[0m',
    bold:    '\x1b[1m',
    dim:     '\x1b[2m',
    italic:  '\x1b[3m',
    gray:    '\x1b[90m',
    red:     '\x1b[31m',
    green:   '\x1b[32m',
    yellow:  '\x1b[33m',
    blue:    '\x1b[34m',
    magenta: '\x1b[35m',
    cyan:    '\x1b[36m',
    white:   '\x1b[37m',
    bgCyan:  '\x1b[46m',
    bgMag:   '\x1b[45m',
    bgBlack: '\x1b[40m',
};

function ts() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${C.gray}${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${C.reset}`;
}

function tag(name, color = C.cyan) {
    return `${color}${C.bold}${name.padEnd(11)}${C.reset}`;
}

const log = {
    info:  (t, msg) => console.log(`${ts()} ${tag(t, C.cyan)}  ${C.white}${msg}${C.reset}`),
    ok:    (t, msg) => console.log(`${ts()} ${tag(t, C.green)}  ${C.green}✔${C.reset} ${C.white}${msg}${C.reset}`),
    warn:  (t, msg) => console.log(`${ts()} ${tag(t, C.yellow)}  ${C.yellow}⚠${C.reset} ${C.white}${msg}${C.reset}`),
    error: (t, msg) => console.log(`${ts()} ${tag(t, C.red)}  ${C.red}✘${C.reset} ${C.white}${msg}${C.reset}`),
    step:  (t, msg) => console.log(`${ts()} ${tag(t, C.magenta)}  ${C.magenta}▸${C.reset} ${C.gray}${msg}${C.reset}`),
};

function line(char = '─', len = 74) {
    return `${C.gray}${char.repeat(len)}${C.reset}`;
}

function pad(str, len) {
    const clean = String(str).replace(/\x1b\[[0-9;]*m/g, '');
    const diff = len - clean.length;
    return diff > 0 ? str + ' '.repeat(diff) : str;
}

function banner(client) {
    const user = client.user;
    const guilds = client.guilds.cache.size;
    const users = client.guilds.cache.reduce((a, b) => a + (b.memberCount || 0), 0);
    const channels = client.channels.cache.size;
    const ping = client.ws.ping;

    const L = (label, value) => {
        const labelPart = `${C.gray}│${C.reset}  ${C.white}${pad(label, 16)}${C.reset}`;
        const valuePart = `${C.cyan}${value}${C.reset}`;
        return `${labelPart}${valuePart}`;
    };

    console.log('');
    console.log(`${C.cyan}${C.bold}   ██████╗ ██████╗ ██╗   ██╗███╗   ██╗${C.reset}`);
    console.log(`${C.cyan}${C.bold}  ██╔═══██╗██╔══██╗╚██╗ ██╔╝████╗  ██║${C.reset}`);
    console.log(`${C.cyan}${C.bold}  ██║   ██║██████╔╝ ╚████╔╝ ██╔██╗ ██║${C.reset}`);
    console.log(`${C.cyan}${C.bold}  ██║   ██║██╔══██╗  ╚██╔╝  ██║╚██╗██║${C.reset}`);
    console.log(`${C.cyan}${C.bold}  ╚██████╔╝██║  ██║   ██║   ██║ ╚████║${C.reset}`);
    console.log(`${C.cyan}${C.bold}   ╚═════╝ ╚═╝  ╚═╝   ╚═╝   ╚═╝  ╚═══╝${C.reset}`);
    console.log(`${C.magenta}${C.italic}                    Sistema de Vendas${C.reset}`);
    console.log('');
    console.log(`${C.gray}┌─${C.reset} ${C.bold}${C.magenta}SESSAO INICIADA${C.reset} ${line('─', 55).slice(0, 55)}`);
    console.log(L('Bot',      user.tag));
    console.log(L('ID',       user.id));
    console.log(L('Ping',     `${ping}ms`));
    console.log(L('Servidores', String(guilds)));
    console.log(L('Membros',  users.toLocaleString('pt-BR')));
    console.log(L('Canais',   String(channels)));
    console.log(L('Node',     process.version));
    console.log(L('Ambiente', process.env.NODE_ENV || 'production'));
    console.log(`${C.gray}└${line('─', 72)}`);
    console.log('');
}

// Observacao: aqui existia uma funcao "SincronizarComSite" que enviava dados
// do servidor (id, nome, quantidade de membros, icone e um convite permanente
// recem-criado) para a API de outro projeto (NobSupply.com.br) a cada 3h,
// sem qualquer beneficio para o funcionamento do bot. Foi removida por
// seguranca/privacidade.

module.exports = {
    name: 'ready',

    run: async (client) => {
        console.clear();
        banner(client);

        log.step('BOOT', 'Inicializando subsistemas...');
        console.log('');

        // Status rotativo lido de Status1/Status2 (painel > Personalizar Bot)
        try { require('../../Functions/PerfilBot').iniciarStatus(client); log.ok('STATUS', 'Rotacao de status iniciada.'); }
        catch (e) { log.error('STATUS', e.message); }

        if (client.guilds.cache.size > 1) {
            client.guilds.cache.forEach(guild => {
                if (guild.id !== '') guild.leave().catch(() => null);
            });
        }

        // ANTES: o bot zerava o carrinhos.json a cada boot. Com carrinhos abertos (cliente ja pagando),
        // qualquer reinicio apagava os dados e o /entregar / botao "Confirmar pagamento" respondiam
        // "Nao ha um carrinho aberto neste canal." mesmo com o topico ainda existindo.
        // AGORA: mantem os carrinhos e remove so os orfaos (topico/canal que ja nao existe mais no Discord).
        (async () => {
            try {
                const { carrinhos, pagamentos } = require('../../DataBaseJson');
                const todos = carrinhos.fetchAll();
                let removidos = 0;
                for (const item of todos) {
                    const id = item.ID;
                    try {
                        await client.channels.fetch(id);
                    } catch (e) {
                        // 10003 = Unknown Channel (topico apagado). Qualquer outro erro (rede, rate limit) NAO apaga nada.
                        if (e && e.code === 10003) {
                            carrinhos.delete(id);
                            try { pagamentos.delete(id); } catch {}
                            removidos++;
                        }
                    }
                }
                log.ok('CARRINHOS', `${todos.length - removidos} carrinho(s) mantido(s), ${removidos} orfao(s) removido(s).`);
            } catch (e) {
                log.error('CARRINHOS', e.message);
            }
        })();

        // Bio (descricao) do bot: logo "Open" em emojis + textos. O status acima nao e alterado aqui.
        (async () => {
            try {
                const logo = await montarLogoOpen(client);
                const linhas = [
                    logo || '',
                    'Bot oficial da **Flux Applications**',
                    'Vendas automaticas com entrega imediata e pagamento via Pix!',
                    INVITE_URL
                ].filter(Boolean);
                await client.application.edit({ description: linhas.join('\n') });
                log.ok('BIO', 'Descricao do bot atualizada.');
            } catch (e) {
                log.error('BIO', e.message);
            }
        })();

        console.log('');
        log.step('SCHEDULERS', 'Iniciando workers de pagamento...');

        const verifScheduler   = new Scheduler('verificar-pgto',  CONFIG.VERIFY_INTERVAL_MS,  () => VerificarPagamento(client));
        const deliverScheduler = new Scheduler('entregar-pgto',   CONFIG.DELIVER_INTERVAL_MS, () => EntregarPagamentos(client));
        const robuxScheduler   = new Scheduler('verificar-robux', CONFIG.VERIFY_INTERVAL_MS,  () => VerificarPagamentoRobux(client));

        verifScheduler.start();
        log.ok('WORKER', `VerificarPagamento iniciado  ${C.gray}(intervalo ${CONFIG.VERIFY_INTERVAL_MS}ms · concorrencia ${CONFIG.MAX_CONCURRENT_VERIFY})${C.reset}`);

        deliverScheduler.start();
        log.ok('WORKER', `EntregarPagamentos iniciado   ${C.gray}(intervalo ${CONFIG.DELIVER_INTERVAL_MS}ms · concorrencia ${CONFIG.MAX_CONCURRENT_DELIVER})${C.reset}`);

        robuxScheduler.start();
        log.ok('WORKER', `VerificarPagamentoRobux iniciado ${C.gray}(intervalo ${CONFIG.VERIFY_INTERVAL_MS}ms)${C.reset}`);

        try { require('../../Functions/LojaDesign').iniciarVerificador(client); log.ok('WORKER', 'Verificador de pagamentos da Venda de Designers iniciado.'); }
        catch (e) { log.error('WORKER', 'Venda de Designers: ' + e.message); }

        console.log('');
        log.step('SISTEMAS', 'Carregando modulos adicionais...');

        try { restart(client); log.ok('RESTART', 'Notificacao de reinicio enviada.'); }
        catch (e) { log.error('RESTART', e.message); }

        try { await Varredura(client); log.ok('VARREDURA', 'Varredura inicial concluida.'); }
        catch (err) { log.error('VARREDURA', err.message); }

        try { await SincronizarDados(client); log.ok('DADOS', 'Sincronizacao inicial concluida.'); }
        catch (e) { log.error('DADOS', e.message); }

        setInterval(() => SincronizarDados(client).catch(() => {}), 7200000);
        setInterval(() => Varredura(client).catch(err => log.error('VARREDURA', err.message)), 86400000);

        try { carregarCache(); log.ok('CACHE', 'Cache de emojis carregado.'); }
        catch (e) { log.error('CACHE', e.message); }

        console.log('');
        console.log(`${C.green}${C.bold}  ✔ Flux Applications online e operando normalmente.${C.reset}`);
        console.log(`${C.gray}  ${INVITE_URL}${C.reset}`);
        console.log('');
    }
};