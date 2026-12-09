import { describe, expect, it } from 'vitest';
import { formatDifficulty, formatHashrate, groupDigits, toFiniteNumber } from './format';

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

describe('formatDifficulty', () => {
  it('scales like the legacy fmt.diff (numbers and suffixed strings)', () => {
    expect(formatDifficulty(1.2e14)).toEqual({ value: '120', unit: 'T' });
    expect(formatDifficulty(4.5e9)).toEqual({ value: '4.50', unit: 'G' });
    expect(formatDifficulty(512)).toEqual({ value: '512', unit: '' });
    expect(formatDifficulty('4.5G')).toEqual({ value: '4.50', unit: 'G' });
    expect(formatDifficulty('1,5 M')).toEqual({ value: '1.50', unit: 'M' });
    expect(formatDifficulty('2000')).toEqual({ value: '2.00', unit: 'K' });
    expect(formatDifficulty(0)).toEqual({ value: '0', unit: '' });
  });
  it('returns null for absent, negative, non-finite or unparseable input', () => {
    for (const v of [undefined, null, '', 'n/a', '4.5Q', -1, Number.NaN, Infinity, {}]) {
      expect(formatDifficulty(v)).toBeNull();
    }
  });
});

describe('groupDigits', () => {
  it('groups integers with a narrow no-break space (unambiguous next to dot decimals)', () => {
    expect(groupDigits(900000)).toBe('900\u202f000');
    expect(groupDigits(95000.6)).toBe('95\u202f001');
    expect(groupDigits(999)).toBe('999');
    expect(groupDigits(1234567)).toBe('1\u202f234\u202f567');
  });
});
