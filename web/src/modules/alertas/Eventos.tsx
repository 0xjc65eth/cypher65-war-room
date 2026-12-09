import { isAuthError } from '../../alerts/api';
import { useSnapshot } from '../../api/useSnapshot';
import { useNowMs } from '../../shell/clock';
import { formatAge, freshness } from '../../telemetry/freshness';
import { buildHighDiffs } from './eventosModel';
import '../painel/Painel.css';
import './Eventos.css';

/** /v3/alertas/eventos — maiores dificuldades por bloco (somente leitura). */
export function AlertasEventos() {
  const nowMs = useNowMs();
  const snap = useSnapshot();
  const m = buildHighDiffs(snap.data);
  const f = freshness(snap.data ? snap.data.ts : null, nowMs);
  const failed = snap.error != null;
  const ageState = f.state === 'live' && !failed ? 'live' : f.state === 'unknown' ? 'unknown' : 'stale';

  let body;
  if (!snap.data) {
    body = isAuthError(snap.error) ? (
      <p className="painel__empty" role="status">
        SEM AUTORIZAÇÃO · o snapshot exige login.{' '}
        <a className="painel__link" href="/">
          Entre no painel com sua conta
        </a>
        .
      </p>
    ) : snap.error ? (
      <p className="painel__empty" role="status">
        Não foi possível ler o snapshot. Nova tentativa automática no próximo ciclo.
      </p>
    ) : (
      <p className="painel__note" role="status">
        Carregando o snapshot…
      </p>
    );
  } else if (m.absence) {
    body = (
      <p className="painel__empty">
        {m.absence === 'operator'
          ? 'Eventos de dificuldade: dado do operador do servidor, fora do snapshot desta conta.'
          : 'Eventos de dificuldade: ausentes no snapshot do servidor.'}
      </p>
    );
  } else if (m.rows.length === 0) {
    body = <p className="painel__empty">Nenhum evento de dificuldade recebido da pool ainda.</p>;
  } else {
    body = (
      <div className="al-ev__wrap">
        <table className="wtable al-ev__table">
          <caption className="wtable__caption">
            Maior dificuldade por bloco na pool (API pública), até 20 · <span className="wtable__count">{m.rows.length}</span> evento
            {m.rows.length === 1 ? '' : 's'}
          </caption>
          <thead>
            <tr>
              <th scope="col">Bloco</th>
              <th scope="col">Endereço</th>
              <th scope="col" className="wtable__num">Dificuldade</th>
              <th scope="col">Quando</th>
              <th scope="col">Reivindicado</th>
            </tr>
          </thead>
          <tbody>
            {m.rows.map((r) => (
              <tr key={r.key}>
                <th scope="row" className="al-ev__mono">
                  {r.block ?? '—'}
                </th>
                <td className="al-ev__mono al-ev__addr">{r.address ?? '—'}</td>
                <td className="wtable__num">{r.difficulty ?? '—'}</td>
                <td>{r.tsSec == null ? '—' : formatAge(Math.max(0, Math.floor(nowMs / 1000 - r.tsSec)))}</td>
                <td>{r.claimed == null ? '—' : r.claimed ? 'sim' : 'não'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="painel al-ev">
      <section className="painel__band" aria-labelledby="al-ev-titulo">
        <div className="al-ev__head">
          <h2 className="painel__heading" id="al-ev-titulo">
            Eventos / shares
          </h2>
          {snap.data ? (
            <span className="al-ev__age" data-state={ageState}>
              {ageState === 'live' ? 'ao vivo' : ageState === 'unknown' ? 'idade desconhecida' : 'desatualizado'}
              {f.ageSec != null ? ` · snapshot ${formatAge(f.ageSec)}` : ''}
              {failed ? ' · última leitura falhou' : ''}
            </span>
          ) : null}
        </div>
        {body}
      </section>
    </div>
  );
}
