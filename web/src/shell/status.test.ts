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

/** Formato real do backend (app.py _cache_axe_telemetry): dict plano com ts e status próprios. */
const flat = (temperature: unknown, ageSec: number, status = 'ONLINE') => ({
  device_id: `dev-${String(temperature)}-${ageSec}`,
  status,
  temperature,
  hashrate_hs: 1e12,
  ts: NOW_S - ageSec,
});

describe('maxFleetTemperature', () => {
  it('takes the highest plausible reading across shapes, only from devices with a fresh own ts', () => {
    expect(
      maxFleetTemperature(
        [
          { telemetry: { temperature: 60, ts: NOW_S - 3 } },
          { _telemetry: { temperature: '71.5', ts: NOW_S - 4 } },
          flat(65, 2),
          { telemetry: { temperature: 400, ts: NOW_S - 1 } },
          { telemetry: { temperature: null, ts: NOW_S - 1 } },
          null as unknown as Record<string, unknown>,
        ],
        NOW_MS,
      ),
    ).toEqual({ value: 71.5, observedAtSec: NOW_S - 4 });
  });
  it('reads the flat backend shape and carries the hottest device own ts', () => {
    expect(maxFleetTemperature([flat(58.4, 10), flat(61.2, 20)], NOW_MS)).toEqual({
      value: 61.2,
      observedAtSec: NOW_S - 20,
    });
  });
  it('accepts ms device timestamps', () => {
    expect(maxFleetTemperature([{ ...flat(70, 0), ts: (NOW_S - 30) * 1000 }], NOW_MS)).toEqual({
      value: 70,
      observedAtSec: NOW_S - 30,
    });
  });
  it('ignores a device that stopped pushing (> 150 s): an old 95 °C never hides a live 80 °C', () => {
    expect(maxFleetTemperature([flat(95, 3 * 86400), flat(80, 10)], NOW_MS)).toEqual({
      value: 80,
      observedAtSec: NOW_S - 10,
    });
    expect(maxFleetTemperature([flat(70, 150)], NOW_MS)?.value).toBe(70);
    expect(maxFleetTemperature([flat(70, 151)], NOW_MS)).toBeNull();
  });
  it('ignores OFFLINE and STALE devices even with a fresh ts', () => {
    expect(maxFleetTemperature([flat(95, 5, 'OFFLINE'), flat(90, 5, 'stale'), flat(60, 5, 'IDLE')], NOW_MS)).toEqual({
      value: 60,
      observedAtSec: NOW_S - 5,
    });
  });
  it('ignores devices without a usable own ts (missing, future, pre-genesis)', () => {
    expect(maxFleetTemperature([{ temperature: 65 }, { telemetry: { temperature: 66 } }], NOW_MS)).toBeNull();
    expect(maxFleetTemperature([{ ...flat(67, 0), ts: NOW_S + 3600 }], NOW_MS)).toBeNull();
    expect(maxFleetTemperature([{ ...flat(68, 0), ts: 12345 }], NOW_MS)).toBeNull();
  });
  it('returns null when nothing is usable', () => {
    expect(maxFleetTemperature(undefined, NOW_MS)).toBeNull();
    expect(maxFleetTemperature([flat(-41, 1)], NOW_MS)).toBeNull();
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
  it('says "Sem conexão" on a connection error even with a fresh snapshot, keeping readings as last known', () => {
    const m = deriveStatus(base(), NOW_MS, { connectionError: true });
    expect(m.verdict).toBe('Sem conexão');
    expect(m.lastKnown).toBe(true);
    expect(m.hashrate.value).toEqual({ value: '1,00', unit: 'TH/s' });
    expect(m.lastShareAgeSec.value).toBe(10);
    const none = deriveStatus(undefined, NOW_MS, { connectionError: true });
    expect(none.verdict).toBe('Sem conexão');
    expect(none.lastKnown).toBe(true);
    expect(deriveStatus(base(), NOW_MS).lastKnown).toBe(false);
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
  it('reads last share age, handling ms timestamps, absence and far-future values', () => {
    expect(deriveStatus(base(), NOW_MS).lastShareAgeSec.value).toBe(10);
    expect(deriveStatus(base({ worker: { lastSubmission: (NOW_S - 20) * 1000 } }), NOW_MS).lastShareAgeSec.value).toBe(20);
    expect(deriveStatus(base({ worker: { lastSubmission: NOW_S + 100 } }), NOW_MS).lastShareAgeSec.value).toBe(0);
    expect(deriveStatus(base({ worker: { lastSubmission: NOW_S + 3600 } }), NOW_MS).lastShareAgeSec.value).toBeNull();
    expect(deriveStatus(base({ worker: {} }), NOW_MS).lastShareAgeSec.value).toBeNull();
  });
  it('counts workers only when the list exists and is not empty', () => {
    // Lista vazia é ambígua (falha da API de usuário sem worker anterior também
    // a esvazia): "—", nunca 0 — mesma regra do Painel (observedWorkers).
    expect(deriveStatus(base({ all_workers: [] }), NOW_MS).workers.value).toBeNull();
    expect(deriveStatus(base({ all_workers: [{}] }), NOW_MS).workers.value).toBe(1);
    expect(deriveStatus(base(), NOW_MS).workers.value).toBeNull();
  });
  it('worker-sourced readings carry the snapshot ts and are not forced stale on a healthy poll', () => {
    const m = deriveStatus(base({ all_workers: [{}, {}] }), NOW_MS);
    for (const r of [m.hashrate, m.workers, m.lastShareAgeSec]) {
      expect(r.observedAtSec).toBe(NOW_S - 5);
      expect(r.forceStale).toBe(false);
    }
  });
  it('forces worker-sourced readings stale when the poller fell back to the previous worker', () => {
    for (const flag of [{ stale: true }, { _stale: true }]) {
      const m = deriveStatus(base({ worker: { hashrate: 1e12, lastSubmission: NOW_S - 10, ...flag }, all_workers: [{}] }), NOW_MS);
      expect(m.hashrate.forceStale).toBe(true);
      expect(m.lastShareAgeSec.forceStale).toBe(true);
      expect(m.workers.forceStale).toBe(true);
      expect(m.workers.value).toBe(1);
    }
  });
  it('a stale worker with an empty worker list shows no count (the failed call emptied it), never 0', () => {
    const m = deriveStatus(base({ worker: { hashrate: 1e12, _stale: true }, all_workers: [] }), NOW_MS);
    expect(m.workers.value).toBeNull();
  });
  it('temperature uses the hottest fresh device own ts, not the snapshot ts', () => {
    const m = deriveStatus(base({ axe_fleet: [flat(58.4, 40), flat(61.2, 90)] }), NOW_MS);
    expect(m.maxTempC).toEqual({ value: 61.2, observedAtSec: NOW_S - 90, forceStale: false });
  });
  it('temperature is absent (no value, no ts) when every device stopped pushing', () => {
    const m = deriveStatus(base({ axe_fleet: [flat(95, 3 * 86400)] }), NOW_MS);
    expect(m.maxTempC).toEqual({ value: null, observedAtSec: null, forceStale: false });
  });
  it('without a snapshot every reading is empty', () => {
    const m = deriveStatus(undefined, NOW_MS);
    for (const r of [m.hashrate, m.workers, m.maxTempC, m.lastShareAgeSec]) {
      expect(r).toEqual({ value: null, observedAtSec: null, forceStale: false });
    }
  });
});

describe('deriveStatus with the machines source', () => {
  const now = 1_800_000_000_000;
  const nowS = now / 1000;
  const base = { ts: nowS - 5, network: {}, btc_price: {} } as unknown as Parameters<typeof deriveStatus>[0];

  it('says the machines hash when the pool has no worker', () => {
    const m = deriveStatus(base, now, { machines: { hs: 4.8e12, observedAtSec: nowS - 10 } });
    expect(m.verdict).toBe('Máquinas minerando · pool sem worker');
    expect(m.machineHashrate.value).toEqual({ value: '4,80', unit: 'TH/s' });
  });

  it('keeps "Sem worker na pool" when the machine reading is old or zero', () => {
    expect(deriveStatus(base, now, { machines: { hs: 4.8e12, observedAtSec: nowS - 3600 } }).verdict).toBe(
      'Sem worker na pool',
    );
    expect(deriveStatus(base, now, { machines: { hs: 0, observedAtSec: nowS - 10 } }).verdict).toBe(
      'Sem worker na pool',
    );
  });
});
