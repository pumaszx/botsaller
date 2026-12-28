const { EmojisHelper: Emojis } = require("../DataBaseJson");
/**
 * Sistema de Verificacao por Captcha (imagem + palavra)
 * Portado do botverificacao e integrado ao winbuxx usando ComponentsV2.
 */

const { ActionRowBuilder, ButtonBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle, ButtonStyle, StringSelectMenuBuilder } = require("discord.js");
let createCanvas = null;
try { createCanvas = require("@napi-rs/canvas").createCanvas; } catch {}
const { configuracao, EmojisHelper } = require("../DataBaseJson");
const { res } = require("../res");
const ModoPublico = require("./ModoPublico");

const E = (n) => { const v = EmojisHelper.get(n); return (v && v.trim()) ? v : ''; };

// ── Banco de animais / palavras ─────────────────────────────────────────────
const ANIMAL_BANK = [
    { emoji: '🐶', answer: 'cachorro', label: 'Cachorro' },
    { emoji: '🐱', answer: 'gato', label: 'Gato' },
    { emoji: '🐰', answer: 'coelho', label: 'Coelho' },
    { emoji: '🦊', answer: 'raposa', label: 'Raposa' },
    { emoji: '🐼', answer: 'panda', label: 'Panda' },
    { emoji: '🐸', answer: 'sapo', label: 'Sapo' },
    { emoji: '🐵', answer: 'macaco', label: 'Macaco' },
    { emoji: '🐯', answer: 'tigre', label: 'Tigre' },
    { emoji: '🦁', answer: 'leao', label: 'Leao' },
    { emoji: '🐨', answer: 'coala', label: 'Coala' },
];

// ── Estado em memoria ────────────────────────────────────────────────────────
const activeChallenges = new Map(); // userId → { answer, attempts, expires }
const userAttempts = new Map();     // userId → count

// ── Helpers ──────────────────────────────────────────────────────────────────
function btn(id, label, style, emoji) {
    const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
    if (emoji) b.setEmoji(emoji);
    return b;
}

function shuffle(arr) { return [...arr].sort(() => Math.random() - 0.5); }

function pickChallenge() {
    const animal = ANIMAL_BANK[Math.floor(Math.random() * ANIMAL_BANK.length)];
    const decoys = shuffle(ANIMAL_BANK.filter(a => a.answer !== animal.answer)).slice(0, 3);
    const options = shuffle([animal, ...decoys]);
    return { animal, options };
}

