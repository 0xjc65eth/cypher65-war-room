// Seções do módulo Administração: painel do operador, analytics do beta e
// auditoria de recomendações aceitas. Somente leitura a partir de GET
// /api/admin/*; emitir licença, exportar CSV e qualquer mudança ficam no
// painel atual. Fora da máquina do operador (ou sem a chave do operador)
// essas rotas respondem 403 e a seção mostra SEM AUTORIZAÇÃO.
import { useState, type ReactNode } from 'react';
import { Trace } from '../../mission/Trace';
import { findSection, legacyHref } from '../../nav/registry';
import { useNowMs } from '../../shell/clock';
import { formatAge, freshness } from '../../telemetry/freshness';
import { formatNumber } from '../../ui/format';
import { ADMIN_POLL_MS, useAdmin, type AdminQuery } from './api';
import {
  buildAnalytics,
  buildAudit,
  buildDegradation,
  buildDocs,
  buildErrorRate,
  buildFunnel,
  buildPoolSeries,
  buildSessions,
  filterDecisions,
  isAuthError,
  verdictLabel,
  type Kpi,
  type RateModel,
} from './model';
import './Admin.css';

function legacy(sectionId: string): string {
  const f = findSection('administracao', sectionId);
  return f ? legacyHref(f.section) : '/';
}

