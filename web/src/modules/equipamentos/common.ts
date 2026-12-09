// Utilidades puras compartilhadas pelas seções de Equipamentos.
import type { Failure } from './api';

export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A fonte do snapshot veio de cache/reserva (stale ou _stale). */
export const flagged = (v: unknown) => isObj(v) && (v.stale === true || v._stale === true);

/** Primeiro texto não vazio entre as chaves (o legado aceita variações de API). */
export function firstText(o: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return null;
}

/** Primeiro valor presente (não null/undefined/'') entre as chaves. */
export function firstValue(o: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    const v = o[k];
    if (v !== null && v !== undefined && v !== '') return v;
  }
  return null;
}

/** Textos fixos de cada estado de leitura de uma fonte autenticada. */
export const STATE_TEXT = {
  auth: 'SEM AUTORIZAÇÃO · entre no painel com sua conta para ver os dados desta conta.',
  error: 'Fonte indisponível: o servidor não respondeu a esta leitura. Nenhum valor foi presumido.',
  loading: 'Carregando dados reais…',
  lastKnown: 'Última leitura: a atualização mais recente falhou. Os valores abaixo são os últimos recebidos.',
} as const;

export function failureText(f: Exclude<Failure, null>): string {
  return f === 'auth' ? STATE_TEXT.auth : STATE_TEXT.error;
}
