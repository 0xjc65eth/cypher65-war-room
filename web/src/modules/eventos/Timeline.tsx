import { useSnapshot } from '../../api/useSnapshot';
import { useNowMs } from '../../shell/clock';
import { sourceState } from './common';
import { SnapshotAge, SourceNote, absenceText } from './Shared';
import { buildShares, buildStream, type StatCell, type TimelineEvent } from './timelineModel';
import '../painel/Painel.css';
import './Eventos.css';

function Cells({ cells, label }: { cells: StatCell[]; label: string }) {
  return (
    <dl className="ev-cells" aria-label={label}>
      {cells.map((c) => (
        <div key={c.key} className="ev-cell" data-key={c.key}>
          <dt className="ev-cell__label">{c.label}</dt>
          <dd className="ev-cell__value">{c.value ?? '—'}</dd>
          <dd className="ev-cell__detail">{c.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

function EventList({ events, label }: { events: TimelineEvent[]; label: string }) {
  return (
    <ol className="ev-feed" aria-label={label}>
      {events.map((e) => (
        <li key={e.key} className="ev-feed__row" data-severity={e.severity}>
          <span className="ev-feed__time">{e.time}</span>
          <span className="ev-feed__type">{e.type}</span>
          <span className="ev-feed__msg">{e.message}</span>
        </li>
      ))}
    </ol>
  );
}

/** /v3/eventos/shares — espelho de #timeline-panel (somente leitura). */
export function EventosShares() {
  const nowMs = useNowMs();
  const snap = useSnapshot();
  const state = sourceState(snap.data, snap.error);
  const m = buildShares(snap.data, Math.floor(nowMs / 1000));
  return (
    <div className="painel ev">
      <section className="painel__band" aria-labelledby="ev-shares-titulo">
        <div className="ev-head">
          <h2 className="painel__heading" id="ev-shares-titulo">
            Shares / atividade
          </h2>
          {snap.data ? <SnapshotAge ts={snap.data.ts} nowMs={nowMs} failed={snap.error != null} /> : null}
        </div>
        <SourceNote state={state} what="o snapshot">
          <Cells cells={m.badges} label="Sessão" />
          <Cells cells={m.stats} label="Janelas" />
          <h3 className="ev-subheading">Linha do tempo</h3>
          {m.absence ? (
            <p className="painel__empty">{absenceText(m.absence, 'A linha do tempo de shares')}</p>
          ) : m.events.length === 0 ? (
            <p className="painel__empty">Nenhum evento registrado ainda. Os eventos aparecem conforme a pool processa trabalho.</p>
          ) : (
            <EventList events={m.events} label="Eventos de share, mais novos primeiro" />
          )}
          <p className="painel__note">Eventos rastreados por diferença entre leituras da API pública da pool; horários locais.</p>
        </SourceNote>
      </section>
    </div>
  );
}

/** /v3/eventos/event-stream — espelho de #terminal-events-panel por polling do snapshot (sem SSE). */
export function EventosStream() {
  const nowMs = useNowMs();
  const snap = useSnapshot();
  const state = sourceState(snap.data, snap.error);
  const m = buildStream(snap.data);
  return (
    <div className="painel ev">
      <section className="painel__band" aria-labelledby="ev-stream-titulo">
        <div className="ev-head">
          <h2 className="painel__heading" id="ev-stream-titulo">
            Event stream
          </h2>
          <span className="ev-count" aria-label="eventos na lista">
            {m.source ? m.total : '—'}
          </span>
          {snap.data ? <SnapshotAge ts={snap.data.ts} nowMs={nowMs} failed={snap.error != null} /> : null}
        </div>
        <SourceNote state={state} what="o snapshot">
          {m.source === 'cycle' ? (
            <p className="painel__note">Eventos novos do último ciclo de polling do servidor (até 60), mais novos primeiro. Atualiza a cada 15 s.</p>
          ) : m.source === 'recent' ? (
            <p className="painel__note">Últimos eventos registrados no servidor (até 60), mais novos primeiro.</p>
          ) : null}
          {!m.source ? (
            <p className="painel__empty">{absenceText(m.absence, 'O fluxo de eventos')}</p>
          ) : m.events.length === 0 ? (
            <p className="painel__empty">Nenhum evento novo no último ciclo de polling.</p>
          ) : (
            <EventList events={m.events} label="Fluxo de eventos, mais novos primeiro" />
          )}
        </SourceNote>
      </section>
    </div>
  );
}
