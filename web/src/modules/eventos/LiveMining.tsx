import { useSnapshot } from '../../api/useSnapshot';
import { useNowMs } from '../../shell/clock';
import { STALE_AFTER_SEC, formatAge } from '../../telemetry/freshness';
import { formatNumber } from '../../ui/format';
import { useFleetSummary } from './api';
import { sourceState } from './common';
import {
  bestShare,
  buildExceptions,
  buildKpis,
  buildNetwork,
  buildRows,
  buildTicker,
  tempBand,
  type Kpi,
  type WorkerRow,
} from './liveModel';
import { LegacyLink, SnapshotAge, SourceNote } from './Shared';
import '../painel/Painel.css';
import './Eventos.css';

const ANCHOR = 'live-mining-panel';
const dash = (v: string | null, unit?: string) => (v == null ? '—' : unit ? `${v} ${unit}` : v);
const n0 = (v: number | null) => (v == null ? '—' : formatNumber(v, 0));

function KpiCell({ k }: { k: Kpi }) {
  return (
    <div className="ev-cell" data-key={k.key}>
      <dt className="ev-cell__label">{k.label}</dt>
      <dd className="ev-cell__value">
        {k.value ?? '—'}
        {k.value != null && k.unit ? <span className="ev-unit"> {k.unit}</span> : null}
      </dd>
      <dd className="ev-cell__detail">{k.detail}</dd>
    </div>
  );
}

function ShareBar({ a, s, r }: { a: number | null; s: number | null; r: number | null }) {
  const total = (a ?? 0) + (s ?? 0) + (r ?? 0);
  if (!total) return <span className="ev-muted">sem shares registradas</span>;
  const wa = ((a ?? 0) / total) * 100;
  const ws = ((s ?? 0) / total) * 100;
  return (
    <svg className="ev-sharebar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
      <rect className="ev-sharebar__acc" x="0" y="0" width={wa} height="6" />
      <rect className="ev-sharebar__stale" x={wa} y="0" width={ws} height="6" />
      <rect className="ev-sharebar__rej" x={wa + ws} y="0" width={100 - wa - ws} height="6" />
    </svg>
  );
}

