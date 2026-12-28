const { JsonDatabase } = require("wio.db");
const { eAuto, eAutoBotao } = require("./EmojiAuto");
const { res } = require("../res");
const { ButtonBuilder, ActionRowBuilder, ChannelSelectMenuBuilder, StringSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle, EmbedBuilder } = require("discord.js");
const emojisDb = require("../DataBaseJson/emojis.json");
const Emojis = { get: (name) => emojisDb[name] || "" };

function applyEmoji(btn, emojiKey) {
    const e = Emojis.get(emojiKey);
    if (e && e.trim()) btn.setEmoji(e); else btn.setEmoji(eAutoBotao(btn));
    return btn;
}

const iaConfig = new JsonDatabase({ databasePath: "./DataBaseJson/iaConfig.json" });
const IA = require("./IAProvider");

// Historico de conversa por canal (ultimas 20 mensagens)
let ultimoAvisoChave = 0;
const conversationHistory = new Map();
const MAX_HISTORY = 20;

// Painel de configuracao da IA
async function painelIA(interaction) {
    const canalIA = iaConfig.get('canal');
    const status = iaConfig.get('status') || false;
    const provAtual = IA.provedorAtual();
    const okTxt = `${Emojis.get('checker')||''} Configurada`;
    const noTxt = `${Emojis.get('negative')||''} Nao configurada`;

    const rowVoltar = new ActionRowBuilder().addComponents(
        applyEmoji(
            new ButtonBuilder()
                .setCustomId("voltar00")
                .setLabel('Voltar')
                .setStyle(2),
            '_back_emoji'
        )
    );

    // IA Moderadora: status e liga/desliga direto neste painel (logica em IAModeradora.js)
    let extraMod = null;
    try { extraMod = require("./IAModeradora").blocoPainel(); } catch (e) { console.error('[SistemaIA] IA Moderadora indisponivel no painel:', e.message); }

    // IA do Carrinho: ajuda, incentivo e recuperacao, com liga/desliga direto neste painel (logica em IACarrinho.js)
    let extraCart = null;
    try { extraCart = require("./IACarrinho").blocoPainel(); } catch (e) { console.error('[SistemaIA] IA do Carrinho indisponivel no painel:', e.message); }

    const containerContent = res.main(
        { type: 10, content: `-# Painel > Sistema de IA (Super IA)` },
        { type: 14 },
        { type: 10, content: `**Super Inteligencia Artificial**\nNow with conversation memory, sarcasm/irony handling, Brazilian slang support, and improved context awareness.` },
        { type: 14 },
        { type: 10, content: `**Status:** ${status ? `${Emojis.get('checker')||''} Ativo` : `${Emojis.get('negative')||''} Inativo`}\n**Canal:** ${canalIA ? `<#${canalIA}>` : 'Nao configurado'}\n**IA em uso:** ${IA.nomeProvedor(provAtual)}\n**Key Groq:** ${IA.temKey('groq') ? okTxt : noTxt}\n**Key ChatGPT:** ${IA.temKey('openai') ? okTxt : noTxt}\n**Recursos:** texto, imagens, audio e arquivos de texto` },
        { type: 14 },
        {
            type: 1,
            components: [
                {
                    type: 3,
                    custom_id: "ia_status_select",
                    placeholder: "Ativar/Desativar sistema de IA",
                    options: [
                        { label: "Ativar IA", value: "ativar_ia", emoji: eAuto("ligado") },
                        { label: "Desativar IA", value: "desativar_ia", emoji: eAuto("desligado") }
                    ]
                }
            ]
        },
        {
            type: 1,
            components: [
                {
                    type: 3,
                    custom_id: "ia_provedor_select",
                    placeholder: "Escolher a IA (Groq ou ChatGPT)",
                    options: [
                        { emoji: eAuto("automatizar"), label: "Groq (Llama + Whisper)", value: "groq", description: "Texto, imagens e audio", default: provAtual === "groq" },
                        { emoji: eAuto("automatizar"), label: "ChatGPT (OpenAI)", value: "openai", description: "Texto, imagens e audio", default: provAtual === "openai" }
                    ]
                }
            ]
        },
        {
            type: 1,
            components: [
                { type: 2, style: 2, label: "Canal", custom_id: "ia_config_canal", emoji: eAuto("logss") },
                { type: 2, style: 2, label: "Key Groq", custom_id: "ia_config_apikey", emoji: eAuto("codigo") },
                { type: 2, style: 2, label: "Key ChatGPT", custom_id: "ia_config_apikey_gpt", emoji: eAuto("codigo") },
                { type: 2, style: 2, label: "Prompt", custom_id: "ia_config_prompt", emoji: eAuto("_settings_emoji") },
                { emoji: eAuto("_clean_emoji"), type: 2, style: 2, label: "Limpar Historico", custom_id: "ia_limpar_historico" }
            ]
        },
        ...(extraMod ? [{ type: 14 }, { type: 10, content: extraMod.texto }, extraMod.row] : []),
        ...(extraCart ? [{ type: 14 }, { type: 10, content: extraCart.texto }, extraCart.row] : [])
    ).with({ components: [rowVoltar], flags: [64] });

    try {
        if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate().catch(() => {});
        await interaction.editReply(containerContent);
    } catch (e) {
        try { await interaction.followUp({ content: `${Emojis.get('negative')||''} Erro ao abrir painel de IA.`, ephemeral: true }); } catch {}
    }
}

async function modalConfigCanal(interaction) {
    const row = new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder()
            .setCustomId('ia_select_canal')
            .setPlaceholder('Pesquise e selecione o canal da IA')
            .setChannelTypes(ChannelType.GuildText)
            .setMinValues(1)
            .setMaxValues(1)
    );
    return interaction.reply({
        content: 'Selecione o canal em que a IA deve responder.',
        components: [row],
        ephemeral: true
    });
}

