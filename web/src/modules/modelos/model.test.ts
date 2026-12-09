import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import type { Snapshot } from '../../api/types';
import {
  assumptionsOf,
  buildBestShare,
  buildBlockModel,
  buildCum,
  buildDist,
  buildSessionEvidence,
  buildSolo,
  chartFailure,
  durationText,
  parseDifficulty,
  pctText,
  simulateDifficultyShift,
  snapshotGate,
} from './model';

const NOW = 1_800_000_000;

function snap(over: Record<string, unknown> = {}): Snapshot {
  return {
    ts: NOW - 5,
    network: { height: 900000, difficulty: 1.2e14, hashrate: 8e20, stale: false },
    btc_price: { usd: 95000, stale: false },
    worker: { name: 'w1', hashrate: 1.25e12, bestDifficulty: '4.5G' },
    ...over,
  } as unknown as Snapshot;
}

const card = (cards: { key: string; value: string | null; detail: string }[], key: string) => cards.find((c) => c.key === key)!;

describe('formatters', () => {
  it('parseDifficulty reads pool strings and rejects junk', () => {
    expect(parseDifficulty('4.5G')).toBe(4.5e9);
    expect(parseDifficulty(1e3)).toBe(1000);
    expect(parseDifficulty('abc')).toBeNull();
    expect(parseDifficulty(0)).toBeNull();
  });

  it('pctText: pt-BR, scientific for tiny values, null stays null', () => {
    expect(pctText(0.5)).toBe('50,0000 %');
    expect(pctText(3.75e-5)).toBe('3,75e−3 %');
    expect(pctText(null)).toBeNull();
    expect(pctText(-1)).toBeNull();
  });

  it('durationText never invents a duration', () => {
    expect(durationText(null)).toBeNull();
    expect(durationText(0)).toBeNull();
    expect(durationText(2 * 86400)).toBe('2,0 dias');
    expect(durationText(400 * 365 * 86400)).toBe('400 anos');
  });
});

describe('snapshotGate', () => {
  it('loading, auth and error each have their own state', () => {
    expect(snapshotGate(undefined, undefined, 'proximity').kind).toBe('loading');
    expect(snapshotGate(undefined, new ApiError(401), 'proximity').kind).toBe('auth');
    expect(snapshotGate(undefined, new ApiError(403), 'proximity').kind).toBe('auth');
    expect(snapshotGate(undefined, new ApiError(500), 'proximity').kind).toBe('error');
  });

  it('named tenant without operator keys -> tenant state, not "loading" or zeros', () => {
    const g = snapshotGate(snap({ tenant_scope: 'acme', data_scope: 'global_public+tenant_fleet' }), undefined, 'proximity');
    expect(g.kind).toBe('tenant');
    expect(g.text).toMatch(/operador/);
  });

  it('operator snapshot -> ok', () => {
    expect(snapshotGate(snap({ proximity: {} }), undefined, 'proximity').kind).toBe('ok');
  });
});

describe('buildBlockModel', () => {
  it('backend zeros (chance_per_share_pct 0.0, no shares) become null, never 0 %', () => {
    const m = buildBlockModel(snap({ proximity: { chance_per_share_pct: 0.0, worker_hashrate_ths: 0.0 }, block_hunt: {} }));
    expect(card(m.cards, 'pblock').value).toBeNull();
    expect(card(m.cards, 'interval').value).toBeNull();
    expect(card(m.cards, 'cum').value).toBeNull();
    expect(card(m.cards, 'interval').detail).toMatch(/não é prazo/);
  });

  it('computes the ratio from the pool string and derives P(≥1) from session shares', () => {
    const m = buildBlockModel(
      snap({
        proximity: { chance_per_share_pct: 1e-6, live_calc: { session_totals: { shares_so_far: 1000 } } },
        block_hunt: { expected_time_seconds: 86400 * 365 },
      }),
    );
    expect(m.base.bestDiff).toBe(4.5e9);
    expect(card(m.cards, 'ratio').value).toBe('3,75e−3 %');
    expect(card(m.cards, 'pblock').value).toBe('1,00e−4 %');
    expect(m.base.cumulativeP).toBeCloseTo(1 - Math.pow(1 - 1e-6, 1000), 12);
    expect(card(m.cards, 'interval').detail).toContain('blocos/ano na média do modelo');
  });

  it('insufficient_data shows the missing inputs as the reason', () => {
    const m = buildBlockModel(snap({ proximity: { insufficient_data: true, missing_inputs: ['worker_hashrate'] }, block_hunt: {} }));
    expect(m.insufficient).toContain('worker_hashrate');
  });
});

