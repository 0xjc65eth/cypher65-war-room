// Conteúdo estático do guia (#section-docs em templates/dashboard.html, 13 subseções).
// Traduzido para pt-BR com o mesmo sentido do original; o aviso do modelo de bloco
// já estava em pt-BR e segue literal. Sem HTML: cada trecho vira JSX em DocsGuide.tsx.

/** Trecho de texto: string simples ou marcado (negrito, código, ênfase, link externo). */
export type Inline = string | { strong: string } | { code: string } | { em: string } | { href: string; text: string };
export type Rich = readonly Inline[];

export type Block =
  | { kind: 'p'; text: Rich }
  | { kind: 'list'; items: readonly Rich[] }
  | { kind: 'callout'; tone: 'info' | 'tip' | 'warn'; text: Rich }
  | { kind: 'sub'; title: string; items: readonly Rich[] }
  | { kind: 'faq'; items: readonly { q: string; a: string }[] }
  | { kind: 'legacy'; text: string; link: string };

export interface DocSection {
  /** Mesmo id do painel atual (âncora). */
  id: string;
  n: number;
  title: string;
  blocks: readonly Block[];
}

const item = (term: string, text: string): Rich => [{ strong: term }, ` — ${text}`];

export const DOC_SECTIONS: readonly DocSection[] = [
  {
    id: 'docs-overview',
    n: 1,
    title: 'Visão geral',
    blocks: [
      {
        kind: 'p',
        text: [
          'O Axe Fleet é uma plataforma de monitoramento e operação em tempo real para quem minera Bitcoin em casa. Ele se conecta à sua carteira pela API pública da Parasite Pool e reúne telemetria da frota, modelos estatísticos de bloco, informações do mercado de hashrate, regras de automação e diagnóstico de latência — tudo em um único painel.',
        ],
      },
      {
        kind: 'p',
        text: [
          'A plataforma funciona com qualquer endereço BTC. Os dados vêm de endpoints públicos da pool, de fontes on-chain (Mempool, CoinGecko) e, opcionalmente, dos seus dispositivos AxeOS/Bitaxe locais, se você os adicionar ao Axe Fleet.',
        ],
      },
      {
        kind: 'callout',
        tone: 'info',
        text: [
          { strong: 'Dados da pool × dados do dispositivo:' },
          ' os dados da pool mostram o que a pool vê dos seus workers (hashrate agregado, shares, melhor dificuldade). Os dados do dispositivo vêm direto das suas máquinas pela API do AxeOS e mostram temperatura, eficiência, velocidade do ventilador e desempenho individual.',
        ],
      },
    ],
  },
  {
    id: 'docs-fleet',
    n: 2,
    title: 'Visão da frota',
    blocks: [
      {
        kind: 'p',
        text: ['A seção Frota mostra cada máquina como um cartão. Cada cartão traz o estado em tempo real em um layout compacto:'],
      },
      {
        kind: 'list',
        items: [
          item('Ponto de status', 'verde pulsante (online), vermelho (offline), laranja (atenção)'),
          item('Hashrate', 'velocidade de processamento atual, em TH/s ou GH/s'),
          item('Temperatura', 'temperatura do ASIC em °C. Acima de 70 °C é zona de atenção'),
          item('Eficiência', 'razão J/TH. Quanto menor, melhor (alvo < 35 J/TH para Bitaxe)'),
          item('Melhor dificuldade', 'maior dificuldade de share encontrada por este dispositivo'),
          item('Última share', 'tempo desde a última share aceita'),
          item('Tempo ligado', 'há quanto tempo o dispositivo está rodando desde o último reinício'),
          item('Nota de saúde', 'nota agregada a partir de temperatura, taxa de rejeição, tempo ligado e estabilidade do hashrate'),
        ],
      },
      {
        kind: 'p',
        text: [
          'A barra de resumo da frota mostra o hashrate agregado, as contagens online/offline, a temperatura média, a melhor dificuldade geral, o consumo total de energia e o percentual de saúde da frota.',
        ],
      },
      {
        kind: 'callout',
        tone: 'tip',
        text: [
          'Clique no cartão de uma máquina para abrir os detalhes do dispositivo: tensão, frequência, versão de firmware e estado da conexão com a pool.',
        ],
      },
    ],
  },
  {
    id: 'docs-health',
    n: 3,
    title: 'Saúde do dispositivo',
    blocks: [
      {
        kind: 'p',
        text: ['A saúde do dispositivo é calculada a partir de vários sinais de telemetria e expressa como uma nota de 0 a 100%. Componentes:'],
      },
      {
        kind: 'list',
        items: [
          item('Temperatura (30%)', '< 60 °C = saudável, 60–70 °C = atenção, > 70 °C = crítico'),
          item('Taxa de rejeição (20%)', '< 1% = excelente, 1–3% = normal, > 3% = investigar'),
          item('Tempo ligado (25%)', '> 24 h = nota cheia, cai proporcionalmente abaixo disso'),
          item('Estabilidade do hashrate (25%)', 'variação < 5% do esperado = saudável'),
        ],
      },
      {
        kind: 'p',
        text: [
          'Uma nota de saúde abaixo de 60% gera um alerta WARN. Abaixo de 30%, um alerta CRIT. Use o painel de Alertas para configurar limites próprios para a sua frota.',
        ],
      },
    ],
  },
  {
    id: 'docs-probability',
    n: 4,
    title: 'Modelo de bloco',
    blocks: [
      {
        kind: 'p',
        text: [
          'O modelo estima P(≥1 bloco) a partir do snapshot do worker/rede e da janela de tempo explícita. Fonte: telemetria atual da pool/worker e dados da rede; unidades: probabilidade decimal, percentual e tempo. Ele supõe hashrate e dificuldade constantes e hashes independentes.',
        ],
      },
      {
        kind: 'list',
        items: [
          item('P(bloco)/share', 'chance por envio de share individual'),
          item('P(bloco) 24 h', 'probabilidade acumulada em 24 horas'),
          item('P(bloco) 7 d', 'probabilidade acumulada em 7 dias'),
          item('Estimativa P(≥1) da sessão', 'modelo de probabilidade sobre o trabalho registrado na sessão; não é progresso rumo a um bloco'),
        ],
      },
      {
        kind: 'callout',
        tone: 'info',
        text: [
          'Fórmula: ',
          { code: 'P = 1 - exp(-(hashrate * time) / (network_difficulty * 2^32))' },
          '. O intervalo médio do modelo é ',
          { code: 'network_difficulty * 2^32 / hashrate' },
          '; não é prazo nem contagem regressiva.',
        ],
      },
      {
        kind: 'callout',
        tone: 'warn',
        text: [
          { strong: 'Aviso:' },
          ' Valores probabilísticos não representam prazo, progresso, previsão ou garantia. Trabalho passado, “luck” da rodada e melhor share não aumentam a chance do próximo hash. Cenários econômicos não prometem lucro. O CYPHER65 não oferece aconselhamento financeiro.',
        ],
      },
      {
        kind: 'p',
        text: [
          'São mostrados três cenários: ',
          { strong: 'conservador' },
          ' (95% do hashrate atual), ',
          { strong: 'base' },
          ' (hashrate atual) e ',
          { strong: 'agressivo' },
          ' (110% do hashrate atual). Isso ajuda a entender a faixa de resultados possíveis.',
        ],
      },
    ],
  },
  {
    id: 'docs-market',
    n: 5,
    title: 'Mercado de hashrate',
    blocks: [
      {
        kind: 'p',
        text: [
          'O painel Mercado de hashrate reúne preços de hashrate ao vivo da Braiins, NiceHash, MiningRigRentals e Parasite Pool. Os preços aparecem em BTC/TH/dia — ou sats/TH/dia para valores muito pequenos (abaixo de 0,001 BTC/TH/d) — e o hashrate passa para PH/s automaticamente quando faz sentido.',
        ],
      },
      {
        kind: 'list',
        items: [
          item('Preço por TH/d', 'preço de mercado atual de 1 TH/s por 24 horas, segundo cada fonte'),
          item('Melhor oferta', 'a fonte com o maior preço cotado neste momento, destacada com um selo'),
          item('Tendência de preço', 'gráfico de 7 dias com o histórico de preços das fontes'),
          item('Comparação', 'todas as fontes lado a lado para comparar as cotações'),
        ],
      },
      {
        kind: 'callout',
        tone: 'tip',
        text: [
          'Configure as chaves de API da Braiins, NiceHash e MRR em Configurações → Mercado para liberar os preços ao vivo. Sem chaves, aparecem só os dados públicos da Parasite Pool.',
        ],
      },
    ],
  },
  {
    id: 'docs-live',
    n: 6,
    title: 'Mineração ao vivo',
    blocks: [
      {
        kind: 'p',
        text: ['A Mineração ao vivo traz telemetria em tempo real da frota, com atualização automática a cada 5 segundos. Os indicadores ao vivo mostram:'],
      },
      {
        kind: 'list',
        items: [
          item('Ponto ao vivo', 'ponto verde pulsante ao lado de cada cartão de máquina online'),
          item('Selo de atualidade', 'mostra “agora”, “há 32 s” etc., atualizado a cada 1 segundo'),
          item('Batimento da frota', 'consulta a saúde dos dispositivos a cada 5 segundos para atualizar os cartões mais rápido'),
          item('Selo AO VIVO', 'aparece no cabeçalho do painel da frota quando ao menos um dispositivo está online'),
        ],
      },
      {
        kind: 'p',
        text: [
          'Se uma máquina parar de responder, o estado muda: ONLINE → WARN (após 30 s sem dados) → OFFLINE (após 120 s). Um alerta é gerado em cada transição.',
        ],
      },
    ],
  },
  {
    id: 'docs-automations',
    n: 7,
    title: 'Automações',
    blocks: [
      {
        kind: 'p',
        text: [
          'Automações permitem definir regras que disparam ações quando certas condições são atendidas. Isso reduz a intervenção manual e mantém a frota rodando bem.',
        ],
      },
      {
        kind: 'sub',
        title: 'Partes de uma regra',
        items: [
          item('Gatilho', 'métrica + operador + limite (ex.: temperatura > 70 °C)'),
          item('Filtro de dispositivo', 'vale para todos os dispositivos, uma máquina específica ou um grupo'),
          item('Ação', 'alerta, reiniciar a máquina, religar a tomada, trocar de pool ou notificar'),
          item('Intervalo mínimo', 'tempo mínimo entre disparos repetidos (evita tempestade de alertas)'),
        ],
      },
      {
        kind: 'callout',
        tone: 'warn',
        text: [
          { strong: 'Segurança:' },
          ' ações de religar a tomada e reiniciar exigem confirmação explícita. Ações em lote em vários dispositivos exigem confirmação dupla. Toda ação fica registrada na trilha de auditoria.',
        ],
      },
    ],
  },
  {
    id: 'docs-latency',
    n: 8,
    title: 'Latência / ping',
    blocks: [
      {
        kind: 'p',
        text: [
          'A latência entre a sua máquina e a pool afeta diretamente a taxa de shares velhas (stale) e a eficiência. Na mineração de Bitcoin, cada milissegundo conta.',
        ],
      },
      {
        kind: 'list',
        items: [
          item('Ping', 'tempo de ida e volta até o servidor da pool, em milissegundos'),
          item('Taxa de shares velhas', 'shares enviadas depois que o job expirou. Acima de 2% indica problema de latência'),
          item('Tempo de handshake', 'quanto tempo leva o handshake da conexão Stratum'),
          item('Ida e volta do envio', 'tempo entre o envio da share e a confirmação'),
        ],
      },
      {
        kind: 'callout',
        tone: 'tip',
        text: [
          { strong: 'Como reduzir o ping:' },
          ' use Ethernet cabeada em vez de Wi-Fi (reduz 10–50 ms). Escolha um servidor da pool geograficamente mais perto de você. Evite VPNs que roteiam o tráfego por lugares distantes. Mantenha a resolução de DNS rápida usando um resolvedor local.',
        ],
      },
      {
        kind: 'p',
        text: ['Latência acima de 200 ms costuma aumentar visivelmente as shares velhas. Abaixo de 50 ms é excelente para mineração em casa.'],
      },
    ],
  },
  {
    id: 'docs-alerts',
    n: 9,
    title: 'Alertas',
    blocks: [
      {
        kind: 'p',
        text: ['O motor de alertas monitora a frota e gera eventos quando as condições fogem do normal. Os alertas são classificados por severidade:'],
      },
      {
        kind: 'list',
        items: [
          item('CRIT', 'atenção imediata: máquina offline, 0 GH/s, temperatura > 80 °C'),
          item('WARN', 'investigar em breve: temperatura > 65 °C, taxa de rejeição > 3%, shares velhas > 5%'),
          item('INFO', 'informativo: máquina voltou a ficar online, nova melhor dificuldade, conexão com a pool restabelecida'),
          item('GOLD', 'eventos positivos: novo bloco encontrado, nova melhor dificuldade de todos os tempos'),
        ],
      },
      {
        kind: 'p',
        text: [
          'Os alertas ativos aparecem no painel de Alertas com um selo de contagem. Clique em qualquer alerta para ver os detalhes. Use a Central de alertas (Configurações → Alertas) para configurar limites próprios e canais de notificação.',
        ],
      },
    ],
  },
  {
    id: 'docs-multiuser',
    n: 10,
    title: 'Isolamento multiusuário',
    blocks: [
      {
        kind: 'p',
        text: [
          'O Axe Fleet suporta isolamento entre contas (multi-tenant). Cada conta vê só as próprias carteiras, máquinas, alertas e regras de automação. Não há vazamento de dados entre contas.',
        ],
      },
      {
        kind: 'list',
        items: [
          ['Toda consulta é filtrada por ', { code: 'tenant_id' }],
          ['Os dados de sessão são criptografados e validados a cada requisição'],
          ['Máquinas de usuários diferentes nunca aparecem na mesma visão'],
          ['Regras de alerta e de automação valem por conta'],
          ['Os logs de auditoria incluem o ID do usuário e da conta para rastreabilidade'],
        ],
      },
      {
        kind: 'callout',
        tone: 'info',
        text: [
          'O modo multiusuário é ideal para provedores de hospedagem, fazendas de mineração que oferecem painéis aos clientes ou equipes que gerenciam infraestrutura compartilhada.',
        ],
      },
    ],
  },
  {
    id: 'docs-support',
    n: 11,
    title: 'Apoie o projeto',
    blocks: [
      {
        kind: 'p',
        text: [
          'O Axe Fleet é mantido por uma pequena equipe independente. O seu apoio mantém o projeto vivo, financia o desenvolvimento e ajuda a cobrir os custos de infraestrutura. Toda contribuição conta — nenhum valor é pequeno demais.',
        ],
      },
      { kind: 'p', text: ['Você pode apoiar por:'] },
      {
        kind: 'list',
        items: [
          item('Bitcoin (on-chain)', 'envio direto para o endereço BTC do projeto'),
          item('Lightning Network', 'micropagamentos instantâneos e com taxa baixa'),
          item('Doação de hashpower', 'apontar hashrate para a pool do projeto por algumas horas'),
        ],
      },
      {
        kind: 'p',
        text: [
          'Os endereços e o pagamento ficam no painel de apoio do painel atual. A sua contribuição financia diretamente os custos de servidor, as integrações de API e o desenvolvimento de novos recursos.',
        ],
      },
      { kind: 'legacy', text: 'Este guia não mostra endereços nem faz pagamentos.', link: 'Apoiar pelo painel atual' },
    ],
  },
  {
    id: 'docs-faq',
    n: 12,
    title: 'Perguntas frequentes',
    blocks: [
      {
        kind: 'faq',
        items: [
          {
            q: 'Por que alguns campos mostram “—” (traço)?',
            a: 'Os campos mostram traço quando o dado ainda não chegou ou não está disponível na fonte. Os dados da pool são atualizados a cada 15 segundos. A telemetria do dispositivo exige que a máquina esteja adicionada ao Axe Fleet e alcançável na rede. Algumas métricas (eficiência, taxa de rejeição) precisam de vários pontos de dados antes de aparecer.',
          },
          {
            q: 'Como o app lê as minhas máquinas?',
            a: 'Quando você adiciona uma máquina pelo endereço IP, o app se conecta direto à API do AxeOS no dispositivo (porta 80 ou 443). Nenhum serviço em nuvem ou terceiro participa. A conexão fica dentro da sua rede local (ou da rede privada Tailscale, para acesso remoto).',
          },
          {
            q: 'Como posso melhorar a precisão dos dados?',
            a: 'Para melhores resultados: (1) conecte as máquinas por Ethernet cabeada, (2) use um host dedicado que fique online 24/7, (3) adicione as máquinas ao Axe Fleet pelo IP para ter telemetria direta, (4) mantenha o painel aberto em uma aba do navegador para consultas contínuas.',
          },
          {
            q: 'O que fazer quando uma máquina mostra 0 GH/s?',
            a: 'Primeiro, verifique se a máquina está alcançável (faça um ping). Se estiver, tente reiniciá-la pelo painel de controle da Frota. Se não estiver, verifique a fonte de energia e o cabo de rede. Para problemas persistentes, configure uma automação de religar a tomada com uma tomada inteligente.',
          },
          {
            q: 'Por que a minha taxa de rejeição está alta?',
            a: 'Taxa de rejeição alta costuma ter como causa: (1) latência alta até o servidor da pool, (2) overclock agressivo demais, (3) shares velhas por rede lenta, (4) problemas no servidor da pool. Use o painel de Latência para diagnosticar e considere trocar para um servidor da pool mais perto de você.',
          },
          {
            q: 'Como funcionam as automações?',
            a: 'As automações observam condições específicas (ex.: temperatura > 70 °C) e disparam ações (alerta, reinício, religar a tomada). Crie uma regra na Central de alertas, escolha a métrica e o limite, a ação e um intervalo mínimo para evitar disparos repetidos. Toda ação exige confirmação.',
          },
          {
            q: 'Posso acessar o painel de longe?',
            a: 'Sim. O caminho recomendado é o Tailscale — instale-o no host de casa e nos seus dispositivos remotos e acesse o painel pelo IP do Tailscale. Assim todo o tráfego fica criptografado e privado, sem expor portas na internet. Veja o painel de Acesso remoto para as instruções de configuração.',
          },
        ],
      },
    ],
  },
  {
    id: 'docs-feedback',
    n: 13,
    title: 'Feedback e contribuição',
    blocks: [
      {
        kind: 'p',
        text: [
          'Encontrou um bug, quer sugerir uma feature ou tem uma ideia para melhorar a ferramenta? Todo feedback é bem-vindo e deve ser enviado pelo ',
          { strong: 'GitHub' },
          ' — é a fonte oficial do projeto.',
        ],
      },
      {
        kind: 'callout',
        tone: 'info',
        text: [
          { strong: 'CYPHER65 War Room:' },
          ' ',
          { href: 'https://github.com/0xjc65eth/cypher65-war-room', text: 'github.com/0xjc65eth/cypher65-war-room' },
          ' — abra uma ',
          { em: 'issue' },
          ' para reportar problemas e sugestões, ou um ',
          { em: 'pull request' },
          ' para contribuir com código.',
        ],
      },
      {
        kind: 'legacy',
        text: 'A avaliação “Esta seção ajudou?” de cada seção grava um voto e por isso fica no painel atual.',
        link: 'Avaliar seções no painel atual',
      },
    ],
  },
];

