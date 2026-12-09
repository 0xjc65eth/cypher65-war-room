import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import type { Snapshot } from '../../api/types';
import { buildHalving, buildPool, buildRede, buildTaxas, buildWorker, poolDetection, poolLastBlock, tinyPct } from './models';
import {
  buildCenarios,
  buildDiagnosticos,
  buildMarcos,
  buildParticipacao,
  buildRanking,
  costText,
  marcoLabel,
  routeForPanel,
} from './models2';
import { scopedOut, secsToHuman, shortAddr, snapStatus } from './snapshot';

const NOW = 1_800_000_000;
const N = ' ';

function snap(over: Record<string, unknown> = {}): Snapshot {
  return {
    ts: NOW - 5,
    network: { height: 900000, difficulty: 120e12, hashrate: 8e20, stale: false },
    btc_price: { usd: 95000, stale: false },
    ...over,
  } as Snapshot;
}
const item = (items: { key: string }[], key: string) => items.find((i) => i.key === key) as never as {
  value: string | null;
  unit?: string;
  note?: string;
  forceStale?: boolean;
};
const tenant = (over: Record<string, unknown> = {}) => snap({ tenant_scope: 't1', data_scope: 'global_public+tenant_fleet', ...over });

describe('snapshot helpers', () => {
  it('snapStatus: data wins over a refetch error; 401/403 is auth; others are error', () => {
    expect(snapStatus(undefined, undefined)).toBe('loading');
    expect(snapStatus(undefined, new ApiError(401))).toBe('auth');
    expect(snapStatus(undefined, new ApiError(403))).toBe('auth');
    expect(snapStatus(undefined, new ApiError(500))).toBe('error');
    expect(snapStatus(snap(), new ApiError(500))).toBe('ok');
  });
  it('scopedOut only for a named tenant without the key', () => {
    expect(scopedOut(snap(), 'worker')).toBe(false);
    expect(scopedOut(tenant(), 'worker')).toBe(true);
    expect(scopedOut(tenant({ worker: null }), 'worker')).toBe(false);
  });
  it('shortAddr / secsToHuman / tinyPct', () => {
    expect(shortAddr('e2e-endereco-curto')).toBe('e2e-endereco-curto'.length <= 16 ? 'e2e-endereco-curto' : 'e2e-endere…-curto');
    expect(shortAddr('')).toBe('');
    expect(secsToHuman(null)).toBeNull();
    expect(secsToHuman(30)).toBe('30,0 s');
    expect(secsToHuman(86400 * 400)).toBe('1,10 anos');
    expect(tinyPct(0.0000001)).toBe('1,00e-7');
    expect(tinyPct(0.5)).toBe('0,500000');
    expect(tinyPct(null)).toBeNull();
  });
});

describe('buildWorker', () => {
  it('values from the worker; absent probability is null, not 0', () => {
    const m = buildWorker(
      snap({ worker: { hashrate: 1.25e12, bestDifficulty: '4.5G', lastSubmission: NOW - 30 }, proximity: { chance_per_share_pct: 0.0 }, alerts_recent: [] }),
      NOW,
    );
    expect(m.state).toBe('MINERANDO');
    expect(item(m.items, 'hashrate').value).toBe('1,25');
    expect(item(m.items, 'hashrate').unit).toBe('TH/s');
    expect(item(m.items, 'best').value).toBe('4,50');
    expect(item(m.items, 'last').value).toBe('há 30 s');
    expect(item(m.items, 'height').value).toBe(`#900${N}000`);
    expect(item(m.items, 'pblock').value).toBeNull();
    expect(item(m.items, 'alerts').value).toBe('0');
    expect(item(m.items, 'fleet').value).toBeNull();
  });
  it('probability is a fraction ×100 when the raw chance is known', () => {
    const m = buildWorker(snap({ worker: { hashrate: 0 }, proximity: { chance_per_share_raw: 5, chance_per_share_pct: 2e-9 } }), NOW);
    expect(item(m.items, 'pblock').value).toBe('2,00e-7');
    expect(m.state).toBe('OCIOSO');
  });
  it('fleet health from axe_fleet; stale worker flagged', () => {
    const m = buildWorker(snap({ worker: { hashrate: 1, _stale: true }, axe_fleet: [{ status: 'ONLINE' }, { status: 'OFFLINE' }] }), NOW);
    expect(item(m.items, 'fleet').value).toBe('1/2');
    expect(item(m.items, 'hashrate').forceStale).toBe(true);
  });
  it('no worker: values null with a reason; tenant: scoped', () => {
    const m = buildWorker(snap(), NOW);
    expect(m.empty).toMatch(/Nenhum worker/);
    expect(item(m.items, 'hashrate').value).toBeNull();
    expect(buildWorker(tenant(), NOW).scoped).toBe(true);
  });
});

