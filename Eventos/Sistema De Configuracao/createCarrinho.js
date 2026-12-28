
const Discord = require("discord.js")
const { eAutoBotao } = require("../../Functions/EmojiAuto");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, AttachmentBuilder, StringSelectMenuBuilder } = require("discord.js")
const { produtos, carrinhos, configuracao, pagamentos } = require("../../DataBaseJson");
const { QuickDB } = require("../../Lib/quickdb-shim");
const { GerenciarCampos, GerenciarCampos2 } = require("../../Functions/GerenciarCampos");
const { MessageStock } = require("../../Functions/ConfigEstoque.js");
const { MessageCreate, montarSelectOpcoes, UpdateMessageProduto } = require("../../Functions/SenderMessagesOrUpdates");
const { isInfinito, estoqueDisponivel, estoqueLabel, retirarItens } = require("../../Functions/EstoqueInfinito");
const CreateCarrinhoModule = require("../../Functions/CreateCarrinho");
const { CreateCarrinho } = CreateCarrinhoModule;
// Fallback defensivo: se por qualquer motivo o import de VerificacoesCarrinho
// vier quebrado (ex.: versao desatualizada do arquivo em producao), usamos
// esta implementacao local equivalente para nunca deixar a compra travar.
const VerificacoesCarrinho = typeof CreateCarrinhoModule.VerificacoesCarrinho === 'function'
    ? CreateCarrinhoModule.VerificacoesCarrinho
    : function (infos) {
        if (!infos || infos.estoque <= 0) return { error: 400, message: `Sem Stock Disponivel` };
        return { status: 202 };
    };
const { DentroCarrinho1, DentroCarrinho2, DentroCarrinhoPix, DentroCarrinhoEfiBank, DentroCarrinhoMisticPay, DentroCarrinhoEvoPay, DentroCarrinhoKavroPay, DentroCarrinhoGoatPay, DentroCarrinhoImap, DentroCarrinhoOrynWallet } = require("../../Functions/DentroCarrinho");
const { enviarLogJogo } = require("../../Functions/GamepassProdutos");
const { VerificarCupom } = require("../../Functions/VerificarCupom");
const { getPermissions } = require("../../Functions/PermissionsCache.js");
const db = new QuickDB()
const { EmojisHelper } = require("../../DataBaseJson");

const Emojis = EmojisHelper;

// Retorna o emoji se valido, ou o fallback, ou null
function safeEmoji(name, fallback) {
    const e = EmojisHelper.get(name);
    if (e && e.trim().length > 0) return e;
    return (fallback && fallback.trim().length > 0) ? fallback : null;
}

// So chama .setEmoji() se o emoji for valido
function applyEmoji(btn, name, fallback) {
    const e = safeEmoji(name, fallback);
    if (e) btn.setEmoji(e); else btn.setEmoji(eAutoBotao(btn));
    return btn;
}


async function gerarQRCodeSeguro(pixCode) {
    try {
        const { qrGenerator } = require('../../Lib/QRCodeLib.js');
        const qr = new qrGenerator({ imagePath: './Lib/aaaaa.png' });
        const qrcode = await qr.generate(pixCode);
        const buffer = Buffer.from(qrcode.response, "base64");
        return new AttachmentBuilder(buffer, { name: "payment.png" });
    } catch (error) {
        console.log('[QR CODE] Servidor limitado ou erro ao gerar imagem, usando apenas codigo copia e cola');
        return null;
    }
}


async function abrirPagamentoDireto(interaction, client) {
    const goatStatus = !!(configuracao.get("pagamentos.GoatPaySystem") && configuracao.get("pagamentos.goatpaytoken"));
    const kavroStatus = !!(configuracao.get("pagamentos.KavroPaySystem") && configuracao.get("pagamentos.kavropaytoken"));
    const evoStatus = !!(configuracao.get("pagamentos.EvoPaySystem") && configuracao.get("pagamentos.evopaytoken"));
    const misticStatus = configuracao.get("pagamentos.MisticSystem") || false;
    const imapStatus = configuracao.get("pagamentos.imap.status") || false;
    const efiStatus = configuracao.get("pagamentos.sistema_efi") || false;

    const OW = require("../../Lib/OrynWallet");
    const walletLigadaNoPainel = configuracao.get("pagamentos.OrynWalletSystem") !== false;
    let walletOk = OW.isEnabled();
    if (!walletOk && walletLigadaNoPainel) {
        try {
            const st = OW.getState();
            if (st.configured && st.lastError !== 'chave_invalida') {
                await Promise.race([OW.refresh().catch(() => {}), new Promise(r => setTimeout(r, 2500))]);
                walletOk = OW.isEnabled();
            }
        } catch (e) {}
    }
    const outroGateway = goatStatus || kavroStatus || evoStatus || misticStatus || imapStatus || efiStatus;
    if (!(walletOk && walletLigadaNoPainel) && !outroGateway) {
        return DentroCarrinhoPix(interaction, client);
    }

    if (walletOk && walletLigadaNoPainel) {
        return DentroCarrinhoOrynWallet(interaction, client);
    } else if (goatStatus) {
        return DentroCarrinhoGoatPay(interaction, client);
    } else if (kavroStatus) {
        return DentroCarrinhoKavroPay(interaction, client);
    } else if (evoStatus) {
        return DentroCarrinhoEvoPay(interaction, client);
    } else if (misticStatus) {
        return DentroCarrinhoMisticPay(interaction, client);
    } else if (imapStatus) {
        return DentroCarrinhoImap(interaction, client);
    } else if (efiStatus) {
        return DentroCarrinhoEfiBank(client, interaction);
    } else {
        return DentroCarrinhoPix(interaction, client);
    }
}


