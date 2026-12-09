// Linhas do painel de detalhe 3D. Puro: ausente vira "—" (com "sem valor"), nunca 0.
// Mesma formatação numérica da tabela do 2D (toFixed), para os dois lados baterem.
import { formatAge } from '../telemetry/freshness';
import { formatHashrate, toFiniteNumber } from '../ui/format';
import { telemetryTs, vrTemp } from '../mission/model';
import { devicePool, type SceneDevice } from './layout';

export interface DetailRow {
  key: string;
  label: string;
  /** null = não medido: a tela mostra "—" + "sem valor". */
  value: string | null;
  unit?: string;
}

const num = (v: unknown, digits: number, min = -Infinity): string | null => {
  const n = toFiniteNumber(v, min);
  return n == null ? null : n.toFixed(digits);
};

export function detailRows(d: SceneDevice): DetailRow[] {
  const t = d.telemetry ?? {};
  const hr = formatHashrate(t.hashrate_hs);
  const asic = toFiniteNumber(t.temperature) ?? toFiniteNumber(t.temp_asic);
  const eff = num(t.efficiency_jth, 2, 0);
  const pool = devicePool(d);
  return [
    { key: 'hashrate', label: 'Hashrate', value: hr?.value ?? null, unit: hr?.unit },
    { key: 'asic', label: 'ASIC', value: asic == null ? null : asic.toFixed(1), unit: '°C' },
    { key: 'vreg', label: 'Regulador', value: num(vrTemp(d), 1), unit: '°C' },
    { key: 'power', label: 'Potência', value: num(t.power_watts, 1, 0), unit: 'W' },
    { key: 'eff', label: 'Eficiência', value: eff, unit: t.efficiency_calc ? 'J/TH · calc' : 'J/TH' },
    // Um 0 rpm medido é um ventilador parado de verdade e aparece como 0.
    { key: 'fan', label: 'Ventoinha', value: num(t.fan_rpm, 0, 0), unit: 'rpm' },
    { key: 'pool', label: 'Pool', value: pool?.label ?? null },
  ];
}

/** Idade da última leitura confiável; "nunca" se a máquina nunca reportou. */
export function readingAge(d: SceneDevice, nowMs: number): string {
  const ts = telemetryTs(d);
  return ts == null ? 'nunca' : formatAge(Math.max(0, nowMs / 1000 - ts));
}
