import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiGet } from '../../api/client';
import { useSnapshot } from '../../api/useSnapshot';
import { Trace } from '../../mission/Trace';
import { findSection, legacyHref } from '../../nav/registry';
import { useNowMs } from '../../shell/clock';
import { formatAge, freshness } from '../../telemetry/freshness';
import {
  VENUE_STALE_SEC,
  buildMarket,
  buildMatrix,
  buildTrend,
  isAuthError,
  snapshotGate,
  type Card,
  type Gate,
  type TrendResponse,
} from './model';
import './HashMarket.css';

export const TREND_POLL_MS = 5 * 60 * 1000;
/** Mesmo limiar do SLI de frescor do mercado (routes/dashboard_routes.py, < 5 min). */
const MARKET_STALE_SEC = 300;

function retryUnlessAuth(failureCount: number, error: unknown): boolean {
  return !isAuthError(error) && failureCount < 1;
}

function legacy(sectionId: string): string {
  const f = findSection('hash-market', sectionId);
  return f ? legacyHref(f.section) : '/';
}

function GateNotice({ gate }: { gate: Gate }) {
  return (
    <div className="hm__gate" data-gate={gate.kind} role="status">
      <p className="painel__empty">{gate.text}</p>
      {gate.kind === 'auth' ? (
        <a className="painel__link" href="/">
          entrar no painel
        </a>
      ) : null}
    </div>
  );
}

function Age({ label, atSec, staleAfter, failed }: { label: string; atSec: number | null | undefined; staleAfter?: number; failed?: boolean }) {
  const nowMs = useNowMs();
  const f = freshness(atSec, nowMs, staleAfter);
  const state = failed ? 'última leitura' : f.state === 'live' ? 'atual' : f.state === 'stale' ? 'desatualizado' : 'sem horário';
  return (
    <span className="hm__age" data-state={failed ? 'stale' : f.state}>
      {label} {formatAge(f.ageSec)} · {state}
    </span>
  );
}

function Cards({ cards }: { cards: Card[] }) {
  return (
    <div className="hm__grid">
      {cards.map((c) => (
        <div key={c.key} className="hm__card" data-key={c.key}>
          <div className="hm__label">{c.label}</div>
          <div className="hm__value">{c.value ?? '—'}</div>
          <div className="hm__detail">{c.detail}</div>
        </div>
      ))}
    </div>
  );
}

function LegacyAction({ section, children }: { section: string; children: string }) {
  return (
    <p className="hm__legacy">
      <a className="painel__link" href={legacy(section)}>
        {children}
      </a>{' '}
      · a v3 é somente leitura: nada é comprado nem alugado aqui.
    </p>
  );
}

/* ───────────── Tendência 7 d (/api/market/trend) ───────────── */

function Trend() {
  const q = useQuery({
    queryKey: ['hash-market', 'trend'],
    queryFn: ({ signal }) => apiGet<TrendResponse>('/api/market/trend', { signal }),
    refetchInterval: TREND_POLL_MS,
    placeholderData: keepPreviousData,
    retry: retryUnlessAuth,
  });
  const r = q.data ? buildTrend(q.data) : null;
  return (
    <section className="hm__sub" aria-labelledby="hm-trend">
      <h3 className="hm__subheading" id="hm-trend">
        Tendência de preço (7 dias) · sats/TH/dia
      </h3>
      {!q.data ? (
        <GateNotice
          gate={
            q.error
              ? isAuthError(q.error)
                ? { kind: 'auth', text: 'SEM AUTORIZAÇÃO · entre no painel com sua conta para ver a tendência.' }
                : { kind: 'error', text: 'Histórico de preços indisponível no backend: nenhum valor exibido.' }
              : { kind: 'loading', text: 'Carregando preços retidos…' }
          }
        />
      ) : r?.kind === 'ok' ? (
        <>
          <div className="hm__traces">
            {r.series.map((s) => (
              <Trace key={s.provider} label={s.provider} unit="sats/TH/d" ts={s.ts} values={s.sats} digits={0} />
            ))}
          </div>
          <p className="hm__meta">
            {r.series.length} provedor{r.series.length === 1 ? '' : 'es'} com cotação nas últimas 48 h ·{' '}
            <Age label="consulta" atSec={q.data.updated_at ?? null} staleAfter={TREND_POLL_MS / 1000 + 60} failed={q.isError} />
          </p>
        </>
      ) : r?.kind === 'invalid' ? (
        <p className="painel__empty">As linhas retidas não têm horário ou preço utilizável: nenhum valor exibido.</p>
      ) : (
        <p className="painel__empty">Nenhum preço retido nos últimos 7 dias.</p>
      )}
    </section>
  );
}

