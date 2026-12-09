import { describe, expect, it } from 'vitest';
import { MODULES } from '../nav/registry';
import { MIGRATED_KEYS } from './sections';

const migratedFiles = import.meta.glob<{ MIGRATED: readonly string[] }>('./*/migrated.ts', { eager: true });
const lazyFiles = import.meta.glob<{ views: Record<string, unknown> }>('./*/lazy.ts');

describe('sections', () => {
  it('every migrated key is a real registry section, and no key is listed twice', () => {
    const all = new Set(MODULES.flatMap((m) => m.sections.map((s) => `${m.id}/${s.id}`)));
    for (const k of MIGRATED_KEYS) expect(all.has(k), k).toBe(true);
    expect(new Set(MIGRATED_KEYS).size).toBe(MIGRATED_KEYS.length);
  });

  it('each module folder name is a registry module id', () => {
    const ids = new Set(MODULES.map((m) => m.id));
    for (const path of Object.keys(migratedFiles)) expect(ids.has(path.split('/')[1]), path).toBe(true);
  });

  it('every section in migrated.ts has a component in the same module lazy.ts', async () => {
    for (const [path, mod] of Object.entries(migratedFiles)) {
      const load = lazyFiles[path.replace('migrated.ts', 'lazy.ts')];
      expect(load, `${path} sem lazy.ts`).toBeDefined();
      const { views } = await load!();
      for (const s of mod.MIGRATED) expect(typeof views[s], `${path}: ${s}`).toBe('function');
    }
  });
});
