// Modelo de "Estado da operação" (somente leitura). Origem no legado:
// templates/dashboard.html#operational-overview e buildOperationalOverviewModel /
// renderOperationalOverview em static/src/39b-dashboard.js (Issue 367).
// Fontes: /api/snapshot (ts, fontes marcadas como reserva, profitability,
// command_center, operations_overview) e /api/axe-fleet/health (fleet_stats,
// device_health). Ausente -> null com motivo; zero só quando a fonte prova.
import type { FleetHealth } from '../../api/fleet';
import type { Snapshot } from '../../api/types';
import { freshness, STALE_AFTER_SEC } from '../../telemetry/freshness';
import { formatHashrate, formatNumber, toFiniteNumber } from '../../ui/format';

export type Tone = 'neutral' | 'healthy' | 'warning' | 'critical';
export type EvidenceStatus = 'observed' | 'partial' | 'stale' | 'missing';

/** Por que a frota não pôde ser lida. 'auth' = 401/403 (sem login ou sem papel). */
export type FleetFailure = 'auth' | 'error' | null;

export interface EstadoCard {
  key: string;
  label: string;
  value: string | null;
  unit?: string;
  detail: string;
}

export interface EstadoAction {
  title: string;
  /** Rota v3 de diagnóstico (só navegação; nenhum comando é executado). */
  href: string | null;
}

export interface EvidenceSignal {
  name: string;
  value: string;
  provenance: string;
}

export interface EvidenceDomain {
  id: string;
  label: string;
  status: EvidenceStatus;
  signals: EvidenceSignal[];
  missing: string[];
}

export interface EstadoModel {
  loading: boolean;
  overall: string;
  tone: Tone;
  cards: EstadoCard[];
  action: EstadoAction;
  stateText: string;
  fleetFailure: FleetFailure;
  evidence: { coverage: string; domains: EvidenceDomain[]; limits: string[] } | null;
}

/** Diagnóstico de cada alvo do legado, já na v3. */
export const ACTION_HREF: Record<string, string> = {
  fleet: '/v3/equipamentos/telemetria',
  network: '/v3/analise/rede',
  pool: '/v3/analise/pool',
  profit: '/v3/analise/cenarios',
};

const EXPECTED_DOMAINS = ['mining', 'fleet', 'pool', 'data', 'economics'] as const;
const DOMAIN_LABEL: Record<string, string> = {
  mining: 'Mineração',
  fleet: 'Frota',
  pool: 'Pool',
  data: 'Dados',
  economics: 'Economia',
};
const STATUS_TEXT: Record<EvidenceStatus, string> = {
  observed: 'observado',
  partial: 'parcial',
  stale: 'desatualizado',
  missing: 'ausente',
};
export { STATUS_TEXT as EVIDENCE_STATUS_TEXT };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const flagged = (v: unknown) => isObj(v) && (v.stale === true || v._stale === true);

function ageText(sec: number | null): string {
  if (sec == null) return 'idade desconhecida';
  if (sec < 60) return `${Math.floor(sec)} s`;
  if (sec < 3600) return `${Math.floor(sec / 60)} min`;
  return `${Math.floor(sec / 3600)} h`;
}

/** Fontes do snapshot marcadas como reserva/cache (mesmos rótulos do legado). */
function staleSnapshotSources(snap: Snapshot): string[] {
  const out: string[] = [];
  if (flagged(snap.network)) out.push('rede');
  if (flagged(snap.btc_price)) out.push('preço BTC');
  if (flagged(snap.pool)) out.push('pool');
  if (flagged(snap.worker)) out.push('worker');
  return out;
}

function evidenceValue(value: unknown, unit: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  let shown: string;
  if (typeof value === 'object') shown = JSON.stringify(value);
  else {
    const n = toFiniteNumber(value);
    shown = n == null ? String(value) : Math.abs(n) >= 1000 ? formatNumber(n, 2) : String(n).replace('.', ',');
  }
  return unit ? `${shown} ${String(unit)}` : shown;
}