// Gera imagem captcha com canvas (ou null se canvas nao disponivel)
function generateCaptchaImage(text) {
    if (!createCanvas) return null;
    try {
        const canvas = createCanvas(320, 100);
        const ctx = canvas.getContext('2d');

        const gradient = ctx.createLinearGradient(0, 0, 320, 100);
        gradient.addColorStop(0, '#1a1a2e');
        gradient.addColorStop(1, '#16213e');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 320, 100);

        for (let i = 0; i < 8; i++) {
            ctx.strokeStyle = `rgba(255,255,255,${Math.random() * 0.15 + 0.05})`;
            ctx.lineWidth = Math.random() * 1.5 + 0.5;
            ctx.beginPath();
            ctx.moveTo(Math.random() * 320, Math.random() * 100);
            ctx.lineTo(Math.random() * 320, Math.random() * 100);
            ctx.stroke();
        }

        for (let i = 0; i < 40; i++) {
            ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.2})`;
            ctx.beginPath();
            ctx.arc(Math.random() * 320, Math.random() * 100, Math.random() * 2, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.font = 'bold 40px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const letters = text.toUpperCase().split('');
        letters.forEach((letter, i) => {
            const x = 30 + i * 36 + Math.random() * 8 - 4;
            const y = 50 + Math.random() * 12 - 6;
            const angle = (Math.random() - 0.5) * 0.3;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(angle);
            const h = Math.floor(Math.random() * 360);
            ctx.fillStyle = `hsl(${h}, 80%, 70%)`;
            ctx.fillText(letter, 0, 0);
            ctx.restore();
        });

        return canvas.toBuffer('image/png');
    } catch { return null; }
}

function randomCaptchaWord() {
    const words = ['DELTA', 'NEXUS', 'BLAZE', 'STORM', 'FROST', 'SOLAR', 'VAPOR', 'LUNAR', 'CRYPT', 'PRISM'];
    return words[Math.floor(Math.random() * words.length)];
}

// ── Painel de Configuracao ────────────────────────────────────────────────────
async function PainelVerificacao(interaction, client) {
    const verifyCanal = configuracao.get('verificacao.canal');
    const unverifiedRole = configuracao.get('verificacao.cargoNaoVerificado');
    const verifiedRole = configuracao.get('verificacao.cargoVerificado');
    const logCanal = configuracao.get('verificacao.logCanal');
    const habilitado = configuracao.get('verificacao.habilitado') || false;
    const modo = configuracao.get('verificacao.modo') || 'botoes';

    const canalTxt = verifyCanal ? `<#${verifyCanal}>` : '`Nao configurado`';
    const unverTxt = unverifiedRole ? `<@&${unverifiedRole}>` : '`Nao configurado`';
    const verTxt = verifiedRole ? `<@&${verifiedRole}>` : '`Nao configurado`';
    const logTxt = logCanal ? `<#${logCanal}>` : '`Nao configurado`';
    const statusTxt = habilitado ? `${E('ligado')} Habilitado` : `${E('desligado')} Desabilitado`;
    const modoTxt = modo === 'botoes' ? `${Emojis.get('_camp_emoji') || ''} Botoes (Animal)` : modo === 'imagem' ? `${Emojis.get('photo_emoji') || ''} Imagem (Texto)` : `${Emojis.get('_camp_emoji') || ''} Botoes`;
    const modoTxtPlain = modo === 'botoes' ? 'Botoes (Animal)' : modo === 'imagem' ? 'Imagem (Texto)' : 'Botoes';

    const podeHabilitar = !!(verifyCanal && verifiedRole);

    const row1 = new ActionRowBuilder().addComponents(
        btn('verif_config_canal', 'Canal de Verificacao', 2, 'logss'),
        btn('verif_config_unverole', 'Cargo Nao Verificado', 2, 'cargovery'),
        btn('verif_config_verrole', 'Cargo Verificado', 2, 'cargovery'),
    );
    const row2 = new ActionRowBuilder().addComponents(
        btn('verif_config_logcanal', 'Canal de Logs', 2, 'logss'),
        btn('verif_config_modo', `Modo: ${modoTxtPlain}`, 2, '_settings_emoji'),
    );
    const row3 = new ActionRowBuilder().addComponents(
        btn('verif_enviar_painel', 'Enviar Painel no Canal', 3, 'ligado'),
        btn('verif_toggle', habilitado ? 'Desabilitar' : 'Habilitar', habilitado ? 4 : 3, habilitado ? 'desligado' : 'ligado'),
        btn('voltarconfigs', 'Voltar', 2, '_back_emoji'),
    );

    const container = res.main(
        { type: 10, content: `-# Painel > Verificacao` },
        { type: 14 },
        { type: 10, content: `### ${E('sucesso') || ''} Sistema de Verificacao por Captcha` },
        { type: 14 },
        { type: 10, content: `> **Status:** ${statusTxt}\n> **Canal:** ${canalTxt}\n> **Cargo Nao Verificado:** ${unverTxt}\n> **Cargo Verificado:** ${verTxt}\n> **Log:** ${logTxt}\n> **Modo:** ${modoTxt}` },
        { type: 14 },
        { type: 10, content: `-# Configure o canal e o cargo verificado para habilitar.` }
    ).with({ components: [row1, row2, row3], flags: [64] });

    if (interaction.message == null) interaction.reply(container);
    else interaction.update(container);
}