describe('buildPool', () => {
  it('missing workers/users stay — (legacy wrote 0)', () => {
    const m = buildPool(snap({ pool: { hashrate: 5e15 } }), NOW);
    expect(item(m.items, 'workers').value).toBeNull();
    expect(item(m.items, 'hashrate').value).toBe('5,00');
    expect(item(m.items, 'ratio').value).toBeNull();
  });
  it('reads highestDifficulty, last block, work and ratio; stale with age', () => {
    const m = buildPool(
      snap({
        pool: { workers: 12, users: 3, highestDifficulty: 2e12, lastBlockHeight: 899000, lastBlockTimestamp: NOW - 3600, workSinceLastBlock: 6e13, workPct: 50, _stale: true, _stale_since_ts: NOW - 120 },
      }),
      NOW,
    );
    expect(item(m.items, 'workers').value).toBe('12 / 3');
    expect(item(m.items, 'high').value).toBe('2,00');
    expect(item(m.items, 'last-block').value).toBe(`#899${N}000`);
    expect(item(m.items, 'last-block').note).toBe('encontrado há 1 h');
    expect(item(m.items, 'work').value).toBe('60,00');
    expect(item(m.items, 'ratio').value).toBe('50,00');
    expect(m.staleText).toBe('dados em cache · há 2 min');
  });
  it('poolLastBlock: legacy timestamp in lastBlockTime, future ts rejected', () => {
    expect(poolLastBlock({ lastBlockTime: NOW - 10 }, NOW)).toEqual({ height: null, timestamp: NOW - 10 });
    expect(poolLastBlock({ lastBlock: 5, lastBlockTimestamp: NOW + 100 }, NOW)).toEqual({ height: 5, timestamp: null });
  });
  it('poolDetection: hidden without inputs; API miss is degraded', () => {
    expect(poolDetection(snap())).toBeNull();
    const d = poolDetection(snap({ pool_detection: { host: 'e2e.pool', provider_id: 'x', label: 'E2E', has_stats_api: true }, pool_worker: { source: 'asic' } }))!;
    expect(d.provider).toBe('E2E');
    expect(d.sourceSub).toBe('API da pool não respondeu');
    expect(d.accent).toBe('degraded');
    expect(d.chain).toBe('não declarada');
  });
});

describe('rede / halving / taxas', () => {
  it('rede: missing currencies are null with reason; stale price flagged', () => {
    const m = buildRede(snap({ btc_price: { usd: 95000, brl: 500000, stale: true } }));
    expect(item(m.items, 'btc-usd').value).toBe('95.000');
    expect(item(m.items, 'btc-usd').forceStale).toBe(true);
    expect(item(m.items, 'btc-jpy').value).toBeNull();
    expect(item(m.items, 'btc-jpy').note).toBe('cotação ausente no snapshot');
    expect(item(m.items, 'diff').value).toBe('120');
  });
  it('halving: {} default is empty; real block time shown as the assumption', () => {
    expect(buildHalving(snap({ halving: {} })).empty).not.toBeNull();
    const m = buildHalving(
      snap({ halving: { blocks_remaining: 50000, estimated_days_remaining: 347.2, avg_block_time_s: 612.5, current_reward_btc: 3.125, next_reward_btc: 1.5625, next_height: 1050000, epoch_label: '#5/33', pct_complete: 76.19 } }),
    );
    expect(m.epoch).toBe('#5/33');
    expect(item(m.items, 'days').value).toBe('347');
    expect(item(m.items, 'days').note).toMatch(/612,5 s\/bloco/);
    expect(item(m.items, 'cur').value).toBe('3,125');
    expect(item(m.items, 'next').value).toBe('1,5625');
  });
  it('taxas: failure default (3 null keys) is empty; partial shows —', () => {
    expect(buildTaxas(snap({ mempool_fees: { fastestFee: null, halfHourFee: null, hourFee: null } })).empty).not.toBeNull();
    const m = buildTaxas(snap({ mempool_fees: { fastestFee: 12, hourFee: 4.5 } }));
    expect(m.empty).toBeNull();
    expect(item(m.items, 'fastestFee').value).toBe('12');
    expect(item(m.items, 'hourFee').value).toBe('4,5');
    expect(item(m.items, 'minimumFee').value).toBeNull();
  });
});