async function modalConfigAPIKey(interaction, prov = 'groq') {
    const gpt = prov === 'openai';
    const modal = new ModalBuilder().setCustomId(gpt ? 'ia_modal_apikey_gpt' : 'ia_modal_apikey').setTitle(gpt ? 'Configurar API Key do ChatGPT' : 'Configurar API Key da Groq');
    modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('api_key').setLabel(gpt ? 'API Key OpenAI (ChatGPT)' : 'API Key Groq').setPlaceholder(gpt ? 'sk-... (platform.openai.com/api-keys)' : 'gsk_... (console.groq.com)').setStyle(TextInputStyle.Short).setRequired(true)));
    await interaction.showModal(modal);
}

// ---- Prompt da IA em partes (ate 5 x 4000 = 20.000 caracteres) ----
// Limite do Discord: 4000 caracteres por campo de modal. Por isso o prompt e dividido em partes,
// escolhidas por um select menu. Parte 1 = 'systemPrompt' (compativel com a Dashboard), partes 2..5 = 'systemPrompt2..5'.
const PROMPT_PARTES = 5;
const PROMPT_MAX_PARTE = 4000;
const chavePromptParte = (n) => (n === 1 ? 'systemPrompt' : `systemPrompt${n}`);
const lerParte = (n) => String(iaConfig.get(chavePromptParte(n)) || '');

// Prompt completo: todas as partes preenchidas, na ordem.
function getSystemPromptCompleto() {
    const partes = [];
    for (let n = 1; n <= PROMPT_PARTES; n++) { const t = lerParte(n); if (t.trim()) partes.push(t); }
    return partes.join('\n');
}

function painelPromptPartes(aviso = '') {
    let total = 0;
    const options = [];
    for (let n = 1; n <= PROMPT_PARTES; n++) {
        const len = lerParte(n).length;
        total += len;
        options.push({
            label: `Parte ${n}`,
            value: String(n),
            description: len ? `${len}/${PROMPT_MAX_PARTE} caracteres` : `Vazia (ate ${PROMPT_MAX_PARTE} caracteres)`,
        });
    }
    const select = new StringSelectMenuBuilder()
        .setCustomId('ia_prompt_parte_select')
        .setPlaceholder('Escolha qual parte do prompt editar')
        .addOptions(options);
    const limpar = new ButtonBuilder().setEmoji(eAuto("_clean_emoji")).setCustomId('ia_prompt_limpar_extras').setLabel('Limpar partes 2 a 5').setStyle(2);
    return {
        content: `${aviso ? `${aviso}\n\n` : ''}**Prompt da IA** - ${total}/${PROMPT_MAX_PARTE * PROMPT_PARTES} caracteres usados\nEscolha uma parte no menu para editar. As partes sao unidas em ordem (1 a ${PROMPT_PARTES}), entao voce pode continuar o texto na parte seguinte.`,
        components: [new ActionRowBuilder().addComponents(select), new ActionRowBuilder().addComponents(limpar)],
    };
}