async function EnviarPainelVerificacao(interaction, client) {
    const verifyCanal = configuracao.get('verificacao.canal');
    if (!verifyCanal) {
        return interaction.reply(res.main({ type: 10, content: `${E('negative')} Configure o canal de verificacao primeiro.` }).with({ flags: [64] }));
    }

    try {
        const ch = await client.channels.fetch(verifyCanal);
        const title = configuracao.get('verificacao.titulo') || 'Verificacao do Servidor';
        const desc = configuracao.get('verificacao.descricao') || 'Clique no botao abaixo para iniciar sua verificacao e liberar o acesso ao servidor.';

        const rowVerif = new ActionRowBuilder().addComponents(
            btn('verif_iniciar', 'Verificar', ButtonStyle.Success, Emojis.get('checker'))
        );

        await ch.send(ModoPublico.adaptar('verificacao', res.main(
            { type: 10, content: `### ${E('sucesso') || ''} ${title}` },
            { type: 14 },
            { type: 10, content: desc },
            { type: 14 },
            { type: 10, content: `-# Clique no botao para iniciar o processo de verificacao.` }
        ).with({ components: [rowVerif] })));

        interaction.reply(res.main(
            { type: 10, content: `${E('checker') || ''} Painel de verificacao enviado em <#${verifyCanal}>!` }
        ).with({ flags: [64] }));
    } catch (e) {
        interaction.reply(res.main({ type: 10, content: `${E('negative')} Erro: \`${e.message}\`` }).with({ flags: [64] }));
    }
}

// ── Iniciar verificacao (usuario clicou no botao do painel) ───────────────────
async function IniciarVerificacao(interaction, client) {
    const verifiedRole = configuracao.get('verificacao.cargoVerificado');
    const unverifiedRole = configuracao.get('verificacao.cargoNaoVerificado');
    const habilitado = configuracao.get('verificacao.habilitado');
    const maxTentativas = configuracao.get('verificacao.maxTentativas') || 5;

    if (!habilitado) {
        return interaction.reply(res.main({ type: 10, content: `${E('negative')} O sistema de verificacao esta desabilitado.` }).with({ flags: [64] }));
    }

    const member = interaction.member;

    // Ja verificado?
    if (verifiedRole && member.roles.cache.has(verifiedRole)) {
        return interaction.reply(res.main({ type: 10, content: `${E('checker') || ''} Voce ja esta verificado!` }).with({ flags: [64] }));
    }

    // Tentativas excedidas?
    const tentativas = userAttempts.get(interaction.user.id) || 0;
    if (tentativas >= maxTentativas) {
        return interaction.reply(res.main({ type: 10, content: `${E('negative')} Voce excedeu o numero maximo de tentativas. Entre em contato com um moderador.` }).with({ flags: [64] }));
    }

    const modo = configuracao.get('verificacao.modo') || 'botoes';

    if (modo === 'imagem') {
        await IniciarCaptchaImagem(interaction, client);
    } else {
        await IniciarCaptchaBotoes(interaction, client);
    }
}

async function IniciarCaptchaBotoes(interaction, client) {
    const { animal, options } = pickChallenge();
    activeChallenges.set(interaction.user.id, { answer: animal.answer, attempts: 0, expires: Date.now() + 3 * 60 * 1000, mode: 'botoes' });

    const row = new ActionRowBuilder().addComponents(
        ...options.map(opt => btn(`verif_resposta_${opt.answer}`, `${opt.emoji} ${opt.label}`, 2))
    );

    await interaction.reply(res.main(
        { type: 10, content: `-# Verificacao` },
        { type: 14 },
        { type: 10, content: `### ${E('sucesso') || ''} Desafio de Verificacao\nIdentifique o animal na descricao e clique no botao correto:\n\n**Qual e este animal? ${animal.emoji}**` },
        { type: 14 },
        { type: 10, content: `-# Voce tem 3 minutos para responder.` }
    ).with({ components: [row], flags: [64] }));
}

async function IniciarCaptchaImagem(interaction, client) {
    const word = randomCaptchaWord();
    activeChallenges.set(interaction.user.id, { answer: word.toLowerCase(), attempts: 0, expires: Date.now() + 3 * 60 * 1000, mode: 'imagem' });

    const imgBuffer = generateCaptchaImage(word);

    if (!imgBuffer) {
        return IniciarCaptchaBotoes(interaction, client);
    }

    const { AttachmentBuilder } = require('discord.js');
    const attachment = new AttachmentBuilder(imgBuffer, { name: 'captcha.png' });

    const modal = new ModalBuilder()
        .setCustomId('verif_modal_imagem')
        .setTitle('Verificacao por Imagem')
        .addComponents(
            new ActionRowBuilder().addComponents(
                new TextInputBuilder().setCustomId('verif_texto_captcha').setLabel('Digite o texto da imagem').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(20)
            )
        );

    try {
        await interaction.channel.send({ files: [attachment], content: `<@${interaction.user.id}>, resolva o captcha acima para se verificar. Voce tem 3 minutos.` });
        await interaction.showModal(modal);
    } catch {
        await IniciarCaptchaBotoes(interaction, client);
    }
}

