import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasWebGL, isSoftwareRenderer, prefersReducedMotion, resetWebGLCache } from './webgl';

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

  it('flags software renderers (SwiftShader) for the light mode, not real GPUs', () => {
    const ctx = (name: string) =>
      ({
        getExtension: (e: string) => (e === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 37446 } : { loseContext() {} }),
        getParameter: () => name,
      }) as never;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)'));
    expect(isSoftwareRenderer()).toBe(true);
    resetWebGLCache();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'));
    expect(isSoftwareRenderer()).toBe(false);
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