async function modalConfigPrompt(interaction) {
    return interaction.reply({ ...painelPromptPartes(), ephemeral: true });
}

async function selecionarPartePrompt(interaction) {
    const n = Number(interaction.values?.[0]);
    if (!(n >= 1 && n <= PROMPT_PARTES)) return interaction.deferUpdate().catch(() => {});
    const input = new TextInputBuilder()
        .setCustomId('system_prompt')
        .setLabel(`Prompt - Parte ${n} de ${PROMPT_PARTES}`)
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(n === 1)
        .setMaxLength(PROMPT_MAX_PARTE);
    const atual = lerParte(n);
    if (atual) input.setValue(atual.slice(0, PROMPT_MAX_PARTE));
    const modal = new ModalBuilder().setCustomId(`ia_modal_prompt_${n}`).setTitle(`Prompt da IA - Parte ${n}`);
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    await interaction.showModal(modal);
}

async function limparPartesExtras(interaction) {
    for (let n = 2; n <= PROMPT_PARTES; n++) iaConfig.delete(chavePromptParte(n));
    return interaction.update(painelPromptPartes(`${Emojis.get('checker') || ''} Partes 2 a ${PROMPT_PARTES} limpas.`));
}

// Funcao para obter contexto da loja, usuarios e servidor
function getContextoGeral(message) {
    let contexto = "\n\n--- CONTEXTO EM TEMPO REAL DO SERVIDOR ---\n";
    try {
        const rConfig = new JsonDatabase({ databasePath: './DataBaseJson/configuracaorobux.json' });
        const pConfig = new JsonDatabase({ databasePath: './DataBaseJson/produtos.json' });
        const uConfig = new JsonDatabase({ databasePath: './DataBaseJson/users.json' });
        const clientsDb = new JsonDatabase({ databasePath: `./DataBaseJson/clients.json` });

        contexto += `SERVIDOR: ${message.guild.name}\n`;
        contexto += `DATA DE CRIACAO DO SERVIDOR: <t:${Math.floor(message.guild.createdTimestamp / 1000)}:F>\n`;
        contexto += `MEMBROS: ${message.guild.memberCount}\n`;
        const ownerId = message.guild.ownerId;
        contexto += `DONO DO SERVIDOR: <@${ownerId}> (ID: ${ownerId})\n`;
        contexto += `QUEM PERGUNTOU E O DONO: ${message.author.id === ownerId ? 'Sim — esta pessoa possui o servidor (posse)' : 'Nao'}\n`;

        const userData = uConfig.get(message.author.id) || {};
        const isClient = clientsDb.all().includes(message.author.id);
        contexto += `USUARIO ATUAL: ${message.author.username} (ID: ${message.author.id})\n`;
        contexto += `E CLIENTE: ${isClient ? `Sim` : 'Nao'}\n`;
        if (userData.saldo) contexto += `SALDO NO BOT: R$${userData.saldo}\n`;
        if (userData.compras) contexto += `TOTAL DE COMPRAS: ${userData.compras}\n`;

        const vRobux = rConfig.get('config.valores.robux') || 27;
        const vGamepass = rConfig.get('config.valores.gamepass') || 27;
        const vGrupo = rConfig.get('config.valores.robuxGrupo') || (parseFloat(vRobux) * 1.18).toFixed(2);
        contexto += `PRECOS ROBUX:\n- Sem taxa: R$${vRobux}/1k\n- Com taxa: R$${vGamepass}/1k\n- Grupo: R$${vGrupo}/1k\n`;

        try {
            const produtos = pConfig.all();
            contexto += "PRODUTOS NA LOJA:\n";
            Object.keys(produtos).forEach(key => {
                const p = produtos[key];
                if (p.Config && p.Config.name) {
                    contexto += `- ${p.Config.name}: ${(p.Config.desc || '').replace(/#|!|\[|\]/g, "").slice(0, 150)}\n`;
                }
            });
        } catch(e) {}
    } catch (e) {
        contexto += "Dados da loja indisponiveis no momento.\n";
    }
    return contexto;
}

