// Conteúdo estático de #learning-panel (templates/dashboard.html): whitepaper,
// biblioteca e patrocinador. Títulos de livros são nomes próprios e ficam no original.
// O trecho do whitepaper vem em tradução livre (o original em inglês fica no PDF linkado).

export interface Chapter {
  title: string;
  text: string;
}

export const WHITEPAPER_SUMMARY =
  'Bitcoin resolve o problema do gasto duplo (double-spend) sem intermediários. Uma rede peer-to-peer valida transações por Proof-of-Work, registra-as em blocos encadeados (blockchain) e incentiva os participantes a manter a rede honesta com recompensas. A dificuldade de mineração se ajusta automaticamente para manter ~10 minutos por bloco.';

export const CHAPTERS: readonly Chapter[] = [
  { title: 'Capítulo 1 · Transações', text: 'cadeia de assinaturas digitais: cada dono transfere moedas assinando o hash da transação anterior + a chave pública do próximo dono.' },
  { title: 'Capítulo 2 · Servidor de timestamp', text: 'cada bloco carimba o anterior, formando uma corrente imutável que prova a ordem dos eventos.' },
  { title: 'Capítulo 3 · Proof-of-Work', text: 'mineradores buscam um nonce cujo hash comece com N zeros; a rede aceita a cadeia com mais trabalho acumulado (cadeia mais longa).' },
  { title: 'Capítulo 4 · Rede', text: 'regras: transmitir transações novas, juntá-las em bloco, provar o trabalho e sempre trabalhar sobre a cadeia mais longa.' },
  { title: 'Capítulo 5 · Incentivo', text: 'a primeira transação de um bloco cria moedas novas (subsídio); mineradores também recebem taxas. O incentivo econômico mantém a honestidade.' },
  { title: 'Capítulo 6 · Disco', text: 'a árvore de Merkle permite descartar transações antigas já confirmadas sem perder a integridade do bloco.' },
  { title: 'Capítulo 7 · Verificação simplificada (SPV)', text: 'sem rodar um nó completo, basta manter os cabeçalhos e verificar o ramo da árvore de Merkle.' },
  { title: 'Capítulo 8 · Privacidade', text: 'as chaves públicas são anônimas; recomenda-se uma chave nova a cada transação.' },
  { title: 'Capítulo 9 · Cálculos', text: 'a probabilidade de um atacante alcançar a cadeia honesta cai exponencialmente (modelada por um processo de Poisson).' },
  { title: 'Capítulo 10 · Conclusão', text: 'um sistema de dinheiro eletrônico sem confiança em terceiros: robusto, descentralizado e verificável por qualquer participante.' },
];

/** Trecho do whitepaper (Resumo e Introdução), tradução livre para pt-BR. */
export const WHITEPAPER_EXCERPT: readonly { heading: string; paragraphs: readonly string[] }[] = [
  {
    heading: 'Resumo',
    paragraphs: [
      'Uma versão puramente peer-to-peer de dinheiro eletrônico permitiria que pagamentos online fossem enviados diretamente de uma parte para outra sem passar por uma instituição financeira. Assinaturas digitais resolvem parte do problema, mas os principais benefícios se perdem se ainda for necessário um terceiro de confiança para impedir o gasto duplo. Propomos uma solução para o problema do gasto duplo usando uma rede peer-to-peer. A rede carimba o tempo das transações fazendo o hash delas em uma cadeia contínua de prova de trabalho baseada em hash, formando um registro que não pode ser alterado sem refazer a prova de trabalho. A cadeia mais longa serve não só como prova da sequência de eventos testemunhados, mas também como prova de que veio do maior conjunto de poder de CPU. Enquanto a maior parte do poder de CPU estiver nas mãos de nós que não cooperam para atacar a rede, eles vão gerar a cadeia mais longa e superar os atacantes. A rede em si exige estrutura mínima. As mensagens são transmitidas na base do melhor esforço, e os nós podem sair e voltar à rede quando quiserem, aceitando a cadeia de prova de trabalho mais longa como prova do que aconteceu enquanto estavam fora.',
    ],
  },
  {
    heading: '1. Introdução',
    paragraphs: [
      'O comércio na internet passou a depender quase exclusivamente de instituições financeiras atuando como terceiros de confiança para processar pagamentos eletrônicos. Embora o sistema funcione bem o bastante para a maioria das transações, ele ainda sofre das fraquezas inerentes ao modelo baseado em confiança. Transações totalmente irreversíveis não são de fato possíveis, já que as instituições financeiras não podem evitar a mediação de disputas. O custo da mediação aumenta o custo das transações, limitando o tamanho mínimo prático de uma transação e eliminando a possibilidade de pequenas transações casuais, e há um custo mais amplo na perda da capacidade de fazer pagamentos irreversíveis por serviços irreversíveis. Com a possibilidade de estorno, a necessidade de confiança se espalha. Comerciantes precisam desconfiar dos clientes, incomodando-os com mais informações do que de outra forma precisariam.',
      'O que é necessário é um sistema de pagamento eletrônico baseado em prova criptográfica em vez de confiança, que permita a quaisquer duas partes dispostas transacionar diretamente entre si sem precisar de um terceiro de confiança. Transações computacionalmente impraticáveis de reverter protegeriam os vendedores contra fraude, e mecanismos rotineiros de custódia (escrow) poderiam ser implementados facilmente para proteger os compradores. Neste artigo, propomos um sistema de transações eletrônicas que não depende de confiança.',
    ],
  },
];

