import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../../api/types';
import { buildShares, buildStream, lastShareFromTimeline, normalizeEvent } from './timelineModel';

const NOW = 1_800_000_000;
const snap = (over: Record<string, unknown> = {}): Snapshot =>
  ({ ts: NOW - 5, network: { height: 1, difficulty: 1, hashrate: 1, stale: false }, btc_price: { usd: 1, stale: false }, ...over }) as Snapshot;

describe('normalizeEvent', () => {
  it('aceita a tupla [ts, tipo, sev, msg, meta] e a linha do banco', () => {
    const a = normalizeEvent([NOW, 'SHARE_FOUND', 'INFO', 'share validada', '{}'], 0)!;
    expect(a).toMatchObject({ ts: NOW, type: 'SHARE_FOUND', severity: 'info', message: 'share validada' });
    const b = normalizeEvent({ id: 7, ts: NOW, event_type: 'BEST_DIFF_BUMP', severity: 'SUCCESS', message: 'recorde' }, 1)!;
    expect(b).toMatchObject({ type: 'BEST_DIFF_BUMP', severity: 'success', message: 'recorde' });
    expect(normalizeEvent([NOW, 'X', 'só mensagem'], 2)!.message).toBe('só mensagem');
    expect(normalizeEvent('lixo', 3)).toBeNull();
  });

  it('timestamp inválido vira null, nunca agora', () => {
    expect(normalizeEvent({ ts: 0, event_type: 'X' }, 0)!.ts).toBeNull();
  });
});

describe('buildShares', () => {
  it('contagens só do banco; ausentes ficam "—" com o motivo (sem contar no navegador)', () => {
    const m = buildShares(
      snap({
        timeline_recent: [{ id: 1, ts: NOW - 100, event_type: 'SHARE_FOUND', severity: 'INFO', message: 'a' }],
        event_stats: { session_share_count: 3, session_best_diff_bumps: 0, rolling_shares_per_hour: 12.5, last_submit_ts: 0 },
      }),
      NOW,
    );
    const by = Object.fromEntries(m.stats.map((c) => [c.key, c]));
    expect(by['1h'].value).toBeNull();
    expect(by['1h'].detail).toBe('contagem do banco indisponível');
    expect(by.last.value).not.toBeNull();
    expect(by.last.detail).toBe('da lista de eventos (24 h)');
    const badges = Object.fromEntries(m.badges.map((c) => [c.key, c.value]));
    expect(badges).toEqual({ session: '3', best: '0', rate: '12,5' });
  });

  it('ritmo 0.0 é o marcador inicial do backend: "—" com motivo', () => {
    const m = buildShares(snap({ timeline_recent: [], event_stats: { rolling_shares_per_hour: 0 } }), NOW);
    const rate = m.badges.find((c) => c.key === 'rate')!;
    expect(rate.value).toBeNull();
    expect(rate.detail).toBe('menos de 2 shares na janela');
  });

  it('db_* valem como contagem real, inclusive 0', () => {
    const m = buildShares(snap({ timeline_recent: [], event_stats: { db_shares_last_hour: 0, db_shares_last_day: 9, db_best_diffs_last_day: 1 } }), NOW);
    expect(m.stats.map((c) => c.value)).toEqual([null, '0', '9', '1']);
  });

  it('conta nomeada sem as chaves = dado do operador, nada inventado', () => {
    const m = buildShares(snap({ data_scope: 'global_public+tenant_fleet', tenant_scope: 't1' }), NOW);
    expect(m.absence).toBe('operator');
    expect(m.badges.every((c) => c.value === null)).toBe(true);
    expect(m.stats[0].detail).toBe('dado do operador do servidor');
  });

  it('última share da lista só nas últimas 24 h', () => {
    const ev = (ts: number) => normalizeEvent({ ts, event_type: 'SHARE_FOUND' }, 0)!;
    expect(lastShareFromTimeline([ev(NOW - 90000)], NOW)).toBeNull();
    expect(lastShareFromTimeline([ev(NOW - 60), ev(NOW - 30)], NOW)).toBe(NOW - 30);
  });
});

describe('buildStream', () => {
  it('usa timeline_last_n (eventos do ciclo), mais novos primeiro', () => {
    const m = buildStream(snap({ timeline_last_n: [[NOW - 10, 'A', 'INFO', 'velho'], [NOW, 'B', 'WARN', 'novo']], timeline_recent: [] }));
    expect(m.source).toBe('cycle');
    expect(m.events.map((e) => e.message)).toEqual(['novo', 'velho']);
    expect(m.total).toBe(2);
  });

  it('sem timeline_last_n cai para timeline_recent; sem nenhum, ausência explicada', () => {
    expect(buildStream(snap({ timeline_recent: [{ ts: NOW, event_type: 'X' }] })).source).toBe('recent');
    const none = buildStream(snap());
    expect(none.source).toBeNull();
    expect(none.absence).toBe('missing');
  });
});