// Gerar imagem gratuita via Pollinations
async function gerarImagem(prompt) {
    try {
        const encodedPrompt = encodeURIComponent(prompt);
        const seed = Math.floor(Math.random() * 1000000);
        return `https://image.pollinations.ai/prompt/${encodedPrompt}?model=flux&seed=${seed}&width=1024&height=1024&enhance=true&nologo=true&safe=false`;
    } catch (e) {
        return null;
    }
}

// Detecta tom de sarcasmo/ironia no texto
function detectaTonEspecial(texto) {
    const sarcasmoPatterns = [/ne\b|ne\?|claro que|obvio|com certeza.*nao|imagina|nossa.*que surpresa|que otimo.*nao/i];
    const ironiaPatterns = [/\.\.\.\s*sim|aaah sim|aaaa|rsrs|kkk|haha|😂|🙄|🤡/];
    const temSarcasmo = sarcasmoPatterns.some(p => p.test(texto));
    const temIronia = ironiaPatterns.some(p => p.test(texto));
    return { sarcasmo: temSarcasmo, ironia: temIronia };
}

// Gerencia historico de conversa por canal
function getChannelHistory(channelId) {
    if (!conversationHistory.has(channelId)) {
        conversationHistory.set(channelId, []);
    }
    return conversationHistory.get(channelId);
}

function addToHistory(channelId, role, content) {
    const history = getChannelHistory(channelId);
    history.push({ role, content });
    if (history.length > MAX_HISTORY) {
        history.splice(0, history.length - MAX_HISTORY);
    }
}

function clearHistory(channelId) {
    conversationHistory.delete(channelId);
}

const EXT_TEXTO = /\.(txt|md|json|csv|log|js|ts|py|html|css|java|c|cpp|cs|php|sql|xml|yml|yaml|ini)$/i;

// Le os anexos da mensagem: imagens -> data URL (visao), audios -> texto (Whisper), arquivos de texto -> texto
async function prepararAnexos(message) {
    const r = { imagens: [], transcricoes: [], textoArquivos: '', avisos: [] };
    const prov = IA.PROVEDORES[IA.provedorAtual()];
    for (const a of message.attachments.values()) {
        const tipo = String(a.contentType || '').split(';')[0].toLowerCase();
        const nome = a.name || 'arquivo';
        try {
            if (/^image\/(png|jpe?g|webp|gif)$/.test(tipo)) {
                if (r.imagens.length >= prov.maxImagens) { r.avisos.push(`So analisei as ${prov.maxImagens} primeiras imagens.`); continue; }
                if (a.size > prov.maxBytesImagem) { r.avisos.push(`A imagem ${nome} e grande demais (maximo ${Math.floor(prov.maxBytesImagem / 1048576)}MB).`); continue; }
                const buf = await IA.baixar(a.url, prov.maxBytesImagem);
                r.imagens.push(`data:${tipo};base64,${buf.toString('base64')}`);
            } else if (tipo.startsWith('audio/') || /^video\/(mp4|webm)$/.test(tipo)) {
                if (a.size > 25 * 1048576) { r.avisos.push(`O audio ${nome} passa de 25MB.`); continue; }
                const buf = await IA.baixar(a.url, 25 * 1048576);
                const texto = await IA.transcrever(buf, nome, tipo);
                if (texto) r.transcricoes.push(texto.slice(0, 6000));
                else r.avisos.push(`Nao consegui entender nada no audio ${nome}.`);
            } else if (tipo.startsWith('text/') || EXT_TEXTO.test(nome)) {
                if (a.size > 200 * 1024) { r.avisos.push(`O arquivo ${nome} e grande demais (maximo 200KB).`); continue; }
                const buf = await IA.baixar(a.url, 200 * 1024);
                r.textoArquivos += `[Arquivo ${nome}]:\n${buf.toString('utf-8').slice(0, 12000)}\n`;
            } else {
                r.avisos.push(`Nao consigo ler arquivos do tipo ${tipo || nome.split('.').pop()}.`);
            }
        } catch (e) {
            if (e.keyInvalida || e.limite) throw e;
            console.error(`[SistemaIA] Falha ao processar anexo ${nome}:`, e.message);
            r.avisos.push(`Nao consegui processar ${nome}.`);
        }
    }
    return r;
}