export const WHITEPAPER_LINKS = [
  { href: 'https://bitcoin.org/bitcoin.pdf', text: 'Ler o whitepaper completo (PDF, em inglês)' },
  { href: 'https://bitcoin.org/en/bitcoin-paper', text: 'Traduções (bitcoin.org)' },
] as const;

export interface Book {
  title: string;
  author: string;
  desc: string;
  href: string;
  linkText: string;
}

export interface BookCategory {
  id: string;
  title: string;
  books: readonly Book[];
}

export const BOOK_CATEGORIES: readonly BookCategory[] = [
  {
    id: 'economia',
    title: 'Economia e história',
    books: [
      { title: '21 Lessons', author: 'Gigi', desc: 'Filosofia e economia do Bitcoin em 21 lições curtas — o mergulho na toca do coelho, gratuito e direto.', href: 'https://21lessons.com/', linkText: '21lessons.com' },
      { title: 'The Little Bitcoin Book', author: 'Timi Ajiboye et al.', desc: 'Por que o dinheiro falha e como o Bitcoin surge como alternativa — visão macroeconômica acessível e gratuita (PDFs por idioma).', href: 'https://europeanbitcoiners.com/the-little-bitcoin-book/', linkText: 'europeanbitcoiners.com' },
      { title: 'Grokking Bitcoin', author: 'Kalle Rosenbaum', desc: 'Bitcoin explicado de baixo para cima com ilustrações — do protocolo à economia, gratuito no navegador.', href: 'https://rosenbaum.se/book/', linkText: 'rosenbaum.se' },
      { title: 'Bitcoin: A Work in Progress', author: 'Sjors Provoost', desc: 'O funcionamento interno do Bitcoin — do consenso à verificação, gratuito e em constante atualização.', href: 'https://bitcoin-resources.com/books/bitcoin-a-work-in-progress', linkText: 'bitcoin-resources.com' },
      { title: 'Mastering the Lightning Network', author: 'Antonopoulos, Osuntokun, Pickhardt', desc: 'O guia definitivo da segunda camada — canais, HTLCs, roteamento e a economia do Lightning, gratuito no GitHub.', href: 'https://github.com/lnbook/lnbook', linkText: 'github.com/lnbook' },
    ],
  },
  {
    id: 'tecnica',
    title: 'Técnica e programação',
    books: [
      { title: 'Mastering Bitcoin', author: 'Andreas M. Antonopoulos', desc: 'A bíblia técnica — transações, script, blocos, carteiras, mineração. Disponível gratuitamente.', href: 'https://github.com/bitcoinbook/bitcoinbook', linkText: 'github.com/bitcoinbook' },
      { title: 'Programming Bitcoin', author: 'Jimmy Song', desc: 'Aprenda implementando: transações, assinaturas, blocos e segwit do zero em Python.', href: 'https://github.com/jimmysong/programmingbitcoin', linkText: 'github.com/jimmysong' },
      { title: 'Inventing Bitcoin', author: 'Yan Pritzker', desc: 'O jeito mais rápido de entender o mecanismo do Bitcoin — leitura de poucas horas.', href: 'https://www.inventingbitcoin.com/', linkText: 'inventingbitcoin.com' },
      { title: 'Bitcoin Developer Docs', author: 'Bitcoin Core', desc: 'Documentação técnica oficial do protocolo — referência definitiva do desenvolvedor.', href: 'https://developer.bitcoin.org/', linkText: 'developer.bitcoin.org' },
    ],
  },
  {
    id: 'ordinals',
    title: 'Protocolo Ordinal',
    books: [
      { title: 'Ordinal Theory Handbook', author: 'Casey Rodarmor', desc: 'O manual oficial da teoria ordinal — satoshis numerados, inscrições e NFTs on-chain.', href: 'https://docs.ordinals.com/', linkText: 'docs.ordinals.com' },
      { title: 'Ordinals Explorer', author: 'Ordinals.com', desc: 'Explore inscrições, rare sats e o estado atual do protocolo Ordinal.', href: 'https://ordinals.com/', linkText: 'ordinals.com' },
    ],
  },
  {
    id: 'gratuitos',
    title: 'Recursos gratuitos',
    books: [
      { title: 'Learn Me A Bitcoin', author: 'Greg Walker', desc: 'O melhor site visual para entender o Bitcoin por dentro — gratuito e didático.', href: 'https://learnmeabitcoin.com/', linkText: 'learnmeabitcoin.com' },
      { title: 'Bitcoin.org — Recursos', author: 'Comunidade', desc: 'Curadoria oficial de guias, artigos e materiais para começar.', href: 'https://bitcoin.org/en/resources', linkText: 'bitcoin.org/en/resources' },
    ],
  },
];

export const SPONSOR = {
  name: 'x.barone.club',
  desc: 'Este espaço educacional é apoiado pelo nosso patrocinador. Visite e descubra o conteúdo exclusivo do Barone Club.',
  href: 'https://x.barone.club/',
  linkText: 'Ir para x.barone.club',
} as const;