function Kpis({ items, label }: { items: Kpi[]; label: string }) {
  return (
    <dl className="admin__kpis" aria-label={label}>
      {items.map((k) => (
        <div key={k.key} data-key={k.key}>
          <dt>{k.label}</dt>
          <dd className="admin__value">{k.value ?? '—'}</dd>
          {k.note ? <dd className="admin__note">{k.note}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

/** Idade da leitura (o relatório não traz horário próprio: vale o da consulta). */
function Age({ q, path }: { q: AdminQuery; path: string }) {
  const nowMs = useNowMs();
  if (!q.data) return null;
  const failed = q.error != null;
  const f = freshness(q.dataUpdatedAt / 1000, nowMs, ADMIN_POLL_MS / 1000 + 60);
  return (
    <p className="admin__source" data-state={failed ? 'stale' : f.state}>
      fonte: {path} · lido {formatAge(f.ageSec)} · {failed ? 'última leitura (a última consulta falhou)' : f.state === 'live' ? 'atual' : 'desatualizado'}
    </p>
  );
}

/** Um relatório: título, idade e estados próprios de carga e erro. */
function Block({ id, title, q, path, children }: { id: string; title: string; q: AdminQuery; path: string; children: (data: unknown) => ReactNode }) {
  const headingId = `admin-${id}`;
  return (
    <section className="admin__block" aria-labelledby={headingId} data-block={id}>
      <h3 className="admin__sub" id={headingId}>
        {title}
      </h3>
      <Age q={q} path={path} />
      {q.data !== undefined ? (
        children(q.data)
      ) : q.error ? (
        <p className="painel__empty" role="alert">
          Não foi possível ler este relatório. Nenhum valor é mostrado até a próxima leitura.
        </p>
      ) : (
        <p className="painel__empty" role="status">
          Carregando…
        </p>
      )}
    </section>
  );
}

/** Moldura de seção: h2, aviso único de SEM AUTORIZAÇÃO e link para o painel atual. */
function AdminFrame({ section, title, queries, children }: { section: string; title: string; queries: AdminQuery[]; children: ReactNode }) {
  const denied = queries.some((q) => q.data === undefined && isAuthError(q.error));
  const headingId = `administracao-${section}`;
  return (
    <div className="painel admin" data-section={section}>
      <section className="painel__band" aria-labelledby={headingId}>
        <h2 className="painel__heading" id={headingId}>
          {title}
        </h2>
        {denied ? (
          <div className="painel__empty admin__denied" role="status">
            <p>SEM AUTORIZAÇÃO · estes relatórios só respondem na máquina do operador ou com a chave de API do operador.</p>
            <p>
              <a className="painel__link" href="/">
                Entrar no painel
              </a>
            </p>
          </div>
        ) : (
          children
        )}
        <p className="painel__legacy">
          Somente leitura. Emitir licenças, exportar CSV e qualquer mudança:{' '}
          <a className="painel__link" href={legacy(section)}>
            Fazer isso no painel atual
          </a>
        </p>
      </section>
    </div>
  );
}

function RecentTable({ caption, rows, kind }: { caption: string; rows: RateModel['recent']; kind: string }) {
  if (!rows.length) return null;
  return (
    <div className="admin__table-wrap" role="region" aria-label={caption} tabIndex={0}>
      <table className="admin__table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Módulo</th>
            <th scope="col">{kind} (último no bucket)</th>
            <th scope="col">Nº</th>
            <th scope="col">request_id</th>
            <th scope="col">Último</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">{r.module}</th>
              <td>{r.message}</td>
              <td className="admin__num">{r.count}</td>
              <td className="admin__mono">{r.requestId}</td>
              <td className="admin__mono">{r.last ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Rate({ m, kind, empty }: { m: RateModel; kind: string; empty: string }) {
  return (
    <>
      <Kpis items={m.kpis} label={kind} />
      {m.bucketTs.length ? (
        <Trace label={`${kind} por hora`} unit="/h" ts={m.bucketTs} values={m.bucketCounts} digits={0} />
      ) : (
        <p className="painel__note">{empty}</p>
      )}
      <RecentTable caption={`${kind}: mais recentes`} rows={m.recent} kind={kind} />
    </>
  );
}

// ── Administração ────────────────────────────────────────────────────

const P = {
  sessions: '/api/admin/sessions',
  pool: '/api/admin/pool-metrics?hours=24',
  errors: '/api/admin/error-rate?hours=24',
  degradation: '/api/admin/degradation-rate?hours=24',
  conversion: '/api/admin/conversion?weeks=8',
  docs: '/api/admin/docs-feedback',
  analytics: '/api/admin/analytics?days=30',
  audit: '/api/admin/rentals/accepted-recos?limit=1000',
} as const;

export function Administracao() {
  const sessions = useAdmin(P.sessions);
  const pool = useAdmin(P.pool);
  const errors = useAdmin(P.errors);
  const degradation = useAdmin(P.degradation);
  const conversion = useAdmin(P.conversion);
  const docs = useAdmin(P.docs);
  return (
    <AdminFrame section="administracao" title="Administração" queries={[sessions, pool, errors, degradation, conversion, docs]}>
      <Block id="pool" title="Pool de polling" q={sessions} path="/api/admin/sessions">
        {(d) => {
          const m = buildSessions(d);
          return (
            <>
              {m.stalled ? (
                <p className="admin__alert" role="alert">
                  POOL TRAVADO · workers vivos, mas nenhum poll completando.
                </p>
              ) : null}
              <Kpis items={m.kpis} label="Pool de polling" />
            </>
          );
        }}
      </Block>

      <Block id="trend" title="Tendência do pool (24 h) · amostra a cada 60 s" q={pool} path="/api/admin/pool-metrics">
        {(d) => {
          const s = buildPoolSeries(d);
          if (!s.ts.length) return <p className="painel__note">Sem histórico ainda: o sampler grava a cada 60 s.</p>;
          return (
            <div className="admin__traces">
              <Trace label="Sessões ativas" unit="sessões" ts={s.ts} values={s.sessions} digits={0} />
              <Trace label="Polls/s" unit="polls/s" ts={s.ts} values={s.pps} digits={3} />
              <Trace label="Fila pendente" unit="itens" ts={s.ts} values={s.queue} digits={0} />
            </div>
          );
        }}
      </Block>

      <Block id="errors" title="Taxa de erros (24 h)" q={errors} path="/api/admin/error-rate">
        {(d) => <Rate m={buildErrorRate(d)} kind="Erros" empty="Sem erros nas últimas 24 h: zero é o estado saudável." />}
      </Block>

      <Block id="degradation" title="Degradação (24 h) · warnings por hora" q={degradation} path="/api/admin/degradation-rate">
        {(d) => {
          const m = buildDegradation(d);
          return (
            <div data-state={m.state ?? 'unknown'} className="admin__deg">
              <Rate m={m} kind="Warnings" empty="Sem warnings nas últimas 24 h: zero é o estado saudável." />
            </div>
          );
        }}
      </Block>

      <Block id="funnel" title="Funil PRO (30 dias)" q={conversion} path="/api/admin/conversion">
        {(d) => {
          const m = buildFunnel(d);
          return (
            <>
              <Kpis items={m.drops} label="Funil PRO" />
              <Kpis items={m.economics} label="Economia do funil" />
              <p className="painel__note">Métricas de negócio da instalação a partir de eventos registrados; não são previsão de receita.</p>
              {m.featureAlert ? (
                <p className="admin__alert" role="alert">
                  Recurso trava demais: {m.featureAlert.feature} = {formatNumber(m.featureAlert.sharePct, 1)} % dos paywalls (limite {formatNumber(m.featureAlert.minPct, 0)} %).
                </p>
              ) : null}
              <h4 className="admin__mini">Eventos por etapa</h4>
              {m.stages.length ? (
                <ul className="admin__list">
                  {m.stages.map((s) => (
                    <li key={s.name}>
                      <span className="admin__mono">{s.name}</span> {s.count}
                      {s.sessions ? ` · ${s.sessions} sessões` : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="painel__note">Sem eventos no período.</p>
              )}
              <h4 className="admin__mini">Recursos mais bloqueados (paywall)</h4>
              {m.features.length ? (
                <ul className="admin__list">
                  {m.features.map((f) => (
                    <li key={f.feature}>
                      <span className="admin__mono">{f.feature}</span> {formatNumber(f.count, 0)} · {f.pct} %
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="painel__note">Sem paywalls no período.</p>
              )}
              <h4 className="admin__mini">LTV por coorte ({m.ltvReal ? 'coorte real' : 'estimativa'})</h4>
              {m.cohorts.length ? (
                <div className="admin__table-wrap" role="region" aria-label="LTV por coorte" tabIndex={0}>
                  <table className="admin__table">
                    <caption>LTV por coorte · renovações</caption>
                    <thead>
                      <tr>
                        <th scope="col">Coorte</th>
                        <th scope="col">Assin.</th>
                        <th scope="col">Renov.</th>
                        <th scope="col">Receita</th>
                        <th scope="col">LTV</th>
                        <th scope="col">M1</th>
                        <th scope="col">M3</th>
                        <th scope="col">M6</th>
                        <th scope="col">M12</th>
                      </tr>
                    </thead>
                    <tbody>
                      {m.cohorts.map((c) => (
                        <tr key={c.month}>
                          <th scope="row">{c.month}</th>
                          <td className="admin__num">{c.subs ?? '—'}</td>
                          <td className="admin__num">{c.renewals ?? '—'}</td>
                          <td className="admin__num">{c.revenue ?? '—'}</td>
                          <td className="admin__num">{c.ltv ?? '—'}</td>
                          <td className="admin__num">{c.m1 ?? '—'}</td>
                          <td className="admin__num">{c.m3 ?? '—'}</td>
                          <td className="admin__num">{c.m6 ?? '—'}</td>
                          <td className="admin__num">{c.m12 ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="painel__note">Sem renovações ainda: o LTV acima é estimativa.</p>
              )}
              <h4 className="admin__mini">Tendência semanal (ISO)</h4>
              {m.weekly.length ? (
                <div className="admin__table-wrap" role="region" aria-label="Tendência semanal" tabIndex={0}>
                  <table className="admin__table">
                    <caption>Paywalls vistos e conversão por semana</caption>
                    <thead>
                      <tr>
                        <th scope="col">Semana</th>
                        <th scope="col">paywall_view</th>
                        <th scope="col">Conversão</th>
                      </tr>
                    </thead>
                    <tbody>
                      {m.weekly.map((w) => (
                        <tr key={w.week}>
                          <th scope="row">{w.week}</th>
                          <td className="admin__num">{w.paywall ?? '—'}</td>
                          <td className="admin__num">{w.conv ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="painel__note">Sem dados semanais no período.</p>
              )}
            </>
          );
        }}
      </Block>

      <Block id="docs" title="Feedback da documentação · “isto ajudou?”" q={docs} path="/api/admin/docs-feedback">
        {(d) => {
          const m = buildDocs(d);
          return (
            <>
              <p className="admin__meta">{m.meta}</p>
              {m.sections.length ? (
                <div className="admin__table-wrap" role="region" aria-label="Votos por seção" tabIndex={0}>
                  <table className="admin__table">
                    <caption>Votos por seção da documentação</caption>
                    <thead>
                      <tr>
                        <th scope="col">Seção</th>
                        <th scope="col">Votos</th>
                        <th scope="col">Útil</th>
                        <th scope="col">Não útil</th>
                        <th scope="col">% útil</th>
                      </tr>
                    </thead>
                    <tbody>
                      {m.sections.map((s) => (
                        <tr key={s.key}>
                          <th scope="row">{s.label}</th>
                          <td className="admin__num">{s.total}</td>
                          <td className="admin__num">{s.helpful}</td>
                          <td className="admin__num">{s.notHelpful}</td>
                          <td className="admin__num">{s.pct ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              <h4 className="admin__mini">Perguntas recorrentes → futura FAQ</h4>
              {m.questions.length ? (
                <ul className="admin__list">
                  {m.questions.map((q) => (
                    <li key={q.key}>
                      <span className="admin__mono">{q.section}</span> {q.comment} <span className="admin__dim">— {q.tenant}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="painel__note">Nenhuma pergunta recorrente ainda.</p>
              )}
            </>
          );
        }}
      </Block>
    </AdminFrame>
  );
}

// ── Analytics ─────────────────────────────────────────────────────────

export function Analytics() {
  const q = useAdmin(P.analytics);
  return (
    <AdminFrame section="analytics" title="Uso do beta (30 dias)" queries={[q]}>
      <Block id="analytics" title="Eventos self-hosted · nenhum dado externo" q={q} path="/api/admin/analytics">
        {(d) => {
          const m = buildAnalytics(d);
          const maxAccess = Math.max(1, ...m.modules.map((x) => x.accesses));
          return (
            <>
              <Kpis items={m.kpis} label="Uso do beta" />
              <p className="admin__meta">
                {m.totalEvents
                  ? `${formatNumber(m.totalEvents, 0)} eventos reais nos últimos ${m.days} dias.`
                  : 'Sem eventos reais no período. Nenhuma métrica é preenchida com dado fictício.'}
              </p>
              <h4 className="admin__mini">Uso e tempo médio por módulo</h4>
              {m.modules.length ? (
                <div className="admin__table-wrap" role="region" aria-label="Uso por módulo" tabIndex={0}>
                  <table className="admin__table">
                    <caption>Detalhes de uso por módulo</caption>
                    <thead>
                      <tr>
                        <th scope="col">Módulo</th>
                        <th scope="col">Acessos</th>
                        <th scope="col">Sessões medidas</th>
                        <th scope="col">Tempo total</th>
                        <th scope="col">Tempo médio</th>
                      </tr>
                    </thead>
                    <tbody>
                      {m.modules.map((x) => (
                        <tr key={x.name}>
                          <th scope="row">{x.name}</th>
                          <td className="admin__num">
                            <svg className="admin__bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
                              <rect x="0" y="0" height="6" width={Math.max(2, (x.accesses / maxAccess) * 100)} />
                            </svg>
                            {formatNumber(x.accesses, 0)}
                          </td>
                          <td className="admin__num">{formatNumber(x.sessions, 0)}</td>
                          <td className="admin__num">{x.total ?? '—'}</td>
                          <td className="admin__num">{x.avg ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="painel__note">Sem navegação por módulos no período.</p>
              )}
              <h4 className="admin__mini">Boots por dia</h4>
              {m.boots.length ? (
                <ul className="admin__list admin__list--cols">
                  {m.boots.map((b) => (
                    <li key={b.day}>
                      <span className="admin__mono">{b.day}</span> {formatNumber(b.boots, 0)}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="painel__note">Sem boots no período.</p>
              )}
              <h4 className="admin__mini">Boot → navegação</h4>
              {m.dropoff.total > 0 ? (
                <p className="admin__meta" data-key="dropoff">
                  {formatNumber(m.dropoff.navigated, 0)} de {formatNumber(m.dropoff.total, 0)} boots navegaram ({formatNumber((m.dropoff.navigated / m.dropoff.total) * 100, 1)} %) ·{' '}
                  {formatNumber(m.dropoff.withoutSwitch, 0)} saíram no boot
                </p>
              ) : (
                <p className="painel__note">Sem boots suficientes para calcular a saída no boot.</p>
              )}
            </>
          );
        }}
      </Block>
    </AdminFrame>
  );
}

// ── Auditoria ─────────────────────────────────────────────────────────

function AuditBody({ data }: { data: unknown }) {
  const m = buildAudit(data);
  const [tenant, setTenant] = useState('');
  const [verdict, setVerdict] = useState('');
  const rows = filterDecisions(m.decisions, m.tenants.includes(tenant) ? tenant : '', m.verdicts.includes(verdict) ? verdict : '');
  const maxWeek = Math.max(1, ...m.weekly.map((w) => w.count));
  return (
    <>
      <p className="admin__meta" data-key="count">
        {m.count == null ? 'total de decisões não informado' : `${formatNumber(m.count, 0)} decisões no total`}
        {m.count != null && m.decisions.length < m.count ? ` · mostrando as ${formatNumber(m.decisions.length, 0)} mais recentes` : ''}
      </p>
      {m.decisions.length ? (
        <>
          <div className="admin__filters">
            <label>
              <span>Tenant</span>
              <select value={tenant} onChange={(e) => setTenant(e.target.value)}>
                <option value="">todos</option>
                {m.tenants.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Veredito</span>
              <select value={verdict} onChange={(e) => setVerdict(e.target.value)}>
                <option value="">todos</option>
                {m.verdicts.map((v) => (
                  <option key={v} value={v}>
                    {verdictLabel(v)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <h4 className="admin__mini">Aceitas por semana (ISO, UTC)</h4>
          <ul className="admin__weeks" aria-label="Aceitas por semana">
            {m.weekly.map((w) => (
              <li key={w.week}>
                <span className="admin__mono">{w.week}</span>
                <svg className="admin__bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
                  <rect x="0" y="0" height="6" width={Math.max(2, (w.count / maxWeek) * 100)} />
                </svg>
                <span className="admin__num">{w.count}</span>
              </li>
            ))}
          </ul>
          {m.withoutDate > 0 ? (
            <p className="painel__note">
              {m.withoutDate} {m.withoutDate === 1 ? 'decisão sem data' : 'decisões sem data'} (horário ausente ou inválido) fora da contagem semanal.
            </p>
          ) : null}
          <div className="admin__table-wrap" role="region" aria-label="Decisões aceitas" tabIndex={0}>
            <table className="admin__table admin__table--audit">
              <caption>
                Decisões aceitas · <span className="admin__mono">{rows.length}</span> no filtro
              </caption>
              <thead>
                <tr>
                  <th scope="col">Aceita em</th>
                  <th scope="col">Tenant</th>
                  <th scope="col">Rig</th>
                  <th scope="col">Origem</th>
                  <th scope="col">Nota</th>
                  <th scope="col">Entrega antes</th>
                  <th scope="col">Entrega depois</th>
                  <th scope="col">Veredito</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.key}>
                    <td className="admin__mono">{d.when ?? '—'}</td>
                    <td>{d.tenant}</td>
                    <th scope="row" title={d.rigId || undefined}>
                      {d.rig}
                      {d.flagged ? <span className="admin__flag"> ▲ sinalizado pelo piloto</span> : null}
                    </th>
                    <td>{d.source}</td>
                    <td>{d.grade ?? '—'}</td>
                    <td className="admin__num">{d.before ?? '—'}</td>
                    <td className="admin__num">{d.after ?? '—'}</td>
                    <td>
                      <span className="admin__verdict" data-verdict={d.verdict}>
                        {verdictLabel(d.verdict)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 ? <p className="painel__note">Sem decisões para o filtro selecionado.</p> : null}
        </>
      ) : (
        <p className="painel__empty" role="status">
          Nenhuma recomendação aceita registrada.
        </p>
      )}

      <h4 className="admin__mini">Auto-exclusões do piloto (global)</h4>
      {m.exclusions.length ? (
        <ul className="admin__list">
          {m.exclusions.map((x) => (
            <li key={x.key}>
              <strong>{x.name}</strong>
              {x.grade ? <span className="admin__mono"> [{x.grade}]</span> : null} · {x.tenant} · {x.when ?? '—'} · entrega {x.delivery ?? '—'} · {x.samples ? `${x.samples} amostras` : '—'}
              <span className="admin__dim"> · causa: {x.cause}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="painel__note">Nenhuma auto-exclusão registrada.</p>
      )}
      {m.byTenant.length || m.byRule.length ? (
        <div className="admin__aggs">
          <div>
            <h4 className="admin__mini">Concentração por tenant</h4>
            <ul className="admin__list">
              {m.byTenant.map((t) => (
                <li key={t.key}>
                  {t.tenant}
                  {t.grade ? ` [${t.grade}]` : ''} · {t.count}× · {t.rigs} rig(s) · entrega média {t.delivery ?? '—'}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="admin__mini">Concentração por régua</h4>
            <ul className="admin__list">
              {m.byRule.map((r) => (
                <li key={r.key}>
                  piso {r.floor} · mín {r.minSamples} · {r.count}× · {r.tenants} tenant(s) · entrega média {r.delivery ?? '—'}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
      {m.topRigs.length ? (
        <>
          <h4 className="admin__mini">Rigs reincidentes (excluídos em 2+ tenants)</h4>
          <ul className="admin__list">
            {m.topRigs.map((r) => (
              <li key={r.key}>
                {r.name} · {r.tenantCount} tenants · {r.total}× · {r.tenants} · último {r.last ?? '—'}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

export function Auditoria() {
  const q = useAdmin(P.audit);
  return (
    <AdminFrame section="auditoria" title="Auditoria de recomendações aceitas" queries={[q]}>
      <Block id="audit" title="Decisões do piloto · todos os tenants" q={q} path="/api/admin/rentals/accepted-recos">
        {(d) => <AuditBody data={d} />}
      </Block>
    </AdminFrame>
  );
}