function buildEvidence(raw: unknown): EstadoModel['evidence'] {
  if (!isObj(raw) || !Array.isArray(raw.domains)) return null;
  const byId: Record<string, Record<string, unknown>> = {};
  for (const d of raw.domains) if (isObj(d) && typeof d.id === 'string') byId[d.id] = d;
  const domains: EvidenceDomain[] = EXPECTED_DOMAINS.map((id) => {
    const d = byId[id];
    const st = d && typeof d.status === 'string' && d.status in STATUS_TEXT ? (d.status as EvidenceStatus) : 'missing';
    const source = d && typeof d.source === 'string' ? d.source : 'fonte indisponível';
    const signals = d && Array.isArray(d.signals) ? d.signals.filter(isObj) : [];
    return {
      id,
      label: DOMAIN_LABEL[id],
      status: st,
      signals: signals.map((s) => ({
        name: String(s.name ?? 'sinal').replace(/_/g, ' '),
        value: evidenceValue(s.value, s.unit),
        provenance: `${typeof s.source === 'string' ? s.source : source} · ${ageText(toFiniteNumber(s.age_seconds, 0))} · ${
          typeof s.window === 'string' ? s.window : 'janela indisponível'
        }`,
      })),
      missing: d && Array.isArray(d.missing_signals) ? d.missing_signals.map((m) => String(m).replace(/_/g, ' ')) : [],
    };
  });
  const complete = domains.filter((d) => d.status === 'observed').length;
  const overallStatus = typeof raw.status === 'string' && raw.status in STATUS_TEXT ? (raw.status as EvidenceStatus) : 'missing';
  const limits: string[] = [];
  const cc = raw.change_comparison;
  if (Array.isArray(cc) && cc.length) limits.push(cc.join('; '));
  else limits.push(isObj(cc) && typeof cc.reason === 'string' ? cc.reason : 'Variação no tempo não estabelecida');
  const anomalies = Array.isArray(raw.anomalies) ? raw.anomalies.filter(isObj) : [];
  limits.push(
    anomalies.length
      ? anomalies.map((a) => `${toFiniteNumber(a.count) ?? 1} equipamento(s) em ${String(a.status ?? 'observado')}`).join(' · ')
      : 'Nenhuma anomalia afirmada',
  );
  limits.push(
    Array.isArray(raw.explanations) && raw.explanations.length
      ? `${raw.explanations.length} explicação(ões) com evidência`
      : 'Nenhuma causa inferida',
  );
  limits.push(raw.economic_impact_status === 'established' ? 'Impacto econômico com evidência' : 'Impacto econômico não estabelecido');
  return {
    coverage: `${complete}/${EXPECTED_DOMAINS.length} domínios totalmente observados · ${STATUS_TEXT[overallStatus]}`,
    domains,
    limits,
  };
}