function Worker({ r }: { r: WorkerRow }) {
  const stale = r.telemetryAgeSec != null && r.telemetryAgeSec > STALE_AFTER_SEC;
  return (
    <article className="ev-worker" data-tone={r.tone} aria-labelledby={`ev-w-${r.id}`}>
      <header className="ev-worker__head">
        <h3 className="ev-worker__name" id={`ev-w-${r.id}`}>
          {r.name}
        </h3>
        <span className="ev-worker__status" data-tone={r.tone}>
          {r.statusText}
        </span>
      </header>
      <p className="ev-worker__model">
        {r.model || 'modelo não informado'}
        {r.agent ? ' · via agente' : ''}
      </p>
      <p className="ev-worker__hr">{dash(r.hashrate)}</p>
      <dl className="ev-worker__stats">
        <div>
          <dt>Temp.</dt>
          <dd data-band={tempBand(r.temp)}>{r.temp == null ? '—' : `${Math.round(r.temp)} °C`}</dd>
        </div>
        <div>
          <dt>Potência</dt>
          <dd>{r.power == null ? '—' : `${n0(r.power)} W`}</dd>
        </div>
        <div>
          <dt>Eficiência</dt>
          <dd>{r.eff == null ? '—' : `${formatNumber(r.eff, 1)} J/TH`}</dd>
        </div>
        <div>
          <dt>Ventoinha</dt>
          <dd>{r.fanRpm != null ? `${n0(r.fanRpm)} rpm` : r.fanPct != null ? `${n0(r.fanPct)} %` : '—'}</dd>
        </div>
        <div>
          <dt>Última share</dt>
          <dd>{r.lastShareAgeSec == null ? '—' : formatAge(r.lastShareAgeSec)}</dd>
        </div>
        <div>
          <dt>Latência</dt>
          <dd>{r.latencyMs == null ? '—' : `${n0(r.latencyMs)} ms`}</dd>
        </div>
        <div>
          <dt>Shares A/S/R</dt>
          <dd>
            {n0(r.shares.a)}/{n0(r.shares.s)}/{n0(r.shares.r)}
          </dd>
        </div>
        <div>
          <dt>{r.rejectIsHw ? 'Erro HW' : 'Rejeição'}</dt>
          <dd>{r.rejectPct == null ? '—' : `${formatNumber(r.rejectPct, 1)} %`}</dd>
        </div>
        <div>
          <dt>Saúde</dt>
          <dd>{r.health == null ? '—' : `${Math.round(r.health)}/100`}</dd>
        </div>
      </dl>
      <ShareBar {...r.shares} />
      <p className="ev-worker__age" data-stale={stale}>
        telemetria {r.telemetryAgeSec == null ? 'sem horário' : formatAge(r.telemetryAgeSec)}
        {stale ? ' · desatualizada' : ''}
      </p>
      {r.advice.length ? (
        <ul className="ev-worker__advice">
          {r.advice.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

/** /v3/eventos/live-mining — Central da frota (Fleet Command Center) em leitura; comandos ficam no painel atual. */
export function EventosLiveMining() {
  const nowMs = useNowMs();
  const nowSec = Math.floor(nowMs / 1000);
  const snap = useSnapshot();
  const summary = useFleetSummary();
  const fleetState = sourceState(summary.data, summary.error);
  const devices = Array.isArray(summary.data?.devices) ? summary.data.devices.filter((d) => d && typeof d.id === 'string' && d.id) : [];
  const rows = buildRows(devices, nowSec);
  const kpis = buildKpis(devices, rows);
  const exceptions = buildExceptions(rows);
  const best = bestShare(rows);
  const net = buildNetwork(snap.data);
  const ticker = buildTicker(snap.data);
  const fleetAgeSec = summary.dataUpdatedAt > 0 ? Math.max(0, Math.floor((nowMs - summary.dataUpdatedAt) / 1000)) : null;
  const badge =
    fleetState === 'ready'
      ? summary.error
        ? 'ÚLTIMA LEITURA'
        : rows.length
          ? 'AO VIVO'
          : 'SEM EQUIPAMENTOS'
      : fleetState === 'auth'
        ? 'SEM AUTORIZAÇÃO'
        : fleetState === 'error'
          ? 'INDISPONÍVEL'
          : 'CARREGANDO';

  return (
    <div className="painel ev" aria-busy={fleetState === 'loading'}>
      <section className="painel__band" aria-labelledby="ev-live-titulo">
        <div className="ev-head">
          <h2 className="painel__heading" id="ev-live-titulo">
            Central da frota
          </h2>
          <span className="ev-badge" data-tone={fleetState === 'ready' && !summary.error && rows.length ? 'ok' : 'mute'} role="status">
            {badge}
          </span>
          <span className="ev-count">
            {fleetState === 'ready' ? `${rows.length} worker${rows.length === 1 ? '' : 's'}` : '— workers'}
          </span>
        </div>
        <SourceNote state={fleetState} what="o resumo da frota">
          {fleetAgeSec != null ? (
            <p className="painel__note">
              Resumo da frota lido {formatAge(fleetAgeSec)}
              {summary.error ? ' · a última atualização falhou; mostrando a leitura anterior' : ''}.
            </p>
          ) : null}
          <dl className="ev-cells" aria-label="Indicadores da frota">
            {kpis.map((k) => (
              <KpiCell key={k.key} k={k} />
            ))}
          </dl>
          {exceptions.length ? (
            <div className="ev-exceptions" role="group" aria-label="Workers que precisam de atenção">
              <p className="ev-exceptions__label">
                {exceptions.length} worker{exceptions.length === 1 ? '' : 's'} precisa{exceptions.length === 1 ? '' : 'm'} de atenção
              </p>
              <ul className="ev-exceptions__list">
                {exceptions.map((e) => (
                  <li key={e.id} data-tone={e.tone}>
                    <strong>{e.name}</strong> · {e.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </SourceNote>
      </section>

      <section className="painel__band" aria-labelledby="ev-net-titulo">
        <div className="ev-head">
          <h2 className="painel__heading" id="ev-net-titulo">
            Rede e pool
          </h2>
          {snap.data ? <SnapshotAge ts={snap.data.ts} nowMs={nowMs} failed={snap.error != null} /> : null}
        </div>
        <SourceNote state={sourceState(snap.data, snap.error)} what="o snapshot">
          <dl className="ev-cells" aria-label="Rede e pool">
            {net.map((c) => (
              <div key={c.key} className="ev-cell" data-key={c.key}>
                <dt className="ev-cell__label">{c.label}</dt>
                <dd className="ev-cell__value">{c.value ?? '—'}</dd>
                <dd className="ev-cell__detail">{c.detail}</dd>
              </div>
            ))}
          </dl>
        </SourceNote>
      </section>

      {fleetState === 'ready' ? (
        <section className="painel__band" aria-labelledby="ev-workers-titulo">
          <h2 className="painel__heading" id="ev-workers-titulo">
            Workers · telemetria
          </h2>
          {rows.length === 0 ? (
            <p className="painel__empty">
              Nenhum worker cadastrado na frota. Cadastre equipamentos no painel atual. <LegacyLink anchor="axe-fleet-panel">Abrir AXE FLEET</LegacyLink>
            </p>
          ) : (
            <>
              <p className="painel__note">
                Problemas primeiro. Somente leitura: reiniciar, identificar, pausar ou retomar um equipamento é feito no painel atual.{' '}
                <LegacyLink anchor={ANCHOR} />
              </p>
              <div className="ev-workers">
                {rows.map((r) => (
                  <Worker key={r.id} r={r} />
                ))}
              </div>
              <h3 className="ev-subheading" id="ev-thermal-titulo">
                Mapa térmico
              </h3>
              <table className="wtable ev-thermal" aria-labelledby="ev-thermal-titulo">
                <caption className="wtable__caption">Temperaturas por worker em °C · ≤60 normal · 60–70 atenção · 70–80 quente · &gt;80 crítico</caption>
                <thead>
                  <tr>
                    <th scope="col">Worker</th>
                    <th scope="col" className="wtable__num">Geral</th>
                    <th scope="col" className="wtable__num">Chip</th>
                    <th scope="col" className="wtable__num">VR</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <th scope="row" className="wtable__name">
                        {r.name}
                      </th>
                      {[r.temp, r.chipTemp, r.vrTemp].map((t, i) => (
                        <td key={i} className="wtable__num" data-band={tempBand(t)}>
                          {t == null ? '—' : Math.round(t)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="ev-best">
                Melhor share da frota:{' '}
                {best ? (
                  <>
                    <strong>{best.value}</strong> · {best.worker} (reportado pelo firmware)
                  </>
                ) : (
                  '— · nenhum equipamento reportou'
                )}
              </p>
            </>
          )}
        </section>
      ) : null}

      <section className="painel__band" aria-labelledby="ev-ticker-titulo">
        <h2 className="painel__heading" id="ev-ticker-titulo">
          Shares recentes
        </h2>
        {!snap.data ? (
          <SourceNote state={sourceState(snap.data, snap.error)} what="o snapshot" />
        ) : ticker == null ? (
          <p className="painel__empty">Ticker de shares indisponível: o modelo de probabilidade não está no snapshot desta conta.</p>
        ) : ticker.length === 0 ? (
          <p className="painel__empty">Nenhuma share na sessão atual do servidor.</p>
        ) : (
          <ol className="ev-feed" aria-label="Shares recentes, mais novas primeiro">
            {ticker.map((t) => (
              <li key={t.key} className="ev-feed__row" data-severity="success">
                <span className="ev-feed__time">{t.time}</span>
                <span className="ev-feed__type">SHARE</span>
                <span className="ev-feed__msg">
                  {t.diff}
                  {t.gap ? ` · intervalo ${t.gap}` : ''}
                </span>
              </li>
            ))}
          </ol>
        )}
        <p className="painel__note">
          Até 12 shares do ticker do servidor (live-calc), horários locais.
        </p>
      </section>
    </div>
  );
}