describe('buildDiagnosticos', () => {
  it('filters affiliate and url cards; maps panels to v3 routes', () => {
    const m = buildDiagnosticos(
      snap({
        command_center: [
          { id: 'fleet_attention', severity: 'warn', title: 'x', message: 'm', action: 'VER FLEET', target: 'fleet', panel: 'axe-fleet-panel', url: null },
          { id: 'affiliate_buy', severity: 'info', title: 'compre' },
          { id: 'ext', severity: 'info', title: 'link', url: 'https://example.invalid' },
          { id: 'p', severity: 'gold', title: 'y', action: 'VER PROBABILITY', target: 'probability', panel: 'proximity-panel' },
        ],
      }),
    );
    expect(m.cards!.map((c) => c.id)).toEqual(['fleet_attention', 'p']);
    expect(m.cards![0].route).toBe('/equipamentos/telemetria');
    expect(m.cards![0].action).toBe('VER FROTA');
    expect(m.cards![1].route).toBe('/modelos/best-share');
  });
  it('routeForPanel falls back on target, else null', () => {
    expect(routeForPanel('decision-matrix-panel', 'market')).toBe('/hash-market/matriz');
    expect(routeForPanel('nao-existe', 'automations')).toBe('/automacoes/assistente');
    expect(routeForPanel('', 'nada')).toBeNull();
  });
  it('absent vs empty vs scoped', () => {
    expect(buildDiagnosticos(snap()).cards).toBeNull();
    expect(buildDiagnosticos(snap({ command_center: [] })).cards).toEqual([]);
    expect(buildDiagnosticos(tenant()).scoped).toBe(true);
  });
});

describe('buildCenarios', () => {
  const p = {
    cost_mode: 'power',
    cost_power_watts: 3250,
    cost_tariff_per_kwh: 0.08,
    cost_per_kwh: 0.1,
    active_currency_val: 'BRL',
    share_of_network_pct: 0.00000016,
    pool_fee_pct: 1.5,
    orphan_pct: 0.5,
    net_btc_per_day_pool: 0.00001234,
    fiat_per_day_pool: { USD: 1.17, BRL: 6.5 },
    fiat_per_month_pool: { USD: 35.1, BRL: 195 },
    breakeven_cost_per_th_day: 0.0456,
    net_btc_per_day_solo: 0.0000125,
    solo_p_day_pct: 0.00002,
    solo_p_year_pct: 0.73,
    solo_p_5year_pct: 3.6,
    solo_expected_blocks_per_year: 0.0073,
    solo_expected_time_to_block_days: 50000,
    lender_vs_mining_usd_per_day: -0.42,
    lender_recommendation: 'mine',
  };
  it('pool mode: 8-decimal BTC, active currency, cost from raw config', () => {
    const m = buildCenarios(snap({ profitability: p }), 'pool');
    expect(m.status).toBe('ok');
    expect(m.currency).toBe('BRL');
    expect(item(m.items, 'btc-day').value).toBe('0,00001234');
    expect(item(m.items, 'fiat-day').value).toBe('6,50');
    expect(item(m.items, 'fiat-week').value).toBe('45,50');
    expect(item(m.items, 'fiat-month').value).toBe('195,00');
    expect(item(m.items, 'threshold').value).toBe('0,0456');
    expect(m.cost).toEqual({ configured: true, text: 'energia: US$ 0,0800/kWh · 3.250 W' });
    expect(item(m.fiatRow, 'row-EUR').value).toBeNull();
  });
  it('solo: interval is a statistical mean, never a deadline', () => {
    const m = buildCenarios(snap({ profitability: p }), 'solo');
    const t = item(m.items, 'threshold');
    expect(t.value).toBe('136,99 anos');
    expect(t.note).toMatch(/não é prazo/);
    expect(item(m.extra, 'p-year').value).toBe('0,730000');
  });
  it('lender: negative difference keeps its sign', () => {
    const m = buildCenarios(snap({ profitability: p }), 'lender');
    expect(item(m.extra, 'vs').value).toBe('−0,42');
    expect(item(m.extra, 'rec').value).toBe('MINERAR > ARRENDAR');
  });
  it('cost default (cost_per_kwh only) is not shown as configured', () => {
    expect(costText({ cost_mode: 'none', cost_per_kwh: 0.1 })).toEqual({ configured: false, text: 'custo não configurado' });
    expect(costText({ cost_mode: 'power', cost_power_watts: 100 })).toEqual({ configured: false, text: 'custo não configurado' });
    expect(costText({ cost_mode: 'rental', cost_rental_usd_per_th_day: 0.05 }).text).toBe('aluguel: US$ 0,05/TH·dia');
  });
  it('empty / unavailable / scoped', () => {
    expect(buildCenarios(snap({ profitability: {} }), 'pool').status).toBe('empty');
    const u = buildCenarios(snap({ profitability: { cost_mode: 'none', unavailable_reason: 'no hashrate or network hashrate' } }), 'pool');
    expect(u.status).toBe('unavailable');
    expect(u.reason).toBe('sem hashrate do worker ou da rede');
    expect(buildCenarios(tenant(), 'pool').status).toBe('scoped');
  });
});

