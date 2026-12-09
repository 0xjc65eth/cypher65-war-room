import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import { chartFailure, geometry, parseChart } from './chartModel';

const T = 1_800_000_000;

describe('parseChart', () => {
  it('labels em ms viram s; valor <= 0 (fallback "or 0" do backend) é ausência', () => {
    const d = parseChart({ labels: [T * 1000], datasets: [{ data: [0] }], events: [] });
    expect(d.points).toEqual([]);
    expect(geometry(d)).toBeNull();
  });

  it('pontos medidos em ordem e eventos contados', () => {
    const d = parseChart({
      labels: [(T + 120) * 1000, T * 1000, (T + 60) * 1000],
      datasets: [{ data: [3e12, 1e12, 2e12] }],
      events: [
        { ts: T + 30, event_type: 'SHARE_FOUND' },
        { ts: T + 90, event_type: 'BEST_DIFF_BUMP' },
        { ts: T + 95, event_type: 'OUTRO' },
      ],
    });
    expect(d.points.map((p) => p.t)).toEqual([T, T + 60, T + 120]);
    expect([d.shares, d.bumps]).toEqual([1, 1]);
    const g = geometry(d)!;
    expect(g.lines).toHaveLength(1);
    expect(g.markers).toHaveLength(1);
  });

  it('buraco maior que 3× a mediana quebra a linha', () => {
    const labels = [0, 60, 120, 180, 3600].map((s) => (T + s) * 1000);
    const g = geometry(parseChart({ labels, datasets: [{ data: [1, 2, 3, 4, 5] }] }))!;
    expect(g.lines).toHaveLength(2);
  });
});

describe('chartFailure', () => {
  it('402 = PRO; 403 na pool = dado do operador; 401 = sem login', () => {
    expect(chartFailure(new ApiError(402), 'hashrate')).toBe('pro');
    expect(chartFailure(new ApiError(403), 'pool')).toBe('operator');
    expect(chartFailure(new ApiError(401), 'pool')).toBe('auth');
    expect(chartFailure(new ApiError(500), 'bestdiff')).toBe('error');
    expect(chartFailure(null, 'bestdiff')).toBeNull();
  });
});
