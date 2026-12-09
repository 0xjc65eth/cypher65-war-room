// Modelo da "Thermal Timeline" (somente leitura). Origem no legado:
// templates/thermal_timeline.html + static/thermal-timeline{,-core}.js.
// Fonte: /api/thermal-timeline (+ /devices), services/thermal_timeline.py.
// Nada é interpolado: null quebra a linha, lacunas (gap_before_seconds ou
// > 900 s) também. Zero medido é zero. PWM (%) e RPM são grandezas distintas.
import { formatAge, freshness } from '../../telemetry/freshness';
import { toFiniteNumber } from '../../ui/format';
import type { ThermalMarker, ThermalSample, ThermalTimeline } from './api';
import { utcText } from './energyModel';

export const THERMAL_STALE_SEC = 900;

type FieldKey = 'temperature_c' | 'hashrate_hs' | 'power_watts' | 'fan_rpm' | 'fan_speed' | 'voltage_mv' | 'frequency_mhz';

/** Mesmos rótulos e faixas do legado (thermal-timeline-core.js FIELDS). */
export const FIELDS: Record<FieldKey, { label: string; unit: string; min: number; max?: number }> = {
  temperature_c: { label: 'Temperatura', unit: '°C', min: -40, max: 150 },
  hashrate_hs: { label: 'Hashrate', unit: 'H/s', min: 0, max: 1e18 },
  power_watts: { label: 'Potência', unit: 'W', min: 0 },
  fan_rpm: { label: 'Ventilação medida', unit: 'RPM', min: 0, max: 100000 },
  fan_speed: { label: 'PWM observado', unit: '%', min: 0, max: 100 },
  voltage_mv: { label: 'Tensão observada', unit: 'mV', min: 0 },
  frequency_mhz: { label: 'Frequência observada', unit: 'MHz', min: 0 },
};

export const LANE_FIELDS = ['temperature_c', 'hashrate_hs', 'power_watts', 'fan_rpm'] as const;
export const LENS_FIELDS = ['temperature_c', 'hashrate_hs', 'power_watts', 'fan_rpm', 'fan_speed'] as const;

export const THERMAL_STATE_TEXT: Record<string, string> = {
  current: 'Histórico com observações recentes',
  stale: 'Última observação antiga — histórico, não capacidade atual',
  empty: 'Sem observações nesta janela',
  unknown: 'Sem observações válidas',
  offline: 'Dispositivo offline/pausado — somente histórico',
};

const MAINTENANCE_CONTEXT: Record<string, string> = {
  available: 'Manutenção vinculada por conta e MAC único no cadastro; não é atestado físico.',
  unlinked: 'Sem associação inequívoca entre os cadastros de frota e manutenção.',
  ambiguous: 'Associação ambígua: manutenção não vinculada.',
  legacy_unscoped: 'Há registros legados sem conta; eles não foram associados.',
};

const MAINTENANCE_TYPE: Record<string, string> = {
  cleaning: 'Limpeza registrada',
  firmware_update: 'Atualização de firmware registrada',
  hardware_check: 'Verificação de hardware registrada',
  repair: 'Reparo registrado',
  inspection: 'Inspeção registrada',
};

const NF = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

/** Valor com unidade, ou "—" fora da faixa/ausente. Zero medido -> "0 RPM". */
export function fieldValue(value: unknown, key: FieldKey): string {
  const f = FIELDS[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < f.min || (f.max !== undefined && value > f.max)) return '—';
  let v = value;
  let unit = f.unit;
  if (key === 'hashrate_hs' && v >= 1e12) [v, unit] = [v / 1e12, 'TH/s'];
  else if (key === 'hashrate_hs' && v >= 1e9) [v, unit] = [v / 1e9, 'GH/s'];
  return `${NF.format(v)} ${unit}`;
}

export interface LanePoint {
  ts: number;
  value: number;
}

/** Segmentos: null quebra; gap_before_seconds ou > 900 s também (legado timelineSegments). */
export function laneSegments(samples: ThermalSample[], key: FieldKey): LanePoint[][] {
  const groups: LanePoint[][] = [];
  let cur: LanePoint[] = [];
  for (const s of samples) {
    const v = s[key];
    const f = FIELDS[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < f.min || (f.max !== undefined && v > f.max)) {
      if (cur.length) groups.push(cur);
      cur = [];
      continue;
    }
    const last = cur[cur.length - 1];
    if (last && (s.ts - last.ts > THERMAL_STALE_SEC || (s.gap_before_seconds !== null && s.gap_before_seconds !== undefined))) {
      groups.push(cur);
      cur = [];
    }
    cur.push({ ts: s.ts, value: v });
  }
  if (cur.length) groups.push(cur);
  return groups;
}

export interface Lane {
  key: FieldKey;
  label: string;
  segments: LanePoint[][];
  range: string;
  points: number;
}

export interface ThermalModel {
  state: string;
  stateText: string;
  tone: 'healthy' | 'warning' | 'critical' | 'neutral';
  ageText: string;
  /** Recorte observado (primeira..última amostra); null sem amostras. */
  domain: [number, number] | null;
  /** Janela consultada inteira: [generated_at - horas, generated_at]. */
  fullDomain: [number, number] | null;
  domainText: string;
  fullDomainText: string;
  samples: ThermalSample[];
  gaps: [number, number][];
  lanes: Lane[];
  latest: { label: string; value: string }[];
  latestAt: string | null;
  config: string;
  coverage: string;
  maintenance: string;
  markers: { ts: number; text: string }[];
}

