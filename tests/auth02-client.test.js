'use strict';
// Rodar:  node --test tests/auth02-client.test.js   (sem rede, sem Discord, sem dependências do bot)
// Copia Lib/Auth02Client.js para uma pasta temporária com link.json/.env/api_key.json próprios, para testar a
// resolução do domínio sem tocar nos arquivos reais.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const KEY = 'a'.repeat(64);
const BOT = '1464755747429679299';
const APP = '1559700000000000001';
const NEW_ORIGIN = 'https://openapplicantions.com.br';
const OLD_ORIGIN = 'https://openapplications.camposcloud.app';

function sandbox(files = {}, env = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auth02-'));
    fs.mkdirSync(path.join(dir, 'Lib'));
    for (const f of ['Auth02Client.js', 'DashboardHttp.js']) fs.copyFileSync(path.join(__dirname, '..', 'Lib', f), path.join(dir, 'Lib', f));
    const all = { 'api_key.json': JSON.stringify({ apiKey: KEY }), 'config.json': JSON.stringify({ CLIENT_ID: BOT }), ...files };
    for (const [name, content] of Object.entries(all)) fs.writeFileSync(path.join(dir, name), content);
    const saved = {};
    for (const k of ['DASHBOARD_API_URL', 'DASHBOARD_API_KEY', 'CLIENT_ID']) { saved[k] = process.env[k]; delete process.env[k]; }
    Object.assign(process.env, env);
    const modPath = path.join(dir, 'Lib', 'Auth02Client.js');
    delete require.cache[modPath];
    const mod = require(modPath);
    const restore = () => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } fs.rmSync(dir, { recursive: true, force: true }); };
    return { mod, restore };
}

const quiet = (fn) => { const w = console.warn, l = console.log; console.warn = () => {}; console.log = () => {}; try { return fn(); } finally { console.warn = w; console.log = l; } };

test('normalizeOrigin: aceita origem, rota de vendas e barras; descarta caminho/query/hash', () => {
    const { mod, restore } = sandbox();
    try {
        const n = mod.normalizeOrigin;
        assert.equal(n(NEW_ORIGIN), NEW_ORIGIN);
        assert.equal(n(NEW_ORIGIN + '/'), NEW_ORIGIN);
        assert.equal(n(NEW_ORIGIN + '/api/public/bot/sales'), NEW_ORIGIN);
        assert.equal(n(NEW_ORIGIN + '/auth02/verify?x=1#h'), NEW_ORIGIN);
        assert.equal(n('HTTPS://OpenApplicantions.com.br'), NEW_ORIGIN);
        assert.equal(n('http://localhost:3000/x'), 'http://localhost:3000');
        assert.equal(n('http://openapplicantions.com.br'), null); // http fora de localhost
        assert.equal(n('openapplicantions.com.br'), null);        // sem esquema
        assert.equal(n(''), null);
        assert.equal(n(null), null);
    } finally { restore(); }
});

test('link.json com a rota de vendas gera o redirect só com a origem', () => {
    const { mod, restore } = sandbox({ 'link.json': JSON.stringify({ dashboardUrl: NEW_ORIGIN + '/api/public/bot/sales' }) });
    try {
        assert.equal(quiet(() => mod.redirectUrl()), NEW_ORIGIN + '/auth02/verify');
    } finally { restore(); }
});

test('REGRESSÃO: DASHBOARD_API_URL antigo (ambiente/.env) NÃO sobrepõe o link.json novo', () => {
    for (const where of ['process', 'dotenv']) {
        const files = { 'link.json': JSON.stringify({ dashboardUrl: NEW_ORIGIN }) };
        let env = {};
        if (where === 'process') env = { DASHBOARD_API_URL: OLD_ORIGIN + '/api/public/bot/sales' };
        else files['.env'] = `DASHBOARD_API_URL=${OLD_ORIGIN}/api/public/bot/sales\n`;
        const { mod, restore } = sandbox(files, env);
        try {
            assert.equal(quiet(() => mod.redirectUrl()), NEW_ORIGIN + '/auth02/verify', `fonte antiga (${where}) venceu o link.json`);
            const d = quiet(() => mod.describe());
            assert.equal(d.source, 'link.json');
            assert.equal(d.conflicts.length, 1, 'o conflito deveria ser reportado');
            assert.equal(d.conflicts[0].origin, OLD_ORIGIN);
        } finally { restore(); }
    }
});

