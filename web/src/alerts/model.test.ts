import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import { isAuthError, retryUnlessAuth } from './api';
import {
  NO_DEVICE,
  alertAge,
  applyFilters,
  countBySeverity,
  deviceLabel,
  deviceOptions,
  severityInfo,
  sortNewest,
  utcTimestamp,
} from './model';

const now = 1_800_000_000_000;
const nowSec = now / 1000;

describe('severityInfo', () => {
  it('maps backend severities to written labels and color keys', () => {
    expect(severityInfo('CRIT')).toEqual({ key: 'crit', label: 'CRÍTICO' });
    expect(severityInfo('CRITICAL')).toEqual({ key: 'crit', label: 'CRÍTICO' });
    expect(severityInfo('warn')).toEqual({ key: 'warn', label: 'ATENÇÃO' });
    expect(severityInfo('INFO').key).toBe('info');
    expect(severityInfo('GOLD').key).toBe('gold');
    expect(severityInfo('SUCCESS')).toEqual({ key: 'ok', label: 'OK' });
  });
  it('keeps unknown severities as raw text in a neutral color, missing as a dash', () => {
    expect(severityInfo('debug')).toEqual({ key: 'other', label: 'DEBUG' });
    expect(severityInfo(null)).toEqual({ key: 'other', label: '—' });
    expect(severityInfo('  ')).toEqual({ key: 'other', label: '—' });
  });
});

describe('time and age', () => {
  it('formats UTC timestamps from seconds and milliseconds', () => {
    expect(utcTimestamp(1_800_000_000)).toBe('2027-01-15 08:00:00 UTC');
    expect(utcTimestamp(1_800_000_000_000)).toBe('2027-01-15 08:00:00 UTC');
  });
  it('returns null for missing or invalid timestamps, never epoch 0', () => {
    expect(utcTimestamp(null)).toBeNull();
    expect(utcTimestamp(0)).toBeNull();
    expect(utcTimestamp('x')).toBeNull();
  });
  it('writes age without calling old alerts stale', () => {
    expect(alertAge(nowSec - 30, now)).toBe('há 30 s');
    expect(alertAge(nowSec - 7200, now)).toBe('há 2 h');
    expect(alertAge(null, now)).toBe('idade desconhecida');
    expect(alertAge(nowSec + 3600, now)).toBe('idade desconhecida');
  });
});

describe('filters', () => {
  const rows = [
    { id: 1, ts: nowSec - 10, severity: 'CRIT', device_id: 'casa-2' },
    { id: 2, ts: nowSec - 5, severity: 'CRITICAL', device_id: 'casa-1' },
    { id: 3, ts: null, severity: 'INFO', device_id: '' },
    { id: 4, ts: nowSec - 20, severity: 'WARN', device_id: null },
  ];
  it('treats CRIT and CRITICAL as one severity', () => {
    expect(applyFilters(rows, { severity: 'crit', device: 'all' }).map((r) => r.id)).toEqual([1, 2]);
  });
  it('filters by device, including rows without a device', () => {
    expect(applyFilters(rows, { severity: 'all', device: 'casa-1' }).map((r) => r.id)).toEqual([2]);
    expect(applyFilters(rows, { severity: 'all', device: NO_DEVICE }).map((r) => r.id)).toEqual([3, 4]);
  });
  it('lists device options alphabetically and flags rows without device', () => {
    expect(deviceOptions(rows)).toEqual({ devices: ['casa-1', 'casa-2'], hasNone: true });
    expect(deviceLabel('  ')).toBeNull();
  });
  it('sorts newest first with untimed rows last', () => {
    expect(sortNewest(rows).map((r) => r.id)).toEqual([2, 1, 4, 3]);
  });
  it('counts by severity key', () => {
    expect(countBySeverity(rows)).toEqual({ crit: 2, warn: 1, info: 1, gold: 0, ok: 0, other: 0 });
  });
});

describe('retry policy', () => {
  it('never retries 401/403 and retries other errors once', () => {
    expect(isAuthError(new ApiError(401))).toBe(true);
    expect(isAuthError(new ApiError(403))).toBe(true);
    expect(retryUnlessAuth(0, new ApiError(401))).toBe(false);
    expect(retryUnlessAuth(0, new ApiError(500))).toBe(true);
    expect(retryUnlessAuth(1, new TypeError('network'))).toBe(false);
  });
});
