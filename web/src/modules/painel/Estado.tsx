import { Link } from 'react-router';
import { ApiError } from '../../api/client';
import { useFleetHealth } from '../../api/fleet';
import { useSnapshot } from '../../api/useSnapshot';
import { useNowMs } from '../../shell/clock';
import { EVIDENCE_STATUS_TEXT, buildEstado, type EstadoCard, type FleetFailure } from './estadoModel';
import './Painel.css';
import './Estado.css';

function failureOf(error: unknown): FleetFailure {
  if (error == null) return null;
  return error instanceof ApiError && (error.status === 401 || error.status === 403) ? 'auth' : 'error';
}

function Card({ c }: { c: EstadoCard }) {
  return (
    <div className="estado__card" data-key={c.key}>
      <div className="estado__label">{c.label}</div>
      <div className="estado__value">
        {c.value ?? '—'}
        {c.value != null && c.unit ? <span className="estado__unit"> {c.unit}</span> : null}
      </div>
      <div className="estado__detail">{c.detail}</div>
    </div>
  );
}

/** /v3/painel/estado — somente leitura; a ação só navega para um diagnóstico. */
export function PainelEstado() {
  const nowMs = useNowMs();
  const snap = useSnapshot();
  const fleet = useFleetHealth();
  // Dado anterior continua na tela se um refetch falhar; o erro só vale sem dado.
  const failure = fleet.data ? null : failureOf(fleet.error);
  const m = buildEstado(snap.data, fleet.data, failure, Math.floor(nowMs / 1000));
  const href = m.action.href;
  return (
    <div className="painel estado" data-tone={m.tone} aria-busy={m.loading}>
      <section className="painel__band" aria-labelledby="estado-titulo">
        <div className="estado__head">
          <h2 className="painel__heading" id="estado-titulo">
            Operação / ASICs
          </h2>
          <span className="estado__badge" data-tone={m.tone}>
            {m.overall}
          </span>
        </div>
        <div className="estado__grid">
          {m.cards.map((c) => (
            <Card key={c.key} c={c} />
          ))}
          <div className="estado__card estado__card--action" data-key="action">
            <div className="estado__label">Próxima ação segura</div>
            <div className="estado__value estado__value--action">{m.action.title}</div>
            <div className="estado__detail">
              {href ? (
                href.startsWith('/v3/') ? (
                  <Link className="painel__link" to={href.slice(3)}>
                    abrir diagnóstico
                  </Link>
                ) : (
                  <a className="painel__link" href={href}>
                    entrar no painel
                  </a>
                )
              ) : (
                'só orientação'
              )}{' '}
              · nenhum comando é executado
            </div>
          </div>
        </div>
        <p className="estado__state" role="status">
          {m.stateText}
        </p>
      </section>

      <section className="painel__band" aria-labelledby="estado-evidencia">
        <h2 className="painel__heading" id="estado-evidencia">
          Evidência da operação
        </h2>
        {m.evidence ? (
          <>
            <p className="painel__note">{m.evidence.coverage}</p>
            <div className="estado__domains">
              {m.evidence.domains.map((d) => (
                <article key={d.id} className="estado__domain" data-status={d.status}>
                  <div className="estado__domain-head">
                    <strong>{d.label}</strong>
                    <span className="estado__domain-status">{EVIDENCE_STATUS_TEXT[d.status]}</span>
                  </div>
                  {d.signals.map((s) => (
                    <p key={s.name} className="estado__signal">
                      {s.name}: <strong>{s.value}</strong>
                      <small className="estado__prov">{s.provenance}</small>
                    </p>
                  ))}
                  {d.signals.length === 0 ? <p className="estado__missing">nenhum sinal observado</p> : null}
                  {d.missing.length ? <p className="estado__missing">faltam: {d.missing.join(', ')}</p> : null}
                </article>
              ))}
            </div>
            <p className="painel__note">{m.evidence.limits.join(' · ')}</p>
          </>
        ) : (
          <p className="painel__empty">
            {snap.data ? 'Resumo de evidência indisponível no backend.' : 'Aguardando o snapshot…'}
          </p>
        )}
      </section>
    </div>
  );
}
