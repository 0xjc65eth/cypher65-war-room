import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import type { Snapshot } from '../../api/types';
import { buildMarket, buildMatrix, buildTrend, noteText, snapshotGate, venueReading } from './model';

const NOW = 1_800_000_000;

function snap(over: Record<string, unknown> = {}): Snapshot {
  return {
    ts: NOW - 5,
    network: { height: 900000, difficulty: 1.2e14, hashrate: 8e20, stale: false },
    btc_price: { usd: 95000, stale: false },
    ...over,
  } as unknown as Snapshot;
}

const venue = (over: Record<string, unknown> = {}) => ({
  venue: 'braiins',
  price_btc_ph_day: 0.0005,
  price_sats_th_day: 45,
  spread_vs_best_pct: 0,
  spread_vs_vwap_pct: -2.5,
  available_ph: 12.3,
  risk_tier: 1,
  recommendation: 'Preferred venue — best execution',
  estimated: false,
  roi_pct: 4.2,
  expected_value_btc: 0.00000123,
  estimated_cost_btc: 0.0000045,
  fetched_at: NOW - 60,
  ...over,
});

describe('snapshotGate', () => {
  it('loading / auth / error, and null once the snapshot exists', () => {
    expect(snapshotGate(undefined, undefined)!.kind).toBe('loading');
    expect(snapshotGate(undefined, new ApiError(403))!.kind).toBe('auth');
    expect(snapshotGate(undefined, new Error('x'))!.kind).toBe('error');
    expect(snapshotGate(snap(), undefined)).toBeNull();
  });
});

describe('buildMarket', () => {
  it('empty market: explicit reason, no invented prices', () => {
    const m = buildMarket(snap({ market_data: { offers: [], updated_at: null, loading: true, institutional: { regime: 'No Data', snapshot: null, venues: [], notes: [] } } }));
    expect(m.empty).toMatch(/não consultado/);
    expect(m.regime.label).toBe('SEM DADOS');
    expect(m.badges.best).toBeNull();
    expect(m.cards.find((c) => c.key === 'best')!.value).toBeNull();
    expect(m.cards.find((c) => c.key === 'btcusd')!.value).toBe('US$ 95.000,00');
    expect(m.cacheAge).toBe('idade do cache desconhecida');
  });

  it('venues: pt-BR units, USD from BTC/USD, sats/TH·h, neutral reading', () => {
    const m = buildMarket(
      snap({
        market_data: {
          updated_at: NOW - 30,
          institutional: {
            regime: 'Wide',
            snapshot: {
              best_price_sats_th_day: 45,
              best_venue: 'braiins',
              spread_vs_second_pct: 3.1,
              total_liquidity_eh: 0.012,
              vwap_4h_btc_ph_day: 0.00046,
              offer_count: 2,
              rent_vs_own: { ratio: 1.2, cheaper_than_own: false, premium_pct: 20, discount_pct: 0, rental_usd_th_day: 0.0428, own_cost_usd_th_day: 0.0414 },
            },
            venues: [venue(), venue({ venue: 'parasite', estimated: true, recommendation: 'Avoid — modeled quote, not executable', roi_pct: null, risk_tier: 4 })],
            notes: ['Market regime is Wide — spreads are elevated. Consider waiting for normalization if not time-sensitive.'],
            market_intelligence: { status: 'PARTIAL', available_provider_count: 2, total_provider_count: 3, cache_age_seconds: 125, rankings: { cheapest: 'braiins' } },
          },
        },
      }),
    );
    expect(m.regime).toEqual({ label: 'LARGO', tone: 'warning' });
    expect(m.health).toBe('PARCIAL · 2/3 provedores');
    expect(m.rankings).toContain('mais barato BRAIINS');
    expect(m.cacheAge).toBe('cache de 2 min');
    const [a, b] = m.venues;
    expect(a.usdTh).toBe('US$ 0,0475');
    expect(a.satsThH).toBe('1,88');
    expect(a.net).toBe('0,00000123 BTC');
    expect(a.ratio).toBe('+4,2 %');
    expect(a.reading).toBe('Nível 1 e até 2 % do melhor preço');
    expect(b.ratio).toBeNull();
    expect(b.reading).toBe('Cotação modelada, não executável');
    expect(b.tier).toBe('Nível 4 · experimental');
    expect(m.rentVsOwn).toBe('aluguel 20 % acima do próprio');
    expect(m.notes[0]).toBe('Regime de mercado largo: spreads elevados.');
  });

  it('caps at 50 rows and says so', () => {
    const venues = Array.from({ length: 60 }, (_, i) => venue({ venue: `v${i}` }));
    const m = buildMarket(snap({ market_data: { institutional: { venues, snapshot: {} } } }));
    expect(m.venues).toHaveLength(50);
    expect(m.total).toBe(60);
    expect(m.capped).toBe(true);
  });

  it('advice-shaped backend copy becomes a model comparison', () => {
    expect(noteText('Best rental is 30% CHEAPER than mining on owned hardware today — tactical lease makes sense.')).toMatch(/comparação de modelo/);
    expect(noteText('Best rental is 30% CHEAPER than mining')).not.toMatch(/makes sense|faz sentido/);
    expect(venueReading('Acceptable risk-adjusted')).toBe('Acima de 5 % do melhor preço');
  });
});

