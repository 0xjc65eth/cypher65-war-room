// Frota FICTÍCIA para a demonstração 3D. Só entra em cena quando o usuário pede
// (?demo=1 ou "ver demonstração" com a conta vazia), sempre com o selo
// "DEMONSTRAÇÃO — dados fictícios", e nunca na mesma cena que máquinas reais.
// Nomes "demo-NN" e hosts .invalid (RFC 2606) deixam óbvio que nada aqui é real.
import type { AgentPresence, SceneDevice } from './layout';

export const DEMO_PREFIX = 'demo-';

const POOLS = [
  { provider_id: 'demo-solo', label: 'Pool fictício (solo)', kind: 'solo', chain: 'btc', host: 'solo.demo.invalid', has_stats_api: false },
  { provider_id: 'demo-pool', label: 'Pool fictício (compartilhado)', kind: 'pool', chain: 'btc', host: 'pool.demo.invalid', has_stats_api: false },
];

/** Gerador determinístico: a demonstração é a mesma a cada abertura. */
function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export function demoFleet(nowSec: number, count = 18): { devices: SceneDevice[]; agent: AgentPresence } {
  const r = rand(65);
  const devices: SceneDevice[] = Array.from({ length: count }, (_, i) => {
    const id = `${DEMO_PREFIX}${String(i + 1).padStart(2, '0')}`;
    const base: SceneDevice = {
      id,
      name: id,
      model: i % 3 === 0 ? 'Gamma 601 (fictício)' : 'Supra 401 (fictício)',
      status: 'ONLINE',
      issues: [],
      agent_managed: true,
      pool: POOLS[i % 4 === 0 ? 0 : 1],
      telemetry: {
        ts: nowSec - Math.round(5 + r() * 20),
        hashrate_hs: Math.round((0.55 + r() * 0.65) * 1e12),
        temperature: Math.round((50 + r() * 12) * 10) / 10,
        temp_vreg: Math.round((52 + r() * 14) * 10) / 10,
        power_watts: Math.round((12 + r() * 8) * 10) / 10,
        efficiency_jth: Math.round((14 + r() * 4) * 100) / 100,
        efficiency_calc: true,
        fan_rpm: Math.round(3600 + r() * 2000),
      },
    };
    if (i === 3 || i === 11) {
      return { ...base, issues: ['high_temperature'], telemetry: { ...base.telemetry, temperature: 71.4, fan_rpm: 6100 } };
    }
    if (i === 7) return { ...base, status: 'OFFLINE', telemetry: { ...base.telemetry, ts: nowSec - 3600, hashrate_hs: null, fan_rpm: null } };
    if (i === 15) return { ...base, status: 'OFFLINE', pool: null, telemetry: {} };
    return base;
  });
  return { devices, agent: { alive: true, last_seen: nowSec - 8 } };
}
