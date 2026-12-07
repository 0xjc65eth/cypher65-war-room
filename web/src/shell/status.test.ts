import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../api/types';
import { deriveStatus, maxFleetTemperature } from './status';

const NOW_MS = 1_800_000_000_000;
const NOW_S = NOW_MS / 1000;

const base = (over: Partial<Snapshot> = {}): Snapshot => ({
  ts: NOW_S - 5,
  worker: { hashrate: 1e12, lastSubmission: NOW_S - 10 },
  network: { height: 1, difficulty: null, hashrate: null, stale: false },
  btc_price: { usd: null, stale: false },
  ...over,
});

describe('maxFleetTemperature', () => {
  it('takes the highest plausible reading across telemetry shapes', () => {
    expect(
      maxFleetTemperature([
        { telemetry: { temperature: 60 } },
        { _telemetry: { temperature: '71.5' } },
        { temperature: 65 },
        { telemetry: { temperature: 400 } },
        { telemetry: { temperature: null } },
        null as unknown as Record<string, unknown>,
      ]),
    ).toBe(71.5);
  });
  it('returns null when nothing is usable', () => {
    expect(maxFleetTemperature(undefined)).toBeNull();
    expect(maxFleetTemperature([{ telemetry: { temperature: -41 } }])).toBeNull();
  });
});

describe('deriveStatus verdict', () => {
  const v = (snap: Snapshot | undefined) => deriveStatus(snap, NOW_MS).verdict;
  it('waits for data', () => {
    expect(v(undefined)).toBe('Aguardando dados');
    expect(v(base({ ts: 0 }))).toBe('Aguardando dados');
  });
  it('flags stale snapshots and stale workers', () => {
    expect(v(base({ ts: NOW_S - 600 }))).toBe('Dados desatualizados');
    expect(v(base({ worker: { hashrate: 1e12, stale: true } }))).toBe('Dados desatualizados');
    expect(v(base({ worker: { hashrate: 1e12, _stale: true } }))).toBe('Dados desatualizados');
  });
  it('uses the legacy 150 s threshold', () => {
    expect(v(base({ ts: NOW_S - 120 }))).toBe('Minerando');
    expect(v(base({ ts: NOW_S - 151 }))).toBe('Dados desatualizados');
  });
  it('says "Sem conexão" on a connection error even with a fresh snapshot, keeping readings', () => {
    const m = deriveStatus(base(), NOW_MS, { connectionError: true });
    expect(m.verdict).toBe('Sem conexão');
    expect(m.hashrate).toEqual({ value: '1.00', unit: 'TH/s' });
    expect(m.lastShareAgeSec).toBe(10);
    expect(deriveStatus(undefined, NOW_MS, { connectionError: true }).verdict).toBe('Sem conexão');
  });
  it('reports a missing worker', () => {
    expect(v(base({ worker: undefined }))).toBe('Sem worker na pool');
    expect(v(base({ worker: null }))).toBe('Sem worker na pool');
  });
  it('distinguishes mining, idle and unreadable hashrate', () => {
    expect(v(base())).toBe('Minerando');
    expect(v(base({ worker: { hashrate: 0 } }))).toBe('Ocioso');
    expect(v(base({ worker: { hashrate: -5 } }))).toBe('Hashrate não informado');
    expect(v(base({ worker: {} }))).toBe('Hashrate não informado');
  });
});

describe('deriveStatus readings', () => {
  it('reads last share age, handling ms timestamps and absence', () => {
    expect(deriveStatus(base(), NOW_MS).lastShareAgeSec).toBe(10);
    expect(deriveStatus(base({ worker: { lastSubmission: (NOW_S - 20) * 1000 } }), NOW_MS).lastShareAgeSec).toBe(20);
    expect(deriveStatus(base({ worker: { lastSubmission: NOW_S + 100 } }), NOW_MS).lastShareAgeSec).toBe(0);
    expect(deriveStatus(base({ worker: {} }), NOW_MS).lastShareAgeSec).toBeNull();
  });
  it('counts workers only when the list exists', () => {
    expect(deriveStatus(base({ all_workers: [] }), NOW_MS).workers).toBe(0);
    expect(deriveStatus(base(), NOW_MS).workers).toBeNull();
  });
});
