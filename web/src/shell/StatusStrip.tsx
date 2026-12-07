import { formatAge } from '../telemetry/freshness';
import { Reading } from '../ui/Reading';
import type { StatusModel, Verdict } from './status';

export interface StatusStripProps {
  model: StatusModel;
  observedAtSec?: number | null;
  nowMs: number;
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

export function StatusStrip({ model, observedAtSec, nowMs }: StatusStripProps) {
  const common = { observedAtSec, nowMs };
  return (
    <section className="strip" aria-label="Estado da operação">
      <div className={`strip__verdict strip__verdict--${VERDICT_TONE[model.verdict]}`}>
        <div className="strip__label">Veredito</div>
        <div className="strip__verdict-text">{model.verdict}</div>
      </div>
      <Reading label="Hashrate" value={model.hashrate?.value ?? null} unit={model.hashrate?.unit} {...common} />
      <Reading label="Workers ativos" value={model.workers == null ? null : String(model.workers)} {...common} />
      <Reading
        label="Temperatura máxima"
        value={model.maxTempC == null ? null : model.maxTempC.toFixed(1)}
        unit="°C"
        {...common}
      />
      <Reading
        label="Última share"
        value={model.lastShareAgeSec == null ? null : formatAge(model.lastShareAgeSec)}
        {...common}
      />
    </section>
  );
}