module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {


        if (interaction.type == Discord.InteractionType.ModalSubmit) {

            if (interaction.customId === 'modal_cupom_flux') {
                let cupom = interaction.fields.getTextInputValue('cupom_flux');
                await VerificarCupom(interaction, cupom)
            }

            if (interaction.customId === 'modal_qtd_item') {
                let qtd = interaction.fields.getTextInputValue('qtd_flux');
                const ggg = carrinhos.get(interaction.channel.id)
                if (!ggg) return interaction.reply({ content: `${Emojis.get(`negative`) || ''} Carrinho nao encontrado.`, ephemeral: true });

                if (ggg && ggg.infos.tipo === 'jogo') {
                    if (isNaN(qtd) || qtd <= 0 || qtd % 1 !== 0) {
                        return interaction.reply({ content: `Quantidade invalida.`, ephemeral: true });
                    }
                    await carrinhos.set(`${interaction.channel.id}.quantidadeselecionada`, parseInt(qtd));
                    return DentroCarrinho1(interaction, 1);
                }

                const hhhh = produtos.get(`${ggg.infos.produto}.Campos`)
                const gggaaa = hhhh.find(campo22 => campo22.Nome === ggg.infos.campo)

                if (isNaN(qtd) || qtd <= 0 || qtd % 1 !== 0) {
                    return interaction.reply({
                        content: `${Emojis.get(`question_emoji`)} A quantidade \`${qtd}\` nao e um numero inteiro valido ou e menor ou igual a zero, tente novamente.`,
                        ephemeral: true
                    });
                }
                if (gggaaa && qtd > estoqueDisponivel(gggaaa)) {
                    return interaction.reply({
                        content: `${Emojis.get(`negative`)} A quantidade solicitada de \`${qtd}\` excede o ${isInfinito(gggaaa) ? `limite por compra (\`${estoqueDisponivel(gggaaa)}\`)` : `estoque disponivel`}.`,
                        ephemeral: true
                    });
                }
                await carrinhos.set(`${interaction.channel.id}.quantidadeselecionada`, parseInt(qtd))
                return DentroCarrinho1(interaction, 1)
            }

            if (interaction.customId === 'modal_add_item') {
                let qtd = interaction.fields.getTextInputValue('qtd_flux_add');
                const ggg = carrinhos.get(interaction.channel.id)
                if (!ggg) return interaction.reply({ content: `${Emojis.get(`negative`) || ''} Carrinho nao encontrado.`, ephemeral: true });
                const campoEscolhido = carrinhos.get(`${interaction.channel.id}.campo_temporario_add`)
                if (!campoEscolhido) return interaction.reply({ content: `${Emojis.get(`negative`) || ''} Nenhum campo selecionado.`, ephemeral: true });
                if (isNaN(qtd) || qtd <= 0 || qtd % 1 !== 0) {
                    return interaction.reply({ content: `${Emojis.get(`question_emoji`)} Quantidade invalida.`, ephemeral: true });
                }
                const hhhh = produtos.get(`${ggg.infos.produto}.Campos`) || []
                const gggaaa = hhhh.find(campo22 => campo22.Nome === campoEscolhido)
                if (!gggaaa) return interaction.reply({ content: `${Emojis.get(`negative`) || ''} Campo nao encontrado.`, ephemeral: true });
                if (qtd > estoqueDisponivel(gggaaa)) {
                    return interaction.reply({ content: `${Emojis.get(`negative`)} A quantidade solicitada de \`${qtd}\` excede o ${isInfinito(gggaaa) ? `limite por compra (\`${estoqueDisponivel(gggaaa)}\`)` : `estoque disponivel`}.`, ephemeral: true });
                }
                await carrinhos.set(`${interaction.channel.id}.infos.campo`, campoEscolhido)
                await carrinhos.set(`${interaction.channel.id}.quantidadeselecionada`, parseInt(qtd))
                await carrinhos.delete?.(`${interaction.channel.id}.campo_temporario_add`)
                return DentroCarrinho1(interaction, 1)
            }
        }





        let infos = {}

        if (interaction.isButton()) {
            // Atualiza lastActivity para evitar fechamento por inatividade
            try {
                const carrinhoAtual = carrinhos.get(interaction.channel?.id);
                if (carrinhoAtual) {
                    carrinhoAtual.lastActivity = Date.now();
                    carrinhos.set(interaction.channel.id, carrinhoAtual);
                }
            } catch (e) {}

            // IMAP: o cliente digitou o nome do pagador errado -> corrige sem refazer o pedido
            if (interaction.customId == 'imap_corrigir_nome') {
                const idCanal = interaction.channel.id;
                const cart = carrinhos.get(idCanal);
                const pg = pagamentos.get(idCanal);
                if (!cart || !pg || !pg.pagamentos || pg.pagamentos.method !== 'imap') {
                    return interaction.reply({ content: `${Emojis.get('negative') || ''} | Nao ha um pagamento por e-mail aguardando neste carrinho.`, flags: 64 }).catch(() => {});
                }
                if (!cart.user || cart.user.id !== interaction.user.id) {
                    return interaction.reply({ content: `${Emojis.get('negative') || ''} | So quem abriu o carrinho pode corrigir o nome.`, flags: 64 }).catch(() => {});
                }
                const { pedidos: pedidosDb } = require("../../DataBaseJson");
                if (pedidosDb.get(idCanal)) {
                    return interaction.reply({ content: `${Emojis.get('negative') || ''} | Esse pedido ja foi aprovado.`, flags: 64 }).catch(() => {});
                }
                const idModalNome = `modal_imap_nome_${interaction.user.id}_${Date.now()}`;
                const campoNome = new TextInputBuilder()
                    .setCustomId('nome_completo')
                    .setLabel('NOME DO TITULAR (IGUAL AO BANCO)')
                    .setPlaceholder('Nome completo, exatamente como aparece no banco')
                    .setStyle(2).setRequired(true);
                if (pg.pagamentos.pagador) campoNome.setValue(String(pg.pagamentos.pagador).slice(0, 100));
                await interaction.showModal(new ModalBuilder().setCustomId(idModalNome).setTitle('Corrigir nome do pagador').addComponents(new ActionRowBuilder().addComponents(campoNome)));
                interaction.awaitModalSubmit({ filter: (i) => i.customId === idModalNome && i.user.id === interaction.user.id, time: 120000 })
                    .then(async (submitted) => {
                        const novoNome = submitted.fields.getTextInputValue('nome_completo').trim();
                        const { validateBankNameWithAI } = require("../../Functions/ImapMonitor");
                        const nomeOk = novoNome.length >= 3 && await validateBankNameWithAI(novoNome).catch(() => true);
                        if (!nomeOk) {
                            return submitted.reply({ content: `${Emojis.get('negative') || ''} | Esse nome nao parece valido. Digite o nome completo do titular, como aparece no banco.`, flags: 64 }).catch(() => {});
                        }
                        if (pedidosDb.get(idCanal)) {
                            return submitted.reply({ content: `${Emojis.get('negative') || ''} | Esse pedido ja foi aprovado.`, flags: 64 }).catch(() => {});
                        }
                        pagamentos.set(`${idCanal}.pagamentos.pagador`, novoNome);
                        carrinhos.set(`${idCanal}.pagamentos.pagador`, novoNome);
                        return submitted.reply({ content: `${Emojis.get('checker') || ''} | Nome do pagador atualizado para **${novoNome}**. A confirmacao do pagamento continua automatica.`, flags: 64 }).catch(() => {});
                    })
                    .catch(() => { /* modal expirou */ });
                return;
            }

            if (interaction.customId == 'codigocopiaecola') {
                const yy = await carrinhos.get(interaction.channel.id)
                interaction.reply({ content: `${yy.pagamentos.cp}`, ephemeral: true })

            }

            
            if (interaction.customId == `codigocopiaecola_gerado`) {
                const pag = await pagamentos.get(interaction.channel.id)
                if (pag && pag.pagamentos && pag.pagamentos.cp) {
                    interaction.reply({ content: `${pag.pagamentos.cp}`, ephemeral: true })
                } else {
                    interaction.reply({ content: `${Emojis.get(`negative`)} Codigo PIX nao encontrado!`, ephemeral: true })
                }
            }

if (interaction.customId == 'pagarpix') {
    return abrirPagamentoDireto(interaction, client);

    /* legacy flow below kept unreachable intentionally
    const goatStatus = !!(configuracao.get("pagamentos.GoatPaySystem") && configuracao.get("pagamentos.goatpaytoken"));
    const kavroStatus = !!(configuracao.get("pagamentos.KavroPaySystem") && configuracao.get("pagamentos.kavropaytoken"));
    const evoStatus = !!(configuracao.get("pagamentos.EvoPaySystem") && configuracao.get("pagamentos.evopaytoken"));
    const misticStatus = configuracao.get("pagamentos.MisticSystem") || false;
    const imapStatus = configuracao.get("pagamentos.imap.status") || false; 
    const efiStatus = configuracao.get("pagamentos.sistema_efi") || false;

    const OW = require("../../Lib/OrynWallet");
    const walletLigadaNoPainel = configuracao.get("pagamentos.OrynWalletSystem") !== false;
    let walletOk = OW.isEnabled();
    if (!walletOk && walletLigadaNoPainel) {
        try {
            const st = OW.getState();
            if (st.configured && st.lastError !== 'chave_invalida') {
                await Promise.race([OW.refresh().catch(() => {}), new Promise(r => setTimeout(r, 2500))]);
                walletOk = OW.isEnabled();
            }
        } catch (e) { }
    }
    const _outroGateway = goatStatus || kavroStatus || evoStatus || misticStatus || imapStatus || efiStatus;
    if (!(walletOk && walletLigadaNoPainel) && !_outroGateway) {
        const st = OW.getState();
        console.warn(`[Pix] Open Wallet nao usada: ${!walletLigadaNoPainel ? 'desligada em /panel > Formas de Pagamento' : `indisponivel (${st.configured ? (st.lastError || 'conta bloqueada/sem resposta') : 'sem chave no wallet_key.json'})`}. Nenhum outro gateway configurado, caindo no Mercado Pago.`);
    }

           if (walletOk && walletLigadaNoPainel) {

           DentroCarrinhoOrynWallet(interaction, client);
             }
              else if (goatStatus) {

           DentroCarrinhoGoatPay(interaction, client);
             }
              else if (kavroStatus) {

           DentroCarrinhoKavroPay(interaction, client);
             }
              else if (evoStatus) {

           DentroCarrinhoEvoPay(interaction, client);
             }
              else if (misticStatus) {
        
           DentroCarrinhoMisticPay(interaction, client);
             } 
              else if (imapStatus) {
        
        
               DentroCarrinhoImap(interaction, client);
             } 
             else if (efiStatus) {
        
              DentroCarrinhoEfiBank(client, interaction);
             } 
              else {
        
                DentroCarrinhoPix(interaction, 1);
              }
            }
          
    */
}
            if (interaction.customId == 'voltarcarrinho') {
                DentroCarrinho1(interaction, 1)
            }

            if (interaction.customId == `irparapagamento`) {
                const { res: resPag } = require('../../res');
                try {
                    if (configuracao.get(`pagamentos.SemiAutomatico.status`) == true) {
                        await interaction.deferUpdate().catch(() => {});

                        // OBS: a mensagem do carrinho foi enviada em Components V2 (flag
                        // IS_COMPONENTS_V2), e essa flag nao pode ser removida numa edicao.
                        // Por isso o edit tem que continuar usando o formato V2 (res.main),
                        // nunca `content`/`embeds` puros - o Discord rejeita e o erro
                        // acabava sendo engolido, fazendo parecer que nada acontecia.
                        await interaction.message.edit(resPag.main(
                            { type: 10, content: `${Emojis.get(`loading`)||''} Espere um momento...` }
                        ).with({ components: [] }))

                        const pagamento = configuracao.get(`pagamentos.SemiAutomatico`)

                        if (!pagamento || typeof pagamento.pix !== 'string' || pagamento.pix.trim().length === 0) {
                            throw new Error('PIX_KEY_VAZIA: A chave Pix do Pagamento Semi Automatico nao esta configurada em Painel > Pagamentos.');
                        }

                        const yy = await carrinhos.get(interaction.channel.id)

                        let valor = 0
                        if (yy.infos.tipo === 'jogo') {
                            valor = yy.infos.preco * (yy.quantidadeselecionada || 1);
                        } else {
                            const hhhh = produtos.get(`${yy.infos.produto}.Campos`)
                            const gggaaa = hhhh.find(campo22 => campo22.Nome === yy.infos.campo)
                            if (yy.cupomadicionado !== undefined) {
                                const valor2 = gggaaa.valor * yy.quantidadeselecionada
                                const hhhh2 = produtos.get(`${yy.infos.produto}.Cupom`)
                                const gggaaaawdwadwa = hhhh2.find(campo22 => campo22.Nome === yy.cupomadicionado)
                                valor = valor2 * (1 - gggaaaawdwadwa.desconto / 100);
                            } else {
                                valor = gggaaa.valor * yy.quantidadeselecionada
                            }
                        }

                        const { QrCodePix } = require('qrcode-pix')

                        const valor2 = Number(valor.toFixed(2))
                        const qrCodePix = QrCodePix({
                            version: '01',
                            key: pagamento.pix,
                            name: pagamento.pix,
                            city: 'BRASILIA',
                            cep: `28360000`,
                            value: valor2,
                        });

                        const chavealeatorio = qrCodePix.payload()
                        const attachment = await gerarQRCodeSeguro(chavealeatorio);

                        const row3 = new ActionRowBuilder()
                            .addComponents(
                                new ButtonBuilder()
                                    .setCustomId("codigocopiaecolaadwdawd")
                                    .setLabel(`Copiar chave Pix`)
                                    .setEmoji(Emojis.get(`codigocopia`) || '')
                                    .setStyle(2),
                                applyEmoji(
                                    new ButtonBuilder()
                                        .setCustomId("confirmarpagamentomanual")
                                        .setLabel('Confirmar pagamento')
                                        .setStyle(2),
                                    'setaduoroyalty', Emojis.get('checker') || ''
                                ),
                                applyEmoji(
                                    new ButtonBuilder()
                                        .setCustomId("deletchannel")
                                        .setLabel('Deletar')
                                        .setStyle(2),
                                    '_trash_emoji', ''
                                ),
                            )


                        const montarContainerPix = (comQR) => resPag.main(
                            { type: 10, content: `-# ${Emojis.get(`lock`)||''} **Ambiente Seguro**\n-# Seu pagamento sera processado em um ambiente 100% seguro e protegido.\n\n-# ${Emojis.get('information_emoji')||Emojis.get('information')||''} **Pagamento Semi Auto**\n-# Assim que o pagamento for confirmado, envie o comprovante nesse canal para o pagamento ser aprovado!!` },
                            { type: 14 },
                            ...(comQR ? [
                                { type: 12, items: [{ media: { url: 'attachment://payment.png' }, spoiler: false }] },
                                { type: 14 },
                            ] : []),
                            { type: 10, content: `## ${Emojis.get(`pix_stamp_emoji`)||''} Pagamento via PIX criado` },
                            { type: 10, content: `${Emojis.get(`dinheiro`)||''} **Valor da Compra**\n\`R$ ${Number(valor).toFixed(2)}\`` },
                            // Sem QR Code (servidor com upload limitado): mostra o Pix copia e cola em texto
                            ...(!comQR ? [
                                { type: 10, content: `${Emojis.get(`information_emoji`)||''} **Pix copia e cola**\n\`\`\`${chavealeatorio}\`\`\`` },
                            ] : []),
                            { type: 14 },
                            { type: 10, content: `-# ${interaction.guild.name} - Pagamento expira em 10 minutos.` }
                        ).with({
                            components: [row3],
                            ...(comQR ? { files: [attachment] } : {})
                        });

                        try {
                            await interaction.message.edit(montarContainerPix(!!attachment))
                        } catch (errEnvio) {
                            const uploadLimitado = errEnvio && (errEnvio.code === 400001 || /file uploads has been limited/i.test(String(errEnvio.message || '')));
                            if (!attachment || !uploadLimitado) throw errEnvio;
                            console.log('[irparapagamento] Upload de arquivos limitado neste servidor, enviando somente o Pix copia e cola (sem QR Code).');
                            await interaction.message.edit(montarContainerPix(false))
                        }
                        await interaction.channel.send({ content: `||${interaction.user}|| ${pagamento.msg}` })

                        interaction.channel.setName(`🛒 • ${interaction.user.username}`.slice(0, 100))

                    } else {
                        await abrirPagamentoDireto(interaction, client)
                    }
                } catch (err) {
                    console.error(`[irparapagamento] Erro:`, err.stack || err.message || err);

                    let msgErro = 'Ocorreu um erro ao gerar o pagamento. Tente novamente ou contate um administrador.';
                    if (String(err.message || '').startsWith('PIX_KEY_VAZIA')) {
                        msgErro = 'A chave Pix do Pagamento Semi Automatico nao esta configurada. Um administrador precisa configura-la em Painel > Pagamentos.';
                    }

                    try {
                        await interaction.message.edit(resPag.main(
                            { type: 10, content: `${Emojis.get(`negative`)||''} ${msgErro}` }
                        ).with({ components: [] }));
                    } catch (err2) {
                        console.error(`[irparapagamento] Erro ao notificar falha:`, err2.stack || err2.message || err2);
                        try { await interaction.channel.send({ content: `${Emojis.get(`negative`)||''} ${msgErro}` }); } catch {}
                    }
                }
            }

            if (interaction.customId == 'confirmarpagamentomanual') {

                const perm = await getPermissions(client.user.id)
                if (perm === null || !perm.includes(interaction.user.id)) {
                    return interaction.reply({ content: `${Emojis.get(`negative`)} | Voce nao possui permissao para usar esse comando.`, ephemeral: true });
                }

                if (carrinhos.has(interaction.channel.id) == false) return interaction.reply({ content: `${Emojis.get(`negative`)} Nao ha um carrinho aberto neste canal.`, ephemeral: true })

                interaction.message.delete()

                const yy = await carrinhos.get(interaction.channel.id)

                let valor = 0
                if (yy.infos.tipo === `jogo`) {
                    valor = yy.infos.preco * (yy.quantidadeselecionada || 1);
                } else {
                    const hhhh = produtos.get(`${yy.infos.produto}.Campos`)
                    const gggaaa = hhhh.find(campo22 => campo22.Nome === yy.infos.campo)
                    if (yy.cupomadicionado !== undefined) {
                        const valor2 = gggaaa.valor * yy.quantidadeselecionada
                        const hhhh2 = produtos.get(`${yy.infos.produto}.Cupom`)
                        const gggaaaawdwadwa = hhhh2.find(campo22 => campo22.Nome === yy.cupomadicionado)
                        valor = valor2 * (1 - gggaaaawdwadwa.desconto / 100);
                    } else {
                        valor = gggaaa.valor * yy.quantidadeselecionada
                    }
                }




                const mandanopvdocara = new EmbedBuilder()
                    .setColor(`${configuracao.get(`Cores.Processamento`) == null ? `#fcba03` : configuracao.get(`Cores.Processamento`)}`)
                    .setAuthor({ name: `Pedido #Aprovado Manualmente` })
                    .setTitle(`${Emojis.get(`_cart_emoji`)||``}️ Pedido solicitado`)
                    .setFooter(
                        { text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) }
                    )
                    .setTimestamp()
                    .setDescription(`Seu pedido foi criado e agora esta aguardando a confirmacao do pagamento`)
                    .addFields(
                        { name: `**Detalhes**`, value: `\`${yy.quantidadeselecionada}x ${yy.infos.produto} - ${yy.infos.campo} | R$ ${Number(valor).toLocaleString(`pt-BR`, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\`` }
                    )

                try {
                    await interaction.user.send({ embeds: [mandanopvdocara] })
                } catch (error) {

                }



                const dsfjmsdfjnsdfj = new EmbedBuilder()
                    .setColor(`${configuracao.get(`Cores.Processamento`) == null ? `#fcba03` : configuracao.get(`Cores.Processamento`)}`)
                    .setAuthor({ name: `Pedido #Aprovado Manualmente` })
                    .setTitle(`${Emojis.get(`_cart_emoji`)||``}️ Pedido solicitado`)
                    .setDescription(`Usuario ${interaction.user} solicitou um pedido`)
                    .addFields(
                        { name: `**Detalhes**`, value: `\`${yy.quantidadeselecionada}x ${yy.infos.produto} - ${yy.infos.campo} | R$ ${Number(valor).toLocaleString(`pt-BR`, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\`` },
                        { name: `**Forma de pagamento**`, value: `Manualmente` }
                    )
                    .setFooter(
                        { text: interaction.guild.name, iconURL: interaction.guild.iconURL({ dynamic: true }) }
                    )
                    .setTimestamp()





                try {
                    const channela = await client.channels.fetch(configuracao.get(`ConfigChannels.logpedidos`));
                    await channela.send({ embeds: [dsfjmsdfjnsdfj] }).then(yyyyy => {
                        carrinhos.set(`${interaction.channel.id}.replys`, { channelid: yyyyy.channel.id, idmsg: yyyyy.id })
                    })
                } catch (error) {

                }

                pagamentos.set(`${interaction.channel.id}`, { pagamentos: { id: `Aprovado Manualmente`, method: `pix`, data: Date.now() } })
                interaction.reply({ content: `${Emojis.get(`checker`)||''} Pagamento aprovado manualmente. Aguarde..`, ephemeral: true })

            }

            if (interaction.customId == 'codigocopiaecolaadwdawd') {
                const pagamento = configuracao.get(`pagamentos.SemiAutomatico`)
                interaction.reply({ content: `Chave pix: ${pagamento.pix}`, ephemeral: true })
            }

            if (interaction.customId == 'deletchannel') {
                const yy = await carrinhos.get(interaction.channel.id);
                carrinhos.delete(interaction.channel.id);
                pagamentos.delete(interaction.channel.id);

                // Log: compra de jogo cancelada
                if (yy && yy.infos && yy.infos.tipo === 'jogo') {
                    try {
                        await enviarLogJogo(interaction.client, 'compra_cancelada', {
                            userId: yy.user.id,
                            userTag: yy.user.username || yy.user.tag,
                            nome: yy.infos.nome,
                            preco: yy.infos.preco * (yy.quantidadeselecionada || 1),
                        });
                    } catch(e) {}
                }
                
                
                try {
                    const embedCancelado = new EmbedBuilder()
                        .setColor('#ff0000')
                        .setAuthor({ 
                            name: 'Carrinho Encerrado', 
                            iconURL: 'https://images-ext-1.discordapp.net/external/ZXzGjhpOPu8Pl5ysOHAEieC1Wbr-L3qYWAS4h5cP740/https/public-blob.squarecloud.dev/3605c3eaef113a059abdd63b95adc8db9d08e3a8/CarrinhoFechado_mfvwnn44-fea7.png' 
                        })
                        .setTitle('Pedido Cancelado')
                        .setDescription(`Seu carrinho foi encerrado. Voce pode iniciar uma nova compra a qualquer momento.`)
                        .addFields(
                            { name: `Detalhes do Pedido Cancelado`, value: `\`${yy?.quantidadeselecionada || 1}x ${yy?.infos?.produto || `Produto`} - ${yy?.infos?.campo || `Campo`}\`` }
                        )
                        .setFooter({ text: `${interaction.guild.name} - ${new Date().toLocaleDateString(`pt-BR`)}`, iconURL: interaction.guild.iconURL({ dynamic: true }) })
                        .setTimestamp();
                    
                    await interaction.user.send({ embeds: [embedCancelado] });
                } catch (error) {
                    
                }
                
                interaction.channel.delete()
            }


            if (interaction.customId == 'usarcupom') {
                const modalCupom = new ModalBuilder()
                    .setCustomId('modal_cupom_flux')
                    .setTitle(`Inserir cupom`);
                const inputCupom = new TextInputBuilder()
                    .setCustomId('cupom_flux')
                    .setLabel(`Insira o cupom abaixo:`)
                    .setPlaceholder(`Digite o cupom`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                modalCupom.addComponents(new ActionRowBuilder().addComponents(inputCupom));
                await interaction.showModal(modalCupom);
            }


            if (interaction.customId == 'editarquantidade') {
                const carrinho = carrinhos.get(interaction.channel.id);
                if (!carrinho) return interaction.reply({ content: `${Emojis.get(`negative`) || ''} Carrinho nao encontrado.`, ephemeral: true });
                const nomeItem = carrinho.infos.tipo === 'jogo'
                    ? String(carrinho.infos.nome || 'Produto')
                    : `${carrinho.infos.produto} - ${carrinho.infos.campo}`;
                const qtdAtual = Number(carrinhos.get(`${interaction.channel.id}.quantidadeselecionada`) || 1);
                const precoAtual = carrinho.infos.tipo === 'jogo'
                    ? Number(carrinho.infos.preco || 0)
                    : Number(((produtos.get(`${carrinho.infos.produto}.Campos`) || []).find(x => x.Nome === carrinho.infos.campo)?.valor) || 0);
                const estoqueAtual = carrinho.infos.tipo === 'jogo' ? 'Disponivel' : String(((produtos.get(`${carrinho.infos.produto}.Campos`) || []).find(x => x.Nome === carrinho.infos.campo)?.estoque?.length) || 0);
                const select = new StringSelectMenuBuilder()
                    .setCustomId('selecionar_item_qtd')
                    .setPlaceholder('Produto')
                    .addOptions([{ label: nomeItem.slice(0,100), value: 'item_atual', description: `${qtdAtual}x • R$ ${precoAtual.toFixed(2).replace('.', ',')} • estoque ${estoqueAtual}`.slice(0,100) }]);
                return interaction.reply({ content: `Selecione o item do carrinho que deseja editar.`, components: [new ActionRowBuilder().addComponents(select)], ephemeral: true });
            }


            if (interaction.customId == 'adicionaritens') {
                const carrinho = carrinhos.get(interaction.channel.id);
                if (!carrinho || carrinho.infos.tipo === 'jogo') return interaction.reply({ content: `${Emojis.get(`negative`) || ''} Opcao indisponivel para este carrinho.`, ephemeral: true });
                const campos = produtos.get(`${carrinho.infos.produto}.Campos`) || [];
                if (campos.length < 2) return interaction.reply({ content: `${Emojis.get(`negative`) || ''} Esse produto nao possui campos suficientes para usar essa opcao.`, ephemeral: true });
                const options = campos.slice(0,25).map(campo => ({
                    label: String(campo.Nome).slice(0,100),
                    value: String(campo.Nome),
                    description: `R$ ${Number(campo.valor || 0).toFixed(2).replace('.', ',')} • estoque ${estoqueDisponivel(campo)}`.slice(0,100)
                }));
                const select = new StringSelectMenuBuilder().setCustomId('selecionar_item_add').setPlaceholder('Produtos').addOptions(options);
                return interaction.reply({ content: `Escolha um ou mais produtos para adicionar.`, components: [new ActionRowBuilder().addComponents(select)], ephemeral: true });
            }


            if (interaction.customId === 'preview_verop') {
                return interaction.reply({
                    content: `${Emojis.get(`negative`)} Voce esta no modo preview, nao e possivel abrir carrinho. Poste o produto para que voce consiga abrir carrinho.`,
                    ephemeral: true
                });
            }

            if (interaction.customId.startsWith('verop_')) {
                const produtoId = interaction.customId.slice('verop_'.length);
                const camposProduto = produtos.get(`${produtoId}.Campos`);
                if (camposProduto == null || camposProduto.length === 0) {
                    return interaction.reply({ content: `${Emojis.get(`negative`)} Este produto nao existe.`, ephemeral: true });
                }
                try {
                    return await interaction.reply({
                        // Somente uma frase curta + o select menu (preco, estoque e descricao ja estao dentro de cada opcao do menu)
                        content: `▾ Clique para ver mais opções`,
                        components: [montarSelectOpcoes(produtoId, camposProduto)],
                        ephemeral: true
                    });
                } catch (erroVerOp) {
                    console.error('[verop] falha ao abrir as opcoes:', erroVerOp?.rawError || erroVerOp);
                    if (!interaction.replied && !interaction.deferred) {
                        return interaction.reply({ content: `${Emojis.get(`negative`)} Nao consegui abrir as opcoes agora. Tente de novo em instantes.`, ephemeral: true }).catch(() => {});
                    }
                }
            }

            if (interaction.customId.startsWith('comprarid_')) {

                const gg = interaction.customId
                const yy = gg.replace('comprarid_', '')
                const partes = yy.split('_');
                const campo = partes[0]
                const produto = partes[1]



                const hhhh = produtos.get(`${produto}.Campos`)
                if (hhhh == null) return interaction.reply({ content: `${Emojis.get(`negative`)} Este produto nao existe.`, ephemeral: true }).then(msg => {
                    interaction.message.delete()
                })
                const gggaaa = hhhh.find(campo22 => campo22.Nome === campo)



                infos = {
                    estoque: estoqueDisponivel(gggaaa),
                    produto: produto,
                    campo: campo
                }

            }


            if (interaction.customId.startsWith('editestoque_')) {


                const regex = /editestoque_(.*?)_(.*)/;
                const correspondencias = interaction.customId.match(regex);

                const produto = correspondencias[1];
                const campo = correspondencias[2];

                MessageStock(interaction, 1, produto, campo)





            }



            if (interaction.customId.startsWith('foraestoquealarme_')) {


                const regex = /foraestoquealarme_(.*?)_(.*)_(.*)/;
                const correspondencias = interaction.customId.match(regex);


                const produto = correspondencias[1];
                const campo = correspondencias[2];
                const status = correspondencias[3];

                const hhhh = produtos.get(`${produto}.Campos`)
                const gggaaa = hhhh.find(campo22 => campo22.Nome === campo)

               if (gggaaa.avisar !== undefined) {
                    if (!gggaaa.avisar.includes(interaction.user.id)) {
                        gggaaa.avisar.push(interaction.user.id)
                        if (status == 1) {
                            interaction.reply({ content: `${Emojis.get(`checker`)} Pronto, agora voce sera notificado quando \`${produtos.get(`${produto}.Config.name`)} - ${gggaaa.Nome}\` estiver com estoque disponivel.`,embeds: [], ephemeral: true })
                        } else {
                            await interaction.deferUpdate()

                            await interaction.editReply({ content: `${Emojis.get(`loading`)} Aguarde..`,embeds:[], components: [] });
                            await new Promise(resolve => setTimeout(resolve, 1000));

                            await interaction.editReply({ content: `${Emojis.get(`checker`)} Pronto, agora voce sera notificado quando \`${produtos.get(`${produto}.Config.name`)} - ${gggaaa.Nome}\` estiver com estoque disponivel.`,embeds: [], components: [] })
                        }

                    } else {
                        const indexToRemove = gggaaa.avisar.indexOf(interaction.user.id);

                        if (indexToRemove !== -1) {
                            gggaaa.avisar.splice(indexToRemove, 1);
                        }
                        if (status == 1) {
                            interaction.reply({ content: `${Emojis.get(`checker`)} Certo, voce foi **removido** da lista de notificacoes de estoque de \`${produtos.get(`${produto}.Config.name`)} - ${gggaaa.Nome}\`.`,embeds: [], ephemeral: true })
                        } else {
                            await interaction.deferUpdate()

                            await interaction.editReply({ content: `${Emojis.get(`loading`)} Aguarde..`,embeds:[], components: [] });
                            await new Promise(resolve => setTimeout(resolve, 1000));

                            await interaction.editReply({ content: `${Emojis.get(`checker`)} Certo, voce foi **removido** da lista de notificacoes de estoque de \`${produtos.get(`${produto}.Config.name`)} - ${gggaaa.Nome}\`.`,embeds: [], components: [] })
                        }

                    }
                } else {
                    gggaaa.avisar = [interaction.user.id]
                    if (status == 1) {
                        interaction.reply({ content: `${Emojis.get(`checker`)} Pronto, agora voce sera notificado quando \`${produtos.get(`${produto}.Config.name`)} - ${gggaaa.Nome}\` estiver com estoque disponivel.`,embeds: [], ephemeral: true })
                    } else {
                        await interaction.deferUpdate()

                        await interaction.editReply({ content: `${Emojis.get(`loading`)} Aguarde..`,embeds:[], components: [] });
                        await new Promise(resolve => setTimeout(resolve, 1000));

                        await interaction.editReply({ content: `${Emojis.get(`checker`)} Pronto, agora voce sera notificado quando \`${produtos.get(`${produto}.Config.name`)} - ${gggaaa.Nome}\` estiver com estoque disponivel.`,embeds: [], components: [] })
                    }
                }

                await produtos.set(`${produto}.Campos`, hhhh)

            }

        }

        if (interaction.isStringSelectMenu()) {
            
            if (interaction.customId === 'selecionar_item_qtd') {
                const modal = new ModalBuilder().setCustomId('modal_qtd_item').setTitle('Alterar quantidade');
                const atual = String(carrinhos.get(`${interaction.channel.id}.quantidadeselecionada`) || 1);
                const input = new TextInputBuilder()
                    .setCustomId('qtd_flux')
                    .setLabel('Quantidade')
                    .setPlaceholder('Digite a nova quantidade')
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setValue(atual);
                modal.addComponents(new ActionRowBuilder().addComponents(input));
                return interaction.showModal(modal);
            }

            if (interaction.customId === 'selecionar_item_add') {
                const campo = interaction.values?.[0];
                if (!campo) return interaction.reply({ content: `${Emojis.get(`negative`) || ''} Campo invalido.`, ephemeral: true });
                await carrinhos.set(`${interaction.channel.id}.campo_temporario_add`, campo);
                const modal = new ModalBuilder().setCustomId('modal_add_item').setTitle('Adicionar produtos');
                const input = new TextInputBuilder()
                    .setCustomId('qtd_flux_add')
                    .setLabel('Quantidade')
                    .setPlaceholder('Quantidade para o campo selecionado')
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setValue('1');
                modal.addComponents(new ActionRowBuilder().addComponents(input));
                return interaction.showModal(modal);
            }
            
            if (interaction.customId == `preview_selectmenu`) {
                return interaction.reply({ 
                    content: `${Emojis.get(`negative`)} Voce esta no modo preview, nao e possivel abrir carrinho. Poste o produto para que voce consiga abrir carrinho.`, 
                    ephemeral: true 
                });
            }

            if (interaction.customId == 'comprarid') {

                const gg = interaction.values[0]
                const partes = gg.split(`_`);
                const campo = partes[0]
                const produto = partes[1]

                // Select direto na mensagem de venda (publica): redesenha a mensagem para limpar a
                // selecao do menu, assim a pessoa pode escolher a mesma opcao novamente depois.
                if (interaction.message && !interaction.message.flags?.has?.(64)) {
                    global.__selectResetAt = global.__selectResetAt || new Map();
                    const ultimo = global.__selectResetAt.get(interaction.message.id) || 0;
                    if (Date.now() - ultimo > 5000) {
                        global.__selectResetAt.set(interaction.message.id, Date.now());
                        UpdateMessageProduto(client, produto, interaction.message.id).catch(() => {});
                    }
                }

                const hhhh = produtos.get(`${produto}.Campos`)
                const gggaaa = hhhh.find(campo22 => campo22.Nome === campo)

                infos = {
                    estoque: estoqueDisponivel(gggaaa),
                    produto: produto,
                    campo: campo
                }

            }
        }


        if (Object.keys(infos).length !== 0) {

            let verify;
            try {
                verify = await VerificacoesCarrinho(infos);
            } catch (err) {
                console.error('[createCarrinho] Falha ao verificar carrinho:', err);
                const payload = {
                    content: `${Emojis.get(`negative`)} Ocorreu um erro ao verificar seu carrinho. Tente novamente em instantes.`,
                    ephemeral: true
                };
                if (interaction.replied || interaction.deferred) {
                    return interaction.editReply(payload);
                }
                return interaction.reply(payload);
            }

            if (verify.error == 400) {
                
                await interaction.reply({ 
                    content: `${Emojis.get(`loading`)} Iniciando Verificacoes de Seguranca...`, 
                    ephemeral: true 
                });

                await interaction.editReply({ 
                    content: `${Emojis.get(`loading`)} Verificando disponibilidade no estoque...`,
                    embeds: [],
                    components: []
                });

                const row3 = new ActionRowBuilder()
                    .addComponents(
                        new ButtonBuilder()
                            .setCustomId(`foraestoquealarme_${infos.produto}_${infos.campo}_0`)
                            .setLabel('Avisar quando o restock Voltar')
                            .setEmoji(Emojis.get(`_notify_emoji`) || '')
                            .setStyle(2),
                    )

                await interaction.editReply({ 
                    content: `${Emojis.get(`negative`)} Este produto esta sem estoque no momento, caso quiser clique abaixo para ser notificado.`, 
                    components: [row3]
                });

                return;

            }
            const hhhh = produtos.get(`${infos.produto}.Campos`)
            const gggaaa = hhhh.find(campo22 => campo22.Nome === infos.campo)

            if (gggaaa.condicao?.idcargo !== undefined) {

                const member = await interaction.guild.members.fetch(interaction.user.id);
                const temCargo = member.roles.cache.has(gggaaa.condicao?.idcargo);
                if (temCargo == false) return interaction.reply({ content: `${Emojis.get(`negative`)} Voce nao possui permissao para comprar esse produto!`, ephemeral: true })
            }

            if (verify.status == 202) {



                CreateCarrinho(interaction, infos)




            }
        }

    }
}