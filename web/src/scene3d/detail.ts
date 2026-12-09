// Linhas do painel de detalhe 3D. Puro: ausente vira "—" (com "sem valor"), nunca 0.
// Mesma formatação numérica da tabela do 2D (pt-BR), para os dois lados baterem.
import { formatAge, freshness } from '../telemetry/freshness';
import { formatHashrate, formatNumber, toFiniteNumber } from '../ui/format';
import { deviceState, telemetryTs, vrTemp } from '../mission/model';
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
  return n == null ? null : formatNumber(n, digits);
};

export function detailRows(d: SceneDevice): DetailRow[] {
  const s = deviceState(d);
  const t = d.telemetry ?? {};
  // OFFLINE / SEM DADOS: o backend manda hashrate_hs = 0 e o resto da amostra velha, que
  // não é medida ao vivo. Nada disso vira número na tela; só o último hashrate conhecido,
  // rotulado como tal.
  if (s === 'down' || s === 'nodata') {
    const last = formatHashrate((t as { last_known_hashrate_hs?: unknown }).last_known_hashrate_hs);
    const pool = devicePool(d);
    return [
      last
        ? { key: 'hashrate', label: 'Hashrate (último conhecido)', value: last.value, unit: last.unit }
        : { key: 'hashrate', label: 'Hashrate', value: null },
      { key: 'asic', label: 'ASIC', value: null, unit: '°C' },
      { key: 'vreg', label: 'Regulador', value: null, unit: '°C' },
      { key: 'power', label: 'Potência', value: null, unit: 'W' },
      { key: 'eff', label: 'Eficiência', value: null, unit: 'J/TH' },
      { key: 'fan', label: 'Ventoinha', value: null, unit: 'rpm' },
      { key: 'pool', label: 'Pool', value: pool?.label ?? null },
    ];
  }
  const hr = formatHashrate(t.hashrate_hs);
  const asic = toFiniteNumber(t.temperature) ?? toFiniteNumber(t.temp_asic);
  const eff = num(t.efficiency_jth, 2, 0);
  const pool = devicePool(d);
  return [
    { key: 'hashrate', label: 'Hashrate', value: hr?.value ?? null, unit: hr?.unit },
    { key: 'asic', label: 'ASIC', value: asic == null ? null : formatNumber(asic, 1), unit: '°C' },
    { key: 'vreg', label: 'Regulador', value: num(vrTemp(d), 1), unit: '°C' },
    { key: 'power', label: 'Potência', value: num(t.power_watts, 1, 0), unit: 'W' },
    { key: 'eff', label: 'Eficiência', value: eff, unit: t.efficiency_calc ? 'J/TH · calc' : 'J/TH' },
    // Um 0 rpm medido é um ventilador parado de verdade e aparece como 0.
    { key: 'fan', label: 'Ventoinha', value: num(t.fan_rpm, 0, 0), unit: 'rpm' },
    { key: 'pool', label: 'Pool', value: pool?.label ?? null },
  ];
}

/**
 * Idade da última leitura, pelo mesmo crivo do resto do v3: "nunca" sem ts;
 * ts anterior ao gênese ou no futuro (> 5 min) vira "idade desconhecida", nunca "agora".
 */
export function readingAge(d: SceneDevice, nowMs: number): string {
  const ts = telemetryTs(d);
  if (ts == null) return 'nunca';
  return formatAge(freshness(ts, nowMs).ageSec);
}