/* ───────────── Mercado SHA-256 (#market-panel) ───────────── */

export function Mercado() {
  const nowMs = useNowMs();
  const snap = useSnapshot();
  const gate = snapshotGate(snap.data, snap.error);
  const m = snap.data ? buildMarket(snap.data) : null;
  return (
    <div className="painel hm">
      <section className="painel__band" aria-labelledby="hm-mercado">
        <div className="hm__head">
          <h2 className="painel__heading" id="hm-mercado">
            Hash market · SHA-256
          </h2>
          {m ? (
            <span className="hm__badges">
              <span className="hm__badge">melhor {m.badges.best ?? '—'}</span>
              <span className="hm__badge">{m.badges.count} venues</span>
              <span className="hm__badge" data-tone={m.regime.tone}>
                regime {m.regime.label}
              </span>
            </span>
          ) : null}
        </div>
        {gate || !m ? (
          <GateNotice gate={gate ?? { kind: 'loading', text: 'Carregando…' }} />
        ) : (
          <>
            <dl className="hm__facts">
              <div>
                <dt>Saúde dos provedores</dt>
                <dd>{m.health}</dd>
              </div>
              <div>
                <dt>Rankings</dt>
                <dd>{m.rankings}</dd>
              </div>
              <div>
                <dt>Idade dos dados</dt>
                <dd>
                  {m.cacheAge} · <Age label="mercado" atSec={m.updatedAt} staleAfter={MARKET_STALE_SEC} failed={snap.error != null} />
                  {m.cached ? ' · servido do cache' : ''}
                </dd>
              </div>
            </dl>
            <Cards cards={m.cards} />
            {m.rentVsOwn ? (
              <p className="painel__note">
                Aluguel vs próprio é uma comparação de modelo: o custo próprio usa eficiência e preço de energia
                configurados no servidor (padrão 30 J/TH, US$ 0,05/kWh e +15 % de hardware), não o seu custo real.
              </p>
            ) : null}
            {m.empty ? (
              <p className="painel__empty">{m.empty}</p>
            ) : (
              <div className="hm__tablewrap">
                <table className="hm__table">
                  <caption className="wtable__caption">
                    Venues por preço (cotações modeladas por último) ·{' '}
                    {m.capped ? `mostrando ${m.venues.length} de ${m.total}` : `${m.total} venues`}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Venue</th>
                      <th scope="col">BTC/PH/d</th>
                      <th scope="col">US$/TH/d</th>
                      <th scope="col">sats/TH·h</th>
                      <th scope="col">vs melhor</th>
                      <th scope="col">vs VWAP 4 h</th>
                      <th scope="col">Disponível</th>
                      <th scope="col">Razão de retorno modelada</th>
                      <th scope="col">Líquido modelado</th>
                      <th scope="col">Custo est.</th>
                      <th scope="col">Risco</th>
                      <th scope="col">Leitura</th>
                    </tr>
                  </thead>
                  <tbody>
                    {m.venues.map((v) => {
                      const f = freshness(v.fetchedAt, nowMs, VENUE_STALE_SEC);
                      return (
                        <tr key={v.key} data-estimated={v.estimated ? 'true' : undefined}>
                          <th scope="row" data-label="Venue">
                            <span className="hm__venue">{v.venue}</span>
                            {v.estimated ? <span className="hm__est"> modelada</span> : null}
                            <span className="hm__fresh" data-state={f.state}>
                              {v.fetchedAt == null ? 'sem horário' : `${formatAge(f.ageSec)}${f.state === 'stale' ? ' · desatualizada' : ''}`}
                            </span>
                          </th>
                          <td data-label="BTC/PH/d">{v.btcPh ?? '—'}</td>
                          <td data-label="US$/TH/d">{v.usdTh ?? '—'}</td>
                          <td data-label="sats/TH·h">{v.satsThH ?? '—'}</td>
                          <td data-label="vs melhor">{v.vsBest ?? '—'}</td>
                          <td data-label="vs VWAP 4 h">{v.vsVwap ?? '—'}</td>
                          <td data-label="Disponível">{v.available ?? '—'}</td>
                          <td data-label="Razão de retorno modelada">{v.ratio ?? '—'}</td>
                          <td data-label="Líquido modelado">{v.net ?? '—'}</td>
                          <td data-label="Custo est.">{v.cost ?? '—'}</td>
                          <td data-label="Risco">{v.tier}</td>
                          <td data-label="Leitura">{v.reading}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {m.notes.length ? (
              <section className="hm__sub" aria-labelledby="hm-notas">
                <h3 className="hm__subheading" id="hm-notas">
                  Notas sobre as fontes
                </h3>
                <ul className="hm__notes">
                  {m.notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              </section>
            ) : null}
            <p className="painel__note">
              Preços normalizados (BTC/PH/dia, sats/TH·h). Razão de retorno e líquido modelados usam a duração listada de
              cada oferta e a rede atual: são modelos, não retorno realizado nem lucro garantido. Confira preço, taxas e
              disponibilidade no provedor antes de contratar.
            </p>
            <p className="hm__meta">
              <Age label="snapshot" atSec={snap.data?.ts} failed={snap.error != null} />
            </p>
          </>
        )}
        <Trend />
        <LegacyAction section="mercado">Comprar ou alugar hashrate no painel atual</LegacyAction>
      </section>
    </div>
  );
}

/* ───────────── Matriz de decisão (#decision-matrix-panel) ───────────── */

export function Matriz() {
  const snap = useSnapshot();
  const gate = snapshotGate(snap.data, snap.error);
  const m = snap.data ? buildMatrix(snap.data) : null;
  const shownGate = gate ?? m?.gate ?? null;
  return (
    <div className="painel hm">
      <section className="painel__band" aria-labelledby="hm-matriz">
        <div className="hm__head">
          <h2 className="painel__heading" id="hm-matriz">
            Comparação / cenários
          </h2>
          {m && !shownGate ? (
            <span className="hm__badges">
              <span className="hm__badge">{m.best ? `maior líquido modelado: ${m.best === 'LEASE' ? 'ARRENDAMENTO' : m.best === 'RENTAL' ? 'ALUGUEL' : m.best}` : 'DADOS INSUFICIENTES'}</span>
              <span className="hm__badge">{m.breakeven ?? 'custo de equilíbrio do modelo —'}</span>
            </span>
          ) : null}
        </div>
        {shownGate || !m ? (
          <GateNotice gate={shownGate ?? { kind: 'loading', text: 'Carregando…' }} />
        ) : (
          <>
            <p className="hm__horizon">{m.horizon}</p>
            <div className="hm__grid">
              {m.strategies.map((s) => (
                <div key={s.key} className="hm__card" data-key={s.key}>
                  <div className="hm__label">{s.label}</div>
                  <div className="hm__value" data-available={s.primary.available}>
                    {s.primary.value}
                  </div>
                  <div className="hm__detail">
                    {s.primaryLabel}
                    {s.key === 'SOLO' ? ' · não é prazo' : ''} · custo direto {s.cost.value}
                  </div>
                  {s.extra.map((e) => (
                    <div key={e.label} className="hm__detail">
                      {e.label}: {e.cell.value}
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <p className="hm__reco" role="status">
              {m.recommendation}
            </p>
            <p className="painel__note">
              Cenários de entradas constantes (preço, dificuldade e hashrate atuais) em US$/dia e BTC/dia, num horizonte de
              24 h. Não são lucro, ROI nem prazo prometidos; os resultados variam com as condições da rede.
              {snap.data ? (
                <>
                  {' '}
                  <Age label="snapshot" atSec={snap.data.ts} failed={snap.error != null} />
                </>
              ) : null}
            </p>
          </>
        )}
        <LegacyAction section="mercado">Ver a melhor oferta e comprar ou alugar no painel atual</LegacyAction>
      </section>
    </div>
  );
}

