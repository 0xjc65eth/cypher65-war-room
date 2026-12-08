import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../../api/types';
import { derivePainel, sortWorkers, type PainelReading } from './derive';

const NOW_S = 1_800_000_000;

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    ts: NOW_S - 5,
    worker: { name: 'rig-a', hashrate: 1.2e12, bestDifficulty: '4.5G', lastSubmission: NOW_S - 30 },
    pool: { stale: false },
    all_workers: [
      { id: 'a', name: 'rig-a', hashrate: 1.2e12, lastSubmission: NOW_S - 30 },
      { id: 'b', name: 'rig-b', hashrate: 9.8e11, lastSubmission: NOW_S - 400 },
    ],
    network: { height: 900000, difficulty: 1.2e14, hashrate: null, stale: false },
    btc_price: { usd: 95000, stale: false },
    ...over,
  };
}

const byKey = (rs: PainelReading[], key: string) => {
  const r = rs.find((x) => x.key === key);
  if (!r) throw new Error(`reading ${key} missing`);
  return r;
};

describe('derivePainel — happy path', () => {
  const m = derivePainel(snap());
  it('quotes carry formatted values with units and the snapshot ts', () => {
    expect(byKey(m.cotacoes, 'btc')).toMatchObject({ value: '95\u202f000', unit: 'USD', observedAtSec: NOW_S - 5, forceStale: false });
    expect(byKey(m.cotacoes, 'height')).toMatchObject({ value: '900\u202f000', observedAtSec: NOW_S - 5, forceStale: false });
    expect(byKey(m.cotacoes, 'difficulty')).toMatchObject({ value: '120', unit: 'T', forceStale: false });
  });
  it('worker KPIs: hashrate, best share, observed workers, last share instant (age computed at render)', () => {
    expect(byKey(m.kpis, 'hashrate')).toMatchObject({ value: '1.20', unit: 'TH/s', observedAtSec: NOW_S - 5 });
    expect(byKey(m.kpis, 'best')).toMatchObject({ value: '4.50', unit: 'G' });
    expect(byKey(m.kpis, 'workers')).toMatchObject({ value: '2' });
    expect(byKey(m.kpis, 'lastShare')).toMatchObject({ valueAgeOfSec: NOW_S - 30, observedAtSec: NOW_S - 5 });
    for (const r of [...m.cotacoes, ...m.kpis]) expect(r.lastKnown).toBe(false);
  });
  it('one row per identified pool worker, each with its own last share', () => {
    expect(m.workers.map((w) => [w.name, w.hashrate?.value, w.lastShareAtSec])).toEqual([
      ['rig-a', '1.20', NOW_S - 30],
      ['rig-b', '980.0', NOW_S - 400],
    ]);
    expect(m.workers.every((w) => w.observedAtSec === NOW_S - 5 && !w.forceStale)).toBe(true);
    expect(m.workersEmptyReason).toBeNull();
    expect(m.workersSource).toBe('pool');
    expect(m.workersSourceNote).toBeNull();
  });
});

describe('derivePainel — Review Focus', () => {
  it('1a. named tenant (no worker, no all_workers): dashes and the scope reason, never 0', () => {
    const m = derivePainel(snap({ worker: undefined, all_workers: undefined, tenant_scope: 't1' }));
    for (const key of ['hashrate', 'best', 'workers', 'lastShare']) {
      const r = byKey(m.kpis, key);
      expect(r.value).toBeNull();
      expect(r.valueAgeOfSec ?? null).toBeNull();
      expect(r.note).toMatch(/escopo desta conta/);
    }
    expect(m.workers).toEqual([]);
    expect(m.workersEmptyReason).toMatch(/escopo desta conta/);
    // as cotações são públicas e continuam
    expect(byKey(m.cotacoes, 'btc').value).toBe('95\u202f000');
  });
  it('1b. empty all_workers: count is "—" with the reason, never 0', () => {
    const m = derivePainel(snap({ worker: null, all_workers: [] }));
    expect(byKey(m.kpis, 'workers').value).toBeNull();
    expect(byKey(m.kpis, 'workers').note).toMatch(/não listou workers/);
    expect(m.workers).toEqual([]);
    expect(m.workersEmptyReason).toMatch(/não listou workers/);
  });
  it('1c. empty all_workers during a worker fallback: says reserve, not a count', () => {
    const m = derivePainel(snap({ worker: { name: 'rig-a', hashrate: 1e12, _stale: true }, all_workers: [] }));
    expect(byKey(m.kpis, 'workers').value).toBeNull();
    expect(byKey(m.kpis, 'workers').note).toMatch(/reserva/);
    // legado: sem lista, a linha do worker selecionado aparece, marcada como reserva
    expect(m.workers).toHaveLength(1);
    expect(m.workers[0]).toMatchObject({ name: 'rig-a', forceStale: true });
    expect(m.workersSource).toBe('selected');
    expect(m.workersSourceNote).toMatch(/reserva/);
  });
  it('2. network.stale / pool.stale force stale even with a fresh snapshot ts', () => {
    const net = derivePainel(snap({ network: { height: 900000, difficulty: 1.2e14, hashrate: null, stale: true } }));
    expect(byKey(net.cotacoes, 'height').forceStale).toBe(true);
    expect(byKey(net.cotacoes, 'difficulty').forceStale).toBe(true);
    expect(byKey(net.cotacoes, 'btc').forceStale).toBe(false);
    expect(byKey(net.kpis, 'hashrate').forceStale).toBe(false);

    const pool = derivePainel(snap({ pool: { stale: true } }));
    for (const key of ['hashrate', 'best', 'workers', 'lastShare']) expect(byKey(pool.kpis, key).forceStale).toBe(true);
    expect(pool.workers.every((w) => w.forceStale)).toBe(true);
    expect(byKey(pool.cotacoes, 'height').forceStale).toBe(false);

    const priceCache = derivePainel(snap({ btc_price: { usd: 95000, stale: false, _stale: true } as Snapshot['btc_price'] }));
    expect(byKey(priceCache.cotacoes, 'btc').forceStale).toBe(true);

    const workerFallback = derivePainel(snap({ worker: { name: 'rig-a', hashrate: 1e12, _stale: true } }));
    expect(byKey(workerFallback.kpis, 'hashrate').forceStale).toBe(true);
  });
  it('3. connection error after success: values stay, every reading is marked last known', () => {
    const m = derivePainel(snap(), { connectionError: true });
    expect(byKey(m.kpis, 'hashrate').value).toBe('1.20');
    expect(byKey(m.cotacoes, 'btc').value).toBe('95\u202f000');
    for (const r of [...m.cotacoes, ...m.kpis]) expect(r.lastKnown).toBe(true);
    expect(m.workers.every((w) => w.lastKnown)).toBe(true);
  });
  it('5. 0, 1 and 200 rows; long names are kept whole', () => {
    expect(derivePainel(snap({ worker: null, all_workers: [] })).workers).toHaveLength(0);
    // legado: lista vazia com worker selecionado -> a linha dele, marcada como tal
    const sel = derivePainel(snap({ all_workers: [] }));
    expect(sel.workers.map((w) => w.id)).toEqual(['selected-worker']);
    expect(sel.workersSource).toBe('selected');
    expect(sel.workersSourceNote).toMatch(/não listou workers/);
    expect(derivePainel(snap({ all_workers: [{ name: 'só-um', hashrate: 1 }] })).workers).toHaveLength(1);
    const many = Array.from({ length: 200 }, (_, i) => ({ id: `w${i}`, name: `worker-${i}`, hashrate: i * 1e9 }));
    const m = derivePainel(snap({ all_workers: many }));
    expect(m.workers).toHaveLength(200);
    expect(byKey(m.kpis, 'workers').value).toBe('200');
    const long = 'x'.repeat(120);
    expect(derivePainel(snap({ all_workers: [{ name: long }] })).workers[0].name).toBe(long);
  });
});

