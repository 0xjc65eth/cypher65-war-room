import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasWebGL, prefersReducedMotion, resetWebGLCache } from './webgl';

afterEach(() => {
  resetWebGLCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('hasWebGL', () => {
  it('is false when no context can be created (jsdom)', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(hasWebGL()).toBe(false);
  });

  it('is true when a webgl context exists, and releases it', () => {
    const lose = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      ((kind: string) => (kind === 'webgl2' ? { getExtension: () => ({ loseContext: lose }) } : null)) as never,
    );
    expect(hasWebGL()).toBe(true);
    expect(lose).toHaveBeenCalled();
  });

  it('is false when getContext throws', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(hasWebGL()).toBe(false);
  });
});

describe('prefersReducedMotion', () => {
  it('follows matchMedia when present', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') }));
    expect(prefersReducedMotion()).toBe(true);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect(prefersReducedMotion()).toBe(false);
  });
});
