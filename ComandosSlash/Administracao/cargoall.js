const { EmojisHelper: Emojis } = require("../../DataBaseJson");
const { ApplicationCommandType, ApplicationCommandOptionType, PermissionsBitField, EmbedBuilder } = require('discord.js');
const emojis = require("../../DataBaseJson/emojis.json");

module.exports = {
    name: "cargo-all",
    description: "[🛠️ | Moderacao] Atribui um cargo especifico a todos os membros do servidor que ainda nao o possuem.",
    type: ApplicationCommandType.ChatInput,
    defaultMemberPermissions: "0x00000008",
    options: [
        {
            name: 'cargo',
            description: 'Selecione o cargo que deseja atribuir a todos os membros.',
            type: ApplicationCommandOptionType.Role,
            required: true,
        }
    ],

    run: async (client, interaction) => {
        const roleToAssign = interaction.options.getRole(`cargo`);

        
        if (!interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
            return interaction.reply({
                content: `${Emojis.get(`negative`)} | Desculpe, voce nao tem permissao para utilizar este comando. Apenas **administradores** podem usa-lo.`,
                ephemeral: true
            });
        }

        
        if (!roleToAssign) {
            return interaction.reply({
                content: `${Emojis.get(`info`)} | Cargo invalido. Por favor, selecione um cargo valido para continuar.`,
                ephemeral: true
            });
        }

        
        if (roleToAssign.position >= interaction.guild.members.me.roles.highest.position) {
            return interaction.reply({
                content: `${Emojis.get(`negative`)} | O cargo **${roleToAssign.name}** e igual ou superior ao meu cargo mais alto. Por favor, mova meu cargo acima do cargo que voce deseja atribuir.`,
                ephemeral: true
            });
        }

        await interaction.deferReply({ ephemeral: true });

        let successCount = 0;
        let errorCount = 0;
        let totalMembersProcessed = 0;

        try {
            
            
            const guildMembers = await interaction.guild.members.fetch({ force: true });

            
            const eligibleMembers = guildMembers.filter(member =>
                !member.user.bot && !member.roles.cache.has(roleToAssign.id)
            );

            if (eligibleMembers.size === 0) {
                return interaction.editReply({
                    content: `${Emojis.get(`info`)} | Nao ha membros elegiveis para receber o cargo **${roleToAssign.name}** (ou todos ja o possuem).`,
                    ephemeral: true
                });
            }

            totalMembersProcessed = eligibleMembers.size;
            const progressUpdateInterval = Math.max(1, Math.floor(totalMembersProcessed / 20)); 

            let lastUpdateTime = Date.now();

            for (const member of eligibleMembers.values()) {
                try {
                    await member.roles.add(roleToAssign);
                    successCount++;
                } catch (error) {
                    
                    console.error(`[CARGO-ALL] Erro ao adicionar cargo \`${roleToAssign.name}\` para ${member.user.tag} (${member.id}):`, error.message);
                    errorCount++;
                }

                
                if (Date.now() - lastUpdateTime > 3000 || successCount === totalMembersProcessed || (successCount % progressUpdateInterval === 0 && successCount > 0)) {
                    await interaction.editReply({
                        content: `${Emojis.get('loading')} | Adicionando cargo **${roleToAssign.name}** aos membros...\nProcessado: \`${successCount} / ${totalMembersProcessed}\` (${((successCount / totalMembersProcessed) * 100).toFixed(1)}%)`,
                    });
                    lastUpdateTime = Date.now();
                }
            }

            
            const finalEmbed = new EmbedBuilder()
                .setColor(errorCount > 0 ? '#ffcc00' : '#00ff00') 
                .setTitle(`${Emojis.get('checker') || ''} Atribuicao de Cargo Concluida`)
                .setDescription(`O cargo **${roleToAssign.name}** foi processado para todos os membros elegiveis.`)
                .addFields(
                    { name: 'Membros com Sucesso', value: `\`${successCount}\``, inline: true },
                    { name: 'Membros com Erro', value: `\`${errorCount}\``, inline: true },
                    { name: 'Total Processado', value: `\`${totalMembersProcessed}\``, inline: true }
                )
                .setFooter({ text: 'Verifique o console para mais detalhes sobre os erros.' })
                .setTimestamp();

            await interaction.editReply({
                content: ``, 
                embeds: [finalEmbed],
                ephemeral: true
            });

        } catch (error) {
            console.error("[CARGO-ALL] Erro fatal durante a operacao `cargo-all`:", error);
            await interaction.editReply({
                content: `${Emojis.get(`negative`)} | Ocorreu um erro inesperado ao tentar processar os membros do servidor. Por favor, tente novamente mais tarde.`,
                ephemeral: true
            });
        }
    }
};