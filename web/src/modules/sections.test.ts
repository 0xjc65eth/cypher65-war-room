import { describe, expect, it } from 'vitest';
import { MODULES } from '../nav/registry';
import { MIGRATED_KEYS } from './sections';

describe('sections', () => {
  it('every migrated key is a real registry section', () => {
    const all = new Set(MODULES.flatMap((m) => m.sections.map((s) => `${m.id}/${s.id}`)));
    for (const k of MIGRATED_KEYS) expect(all.has(k), k).toBe(true);
  });
  it('lazy painel module exports estado', async () => {
    const m = await import('./painel/lazy');
    expect(typeof m.views.estado).toBe('function');
  });
});