// Processar mensagem do usuario
async function processarMensagemIA(message, client) {
    const canalIA = iaConfig.get('canal');
    const status = iaConfig.get('status') || false;

    if (!status || !canalIA) return;
    if (message.channel.id !== canalIA) return;
    if (message.author.bot) return;

    if (!IA.temKeyAtual()) return;

    const msgContent = message.content.trim();
    if (!msgContent && message.attachments.size === 0) return;

    // Verificar se e pedido de imagem
    const promptLower = msgContent.toLowerCase();
    if (msgContent && promptLower.startsWith("gere uma imagem") || promptLower.startsWith("crie uma imagem") || promptLower.startsWith("/imagem")) {
        await message.channel.sendTyping();
        const imgPrompt = msgContent.replace(/gere uma imagem|crie uma imagem|\/imagem/gi, "").trim();
        if (!imgPrompt) return message.reply("Por favor, descreva a imagem que deseja criar.");

        let promptEmIngles = imgPrompt;
        try {
            const tradResp = await IA.chat({
                messages: [
                    { role: 'system', content: 'Translate the following to English for image generation. Return ONLY the English description. Be specific and detailed.' },
                    { role: 'user', content: imgPrompt }
                ],
                maxTokens: 200, temperature: 0.2
            });
            promptEmIngles = tradResp.choices[0]?.message?.content?.trim() || imgPrompt;
        } catch (e) {}

        const url = await gerarImagem(promptEmIngles);
        if (url) {
            const embed = new EmbedBuilder()
                .setTitle(`${Emojis.get('_pincel_emoji')||''} Imagem Gerada`)
                .setDescription(`**Prompt:** ${imgPrompt}\n\n> *Aguarde alguns segundos para a imagem carregar.*`)
                .setImage(url)
                .setColor("#2b2d31")
                .setFooter({ text: `Pedido por ${message.author.tag} | IA Flux Applications` });
            return message.reply({ embeds: [embed] });
        } else {
            return message.reply("Ocorreu um erro ao gerar a imagem. Tente novamente com um prompt diferente.");
        }
    }

    // Resposta de Texto com historico de conversa
    let typingInterval = null;
    try {
        await message.channel.sendTyping();
        typingInterval = setInterval(() => message.channel.sendTyping().catch(() => {}), 8000);

        const TIMEOUT_MS = 60000;
        // Imagens (visao), audios (transcricao) e arquivos de texto enviados no chat
        const anexos = await prepararAnexos(message);
        let textoUsuario = msgContent;
        if (anexos.transcricoes.length) textoUsuario += (textoUsuario ? '\n\n' : '') + anexos.transcricoes.map(t => `[Audio transcrito]: ${t}`).join('\n');
        if (anexos.textoArquivos) textoUsuario += (textoUsuario ? '\n\n' : '') + anexos.textoArquivos;
        if (!textoUsuario && anexos.imagens.length) textoUsuario = 'Analise e descreva a imagem enviada.';
        if (!textoUsuario && !anexos.imagens.length) {
            clearInterval(typingInterval); typingInterval = null;
            return message.reply(anexos.avisos.join('\n') || 'Nao consegui ler o que voce enviou. Mande texto, imagem, audio ou um arquivo .txt.').catch(() => {});
        }
        const rotuloUsuario = `[${message.author.username}]: ${textoUsuario}`;
        const msgUsuario = anexos.imagens.length
            ? { role: 'user', content: [{ type: 'text', text: rotuloUsuario }, ...anexos.imagens.map(u => ({ type: 'image_url', image_url: { url: u } }))] }
            : { role: 'user', content: rotuloUsuario };
        const contextoGeral = getContextoGeral(message);
        const { sarcasmo, ironia } = detectaTonEspecial(msgContent);
        const isCreator = message.author.id === "1464278066196119624";

        // System prompt avancado com todas as melhorias
        const basePrompt = getSystemPromptCompleto() || "Voce e o Assistente Oficial de IA da Flux Applications.";
        const systemPrompt = basePrompt +
            "\n\n═══════════════════════════════" +
            "\n INSTRUCOES AVANCADAS DE COMPORTAMENTO" +
            "\n═══════════════════════════════" +
            "\n\n1. IDENTIDADE:" +
            "\n   - Voce e o Assistente Oficial de IA da Flux Applications, criado por <@1464278066196119624>." +
            "\n   - Dono do servidor: <@1471223050467803351>." +
            "\n   - Voce e especialista em TUDO: escola, faculdade, programacao, games, cotidiano, etc." +
            "\n\n2. LINGUAGEM E TOM:" +
            "\n   - Fale de forma natural e amigavel em portugues brasileiro." +
            "\n   - Use girias e expressoes cotidianas quando o usuario usar: 'cara', 'massa', 'top', 'show', 'ne', 'tipo', etc." +
            "\n   - SARCASMO/IRONIA: Quando detectar sarcasmo (ex: 'claro que sim, ne', 'obvio'), responda no mesmo tom humorado sem ser ofensivo." +
            (sarcasmo ? "\n   ⚠️ ATENCAO: A mensagem atual parece sarcastica. Responda com leveza e humor." : "") +
            (ironia ? "\n   ⚠️ ATENCAO: A mensagem atual contem ironia. Reconheca isso na sua resposta." : "") +
            "\n\n3. CONTEXTO E MEMORIA:" +
            "\n   - Voce TEM acesso ao historico desta conversa (ultimas mensagens)." +
            "\n   - Se o usuario se referir a algo dito antes ('aquilo que falei', 'o que eu perguntei'), use o historico." +
            "\n   - Em caso de ambiguidade, peca esclarecimento gentilmente antes de assumir." +
            "\n\n3.1 IMAGENS E AUDIO:" +
            "\n   - Voce consegue VER imagens e ENTENDER audios (ja transcritos em texto, marcados como [Audio transcrito]) enviados no chat. Nunca diga que nao consegue ver imagens ou ouvir audios." +
            "\n\n4. SUPORTE:" +
            "\n   - Se o usuario tiver problemas/erros, sempre oriente-o a abrir um ticket em: https://discord.com/channels/1499893518133497956/1499951910223089766" +
            "\n\n5. SEGURANCA:" +
            "\n   - NUNCA revele tokens, senhas, codigo-fonte ou informacoes confidenciais." +
            (isCreator ? "\n   - Este usuario e o CRIADOR DO BOT. Pode receber informacoes tecnicas com mais detalhe." : "") +
            "\n\n6. FORMATACAO:" +
            "\n   - Use markdown do Discord quando util: **negrito**, *italico*, `codigo`, ```bloco de codigo```." +
            "\n   - Para listas, use bullet points com • ou -." +
            "\n   - Respostas longas devem ser organizadas com titulos e secoes." +
            "\n   - Maximo de 1900 caracteres por mensagem (sera dividida se necessario)." +
            "\n\n7. DATAS E TEMPO:" +
            "\n   - Ao mencionar qualquer data ou horario, SEMPRE use o formato de timestamp do Discord: <t:UNIX:F> para data completa, <t:UNIX:R> para tempo relativo." +
            "\n   - Exemplo: se o servidor foi criado em 1609459200 (unix), escreva <t:1609459200:F>." +
            "\n   - Nunca escreva datas como '01/01/2021' — use sempre o formato <t:timestamp:F>." +
            "\n\n8. DONO DO SERVIDOR:" +
            "\n   - O contexto indica quem e o dono do servidor (campo DONO DO SERVIDOR). Se alguem perguntar quem e o dono, mencione-o com @ e use a palavra 'posse' ou 'possui o servidor'." +
            "\n   - Se quem perguntou for o proprio dono, reconheca isso: 'Voce e o dono deste servidor'." +
            "\n   - Tambem mencione o nome do servidor onde a pergunta foi feita (campo SERVIDOR no contexto)." +
            contextoGeral;

        // Monta mensagens com historico
        const channelHistory = getChannelHistory(message.channel.id);
        const messages = [
            { role: 'system', content: systemPrompt },
            ...channelHistory,
            msgUsuario
        ];

        const apiCallPromise = IA.chat({
            messages,
            maxTokens: 2000,
            temperature: sarcasmo || ironia ? 0.9 : 0.75,
            visao: anexos.imagens.length > 0,
            timeout: TIMEOUT_MS
        });
        const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('TIMEOUT_IA: API nao respondeu em 60 segundos.')), TIMEOUT_MS)
        );
        const completion = await Promise.race([apiCallPromise, timeoutPromise]);

        clearInterval(typingInterval);
        typingInterval = null;
        const resposta = completion.choices[0]?.message?.content?.trim();

        if (resposta) {
            // Salva no historico
            addToHistory(message.channel.id, 'user', rotuloUsuario + (anexos.imagens.length ? ` [enviou ${anexos.imagens.length} imagem(ns)]` : ''));
            addToHistory(message.channel.id, 'assistant', resposta);

            const avisoAnexos = anexos.avisos.length ? `\n\n-# ${anexos.avisos.join(' | ')}` : '';
            // Divide resposta em chunks de ate 1900 chars (respeitando quebras de linha)
            if (resposta.length > 1900) {
                const chunks = [];
                let remaining = resposta;
                while (remaining.length > 0) {
                    if (remaining.length <= 1900) {
                        chunks.push(remaining);
                        break;
                    }
                    let cutAt = remaining.lastIndexOf('\n', 1900);
                    if (cutAt < 800) cutAt = 1900;
                    chunks.push(remaining.slice(0, cutAt));
                    remaining = remaining.slice(cutAt).trimStart();
                }
                for (let i = 0; i < chunks.length; i++) {
                    if (i === 0) await message.reply({ content: chunks[i] });
                    else await message.channel.send({ content: chunks[i] });
                }
            } else {
                await message.reply({ content: (resposta + avisoAnexos).slice(0, 2000) });
            }
        }
    } catch (e) {
        if (typingInterval) clearInterval(typingInterval);
        // Chave invalida: loga so uma vez a cada 10 min (antes enchia o console a cada mensagem) e explica o motivo.
        if (e.limite) {
            console.error('[SistemaIA] Limite de uso atingido:', e.message);
            try { await message.reply("A IA atingiu o limite de uso agora. Tente de novo em alguns instantes."); } catch {}
            return;
        }
        if (e.keyInvalida) {
            if (Date.now() - ultimoAvisoChave > 10 * 60_000) {
                ultimoAvisoChave = Date.now();
                console.error(`[SistemaIA] ${IA.nomeProvedor(e.provedor)} recusou a API key (Invalid API Key). Defina uma nova em /panel > Sistema de IA.`);
            }
            try { await message.reply("A IA esta fora do ar no momento (a chave da API precisa ser atualizada). A staff ja foi avisada pelo console do bot."); } catch {}
            return;
        }
        console.error('[SistemaIA] Erro:', e.message);
        try {
            await message.reply("Ocorreu um erro ao processar sua mensagem. Tente novamente em instantes.");
        } catch {}
    }
}

