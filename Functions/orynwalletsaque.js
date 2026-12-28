'use strict';
// Open Wallet dentro do bot: ver saldo, cadastrar chave Pix de saque e sacar.
// Tudo aqui e SO do dono do bot (config.json -> owner). O saque vai somente para a chave Pix cadastrada.
const crypto = require('crypto');
const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');
const OrynWallet = require('../Lib/OrynWallet');

const brl = (c) => (Number(c) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const TIPOS = ['CPF', 'CNPJ', 'EMAIL', 'TELEFONE', 'ALEATORIA'];
const MSG = {
    sem_chave: 'A Open Wallet nao esta configurada neste bot.',
    chave_invalida: 'A Open Wallet recusou a conexao. Avise quem administra o bot.',
    network: 'Nao consegui falar com a Open Wallet agora. Tente de novo.',
    timeout: 'A Open Wallet demorou para responder.',
    sem_chave_pix: 'Cadastre antes a chave Pix de saque (botao Chave Pix de saque).',
    saldo_insuficiente: 'Saldo insuficiente para esse saque.',
    tarifa_indisponivel: 'Nao consegui ler a tarifa de saque agora. Tente de novo.',
    invalid_amount: 'Valor invalido.',
    ledger_corrompido: 'O registro de vendas (walletLedger.json) esta corrompido. Saque bloqueado por seguranca: avise quem administra o bot.',
    ledger_ilegivel: 'Nao consegui ler o registro de vendas. Saque bloqueado por seguranca.',
    chave_fixada: 'A chave de saque esta fixada no wallet_key.json e nao pode ser alterada pelo Discord.',
};
const erro = (r) => MSG[r && r.error] || `Nao foi possivel concluir agora (${(r && r.error) || 'erro'}).`;

function ownerId() {
    // So aceita ID numerico valido do Discord; owner vazio/invalido => ninguem saca.
    try {
        const id = String(require('../config.json').owner || '').trim();
        return /^\d{17,20}$/.test(id) ? id : '';
    } catch (e) { return ''; }
}
const ehDono = (interaction) => { const o = ownerId(); return !!o && String(interaction.user && interaction.user.id) === o; };

async function handle(interaction) {
    const id = interaction.customId || '';
    if (!id.startsWith('owallet_')) return false;
    if (!ehDono(interaction)) {
        console.warn(`[Wallet] acesso negado a ${id} para ${interaction.user && interaction.user.id}`);
        await interaction.reply({ content: 'Somente o dono do bot pode usar a carteira.', ephemeral: true }).catch(() => {});
        return true;
    }

    if (interaction.isButton() && id === 'owallet_saldo') {
        await interaction.deferReply({ ephemeral: true });
        const r = await OrynWallet.carteira.saldo();
        if (!r.ok) return (await interaction.editReply({ content: erro(r) }), true);
        const s = r.saldo;
        const linhas = [
            `**Disponivel para saque:** ${brl(s.gastavel)}`,
            `**Total das suas vendas (ja sem taxas e saques):** ${brl(s.vendas)}`,
        ];
        if (s.vendas > s.gastavel) linhas.push(`**Aguardando liberacao do provedor:** ${brl(s.vendas - s.gastavel)}`);
        linhas.push(r.chave ? `**Chave Pix de saque:** ${r.chave.tipo} \`${r.chave.masked}\`` : '**Chave Pix de saque:** nao cadastrada');
        await interaction.editReply({ content: linhas.join('\n') });
        return true;
    }
    if (interaction.isButton() && id === 'owallet_sacar') {
        await interaction.showModal(new ModalBuilder().setCustomId(`owallet_sacar_m:${crypto.randomUUID()}`).setTitle('Sacar da Open Wallet').addComponents(
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('valor').setLabel('Valor em reais (ex: 25,50)').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(12)),
        ));
        return true;
    }
    if (interaction.isModalSubmit() && id.startsWith('owallet_sacar_m:')) {
        const reqId = id.split(':')[1];
        const txt = String(interaction.fields.getTextInputValue('valor') || '').replace(/[^\d,.]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
        const cents = Math.round(Number(txt) * 100);
        if (!Number.isSafeInteger(cents) || cents < 1) return (await interaction.reply({ content: 'Valor invalido.', ephemeral: true }), true);
        await interaction.deferReply({ ephemeral: true });
        if (!ehDono(interaction)) return (await interaction.editReply({ content: 'Somente o dono do bot pode usar a carteira.' }), true);
        const r = await OrynWallet.carteira.sacar(reqId, cents);
        if (r.ok) {
            console.log(`[Wallet] saque pedido: bruto=${cents} enviado=${r.enviadoCents} tarifa=${r.tarifaCents} txid=${r.txid} por ${interaction.user.id}`);
            await interaction.editReply({ content: `Saque pedido. Voce recebe **${brl(r.enviadoCents)}** (tarifa ${brl(r.tarifaCents)}; total debitado ${brl(r.debitadoCents)}). Status: **${r.situacao}**. Confira em Ver saldo.` });
        } else if (r.error === 'abaixo_do_minimo') await interaction.editReply({ content: `Valor abaixo do minimo de saque (${brl(r.minimo)}).` });
        else if (r.error === 'saldo_insuficiente') await interaction.editReply({ content: `Saldo insuficiente: voce so pode sacar o que vendeu. Disponivel para saque: ${brl(r.gastavel || 0)}.` });
        else if (r.incerto) await interaction.editReply({ content: 'Nao tenho como confirmar se o saque saiu (a Open Wallet nao respondeu). **Confira em Ver saldo antes de tentar de novo**; nao repita se o saldo ja diminuiu.' });
        else await interaction.editReply({ content: erro(r) });
        return true;
    }
    if (interaction.isButton() && id === 'owallet_chave') {
        await interaction.showModal(new ModalBuilder().setCustomId('owallet_chave_m').setTitle('Chave Pix de saque').addComponents(
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('tipo').setLabel(`Tipo: ${TIPOS.join(', ')}`).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(10)),
            new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('chave').setLabel('Chave Pix').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(120)),
        ));
        return true;
    }
    if (interaction.isModalSubmit() && id === 'owallet_chave_m') {
        if (!ehDono(interaction)) return (await interaction.reply({ content: 'Somente o dono do bot pode usar a carteira.', ephemeral: true }), true);
        const r = OrynWallet.carteira.definirChave(interaction.fields.getTextInputValue('tipo'), interaction.fields.getTextInputValue('chave'));
        console.log(`[Wallet] chave de saque ${r.ok ? 'alterada' : 'recusada'} por ${interaction.user.id}`);
        await interaction.reply({ content: r.ok ? `Chave salva: ${r.chave.tipo} \`${r.chave.masked}\`. Os saques vao somente para ela.` : (r.error === 'chave_fixada' ? erro(r) : `Chave invalida. Tipos: ${TIPOS.join(', ')}. Confira o formato.`), ephemeral: true });
        return true;
    }
    return false;
}

module.exports = { handle };
