import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../../api/types';
import { buildComparacao } from './comparacaoModel';
import { buildFrota, chancePerSharePct, formatTinyPct, localFleet } from './frotaModel';
import { buildRaioX } from './raioXModel';

const NOW = 1_800_000_000;

function snap(over: Record<string, unknown> = {}): Snapshot {
  return {
    ts: NOW - 5,
    worker: { name: 'w1', hashrate: 1.25e12, bestDifficulty: '4.5G', lastSubmission: NOW - 20 },
    pool: { stale: false },
    network: { height: 900000, difficulty: 1.2e14, hashrate: 8e20, stale: false },
    btc_price: { usd: 95000, stale: false },
    all_workers: [
      { id: 'a', name: 'w1', hashrate: 1.25e12, bestDifficulty: '4.5G', lastSubmission: NOW - 20 },
      { id: 'b', name: 'w2', hashrate: 0 },
      { id: 'c', name: 'w3' },
    ],
    axe_fleet: [
      { device_id: 'd1', status: 'ONLINE', ts: NOW - 10 },
      { device_id: 'd2', status: 'OFFLINE', ts: NOW - 900 },
    ],
    ...over,
  } as unknown as Snapshot;
}

const reading = (m: ReturnType<typeof buildFrota>, key: string) => m.readings.find((r) => r.key === key)!;

describe('buildFrota', () => {
  it('no snapshot: every value null, never 0', () => {
    const m = buildFrota(undefined, false);
    expect(m.readings.every((r) => r.value === null)).toBe(true);
    expect(m.probability.value).toBeNull();
    expect(m.emptyReason).toBeNull();
    expect(buildFrota(undefined, true).emptyReason).toMatch(/Sem conexão/);
  });

  it('host-core values from the snapshot with units', () => {
    const m = buildFrota(snap(), false);
    expect(reading(m, 'worker-hr')).toMatchObject({ value: '1,25', unit: 'TH/s' });
    expect(reading(m, 'net-hr')).toMatchObject({ value: '800,0', unit: 'EH/s' });
    expect(reading(m, 'best')).toMatchObject({ value: '4.50', unit: 'G' });
    expect(reading(m, 'local')).toMatchObject({ value: '1/2', observedAtSec: NOW - 10 });
    // hashrate ausente (w3) não conta como online nem como 0.
    expect(reading(m, 'pool').value).toBe('1/3');
    expect(reading(m, 'alerts').value).toBeNull();
  });

  it('named tenant without worker: explicit scope note', () => {
    const m = buildFrota(snap({ worker: undefined, all_workers: undefined, tenant_scope: 't1' }), false);
    expect(m.scopeNote).toMatch(/fora do escopo/);
    expect(reading(m, 'worker-hr').value).toBeNull();
    expect(reading(m, 'pool').note).toMatch(/fora do escopo/);
  });

  it('pool stale flags worker readings, not network', () => {
    const m = buildFrota(snap({ pool: { stale: true } }), false);
    expect(reading(m, 'worker-hr').forceStale).toBe(true);
    expect(reading(m, 'height').forceStale).toBe(false);
  });

  it('chance per share: decimal ratio -> %, 0 means no basis', () => {
    expect(chancePerSharePct(0)).toBeNull();
    expect(chancePerSharePct(null)).toBeNull();
    expect(chancePerSharePct(1e-12)).toBeCloseTo(1e-10);
    expect(formatTinyPct(1.234e-10)).toBe('1,23 × 10^-10');
    const m = buildFrota(snap({ proximity: { chance_per_share_pct: 1e-12 } }), false);
    expect(m.probability.value).toBe('1,00 × 10^-10');
    expect(m.probability.note).toMatch(/estimativa estatística/);
    expect(m.probability.note).not.toMatch(/garant/i);
    expect(m.probability.note).toMatch(/base não informada/);
  });

  it('chance basis comes from chance_per_share_source; none -> no number', () => {
    const best = buildFrota(snap({ proximity: { chance_per_share_pct: 1e-12, chance_per_share_source: 'best' } }), false);
    expect(best.probability.note).toMatch(/melhor share histórica/);
    const avg = buildFrota(snap({ proximity: { chance_per_share_pct: 1e-12, chance_per_share_source: 'avg' } }), false);
    expect(avg.probability.note).toMatch(/dificuldade média/);
    const none = buildFrota(snap({ proximity: { chance_per_share_pct: 1e-12, chance_per_share_source: 'none' } }), false);
    expect(none.probability.value).toBeNull();
  });

  it('alerts_recent empty array is a real zero', () => {
    expect(reading(buildFrota(snap({ alerts_recent: [] }), false), 'alerts').value).toBe('0');
  });

  it('localFleet: absent array -> null; empty -> total 0', () => {
    expect(localFleet(snap({ axe_fleet: undefined }))).toBeNull();
    expect(localFleet(snap({ axe_fleet: [] }))).toEqual({ online: 0, total: 0, observedAtSec: null });
  });
});

describe('buildRaioX', () => {
  it('rows keep absent hashrate as null, sum only known values', () => {
    const m = buildRaioX(snap(), false);
    expect(m.rows.map((r) => r.state)).toEqual(['online', 'offline', 'nodata']);
    expect(m.rows[2].hashrate).toBeNull();
    expect(m.rows[0].best).toBe('4.50 G');
    expect(m.online).toBe(1);
    expect(m.totalHashrate).toBe('1,25 TH/s');
    expect(m.unknownHashrate).toBe(1);
  });

  it('empty list: reason, never a zero count', () => {
    const m = buildRaioX(snap({ all_workers: [] }), false);
    expect(m.rows).toEqual([]);
    expect(m.emptyReason).toMatch(/não listou workers/);
  });

  it('named tenant: out of scope text', () => {
    expect(buildRaioX(snap({ all_workers: undefined, tenant_scope: 't' }), false).emptyReason).toMatch(/fora do escopo/);
  });

  it('no snapshot and connection error', () => {
    expect(buildRaioX(undefined, true).emptyReason).toMatch(/Sem conexão/);
  });

  it('legacy field fallbacks and numeric uptime', () => {
    const m = buildRaioX(snap({ all_workers: [{ worker: 'x', hr: 2e9, temp: 55, eff: 18.25, uptimeSeconds: 7260 }] }), false);
    expect(m.rows[0]).toMatchObject({ name: 'x', hashrate: '2,00 GH/s', temperature: '55,0 °C', efficiency: '18,3 J/TH', uptime: '2 h 1 min' });
  });
});

describe('buildComparacao', () => {
  it('reported from worker; observed and deviation never computed', () => {
    const m = buildComparacao(snap(), false);
    expect(m.reported).toEqual({ value: '1,25', unit: 'TH/s' });
    expect(m.badge).toBe('NÃO COMPARÁVEL');
    expect(m.status).toBe('Janela equivalente indisponível');
    expect(Object.keys(m)).not.toContain('deviation');
  });

  it('no worker for named tenant', () => {
    const m = buildComparacao(snap({ worker: undefined, tenant_scope: 't' }), false);
    expect(m.reported).toBeNull();
    expect(m.reportedNote).toMatch(/fora do escopo/);
  });
});
