import { describe, expect, it } from 'vitest';
import type { DeviceHealth } from '../api/fleet';
import { countStates, deviceState, issueLabels, newestTelemetryTs, sortBySeverity, traceSegments, utcClock, vrTemp } from './model';

const T = 1796742826;
const dev = (over: Partial<DeviceHealth> = {}): DeviceHealth => ({
  id: 'd', name: 'm', status: 'ONLINE', issues: [], telemetry: { ts: T }, ...over,
});

describe('deviceState', () => {
  it('never-reported machine is SEM DADOS, not OFFLINE', () => {
    expect(deviceState(dev({ status: 'OFFLINE', telemetry: {} }))).toBe('nodata');
    expect(deviceState(dev({ telemetry: null }))).toBe('nodata');
  });
  it('STALE is SEM DADOS; OFFLINE with telemetry is down', () => {
    expect(deviceState(dev({ status: 'STALE' }))).toBe('nodata');
    expect(deviceState(dev({ status: 'OFFLINE', issues: ['device_offline'] }))).toBe('down');
  });
  it('online with a real issue is warn; state-only issues are not', () => {
    expect(deviceState(dev({ issues: ['high_temperature'] }))).toBe('warn');
    expect(deviceState(dev({ status: 'WARNING' }))).toBe('warn');
    expect(deviceState(dev({ issues: ['telemetry_stale'] }))).toBe('ok');
    expect(deviceState(dev())).toBe('ok');
  });
});

it('issueLabels maps known codes and drops unknown ones', () => {
  expect(issueLabels(dev({ issues: ['low_hashrate', 'device_offline', 'xyz'] }))).toEqual(['hashrate abaixo do esperado']);
});

it('sortBySeverity puts offline, then attention, then no-data, then nominal', () => {
  const list = [
    dev({ id: 'a', name: 'a' }),
    dev({ id: 'b', name: 'b', status: 'STALE' }),
    dev({ id: 'c', name: 'c', issues: ['high_temperature'] }),
    dev({ id: 'd', name: 'd', status: 'OFFLINE' }),
  ];
  expect(sortBySeverity(list).map((d) => d.id)).toEqual(['d', 'c', 'b', 'a']);
  expect(list[0].id).toBe('a');
  expect(countStates(list)).toEqual({ ok: 1, warn: 1, down: 1, nodata: 1 });
});

it('newestTelemetryTs picks the freshest evidence and ignores missing', () => {
  expect(newestTelemetryTs([dev({ telemetry: { ts: T - 50 } }), dev({ telemetry: { ts: T } }), dev({ telemetry: {} })])).toBe(T);
  expect(newestTelemetryTs([dev({ telemetry: {} })])).toBeNull();
});

it('vrTemp prefers temp_vreg, falls back to vr_temp, else null', () => {
  expect(vrTemp(dev({ telemetry: { ts: T, temp_vreg: 62 } }))).toBe(62);
  expect(vrTemp(dev({ telemetry: { ts: T, vr_temp: 70 } }))).toBe(70);
  expect(vrTemp(dev())).toBeNull();
});

describe('traceSegments', () => {
  it('drops nulls without inventing values', () => {
    const segs = traceSegments([T, T + 30, T + 60, T + 90], [1, null, 3, 4]);
    expect(segs.flat().map((p) => p.v)).toEqual([1, 3, 4]);
  });
  it('breaks the line on a gap larger than 3x the median interval', () => {
    const ts = [T, T + 30, T + 60, T + 90, T + 900, T + 930];
    const segs = traceSegments(ts, [1, 2, 3, 4, 5, 6]);
    expect(segs.map((s) => s.length)).toEqual([4, 2]);
  });
  it('handles empty, single and missing series', () => {
    expect(traceSegments([], [])).toEqual([]);
    expect(traceSegments([T], [5])).toEqual([[{ t: T, v: 5 }]]);
    expect(traceSegments([T], undefined)).toEqual([]);
  });
});

it('utcClock formats HH:MM:SS in UTC', () => {
  expect(utcClock(Date.UTC(2026, 11, 8, 3, 4, 5))).toBe('03:04:05');
});

it('formatPower scales W → kW → MW and keeps missing as null', async () => {
  const { formatPower } = await import('./model');
  expect(formatPower(92.6)).toEqual({ value: '93', unit: 'W' });
  expect(formatPower(1278181)).toEqual({ value: '1.278,2', unit: 'kW' });
  expect(formatPower(12_500_000)).toEqual({ value: '12,50', unit: 'MW' });
  expect(formatPower(null)).toBeNull();
});

it('hashScale picks the unit from the largest point', async () => {
  const { hashScale } = await import('./model');
  expect(hashScale([51000, 52000])).toEqual({ div: 1000, unit: 'kH/s' });
  expect(hashScale([1.1e12, null])).toEqual({ div: 1e12, unit: 'TH/s' });
  expect(hashScale(undefined)).toEqual({ div: 1, unit: 'H/s' });
});
