import { useId, useState, type ReactNode } from 'react';
import { Trace } from '../../mission/Trace';
import { formatAge } from '../../telemetry/freshness';
import { useNowMs } from '../../shell/clock';
import { useSessionChart } from './api';
import {
  CHART_FAILURE_TEXT,
  buildBestShare,
  buildBlockModel,
  buildCum,
  buildDist,
  buildSessionEvidence,
  buildSolo,
  chartFailure,
  diffText,
  durationText,
  pctText,
  simulateDifficultyShift,
  type BlockBase,
} from './model';
import { Assumptions, Cards, GateNotice, SnapshotSection, SourceAge } from './parts';

function Badge({ children }: { children: string }) {
  return <span className="modelos__badge">{children}</span>;
}

/* ───────────── Modelo de bloco (#block-hunt-panel) ───────────── */

function WhatIf({ base }: { base: BlockBase }) {
  const [pct, setPct] = useState(0);
  const id = useId();
  const sim = simulateDifficultyShift(base, pct);
  const has = base.netDiff != null;
  const cards = [
    { key: 'diff', label: 'Dificuldade simulada', value: has ? diffText(sim.netDiff) : null, detail: 'rede × (1 + variação)' },
    { key: 'p', label: 'P(bloco)/share simulada', value: has ? pctText(sim.pBlock) : null, detail: 'modelo, não promessa' },
    { key: 'interval', label: 'Intervalo médio simulado', value: has ? durationText(sim.expectedTime) : null, detail: 'não é prazo' },
    { key: 'cum', label: 'P(≥1) da sessão simulada', value: has ? pctText(sim.cumulativeP) : null, detail: 'mesmos shares observados' },
  ];
  return (
    <section className="modelos__sub" aria-labelledby={`${id}-t`}>
      <h3 className="modelos__subheading" id={`${id}-t`}>
        Simulação · variação da dificuldade
      </h3>
      <div className="modelos__slider">
        <label htmlFor={`${id}-r`}>Variação simulada da dificuldade da rede</label>
        <div className="modelos__range">
          <span aria-hidden="true">−50 %</span>
          <input
            id={`${id}-r`}
            type="range"
            min={-50}
            max={100}
            step={1}
            value={pct}
            onChange={(e) => setPct(Number(e.target.value))}
            aria-valuetext={`${pct > 0 ? '+' : ''}${pct} %`}
          />
          <span aria-hidden="true">+100 %</span>
        </div>
        <output className="modelos__badge" htmlFor={`${id}-r`}>
          {pct > 0 ? '+' : ''}
          {pct} %
        </output>
        {pct !== 0 ? (
          <button type="button" className="modelos__reset" onClick={() => setPct(0)}>
            voltar à dificuldade atual
          </button>
        ) : null}
      </div>
      <Cards cards={cards} label="Resultado da simulação" />
      <p className="painel__note">Simulação local · hashrate constante · mesma taxa de shares · nada é enviado ao servidor.</p>
    </section>
  );
}

export function ModeloDeBloco() {
  return (
    <SnapshotSection
      id="modelo-bloco"
      title="Modelo de bloco"
      snapshotKey="block_hunt"
      badge={(snap) => {
        const p = buildBlockModel(snap).base.pBlock;
        return <Badge>{p != null ? `${pctText(p)} modelada/share` : 'sem modelo/share'}</Badge>;
      }}
    >
      {(snap) => {
        const m = buildBlockModel(snap);
        return (
          <>
            {m.insufficient ? <p className="painel__note">{m.insufficient}</p> : null}
            <Cards cards={m.cards} label="Modelo de bloco" />
            <WhatIf base={m.base} />
          </>
        );
      }}
    </SnapshotSection>
  );
}

/* ───────────── Best-share vs alvo (#proximity-panel) ───────────── */