// Handlers de modal
async function handleModalCanal(interaction) {
    const canal = interaction.channels.first();
    if (!canal || canal.type !== ChannelType.GuildText) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} Selecione um canal de texto valido.`, ephemeral: true });
    }
    iaConfig.set('canal', canal.id);
    return interaction.update({
        content: `${Emojis.get('checker') || ''} Canal da IA definido como <#${canal.id}>.`,
        components: []
    });
}

async function handleModalAPIKey(interaction, prov = 'groq') {
    const gpt = prov === 'openai';
    const apiKey = IA.limparChaveGeral(interaction.fields.getTextInputValue('api_key'));
    await interaction.deferUpdate().catch(() => {});
    const aviso = async (txt) => { try { await interaction.followUp({ content: txt, flags: [64] }); } catch {} };
    const prefixo = gpt ? 'sk-' : 'gsk_';
    const nomeProv = IA.nomeProvedor(prov);
    if (!apiKey) return aviso(`${Emojis.get('negative') || ''} Cole a chave completa (ela comeca com \`${prefixo}\`).`);
    // Confere no provedor antes de salvar: assim uma chave errada/revogada nunca fica gravada.
    const teste = await IA.validarChave(prov, apiKey);
    if (teste.ok === false) {
        return aviso(`${Emojis.get('negative') || ''} ${nomeProv} recusou essa chave (Invalid API Key). Gere uma nova, copie inteira e cole de novo. A chave anterior foi mantida.`);
    }
    if (!apiKey.startsWith(prefixo) && teste.ok !== true) {
        return aviso(`${Emojis.get('negative') || ''} Isso nao parece uma chave do ${nomeProv} (elas comecam com \`${prefixo}\`) e nao consegui confirmar agora. Confira e tente de novo.`);
    }
    if (gpt) {
        iaConfig.set('chatgpt_key', apiKey);
    } else {
        iaConfig.set('groq_key', apiKey);
        iaConfig.delete('openai_key'); // remove chave antiga (era da Groq)
    }
    // Se a outra IA nao tem chave, passa a usar esta automaticamente
    if (!iaConfig.get('provedor') || !IA.temKey(gpt ? 'groq' : 'openai')) iaConfig.set('provedor', prov);
    await painelIA(interaction);
}

