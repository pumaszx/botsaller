const fs = require('fs');
const chokidar = require('chokidar');
const core = require('../../Functions/MensagemAutoCore');

let timer = null;
let running = false;
const jaAvisados = new Set();

async function checkAndSendMessages(client) {
    if (running) return;
    running = true;
    try {
        const lista = core.loadAll();
        const now = Date.now();

        for (const m of lista) {
            if (m.ativo !== true) continue;
            if (!Array.isArray(m.canais) || !m.canais.length) continue;

            const segundos = Number(m.intervalo);
            if (!Number.isFinite(segundos) || segundos < 30) continue;
            if (now - (Number(m.lastSent) || 0) < segundos * 1000) continue;

            const r = await core.enviar(client, m);

            for (const f of r.falhas) {
                const chave = `${m.id}:${f.canal}:${f.erro}`;
                if (jaAvisados.has(chave)) continue;
                jaAvisados.add(chave);
                console.error(`[MensagemAuto] #${m.id} falhou no canal ${f.canal}: ${f.erro}`);
            }

            if (r.enviados.length) {
                // Regrava so o estado de envio: edicoes feitas no painel/dashboard durante o envio nao se perdem.
                core.patchRuntime(m.id, { lastSent: now, lastMessageIds: m.lastMessageIds });
                console.log(`[MensagemAuto] Mensagem #${m.id} (${m.tipo}) enviada em ${r.enviados.length} canal(is).`);
            }
        }
    } catch (error) {
        console.error('[MensagemAuto] Erro no agendador:', error.message);
    } finally {
        running = false;
    }
}

module.exports = {
    name: 'ready',
    run: async (client) => {
        if (timer) clearInterval(timer);
        console.log('[MensagemAuto] Sistema iniciado.');
        await checkAndSendMessages(client);
        timer = setInterval(() => checkAndSendMessages(client), 30_000);
        if (timer.unref) timer.unref();

        if (fs.existsSync(core.FILE)) {
            chokidar.watch(core.FILE, { ignoreInitial: true })
                .on('change', () => console.log('[MensagemAuto] Configurações atualizadas.'));
        }
    },
    checkAndSendMessages,
};
