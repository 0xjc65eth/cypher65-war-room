import type { Snapshot } from '../api/types';
import { formatAge } from '../telemetry/freshness';
import { Reading } from '../ui/Reading';
import { useNowMs } from './clock';
import { deriveStatus, type Sourced, type Verdict } from './status';

export interface StatusStripProps {
  snapshot: Snapshot | undefined;
  connectionError: boolean;
}

const VERDICT_TONE: Record<Verdict, 'ok' | 'warn' | 'down' | 'neutral'> = {
  'Sem conexão': 'down',
  'Aguardando dados': 'neutral',
  'Dados desatualizados': 'warn',
  'Sem worker na pool': 'warn',
  'Hashrate não informado': 'warn',
  Minerando: 'ok',
  Ocioso: 'warn',
};

export function StatusStrip({ snapshot, connectionError }: StatusStripProps) {
  // Veredito, temperatura máxima e idade da última share dependem do relógio.
  const nowMs = useNowMs();
  const model = deriveStatus(snapshot, nowMs, { connectionError });
  // Cada leitura carrega o horário e a marca de reserva da própria fonte.
  const meta = (r: Sourced<unknown>) => ({
    observedAtSec: r.observedAtSec,
    forceStale: r.forceStale,
    lastKnown: model.lastKnown,
    nowMs,
  });
  const { hashrate, workers, maxTempC, lastShareAgeSec } = model;
  return (
    <section className="strip" aria-label="Estado da operação">
      <div className={`strip__verdict strip__verdict--${VERDICT_TONE[model.verdict]}`}>
        <div className="strip__label">Veredito</div>
        <div className="strip__verdict-text">{model.verdict}</div>
      </div>
      <Reading label="Hashrate" value={hashrate.value?.value ?? null} unit={hashrate.value?.unit} {...meta(hashrate)} />
      {/* all_workers inclui workers ociosos: o rótulo não afirma "ativos". */}
      <Reading label="Workers" value={workers.value == null ? null : String(workers.value)} {...meta(workers)} />
      <Reading
        label="Temperatura máxima"
        value={maxTempC.value == null ? null : maxTempC.value.toFixed(1)}
        unit="°C"
        {...meta(maxTempC)}
      />
      <Reading
        label="Última share"
        value={lastShareAgeSec.value == null ? null : formatAge(lastShareAgeSec.value)}
        {...meta(lastShareAgeSec)}
      />
    </section>
  );
}