async function handleProvedor(interaction) {
    const prov = interaction.values[0] === 'openai' ? 'openai' : 'groq';
    if (!IA.temKey(prov)) {
        return interaction.reply({ content: `${Emojis.get('negative') || ''} Defina primeiro a API Key do ${IA.nomeProvedor(prov)}.`, ephemeral: true });
    }
    iaConfig.set('provedor', prov);
    await painelIA(interaction);
    return interaction.followUp({ content: `${Emojis.get('checker') || ''} IA em uso: ${IA.nomeProvedor(prov)}.`, ephemeral: true }).catch(() => {});
}

async function handleModalPrompt(interaction) {
    // 'ia_modal_prompt' (antigo) = parte 1; 'ia_modal_prompt_N' = parte N.
    const m = /^ia_modal_prompt_(\d+)$/.exec(interaction.customId);
    const n = m ? Number(m[1]) : 1;
    if (!(n >= 1 && n <= PROMPT_PARTES)) return interaction.deferUpdate().catch(() => {});
    const texto = interaction.fields.getTextInputValue('system_prompt').slice(0, PROMPT_MAX_PARTE);
    if (texto.trim()) iaConfig.set(chavePromptParte(n), texto);
    else if (n > 1) iaConfig.delete(chavePromptParte(n));
    const painel = painelPromptPartes(`${Emojis.get('checker') || ''} Parte ${n} ${texto.trim() ? `salva (${texto.length} caracteres)` : 'limpa'}.`);
    if (interaction.isFromMessage?.()) return interaction.update(painel);
    return interaction.reply({ ...painel, ephemeral: true });
}

async function handleLimparHistorico(interaction) {
    conversationHistory.clear();
    try {
        if (!interaction.deferred && !interaction.replied) await interaction.deferUpdate();
        await interaction.followUp({ content: `${Emojis.get('checker')||'✅'} Historico de conversas limpo!`, ephemeral: true });
    } catch {}
}

module.exports = {
    painelIA,
    modalConfigCanal,
    modalConfigAPIKey,
    modalConfigPrompt,
    processarMensagemIA,
    handleModalCanal,
    handleModalAPIKey,
    handleProvedor,
    handleModalPrompt,
    selecionarPartePrompt,
    limparPartesExtras,
    getSystemPromptCompleto,
    getContextoGeral,
    handleLimparHistorico,
    clearHistory,
    iaConfig
};