describe('participação / marcos / ranking', () => {
  it('participação: nulls stay null (legacy wrote 0); round only from round_progress_pct', () => {
    const m = buildParticipacao(snap({ network_share_gauge: { worker_pct: null, has_data: false }, luck_estimate: { pool_luck_pct: 80 } }));
    expect(m.empty).not.toBeNull();
    expect(m.gauges.every((g) => g.text == null)).toBe(true);
    const ok = buildParticipacao(snap({ network_share_gauge: { worker_pct: 0.000156, pool_pct: 1.2345, worker_share_of_pool_pct: 0.01, has_data: true }, luck_estimate: { round_progress_pct: 42.5 } }));
    expect(ok.gauges.map((g) => g.text)).toEqual(['0,000156', '1,2345', '0,0100', '42,5']);
    expect(buildParticipacao(tenant()).scoped).toBe(true);
  });
  it('marcos: pt-BR labels and tiers; [] differs from absent', () => {
    expect(marcoLabel('1,234 shares this session')).toBe('1.234 shares nesta sessão');
    expect(marcoLabel('best diff ≥ 1 G')).toBe('melhor share ≥ 1 G');
    expect(marcoLabel('uptime ≥ 7 days')).toBe('tempo online ≥ 7 dias');
    expect(marcoLabel('1 block mined')).toBe('1 bloco minerado');
    expect(marcoLabel('algo novo')).toBe('algo novo');
    expect(marcoLabel('total work: 1.2T')).toBe('trabalho total: 1.2T');
    expect(marcoLabel('top 3 on leaderboard')).toBe('top 3 no ranking');
    expect(marcoLabel('best diff: 4.5G')).toBe('melhor share: 4.5G');
    expect(marcoLabel('1 hour uptime')).toBe('1 hora online');
    expect(marcoLabel('1 day uptime')).toBe('1 dia online');
    expect(marcoLabel('30 days uptime')).toBe('30 dias online');
    expect(marcoLabel('1 high-diff event')).toBe('1 evento de alta dificuldade');
    expect(marcoLabel('4 high-diff events')).toBe('4 eventos de alta dificuldade');
    const m = buildMarcos(snap({ milestones: [{ tier: 'SILVER', label: 'uptime ≥ 1 day' }] }));
    expect(m.marcos).toEqual([{ tier: 'PRATA', tone: 'silver', label: 'tempo online ≥ 1 dia' }]);
    expect(buildMarcos(snap({ milestones: [] })).marcos).toEqual([]);
    expect(buildMarcos(snap()).marcos).toBeNull();
  });
  it('ranking: missing blocks are —, total never below rows', () => {
    const m = buildRanking(
      snap({ leaderboard_table_top_30: [{ address: 'e2e-endereco-numero-1', diff_rank: 3, loyalty_rank: 9, combined_score: 12 }], leaderboard_total: 0 }),
    );
    expect(m.rows![0]).toMatchObject({ pos: 1, address: 'e2e-endere…mero-1', diffRank: '3', blocks: null });
    expect(m.total).toBe(1);
    expect(buildRanking(tenant()).scoped).toBe(true);
  });
});