// ── Processar resposta ────────────────────────────────────────────────────────
async function ProcessarRespostaVerificacao(interaction, client, resposta) {
    const challenge = activeChallenges.get(interaction.user.id);

    if (!challenge || Date.now() > challenge.expires) {
        activeChallenges.delete(interaction.user.id);
        return interaction.reply(res.main({ type: 10, content: `${E('negative')} Desafio expirado. Clique em Verificar novamente.` }).with({ flags: [64] }));
    }

    const correto = resposta.toLowerCase().trim() === challenge.answer.toLowerCase().trim();

    if (correto) {
        activeChallenges.delete(interaction.user.id);
        userAttempts.delete(interaction.user.id);
        await AplicarVerificacao(interaction, client);
    } else {
        challenge.attempts++;
        const maxTentativas = configuracao.get('verificacao.maxTentativas') || 5;
        const tentativas = (userAttempts.get(interaction.user.id) || 0) + 1;
        userAttempts.set(interaction.user.id, tentativas);

        if (tentativas >= maxTentativas) {
            activeChallenges.delete(interaction.user.id);
            return interaction.reply(res.main({ type: 10, content: `${E('negative')} Voce excedeu o limite de tentativas. Entre em contato com um moderador.` }).with({ flags: [64] }));
        }

        const restantes = maxTentativas - tentativas;
        const rowRetry = new ActionRowBuilder().addComponents(
            btn('verif_iniciar', 'Tentar Novamente', ButtonStyle.Secondary, Emojis.get('_change_emoji'))
        );
        interaction.reply(res.main(
            { type: 10, content: `${E('negative')} Resposta incorreta! Tentativas restantes: **${restantes}**` }
        ).with({ components: [rowRetry], flags: [64] }));
    }
}

