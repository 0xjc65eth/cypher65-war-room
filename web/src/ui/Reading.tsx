import { useNowMs } from '../shell/clock';
import { formatAge, freshness, type FreshState } from '../telemetry/freshness';
import './Reading.css';

export interface ReadingProps {
  label: string;
  value: string | null;
  unit?: string;
  /** Horário da fonte desta leitura (unix s), não necessariamente o do snapshot. */
  observedAtSec?: number | null;
  /** Instante de referência (ms). Ausente: o relógio de 1 s do ClockProvider. */
  nowMs?: number;
  /** A fonte sinalizou dado de reserva (ex.: worker._stale): nunca "ao vivo". */
  forceStale?: boolean;
  /** O último poll falhou: o valor é a última leitura recebida, nunca "ao vivo". */
  lastKnown?: boolean;
  /** Linha de contexto: fonte, escopo ou o motivo de não haver valor. */
  note?: string;
}

export type ReadingState = FreshState | 'none';

const STATE_TEXT: Record<FreshState, string> = {
  live: 'ao vivo',
  stale: 'desatualizado',
  unknown: 'sem horário',
};

export interface ReadingStateInput {
  hasValue: boolean;
  observedAtSec?: number | null;
  nowMs: number;
  forceStale?: boolean;
  lastKnown?: boolean;
}

/**
 * Estado de uma leitura. Precedência (cada ramo testado em Reading.test.tsx):
 * 1. sem valor -> "sem valor" (neutro), qualquer que seja o horário;
 * 2. último poll falhou -> "última leitura" + idade;
 * 3. fonte marcada como reserva -> "desatualizado" + idade;
 * 4. senão, a idade da fonte decide (ao vivo / desatualizado / sem horário).
 * Compartilhado com as linhas da tabela do Painel.
 */
export function readingState({ hasValue, observedAtSec, nowMs, forceStale, lastKnown }: ReadingStateInput): {
  state: ReadingState;
  text: string;
  ageSec: number | null;
} {
  const fresh = freshness(observedAtSec, nowMs);
  if (!hasValue) return { state: 'none', text: 'sem valor', ageSec: fresh.ageSec };
  if (lastKnown) return { state: fresh.state === 'unknown' ? 'unknown' : 'stale', text: 'última leitura', ageSec: fresh.ageSec };
  if (forceStale && fresh.state === 'live') return { state: 'stale', text: STATE_TEXT.stale, ageSec: fresh.ageSec };
  return { state: fresh.state, text: STATE_TEXT[fresh.state], ageSec: fresh.ageSec };
}

export function Reading({ label, value, unit, observedAtSec, nowMs, forceStale, lastKnown, note }: ReadingProps) {
  const clockMs = useNowMs();
  const { state, text: stateText, ageSec } = readingState({
    hasValue: value != null,
    observedAtSec,
    nowMs: nowMs ?? clockMs,
    forceStale,
    lastKnown,
  });
  return (
    <div className={`reading reading--${state}`}>
      <div className="reading__label">{label}</div>
      <div className="reading__value">
        <span className="reading__number">{value ?? '—'}</span>
        {value != null && unit ? <span className="reading__unit"> {unit}</span> : null}
      </div>
      <div className="reading__meta">
        <span className="reading__state">{stateText}</span>
        {state === 'none' ? null : <span className="reading__age">{formatAge(ageSec)}</span>}
      </div>
      {note ? <div className="reading__note">{note}</div> : null}
    </div>
  );
}
