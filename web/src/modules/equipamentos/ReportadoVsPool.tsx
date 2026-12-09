import { useSnapshot } from '../../api/useSnapshot';
import { Reading } from '../../ui/Reading';
import { buildComparacao } from './comparacaoModel';
import { Badge } from './parts';
import '../painel/Painel.css';
import './Equipamentos.css';

/** /v3/equipamentos/reportado-vs-pool — nunca calcula um desvio sem janela equivalente. */
export function EquipReportadoVsPool() {
  const snap = useSnapshot();
  const lastKnown = snap.error != null;
  const m = buildComparacao(snap.data, lastKnown);
  return (
    <div className="painel equip">
      <section className="painel__band" aria-labelledby="cmp-titulo">
        <div className="equip__head">
          <h2 className="painel__heading" id="cmp-titulo">
            Hashrate · reportado vs pool
          </h2>
          <Badge tone="neutral">{m.badge}</Badge>
        </div>
        <div className="painel__readings">
          <Reading
            label="Worker (reportado)"
            value={m.reported?.value ?? null}
            unit={m.reported?.unit}
            observedAtSec={m.observedAtSec}
            forceStale={m.forceStale}
            lastKnown={lastKnown}
            note={m.reportedNote}
          />
          <Reading label="Pool (observado)" value={null} note="sem janela de medição equivalente" />
          <Reading label="Desvio" value={null} note="não calculado sem as duas medições" />
          <div className="equip__cell">
            <div className="equip__k">Status</div>
            <div className="equip__v" data-key="status">
              {m.status}
            </div>
          </div>
        </div>
        <p className="painel__note">{m.reason}</p>
      </section>
    </div>
  );
}
