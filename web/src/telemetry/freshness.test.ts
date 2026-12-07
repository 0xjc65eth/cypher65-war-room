import { describe, expect, it } from 'vitest';
import { GENESIS_TS, STALE_AFTER_SEC, formatAge, freshness } from './freshness';

const now = 1_800_000_000_000;

describe('freshness', () => {
  it('classifica dado recente como live', () => {
    expect(freshness(1_800_000_000 - 4, now)).toEqual({ state: 'live', ageSec: 4 });
  });
  it('classifica dado antigo como stale', () => {
    expect(freshness(1_800_000_000 - 840, now)).toEqual({ state: 'stale', ageSec: 840 });
  });
  it('sem timestamp válido é unknown', () => {
    expect(freshness(null, now)).toEqual({ state: 'unknown', ageSec: null });
    expect(freshness(undefined, now)).toEqual({ state: 'unknown', ageSec: null });
    expect(freshness(0, now)).toEqual({ state: 'unknown', ageSec: null });
  });
  it('relógio adiantado não gera idade negativa', () => {
    expect(freshness(1_800_000_000 + 30, now)).toEqual({ state: 'live', ageSec: 0 });
  });
  it('timestamp mais de 300 s no futuro é unknown (relógio do servidor não confiável)', () => {
    expect(freshness(1_800_000_000 + 300, now)).toEqual({ state: 'live', ageSec: 0 });
    expect(freshness(1_800_000_000 + 301, now)).toEqual({ state: 'unknown', ageSec: null });
    expect(freshness(1_800_000_000 * 1000, now)).toEqual({ state: 'unknown', ageSec: null });
  });
  it('timestamp anterior ao bloco gênese do Bitcoin é unknown', () => {
    expect(GENESIS_TS).toBe(1231006505);
    expect(freshness(1231006504, now)).toEqual({ state: 'unknown', ageSec: null });
    expect(freshness(5, now)).toEqual({ state: 'unknown', ageSec: null });
    expect(freshness(1231006505, now).state).toBe('stale');
  });
  it('respeita o limite staleAfterSec', () => {
    expect(STALE_AFTER_SEC).toBe(150);
    expect(freshness(1_800_000_000 - 120, now).state).toBe('live');
    expect(freshness(1_800_000_000 - 150, now).state).toBe('live');
    expect(freshness(1_800_000_000 - 151, now).state).toBe('stale');
    expect(freshness(1_800_000_000 - 10, now, 5).state).toBe('stale');
  });
});

describe('formatAge', () => {
  it('formata idades', () => {
    expect(formatAge(4)).toBe('há 4 s');
    expect(formatAge(840)).toBe('há 14 min');
    expect(formatAge(7200)).toBe('há 2 h');
    expect(formatAge(0)).toBe('agora');
    expect(formatAge(null)).toBe('idade desconhecida');
  });
});
