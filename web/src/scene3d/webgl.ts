// Detecção de WebGL sem importar three: fica no chunk principal e decide se o
// alternador pode mostrar o 3D. Sem WebGL a tela continua no 2D com uma nota.
let cached: boolean | null = null;

export function hasWebGL(): boolean {
  if (cached != null) return cached;
  try {
    if (typeof document === 'undefined') return (cached = false);
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null;
    cached = gl != null;
    // Libera o contexto de teste na hora (navegadores limitam contextos vivos).
    gl?.getExtension?.('WEBGL_lose_context')?.loseContext();
  } catch {
    cached = false;
  }
  return cached;
}

/** Só para testes. */
export function resetWebGLCache(): void {
  cached = null;
}

export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  } catch {
    return false;
  }
}

/** Celular ou aparelho fraco: sem sombra em tempo real (adendo 3D §2). */
export function isLowPower(): boolean {
  if (typeof window === 'undefined') return true;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches === true;
  const narrow = window.innerWidth < 768;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : undefined;
  return coarse || narrow || (typeof cores === 'number' && cores <= 4);
}
