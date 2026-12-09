import { useSnapshot } from '../../api/useSnapshot';
import { useNowMs } from '../../shell/clock';
import { STALE_AFTER_SEC, formatAge, freshness } from '../../telemetry/freshness';
import { readingState } from '../../ui/Reading';
import { XRAY_STATE_LABEL, buildRaioX, type XRayRow } from './raioXModel';
import '../painel/Painel.css';
import './Equipamentos.css';

function Card({ w, nowMs }: { w: XRayRow; nowMs: number }) {
  const shareAge = w.lastShareAtSec == null ? null : freshness(w.lastShareAtSec, nowMs).ageSec;
  const shareOld = shareAge != null && shareAge > STALE_AFTER_SEC;
  const fields: [string, string | null][] = [
    ['Hashrate', w.hashrate],
    ['Melhor share', w.best],
    ['Temperatura', w.temperature],
    ['Eficiência', w.efficiency],
    ['Tempo ligado', w.uptime],
  ];
  return (
    <li className="equip__card" data-state={w.state}>
      <div className="equip__card-head">
        <span className="equip__dot" data-state={w.state} aria-hidden="true" />
        <strong className="equip__name">{w.name}</strong>
        <span className="equip__status" data-state={w.state}>
          {XRAY_STATE_LABEL[w.state]}
        </span>
      </div>
      <dl className="equip__fields">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value ?? '—'}</dd>
          </div>
        ))}
        <div>
          <dt>Última share</dt>
          <dd>
            {shareAge == null ? '—' : formatAge(shareAge)}
            {shareOld ? <span className="equip__flag"> sem share recente</span> : null}
          </dd>
        </div>
      </dl>
      {w.state === 'nodata' ? <p className="equip__muted">sem hashrate informado pela pool</p> : null}
    </li>
  );
}

/** /v3/equipamentos/raio-x — workers informados pela pool (snapshot.all_workers). */
export function EquipRaioX() {
  const nowMs = useNowMs();
  const snap = useSnapshot();
  const lastKnown = snap.error != null;
  const m = buildRaioX(snap.data, lastKnown);
  const st = readingState({
    hasValue: m.rows.length > 0,
    observedAtSec: m.observedAtSec,
    nowMs,
    forceStale: m.forceStale,
    lastKnown,
  });
  return (
    <div className="painel equip">
      <section className="painel__band" aria-labelledby="raiox-titulo">
        <div className="equip__head">
          <h2 className="painel__heading" id="raiox-titulo">
            Raio-X · workers da pool
          </h2>
          {m.rows.length ? (
            <span className="equip__fresh" data-state={st.state}>
              {st.text} · {formatAge(st.ageSec)}
            </span>
          ) : null}
        </div>
        {m.rows.length ? (
          <>
            <p className="equip__summary">
              <span data-key="count">{m.rows.length} workers</span> · <span data-key="online">{m.online} com hashrate</span> ·{' '}
              <span data-key="total">{m.totalHashrate ?? '—'}</span>
              {m.unknownHashrate ? ` · ${m.unknownHashrate} sem hashrate informado (fora da soma)` : ''}
            </p>
            <ul className="equip__cards" aria-label="Workers informados pela pool">
              {m.rows.map((w) => (
                <Card key={w.key} w={w} nowMs={nowMs} />
              ))}
            </ul>
            <p className="painel__note">
              Valores individuais informados pela pool neste snapshot. Hashrate ausente não é tratado como zero.
            </p>
          </>
        ) : (
          <p className="painel__empty" role="status">
            {m.emptyReason}
          </p>
        )}
      </section>
    </div>
  );
}
