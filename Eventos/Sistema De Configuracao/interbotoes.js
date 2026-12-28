const { configuracao, Emojis } = require("../../DataBaseJson/index");
const { imapConfigs } = require("../../Functions/configinter.js");
const core = require("../../Functions/ImapCore");
const {
  ModalBuilder,
  TextInputBuilder,
  ActionRowBuilder,
  InteractionType,
  TextInputStyle
} = require("discord.js");

const NEG = () => Emojis.get('negative') || '';
const OK = () => Emojis.get('checker') || '';

function textoTeste(r) {
    if (r.ok) return `${OK()} **Conexao OK** em \`${r.host}\`${Number.isFinite(r.total) ? ` (${r.total} e-mail(s) na caixa de entrada)` : ''}.`;
    const e = r.erro || {};
    return `${NEG()} **Falha na conexao:** ${e.mensagem || 'erro desconhecido'}${e.dica ? `\n${e.dica}` : ''}${e.detalhe ? `\n-# Resposta do servidor: \`${String(e.detalhe).replace(/`/g, "'")}\`` : ''}`;
}

module.exports = {
    name: 'interactionCreate',

    async run(interaction, client) {

        if (interaction.type === InteractionType.ModalSubmit) {

            if (interaction.customId === 'modal_set_imap_completo') {
                await interaction.deferUpdate().catch(() => {});

                const user = interaction.fields.getTextInputValue('imap_user').trim().toLowerCase();
                // a senha de app do Google aparece com espacos ("abcd efgh ijkl mnop"): tem que salvar sem eles
                const pass = interaction.fields.getTextInputValue('imap_pass').replace(/\s+/g, '');
                const bancoDigitado = interaction.fields.getTextInputValue('imap_banco').toLowerCase().trim();
                const chaveBruta = interaction.fields.getTextInputValue('imap_chavepix');
                let hostManual = '';
                try { hostManual = (interaction.fields.getTextInputValue('imap_host') || '').trim().toLowerCase(); } catch (e) { hostManual = ''; }

                if (!core.BANCOS[bancoDigitado]) {
                    return imapConfigs(interaction, { aviso: `${NEG()} **Erro:** banco \`${bancoDigitado}\` invalido. Use: \`nubank\`, \`inter\`, \`picpay\` ou \`outro\`. Nada foi salvo.` });
                }
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user)) {
                    return imapConfigs(interaction, { aviso: `${NEG()} **Erro:** e-mail invalido. Nada foi salvo.` });
                }
                if (pass.length < 8) {
                    return imapConfigs(interaction, { aviso: `${NEG()} **Erro:** a senha de aplicativo parece curta demais. Nada foi salvo.` });
                }
                if (hostManual && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(hostManual)) {
                    return imapConfigs(interaction, { aviso: `${NEG()} **Erro:** servidor IMAP invalido (ex.: \`imap.gmail.com\`). Nada foi salvo.` });
                }
                const chave = core.normalizarChavePix(chaveBruta);
                if (chave.erro) {
                    return imapConfigs(interaction, { aviso: `${NEG()} **Erro:** ${chave.erro} Nada foi salvo.` });
                }

                const teste = await core.descobrirHost(user, pass, hostManual);
                const host = teste.host || hostManual || core.hostSugerido(user) || 'imap.gmail.com';

                configuracao.set('pagamentos.imap.user', user);
                configuracao.set('pagamentos.imap.password', pass);
                try { configuracao.delete('pagamentos.imap.senha'); } catch (e) { /* campo antigo, pode nao existir */ }
                configuracao.set('pagamentos.imap.banco_atual', bancoDigitado);
                configuracao.set('pagamentos.imap.host', host);
                configuracao.set('pagamentos.imap.chavepiximap', chave.chave);
                core.resetar();

                let aviso = `${OK()} Credenciais salvas. Chave Pix registrada como \`${chave.chave}\` (${chave.tipo}).\n`;
                aviso += teste.ok
                    ? `${OK()} **Conexao OK** em \`${teste.host}\`${Number.isFinite(teste.total) ? ` (${teste.total} e-mail(s) na caixa de entrada)` : ''}.`
                    : textoTeste({ ok: false, erro: teste.erro });
                if (!teste.ok && configuracao.get('pagamentos.imap.status') === true) {
                    configuracao.set('pagamentos.imap.status', false);
                    aviso += `\n${NEG()} O IMAP foi **desativado** porque a conexao falhou. Corrija e ative de novo.`;
                }
                if (bancoDigitado === 'outro' && !core.dominiosAceitos(core.lerConfig()).length) {
                    aviso += `\n${NEG()} Banco "outro": informe o dominio do e-mail do banco no botao **Remetentes**, senao nenhum e-mail sera aceito.`;
                }
                return imapConfigs(interaction, { aviso });
            }

            if (interaction.customId === 'modal_set_imap_remetentes') {
                await interaction.deferUpdate().catch(() => {});
                const lista = core.listaDominios(interaction.fields.getTextInputValue('imap_remetentes'));
                const invalidos = lista.filter((d) => d !== '*' && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
                if (invalidos.length) {
                    return imapConfigs(interaction, { aviso: `${NEG()} **Erro:** dominio(s) invalido(s): \`${invalidos.join(', ')}\`. Nada foi salvo.` });
                }
                configuracao.set('pagamentos.imap.remetentes', lista.join(', '));
                return imapConfigs(interaction, { aviso: `${OK()} ${lista.length ? `Remetentes aceitos: \`${lista.join(', ')}\`${lista.includes('*') ? ' (**qualquer** remetente: menos seguro)' : ''}.` : 'Remetentes voltaram ao padrao do banco escolhido.'}` });
            }
        }

        if (interaction.isButton()) {

            if (interaction.customId === 'setImapCreds') {
                const cfg = core.lerConfig();
                const campo = (id, label, ph, valor, obrigatorio = true) => {
                    const t = new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(ph).setStyle(TextInputStyle.Short).setRequired(obrigatorio);
                    if (valor) t.setValue(String(valor).slice(0, 100));
                    return new ActionRowBuilder().addComponents(t);
                };
                const modal = new ModalBuilder()
                    .setCustomId('modal_set_imap_completo')
                    .setTitle('Configurar Sistema IMAP')
                    .addComponents(
                        campo('imap_user', 'SEU E-MAIL (LOGADO NO BANCO)', 'exemplo@gmail.com', cfg.user),
                        campo('imap_pass', 'SENHA DE APLICATIVO', 'Codigo de 16 letras do Google/Outlook', ''),
                        campo('imap_banco', 'QUAL O BANCO?', 'nubank, inter, picpay ou outro', cfg.banco),
                        campo('imap_chavepix', 'SUA CHAVE PIX', 'E-mail, CPF, CNPJ, Celular ou Aleatoria', cfg.chavePix),
                        campo('imap_host', 'SERVIDOR IMAP (OPCIONAL)', 'Deixe vazio para detectar sozinho', '', false)
                    );
                return interaction.showModal(modal);
            }

            if (interaction.customId === 'setImapRemetentes') {
                const cfg = core.lerConfig();
                const modal = new ModalBuilder()
                    .setCustomId('modal_set_imap_remetentes')
                    .setTitle('Remetentes aceitos')
                    .addComponents(new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('imap_remetentes')
                            .setLabel('DOMINIOS DO E-MAIL DO BANCO')
                            .setPlaceholder('Vazio = padrao do banco | * = qualquer (nao recomendado)')
                            .setStyle(TextInputStyle.Short).setRequired(false)
                            .setValue(String(cfg.remetentes || '').slice(0, 100))
                    ));
                return interaction.showModal(modal);
            }

            if (interaction.customId === 'testImapConn') {
                await interaction.deferUpdate().catch(() => {});
                const r = await core.testarConexao();
                return imapConfigs(interaction, { aviso: textoTeste(r) });
            }

            if (interaction.customId === 'toggleImapValorUnico') {
                await interaction.deferUpdate().catch(() => {});
                const ligado = core.lerConfig().valorUnico;
                configuracao.set('pagamentos.imap.aprovarPorValorUnico', !ligado);
                return imapConfigs(interaction, { aviso: !ligado
                    ? `${OK()} **Valor unico ligado.** Se o cliente errar o nome, o pedido ainda e aprovado quando e o unico pedido daquele valor nos ultimos 30 minutos.`
                    : `${OK()} **Valor unico desligado.** Agora so aprova quando o nome do pagador conferir.` });
            }

            if (interaction.customId === 'toggleImapStatus') {
                await interaction.deferUpdate().catch(() => {});
                const cfg = core.lerConfig();
                if (cfg.status) {
                    configuracao.set('pagamentos.imap.status', false);
                    return imapConfigs(interaction, { aviso: `${OK()} IMAP desativado. Pedidos IMAP que ja estavam aguardando continuam sendo conferidos.` });
                }
                const problemas = [];
                if (!cfg.pronto) problemas.push('Preencha e-mail e senha de aplicativo em **Editar Credenciais**.');
                const chave = core.normalizarChavePix(cfg.chavePix);
                if (chave.erro) problemas.push(`Chave Pix: ${chave.erro}`);
                if (!core.dominiosAceitos(cfg).length) problemas.push('Informe os remetentes aceitos no botao **Remetentes**.');
                if (problemas.length) {
                    return imapConfigs(interaction, { aviso: `${NEG()} **Nao foi possivel ativar:**\n${problemas.map((p) => `- ${p}`).join('\n')}` });
                }
                const teste = await core.testarConexao(cfg);
                if (!teste.ok) {
                    return imapConfigs(interaction, { aviso: `${NEG()} **Nao foi possivel ativar:** a conexao com o e-mail falhou.\n${textoTeste(teste)}` });
                }
                configuracao.set('pagamentos.imap.status', true);
                return imapConfigs(interaction, { aviso: `${OK()} IMAP **ativado**. ${textoTeste(teste)}` });
            }
            // (Voltar 'formasdepagamentos' e tratado so em configPagamentos.js para nao responder 3x a mesma interacao)
        }
    }
};
