// Mapa de navegação do v3: grupos → módulos → seções (spec §6).
// legacyAnchor = id do elemento no templates/dashboard.html atual (link "/#id")
// ou a rota de uma página separada (começa com "/").
export type GroupId = 'operacao' | 'analise' | 'gestao' | 'referencia';

export type Section = { id: string; label: string; legacyAnchor: string };

export type Module = { id: string; label: string; group: GroupId; sections: Section[] };

export const GROUP_LABELS: Record<GroupId, string> = {
  operacao: 'Operação',
  analise: 'Análise e mercado',
  gestao: 'Gestão',
  referencia: 'Referência',
};

export const GROUP_ORDER: GroupId[] = ['operacao', 'analise', 'gestao', 'referencia'];

const s = (id: string, label: string, legacyAnchor: string): Section => ({ id, label, legacyAnchor });

export const MODULES: Module[] = [
  {
    id: 'painel',
    label: 'Painel',
    group: 'operacao',
    sections: [
      s('console', 'Console da operação', 'operation-console'),
      s('estado', 'Estado da operação', 'operational-overview'),
      s('cotacoes', 'Cotações', 'operation-console'),
    ],
  },
  {
    id: 'carteira',
    label: 'Carteira',
    group: 'operacao',
    sections: [
      s('conta', 'Conta', 'account-panel'),
      s('identidade', 'Identidade da wallet', 'account-panel'),
      // O upgrade é um modal (#upgrade-modal) aberto por botão, sem âncora própria.
      s('upgrade-btc', 'Upgrade BTC', 'account-panel'),
    ],
  },
  {
    id: 'equipamentos',
    label: 'Equipamentos',
    group: 'operacao',
    sections: [
      s('frota', 'Frota', 'section-fleet'),
      s('telemetria', 'Telemetria', 'axe-fleet-panel'),
      s('raio-x', 'Raio-X', 'raio-x'),
      s('dispositivos', 'Dispositivos SHA-256', 'axe-fleet-panel'),
      s('agente-local', 'Agente local', 'remote-panel'),
      s('reportado-vs-pool', 'Reportado vs pool', 'hr-compare-panel'),
      s('energy-advisor', 'Energy Advisor', '/energy-advisor'),
      s('thermal-timeline', 'Thermal Timeline', '/thermal-timeline'),
    ],
  },
  {
    id: 'eventos',
    label: 'Eventos',
    group: 'operacao',
    sections: [
      s('live-mining', 'Live Mining', 'live-mining-panel'),
      s('graficos', 'Gráficos', 'chart-hashrate-panel'),
      s('shares', 'Atividade de shares', 'timeline-panel'),
      s('terminal', 'Terminal', 'terminal-panel'),
      s('logs', 'Logs', 'logs-panel'),
      s('event-stream', 'Event stream', 'terminal-events-panel'),
    ],
  },
  {
    id: 'analise',
    label: 'Análise',
    group: 'analise',
    sections: [
      s('worker', 'Worker principal', 'hero-worker'),
      s('diagnosticos', 'Diagnósticos', 'command-center-panel'),
      s('pool', 'Pool', 'pool-overview'),
      s('rede', 'Rede Bitcoin', 'network-panel'),
      s('halving', 'Halving', 'halving-panel'),
      s('taxas', 'Taxas', 'fees-panel'),
      s('cenarios', 'Cenários', 'profit-panel'),
      s('participacao', 'Participação na rede', 'gauge-panel'),
      s('marcos', 'Marcos', 'milestones-panel'),
      s('ranking', 'Ranking', 'leaderboard-panel'),
    ],
  },
  {
    id: 'modelos',
    label: 'Modelos',
    group: 'analise',
    sections: [
      s('modelo-de-bloco', 'Modelo de bloco', 'block-hunt-panel'),
      s('best-share', 'Best-share vs alvo', 'proximity-panel'),
      s('probabilidade', 'P(≥1) da sessão', 'chart-cumulative-p-panel'),
      s('distribuicao', 'Distribuição de dificuldade', 'chart-share-dist-panel'),
      s('evidencia', 'Evidência da sessão', 'session-evidence-panel'),
      s('solo', 'Solo & stats', 'solo-stats-panel'),
    ],
  },
  {
    id: 'hash-market',
    label: 'Hash Market',
    group: 'analise',
    sections: [s('mercado', 'Mercado SHA-256', 'market-panel'), s('matriz', 'Matriz de decisão', 'decision-matrix-panel')],
  },
  {
    id: 'alugueis',
    label: 'Aluguéis',
    group: 'analise',
    sections: [
      s('desempenho', 'Desempenho', 'rentals-panel'),
      s('evidencia', 'Evidência do pool de destino', 'rentals-evidence'),
    ],
  },
  {
    id: 'alertas',
    label: 'Alertas',
    group: 'gestao',
    sections: [s('alertas', 'Alertas', 'alerts-panel'), s('eventos', 'Eventos / shares', 'events-panel')],
  },
  {
    id: 'automacoes',
    label: 'Automações',
    group: 'gestao',
    sections: [
      s('assistente', 'Assistente', 'ai-operator-panel'),
      s('orientacoes', 'Orientações', 'ap-advisory-panel'),
      s('simulacao', 'Simulação (dry-run)', 'ap-dryrun-panel'),
    ],
  },
  {
    id: 'administracao',
    label: 'Administração',
    group: 'gestao',
    sections: [
      s('administracao', 'Administração', 'admin-panel'),
      s('analytics', 'Analytics', 'admin-analytics'),
      s('auditoria', 'Auditoria', 'admin-audit'),
    ],
  },
  {
    id: 'documentacao',
    label: 'Documentação',
    group: 'referencia',
    sections: [s('documentacao', 'Documentação', 'section-docs')],
  },
  {
    id: 'aprender',
    label: 'Aprender',
    group: 'referencia',
    sections: [s('aprender', 'Aprender', 'learning-panel')],
  },
  {
    id: 'suporte',
    label: 'Suporte',
    group: 'referencia',
    // O módulo legado abre o modal #support-panel; a âncora navegável é a seção de docs.
    sections: [s('suporte', 'Suporte', 'docs-support')],
  },
];

export function findSection(moduleId: string, sectionId?: string): { module: Module; section: Section } | null {
  const module = MODULES.find((m) => m.id === moduleId);
  if (!module) return null;
  const section = sectionId ? module.sections.find((x) => x.id === sectionId) : module.sections[0];
  return section ? { module, section } : null;
}

/** URL do painel atual para uma seção (relativa à raiz do site). */
export function legacyHref(section: Section): string {
  return section.legacyAnchor.startsWith('/') ? section.legacyAnchor : `/#${section.legacyAnchor}`;
}