async function AplicarVerificacao(interaction, client) {
    const verifiedRoleId = configuracao.get('verificacao.cargoVerificado');
    const unverifiedRoleId = configuracao.get('verificacao.cargoNaoVerificado');
    const logCanal = configuracao.get('verificacao.logCanal');
    const successMsg = configuracao.get('verificacao.msgSucesso') || 'Verificacao concluida com sucesso! Bem-vindo(a)!';

    // Responde na hora (o cargo pode demorar) e depois edita a resposta.
    if (!interaction.deferred && !interaction.replied) {
        await interaction.deferReply({ flags: [64] }).catch(() => {});
    }
    const responder = (payload) => (interaction.deferred || interaction.replied)
        ? interaction.editReply(payload)
        : interaction.reply(payload.flags ? payload : (payload.with ? payload.with({ flags: [64] }) : payload));

    // Motivo tecnico (so aparece no log e no console, nunca promete sucesso falso)
    const falhar = async (motivo) => {
        console.error(`[Verificacao] Falha ao dar cargo para ${interaction.user.tag} (${interaction.user.id}): ${motivo}`);
        if (logCanal) {
            try {
                const ch = await client.channels.fetch(logCanal);
                if (ch) await ch.send(res.main(
                    { type: 10, content: `-# Verificacao > Erro` },
                    { type: 14 },
                    { type: 10, content: `### ${E('negative')} Nao consegui dar o cargo\n> **Usuario:** ${interaction.user.tag} (\`${interaction.user.id}\`)\n> **Motivo:** ${motivo}` }
                ));
            } catch {}
        }
        return responder(res.main({ type: 10, content: `${E('negative')} Voce acertou o desafio, mas **nao consegui te entregar o cargo**. Avise um moderador.` }));
    };

    try {
        const guild = interaction.guild;
        if (!guild) return falhar('interacao fora de um servidor.');
        if (!verifiedRoleId) return falhar('o cargo de verificado nao esta configurado.');

        // Membro atualizado direto da API (o cache pode estar vazio ou desatualizado)
        let member = await guild.members.fetch({ user: interaction.user.id, force: true }).catch(() => null);
        if (!member) member = interaction.member;
        if (!member) return falhar('nao encontrei o membro no servidor.');

        const verifiedRole = guild.roles.cache.get(verifiedRoleId) || await guild.roles.fetch(verifiedRoleId).catch(() => null);
        if (!verifiedRole) return falhar(`o cargo de verificado (${verifiedRoleId}) nao existe mais. Configure de novo em /panel > Verificacao.`);
        if (verifiedRole.managed) return falhar(`o cargo ${verifiedRole.name} e gerenciado por uma integracao/bot e nao pode ser dado manualmente.`);

        const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
        if (!me) return falhar('nao consegui carregar o proprio bot no servidor.');
        if (!me.permissions.has('ManageRoles')) return falhar('o bot esta sem a permissao **Gerenciar Cargos**.');
        if (verifiedRole.position >= me.roles.highest.position) {
            return falhar(`o cargo ${verifiedRole.name} esta acima (ou na mesma posicao) do cargo do bot. Arraste o cargo do bot para cima dele em Configuracoes do Servidor > Cargos.`);
        }

        if (!member.roles.cache.has(verifiedRole.id)) {
            try {
                await member.roles.add(verifiedRole, 'Verificacao por captcha concluida');
            } catch (e) {
                return falhar(`erro do Discord ao adicionar o cargo: ${e.message}`);
            }
        }

        // Cargo de nao verificado: so remove depois que o verificado foi entregue; falha aqui nao cancela a verificacao
        if (unverifiedRoleId && member.roles.cache.has(unverifiedRoleId)) {
            const unRole = guild.roles.cache.get(unverifiedRoleId);
            if (!unRole) {
                console.error(`[Verificacao] Cargo de nao verificado (${unverifiedRoleId}) nao existe mais.`);
            } else if (unRole.managed || unRole.position >= me.roles.highest.position) {
                console.error(`[Verificacao] Nao consigo remover o cargo ${unRole.name}: gerenciado ou acima do cargo do bot.`);
            } else {
                await member.roles.remove(unRole, 'Verificacao por captcha concluida').catch((e) => {
                    console.error(`[Verificacao] Erro ao remover cargo de nao verificado: ${e.message}`);
                });
            }
        }

        await responder(res.main(
            { type: 10, content: `### ${E('checker') || ''} Verificacao Concluida!\n${successMsg}` }
        ));

        if (logCanal) {
            try {
                const ch = await client.channels.fetch(logCanal);
                if (ch) await ch.send(res.main(
                    { type: 10, content: `-# Verificacao > Log` },
                    { type: 14 },
                    { type: 10, content: `### ${E('checker') || ''} Usuario Verificado\n> **Usuario:** ${interaction.user.tag} (\`${interaction.user.id}\`)\n> **Quando:** <t:${Math.floor(Date.now()/1000)}:R>` }
                ));
            } catch {}
        }
    } catch (e) {
        console.error('[Verificacao] Erro inesperado:', e);
        try { await responder(res.main({ type: 10, content: `${E('negative')} Erro ao aplicar verificacao: \`${e.message}\`` })); } catch {}
    }
}

// ── Handlers de select da config ──────────────────────────────────────────────
async function HandleVerifSelect(interaction, client) {
    const cid = interaction.customId;
    if (cid === 'verif_select_canal') {
        configuracao.set('verificacao.canal', interaction.values[0]);
        return PainelVerificacao(interaction, client);
    }
    if (cid === 'verif_select_unverole') {
        configuracao.set('verificacao.cargoNaoVerificado', interaction.values[0]);
        return PainelVerificacao(interaction, client);
    }
    if (cid === 'verif_select_verrole') {
        configuracao.set('verificacao.cargoVerificado', interaction.values[0]);
        return PainelVerificacao(interaction, client);
    }
    if (cid === 'verif_select_logcanal') {
        configuracao.set('verificacao.logCanal', interaction.values[0]);
        return PainelVerificacao(interaction, client);
    }
}

