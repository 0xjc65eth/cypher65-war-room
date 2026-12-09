import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../../api/types';
import { bestShare, buildExceptions, buildKpis, buildNetwork, buildRows, buildTicker, tempBand, type SummaryDevice } from './liveModel';

const NOW = 1_800_000_000;
const dev = (over: Partial<SummaryDevice>): SummaryDevice => ({ id: 'd', name: 'axe', status: 'ONLINE', ...over });

describe('buildRows / buildKpis', () => {
  const devices: SummaryDevice[] = [
    dev({ id: 'a', name: 'b-ok', _telemetry: { hashrate_hs: 1e12, temperature: 55, power_watts: 15, efficiency_jth: 15, shares_accepted: 90, shares_rejected: 10, best_diff: '4.5G' }, latency_ms: 10, _health: { score: 90, label: 'healthy' } }),
    dev({ id: 'b', name: 'a-off', status: 'OFFLINE', _telemetry: { hashrate_hs: 0, temperature: 99, power_watts: 500, best_diff: '9G' }, advice: ['sem resposta há 10 min'], _health: { score: 0, label: 'unknown' } }),
    dev({ id: 'c', name: 'c-warn', status: 'WARNING', _telemetry: { hashrate_hs: null, temperature: 75 } }),
  ];
  const rows = buildRows(devices, NOW);

  it('exceção primeiro, depois nome', () => {
    expect(rows.map((r) => r.name)).toEqual(['c-warn', 'a-off', 'b-ok']);
  });

  it('offline não entra em temperatura/potência; ausente fica null', () => {
    const k = Object.fromEntries(buildKpis(devices, rows).map((x) => [x.key, x]));
    expect(k.hr.value).toBe('1,00');
    expect(k.hr.unit).toBe('TH/s');
    expect([k.online.value, k.warning.value, k.offline.value]).toEqual(['1', '1', '1']);
    expect(k.temp.value).toBe('65,0');
    expect(k.power.value).toBe('0,02');
    expect(k.ping.value).toBe('10');
    const ok = rows.find((r) => r.id === 'a')!;
    expect(ok.rejectPct).toBe(10);
    expect(rows.find((r) => r.id === 'c')!.hashrate).toBeNull();
    expect(ok.health).toBe(90);
    expect(rows.find((r) => r.id === 'b')!.health).toBeNull();
  });

  it('frota vazia: contagens 0 reais, médias "—"', () => {
    const k = Object.fromEntries(buildKpis([], []).map((x) => [x.key, x.value]));
    expect(k.online).toBe('0');
    expect(k.hr).toBeNull();
    expect(k.temp).toBeNull();
  });

  it('exceções e melhor share', () => {
    expect(buildExceptions(rows).map((e) => e.reason)).toEqual(['degradado — conferir telemetria', 'sem resposta há 10 min']);
    expect(bestShare(rows)).toEqual({ value: '9.00 G', worker: 'a-off' });
  });

  it('faixas térmicas', () => {
    expect([tempBand(null), tempBand(60), tempBand(65), tempBand(75), tempBand(81)]).toEqual(['mute', 'ok', 'warn', 'hot', 'crit']);
  });
});

describe('buildNetwork / buildTicker', () => {
  it('intervalo é estimativa de modelo; sem proximity, motivo explícito', () => {
    const s = { ts: NOW, network: { height: 900000, difficulty: 1.2e14, hashrate: 8e20, stale: false }, btc_price: { usd: 1, stale: false }, pool: { workers: 4, lastBlockTime: 7200 } } as unknown as Snapshot;
    const cells = Object.fromEntries(buildNetwork(s).map((c) => [c.key, c]));
    expect(cells.height.value).toBe('#900000');
    expect(cells.interval.value).toBeNull();
    expect(cells.interval.detail).toContain('indisponível');
    expect(cells.plast.value).toBe('há 2 h');
    const withModel = { ...s, proximity: { live_calc: { expected_time_seconds: 86400 * 400, ticker: [{ ts: NOW - 5, share_diff_str: '1.2M', gap: 3.5 }, { ts: NOW, share_diff_str: '2M' }] } } } as unknown as Snapshot;
    const m = Object.fromEntries(buildNetwork(withModel).map((c) => [c.key, c]));
    expect(m.interval.value).toBe('1,1 anos');
    expect(m.interval.detail).toContain('não é contagem regressiva');
    expect(buildTicker(withModel)!.map((t) => t.diff)).toEqual(['2M', '1.2M']);
    expect(buildTicker(s)).toBeNull();
  });
});
