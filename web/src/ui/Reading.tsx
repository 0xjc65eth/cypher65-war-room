import { formatAge, freshness, type FreshState } from '../telemetry/freshness';
import './Reading.css';

export interface ReadingProps {
  label: string;
  value: string | null;
  unit?: string;
  observedAtSec?: number | null;
  nowMs?: number;
}

const STATE_TEXT: Record<FreshState, string> = {
  live: 'ao vivo',
  stale: 'desatualizado',
  unknown: 'sem horário',
};

export function Reading({ label, value, unit, observedAtSec, nowMs }: ReadingProps) {
  const { state, ageSec } = freshness(observedAtSec, nowMs ?? Date.now());
  return (
    <div className={`reading reading--${state}`}>
      <div className="reading__label">{label}</div>
      <div className="reading__value">
        <span className="reading__number">{value ?? '—'}</span>
        {value != null && unit ? <span className="reading__unit"> {unit}</span> : null}
      </div>
      <div className="reading__meta">
        <span className="reading__state">{STATE_TEXT[state]}</span>
        <span className="reading__age">{formatAge(ageSec)}</span>
      </div>
    </div>
  );
}