test('sem link.json, cai para o ambiente e depois para config.json', () => {
    let s = sandbox({}, { DASHBOARD_API_URL: NEW_ORIGIN });
    try { assert.equal(quiet(() => s.mod.describe().source), 'process.env.DASHBOARD_API_URL'); } finally { s.restore(); }
    s = sandbox({ 'config.json': JSON.stringify({ CLIENT_ID: BOT, dashboardApiUrl: NEW_ORIGIN + '/api/public/bot/sales' }) });
    try { assert.equal(quiet(() => s.mod.redirectUrl()), NEW_ORIGIN + '/auth02/verify'); } finally { s.restore(); }
});

test('sem domínio, chave ou bot id válidos => null (integração desligada)', () => {
    let s = sandbox({});
    try { assert.equal(s.mod.redirectUrl(), null); assert.equal(s.mod.authorizeLink(APP), null); } finally { s.restore(); }
    s = sandbox({ 'link.json': JSON.stringify({ dashboardUrl: NEW_ORIGIN }), 'api_key.json': JSON.stringify({ apiKey: 'curta' }) });
    try { assert.equal(quiet(() => s.mod.redirectUrl()), null); } finally { s.restore(); }
    s = sandbox({ 'link.json': JSON.stringify({ dashboardUrl: 'ftp://x.y' }) });
    try { assert.equal(s.mod.redirectUrl(), null); } finally { s.restore(); }
});

test('authorizeLink: client_id, state e redirect_uri corretos e codificados', () => {
    const { mod, restore } = sandbox({ 'link.json': JSON.stringify({ dashboardUrl: NEW_ORIGIN }) });
    try {
        const link = quiet(() => mod.authorizeLink(APP));
        const u = new URL(link);
        assert.equal(u.origin + u.pathname, 'https://discord.com/api/oauth2/authorize');
        assert.equal(u.searchParams.get('client_id'), APP);
        assert.equal(u.searchParams.get('state'), APP);
        assert.equal(u.searchParams.get('response_type'), 'code');
        assert.equal(u.searchParams.get('scope'), 'identify guilds.join');
        assert.equal(u.searchParams.get('redirect_uri'), 'https://openapplicantions.com.br/auth02/verify');
        assert.ok(!link.includes('openapplications'), 'domínio antigo no link');
        assert.equal(quiet(() => mod.authorizeLink('abc')), null, 'client_id inválido não gera link');
        assert.equal(quiet(() => mod.authorizeLink(undefined)), null);
    } finally { restore(); }
});

test('autorização e troca do code usam o MESMO redirect_uri (cálculo da Dashboard == cálculo do bot)', () => {
    // Mesma regra que src/lib/auth02-redirect.ts (auth02RedirectUriFrom): origem + /auth02/verify.
    const dashboardSide = (publicUrl) => { const u = new URL(publicUrl.trim()); return `${u.origin}/auth02/verify`; };
    for (const publicUrl of [NEW_ORIGIN, NEW_ORIGIN + '/', 'https://OpenApplicantions.com.br', NEW_ORIGIN + '/qualquer/coisa']) {
        const { mod, restore } = sandbox({ 'link.json': JSON.stringify({ dashboardUrl: NEW_ORIGIN + '/api/public/bot/sales' }) });
        try {
            const fromLink = new URL(quiet(() => mod.authorizeLink(APP))).searchParams.get('redirect_uri');
            assert.equal(fromLink, dashboardSide(publicUrl), `divergência para DASHBOARD_PUBLIC_URL=${publicUrl}`);
        } finally { restore(); }
    }
});

test('link.json do pacote entregue contém somente a origem do domínio novo', () => {
    const real = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'link.json'), 'utf8'));
    assert.deepEqual(real, { dashboardUrl: NEW_ORIGIN });
});
