const {
    ApplicationCommandType,
    ApplicationCommandOptionType,
    MessageFlags,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
} = require("discord.js");
const { produtos } = require("../../DataBaseJson");
const { getPermissions } = require("../../Functions/PermissionsCache.js");
const emojis = require("../../DataBaseJson/emojis.json");

const Emojis = { get: (name) => emojis[name] || "" };

const DIA_MS = 24 * 60 * 60 * 1000;

const brl = (n) =>
    Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const pct = (n) =>
    Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

// Respostas de erro: container V2 efemero (mesmo visual do resto do bot)
function erro(texto) {
    const container = new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(`${Emojis.get("negative")} ${texto}`)
        );
    return {
        components: [container],
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    };
}

module.exports = {
    name: "desconto",
    description: "[🛠️ | Moderacao] Crie um desconto em porcentagem para todos os produtos",
    type: ApplicationCommandType.ChatInput,
    // Obs.: o Discord exige opcoes obrigatorias antes das opcionais, por isso o cargo vem por ultimo.
    options: [
        {
            name: "nome",
            description: "Nome do desconto (o codigo que o cliente digita). Ex: Exe00",
            type: ApplicationCommandOptionType.String,
            required: true,
            min_length: 2,
            max_length: 32,
        },
        {
            name: "porcentagem",
            description: "Porcentagem do desconto (0.01 a 100). Ex: 10",
            type: ApplicationCommandOptionType.Number,
            required: true,
            min_value: 0.01,
            max_value: 100,
        },
        {
            name: "tempo",
            description: "Duracao em DIAS. Use 0 para nunca expirar",
            type: ApplicationCommandOptionType.Number,
            required: true,
            min_value: 0,
            max_value: 3650,
        },
        {
            name: "cargo",
            description: "Cargo necessario para usar o desconto (opcional)",
            type: ApplicationCommandOptionType.Role,
            required: false,
        },
    ],

    run: async (client, interaction) => {
        const perm = await getPermissions(client.user.id);
        if (perm === null || !perm.includes(interaction.user.id)) {
            return interaction.reply(erro("Voce nao possui permissao para usar esse comando."));
        }

        const nome = interaction.options.getString("nome", true).trim();
        const porcentagem = interaction.options.getNumber("porcentagem", true);
        const tempo = interaction.options.getNumber("tempo", true);
        const cargo = interaction.options.getRole("cargo");

        // ── Validacoes ───────────────────────────────────────────────────────
        if (nome.length < 2) return interaction.reply(erro("O nome do desconto precisa ter pelo menos 2 caracteres."));
        if (/\s/.test(nome)) return interaction.reply(erro("O nome do desconto nao pode ter espacos. Use algo como `Exe00` ou `PROMO_10`."));
        if (!Number.isFinite(porcentagem) || porcentagem <= 0 || porcentagem > 100) {
            return interaction.reply(erro("A porcentagem precisa ser maior que **0** e no maximo **100**."));
        }
        if (!Number.isFinite(tempo) || tempo < 0) {
            return interaction.reply(erro("O tempo nao pode ser negativo. Use `0` para nao expirar."));
        }
        if (cargo && (cargo.id === interaction.guildId || cargo.managed)) {
            return interaction.reply(erro(
                cargo.id === interaction.guildId
                    ? "O cargo `@everyone` nao faz sentido como restricao. Deixe o cargo em branco para liberar a todos."
                    : "Esse cargo e gerenciado por uma integracao/bot e nao pode ser usado como restricao."
            ));
        }

        const todos = produtos.fetchAll();
        if (!todos || todos.length === 0) {
            return interaction.reply(erro("Voce ainda nao tem nenhum produto cadastrado para aplicar o desconto."));
        }

        // Nome unico em TODO o bot (sem diferenciar maiusculas/minusculas)
        const nomeLower = nome.toLowerCase();
        const jaExiste = todos.some((p) =>
            Array.isArray(p.data?.Cupom) && p.data.Cupom.some((c) => String(c.Nome).toLowerCase() === nomeLower)
        );
        if (jaExiste) {
            return interaction.reply(erro(
                `Ja existe um desconto/cupom chamado \`${nome}\`. Apague o antigo com \`/apagar-cupom\` ou escolha outro nome.`
            ));
        }

        // ── Monta o desconto (mesmo formato dos cupons, entao o carrinho ja entende) ──
        const agora = Date.now();
        const expiraEm = tempo > 0 ? agora + Math.round(tempo * DIA_MS) : null;

        const desconto = {
            usos: 0,
            desconto: porcentagem,
            Nome: nome,
            criado: agora,
            ...(expiraEm !== null && { diasvalidos: expiraEm, diasvalidos2: tempo }),
            ...(cargo && { condicoes: { cargospodeusar: cargo.id } }),
        };

        // ── Aplica em todos os produtos ──────────────────────────────────────
        let aplicados = 0;
        for (const p of todos) {
            const lista = Array.isArray(p.data?.Cupom) ? [...p.data.Cupom] : [];
            lista.push({ ...desconto, condicoes: desconto.condicoes ? { ...desconto.condicoes } : undefined });
            // remove a chave "condicoes: undefined" para nao sujar o JSON
            if (!desconto.condicoes) delete lista[lista.length - 1].condicoes;
            await produtos.set(`${p.ID}.Cupom`, lista);
            aplicados++;
        }

        // ── Resposta bonita (Components V2) ──────────────────────────────────
        const duracaoTxt = expiraEm === null
            ? "`Nunca expira`"
            : `<t:${Math.floor(expiraEm / 1000)}:F> (<t:${Math.floor(expiraEm / 1000)}:R>)`;
        const cargoTxt = cargo ? `<@&${cargo.id}>` : "`Qualquer pessoa`";

        const exemplos = [10, 50, 100]
            .map((v) => `Produto de R$ \`${brl(v)}\` → desconto de ${pct(porcentagem)}% = R$ \`${brl(v * (1 - porcentagem / 100))}\``)
            .join("\n");

        const container = new ContainerBuilder()
                .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`${Emojis.get("checker")} **Desconto criado com sucesso!**`)
            )
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `**Nome do desconto:** \`${nome}\`\n` +
                    `**Porcentagem:** \`${pct(porcentagem)}%\`\n` +
                    `**Cargo necessario:** ${cargoTxt}\n` +
                    `**Validade:** ${duracaoTxt}\n` +
                    `**Aplicado em:** \`${aplicados}\` produto(s)`
                )
            )
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `**Como funciona**\nO desconto de ${pct(porcentagem)}% e aplicado sobre o valor da compra.\n${exemplos}`
                )
            )
            .addSeparatorComponents(new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `-# O cliente aplica no carrinho pelo botao de cupom, digitando \`${nome}\`.`
                )
            );

        return interaction.reply({
            components: [container],
            flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
        });
    },
};