export function BestShare() {
  const nowMs = useNowMs();
  return (
    <SnapshotSection
      id="best-share"
      title="Best-share / alvo da rede"
      snapshotKey="proximity"
      badge={(snap) => {
        const b = buildBestShare(snap).badges;
        return (
          <span className="modelos__badges">
            <Badge>{b.pct ?? 'razão —'}</Badge>
            <Badge>{b.peak ? `pico ${b.peak}` : 'pico —'}</Badge>
            <Badge>{b.trend}</Badge>
          </span>
        );
      }}
    >
      {(snap) => {
        const m = buildBestShare(snap);
        return (
          <>
            {m.insufficient ? <p className="painel__note">{m.insufficient}</p> : null}
            <Cards cards={m.cards} label="Best-share e modelo" />
            <div className="modelos__ladder">
              <span className="modelos__label">Níveis da razão melhor share / alvo · % do alvo</span>
              {m.ladder.done.length || m.ladder.next ? (
                <ul className="modelos__steps">
                  {m.ladder.done.map((s) => (
                    <li key={s} data-done="true">
                      {s}
                    </li>
                  ))}
                  {m.ladder.next ? <li data-done="false">próximo nível {m.ladder.next}</li> : null}
                </ul>
              ) : (
                <span className="modelos__detail"> nenhum nível registrado</span>
              )}
            </div>
            <p className="painel__note">
              Razão = melhor dificuldade ÷ dificuldade da rede (histórico retido da conta). Não é progresso: um share
              passado não muda o próximo hash.
            </p>
            <section className="modelos__sub" aria-labelledby="best-share-calc">
              <h3 className="modelos__subheading" id="best-share-calc">
                Hashrate implícito de um share · por share
                {m.latestEstimated ? <span className="modelos__badge">estimado</span> : null}
              </h3>
              <p className="painel__note">
                Último share: {m.latestAt ? formatAge(Math.max(0, nowMs / 1000 - m.latestAt)) : '—'}
              </p>
              <Cards cards={m.latest} label="Último share" />
              <Cards cards={m.totals} label="Totais da sessão" />
              {m.ticker.length ? (
                <table className="wtable modelos__table">
                  <caption className="wtable__caption">Shares recentes · mais novo primeiro</caption>
                  <thead>
                    <tr>
                      <th scope="col">Quando</th>
                      <th scope="col">Dificuldade</th>
                      <th scope="col">Intervalo</th>
                      <th scope="col">Hashrate implícito</th>
                    </tr>
                  </thead>
                  <tbody>
                    {m.ticker.map((t, i) => (
                      <tr key={`${t.ts ?? 'x'}-${i}`}>
                        <td className="wtable__num">{t.ts ? formatAge(Math.max(0, nowMs / 1000 - t.ts)) : '—'}</td>
                        <td className="wtable__num">{t.diff}</td>
                        <td className="wtable__num">{t.gap}</td>
                        <td className="wtable__num">{t.hr}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="painel__empty">Aguardando shares da sessão.</p>
              )}
            </section>
          </>
        );
      }}
    </SnapshotSection>
  );
}

/* ───────────── P(≥1) da sessão (#chart-cumulative-p-panel) ───────────── */

function ChartShell({ id, title, badge, children }: { id: string; title: string; badge?: string; children: ReactNode }) {
  return (
    <div className="painel modelos">
      <section className="painel__band" aria-labelledby={`${id}-titulo`}>
        <div className="modelos__head">
          <h2 className="painel__heading" id={`${id}-titulo`}>
            {title}
          </h2>
          {badge ? <Badge>{badge}</Badge> : null}
        </div>
        {children}
        <Assumptions />
      </section>
    </div>
  );
}

export function Probabilidade() {
  const q = useSessionChart('cum_p');
  const failure = q.data ? null : chartFailure(q.error);
  const m = buildCum(q.data);
  return (
    <ChartShell id="cum-p" title="Estimativa P(≥1) da sessão · trabalho observado" badge={q.data ? (m.last ?? 'sem valor') : undefined}>
      {failure ? (
        <GateNotice gate={{ kind: failure === 'auth' ? 'auth' : failure === 'operator' ? 'tenant' : 'error', text: CHART_FAILURE_TEXT[failure] }} />
      ) : !q.data ? (
        <GateNotice gate={{ kind: 'loading', text: 'Carregando a série da sessão…' }} />
      ) : (
        <>
          {m.ts.length ? (
            <Trace label="P(≥1) estimada da sessão" unit="%" ts={m.ts} values={m.values} digits={6} />
          ) : (
            <p className="painel__empty">Nenhum share retido na sessão: a estimativa ainda não tem pontos.</p>
          )}
          <p className="painel__note">
            1−∏(1−pᵢ) sobre os shares retidos da sessão, com o p de cada share. Descreve o trabalho observado; não é
            progresso nem a chance do próximo hash.
          </p>
          <SourceAge source="série da sessão ao vivo (recebida)" observedAtSec={q.dataUpdatedAt / 1000} failed={q.isError} />
        </>
      )}
    </ChartShell>
  );
}

/* ───────────── Distribuição de dificuldade (#chart-share-dist-panel) ───────────── */

const HW = 300;
const HH = 80;

export function Distribuicao() {
  const q = useSessionChart('share_dist');
  const failure = q.data ? null : chartFailure(q.error);
  const m = buildDist(q.data);
  const max = Math.max(1, ...m.buckets.map((b) => b.count));
  const bw = m.buckets.length ? HW / m.buckets.length : HW;
  return (
    <ChartShell
      id="share-dist"
      title="Distribuição da dificuldade dos shares"
      badge={q.data ? `${m.count == null ? '—' : m.count} shares · alvo ${m.target ?? '—'}` : undefined}
    >
      {failure ? (
        <GateNotice gate={{ kind: failure === 'auth' ? 'auth' : failure === 'operator' ? 'tenant' : 'error', text: CHART_FAILURE_TEXT[failure] }} />
      ) : !q.data ? (
        <GateNotice gate={{ kind: 'loading', text: 'Carregando a distribuição…' }} />
      ) : (
        <>
          {m.status === 'ok' ? (
            <>
              <svg
                className="modelos__hist"
                viewBox={`0 0 ${HW} ${HH}`}
                preserveAspectRatio="none"
                role="img"
                aria-label={`Histograma de ${m.buckets.length} faixas de dificuldade${m.targetBucket != null ? `; alvo da rede na faixa ${m.targetBucket + 1}` : ''}`}
              >
                {m.buckets.map((b, i) => {
                  const h = (b.count / max) * (HH - 6);
                  return <rect key={i} className="modelos__bar" x={i * bw + 1} y={HH - h} width={Math.max(1, bw - 2)} height={h} />;
                })}
                {m.targetBucket != null ? (
                  <line className="modelos__target" x1={(m.targetBucket + 0.5) * bw} x2={(m.targetBucket + 0.5) * bw} y1={0} y2={HH} />
                ) : null}
              </svg>
              <table className="wtable modelos__table">
                <caption className="wtable__caption">Shares por faixa de dificuldade (início da faixa)</caption>
                <thead>
                  <tr>
                    <th scope="col">Faixa</th>
                    <th scope="col" className="wtable__num">
                      Shares
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {m.buckets.map((b, i) => (
                    <tr key={i} data-target={m.targetBucket === i ? 'true' : undefined}>
                      <th scope="row" className="wtable__name">
                        {b.label}
                        {m.targetBucket === i ? ' · alvo da rede' : ''}
                      </th>
                      <td className="wtable__num">{b.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <p className="painel__empty">Nenhum share válido retido na sessão.</p>
          )}
          <dl className="modelos__summary">
            {m.summary.map((s) => (
              <div key={s.key}>
                <dt>{s.label}</dt>
                <dd>{s.value ?? '—'}</dd>
              </div>
            ))}
          </dl>
          <p className="painel__note">
            A linha marca a dificuldade da rede (alvo de bloco) para comparação; um share abaixo dela não “chega perto”
            de um bloco.
          </p>
          <SourceAge source="shares da sessão ao vivo (recebidos)" observedAtSec={q.dataUpdatedAt / 1000} failed={q.isError} />
        </>
      )}
    </ChartShell>
  );
}

/* ───────────── Evidência da sessão (#session-evidence-panel) ───────────── */

export function Evidencia() {
  return (
    <SnapshotSection
      id="evidencia-sessao"
      title="Evidência da sessão"
      snapshotKey="proximity"
      badge={(snap) => <Badge>{buildSessionEvidence(snap).state}</Badge>}
    >
      {(snap) => {
        const m = buildSessionEvidence(snap);
        return (
          <>
            <Cards cards={m.cards} label="Evidência da sessão" />
            <p className="painel__note">
              Fonte: shares retidos da sessão. Evidência descritiva, não previsão nem garantia.
            </p>
          </>
        );
      }}
    </SnapshotSection>
  );
}

/* ───────────── Solo & stats (#solo-stats-panel) ───────────── */

export function Solo() {
  return (
    <SnapshotSection id="solo" title="Solo & stats" snapshotKey="proximity" badge={(snap) => <Badge>{buildSolo(snap).status}</Badge>}>
      {(snap) => <Cards cards={buildSolo(snap).cards} label="Solo e estatísticas" />}
    </SnapshotSection>
  );
}
