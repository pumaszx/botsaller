
const Discord = require("discord.js")
const { eAuto } = require("../../Functions/EmojiAuto");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, RoleSelectMenuBuilder } = require("discord.js")
const { produtos, configuracao } = require("../../DataBaseJson");
const { QuickDB } = require("../../Lib/quickdb-shim");
const { GerenciarCampos, GerenciarCampos2, normalizarEmojiCampo } = require("../../Functions/GerenciarCampos");
const { MessageStock } = require("../../Functions/ConfigEstoque.js");
const { UpdateMessageProduto } = require("../../Functions/SenderMessagesOrUpdates");
const { Gerenciar2 } = require("../../Functions/Painel.js");
const { notificarStockAdicionado } = require("../../Functions/StockAutoNotify");
const { isInfinito, embaralhar, MAX_QTD_INFINITO } = require("../../Functions/EstoqueInfinito");
const { res } = require("../../res");
const db = new QuickDB();
const emojis = require("../../DataBaseJson/emojis.json");

const Emojis = {
    get: (name) => emojis[name] || ""
};

function criarMenuCargosCampo(gggaaa) {
    return [
        new ActionRowBuilder().addComponents(
            new RoleSelectMenuBuilder().setCustomId('campo_roleadd').setPlaceholder('Pesquise o cargo para adicionar apos a compra').setMinValues(0).setMaxValues(1)
        ),
        new ActionRowBuilder().addComponents(
            new RoleSelectMenuBuilder().setCustomId('campo_rolerem').setPlaceholder('Pesquise o cargo para remover apos a compra').setMinValues(0).setMaxValues(1)
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setEmoji(eAuto("relogio")).setCustomId('campo_role_time').setLabel(`Configurar tempo do cargo${gggaaa.temprole24 ? ` (${gggaaa.temprole24})` : ''}`).setStyle(2),
            new ButtonBuilder().setEmoji(eAuto("_back_emoji")).setCustomId('campo_role_voltar').setLabel('Voltar').setStyle(2)
        )
    ];
}

// A mensagem do campo usa Components V2: nao aceita "content"/"embeds", so containers + action rows.
function painelCargosCampo(gggaaa, camposelect, nomeProduto) {
    return res.main(
        { type: 10, content: `-# ${nomeProduto} > Campos > ${camposelect} > Cargos` },
        { type: 14 },
        { type: 10, content: `**Configurar cargos**\n> Selecione os cargos que serao adicionados ou removidos apos a compra. Para limpar um cargo, envie o menu sem selecionar nenhum cargo.` }
    ).with({ components: criarMenuCargosCampo(gggaaa), flags: [64] });
}

