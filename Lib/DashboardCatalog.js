'use strict';
// Catálogo 1: módulos de vendas e comunidade (chaves todas confirmadas no código do bot). Recebe os construtores de campo do motor.
// "sensitive": só o dono principal edita (segundo dono não) e a Dashboard pede confirmação antes de salvar.
module.exports = (b) => {
  const { toggle, text, area, num, color, url, select, channel, role, secret } = b;
  return [
  {
    id: 'vendas',
    label: 'Sistema de Vendas',
    description: 'Loja, pagamentos, afiliados e tudo que envolve vender.',
    icon: 'shopping-cart',
    modules: [
      {
        id: 'aparencia',
        label: 'Aparência da loja',
        description: 'Cores das mensagens e do QR Code de pagamento.',
        icon: 'palette',
        sections: [
          {
            title: 'Cores das mensagens',
            fields: [
              color('Cores.Principal', 'Cor principal', { help: 'Usada na maioria das mensagens do bot.' }),
              color('Cores.Sucesso', 'Cor de sucesso'),
              color('Cores.Processamento', 'Cor de processamento'),
              color('Cores.Erro', 'Cor de erro'),
            ],
          },
          {
            title: 'QR Code do Pix',
            fields: [
              color('QRCode.principal', 'Cor do QR Code'),
              color('QRCode.lateral', 'Cor lateral'),
              select('QRCode.gradient', 'Tipo de degradê', [
                { value: 'radial', label: 'Radial' },
                { value: 'linear', label: 'Linear' },
              ], { default: 'radial' }),
            ],
          },
        ],
      },
      {
        id: 'pagamentos',
        label: 'Pagamentos',
        description: 'Formas de pagamento, chaves e credenciais das integrações.',
        icon: 'credit-card',
        sensitive: true,
        sections: [
          {
            title: 'Oryn Wallet',
            description: 'Carteira integrada da plataforma.',
            fields: [
              toggle('pagamentos.OrynWalletSystem', 'Aceitar pagamentos pela Oryn Wallet', { default: true }),
              toggle('pagamentos.OrynWalletTaxaCliente', 'Repassar a taxa ao cliente', { default: false }),
            ],
          },
          {
            title: 'Pix manual (semi-automático)',
            description: 'O cliente paga na sua chave e envia o comprovante.',
            fields: [
              toggle('pagamentos.SemiAutomatico.status', 'Ativar Pix manual'),
              text('pagamentos.SemiAutomatico.pix', 'Chave Pix', { maxLength: 140, help: 'CPF, CNPJ, e-mail, telefone ou chave aleatória.' }),
              text('pagamentos.SemiAutomatico.nome', 'Nome do recebedor', { maxLength: 25, help: 'Até 25 caracteres (limite do BR Code).' }),
              text('pagamentos.SemiAutomatico.cidade', 'Cidade do recebedor', { maxLength: 15, help: 'Até 15 caracteres, sem acento (limite do BR Code).' }),
              area('pagamentos.SemiAutomatico.msg', 'Mensagem após o pagamento', { maxLength: 300 }),
            ],
          },
          {
            title: 'Mercado Pago',
            fields: [
              toggle('pagamentos.MpOnOff', 'Ativar Mercado Pago'),
              toggle('pagamentos.MpSite', 'Permitir pagamento pelo site'),
              secret('pagamentos.MpAPI', 'Access Token'),
            ],
          },
          {
            title: 'EFI',
            description: 'O certificado (.p12) continua sendo enviado pelo painel do bot no Discord.',
            fields: [
              toggle('pagamentos.sistema_efi', 'Ativar EFI'),
              text('pagamentos.chavepix', 'Chave Pix da EFI', { maxLength: 140 }),
              secret('pagamentos.secret_id', 'Client ID'),
              secret('pagamentos.secret_token', 'Client Secret'),
            ],
          },
          {
            title: 'MisticPay',
            fields: [
              toggle('pagamentos.MisticSystem', 'Ativar MisticPay'),
              text('pagamentos.mistclientid', 'Client ID', { maxLength: 200 }),
              secret('pagamentos.misticsecret', 'Client Secret'),
            ],
          },
          {
            title: 'EvoPay',
            fields: [
              toggle('pagamentos.EvoPaySystem', 'Ativar EvoPay'),
              secret('pagamentos.evopaytoken', 'Token'),
            ],
          },
          {
            title: 'KavroPay',
            fields: [
              toggle('pagamentos.KavroPaySystem', 'Ativar KavroPay'),
              secret('pagamentos.kavropaytoken', 'Token'),
            ],
          },
          {
            title: 'GoatPay',
            fields: [
              toggle('pagamentos.GoatPaySystem', 'Ativar GoatPay'),
              secret('pagamentos.goatpaytoken', 'Token'),
            ],
          },
        ],
      },
      {
        id: 'afiliados',
        label: 'Afiliados',
        description: 'Comissão, saque mínimo e canal de solicitações.',
        icon: 'handshake',
        sections: [
          {
            fields: [
              toggle('afiliados.ativo', 'Programa de afiliados ativo', { default: false }),
              num('afiliados.comissaoPercent', 'Comissão (%)', { min: 0, max: 100, help: 'Percentual do valor de cada venda.' }),
              num('afiliados.minimoSaque', 'Saque mínimo (R$)', { min: 0, max: 1000000 }),
              role('afiliados.cargoId', 'Cargo de afiliado'),
              channel('afiliados.canalSolicitacoes', 'Canal de solicitações de saque'),
            ],
          },
        ],
      },
      {
        id: 'ranking',
        label: 'Cargos por compras',
        description: 'Cargos que o cliente ganha ao gastar determinado valor.',
        icon: 'trophy',
        sections: [
          {
            title: '1ª posição',
            fields: [role('posicoes.pos1.role', 'Cargo'), num('posicoes.pos1.valor', 'Valor mínimo gasto (R$)', { min: 0, max: 100000000, storage: 'string' })],
          },
          {
            title: '2ª posição',
            fields: [role('posicoes.pos2.role', 'Cargo'), num('posicoes.pos2.valor', 'Valor mínimo gasto (R$)', { min: 0, max: 100000000, storage: 'string' })],
          },
          {
            title: '3ª posição',
            fields: [role('posicoes.pos3.role', 'Cargo'), num('posicoes.pos3.valor', 'Valor mínimo gasto (R$)', { min: 0, max: 100000000, storage: 'string' })],
          },
        ],
      },
      {
        id: 'stock',
        label: 'Solicitar stock',
        description: 'Mensagem e canal do painel de pedido de reposição.',
        icon: 'package',
        sections: [
          {
            fields: [
              channel('solicitarStock.canalLogs', 'Canal que recebe os pedidos'),
              text('solicitarStock.embed.titulo', 'Título', { maxLength: 256 }),
              area('solicitarStock.embed.descricao', 'Descrição', { maxLength: 2000 }),
              color('solicitarStock.embed.cor', 'Cor'),
              url('solicitarStock.embed.imagem', 'Imagem (URL)'),
              url('solicitarStock.embed.thumbnail', 'Miniatura (URL)'),
            ],
          },
        ],
      },
      {
        id: 'repostagem',
        label: 'Repostagem automática',
        description: 'Reposta os produtos todo dia no horário escolhido.',
        icon: 'repeat',
        // Aplicar a configuração não basta: o agendamento (cron) precisa ser refeito. O painel do Discord faz o mesmo.
        afterApply(client) { require('../Functions/repostagem').agendarRepostagem(client); },
        sections: [
          {
            fields: [
              toggle('Repostagem.Status', 'Repostagem automática ativa'),
              text('Repostagem.Hora', 'Horário (HH:MM)', { maxLength: 5, pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', patternHint: 'Use o formato 24h, ex.: 08:30', required: true, help: 'Fuso de Brasília.' }),
            ],
          },
        ],
      },
      {
        id: 'auth02',
        label: 'Verificação de compradores',
        description: 'Chave da verificação obrigatória do Auth02.',
        icon: 'shield-check',
        sections: [
          {
            fields: [
              toggle('Verificacaobrigatoria', 'Verificação obrigatória', {
                storage: 'string',
                help: 'É a mesma chave do botão de verificação obrigatória no painel Auth02 do bot.',
              }),
            ],
          },
        ],
      },
      {
        id: 'canais',
        label: 'Canais de logs',
        description: 'Onde o bot publica logs, pedidos, feedbacks e avisos.',
        icon: 'hash',
        sections: [
          {
            title: 'Vendas',
            fields: [
              channel('ConfigChannels.logpedidos', 'Logs de pedidos'),
              channel('ConfigChannels.eventbuy', 'Compras aprovadas'),
              channel('ConfigChannels.reestock', 'Reposição de estoque'),
              channel('ConfigChannels.feedback', 'Feedbacks'),
              channel('ConfigChannels.mensagens', 'Mensagens do bot'),
            ],
          },
          {
            title: 'Servidor',
            fields: [
              channel('ConfigChannels.systemlogs', 'Logs do sistema'),
              channel('ConfigChannels.logsticket', 'Logs de tickets'),
              channel('ConfigChannels.logscomandos', 'Logs de comandos'),
              channel('ConfigChannels.auditoria', 'Auditoria'),
              channel('ConfigChannels.logsban', 'Logs de banimento'),
              channel('ConfigChannels.antiraid', 'Anti-raid'),
              channel('ConfigChannels.trafego', 'Tráfego'),
              channel('ConfigChannels.entradas', 'Entradas de membros'),
              channel('ConfigChannels.saidas', 'Saídas de membros'),
              channel('ConfigChannels.boasvindascoole', 'Boas-vindas (cooldown)'),
            ],
          },
        ],
      },
      {
        id: 'cargos',
        label: 'Cargos do bot',
        description: 'Cargos de administração, suporte, membro e cliente.',
        icon: 'badge-check',
        sections: [
          {
            fields: [
              role('ConfigRoles.cargoadm', 'Administrador'),
              role('ConfigRoles.cargosup', 'Suporte'),
              role('ConfigRoles.cargomembro', 'Membro'),
              role('ConfigRoles.cargoCliente', 'Cliente (recebe ao comprar)'),
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'comunidade',
    label: 'Comunidade e Segurança',
    description: 'Verificação, moderação, formulários e sugestões.',
    icon: 'users',
    modules: [
      {
        id: 'verificacao',
        label: 'Verificação de membros',
        description: 'Desafio para novos membros liberarem o servidor.',
        icon: 'user-check',
        sections: [
          {
            title: 'Funcionamento',
            fields: [
              toggle('verificacao.habilitado', 'Verificação ativa'),
              select('verificacao.modo', 'Tipo de desafio', [
                { value: 'botoes', label: 'Botões (animal)' },
                { value: 'imagem', label: 'Imagem (texto)' },
              ], { default: 'botoes' }),
              num('verificacao.maxTentativas', 'Tentativas máximas', { min: 1, max: 20, integer: true }),
            ],
          },
          {
            title: 'Canais e cargos',
            fields: [
              channel('verificacao.canal', 'Canal da verificação'),
              channel('verificacao.logCanal', 'Canal de logs'),
              role('verificacao.cargoVerificado', 'Cargo de verificado'),
              role('verificacao.cargoNaoVerificado', 'Cargo de não verificado'),
            ],
          },
          {
            title: 'Mensagens',
            fields: [
              text('verificacao.titulo', 'Título', { maxLength: 256 }),
              area('verificacao.descricao', 'Descrição', { maxLength: 2000 }),
              area('verificacao.msgSucesso', 'Mensagem de sucesso', { maxLength: 500 }),
            ],
          },
        ],
      },
      {
        id: 'moderacao',
        label: 'Moderação',
        description: 'Canais e cargo usados pelos comandos de moderação.',
        icon: 'gavel',
        sections: [
          {
            fields: [
              toggle('moderacao.habilitado', 'Moderação ativa'),
              role('moderacao.cargoMod', 'Cargo de moderador'),
              channel('moderacao.logCanal', 'Canal de logs'),
              channel('moderacao.reportCanal', 'Canal de denúncias'),
            ],
          },
        ],
      },
      {
        id: 'formulario',
        label: 'Formulário',
        description: 'Formulário de candidatura / atendimento por mensagem.',
        icon: 'clipboard-list',
        sections: [
          {
            fields: [
              toggle('formulario.habilitado', 'Formulário ativo'),
              text('formulario.titulo', 'Título', { maxLength: 256 }),
              area('formulario.descricao', 'Descrição', { maxLength: 2000 }),
              channel('formulario.canalForms', 'Canal do formulário'),
              channel('formulario.canalEnvio', 'Canal que recebe as respostas'),
              role('formulario.cargoStaff', 'Cargo da equipe'),
            ],
          },
        ],
      },
      {
        id: 'sugestoes',
        label: 'Sugestões',
        description: 'Canal de sugestões e quem pode avaliá-las.',
        icon: 'lightbulb',
        sections: [
          {
            fields: [
              toggle('sistemaSugestoes.habilitado', 'Sistema de sugestões ativo'),
              channel('sistemaSugestoes.canal', 'Canal de sugestões'),
              role('sistemaSugestoes.cargoAvaliador', 'Cargo avaliador'),
            ],
          },
        ],
      },
    ],
  },
  ];
};
