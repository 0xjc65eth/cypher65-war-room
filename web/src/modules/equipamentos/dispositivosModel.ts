// Modelo de "Dispositivos SHA-256" (somente leitura). Origem no legado:
// templates/dashboard.html#axe-fleet-panel, renderAxeFleet e _renderAxeCard em
// static/src/49-axe-fleet.js. Fonte: /api/axe-fleet/health
// (axe_fleet/routes.py fleet_health). Cadastrar, remover, descobrir, reiniciar
// e gerar token do agente ficam no painel atual.
import type { DeviceHealth, FleetHealth } from '../../api/fleet';
import { ISSUE_LABELS } from '../../mission/model';
import { formatDifficulty, formatHashrate, formatNumber, groupDigits, toFiniteNumber, toUnixSeconds } from '../../ui/format';
import { isObj } from './common';

export type Tone = 'neutral' | 'healthy' | 'warning' | 'critical';
export type Group = 'online' | 'warning' | 'stale' | 'offline';

export const GROUP_LABEL: Record<Group, string> = {
  online: 'ONLINE',
  warning: 'ATENÇÃO',
  stale: 'TELEMETRIA ANTIGA',
  offline: 'OFFLINE',
};

export interface SummaryItem {
  key: string;
  label: string;
  value: string | null;
  unit?: string;
}

export interface DeviceField {
  label: string;
  value: string | null;
}

export interface DeviceCard {
  id: string;
  name: string;
  subtitle: string;
  group: Group;
  status: string;
  healthScore: number | null;
  healthTone: Tone;
  hashrate: string | null;
  fields: DeviceField[];
  issues: string[];
  advice: string[];
  agentManaged: boolean;
  telemetryAtSec: number | null;
}

export interface DispositivosModel {
  badge: string;
  tone: Tone;
  countText: string;
  countsKnown: boolean;
  summary: SummaryItem[];
  groups: { group: Group; devices: DeviceCard[] }[];
  emptyReason: string | null;
}

const count = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);

function num(v: unknown, digits: number, unit: string, min = -Infinity, max = Infinity): string | null {
  const n = toFiniteNumber(v, min, max);
  return n === null ? null : `${formatNumber(n, digits)} ${unit}`;
}

function hash(v: unknown): string | null {
  const f = formatHashrate(v);
  return f ? `${f.value} ${f.unit}` : null;
}

export function groupOf(status: unknown): Group {
  const s = String(status ?? '').toUpperCase();
  if (s === 'ONLINE' || s === 'HASHING') return 'online';
  if (s === 'WARNING') return 'warning';
  if (s === 'STALE') return 'stale';
  return 'offline';
}