describe('derivePainel — never invents', () => {
  it('without a snapshot every reading is empty and the table waits', () => {
    const m = derivePainel(undefined);
    for (const r of [...m.cotacoes, ...m.kpis]) {
      expect(r.value).toBeNull();
      expect(r.observedAtSec).toBeNull();
    }
    expect(m.workers).toEqual([]);
    expect(m.workersEmptyReason).toMatch(/primeiro snapshot/);
  });
  it('absent, zero or negative quotes are null, not 0', () => {
    const m = derivePainel(snap({ network: { height: null, difficulty: 0, hashrate: null, stale: false }, btc_price: { usd: -1, stale: false } }));
    for (const r of m.cotacoes) expect(r.value).toBeNull();
  });
  it('a worker without hashrate or last share keeps null cells; unnamed entries are skipped and counted', () => {
    const m = derivePainel(snap({ all_workers: [{ name: 'sem-dados' }, { hashrate: 5 }] }));
    expect(m.workers).toEqual([expect.objectContaining({ name: 'sem-dados', hashrate: null, hashrateHs: null, lastShareAtSec: null })]);
    expect(m.unnamedWorkers).toBe(1);
    expect(byKey(m.kpis, 'workers').value).toBe('2');
  });
  it('accepts ms timestamps and drops invalid last-share values', () => {
    const m = derivePainel(snap({ all_workers: [{ name: 'ms', lastSubmission: (NOW_S - 60) * 1000 }, { name: 'bad', lastSubmission: 'x' }] }));
    expect(m.workers.map((w) => w.lastShareAtSec)).toEqual([NOW_S - 60, null]);
  });
  it('an unparseable best share stays empty', () => {
    expect(byKey(derivePainel(snap({ worker: { name: 'a', bestDifficulty: 'n/a' } })).kpis, 'best').value).toBeNull();
  });
});

describe('sortWorkers', () => {
  const rows = derivePainel(
    snap({
      all_workers: [
        { name: 'b', hashrate: 2, lastSubmission: NOW_S - 10 },
        { name: 'a', hashrate: null, lastSubmission: NOW_S - 50 },
        { name: 'c', hashrate: 9 },
        { name: 'd', hashrate: 2, lastSubmission: NOW_S - 5 },
      ],
    }),
  ).workers;
  const names = (key: Parameters<typeof sortWorkers>[1], dir: Parameters<typeof sortWorkers>[2]) =>
    sortWorkers(rows, key, dir).map((r) => r.name).join('');
  it('sorts by each column in both directions, nulls always last, ties by name', () => {
    expect(names('hashrate', 'desc')).toBe('cbda');
    expect(names('hashrate', 'asc')).toBe('bdca');
    expect(names('name', 'asc')).toBe('abcd');
    expect(names('name', 'desc')).toBe('dcba');
    expect(names('lastShare', 'desc')).toBe('dbac');
    expect(names('lastShare', 'asc')).toBe('abdc');
  });
  it('does not mutate its input', () => {
    const before = rows.map((r) => r.name).join('');
    sortWorkers(rows, 'name', 'desc');
    expect(rows.map((r) => r.name).join('')).toBe(before);
  });
});