export function buildEstado(
  snap: Snapshot | undefined,
  fleetData: FleetHealth | undefined,
  fleetFailure: FleetFailure,
  nowSec: number,
): EstadoModel {
  const data = (snap ?? {}) as Snapshot & Record<string, unknown>;
  const stats = fleetData?.fleet_stats as (Record<string, unknown> | undefined);
  const devices = Array.isArray(fleetData?.device_health) ? fleetData!.device_health! : [];

  const snapFresh = freshness(snap ? snap.ts : null, nowSec * 1000);
  const fleetAges = devices
    .map((d) => toFiniteNumber((d.telemetry as Record<string, unknown> | null | undefined)?.age_seconds, 0))
    .filter((v): v is number => v != null);
  const fleetAge = fleetAges.length ? Math.max(...fleetAges) : null;
  const fleetTelemetryStale = fleetAge != null && fleetAge > STALE_AFTER_SEC;
  const staleSources = snap ? staleSnapshotSources(snap) : [];
  if (snapFresh.state === 'stale' && staleSources.length === 0) staleSources.push('snapshot');
  if (fleetTelemetryStale) staleSources.push('telemetria da frota');
  const dataAge = snapFresh.ageSec == null ? null : fleetAge == null ? snapFresh.ageSec : Math.max(snapFresh.ageSec, fleetAge);
  const dataStale = staleSources.length > 0;

  const profit = isObj(data.profitability) ? data.profitability : {};
  const rawCost = toFiniteNumber(profit.cost_per_day_usd, 0);
  const hasCost = profit.cost_model_configured === true && rawCost != null;

  const freshnessCard: EstadoCard = {
    key: 'freshness',
    label: 'Frescor dos dados',
    value: dataStale ? 'DESATUALIZADO' : dataAge == null ? 'SEM DADOS' : 'AO VIVO',
    detail:
      (dataAge == null ? '' : `há ${ageText(dataAge)} · `) +
      (staleSources.length ? staleSources.join(', ') : dataAge == null ? 'snapshot sem horário' : 'snapshot e telemetria da frota'),
  };
  const costCard: EstadoCard = {
    key: 'cost',
    label: 'Custo operacional',
    value: hasCost ? `US$ ${formatNumber(rawCost!, 2)}` : null,
    unit: hasCost ? '/dia' : undefined,
    detail: hasCost ? String(profit.cost_label || 'modelo de custo configurado') : 'modelo de custo não configurado',
  };
  const evidence = buildEvidence(data.operations_overview);

  const base = (over: Partial<EstadoModel>, cards: EstadoCard[]): EstadoModel => ({
    loading: false,
    overall: 'CARREGANDO',
    tone: 'neutral',
    action: { title: 'AGUARDAR DADOS', href: null },
    stateText: 'Carregando dados operacionais reais…',
    fleetFailure,
    evidence,
    cards,
    ...over,
  });
  const card = (key: string, label: string, value: string | null, detail: string, unit?: string): EstadoCard => ({
    key,
    label,
    value,
    detail,
    unit,
  });

  if (fleetFailure) {
    const auth = fleetFailure === 'auth';
    return base(
      {
        overall: auth ? 'SEM AUTORIZAÇÃO' : 'INDISPONÍVEL',
        tone: auth ? 'neutral' : 'critical',
        action: auth
          ? { title: 'ENTRAR NO PAINEL', href: '/' }
          : { title: 'ABRIR DIAGNÓSTICO DA FROTA', href: ACTION_HREF.fleet },
        stateText: auth
          ? 'A saúde da frota exige login: entre no painel com sua conta para ver os equipamentos desta conta.'
          : 'A saúde da frota não pôde ser lida. As métricas do snapshot podem estar atuais.',
      },
      [
        card('health', 'Saúde da operação', null, auth ? 'exige login' : 'endpoint de saúde da frota indisponível'),
        card('attention', 'ASICs em atenção', null, auth ? 'exige login' : 'não é possível verificar o estado dos ASICs'),
        card('lost', 'Hashrate perdido', null, 'base indisponível'),
        costCard,
        { ...freshnessCard, value: 'PARCIAL', detail: 'telemetria da frota indisponível' },
      ],
    );
  }
  if (!stats) {
    return base({ loading: true }, [
      card('health', 'Saúde da operação', null, 'lendo telemetria da frota…'),
      card('attention', 'ASICs em atenção', null, 'aguardando equipamentos…'),
      card('lost', 'Hashrate perdido', null, 'base de 1 h ou último valor conhecido'),
      costCard,
      freshnessCard,
    ]);
  }

  const n = (v: unknown) => Math.max(0, toFiniteNumber(v) ?? 0);
  const total = n(stats.total_devices);
  const offline = n(stats.offline);
  const warning = n(stats.warning);
  const online = n(stats.online);
  const attention = offline + warning;
  const healthScore = toFiniteNumber(stats.avg_health_score);
  const baseline = n(stats.hashrate_loss_baseline_devices);
  const lostRaw = toFiniteNumber(stats.hashrate_lost_hs, 0);
  const lost = baseline > 0 && lostRaw != null ? formatHashrate(lostRaw) : null;
  const lostCard = card(
    'lost',
    'Hashrate perdido',
    lost?.value ?? null,
    baseline > 0 ? `base disponível para ${baseline} ASIC${baseline === 1 ? '' : 's'}` : 'base indisponível',
    lost?.unit,
  );

  if (total === 0) {
    return base(
      {
        overall: dataStale ? 'DADOS DESATUALIZADOS' : 'SEM FROTA',
        tone: dataStale ? 'warning' : 'neutral',
        action: { title: 'CADASTRAR OU DESCOBRIR ASIC', href: ACTION_HREF.fleet },
        stateText: 'Nenhum ASIC cadastrado: saúde da frota e hashrate perdido não podem ser calculados.',
      },
      [
        card('health', 'Saúde da operação', 'SEM FROTA', 'nenhum ASIC cadastrado'),
        card('attention', 'ASICs em atenção', null, '0 equipamentos cadastrados'),
        lostCard,
        costCard,
        freshnessCard,
      ],
    );
  }

  let overall: string;
  let tone: Tone;
  let health: string;
  if (offline > 0 || (healthScore != null && healthScore < 30)) [overall, tone, health] = ['CRÍTICO', 'critical', 'CRÍTICO'];
  else if (warning > 0 || (healthScore != null && healthScore < 60)) [overall, tone, health] = ['ATENÇÃO', 'warning', 'DEGRADADO'];
  else [overall, tone, health] = ['SAUDÁVEL', 'healthy', 'SAUDÁVEL'];
  if (dataStale) {
    overall = 'DADOS DESATUALIZADOS';
    if (tone === 'healthy') tone = 'warning';
  }
  let stateText =
    attention > 0
      ? `${attention} exceç${attention === 1 ? 'ão' : 'ões'} de ASIC exigem diagnóstico do operador.`
      : dataStale
        ? 'Uma ou mais fontes estão desatualizadas: confira os dados antes de decidir.'
        : 'Telemetria da frota carregada e atual.';

  // Exceção primeiro. Só navega para um diagnóstico da v3: nunca envia comando.
  let action: EstadoAction | null = null;
  if (dataStale) {
    action = fleetTelemetryStale
      ? { title: 'VERIFICAR TELEMETRIA DESATUALIZADA DA FROTA', href: ACTION_HREF.fleet }
      : {
          title: 'VERIFICAR FONTES DESATUALIZADAS',
          href: staleSources.includes('rede') || staleSources.includes('preço BTC') ? ACTION_HREF.network : ACTION_HREF.pool,
        };
  } else if (attention > 0) {
    action = { title: `INSPECIONAR ${attention} EXCEÇ${attention === 1 ? 'ÃO' : 'ÕES'} DE ASIC`, href: ACTION_HREF.fleet };
  }
  if (!action && !hasCost) action = { title: 'CONFIGURAR CUSTO OPERACIONAL', href: ACTION_HREF.profit };
  if (!action) {
    action = { title: 'NENHUMA AÇÃO NECESSÁRIA', href: null };
    stateText = dataStale
      ? 'A operação parece estável, mas uma ou mais fontes estão desatualizadas.'
      : 'Operação saudável e atual: nenhuma ação do operador é necessária.';
  }

  return base({ overall, tone, action, stateText }, [
    card('health', 'Saúde da operação', health, `${online}/${total} alcançáveis · saúde ${healthScore == null ? 'indisponível' : `${Math.round(healthScore)}/100`}`),
    card('attention', 'ASICs em atenção', String(attention), `${warning} em atenção · ${offline} offline`),
    lostCard,
    costCard,
    freshnessCard,
  ]);
}