/** Texto puro de um trecho (para a busca). */
function inlineText(x: Inline): string {
  if (typeof x === 'string') return x;
  if ('strong' in x) return x.strong;
  if ('code' in x) return x.code;
  if ('em' in x) return x.em;
  return x.text;
}

const richText = (r: Rich) => r.map(inlineText).join('');

/** Todo o texto de uma seção, título incluído. */
export function sectionText(s: DocSection): string {
  const parts: string[] = [s.title];
  for (const b of s.blocks) {
    if (b.kind === 'p' || b.kind === 'callout') parts.push(richText(b.text));
    else if (b.kind === 'list') parts.push(...b.items.map(richText));
    else if (b.kind === 'sub') parts.push(b.title, ...b.items.map(richText));
    else if (b.kind === 'faq') for (const f of b.items) parts.push(f.q, f.a);
    else parts.push(b.text, b.link);
  }
  return parts.join(' ');
}

/** Minúsculas e sem acento: "saúde" casa com "saude". */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Ids das seções que contêm todos os termos da busca (vazia = todas). */
export function filterSections(sections: readonly DocSection[], query: string): string[] {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return sections.map((s) => s.id);
  return sections.filter((s) => {
    const hay = normalize(sectionText(s));
    return terms.every((t) => hay.includes(t));
  }).map((s) => s.id);
}
