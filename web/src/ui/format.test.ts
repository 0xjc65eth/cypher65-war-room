import { describe, expect, it } from 'vitest';
import { formatHashrate, toFiniteNumber } from './format';

describe('formatHashrate', () => {
  it('scales H/s like the legacy fmt.hashrate', () => {
    expect(formatHashrate(1.2e12)).toEqual({ value: '1,20', unit: 'TH/s' });
    expect(formatHashrate(512e12)).toEqual({ value: '512,0', unit: 'TH/s' });
    expect(formatHashrate(999)).toEqual({ value: '999,0', unit: 'H/s' });
    expect(formatHashrate(5e21)).toEqual({ value: '5.000,0', unit: 'EH/s' });
  });
  it('keeps zero as a real reading', () => {
    expect(formatHashrate(0)).toEqual({ value: '0,00', unit: 'H/s' });
  });
  it('accepts numeric strings', () => {
    expect(formatHashrate('2000000000')).toEqual({ value: '2,00', unit: 'GH/s' });
  });
  it('returns null for absent, negative or non-finite input', () => {
    for (const v of [undefined, null, '', ' ', 'abc', -1, Number.NaN, Infinity, true, {}]) {
      expect(formatHashrate(v)).toBeNull();
    }
  });
});

describe('toFiniteNumber', () => {
  it('applies bounds', () => {
    expect(toFiniteNumber(70, -40, 150)).toBe(70);
    expect(toFiniteNumber(151, -40, 150)).toBeNull();
    expect(toFiniteNumber('-41', -40, 150)).toBeNull();
  });
});
