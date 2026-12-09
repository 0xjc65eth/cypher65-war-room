// Texto estático do apoio ao projeto: #docs-support e o modal #support-panel
// (templates/dashboard.html). Os endereços, o pagamento Lightning e a lista de
// doações do modal vêm de /api/support-config e /api/donations e são ações:
// ficam no painel atual. Nenhum endereço, invoice ou txid entra aqui.

export const SUPPORT_INTRO =
  'O Axe Fleet é mantido por uma pequena equipe independente. O seu apoio mantém o projeto vivo, financia o desenvolvimento e ajuda a cobrir os custos de infraestrutura. Toda contribuição conta — nenhum valor é pequeno demais.';

export const SUPPORT_METHODS: readonly { label: string; text: string }[] = [
  { label: 'Bitcoin (on-chain)', text: 'envio direto para o endereço BTC do projeto' },
  { label: 'Lightning Network', text: 'micropagamentos instantâneos e com taxa baixa' },
  { label: 'Doação de hashpower', text: 'apontar hashrate para a pool do projeto por algumas horas' },
];

export const SUPPORT_OUTRO =
  'A sua contribuição financia diretamente os custos de servidor, as integrações de API e o desenvolvimento de novos recursos.';

export const HERO_SUBTITLE = 'Cypherpunks apoiam cypherpunks.';

export const HERO_DESC =
  'Este painel é um instrumento da resistência digital: código aberto, sem intermediários, soberano por design. Sua contribuição mantém o desenvolvimento rodando, financia infraestrutura descentralizada e garante que esta ferramenta continue nas mãos de quem a usa — não de corporações. Sem donos. Sem permissão. Apenas criptografia e comunidade. BTC, Lightning e hashpower são aceitos.';

export const MANIFESTO: readonly string[] = [
  'Nós não acreditamos em permissão. Acreditamos em chaves privadas, em código aberto e em uma rede sem dono. Este painel é um instrumento de soberania digital: ele não pertence a uma corporação — pertence a quem o usa.',
  'Cada linha deste código existe para um único fim: colocar o minerador no controle dos próprios dados. Sem intermediários. Sem vigilância. Sem pedir licença.',
  'Se esta ferramenta te serve, devolve algo à rede que a tornou possível. Não por caridade — por continuidade. Cada sat reinvestido mantém os servidores de pé, o código evoluindo e a porta aberta para o próximo cypherpunk.',
  'A descentralização não é um slogan. É infraestrutura. E infraestrutura se mantém com trabalho e com sats.',
];

export const MANIFESTO_SIGN = '— 1BCP_0XJC65.BTC';

/** O que o painel atual faz e esta tela não faz (somente leitura). */
export const LEGACY_ACTIONS: readonly string[] = [
  'mostra os endereços de apoio (BTC, Lightning, hashpower) carregados do servidor, com botão de copiar;',
  'paga uma invoice Lightning (BOLT11) colada por você;',
  'lista as doações recentes confirmadas.',
];
