// Modelo do "Energy Advisor" (somente leitura). Origem no legado:
// templates/energy_advisor.html + static/energy-advisor.js. Fontes:
// /api/energy-advisor/devices e /api/energy-advisor/snapshot
// (routes/energy_advisor.py, services/energy_advisor.py). A comparação de
// cenários (POST evaluate) não é feita aqui: fica no painel atual.
import { formatAge, freshness } from '../../telemetry/freshness';
import { formatNumber, toFiniteNumber, toUnixSeconds } from '../../ui/format';
import type { EnergySnapshot } from './api';

/** Validade da amostra no backend (services/energy_advisor.py STALE_SECONDS). */
export const ENERGY_STALE_SEC = 900;

/** Mesmos textos do legado (static/energy-advisor.js, states). */
export const ENERGY_STATE_TEXT: Record<string, string> = {
  current: 'Evidência recente — cenário não é previsão',
  stale: 'Telemetria antiga — comparação bloqueada',
  offline: 'Sem conexão / dispositivo indisponível — comparação bloqueada',
  unknown: 'Sem medição válida de potência — comparação bloqueada',
  empty: 'Sem telemetria — comparação bloqueada',
};

export type EnergyTone = 'healthy' | 'warning' | 'critical' | 'neutral';

export interface EnergyModel {
  state: string;
  stateText: string;
  tone: EnergyTone;
  power: string | null;
  hashrate: string | null;
  temperature: string | null;
  observedAtSec: number | null;
  ageText: string;
  provenance: string;
  identity: string;
  identityComplete: boolean;
  capabilities: string[];
  solar: string;
}

export function utcText(ts: number): string {
  return new Date(ts * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC');
}

export function buildEnergy(data: EnergySnapshot, nowMs: number): EnergyModel {
  const tel = data.telemetry ?? {};
  const staleAfter = toFiniteNumber(tel.stale_after_s, 1) ?? ENERGY_STALE_SEC;
  const observedAtSec = toUnixSeconds(tel.observed_at);
  const fresh = freshness(observedAtSec, nowMs, staleAfter);
  let state = typeof tel.state === 'string' && tel.state in ENERGY_STATE_TEXT ? tel.state : 'unknown';
  // O backend avaliou na consulta; se a amostra venceu desde então, a tela não diz "recente".
  if (state === 'current' && fresh.state === 'stale') state = 'stale';
  const tone: EnergyTone = state === 'current' ? 'healthy' : state === 'offline' ? 'critical' : state === 'stale' ? 'warning' : 'neutral';
  const power = toFiniteNumber(tel.power_watts, 0);
  const hs = toFiniteNumber(tel.hashrate_hs, 0);
  const temp = toFiniteNumber(tel.temperature_c, -40, 150);
  const dev = data.device ?? { id: '' };
  const model = dev.model || '';
  const firmware = dev.firmware || '';
  const version = dev.firmware_version || '';
  return {
    state,
    stateText: ENERGY_STATE_TEXT[state],
    tone,
    power: power === null ? null : `${formatNumber(power, 1)} W`,
    hashrate: hs === null ? null : `${formatNumber(hs / 1e12, 3)} TH/s`,
    temperature: temp === null ? null : `${formatNumber(temp, 1)} °C`,
    observedAtSec,
    ageText: observedAtSec === null ? 'sem observação válida' : formatAge(fresh.ageSec),
    provenance:
      observedAtSec === null
        ? 'Sem observação válida. Nenhum valor foi presumido.'
        : `Fonte: axe_telemetry · ${utcText(observedAtSec)} · validade: ${staleAfter} s. Janela média desconhecida. Potência reportada pelo firmware, não medição de tomada; perdas de fonte e refrigeração não incluídas.`,
    identity: `Cadastro: ${model || 'modelo desconhecido'} · ${firmware || 'firmware desconhecido'} · versão ${version || 'desconhecida'}. Associação cadastral, não certificação física.`,
    identityComplete: Boolean(model && firmware && version),
    capabilities: Array.isArray(dev.capabilities) ? dev.capabilities.filter((c) => typeof c === 'string') : [],
    solar: data.solar?.state === 'not_configured' || !data.solar ? 'Não configurado' : 'Sem leitura solar validada',
  };
}
