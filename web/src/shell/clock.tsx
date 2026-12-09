import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

/**
 * Relógio de 1 s em contexto. Só quem chama useNowMs() redesenha a cada tick;
 * o Shell e as seções sem idade não. Fora de um provider, Date.now() no render.
 */
const ClockContext = createContext<number | null>(null);

export function ClockProvider({ children, intervalMs = 1000 }: { children: ReactNode; intervalMs?: number }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return <ClockContext.Provider value={nowMs}>{children}</ClockContext.Provider>;
}

export function useNowMs(): number {
  return useContext(ClockContext) ?? Date.now();
}
