import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import type { Snapshot } from '../../api/types';
import { addressParts, buildConta, buildIdentidade, buildPlano, rankLabels, sourceStatus } from './model';

const NOW = 1_800_000_000;
// Endereço obviamente fictício (não é bech32 válido): dado de teste apenas.
const FAKE_ADDR = 'bc1qtesteficticio000000000000000000abcdef';

function snap(over: Record<string, unknown> = {}): Snapshot {
  return {
    ts: NOW - 5,
    network: { height: 900000, difficulty: 1.2e14, hashrate: 8e20, stale: false },
    btc_price: { usd: 95000, stale: false },
    ...over,
  } as unknown as Snapshot;
}

describe('sourceStatus', () => {
  it('separa carga, sem autorização, erro e dado', () => {
    expect(sourceStatus(undefined, null)).toBe('loading');
    expect(sourceStatus(undefined, new ApiError(401))).toBe('auth');
    expect(sourceStatus(undefined, new ApiError(403))).toBe('auth');
    expect(sourceStatus(undefined, new ApiError(500))).toBe('error');
    expect(sourceStatus({}, new ApiError(500))).toBe('ok');
  });
});

describe('buildConta', () => {
  it('tenant nomeado: escopo, não "vazio"', () => {
    expect(buildConta(snap({ tenant_scope: 't1', data_scope: 'global_public+tenant_fleet' })).kind).toBe('scoped');
  });

  it('conta ausente', () => {
    expect(buildConta(snap({ account: null })).kind).toBe('absent');
  });

  it('valores da pool com formatação pt-BR e blocos', () => {
    const m = buildConta(
      snap({
        account: {
          ln_address: 'teste@exemplo.invalid',
          total_diff: 4.5e12,
          metadata: { highest_blockheight: 880123, block_count: 2 },
          diffRank: '#12',
          loyaltyRank: '#40',
          combinedScore: 1234.6,
        },
      }),
    );
    if (m.kind !== 'ok') throw new Error(m.kind);
    expect(m.blocks).toBe(2);
    const by = Object.fromEntries(m.items.map((i) => [i.key, i]));
    expect(by.ln.value).toBe('teste@exemplo.invalid');
    expect(by['total-diff'].value).toBe('4.50');
    expect(by['total-diff'].unit).toBe('T');
    expect(by.highest.value).toBe('#880.123');
    expect(by.combined.value).toBe('1.235');
    expect(by['diff-rank'].value).toBe('#12');
    expect(by.loyalty.value).toBe('#40');
    expect(by['diff-rank'].note).toBeUndefined();
  });

  it('sem blocos informados: null, nunca 0 inventado', () => {
    const m = buildConta(snap({ account: {} }));
    if (m.kind !== 'ok') throw new Error(m.kind);
    expect(m.blocks).toBeNull();
    expect(m.items.every((i) => i.value === null)).toBe(true);
  });
});

describe('rankLabels', () => {
  it('rótulo derivado do nº de blocos é marcado como derivado', () => {
    const r = rankLabels({ metadata: { block_count: 1500 } });
    expect(r.diff).toBe('TOP 10%');
    expect(r.diffDerived).toBe(true);
    expect(r.loyalty).toBe('ATIVO');
    expect(r.loyaltyDerived).toBe(true);
    expect(r.combined).toBe('D:TOP 10%');
    expect(r.combinedDerived).toBe(true);
  });

  it('sem blocos e sem rank: tudo null', () => {
    expect(rankLabels({ diffRank: '--' })).toMatchObject({ diff: null, loyalty: null, combined: null });
  });
});

describe('addressParts', () => {
  it('bech32: checksum são os 6 últimos', () => {
    expect(addressParts(FAKE_ADDR)).toMatchObject({ type: 'bech32', prefix: 'bc1', checksum: 'abcdef' });
  });
  it('vazio -> null', () => {
    expect(addressParts('  ')).toBeNull();
  });
});

describe('buildIdentidade', () => {
  it('sem endereço: nenhuma wallet', () => {
    expect(buildIdentidade(snap(), NOW).kind).toBe('none');
  });

  it('todas as verificações ok -> SAUDÁVEL', () => {
    const m = buildIdentidade(
      snap({ btc_address: FAKE_ADDR, worker: { name: 'rig-teste', hashrate: 1e12, lastSubmission: NOW - 60 }, pool: {} }),
      NOW,
    );
    if (m.kind !== 'ok') throw new Error(m.kind);
    expect(m.worker).toBe('rig-teste');
    expect(m.passed).toBe(6);
    expect(m.status).toBe('SAUDÁVEL');
  });

  it('dado velho, sem worker e pool em cache -> CRÍTICA', () => {
    const m = buildIdentidade(snap({ ts: NOW - 900, btc_address: FAKE_ADDR, pool: { _stale: true } }), NOW);
    if (m.kind !== 'ok') throw new Error(m.kind);
    expect(m.passed).toBe(1);
    expect(m.score).toBe(17);
    expect(m.status).toBe('CRÍTICA');
  });

  it('tenant nomeado: escopo', () => {
    expect(buildIdentidade(snap({ tenant_scope: 't1' }), NOW).kind).toBe('scoped');
  });
});

describe('buildPlano', () => {
  it('modo licenciado sem chave: plano grátis, upgrade PRO e checkout indisponível com motivo', () => {
    const m = buildPlano({
      mode: 'licensed',
      tier: 'free',
      upgrade: { plan: 'PRO', price_usd_month: 9 },
      payments: null,
      btcpay: false,
      webln: false,
      checkout_state: 'unavailable',
      checkout_unavailable_reason: 'deployment_policy_disabled',
      ai_configured: false,
    });
    expect(m.tierNoKey).toBe('GRÁTIS');
    expect(m.upgrade).toEqual({ plan: 'PRO', price: 'US$ 9/mês' });
    expect(m.checkout.available).toBe(false);
    expect(m.checkout.text).toContain('pagamentos reais desativados');
    expect(m.providers.map((p) => p.value)).toEqual(['inativo', 'inativo', 'inativo']);
  });

  it('campos ausentes ficam null com motivo', () => {
    const m = buildPlano({});
    expect(m.tierNoKey).toBeNull();
    expect(m.upgrade).toBeNull();
    expect(m.checkout.available).toBeNull();
    expect(m.providers.every((p) => p.value === null && p.note === 'não informado')).toBe(true);
    expect(m.aiConfigured).toBeNull();
  });
});
