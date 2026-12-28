const { JsonDatabase } = require('wio.db');
const { eAuto } = require("./EmojiAuto");
const { ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, StringSelectMenuBuilder, MessageFlags } = require('discord.js');
const { res } = require('../res');
const db = new JsonDatabase({ databasePath: './DataBaseJson/personalizarRecibo.json' });
const PADRAO = { accent: '#2563EB', background: '#0B101B', usarBanner: true, entregaCor: 'verde' };
const CORES_ENTREGA = ['verde','laranja','rosa','preto','branco','amarelo','vermelho','azul','roxo'];
function config() { return { ...PADRAO, ...(db.get('config') || {}) }; }
function salvar(patch) { db.set('config', { ...config(), ...patch }); }
function hex(v) { return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v); }
async function Pagina(interaction) {
 const c = config();
 const row = new ActionRowBuilder().addComponents(
  new ButtonBuilder().setEmoji(eAuto("_pincel_emoji")).setCustomId('mbot_recibo_cores').setLabel('Personalizar cores').setStyle(2),
  new ButtonBuilder().setEmoji(eAuto("_settings_emoji")).setCustomId('mbot_recibo_fundo').setLabel(c.usarBanner ? 'Desativar banner do produto' : 'Ativar banner do produto').setStyle(2),
  new ButtonBuilder().setEmoji(eAuto("desfazer")).setCustomId('mbot_recibo_reset').setLabel('Restaurar padrão').setStyle(2)
 );
 const voltar = new ActionRowBuilder().addComponents(new ButtonBuilder().setEmoji(eAuto("_back_emoji")).setCustomId('mbot_recibo_voltar').setLabel('Voltar').setStyle(2));
 const payload = res.main(
  { type: 10, content: '-# Painel > Configurar loja > Personalizar Loja > Entrega automática' }, { type: 14 },
  { type: 10, content: '## Personalização da mensagem de venda\nConfigure a aparência do recibo enviado quando uma compra é aprovada.' }, { type: 14 },
  { type: 10, content: `**Cor de destaque:** \`${c.accent}\`\n**Cor de fundo:** \`${c.background}\`\n**Banner do produto:** ${c.usarBanner ? '**Ativado** — usa o banner do produto comprado quando disponível.' : '**Desativado** — usa somente a cor de fundo configurada.'}\n\nAs alterações serão aplicadas aos próximos recibos.` },
  { type: 14 }, { type: 10, content: `**Cor da entrega automática:** \`${c.entregaCor || 'verde'}\`\nEscolha uma variante para a linha exibida no anúncio do produto.` },
  { type: 1, components: [new StringSelectMenuBuilder().setCustomId('mbot_recibo_entrega_cor').setPlaceholder('Escolher cor da entrega automática').addOptions(CORES_ENTREGA.map(cor => ({ label: cor.charAt(0).toUpperCase()+cor.slice(1), value: cor, default: (c.entregaCor || 'verde') === cor }))).toJSON()] },
  { type: 14 }, { type: 1, components: row.components.map(b => ({ type: 2, custom_id: b.data.custom_id, label: b.data.label, style: b.data.style, emoji: b.data.emoji })) },
  { type: 1, components: [{ emoji: eAuto("_back_emoji"), type: 2, custom_id: 'mbot_recibo_voltar', label: 'Voltar', style: 2 }] }
 );
 if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
 return interaction.update(payload);
}
async function ModalCores(interaction) {
 const c = config();
 const modal = new ModalBuilder().setCustomId('mbot_recibo_modal_cores').setTitle('Personalizar cores do recibo');
 modal.addComponents(
  new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('accent').setLabel('Cor de destaque (HEX)').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(7).setValue(c.accent)),
  new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('background').setLabel('Cor de fundo (HEX)').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(7).setValue(c.background))
 );
 return interaction.showModal(modal);
}
async function SalvarCores(interaction) {
 const accent = interaction.fields.getTextInputValue('accent').trim();
 const background = interaction.fields.getTextInputValue('background').trim();
 if (!hex(accent) || !hex(background)) return interaction.reply({ content: 'Use cores HEX válidas, por exemplo #2563EB e #0B101B.', flags: MessageFlags.Ephemeral });
 salvar({ accent: accent.toUpperCase(), background: background.toUpperCase() });
 await interaction.reply({ content: 'As cores do recibo foram atualizadas.', flags: MessageFlags.Ephemeral });
}
let _atualizando = false, _denovo = false;
// Reedita (devagar, em segundo plano) as mensagens de venda ja publicadas para mostrarem a cor nova.
function atualizarVendasPublicadas(client) {
 if (_atualizando) { _denovo = true; return; }
 _atualizando = true;
 setImmediate(async () => {
  try {
   do {
    _denovo = false;
    const { produtos } = require('../DataBaseJson');
    const { UpdateMessageProduto } = require('./SenderMessagesOrUpdates');
    const ids = (produtos.all() || []).filter(e => e && typeof e.ID === 'string' && !e.ID.includes('.') && e.data && Array.isArray(e.data.mensagens) && e.data.mensagens.length).map(e => e.ID).slice(0, 200);
    for (const id of ids) { await UpdateMessageProduto(client, id).catch(() => {}); await new Promise(r => setTimeout(r, 400)); }
   } while (_denovo);
  } catch (e) { console.error('[Entrega] nao consegui atualizar as vendas publicadas:', e && e.message); }
  finally { _atualizando = false; }
 });
}
async function SalvarCorEntrega(interaction) {
 const cor = interaction.values?.[0];
 if (!CORES_ENTREGA.includes(cor)) return;
 const EA = require('./EntregaAuto');
 // Se faltar algum emoji dessa cor no bot, cria agora (pode demorar mais que os 3s do Discord: confirma antes).
 if (EA.corIncompleta(cor)) {
  await interaction.deferUpdate().catch(() => {});
  await EA.garantirEmojisCor(interaction.client, cor);
 }
 salvar({ entregaCor: cor });
 atualizarVendasPublicadas(interaction.client);
 return Pagina(interaction);
}
async function AlternarFundo(interaction) { salvar({ usarBanner: !config().usarBanner }); return Pagina(interaction); }
async function Resetar(interaction) { db.set('config', { ...PADRAO }); return Pagina(interaction); }
module.exports = { config, salvar, PADRAO, Pagina, ModalCores, SalvarCores, SalvarCorEntrega, AlternarFundo, Resetar };
