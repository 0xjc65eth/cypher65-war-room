// Modelo de "Reportado vs pool" (somente leitura). Origem no legado:
// templates/dashboard.html#hr-compare-panel e renderComparison em
// static/src/42-probability.js. O legado mostra só o hashrate reportado do
// worker: o observado pela pool exige o mesmo worker, a mesma janela e a mesma
// dificuldade de share, e o ticker atual não traz essa evidência. Logo:
// observado e desvio ficam "—" com o motivo, nunca calculados.
import type { Snapshot } from '../../api/types';
import { workerSourceStale } from '../../shell/status';
import { formatHashrate, toFiniteNumber } from '../../ui/format';
import { flagged, isObj } from './common';

export interface ComparacaoModel {
  reported: { value: string; unit: string } | null;
  reportedNote: string;
  observedAtSec: number | null;
  forceStale: boolean;
  badge: string;
  status: string;
  reason: string;
}

export const NOT_COMPARABLE_REASON =
  'A comparação exige o mesmo worker, a mesma janela de medição e a mesma dificuldade de share atribuída. O ticker de shares atual não fornece essa evidência.';

export function buildComparacao(snap: Snapshot | undefined, lastKnown: boolean): ComparacaoModel {
  const worker = snap && isObj(snap.worker) ? snap.worker : null;
  const reported = worker ? formatHashrate(worker.hashrate) : null;
  let reportedNote: string;
  if (!snap) reportedNote = lastKnown ? 'nenhuma resposta do servidor ainda' : 'aguardando o primeiro snapshot';
  else if (!worker) reportedNote = snap.tenant_scope ? 'worker da pool fora do escopo desta conta' : 'a pool não informou o worker selecionado';
  else reportedNote = reported ? 'hashrate informado pelo worker' : 'hashrate não informado';
  return {
    reported,
    reportedNote,
    observedAtSec: snap ? toFiniteNumber(snap.ts) : null,
    forceStale: snap ? flagged(snap.pool) || workerSourceStale(snap) : false,
    badge: 'NÃO COMPARÁVEL',
    status: 'Janela equivalente indisponível',
    reason: NOT_COMPARABLE_REASON,
  };
}
