import { useId, useMemo, useState } from 'react';
import { formatAge } from '../telemetry/freshness';
import { toUnixSeconds } from '../ui/format';
import { ALERTS_LIMIT, isAuthError, useAlertHistory, useAlertList } from './api';
import {
  NO_DEVICE,
  SEVERITY_FILTERS,
  alertAge,
  applyFilters,
  countBySeverity,
  deviceLabel,
  deviceOptions,
  severityInfo,
  sortNewest,
  utcTimestamp,
  type ActiveAlert,
  type Filters,
  type HistoryEntry,
  type SeverityKey,
} from './model';
import './Alerts.css';

type Mode = 'ativos' | 'historico';

const ALL: Filters = { severity: 'all', device: 'all' };

/**
 * Alertas da conta (somente leitura). "Ativos" = GET /api/alerts (só active=1);
 * "Histórico" = GET /api/alerts/history (outra tabela, sem mensagem).
 */
export function AlertsView({ nowMs }: { nowMs: number }) {
  const [mode, setMode] = useState<Mode>('ativos');
  const [filters, setFilters] = useState<Filters>(ALL);
  const active = useAlertList(mode === 'ativos');
  const history = useAlertHistory(mode === 'historico');
  const q = mode === 'ativos' ? active : history;
  const endpoint = mode === 'ativos' ? '/api/alerts' : '/api/alerts/history';

  const rows: (ActiveAlert | HistoryEntry)[] | undefined = useMemo(() => {
    if (mode === 'ativos') return active.data ? sortNewest(active.data.alerts ?? []) : undefined;
    return history.data ? sortNewest(history.data.history ?? []) : undefined;
  }, [mode, active.data, history.data]);

  const visible = useMemo(() => (rows ? applyFilters(rows, filters) : []), [rows, filters]);
  const opts = useMemo(() => deviceOptions(rows ?? []), [rows]);
  const counts = useMemo(() => countBySeverity(rows ?? []), [rows]);

  const hasData = rows != null;
  const authFailed = isAuthError(q.error);
  const lost = q.isError && !authFailed;
  const ageSec = q.dataUpdatedAt ? Math.max(0, (nowMs - q.dataUpdatedAt) / 1000) : null;
  const filtered = filters.severity !== 'all' || filters.device !== 'all';
  const ids = useId();

  const linkState = authFailed ? 'down' : lost ? 'down' : hasData ? 'ok' : 'wait';
  const linkText = authFailed
    ? 'SEM AUTORIZAÇÃO'
    : lost
      ? hasData
        ? 'SEM CONEXÃO'
        : 'FALHA NA CONSULTA'
      : hasData
        ? 'FEED ATIVO'
        : 'CARREGANDO';
  const metaText = authFailed
    ? 'sessão expirada · a API recusou a sessão'
    : hasData
      ? `${lost ? 'última leitura · ' : ''}consulta ${formatAge(ageSec)} · ${endpoint}`
      : lost
        ? `sem leitura recebida · ${endpoint}`
        : `consultando ${endpoint}`;

  return (
    <div className="al">
      {/* Só o estado é região viva: a idade muda a cada segundo e não deve ser anunciada. */}
      <div className="al-signal" role="group" aria-label="Estado do feed de alertas">
        <span className={`al-signal__link al-signal__link--${linkState}`} role="status">
          {linkText}
        </span>
        <span className="al-signal__meta">{metaText}</span>
        <span className="al-signal__ro">somente leitura</span>
      </div>

      <div className="al-filters" role="group" aria-label="Filtros de alertas">
        <fieldset className="al-mode">
          <legend className="al-k">Mostrar</legend>
          {(
            [
              ['ativos', 'Ativos'],
              ['historico', 'Histórico'],
            ] as [Mode, string][]
          ).map(([m, label]) => (
            <label key={m} className={`al-mode__opt${mode === m ? ' al-mode__opt--on' : ''}`}>
              <input
                type="radio"
                name={`${ids}-mode`}
                value={m}
                checked={mode === m}
                onChange={() => setMode(m)}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <label className="al-field">
          <span className="al-k">Severidade</span>
          <select
            value={filters.severity}
            onChange={(e) => setFilters((f) => ({ ...f, severity: e.target.value as SeverityKey | 'all' }))}
          >
            <option value="all">Todas</option>
            {SEVERITY_FILTERS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="al-field">
          <span className="al-k">Dispositivo</span>
          <select value={filters.device} onChange={(e) => setFilters((f) => ({ ...f, device: e.target.value }))}>
            <option value="all">Todos</option>
            {opts.devices.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
            {opts.hasNone ? <option value={NO_DEVICE}>Sem dispositivo</option> : null}
            {filters.device !== 'all' && filters.device !== NO_DEVICE && !opts.devices.includes(filters.device) ? (
              <option value={filters.device}>{filters.device}</option>
            ) : null}
          </select>
        </label>
      </div>

      {authFailed ? (
        <p className="al-empty" role="alert">
          Sessão expirada ou ausente: entre de novo pelo <a href="/">painel atual</a> e volte a esta página.
        </p>
      ) : !hasData ? (
        lost ? (
          <p className="al-empty al-empty--down" role="alert">
            Não foi possível consultar {endpoint}. Nenhuma leitura recebida ainda; nova tentativa automática em
            instantes.
          </p>
        ) : (
          <p className="al-empty" aria-busy="true">
            Carregando {mode === 'ativos' ? 'alertas ativos' : 'histórico de alertas'}…
          </p>
        )
      ) : (
        <>
          <Summary counts={counts} total={rows.length} shown={visible.length} mode={mode} />
          {rows.length === 0 ? (
            <p className="al-empty">
              {mode === 'ativos'
                ? 'Nenhum alerta ativo nesta conta.'
                : 'Nenhum registro no histórico de alertas desta conta.'}
            </p>
          ) : visible.length === 0 ? (
            <p className="al-empty">
              Nenhum alerta corresponde aos filtros.{' '}
              <button type="button" className="al-btn" onClick={() => setFilters(ALL)}>
                Limpar filtros
              </button>
            </p>
          ) : (
            <ul className="al-list" aria-label={mode === 'ativos' ? 'Alertas ativos' : 'Histórico de alertas'}>
              {visible.map((r) => (
                <AlertRow key={`${mode}-${r.id}`} row={r} mode={mode} nowMs={nowMs} lastKnown={lost} />
              ))}
            </ul>
          )}
          {rows.length >= ALERTS_LIMIT ? (
            <p className="al-note al-note--warn">
              Mostrando os {ALERTS_LIMIT} mais recentes: a API não pagina; registros mais antigos ficam de fora.
            </p>
          ) : null}
          {filtered && visible.length > 0 ? (
            <p className="al-note">
              Filtro aplicado.{' '}
              <button type="button" className="al-btn" onClick={() => setFilters(ALL)}>
                Limpar filtros
              </button>
            </p>
          ) : null}
        </>
      )}
      <p className="al-note">
        Esta vista não altera alertas. Reconhecer continua na central de alertas do <a href="/">painel atual</a>.
      </p>
    </div>
  );
}

function Summary({
  counts,
  total,
  shown,
  mode,
}: {
  counts: Record<SeverityKey, number>;
  total: number;
  shown: number;
  mode: Mode;
}) {
  return (
    <section className="al-summary" aria-label="Resumo dos alertas">
      <div className="al-summary__total">
        <span className="al-num">{total}</span> {mode === 'ativos' ? (total === 1 ? 'ativo' : 'ativos') : 'no histórico'}
        {shown !== total ? <span className="al-k"> · {shown} exibidos</span> : null}
      </div>
      <dl className="al-summary__counts">
        {SEVERITY_FILTERS.filter((s) => s.key !== 'other' || counts.other > 0).map((s) => (
          <div key={s.key} className={`al-count al-sev--${s.key}`}>
            <dt>{s.label}</dt>
            <dd>{counts[s.key]}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function AlertRow({
  row,
  mode,
  nowMs,
  lastKnown,
}: {
  row: ActiveAlert | HistoryEntry;
  mode: Mode;
  nowMs: number;
  lastKnown: boolean;
}) {
  const sev = severityInfo(row.severity);
  const when = utcTimestamp(row.ts);
  const sec = toUnixSeconds(row.ts);
  const device = deviceLabel(row.device_id);
  const a = row as ActiveAlert;
  const h = row as HistoryEntry;
  const message = mode === 'ativos' ? (a.message?.trim() || null) : null;
  return (
    <li className={`al-row al-row--${sev.key}`}>
      <span className={`al-sev al-sev--${sev.key}`}>{sev.label}</span>
      <span className="al-row__time">
        {when && sec != null ? (
          <time dateTime={new Date(sec * 1000).toISOString()}>{when}</time>
        ) : (
          <span>— <span className="al-k">sem horário</span></span>
        )}
        <span className="al-row__age">
          {alertAge(row.ts, nowMs)}
          {lastKnown ? ' · última leitura' : ''}
        </span>
      </span>
      <span className="al-row__device">
        <span className="al-k">dispositivo </span>
        {device ?? (
          <>
            — <span className="al-k">sem valor</span>
          </>
        )}
      </span>
      <span className="al-row__msg">
        {mode === 'ativos' ? (
          message ?? (
            <>
              — <span className="al-k">sem mensagem</span>
            </>
          )
        ) : (
          <>
            <span className="al-k">tipo </span>
            {h.alert_type?.trim() || '—'}
            <span className="al-k"> · ação </span>
            {h.action_taken?.trim() || '—'}
          </>
        )}
        {mode === 'ativos' && a.category ? <span className="al-k"> · {a.category}</span> : null}
      </span>
    </li>
  );
}