describe('buildTrend', () => {
  it('converts to sats, drops invalid points, reports invalid/empty honestly', () => {
    const r = buildTrend({ providers: { braiins: [{ ts: NOW, price_btc_per_th_day: 4.5e-7 }, { ts: 0, price_btc_per_th_day: 1 }, { ts: NOW + 60, price_btc_per_th_day: null }] } });
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') {
      expect(r.series[0].ts).toEqual([NOW]);
      expect(r.series[0].sats[0]).toBeCloseTo(45);
    }
    expect(buildTrend({ providers: {} }).kind).toBe('empty');
    expect(buildTrend({ providers: { x: [{ ts: 'bad' }] } }).kind).toBe('invalid');
    expect(buildTrend({ providers: [] as never }).kind).toBe('invalid');
  });
});

describe('buildMatrix', () => {
  it('named tenant without profitability -> operator-data state', () => {
    expect(buildMatrix(snap({ tenant_scope: 't1' })).gate!.kind).toBe('tenant');
    expect(buildMatrix(snap()).gate!.kind).toBe('empty');
  });

  it('keeps NOT CONFIGURED / UNKNOWN / N/A instead of zeros', () => {
    const cell = (value: number | null, status: string) => ({ value, status });
    const m = buildMatrix(
      snap({
        profitability: {
          economic_scenarios: {
            horizon: '24h',
            best_option: 'insufficient',
            scenarios: {
              POOL: { modeled_net_usd_per_day: cell(1.234, 'AVAILABLE'), direct_cost_usd_per_day: cell(null, 'NOT CONFIGURED') },
              SOLO: {
                modeled_ev_btc_per_day: cell(0.00000012, 'AVAILABLE'),
                modeled_net_usd_per_day: cell(null, 'NOT CONFIGURED'),
                direct_cost_usd_per_day: cell(null, 'NOT CONFIGURED'),
                p_block_selected_window_pct: cell(0.0021, 'AVAILABLE'),
              },
              LEASE: { modeled_net_usd_per_day: cell(null, 'UNKNOWN'), direct_cost_usd_per_day: cell(null, 'UNKNOWN') },
              RENTAL: { modeled_net_usd_per_day: cell(null, 'N/A'), direct_cost_usd_per_day: cell(null, 'UNKNOWN') },
            },
          },
          decision_matrix: { breakeven_cost_per_th_day: 0.0512 },
        },
      }),
    );
    expect(m.gate).toBeNull();
    expect(m.best).toBeNull();
    expect(m.horizon).toBe('MODELADO · horizonte 24h');
    const s = (k: string) => m.strategies.find((x) => x.key === k)!;
    expect(s('POOL').primary.value).toBe('US$ 1,23/dia');
    expect(s('POOL').cost.value).toBe('NÃO CONFIGURADO');
    expect(s('SOLO').primary.value).toBe('0,00000012 BTC/dia');
    expect(s('SOLO').extra[1].cell.value).toBe('0,0021 %');
    expect(s('LEASE').primary.value).toBe('DESCONHECIDO');
    expect(s('RENTAL').primary.value).toBe('NÃO SE APLICA');
    expect(m.recommendation).toMatch(/Nenhum cenário/);
    expect(m.breakeven).toBe('custo de equilíbrio do modelo US$ 0,0512/TH·dia');
  });

  it('best option is named only among comparable configured scenarios', () => {
    const m = buildMatrix(snap({ profitability: { economic_scenarios: { horizon: '24h', best_option: 'POOL', scenarios: {} } } }));
    expect(m.best).toBe('POOL');
    expect(m.recommendation).toMatch(/Resultados reais variam/);
    expect(m.recommendation).not.toMatch(/lucro garantido|vai ganhar/);
  });
});
