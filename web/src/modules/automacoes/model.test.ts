import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import type { Snapshot } from '../../api/types';
import { buildContexto, sourceStatus } from './model';

const NOW = 1_800_000_000;

function snap(over: Record<string, unknown> = {}): Snapshot {
  return {
    ts: NOW - 5,
    network: { height: 900000, difficulty: 1.2e14, hashrate: 8e20, stale: false },
    btc_price: { usd: 95000, stale: false },
    ...over,
  } as unknown as Snapshot;
}

const by = (s: Snapshot) => Object.fromEntries(buildContexto(s).items.map((i) => [i.key, i]));

describe('sourceStatus', () => {
  it('401/403 viram sem autorização', () => {
    expect(sourceStatus(undefined, new ApiError(403))).toBe('auth');
    expect(sourceStatus(undefined, new ApiError(502))).toBe('error');
    expect(sourceStatus(undefined, null)).toBe('loading');
  });
});

describe('buildContexto', () => {
  it('worker minerando, rede, preço, frota e chance por share em %', () => {
    const i = by(
      snap({
        worker: { hashrate: 1.25e12, bestDifficulty: 4.5e9 },
        axe_fleet: [{}, {}],
        proximity: { chance_per_share_raw: 4.5e9, chance_per_share_pct: 4.5e9 / 1.2e14 },
        auto_pilot: { armed: false },
      }),
    );
    expect(i.state.value).toBe('MINERANDO');
    expect(`${i.hr.value} ${i.hr.unit}`).toBe('1,25 TH/s');
    expect(`${i.best.value} ${i.best.unit}`).toBe('4.50 G');
    expect(i.height.value).toBe('#900.000');
    expect(i.price.value).toBe('US$ 95.000,00');
    expect(i.fleet.value).toBe('2');
    expect(i.chance.value).toBe('0,003750');
    expect(i.chance.note).toContain('estimativa estatística');
    expect(buildContexto(snap({ auto_pilot: { armed: true } })).armed).toBe(true);
  });

  it('chance 0.0 sem shares é desconhecida, nunca 0 %', () => {
    const i = by(snap({ worker: { hashrate: 0 }, proximity: { chance_per_share_raw: 0, chance_per_share_pct: 0 } }));
    expect(i.state.value).toBe('OCIOSO');
    expect(i.chance.value).toBeNull();
  });

  it('sem worker e sem auto_pilot: null com motivo', () => {
    const m = buildContexto(snap());
    const i = Object.fromEntries(m.items.map((x) => [x.key, x]));
    expect(i.state.value).toBeNull();
    expect(i.state.note).toBe('nenhum worker no snapshot');
    expect(i.fleet.value).toBeNull();
    expect(m.armed).toBeNull();
  });

  it('tenant nomeado: campos do operador marcados como escopo', () => {
    const m = buildContexto(snap({ tenant_scope: 't1', data_scope: 'global_public+tenant_fleet', axe_fleet: [] }));
    expect(m.scoped).toBe(true);
    expect(m.items.find((x) => x.key === 'hr')?.note).toContain('dado do operador');
    expect(m.items.find((x) => x.key === 'fleet')?.value).toBe('0');
  });

  it('rede marcada como cache vira desatualizada', () => {
    const i = by(snap({ network: { height: 1, difficulty: 1, hashrate: 1, stale: true } }));
    expect(i['net-diff'].forceStale).toBe(true);
  });
});
