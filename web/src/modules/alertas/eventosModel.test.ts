import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../../api/types';
import { buildHighDiffs, shortAddr } from './eventosModel';

const base = { ts: 1, network: { height: 1, difficulty: 1, hashrate: 1, stale: false }, btc_price: { usd: 1, stale: false } };

describe('buildHighDiffs', () => {
  it('linha da API: bloco, endereço curto, dificuldade, reivindicado', () => {
    const m = buildHighDiffs({
      ...base,
      highest_diffs: [{ block_height: 900001, top_diff_address: 'bc1qtestaddressfake000000000000xyz', difficulty: '12.5T', claimed: false, block_timestamp: 1_800_000_000 }],
    } as unknown as Snapshot);
    expect(m.rows[0]).toMatchObject({ block: '#900001', address: 'bc1qtestad…000xyz', difficulty: '12.50 T', claimed: false, tsSec: 1_800_000_000 });
  });

  it('campo ausente fica null (nunca "NO" inventado)', () => {
    const m = buildHighDiffs({ ...base, highest_diffs: [{}] } as unknown as Snapshot);
    expect(m.rows[0]).toMatchObject({ block: null, address: null, difficulty: null, claimed: null, tsSec: null });
  });

  it('conta nomeada sem highest_diffs = dado do operador', () => {
    expect(buildHighDiffs({ ...base, tenant_scope: 't' } as unknown as Snapshot).absence).toBe('operator');
    expect(buildHighDiffs({ ...base } as unknown as Snapshot).absence).toBe('missing');
    expect(shortAddr('curto')).toBe('curto');
  });
});