/** Host da pool a partir de pool_url (mesma regra do legado), senão stratum_status. */
export function poolHost(tel: Record<string, unknown>): string | null {
  const raw = typeof tel.pool_url === 'string' ? tel.pool_url : '';
  if (raw) {
    const host = raw.replace(/^stratum\+tcp:\/\//, '').replace(/^[^@]+@/, '').split(':')[0];
    if (host) return host;
  }
  return typeof tel.stratum_status === 'string' && tel.stratum_status ? tel.stratum_status : null;
}

function deviceCard(d: DeviceHealth): DeviceCard {
  const raw = d as DeviceHealth & Record<string, unknown>;
  const tel = (isObj(raw.telemetry) ? raw.telemetry : {}) as Record<string, unknown>;
  const group = groupOf(raw.status);
  const hs = toFiniteNumber(raw.health_score, 0, 100);
  const issues = Array.isArray(raw.issues) ? raw.issues.map((i) => ISSUE_LABELS[String(i)]).filter((l): l is string => !!l) : [];
  const healthTone: Tone = hs === null ? 'neutral' : hs < 50 ? 'critical' : hs < 80 || issues.length ? 'warning' : 'healthy';
  const chip = tel.chip_temp ?? tel.temp_asic ?? tel.temperature;
  const vr = tel.vr_temp ?? tel.temp_vreg;
  const eff = toFiniteNumber(tel.efficiency_jth, 0);
  const best = formatDifficulty(tel.best_diff);
  const accepted = toFiniteNumber(tel.shares_accepted, 0);
  const ping = toFiniteNumber(raw.latency_ms, 0);
  const fan = toFiniteNumber(tel.fan_rpm, 0);
  const fields: DeviceField[] = [
    { label: 'Temp. chip', value: num(chip, 0, '°C', -40, 150) },
    { label: 'Temp. regulador', value: num(vr, 0, '°C', -40, 150) },
    { label: 'Potência', value: num(tel.power_watts, 0, 'W', 0) },
    { label: 'Eficiência', value: eff === null ? null : `${formatNumber(eff, 2)} J/TH${tel.efficiency_calc ? ' · calculada' : ''}` },
    { label: 'Melhor share', value: best ? `${best.value}${best.unit ? ` ${best.unit}` : ''}` : null },
    { label: 'Shares aceitas', value: accepted === null ? null : groupDigits(accepted) },
    { label: 'Erro de hardware', value: num(tel.hw_error_pct, 2, '%', 0) },
    { label: 'Frequência', value: num(tel.frequency_mhz, 0, 'MHz', Number.MIN_VALUE) },
    { label: 'Ventoinha', value: fan === null ? null : `${groupDigits(fan)} RPM` },
    { label: 'Pool', value: poolHost(tel) },
    { label: 'Ping', value: ping === null ? null : `${formatNumber(ping, 0)} ms` },
    { label: 'Tempo ligado', value: typeof tel.uptime_str === 'string' && tel.uptime_str && tel.uptime_str !== '—' ? tel.uptime_str : null },
  ];
  const name = (typeof raw.name === 'string' && raw.name) || (typeof raw.hostname === 'string' && raw.hostname) || raw.id;
  const model = [raw.manufacturer, raw.model].filter((v) => typeof v === 'string' && v).join(' ');
  const firmware = [raw.firmware, raw.firmware_version].filter((v) => typeof v === 'string' && v).join(' ');
  return {
    id: raw.id,
    name,
    subtitle: [model || 'modelo não informado', firmware].filter(Boolean).join(' · '),
    group,
    status: String(raw.status ?? 'OFFLINE').toUpperCase(),
    healthScore: hs,
    healthTone,
    hashrate: hash(tel.hashrate_hs),
    fields,
    issues,
    advice: Array.isArray(raw.advice) ? raw.advice.filter((a): a is string => typeof a === 'string' && !!a) : [],
    agentManaged: raw.agent_managed === true,
    telemetryAtSec: toUnixSeconds(tel.ts),
  };
}

export function buildDispositivos(data: FleetHealth | undefined): DispositivosModel {
  const stats = (isObj(data?.fleet_stats) ? data!.fleet_stats : {}) as Record<string, unknown>;
  const devices = Array.isArray(data?.device_health) ? data!.device_health!.filter((d) => isObj(d) && typeof d.id === 'string' && d.id) : [];
  const total = count(stats.total_devices);
  const online = count(stats.online);
  const warning = count(stats.warning);
  const offline = count(stats.offline);
  const countsKnown = [total, online, warning, offline].every((v) => v !== null);
  const attention = count(stats.attention) ?? warning;

  let badge: string;
  let tone: Tone;
  if (!countsKnown) [badge, tone] = ['DESCONHECIDO', 'neutral'];
  else if (total === 0) [badge, tone] = ['SEM EQUIPAMENTOS', 'neutral'];
  else if (offline === total) [badge, tone] = ['TODOS OFFLINE', 'critical'];
  else if ((attention ?? 0) > 0) [badge, tone] = [`${attention} EM ATENÇÃO`, 'warning'];
  else if (online === total) [badge, tone] = ['TODOS ONLINE', 'healthy'];
  else [badge, tone] = [`${online}/${total} ONLINE`, 'healthy'];

  const known = (v: number | null) => (countsKnown && v !== null ? String(v) : null);
  const avgTemp = toFiniteNumber(stats.avg_temperature_c, -40, 150);
  const power = toFiniteNumber(stats.total_power_w, 0);
  const eff = toFiniteNumber(stats.efficiency_jth, 0);
  const health = toFiniteNumber(stats.avg_health_score, 0, 100);
  const best = typeof stats.best_diff === 'string' && stats.best_diff ? formatDifficulty(stats.best_diff) : null;
  const hr = countsKnown ? formatHashrate(stats.total_hashrate_hs) : null;
  const summary: SummaryItem[] = [
    { key: 'hr', label: 'Hashrate', value: hr?.value ?? null, unit: hr?.unit },
    { key: 'online', label: 'Online', value: known(online) },
    { key: 'attention', label: 'Em atenção', value: known(attention) },
    { key: 'offline', label: 'Offline', value: known(offline) },
    { key: 'temp', label: 'Temp. média', value: avgTemp === null ? null : formatNumber(avgTemp, 1), unit: '°C' },
    { key: 'best', label: 'Melhor share', value: best?.value ?? null, unit: best?.unit || undefined },
    { key: 'power', label: 'Potência', value: power === null ? null : formatNumber(power, 0), unit: 'W' },
    { key: 'eff', label: 'Eficiência', value: eff === null ? null : formatNumber(eff, 1), unit: 'J/TH' },
    { key: 'health', label: 'Saúde', value: health === null ? null : String(Math.round(health)), unit: '/100' },
  ];

  const cards = devices.map(deviceCard);
  const order: Group[] = ['online', 'warning', 'stale', 'offline'];
  const groups = order
    .map((group) => ({
      group,
      devices: cards.filter((c) => c.group === group).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    }))
    .filter((g) => g.devices.length > 0);

  let emptyReason: string | null = null;
  if (!cards.length) {
    emptyReason = countsKnown
      ? 'Nenhum equipamento cadastrado nesta conta. Cadastre um Bitaxe/NerdAxe ou conecte o agente local pelo painel atual.'
      : 'A saúde da frota não trouxe contagens nem equipamentos: estado desconhecido, nenhum valor presumido.';
  }

  return {
    badge,
    tone,
    countText: total === null ? '— equipamentos' : `${total} equipamento${total === 1 ? '' : 's'}`,
    countsKnown,
    summary,
    groups,
    emptyReason,
  };
}
