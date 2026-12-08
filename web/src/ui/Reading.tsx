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
}

type ReadingState = FreshState | 'none';

const STATE_TEXT: Record<FreshState, string> = {
  live: 'ao vivo',
  stale: 'desatualizado',
  unknown: 'sem horário',
};

/**
 * Precedência do estado (cada ramo testado em Reading.test.tsx):
 * 1. sem valor -> "sem valor" (neutro), qualquer que seja o horário;
 * 2. último poll falhou -> "última leitura" + idade;
 * 3. fonte marcada como reserva -> "desatualizado" + idade;
 * 4. senão, a idade da fonte decide (ao vivo / desatualizado / sem horário).
 */
export function Reading({ label, value, unit, observedAtSec, nowMs, forceStale, lastKnown }: ReadingProps) {
  const clockMs = useNowMs();
  const fresh = freshness(observedAtSec, nowMs ?? clockMs);
  let state: ReadingState = fresh.state;
  let stateText = STATE_TEXT[fresh.state];
  if (value == null) {
    state = 'none';
    stateText = 'sem valor';
  } else if (lastKnown) {
    state = fresh.state === 'unknown' ? 'unknown' : 'stale';
    stateText = 'última leitura';
  } else if (forceStale && fresh.state === 'live') {
    state = 'stale';
    stateText = STATE_TEXT.stale;
  }
  return (
    <div className={`reading reading--${state}`}>
      <div className="reading__label">{label}</div>
      <div className="reading__value">
        <span className="reading__number">{value ?? '—'}</span>
        {value != null && unit ? <span className="reading__unit"> {unit}</span> : null}
      </div>
      <div className="reading__meta">
        <span className="reading__state">{stateText}</span>
        {state === 'none' ? null : <span className="reading__age">{formatAge(fresh.ageSec)}</span>}
      </div>
    </div>
  );
}