module.exports = {
    name: 'interactionCreate',

    run: async (interaction, client) => {

        if (interaction.isRoleSelectMenu() && ['campo_roleadd', 'campo_rolerem'].includes(interaction.customId)) {
            const ggg = await db.get(interaction.message.id);
            if (!ggg) return interaction.reply({ content: `${Emojis.get('negative')} Contexto do campo nao encontrado.`, ephemeral: true });
            const campos = produtos.get(`${ggg.name}.Campos`) || [];
            const campo = campos.find(item => item.Nome === ggg.camposelect);
            if (!campo) return interaction.reply({ content: `${Emojis.get('negative')} Campo nao encontrado.`, ephemeral: true });
            const cargo = interaction.roles.first();
            if (cargo && cargo.guild.id !== interaction.guildId) return interaction.reply({ content: `${Emojis.get('negative')} Selecione um cargo deste servidor.`, ephemeral: true });
            const propriedade = interaction.customId === 'campo_roleadd' ? 'roleadd' : 'rolerem';
            if (cargo) campo[propriedade] = cargo.id;
            else delete campo[propriedade];
            await produtos.set(`${ggg.name}.Campos`, campos);
            await GerenciarCampos2(interaction, ggg.camposelect);
            return;
        }

        if (interaction.isRoleSelectMenu() && interaction.customId === 'campo_condicao_role') {
            const ggg = await db.get(interaction.message.id);
            if (!ggg) return interaction.reply({ content: `${Emojis.get('negative')} Contexto do campo nao encontrado.`, ephemeral: true });
            const campos = produtos.get(`${ggg.name}.Campos`) || [];
            const campo = campos.find(item => item.Nome === ggg.camposelect);
            if (!campo) return interaction.reply({ content: `${Emojis.get('negative')} Campo nao encontrado.`, ephemeral: true });
            const cargo = interaction.roles.first();
            campo.condicao = campo.condicao || {};
            if (cargo) {
                if (cargo.guild.id !== interaction.guildId) return interaction.reply({ content: `${Emojis.get('negative')} Selecione um cargo deste servidor.`, ephemeral: true });
                campo.condicao.idcargo = cargo.id;
            } else {
                delete campo.condicao.idcargo;
            }
            await produtos.set(`${ggg.name}.Campos`, campos);
            await GerenciarCampos2(interaction, ggg.camposelect);
            return;
        }

        if (interaction.isButton() && interaction.customId === 'campo_role_time') {
            const modal = new ModalBuilder().setCustomId('campo_role_time_modal').setTitle('Tempo do cargo');
            const input = new TextInputBuilder().setCustomId('tempo_cargo').setLabel('Tempo (ex.: 24H, 7D, 30M)').setStyle(TextInputStyle.Short).setRequired(false);
            modal.addComponents(new ActionRowBuilder().addComponents(input));
            return interaction.showModal(modal);
        }

        if (interaction.isButton() && interaction.customId === 'campo_role_voltar') {
            const ggg = await db.get(interaction.message.id);
            if (ggg) return GerenciarCampos2(interaction, ggg.camposelect);
        }

        if (interaction.type == Discord.InteractionType.ModalSubmit) {
            if (interaction.customId === 'sdaju11111idsjjs123dua123') {
                const regexPadrao = /^#?[0-9a-fA-F]{6}$/;
                // Escrever "sem" (ou nenhuma / remover / padrao) apaga a cor: containers ficam sem faixa colorida.
                const SEM_COR = /^(sem|sem cor|nenhuma|nenhum|remover|remove|padrao|padr\u00e3o|none|0)$/i;
                const campos = [
                    ['tokenMP', 'Principal', 'Principal'],
                    ['tokenMP2', 'Processamento', 'Processamento'],
                    ['tokenMP3', 'Sucesso', 'Sucesso'],
                    ['tokenMP5', 'Erro', 'Falha'],
                    ['tokenMP6', 'Finalizado', 'Finalizado'],
                ];
                const alteracoes = [];
                for (const [campoId, chave, nome] of campos) {
                    const valor = (interaction.fields.getTextInputValue(campoId) || '').trim();
                    if (valor === '') continue;
                    if (SEM_COR.test(valor)) { alteracoes.push({ chave, nome, remover: true }); continue; }
                    if (!regexPadrao.test(valor)) {
                        return interaction.reply({ ephemeral: true, content: `${Emojis.get(`negative`)} Cor \`${valor}\` invalida (${nome}). Use hex como \`#0bd4cd\` ou escreva \`sem\` para ficar sem cor.` });
                    }
                    alteracoes.push({ chave, nome, valor: valor.startsWith('#') ? valor : `#${valor}` });
                }
                // So grava depois de validar tudo (um erro nao deixa metade das cores aplicadas)
                for (const alt of alteracoes) {
                    if (alt.remover) configuracao.delete(`Cores.${alt.chave}`);
                    else configuracao.set(`Cores.${alt.chave}`, alt.valor);
                }
                const resumo = alteracoes.length
                    ? alteracoes.map(a => `> **${a.nome}:** ${a.remover ? 'sem cor' : `\`${a.valor}\``}`).join('\n')
                    : '> Nenhum campo preenchido, nada foi alterado.';

                interaction.reply({ content: `${Emojis.get(`checker`)} | Cores atualizadas com sucesso!\n${resumo}`, ephemeral: true })


            }


            if (interaction.customId === 'sdaju11111231idsjjs123dua123') {
                await interaction.deferUpdate();

                const PerfilBot = require('../../Functions/PerfilBot');
                const nome = interaction.fields.getTextInputValue('tokenMP');
                const avatar = interaction.fields.getTextInputValue('tokenMP2');
                const status1 = interaction.fields.getTextInputValue('tokenMP3').trim();
                const status2 = interaction.fields.getTextInputValue('tokenMP5').trim();
                let banner = '';
                try { banner = interaction.fields.getTextInputValue('tokenMP6'); } catch (e) {}

                // Status sao salvos primeiro e aplicados na hora (antes, eram salvos e nunca usados).
                const mudouStatus = status1 !== '' || status2 !== '';
                if (status1 !== '') configuracao.set(`Status1`, status1);
                if (status2 !== '') configuracao.set(`Status2`, status2);
                if (mudouStatus) PerfilBot.atualizarStatusAgora(client);

                const { ok, erros } = await PerfilBot.aplicarPerfil(client, { nome, avatar, banner });
                if (mudouStatus) ok.push('status');

                const linhas = [];
                if (ok.length) linhas.push(`${Emojis.get(`checker`)} | Atualizado: **${ok.join(', ')}**.`);
                if (erros.length) linhas.push(...erros.map(e => `${Emojis.get(`negative`)} ${e}`));
                if (!linhas.length) linhas.push('Nenhum campo foi alterado.');

                await interaction.followUp({ content: linhas.join('\n'), ephemeral: true })

            }



            if (interaction.customId === 'configcampoo') {

                const ggg = await db.get(interaction.message.id)
                let nomecampo = interaction.fields.getTextInputValue('tokenMP');
                let preco = interaction.fields.getTextInputValue('tokenMP2');
                let desc = interaction.fields.getTextInputValue('tokenMP3');
                let emoji = interaction.fields.getTextInputValue('tokenMP7');

                const _emojiNorm = normalizarEmojiCampo(emoji);
                if (_emojiNorm === null) return interaction.reply({ ephemeral: true, content: `${Emojis.get(`negative`)} Emoji invalido. Use um emoji normal, ou um emoji do Discord no formato \`<:nome:id>\` (digite \\ antes do emoji no Discord para copiar o codigo).` });
                emoji = _emojiNorm;

                const hhhh = produtos.get(`${ggg.name}.Campos`)


                const campoParaAtualizar = hhhh.find(campo => campo.Nome === ggg.camposelect);

                {
                    const _b = String(preco).trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
                    const _v = _b.lastIndexOf(','), _p = _b.lastIndexOf('.');
                    let _n = _b;
                    if (_v > -1 && _p > -1) _n = _v > _p ? _b.replace(/\./g, '').replace(',', '.') : _b.replace(/,/g, '');
                    else if (_v > -1) _n = _b.replace(',', '.');
                    preco = /^\d+(\.\d+)?$/.test(_n) ? Number(_n) : NaN;
                }
                if (isNaN(preco)) return interaction.reply({ ephemeral: true, content: `${Emojis.get(`negative`)} Preco inserido \`${preco}\` invalido.` })

                if (ggg.camposelect !== nomecampo) {
                    const produtoExistente = produtos
                        .filter(produto => produto.data.Campos)
                        .some(produto => produto.data.Campos.some(campo => campo.Nome === nomecampo));

                    if (produtoExistente) return interaction.reply({ ephemeral: true, content: `${Emojis.get(`negative`)} Nome do campo ja existente.` })
                }


                campoParaAtualizar.valor = preco;
                campoParaAtualizar.Nome = nomecampo;
                campoParaAtualizar.desc = desc;
                campoParaAtualizar.emoji = emoji;






                await produtos.set(`${ggg.name}.Campos`, hhhh)

                await GerenciarCampos2(interaction, nomecampo)
                
                interaction.followUp({ content: `${Emojis.get(`checker`)} | Informacoes do campo atualizadas com sucesso!`, ephemeral: true })
            }



            if (interaction.customId === 'campo_role_time_modal') {
                const ggg = await db.get(interaction.message.id);
                if (!ggg) return interaction.reply({ content: `${Emojis.get('negative')} Contexto do campo nao encontrado.`, ephemeral: true });
                const tempo = interaction.fields.getTextInputValue('tempo_cargo').trim();
                const campos = produtos.get(`${ggg.name}.Campos`) || [];
                const campo = campos.find(item => item.Nome === ggg.camposelect);
                if (!campo) return interaction.reply({ content: `${Emojis.get('negative')} Campo nao encontrado.`, ephemeral: true });
                if (tempo) campo.temprole24 = tempo;
                else delete campo.temprole24;
                await produtos.set(`${ggg.name}.Campos`, campos);
                await GerenciarCampos2(interaction, ggg.camposelect);
                return;
            }

            if (interaction.customId == 'definircondicoes') {
                const ggg = await db.get(interaction.message.id);
                let valorminimo = interaction.fields.getTextInputValue('tokenMP2');
                let valormaximo = interaction.fields.getTextInputValue('tokenMP3');
                const campos = produtos.get(`${ggg.name}.Campos`) || [];
                const campo = campos.find(item => item.Nome === ggg.camposelect);
                if (!campo) return interaction.reply({ content: `${Emojis.get('negative')} Campo nao encontrado.`, ephemeral: true });

                if (valorminimo !== '') {
                    valorminimo = parseInt(valorminimo, 10);
                    if (!Number.isInteger(valorminimo) || valorminimo < 0) return interaction.reply({ content: `${Emojis.get('negative')} Valor minimo invalido. Informe um numero inteiro nao negativo.`, ephemeral: true });
                }
                if (valormaximo !== '') {
                    valormaximo = parseInt(valormaximo, 10);
                    if (!Number.isInteger(valormaximo) || valormaximo < 0) return interaction.reply({ content: `${Emojis.get('negative')} Valor maximo invalido. Informe um numero inteiro nao negativo.`, ephemeral: true });
                }

                campo.condicao = campo.condicao || {};
                if (valorminimo !== '') campo.condicao.valorminimo = valorminimo;
                else delete campo.condicao.valorminimo;
                if (valormaximo !== '') campo.condicao.valormaximo = valormaximo;
                else delete campo.condicao.valormaximo;
                await produtos.set(`${ggg.name}.Campos`, campos);

                const rowCargo = new ActionRowBuilder().addComponents(
                    new RoleSelectMenuBuilder()
                        .setCustomId('campo_condicao_role')
                        .setPlaceholder('Pesquise e selecione o cargo necessario (opcional)')
                        .setMinValues(0)
                        .setMaxValues(1)
                );
                return interaction.update(res.main(
                    { type: 10, content: `-# ${ggg.name} > Campos > ${ggg.camposelect} > Condicoes` },
                    { type: 14 },
                    { type: 10, content: `**Condicoes de compra salvas**\n> Selecione o cargo necessario ou envie sem selecionar para remover o cargo atual.` }
                ).with({ components: [rowCargo], flags: [64] }));
            }

            if (interaction.customId == 'addestoquemodalaaa') {
                const ggg = await db.get(interaction.message.id)
                let idcargo = interaction.fields.getTextInputValue('tokenMP');



                const linhas = idcargo.split('\n');
                const tresPrimeirasLinhas = linhas.slice(0, 3); 



                const linhasNumeradas = tresPrimeirasLinhas.map((linha, index) => `${index + 1}・${linha}`);


                const row4 = new ActionRowBuilder()
                    .addComponents(

                        new ButtonBuilder()
                            .setCustomId("simestoque")
                            .setLabel('Sim')
                            .setEmoji(eAuto("_confirm_emoji"))
                            .setStyle(2),

                        new ButtonBuilder()
                            .setCustomId("definirlimitador")
                            .setLabel(`Definir delimitador`)
                            .setEmoji(eAuto("_settings_emoji"))
                            .setStyle(2)
                    )


                interaction.reply({
                    components: [row4],
                    content: `Total de \`${linhas.length}\` itens detectados, cada item sera adicionado como um produto no estoque de \`${ggg.camposelect}\`, exemplo:\`\`\`${linhasNumeradas.join(`\n`)}\`\`\`\nEsse valor sera entregue como **uma** unidade para o cliente.\n**Deseja adicionar o valor de \`${linhas.length}\` itens ao estoque de \`${ggg.camposelect}\`?**`,
                    ephemeral: true
                }).then(async msg222 => {
                    await db.set(`${interaction.user.id}.delimitadorStock`, { estoque: idcargo, delimitador: null, produto: ggg.name, campo: ggg.camposelect });
                });



                
                

            }






















            if (interaction.customId == 'definirlimitadororrr') {
                const ggg22 = await db.get(`${interaction.user.id}.delimitadorStock`)
                let delimitador = interaction.fields.getTextInputValue('tokenMP');



                var arraysSeparados2222 = ``
                var qtdlinhas = 0
                if (delimitador !== '') {

                    const linhasSeparadas = ggg22.estoque.split(delimitador);
                    const arraysSeparados = linhasSeparadas.map(item => item.trim()).filter(item => item !== '');


                    await db.set(`${interaction.user.id}.delimitadorStock.delimitador`, delimitador);


                    for (let i = arraysSeparados.length - 1; i >= Math.max(0, arraysSeparados.length - 4); i--) {
                        const campooo = arraysSeparados[i];
                        arraysSeparados2222 += `${campooo}\n`;
                    }

                    if (arraysSeparados.length > 4) {
                        arraysSeparados2222 += `E mais ${arraysSeparados.length - 4}...`;
                    }

                    qtdlinhas = arraysSeparados.length
                } else {
                    await db.set(`${interaction.user.id}.delimitadorStock`, { estoque: ggg22.estoque, delimitador: null, produto: ggg22.produto, campo: ggg22.campo });


                    const linhas = ggg22.estoque.split(`\n`);
                    const primeiraLinha = linhas[0];
                    qtdlinhas = linhas.length
                    arraysSeparados2222 = primeiraLinha
                }

                interaction.update({
                    content: `
                Seu delimitador agora e \`${delimitador == `` ? `Nao Definido` : delimitador}\`, cade item sera adicionado como um produto no estoque de \`${ggg22.campo}\`, exemplo:\n\`${arraysSeparados2222}\`
                
Esse valor sera entregue como **uma** unidade para o cliente.
**Deseja adicionar o valor de \`${qtdlinhas}\`\ itens ao estoque de \`${ggg22.campo}\`?**
                                    `})

            }


            if (interaction.customId == 'modal_estoque_infinito') {
                const ggg = await db.get(interaction.message.id);
                if (!ggg) return interaction.reply({ content: `${Emojis.get(`negative`)} Sessao expirada, abra o gerenciamento do estoque novamente.`, ephemeral: true });

                const conteudo = (interaction.fields.getTextInputValue('tokenMP') || '').trim();
                if (conteudo.length > 1800) return interaction.reply({ content: `${Emojis.get(`negative`)} O conteudo e muito grande (maximo de 1800 caracteres).`, ephemeral: true });

                const hhhh = produtos.get(`${ggg.name}.Campos`);
                const gggaaa = hhhh ? hhhh.find(c => c.Nome === ggg.camposelect) : null;
                if (!gggaaa) return interaction.reply({ content: `${Emojis.get(`negative`)} Campo nao encontrado.`, ephemeral: true });

                gggaaa.estoqueInfinito = true;
                gggaaa.itemInfinito = conteudo;
                await produtos.set(`${ggg.name}.Campos`, hhhh);
                await produtos.set(`${ggg.name}.UltimaReposicao`, Date.now());

                await MessageStock(interaction, 1, ggg.name, ggg.camposelect, true, false);
                UpdateMessageProduto(client, ggg.name).catch(() => {});
                return;
            }

            if (interaction.customId == 'sd1213aju11111idsjjsdua') {

                const ggg = await db.get(interaction.message.id)
                let qtd = interaction.fields.getTextInputValue('tokenMP');
                let produto = interaction.fields.getTextInputValue(`tokenMP2`);

                if (qtd > 100000) return interaction.reply({ content: `${Emojis.get(`negative`)} Nao foi possivel adicionar esse estoque.`, ephemeral: true })

                if (isNaN(qtd)) return interaction.reply({ content: `${Emojis.get(`negative`)} Esse numero nao e valido \`${qtd}\`.`, ephemeral: true })

                const arrayItens = [];
                if (produto == ``) {
                    for (let i = 0; i < qtd; i++) {
                        const linha = `Item fantasma ${i + 1}/${qtd}`;
                        arrayItens.push(linha);
                    }
                } else {
                    for (let i = 0; i < qtd; i++) {
                        const linha = `${produto} ${i + 1}/${qtd}`;
                        arrayItens.push(linha);
                    }
                }




                await interaction.reply({ content: `${Emojis.get(`loading`)} Aguarde...`, ephemeral: true }).then(async tt => {

                    await tt.edit({ content: `${Emojis.get(`loading`)} Atualizando estoque...` }).then(async msg => {

                        const hhhh = produtos.get(`${ggg.name}.Campos`)
                        const gggaaa = hhhh.find(campo22 => campo22.Nome === ggg.camposelect)
                        gggaaa.estoque.push(...arrayItens);

                        await produtos.set(`${ggg.name}.Campos`, hhhh)
                        await produtos.set(`${ggg.name}.UltimaReposicao`, Date.now())

                    })

                    await tt.edit({ content: `${Emojis.get(`loading`)} Sincronizando mensagens...`, ephemeral: true }).then(async msg => {
                        await UpdateMessageProduto(client, ggg.name)

                    })

                    await tt.edit({ content: `${Emojis.get(`checker`)} Total de \`${qtd}\` itens fantasma adicionado ao estoque.`, ephemeral: true })

                    // Notificacao automatica de stock
                    try {
                        const hhhh2 = produtos.get(`${ggg.name}.Campos`);
                        const gggaaa2 = hhhh2.find(c => c.Nome === ggg.camposelect);
                        const stockTotal = gggaaa2 ? gggaaa2.estoque.length : parseInt(qtd);
                        const nomeProduto = produtos.get(`${ggg.name}.Nome`) || ggg.name;
                        const _mens = produtos.get(`${ggg.name}.mensagens`) || [];
                        notificarStockAdicionado(client, nomeProduto, ggg.camposelect, parseInt(qtd), stockTotal, _mens).catch(() => {});
                    } catch (e) {}
                })


            }


            if (interaction.customId == 'sdaju11124124111231idsjjs123dua123') {
                const ggg = await db.get(interaction.message.id);
                let qtd = interaction.fields.getTextInputValue('tokenMP');

                if (qtd !== `sim`) return interaction.reply({ content: `${Emojis.get(`negative`)} Confirmacao nao validada.`, ephemeral: true });

                const hhhh = produtos.get(`${ggg.name}.Campos`);
                const gggaaa = hhhh.find(campo22 => campo22.Nome === ggg.camposelect);

                gggaaa.estoque = [];
                gggaaa.estoqueInfinito = false;
                delete gggaaa.itemInfinito;

                await produtos.set(`${ggg.name}.Campos`, hhhh);

                await GerenciarCampos2(interaction, ggg.camposelect);

                try {
                    await UpdateMessageProduto(client, ggg.name);
                    interaction.followUp({ content: `${Emojis.get(`checker`)} | Estoque limpo com sucesso!`, ephemeral: true });
                } catch (error) {
                    console.error("Error:", error);
                }



            }

        }

        
        if (interaction.isStringSelectMenu()) {
            if (interaction.customId === 'campo_config_menu') {
                const selectedValue = interaction.values[0];
                const ggg = await db.get(interaction.message.id);
                
                if (selectedValue === 'editarcampooo') {
                    const hhhh = produtos.get(`${ggg.name}.Campos`);
                    const gggaaa = hhhh.find(campo22 => campo22.Nome === ggg.camposelect);

                    const modalaAA = new ModalBuilder()
                        .setCustomId('configcampoo')
                        .setTitle(`Editando o campo`);

                    const newnameboteN = new TextInputBuilder()
                        .setCustomId('tokenMP')
                        .setLabel(`NOME DO CAMPO`)
                        .setPlaceholder(`Insira o nome desejado`)
                        .setValue(`${gggaaa.Nome}`)
                        .setStyle(TextInputStyle.Short)
                        .setRequired(true);

                    const newnameboteN2 = new TextInputBuilder()
                        .setCustomId(`tokenMP2`)
                        .setLabel(`PRECO DO CAMPO`)
                        .setPlaceholder(`Insira um preco desejado (BRL)`)
                        .setValue(`${Number(gggaaa.valor).toLocaleString(`pt-BR`, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
                        .setStyle(TextInputStyle.Short)
                        .setRequired(true);

                    const newnameboteN24 = new TextInputBuilder()
                        .setCustomId('tokenMP7')
                        .setLabel(`Emoji (normal ou do Discord)`)
                        .setPlaceholder(`ex: <:nome:123456789012345678> ou o ID`)
                        .setStyle(TextInputStyle.Short)
                        .setMaxLength(100)
                        .setRequired(false);

                    const newnameboteN4 = new TextInputBuilder()
                        .setCustomId('tokenMP3')
                        .setLabel(`DESCRICAO DO CAMPO (OPCIONAL)`)
                        .setPlaceholder(`Insira um descricao desejada`)
                        .setStyle(TextInputStyle.Paragraph)
                        .setMaxLength(4000)
                        .setRequired(false);

                    if (gggaaa.desc && gggaaa.desc !== '') {
                        newnameboteN4.setValue(gggaaa.desc);
                    }

                    if (gggaaa.emoji) {
                        newnameboteN24.setValue(`${gggaaa.emoji}`);
                    }

                    const firstActionRow3 = new ActionRowBuilder().addComponents(newnameboteN);
                    const firstActionRow4 = new ActionRowBuilder().addComponents(newnameboteN2);
                    const firstActionRow24 = new ActionRowBuilder().addComponents(newnameboteN24);
                    const firstActionRow5 = new ActionRowBuilder().addComponents(newnameboteN4);

                    modalaAA.addComponents(firstActionRow3, firstActionRow4, firstActionRow24, firstActionRow5);
                    await interaction.showModal(modalaAA);
                }
                
                if (selectedValue === 'cargosremadd') {
                    const hhhh = produtos.get(`${ggg.name}.Campos`) || [];
                    const gggaaa = hhhh.find(campo22 => campo22.Nome === ggg.camposelect);
                    if (!gggaaa) return interaction.reply({ content: `${Emojis.get('negative')} Campo nao encontrado.`, ephemeral: true });
                    return interaction.update(painelCargosCampo(gggaaa, ggg.camposelect, ggg.name));
                }

                if (selectedValue === 'gwdawdwadawawderenciarcampossss') {
                    const hhhh = produtos.get(`${ggg.name}.Campos`);
                    const gggaaa = hhhh.find(campo22 => campo22.Nome === ggg.camposelect);

                    const modalaAA = new ModalBuilder()
                        .setCustomId('definircondicoes')
                        .setTitle(`Definir condicoes`);

                    const newnameboteN2 = new TextInputBuilder()
                        .setCustomId('tokenMP2')
                        .setLabel(`VALOR MINIMO DE COMPRA`)
                        .setPlaceholder(`Insira um valor minimo necessario`)
                        .setStyle(TextInputStyle.Short)
                        .setRequired(false);

                    const newnameboteN4 = new TextInputBuilder()
                        .setCustomId('tokenMP3')
                        .setLabel(`VALOR MAXIMO DE COMPRA`)
                        .setPlaceholder(`Insira um valor maximo necessario`)
                        .setStyle(TextInputStyle.Short)
                        .setRequired(false);

                    if (gggaaa.condicao?.valorminimo !== undefined) {
                        newnameboteN2.setValue(`${gggaaa.condicao.valorminimo}`);
                    }
                    if (gggaaa.condicao?.valormaximo !== undefined) {
                        newnameboteN4.setValue(`${gggaaa.condicao.valormaximo}`);
                    }

                    const firstActionRow4 = new ActionRowBuilder().addComponents(newnameboteN2);
                    const firstActionRow5 = new ActionRowBuilder().addComponents(newnameboteN4);

                    modalaAA.addComponents(firstActionRow4, firstActionRow5);
                    await interaction.showModal(modalaAA);
                }
                
                if (selectedValue === 'gerenciar_estoque') {
                    MessageStock(interaction, 1, ggg.name, ggg.camposelect, true, false);
                }
            }
        }

        if (interaction.isButton()) {

            if (interaction.customId == 'cleanestoquecampos') {

                const modalaAA = new ModalBuilder()
                    .setCustomId('sdaju11124124111231idsjjs123dua123')
                    .setTitle(`Limpar o estoque`);

                const newnameboteN = new TextInputBuilder()
                    .setCustomId('tokenMP')
                    .setLabel(`CONFIRMACAO`)
                    .setPlaceholder(`Digite "sim" para apagar todo estoque.`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false)



                const firstActionRow3 = new ActionRowBuilder().addComponents(newnameboteN);
                modalaAA.addComponents(firstActionRow3);
                await interaction.showModal(modalaAA);

            }




            if (interaction.customId == 'estoqueinfinito') {
                const ggg = await db.get(interaction.message.id);
                if (!ggg) return interaction.reply({ content: `${Emojis.get(`negative`)} Sessao expirada, abra o gerenciamento do estoque novamente.`, ephemeral: true });

                const hhhh = produtos.get(`${ggg.name}.Campos`);
                const gggaaa = hhhh ? hhhh.find(c => c.Nome === ggg.camposelect) : null;
                if (!gggaaa) return interaction.reply({ content: `${Emojis.get(`negative`)} Campo nao encontrado.`, ephemeral: true });

                if (isInfinito(gggaaa)) {
                    gggaaa.estoqueInfinito = false;
                    await produtos.set(`${ggg.name}.Campos`, hhhh);
                    await MessageStock(interaction, 1, ggg.name, ggg.camposelect, true, false);
                    UpdateMessageProduto(client, ggg.name).catch(() => {});
                    return;
                }

                const modalInf = new ModalBuilder()
                    .setCustomId('modal_estoque_infinito')
                    .setTitle(`Ativar estoque infinito`);

                const inputInf = new TextInputBuilder()
                    .setCustomId('tokenMP')
                    .setLabel(`Conteudo entregue por unidade (opcional)`)
                    .setPlaceholder(`Ex: link, chave ou instrucao. Vazio = "Item infinito 1/N"`)
                    .setStyle(TextInputStyle.Paragraph)
                    .setValue(gggaaa.itemInfinito || ``)
                    .setMaxLength(1800)
                    .setRequired(false);

                modalInf.addComponents(new ActionRowBuilder().addComponents(inputInf));
                await interaction.showModal(modalInf);
                return;
            }

            if (interaction.customId == 'caixa_embaralhar' || interaction.customId == 'caixa_modo') {
                const ggg = await db.get(interaction.message.id);
                if (!ggg) return interaction.reply({ content: `${Emojis.get(`negative`)} Sessao expirada, abra o gerenciamento do estoque novamente.`, ephemeral: true });

                const hhhh = produtos.get(`${ggg.name}.Campos`);
                const campoCaixa = hhhh ? hhhh.find(c => c.Nome === ggg.camposelect) : null;
                if (!campoCaixa) return interaction.reply({ content: `${Emojis.get(`negative`)} Campo nao encontrado.`, ephemeral: true });
                if (isInfinito(campoCaixa)) return interaction.reply({ content: `${Emojis.get(`negative`)} Estoque infinito nao tem o que embaralhar. Desative o infinito primeiro.`, ephemeral: true });

                if (interaction.customId == 'caixa_embaralhar') {
                    const total = Array.isArray(campoCaixa.estoque) ? campoCaixa.estoque.length : 0;
                    if (total < 2) return interaction.reply({ content: `${Emojis.get(`negative`)} Adicione pelo menos 2 itens ao estoque para embaralhar.`, ephemeral: true });
                    embaralhar(campoCaixa.estoque);
                    await produtos.set(`${ggg.name}.Campos`, hhhh);
                    await MessageStock(interaction, 1, ggg.name, ggg.camposelect, true, false);
                    return interaction.followUp({ content: `${Emojis.get(`checker`)} Estoque embaralhado! \`${total}\` itens misturados em \`${ggg.camposelect}\`.`, ephemeral: true }).catch(() => {});
                }

                campoCaixa.caixaMisteriosa = campoCaixa.caixaMisteriosa !== true;
                await produtos.set(`${ggg.name}.Campos`, hhhh);
                await MessageStock(interaction, 1, ggg.name, ggg.camposelect, true, false);
                return;
            }

            if (interaction.customId == 'estoquefantasma') {


                const modalaAA = new ModalBuilder()
                    .setCustomId('sd1213aju11111idsjjsdua')
                    .setTitle(`Adicionando estoque fantasma`);

                const newnameboteN = new TextInputBuilder()
                    .setCustomId('tokenMP')
                    .setLabel(`Quantidade`)
                    .setPlaceholder(`Insira aqui a quantidade de estoque fantasma desejada`)

                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)

                const newnameboteN2 = new TextInputBuilder()
                    .setCustomId('tokenMP2')
                    .setLabel(`Valor fantasma (OPCIONAL)`)
                    .setPlaceholder(`Insira aqui um valor fantasma, ex: abra ticket para resgatar`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false)

                const firstActionRow3 = new ActionRowBuilder().addComponents(newnameboteN);
                const firstActionRow4 = new ActionRowBuilder().addComponents(newnameboteN2);


                modalaAA.addComponents(firstActionRow3, firstActionRow4);

                await interaction.showModal(modalaAA);


            }





            if (interaction.customId == `estoquearquivo`) {
                const ggg = await db.get(interaction.message.id)
                const umMinutoEmMilissegundos = 1 * 60 * 1000;
                const timeStamp = Date.now() + umMinutoEmMilissegundos;

                interaction.reply({ ephemeral: true, content: `${Emojis.get(`info`)} Envie um ou mais arquivo de texto contendo o estoque que deseja adicionar, expira <t:${Math.ceil(timeStamp / 1000)}:R>.` }).then(msgggg => {
                    const filter = message => message.author.id === interaction.user.id
                    const collector = interaction.channel.createMessageCollector({ filter: filter, time: 60000 })

                    collector.on('collect', async (message) => {
                        const axios = require('axios');
                        if (message.attachments.size !== 0) {
                            // Pega o link do anexo ANTES de apagar a mensagem (apagada, o link do Discord pode parar de funcionar e o bot travava em "Aguarde...")
                            const [attachmentId, attachmentInfo] = message.attachments.entries().next().value;
                            const urlAnexo = attachmentInfo.url || attachmentInfo.attachment;

                            collector.stop()

                            await interaction.editReply({ embeds: [], components: [], content: `${Emojis.get('_change_emoji') || ''} Aguarde...` })
                            axios.get(urlAnexo, { responseType: 'text', transformResponse: [d => d], timeout: 30000 }).then(async response => {
                                try { await message.delete() } catch (error) { }

                                const lines = String(response.data).split(/\r?\n/);

                                const linhasNaoVazias = [];
                                lines.forEach((linha, index) => {
                                    if (!linha.trim()) {
                                        return;
                                    }

                                    linhasNaoVazias.push(linha.trim());

                                })


                                const row4 = new ActionRowBuilder()
                                    .addComponents(

                                        new ButtonBuilder()
                                            .setCustomId("simestoque")
                                            .setLabel('Sim')
                                            .setEmoji(eAuto("_confirm_emoji"))
                                            .setStyle(2),

                                        new ButtonBuilder()
                                            .setCustomId("definirlimitador")
                                            .setLabel('Definir delimitador')
                                            .setEmoji(eAuto("_settings_emoji"))
                                            .setStyle(2)
                                    )

                                await interaction.editReply({
                                    components: [row4],
                                    content: `Total de \`${linhasNaoVazias.length}\` itens detectados, cada item sera adicionado como um produto no estoque de \`${ggg.camposelect}\`, exemplo:\`\`\`${linhasNaoVazias[0]}\`\`\`\nEsse valor sera entregue como **uma** unidade para o cliente.\n**Deseja adicionar o valor de \`${linhasNaoVazias.length}\` itens ao estoque de \`${ggg.camposelect}\`?**`,
                                    ephemeral: true
                                }).then(async msg222 => {
                                    await db.set(`${interaction.user.id}.delimitadorStock`, { estoque: linhasNaoVazias.join(`\n`), delimitador: null, produto: ggg.name, campo: ggg.camposelect });
                                });


                            }).catch(async (erroArquivo) => {
                                try { await message.delete() } catch (error) { }
                                console.error(`[EstoqueArquivo] Falha ao ler o arquivo enviado: ${erroArquivo?.message}`);
                                await interaction.editReply({ embeds: [], components: [], content: `${Emojis.get(`negative`)} Nao consegui ler o arquivo enviado. Envie um arquivo .txt valido e tente novamente.` }).catch(() => {});
                            })

                        }
                    })

                    collector.on(`end`, async (message) => {
                        collector.stop()
                        if (message.size >= 1) return

                        msgggg.edit({ content: `${Emojis.get(`negative`)} Tempo esgotado ;)` })
                    })
                })

            }



            if (interaction.customId == 'cargosremadd') {
                const ggg = await db.get(interaction.message.id);
                const hhhh = produtos.get(`${ggg.name}.Campos`) || [];
                const gggaaa = hhhh.find(campo22 => campo22.Nome === ggg.camposelect);
                if (!gggaaa) return interaction.reply({ content: `${Emojis.get('negative')} Campo nao encontrado.`, ephemeral: true });
                return interaction.update(painelCargosCampo(gggaaa, ggg.camposelect, ggg.name));
            }



            if (interaction.customId == `simestoque`) {
                await interaction.update({ content: `${Emojis.get(`loading`)} Aguarde...`, components: [] })
                let estoque
                const ggg = await db.get(`${interaction.user.id}.delimitadorStock`)
                if (ggg.delimitador !== null) {
                    const linhasSeparadas = ggg.estoque.split(ggg.delimitador);
                    estoque = linhasSeparadas.map(item => item.trim()).filter(item => item !== '');


                } else {
                    estoque = ggg.estoque.split(`\n`);
                }


                const hhhh = produtos.get(`${ggg.produto}.Campos`)
                const campoParaAtualizar = hhhh.find(campo => campo.Nome === ggg.campo);


                campoParaAtualizar.estoque.push(...estoque);


                await produtos.set(`${ggg.produto}.Campos`, hhhh)
                await produtos.set(`${ggg.produto}.UltimaReposicao`, Date.now())


                await interaction.editReply({ content: `${Emojis.get(`loading`)} Atualizando estoque...`, components: [] }).then(async msg => {


                })

                await interaction.editReply({ content: `${Emojis.get(`loading`)} Sincronizando mensagens...`, ephemeral: true })
                await UpdateMessageProduto(client, ggg.produto)

                // Notificacao automatica de stock
                try {
                    const stockTotalAtualizado = campoParaAtualizar.estoque.length;
                    const _mensP = produtos.get(`${ggg.produto}.mensagens`) || [];
                    notificarStockAdicionado(client, ggg.produto, ggg.campo, estoque.length, stockTotalAtualizado, _mensP).catch(() => {});
                } catch (e) {}

                const ggggg = campoParaAtualizar?.avisar;

                const buttonEnabled = ggggg?.length > 0;



                const row3 = new ActionRowBuilder()
                    .addComponents(
                        new ButtonBuilder()
                            .setCustomId(`avisarestoqueeeee_${ggg?.produto}_${ggg?.campo}_${estoque.length}`)
                            .setLabel(`Avisar ${ggggg?.length || 0} usuario(s) (Com atalho de compra)`)
                            .setEmoji(eAuto("sino"))
                            .setStyle(2)
                            .setDisabled(!buttonEnabled)
                    );


                await interaction.editReply({
                    components: [row3], content: `${Emojis.get(`checker`)} Estoque de ${ggg.campo} atualizado.`
                })

            }


            if (interaction.customId.startsWith(`avisarestoqueeeee`)) {

                const regex = /avisarestoqueeeee_(.*?)_(.*)_(.*)/;
                const correspondencias = interaction.customId.match(regex);

                const produto = correspondencias[1];
                const campo = correspondencias[2];
                const qtd = correspondencias[3];


                const hhhh2 = produtos.get(`${produto}`)

                const hhhh = produtos.get(`${produto}.Campos`)
                const gggaaa = hhhh.find(campo22 => campo22.Nome === campo)


                const yy = gggaaa.avisar

                if (yy == 0 || yy == undefined) return interaction.update({ content: `${Emojis.get(`negative`)} Nenhum usuario para avisar.`, ephemeral: true, components: [] })

                yy.forEach(async element => {
                    try {
                        const member = await client.users.fetch(element)
                        const channela = await client.channels.fetch(hhhh2.mensagens[0].channelid);

                        const row4 = new ActionRowBuilder()
                            .addComponents(

                                new ButtonBuilder()
                                    .setURL(`https://discord.com/channels/${hhhh2.mensagens[0].guildid}/${hhhh2.mensagens[0].channelid}/${hhhh2.mensagens[0].mesageid}`)
                                    .setLabel(`Comprar Produto`)
                                    .setEmoji(Emojis.get(`caixagrande`) || '')
                                    .setStyle(5)
                            )


                        await member.send({ components: [row4], content: `# ${gggaaa.Nome} Foi reeabastecido!\n- Ola <@${element}>, vim lhe anunciar que gracas ao \`${interaction.user.username}\`, o produto \`${gggaaa.Nome}\` teve \`${qtd}\` itens reeabastecidos.` })
                    } catch (error) {

                    }


                });

                interaction.update({ content: `${Emojis.get(`checker`)} Avisamos os ${yy.length} que seu produto foi reabastecido com sucesso!`, ephemeral: true, components: [] })

                gggaaa.avisar = []
                produtos.set(`${produto}.Campos`, hhhh)

            }

            if (interaction.customId == 'definirlimitador') {
                const ggg = await db.get(`${interaction.user.id}.delimitadorStock`)

                const modalaAA = new ModalBuilder()
                    .setCustomId('definirlimitadororrr')
                    .setTitle(`Definir delimitador personalisado`);

                const newnameboteN = new TextInputBuilder()
                    .setCustomId('tokenMP')
                    .setLabel(`DELIMITADOR`)
                    .setPlaceholder(`Insira o seu delimitador`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false)

                if (ggg.delimitador !== null) {
                    newnameboteN.setValue(`${ggg.delimitador}`)
                }



                const firstActionRow3 = new ActionRowBuilder().addComponents(newnameboteN);
                modalaAA.addComponents(firstActionRow3);
                await interaction.showModal(modalaAA);







            }


            if (interaction.customId == 'addestoque1') {

                const modalaAA = new ModalBuilder()
                    .setCustomId('addestoquemodalaaa')
                    .setTitle(`Adicionando estoque`);

                const newnameboteN = new TextInputBuilder()
                    .setCustomId('tokenMP')
                    .setLabel(`Estoque`)
                    .setPlaceholder(`Insira aqui o estoque que deseja adicionar, um abaixo do outro.`)
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(true)
                    .setMaxLength(4000)

                const firstActionRow5 = new ActionRowBuilder().addComponents(newnameboteN);



                modalaAA.addComponents(firstActionRow5);
                await interaction.showModal(modalaAA);



            }


            if (interaction.customId == `estoquedsadas`) {
                const ggg = await db.get(interaction.message.id)
                const hhhh = produtos.get(`${ggg.name}.Campos`)

                const gggaaa = hhhh.find(campo22 => campo22.Nome === ggg.camposelect)


                if (isInfinito(gggaaa)) {
                    const previa = (gggaaa.itemInfinito || '').slice(0, 1000) || '(vazio, sera entregue "Item infinito 1/N")';
                    return interaction.reply({ content: `${Emojis.get('infinity') || ''} Este campo esta com **estoque infinito** ativado (limite de \`${MAX_QTD_INFINITO}\` por compra).\n**Conteudo entregue por unidade:**\n\`\`\`${previa.replace(/`/g, "'")}\`\`\``, ephemeral: true });
                }

                if (gggaaa.estoque == 0) {
                    interaction.reply({ content: `${Emojis.get(`negative`)} O estoque desse item esta vazio.`, ephemeral: true })
                } else {


                    await interaction.reply({ content: `${Emojis.get(`loading`)} Aguarde...`, ephemeral: true }).then(async tt => {
                        const conteudoEstoque = gggaaa.estoque.join('\n');
                        const fileName = `stock_${ggg.camposelect}.txt`;
                        const fileBuffer = Buffer.from(conteudoEstoque, 'utf-8');


                        await tt.edit({
                            ephemeral: true, files: [{
                                attachment: fileBuffer,
                                name: fileName
                            }],
                            content: `Estoque anexado na mensagem abaixo, total de \`${gggaaa.estoque.length}\` itens. `
                        })


                    })



                }
            }


            if (interaction.customId == 'addestoquecampos') {


                MessageStock(interaction)
            }

            if (interaction.customId == `excluirproduto`) {
                const ggg = await db.get(interaction.message.id)

                await produtos.delete(`${ggg.name}`)
                await Gerenciar2(interaction, client)
                interaction.followUp({ content: `${Emojis.get(`checker`)} | Produto excluido com sucesso!`, ephemeral: true })
            }


            if (interaction.customId == 'gwdawdwadawawderenciarcampossss') {

                const ggg = await db.get(interaction.message.id)
                const hhhh = produtos.get(`${ggg.name}.Campos`)

                const gggaaa = hhhh.find(campo22 => campo22.Nome === ggg.camposelect)


                const modalaAA = new ModalBuilder()
                    .setCustomId('definircondicoes')
                    .setTitle(`Definir condicoes`);

                const newnameboteN2 = new TextInputBuilder()
                    .setCustomId('tokenMP2')
                    .setLabel(`VALOR MINIMO DE COMPRA`)
                    .setPlaceholder(`Insira um valor minimo necessario`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false)

                const newnameboteN4 = new TextInputBuilder()
                    .setCustomId('tokenMP3')
                    .setLabel(`VALOR MAXIMO DE COMPRA`)
                    .setPlaceholder(`Insira um valor maximo necessario`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false)

                if (gggaaa.condicao?.valorminimo !== undefined) {
                    newnameboteN2.setValue(`${gggaaa.condicao.valorminimo}`)
                }

                if (gggaaa.condicao?.valormaximo !== undefined) {
                    newnameboteN4.setValue(`${gggaaa.condicao.valormaximo}`)
                }


                const firstActionRow4 = new ActionRowBuilder().addComponents(newnameboteN2);
                const firstActionRow5 = new ActionRowBuilder().addComponents(newnameboteN4);





                modalaAA.addComponents(firstActionRow4, firstActionRow5);
                await interaction.showModal(modalaAA);


            }




            if (interaction.customId == 'editarcampooo') {

                const ggg = await db.get(interaction.message.id)
                const hhhh = produtos.get(`${ggg.name}.Campos`)

                const gggaaa = hhhh.find(campo22 => campo22.Nome === ggg.camposelect)

                const modalaAA = new ModalBuilder()
                    .setCustomId('configcampoo')
                    .setTitle(`Editando o campo`);

                const newnameboteN = new TextInputBuilder()
                    .setCustomId('tokenMP')
                    .setLabel(`NOME DO CAMPO`)
                    .setPlaceholder(`Insira o nome desejado`)
                    .setValue(`${gggaaa.Nome}`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)

                const newnameboteN2 = new TextInputBuilder()
                    .setCustomId(`tokenMP2`)
                    .setLabel(`PRECO DO CAMPO`)
                    .setPlaceholder(`Insira um preco desejado (BRL)`)
                    .setValue(`${Number(gggaaa.valor).toLocaleString(`pt-BR`, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
              
              const newnameboteN24 = new TextInputBuilder()
                    .setCustomId('tokenMP7')
                    .setLabel(`Emoji (normal ou do Discord)`)
                    .setPlaceholder(`ex: <:nome:123456789012345678> ou o ID`)
                    .setStyle(TextInputStyle.Short)
                    .setMaxLength(100)
                    .setRequired(false)    

                const newnameboteN4 = new TextInputBuilder()
                    .setCustomId('tokenMP3')
                    .setLabel(`DESCRICAO DO CAMPO (OPCIONAL)`)
                    .setPlaceholder(`Insira um descricao desejada`)
                    .setStyle(TextInputStyle.Paragraph)

                    .setMaxLength(4000)
                    .setRequired(false)



                if (gggaaa.desc !== '') {
                    newnameboteN4.setValue(gggaaa.desc)
                }



                const firstActionRow3 = new ActionRowBuilder().addComponents(newnameboteN);
                const firstActionRow4 = new ActionRowBuilder().addComponents(newnameboteN2);
                const firstActionRow5 = new ActionRowBuilder().addComponents(newnameboteN4);
                const firstActionRow24 = new ActionRowBuilder().addComponents(newnameboteN24);





                modalaAA.addComponents(firstActionRow3, firstActionRow4, firstActionRow5,firstActionRow24);
                await interaction.showModal(modalaAA);

            }
        }
    }
}