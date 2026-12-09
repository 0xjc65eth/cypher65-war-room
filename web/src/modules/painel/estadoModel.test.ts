import { describe, expect, it } from 'vitest';
import type { FleetHealth } from '../../api/fleet';
import type { Snapshot } from '../../api/types';
import { ACTION_HREF, buildEstado } from './estadoModel';

const NOW = 1_800_000_000;

function snap(over: Partial<Snapshot> & Record<string, unknown> = {}): Snapshot {
  return {
    ts: NOW - 5,
    network: { height: 900000, difficulty: 1e14, hashrate: null, stale: false },
    btc_price: { usd: 95000, stale: false },
    ...over,
  } as Snapshot;
}

function fleet(stats: Record<string, unknown>, ages: number[] = [10]): FleetHealth {
  return {
    fleet_stats: stats as FleetHealth['fleet_stats'],
    device_health: ages.map((a, i) => ({ id: `d${i}`, telemetry: { age_seconds: a } as never })),
  };
}

const card = (m: ReturnType<typeof buildEstado>, key: string) => m.cards.find((c) => c.key === key)!;

describe('buildEstado', () => {
  it('loading: no fleet yet -> all values null, never 0', () => {
    const m = buildEstado(snap(), undefined, null, NOW);
    expect(m.loading).toBe(true);
    expect(card(m, 'health').value).toBeNull();
    expect(card(m, 'attention').value).toBeNull();
    expect(card(m, 'lost').value).toBeNull();
  });

  it('auth failure -> SEM AUTORIZAÇÃO, login link, no invented numbers', () => {
    const m = buildEstado(snap(), undefined, 'auth', NOW);
    expect(m.overall).toBe('SEM AUTORIZAÇÃO');
    expect(m.action.href).toBe('/');
    expect(card(m, 'attention').value).toBeNull();
    expect(card(m, 'freshness').value).toBe('PARCIAL');
  });

  it('endpoint error -> INDISPONÍVEL critical, points to fleet diagnostic', () => {
    const m = buildEstado(snap(), undefined, 'error', NOW);
    expect(m.overall).toBe('INDISPONÍVEL');
    expect(m.tone).toBe('critical');
    expect(m.action.href).toBe(ACTION_HREF.fleet);
  });

  it('empty fleet -> SEM FROTA, register action', () => {
    const m = buildEstado(snap(), fleet({ total_devices: 0 }, []), null, NOW);
    expect(m.overall).toBe('SEM FROTA');
    expect(m.action.title).toBe('CADASTRAR OU DESCOBRIR ASIC');
  });

  it('offline device -> CRÍTICO and inspect action', () => {
    const m = buildEstado(snap(), fleet({ total_devices: 2, online: 1, offline: 1, warning: 0, avg_health_score: 70 }), null, NOW);
    expect(m.overall).toBe('CRÍTICO');
    expect(card(m, 'attention').value).toBe('1');
    expect(m.action.title).toBe('INSPECIONAR 1 EXCEÇÃO DE ASIC');
  });

  it('healthy without cost model -> configure cost action; lost hashrate only with baseline', () => {
    const m = buildEstado(snap(), fleet({ total_devices: 1, online: 1, offline: 0, warning: 0, avg_health_score: 95, hashrate_lost_hs: 0 }), null, NOW);
    expect(m.overall).toBe('SAUDÁVEL');
    expect(card(m, 'lost').value).toBeNull();
    expect(card(m, 'cost').value).toBeNull();
    expect(m.action.href).toBe(ACTION_HREF.profit);
  });

  it('healthy with cost and baseline -> no action required, formatted lost hashrate', () => {
    const m = buildEstado(
      snap({ profitability: { cost_model_configured: true, cost_per_day_usd: 1.5, cost_label: 'tarifa' } }),
      fleet({ total_devices: 1, online: 1, offline: 0, warning: 0, avg_health_score: 95, hashrate_lost_hs: 0, hashrate_loss_baseline_devices: 1 }),
      null,
      NOW,
    );
    expect(m.action).toEqual({ title: 'NENHUMA AÇÃO NECESSÁRIA', href: null });
    expect(card(m, 'lost').value).not.toBeNull();
    expect(card(m, 'cost').value).toBe('US$ 1,50');
  });

  it('stale fleet telemetry overrides healthy and asks to verify', () => {
    const m = buildEstado(snap(), fleet({ total_devices: 1, online: 1, offline: 0, warning: 0, avg_health_score: 95 }, [600]), null, NOW);
    expect(m.overall).toBe('DADOS DESATUALIZADOS');
    expect(m.tone).toBe('warning');
    expect(m.action.title).toBe('VERIFICAR TELEMETRIA DESATUALIZADA DA FROTA');
  });

  it('stale network source routes to Rede', () => {
    const m = buildEstado(
      snap({ network: { height: 1, difficulty: 1, hashrate: null, stale: true } }),
      fleet({ total_devices: 1, online: 1, offline: 0, warning: 0, avg_health_score: 95 }),
      null,
      NOW,
    );
    expect(m.action.href).toBe(ACTION_HREF.network);
  });

  it('evidence: five expected domains, unknown ones missing, limits never assert causes', () => {
    const m = buildEstado(
      snap({
        operations_overview: {
          status: 'partial',
          domains: [{ id: 'pool', status: 'observed', source: 'pool api', signals: [{ name: 'pool_hashrate', value: 1234.5, unit: 'H/s', age_seconds: 30, window: 'ponto' }], missing_signals: [] }],
          change_comparison: { reason: 'No comparable prior-window evidence supplied' },
          anomalies: [],
          explanations: [],
          economic_impact_status: 'not_established',
        },
      }),
      undefined,
      null,
      NOW,
    );
    expect(m.evidence!.domains.map((d) => d.status)).toEqual(['missing', 'missing', 'observed', 'missing', 'missing']);
    expect(m.evidence!.domains[2].signals[0]).toMatchObject({ name: 'pool hashrate', value: '1.234,50 H/s' });
    expect(m.evidence!.coverage).toBe('1/5 domínios totalmente observados · parcial');
    expect(m.evidence!.limits).toContain('Nenhuma causa inferida');
    expect(m.evidence!.limits).toContain('Impacto econômico não estabelecido');
  });

  it('no operations_overview -> evidence null', () => {
    expect(buildEstado(snap(), undefined, null, NOW).evidence).toBeNull();
  });
});
