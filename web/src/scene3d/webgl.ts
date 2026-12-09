// Detecção de WebGL sem importar three: fica no chunk principal e decide se o
// alternador pode mostrar o 3D. Sem WebGL a tela continua no 2D com uma nota.
let cached: boolean | null = null;
let renderer = '';

/** Renderizadores por software (GPU na lista negra, VMs): cada quadro custa segundos. */
const SOFTWARE_RE = /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen/i;

export function hasWebGL(): boolean {
  if (cached != null) return cached;
  try {
    if (typeof document === 'undefined') return (cached = false);
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null;
    cached = gl != null;
    try {
      const info = gl?.getExtension?.('WEBGL_debug_renderer_info');
      const raw = info ? gl?.getParameter?.(info.UNMASKED_RENDERER_WEBGL) : gl?.getParameter?.(0x1f01 /* RENDERER */);
      renderer = typeof raw === 'string' ? raw : '';
    } catch {
      renderer = '';
    }
    // Libera o contexto de teste na hora (navegadores limitam contextos vivos).
    gl?.getExtension?.('WEBGL_lose_context')?.loseContext();
  } catch {
    cached = false;
  }
  return cached;
}

/** WebGL existe, mas por software (ex.: SwiftShader): a cena entra no modo mais leve. */
export function isSoftwareRenderer(): boolean {
  hasWebGL();
  return SOFTWARE_RE.test(renderer);
}

/**
 * Avisa quando o contexto WebGL se perde de verdade. Devolve o desligador: chamado no
 * unmount, o próprio forceContextLoss() do R3F (que dispara webglcontextlost depois)
 * não vira um falso "Vista 3D falhou".
 */
export function watchContextLoss(el: EventTarget, onLost: () => void): () => void {
  let active = true;
  const handler = (ev: Event) => {
    ev.preventDefault();
    if (active) onLost();
  };
  el.addEventListener('webglcontextlost', handler);
  return () => {
    active = false;
    el.removeEventListener('webglcontextlost', handler);
  };
}

/** Só para testes. */
export function resetWebGLCache(): void {
  cached = null;
  renderer = '';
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