async function HandleVerifButtons(interaction, client) {
    const cid = interaction.customId;

    if (cid === 'verif_config_canal') {
        return interaction.update(res.main(
            { type: 10, content: `-# Painel > Verificacao > Canal` },
            { type: 14 },
            { type: 10, content: `### Selecione o canal de verificacao` }
        ).with({
            components: [
                new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId('verif_select_canal').setPlaceholder('Canal de verificacao...').setChannelTypes(ChannelType.GuildText)),
                new ActionRowBuilder().addComponents(btn('verif_voltar_painel', 'Voltar', 2, '_back_emoji'))
            ], flags: [64]
        }));
    }
    if (cid === 'verif_config_unverole') {
        return interaction.update(res.main(
            { type: 10, content: `-# Painel > Verificacao > Cargo Nao Verificado` },
            { type: 14 },
            { type: 10, content: `### Selecione o cargo de nao verificado` }
        ).with({
            components: [
                new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId('verif_select_unverole').setPlaceholder('Cargo nao verificado...')),
                new ActionRowBuilder().addComponents(btn('verif_voltar_painel', 'Voltar', 2, '_back_emoji'))
            ], flags: [64]
        }));
    }
    if (cid === 'verif_config_verrole') {
        return interaction.update(res.main(
            { type: 10, content: `-# Painel > Verificacao > Cargo Verificado` },
            { type: 14 },
            { type: 10, content: `### Selecione o cargo de verificado` }
        ).with({
            components: [
                new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId('verif_select_verrole').setPlaceholder('Cargo verificado...')),
                new ActionRowBuilder().addComponents(btn('verif_voltar_painel', 'Voltar', 2, '_back_emoji'))
            ], flags: [64]
        }));
    }
    if (cid === 'verif_config_logcanal') {
        return interaction.update(res.main(
            { type: 10, content: `-# Painel > Verificacao > Canal de Logs` },
            { type: 14 },
            { type: 10, content: `### Selecione o canal de logs de verificacao` }
        ).with({
            components: [
                new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder().setCustomId('verif_select_logcanal').setPlaceholder('Canal de logs...').setChannelTypes(ChannelType.GuildText)),
                new ActionRowBuilder().addComponents(btn('verif_voltar_painel', 'Voltar', 2, '_back_emoji'))
            ], flags: [64]
        }));
    }
    if (cid === 'verif_config_modo') {
        const atual = configuracao.get('verificacao.modo') || 'botoes';
        const novo = atual === 'botoes' ? 'imagem' : 'botoes';
        configuracao.set('verificacao.modo', novo);
        return PainelVerificacao(interaction, client);
    }
    if (cid === 'verif_voltar_painel') return PainelVerificacao(interaction, client);
    if (cid === 'verif_toggle') {
        const hab = configuracao.get('verificacao.habilitado') || false;
        const verifyCanal = configuracao.get('verificacao.canal');
        const verifiedRole = configuracao.get('verificacao.cargoVerificado');
        if (!hab && (!verifyCanal || !verifiedRole)) {
            return interaction.reply(res.main({ type: 10, content: `${E('negative')} Configure o canal e o cargo verificado primeiro.` }).with({ flags: [64] }));
        }
        configuracao.set('verificacao.habilitado', !hab);
        return PainelVerificacao(interaction, client);
    }
    if (cid === 'verif_enviar_painel') return EnviarPainelVerificacao(interaction, client);
    if (cid === 'verif_iniciar') return IniciarVerificacao(interaction, client);

    if (cid.startsWith('verif_resposta_')) {
        const resposta = cid.replace('verif_resposta_', '');
        return ProcessarRespostaVerificacao(interaction, client, resposta);
    }
}

async function HandleVerifModal(interaction, client) {
    if (interaction.customId === 'verif_modal_imagem') {
        const texto = interaction.fields.getTextInputValue('verif_texto_captcha');
        return ProcessarRespostaVerificacao(interaction, client, texto);
    }
}

module.exports = {
    PainelVerificacao,
    EnviarPainelVerificacao,
    IniciarVerificacao,
    HandleVerifButtons,
    HandleVerifSelect,
    HandleVerifModal,
    activeChallenges,
    userAttempts
};
