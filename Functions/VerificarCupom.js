const { EmojisHelper: Emojis } = require("../DataBaseJson");
const { carrinhos, produtos } = require("../DataBaseJson")
const { DentroCarrinho1 } = require("./DentroCarrinho")



async function VerificarCupom(interaction, cupom) {



    const ggg = carrinhos.get(interaction.channel.id)

    const hhhh = produtos.get(`${ggg.infos.produto}.Cupom`)
    // Ignora espacos extras e maiusculas/minusculas (ex.: "exe00 " acha "Exe00")
    cupom = String(cupom || "").trim()
    const gggaaa = hhhh.find(campo22 => String(campo22.Nome).toLowerCase() === cupom.toLowerCase())



    if (ggg.cupomadicionado !== undefined) return interaction.reply({ content: `${Emojis.get('negative') || ''} Voce ja possui um cupom aplicado.`, ephemeral: true })

    if (gggaaa == undefined) return interaction.reply({ content: `${Emojis.get('negative') || ''} Cupom nao encontrado para esse produto!`, ephemeral: true })



    // Sem diasvalidos (tempo 0) = cupom que nunca expira
    if (gggaaa.diasvalidos && Date.now() > gggaaa.diasvalidos) {
        const indexToDelete = hhhh.findIndex(campo22 => campo22.Nome === gggaaa.Nome);

        if (indexToDelete !== -1) {
            hhhh.splice(indexToDelete, 1);
        }

        await produtos.set(`${ggg.infos.produto}.Cupom`, hhhh)

        interaction.reply({ content: `${Emojis.get('negative') || ''} Cupom nao encontrado para esse produto!`, ephemeral: true })
        return
    }




    if (gggaaa.condicoes?.cargospodeusar !== undefined) {
        const member = await interaction.guild.members.fetch(interaction.user.id);
        const temCargo = member.roles.cache.has(gggaaa.condicoes?.cargospodeusar);

        if (temCargo == false) return interaction.reply({ content: `${Emojis.get('negative') || ''} Voce nao possui permissao para utilizar esse cupom!`, ephemeral: true })
    }


    if (gggaaa.qtd !== undefined) {
        if (gggaaa.usos >= gggaaa.qtd) return interaction.reply({ content: `${Emojis.get('negative') || ''} Esse cupom foi limitado em  \`${gggaaa.qtd}\` usos (que ja foram utilizados).`, ephemeral: true })
    }

    if (gggaaa.maxuse !== undefined) {
        if (gggaaa.users !== undefined) {
            const occurrences = gggaaa.users.filter(id => id === interaction.user.id).length;

            if (occurrences >= gggaaa.maxuse) {
                await interaction.reply({ content: `${Emojis.get('negative') || ''} Voce ja utilizou esse cupom o maximo de vezes permitidas \`${gggaaa.maxuse}\` (POR PESSOA).`, ephemeral: true })
                return
            }
        }
    }

    if (gggaaa.condicoes?.precominimo !== undefined) {
        if (Number(ggg.quantidadeselecionada) < Number(gggaaa.condicoes?.precominimo)) return interaction.reply({ content: `${Emojis.get('negative') || ''} Para utilizar o cupom \`${cupom}\` voce precisa inserir uma quantia igual ou acima de \`${Number(gggaaa.condicoes.precominimo)}\`.`, ephemeral: true })
    }

    if (gggaaa.condicoes?.qtdmaxima !== undefined) {
        if (Number(ggg.quantidadeselecionada) > Number(gggaaa.condicoes?.qtdmaxima)) return interaction.reply({ content: `${Emojis.get('negative') || ''} Para utilizar o cupom \`${cupom}\` voce precisa inserir uma quantia igual ou abaixo de \`${Number(gggaaa.condicoes.qtdmaxima)}\`.`, ephemeral: true })
    }



    gggaaa.usos = gggaaa.usos + 1


    gggaaa.users = gggaaa.users || [];
    gggaaa.users.push(interaction.user.id)
    await produtos.set(`${ggg.infos.produto}.Cupom`, hhhh)


    // Salva o nome canonico (como foi criado), pois o resto do bot busca com ===
    await carrinhos.set(`${interaction.channel.id}.cupomadicionado`, gggaaa.Nome)

    await DentroCarrinho1(interaction, 1)


}

module.exports = {
    VerificarCupom
}