describe('simulateDifficultyShift', () => {
  it('scales difficulty and interval linearly, probability inversely', () => {
    const base = { netDiff: 100, bestDiff: null, pBlock: 0.01, expectedTime: 1000, cumulativeP: null, shares: null };
    const s = simulateDifficultyShift(base, 100);
    expect(s.netDiff).toBe(200);
    expect(s.pBlock).toBeCloseTo(0.005);
    expect(s.expectedTime).toBe(2000);
  });

  it('without base difficulty everything stays null', () => {
    const s = simulateDifficultyShift({ netDiff: null, bestDiff: null, pBlock: null, expectedTime: null, cumulativeP: null, shares: null }, 50);
    expect(s.netDiff).toBeNull();
    expect(s.pBlock).toBeNull();
  });
});

describe('assumptions', () => {
  it('translates backend assumptions and shows hashrate, difficulty and window', () => {
    const a = assumptionsOf(snap({ proximity: { model_context: { assumptions: ['constant hashrate', 'independent hashes'] } } }));
    expect(a.list).toEqual(['hashrate constante na janela', 'hashes independentes']);
    expect(a.hashrate).toBe('1,25 TH/s');
    expect(a.difficulty).toBe('120 T');
    expect(a.window).toMatch(/sessão/);
  });

  it('missing worker -> null hashrate, defaults for the list', () => {
    const a = assumptionsOf(snap({ worker: undefined }));
    expect(a.hashrate).toBeNull();
    expect(a.list.length).toBe(3);
  });
});

describe('best-share, evidence, solo', () => {
  it('best-share maps trend and ladder; no English labels leak', () => {
    const m = buildBestShare(
      snap({ proximity: { pct_of_network_cur: 0.00375, trend_1h_pct: 5.2, trend_label: 'rising', milestones_achieved: [0.001], next_milestone_pct: 0.01, distance_factor: 26666.7 } }),
    );
    expect(card(m.cards, 'trend').value).toBe('+5,2 %');
    expect(card(m.cards, 'trend').detail).toContain('subindo');
    expect(card(m.cards, 'distance').value).toBe('26.667×');
    expect(m.ladder.next).toBe('0,01 %');
    expect(card(m.latest, 'diff').value).toBeNull();
  });

  it('session evidence keeps missing gaps as null with a reason', () => {
    const m = buildSessionEvidence(snap({ proximity: { session_evidence: { evidence_state: 'NO DATA', sample_count: 0, data_gaps: null } } }));
    expect(m.state).toBe('SEM DADOS');
    expect(card(m.cards, 'gaps').value).toBeNull();
    expect(card(m.cards, 'gaps').detail).toMatch(/não medido/);
    expect(card(m.cards, 'sample').value).toBe('0');
  });

  it('solo: worker_hashrate_ths 0.0 is unknown, not 0 H/s', () => {
    const m = buildSolo(snap({ proximity: { worker_hashrate_ths: 0.0, blocks_per_year: 0 } }));
    expect(card(m.cards, 'hr').value).toBeNull();
    expect(card(m.cards, 'year').value).toBeNull();
    expect(m.status).toBe('SEM DADOS');
  });
});

describe('/api/chart-data', () => {
  it('failures: 401 auth, 403 operator-scoped, other error', () => {
    expect(chartFailure(new ApiError(401))).toBe('auth');
    expect(chartFailure(new ApiError(403))).toBe('operator');
    expect(chartFailure(new ApiError(500))).toBe('error');
    expect(chartFailure(null)).toBeNull();
  });

  it('cum_p: ms labels -> s, last value as % text', () => {
    const m = buildCum({ labels: [1_800_000_000_000, 1_800_000_060_000], datasets: [{ data: [0.0001, 0.0002] }] });
    expect(m.ts).toEqual([1_800_000_000, 1_800_000_060]);
    expect(m.last).toBe('2,00e−4 %');
    expect(m.lastAt).toBe(1_800_000_060);
  });

  it('share_dist: NO_DATA statistics never show numbers', () => {
    const m = buildDist({ labels: [], datasets: [{ data: [] }], count: 0, share_statistics: { status: 'NO_DATA', p50: null } });
    expect(m.status).toBe('empty');
    expect(m.count).toBe(0);
    expect(m.summary.every((s) => s.value === null)).toBe(true);
  });

  it('share_dist: buckets, target and percentiles', () => {
    const m = buildDist({
      labels: ['1.00M', '2.00M'],
      datasets: [{ data: [3, 1] }],
      count: 4,
      target_diff: 1.2e14,
      target_bucket: 1,
      share_statistics: { status: 'SOLVED', p50: 1.5e6, max: 2.5e6, sample_count: 4, window_seconds: 3600 },
    });
    expect(m.buckets).toEqual([
      { label: '1.00M', count: 3 },
      { label: '2.00M', count: 1 },
    ]);
    expect(m.target).toBe('120 T');
    expect(m.targetBucket).toBe(1);
    expect(m.summary.find((s) => s.key === 'p50')!.value).toBe('1.50 M');
    expect(m.summary.find((s) => s.key === 'window')!.value).toBe('60 min');
  });
});
