import { Link } from 'react-router';
import { useSnapshot } from '../../api/useSnapshot';
import { Reading } from '../../ui/Reading';
import { buildFrota } from './frotaModel';
import '../painel/Painel.css';
import './Equipamentos.css';

/** /v3/equipamentos/frota — "Workers / pool": estado do worker e da frota, só leitura. */
export function EquipFrota() {
  const snap = useSnapshot();
  const m = buildFrota(snap.data, snap.error != null);
  return (
    <div className="painel equip">
      <section className="painel__band" aria-labelledby="frota-titulo">
        <h2 className="painel__heading" id="frota-titulo">
          Workers / pool
        </h2>
        {m.emptyReason ? (
          <p className="equip__state" data-state="error" role="status">
            {m.emptyReason}
          </p>
        ) : null}
        {m.scopeNote ? <p className="painel__note">{m.scopeNote}</p> : null}
        <div className="painel__readings">
          {m.readings.map((r) => (
            <Reading
              key={r.key}
              label={r.label}
              value={r.value}
              unit={r.unit}
              observedAtSec={r.observedAtSec}
              forceStale={r.forceStale}
              lastKnown={r.lastKnown}
              note={r.note}
            />
          ))}
        </div>
      </section>

      <section className="painel__band" aria-labelledby="frota-modelo">
        <h2 className="painel__heading" id="frota-modelo">
          Modelo estatístico
        </h2>
        <div className="painel__readings">
          <Reading
            label={m.probability.label}
            value={m.probability.value}
            unit={m.probability.unit}
            observedAtSec={m.probability.observedAtSec}
            forceStale={m.probability.forceStale}
            lastKnown={m.probability.lastKnown}
            note={m.probability.note}
          />
        </div>
        <p className="painel__note">
          Razão entre a dificuldade de share usada como base (indicada acima) e a dificuldade atual da rede, calculada pelo
          servidor. É um modelo, não uma medição. Shares passadas não aumentam a chance da próxima, e não há prazo para
          encontrar bloco.
        </p>
      </section>

      <nav className="painel__band" aria-labelledby="frota-detalhes">
        <h2 className="painel__heading" id="frota-detalhes">
          Detalhes
        </h2>
        <ul className="equip__links">
          <li>
            <Link className="painel__link" to="/equipamentos/raio-x">
              Raio-X dos workers da pool
            </Link>
          </li>
          <li>
            <Link className="painel__link" to="/equipamentos/dispositivos">
              Dispositivos SHA-256 cadastrados
            </Link>
          </li>
          <li>
            <Link className="painel__link" to="/analise/worker">
              Telemetria detalhada do worker principal
            </Link>
          </li>
        </ul>
      </nav>
    </div>
  );
}