export interface Lens {
  at: string;
  values: { label: string; value: string }[];
  config: string;
}

/** Valores alinhados de uma amostra (lente de evidência do legado). */
export function lensOf(sample: ThermalSample): Lens {
  return {
    at: utcText(sample.ts),
    values: LENS_FIELDS.map((k) => ({ label: FIELDS[k].label, value: fieldValue(sample[k], k) })),
    config: `Configuração observada: ${fieldValue(sample.frequency_mhz, 'frequency_mhz')} · ${fieldValue(sample.voltage_mv, 'voltage_mv')}. Fonte: ${sample.source || 'axe_telemetry'}; janela média não informada.`,
  };
}

function markerText(m: ThermalMarker): string {
  if (m.kind === 'observed_configuration_change') {
    const changes = (Array.isArray(m.changes) ? m.changes : [])
      .filter((c) => c.field in FIELDS)
      .map((c) => `${FIELDS[c.field as FieldKey].label} ${fieldValue(c.before, c.field as FieldKey)} → ${fieldValue(c.after, c.field as FieldKey)}`);
    return `Mudança observada: ${changes.join('; ') || 'campo não reconhecido'}`;
  }
  return (m.type && MAINTENANCE_TYPE[m.type]) || 'Manutenção registrada';
}

export function buildThermal(data: ThermalTimeline, nowMs: number): ThermalModel {
  const samples = (Array.isArray(data.samples) ? data.samples : []).filter((s) => s && typeof s.ts === 'number');
  const staleAfter = toFiniteNumber(data.stale_after_s, 1) ?? THERMAL_STALE_SEC;
  const latestTs = toFiniteNumber(data.latest_sample_ts);
  const fresh = freshness(latestTs, nowMs, staleAfter);
  let state = typeof data.state === 'string' && data.state in THERMAL_STATE_TEXT ? data.state : 'unknown';
  if (state === 'current' && fresh.state === 'stale') state = 'stale';
  const tone = state === 'current' ? 'healthy' : state === 'offline' ? 'critical' : state === 'stale' ? 'warning' : 'neutral';

  // Recorte observado (primeira..última amostra), como o modo focado do legado.
  let domain: [number, number] | null = null;
  if (samples.length) {
    const first = samples[0].ts;
    const last = samples[samples.length - 1].ts;
    domain = first === last ? [first - 30, last + 30] : [first, last];
  }
  const gaps: [number, number][] = [];
  for (let i = 1; i < samples.length; i++) {
    if (samples[i].gap_before_seconds != null) gaps.push([samples[i - 1].ts, samples[i].ts]);
  }
  const lanes: Lane[] = LANE_FIELDS.map((key) => {
    const segments = laneSegments(samples, key);
    const values = segments.flat().map((p) => p.value);
    return {
      key,
      label: FIELDS[key].label,
      segments,
      points: values.length,
      range: values.length ? `${fieldValue(Math.min(...values), key)} → ${fieldValue(Math.max(...values), key)}` : 'Sem medição',
    };
  });
  const last = samples[samples.length - 1];
  const lens = last ? lensOf(last) : null;
  const gen = toFiniteNumber(data.generated_at);
  const cov = data.coverage ?? {};
  const n = (v: unknown) => toFiniteNumber(v, 0) ?? 0;
  const hours = toFiniteNumber(data.hours, 1);
  const fullDomain: [number, number] | null = gen !== null && hours !== null && samples.length ? [gen - hours * 3600, gen] : null;
  return {
    state,
    stateText: THERMAL_STATE_TEXT[state],
    tone,
    ageText: latestTs === null ? 'sem observação' : formatAge(fresh.ageSec),
    domain,
    domainText: domain
      ? `${utcText(domain[0])} → ${utcText(domain[1])} · recorte observado${hours ? `; janela consultada: ${hours} h` : ''}. Escala independente por faixa; áreas cinzas são lacunas de observação, não diagnóstico de falha.`
      : 'Nenhuma observação válida nesta janela; dados ausentes não equivalem a zero.',
    fullDomain,
    fullDomainText: fullDomain
      ? `${utcText(fullDomain[0])} → ${utcText(fullDomain[1])} · janela inteira consultada (${hours} h). Fora das observações não há cobertura comprovada; áreas cinzas são lacunas de observação, não diagnóstico de falha.`
      : '',
    samples,
    gaps,
    lanes,
    latest: lens ? lens.values : [],
    latestAt: lens ? lens.at : null,
    config: lens ? lens.config : 'Configuração observada: indisponível.',
    coverage: `${n(cov.returned)} observações · ${n(cov.gaps)} lacunas de observação · ${n(cov.skipped)} registros ignorados${
      cov.truncated ? ' · Limite atingido: este recorte não cobre necessariamente toda a janela.' : ''
    }${typeof data.generated_at === 'number' ? ` Consulta: ${utcText(data.generated_at)}.` : ''}`,
    maintenance:
      (MAINTENANCE_CONTEXT[data.maintenance_context ?? ''] ?? 'Vínculo de manutenção não verificado.') +
      (data.maintenance_truncated ? ' Limite: 200 manutenções mais recentes neste recorte.' : ''),
    markers: (Array.isArray(data.markers) ? data.markers : []).map((m) => ({ ts: m.ts, text: `${utcText(m.ts)} — ${markerText(m)}` })),
  };
}
