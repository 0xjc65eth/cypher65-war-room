import { useState } from 'react';
import { useSnapshot } from '../../api/useSnapshot';
import { useNowMs } from '../../shell/clock';
import { STALE_AFTER_SEC, formatAge, freshness } from '../../telemetry/freshness';
import { Reading, readingState } from '../../ui/Reading';
import { DEFAULT_DIR, derivePainel, sortWorkers, type PainelReading, type SortDir, type SortKey, type WorkerRow } from './derive';
import './Painel.css';

/**
 * Console da operação (somente leitura). Este componente não assina o relógio:
 * só as leituras e as células com idade redesenham a cada segundo.
 */

/** Leitura cujo valor é uma idade (última share): o único lugar que precisa do relógio para o valor. */
function AgeValueReading({ r }: { r: PainelReading }) {
  const nowMs = useNowMs();
  const age = r.valueAgeOfSec == null ? null : freshness(r.valueAgeOfSec, nowMs).ageSec;
  return <PlainReading r={{ ...r, value: age == null ? null : formatAge(age), valueAgeOfSec: undefined }} />;
}

function PlainReading({ r }: { r: PainelReading }) {
  return (
    <Reading
      label={r.label}
      value={r.value}
      unit={r.unit}
      observedAtSec={r.observedAtSec}
      forceStale={r.forceStale}
      lastKnown={r.lastKnown}
      note={r.note}
    />
  );
}

function PainelReadingView({ r }: { r: PainelReading }) {
  return r.valueAgeOfSec !== undefined ? <AgeValueReading r={r} /> : <PlainReading r={r} />;
}

function Readings({ title, items, id }: { title: string; items: PainelReading[]; id: string }) {
  return (
    <section className="painel__band" aria-labelledby={id}>
      <h2 className="painel__heading" id={id}>
        {title}
      </h2>
      <div className="painel__readings">
        {items.map((r) => (
          <PainelReadingView key={r.key} r={r} />
        ))}
      </div>
    </section>
  );
}

const COLUMNS: { key: SortKey; label: string; numeric: boolean }[] = [
  { key: 'name', label: 'Worker', numeric: false },
  { key: 'hashrate', label: 'Hashrate', numeric: true },
  { key: 'lastShare', label: 'Última share', numeric: true },
];

const ARIA_SORT: Record<SortDir, 'ascending' | 'descending'> = { asc: 'ascending', desc: 'descending' };

/**
 * Linha da tabela. O hashrate é o último valor que a pool informou no snapshot:
 * nunca "ao vivo" nem verde (o snapshot fresco não prova que o worker está
 * minerando). A última share tem frescor próprio: acima de STALE_AFTER_SEC
 * (150 s, o mesmo limite do resto da interface) fica em âmbar, com texto.
 */
function WorkerTableRow({ w }: { w: WorkerRow }) {
  const nowMs = useNowMs();
  const st = readingState({
    hasValue: w.hashrate != null,
    observedAtSec: w.observedAtSec,
    nowMs,
    forceStale: w.forceStale,
    lastKnown: w.lastKnown,
  });
  const source =
    st.state === 'live'
      ? { tone: 'neutral', text: `da pool · ${formatAge(st.ageSec)}` }
      : { tone: st.state, text: st.text };
  const shareAge = w.lastShareAtSec == null ? null : freshness(w.lastShareAtSec, nowMs).ageSec;
  const shareOld = shareAge != null && shareAge > STALE_AFTER_SEC;
  return (
    <tr>
      <th scope="row" className="wtable__name">
        {w.name}
      </th>
      <td className="wtable__num">
        <span className="wtable__value">
          {w.hashrate ? (
            <>
              {w.hashrate.value}
              <span className="wtable__unit"> {w.hashrate.unit}</span>
            </>
          ) : (
            '—'
          )}
        </span>
        <span className={`wtable__state wtable__state--${source.tone}`}>{source.text}</span>
      </td>
      <td className={`wtable__num${shareOld ? ' wtable__share--old' : ''}`}>
        {shareAge == null ? (
          '—'
        ) : (
          <>
            <span className="wtable__value">{formatAge(shareAge)}</span>
            {shareOld ? <span className="wtable__state wtable__state--stale">sem share recente</span> : null}
          </>
        )}
      </td>
    </tr>
  );
}

function WorkerTable({ rows, selectedNote }: { rows: WorkerRow[]; selectedNote: string | null | undefined }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'hashrate', dir: 'desc' });
  const choose = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: DEFAULT_DIR[key] }));
  const sorted = sortWorkers(rows, sort.key, sort.dir);
  return (
    <table className="wtable">
      <caption className="wtable__caption">
        {selectedNote === undefined ? (
          <>
            Workers da pool <span className="wtable__count">· {rows.length}</span>
          </>
        ) : (
          <>Worker selecionado{selectedNote ? ` · ${selectedNote}` : ''}</>
        )}
      </caption>
      <thead>
        <tr>
          {COLUMNS.map((c) => {
            const active = sort.key === c.key;
            return (
              <th
                key={c.key}
                scope="col"
                className={c.numeric ? 'wtable__num' : undefined}
                aria-sort={active ? ARIA_SORT[sort.dir] : undefined}
              >
                <button type="button" className="wtable__sort" onClick={() => choose(c.key)}>
                  {c.label}
                  <span className="wtable__arrow" aria-hidden="true">
                    {active ? (sort.dir === 'asc' ? '▲' : '▼') : ''}
                  </span>
                </button>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {sorted.map((w) => (
          <WorkerTableRow key={w.id} w={w} />
        ))}
      </tbody>
    </table>
  );
}

function usePainelModel() {
  const { data, error } = useSnapshot();
  return derivePainel(data, { connectionError: error != null });
}

/** /v3/painel/cotacoes: só a faixa de cotações. */
export function PainelCotacoes() {
  const model = usePainelModel();
  return (
    <div className="painel">
      <Readings title="Cotações" id="painel-cotacoes" items={model.cotacoes} />
    </div>
  );
}

/** /v3/painel/console */
export function PainelConsole() {
  const model = usePainelModel();
  return (
    <div className="painel">
      <Readings title="Cotações" id="painel-cotacoes" items={model.cotacoes} />
      <Readings title="Worker" id="painel-worker" items={model.kpis} />
      <section className="painel__band" aria-labelledby="painel-workers">
        <h2 className="painel__heading" id="painel-workers">
          Workers da pool
        </h2>
        <p className="painel__note">
          Valores individuais, como informados pela pool. A pool não informa temperatura nem potência.
          {model.unnamedWorkers > 0 ? ` ${model.unnamedWorkers} worker(s) sem nome não aparecem na tabela.` : ''}
        </p>
        {model.workers.length ? (
          <WorkerTable
            rows={model.workers}
            selectedNote={model.workersSource === 'selected' ? model.workersSourceNote : undefined}
          />
        ) : (
          <p className="painel__empty">Nenhum worker para mostrar: {model.workersEmptyReason}.</p>
        )}
      </section>
      <p className="painel__legacy">
        Telemetria local, histórico por equipamento e ações continuam no painel atual.{' '}
        <a className="painel__link" href="/#operation-console">
          Abrir no painel atual
        </a>
      </p>
    </div>
  );
}
