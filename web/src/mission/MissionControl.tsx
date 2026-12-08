import { useMemo, useState, type KeyboardEvent } from 'react';
import {
  useActiveAlerts,
  useDeviceChart,
  useFleetHealth,
  type DeviceHealth,
  type FleetAlert,
  type FleetStats,
} from '../api/fleet';
import { ApiError } from '../api/client';
import { formatAge } from '../telemetry/freshness';
import { formatHashrate, formatNumber, toFiniteNumber, toUnixSeconds } from '../ui/format';
import { Reading } from '../ui/Reading';
import {
  STATE_LABEL,
  countStates,
  deviceName,
  deviceState,
  formatPower,
  hashScale,
  issueLabels,
  newestTelemetryTs,
  sortBySeverity,
  telemetryTs,
  utcClock,
  vrTemp,
  type DeviceState,
} from './model';
import { Trace } from './Trace';
import './MissionControl.css';

const TABLE_LIMIT = 25;

const MOVE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

/**
 * Setas movem o foco entre as células (uma só parada de Tab para a matriz
 * inteira: com 400 máquinas, Tab célula a célula é inviável).
 */
function onMatrixKey(e: KeyboardEvent<HTMLDivElement>) {
  if (!MOVE_KEYS.has(e.key)) return;
  const cells = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button.mc-cell'));
  const at = cells.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  const tracks = getComputedStyle(e.currentTarget).gridTemplateColumns.split(' ').filter(Boolean);
  const cols = Math.max(1, tracks.length);
  const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols };
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? cells.length - 1 : at + step[e.key];
  if (next < 0 || next >= cells.length) return;
  e.preventDefault();
  cells[next].focus();
}
const LABELED_MATRIX_MAX = 12;

const num = (v: unknown, digits = 1): string | null => {
  const n = toFiniteNumber(v);
  return n == null ? null : formatNumber(n, digits);
};

export function MissionControl({ nowMs }: { nowMs: number }) {
  const health = useFleetHealth();
  const alerts = useActiveAlerts();
  const [picked, setPicked] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const devices = useMemo(() => sortBySeverity(health.data?.device_health ?? []), [health.data]);
  // Padrão: a máquina mais grave que tem histórico (uma que nunca reportou não tem traço para mostrar).
  const selected =
    devices.find((d) => d.id === picked) ?? devices.find((d) => deviceState(d) !== 'nodata') ?? devices[0] ?? null;

  const hasFrame = health.data != null;
  // 401/403 = sessão expirada ou ausente: não é falha de enlace, é preciso entrar de novo.
  const authFailed =
    health.error instanceof ApiError && (health.error.status === 401 || health.error.status === 403);
  const lost = health.isError && !authFailed;
  const frameAgeSec = health.dataUpdatedAt ? Math.max(0, (nowMs - health.dataUpdatedAt) / 1000) : null;

  return (
    <div className="mc">
      <header className="mc-signal" aria-label="Enlace de telemetria">
        <span className="mc-signal__clock">
          <span className="mc-k">UTC</span> {utcClock(nowMs)}
        </span>
        <span className={`mc-signal__link mc-signal__link--${lost || authFailed ? 'down' : hasFrame ? 'ok' : 'wait'}`}>
          {authFailed ? 'SEM AUTORIZAÇÃO' : lost ? 'SINAL PERDIDO' : hasFrame ? 'SINAL ADQUIRIDO' : 'AGUARDANDO PRIMEIRO QUADRO'}
        </span>
        <span className="mc-signal__meta">
          {authFailed
            ? 'a API recusou a sessão'
            : hasFrame
            ? `${lost ? 'última leitura · ' : ''}quadro ${formatAge(frameAgeSec)} · ${devices.length} ${
                devices.length === 1 ? 'canal' : 'canais'
              }`
            : lost
              ? 'sem quadro recebido'
              : 'consultando /api/axe-fleet/health'}
        </span>
      </header>

      {authFailed ? (
        <p className="mc-empty" role="alert">
          Sessão expirada ou ausente: entre de novo pelo <a href="/">painel atual</a> e volte a esta página.
        </p>
      ) : hasFrame ? (
        devices.length === 0 ? (
          <p className="mc-empty">
            Nenhuma máquina nesta conta. Instale o agente local na sua rede para que as máquinas apareçam aqui.
          </p>
        ) : (
          <>
            <FleetStrip devices={devices} nowMs={nowMs} lastKnown={lost} stats={health.data?.fleet_stats} />
            <div className="mc-grid">
              <div className="mc-col">
                <Matrix devices={devices} selectedId={selected?.id ?? null} onPick={setPicked} />
                <ChannelTable
                  devices={showAll ? devices : devices.slice(0, TABLE_LIMIT)}
                  total={devices.length}
                  showAll={showAll}
                  onToggle={() => setShowAll((v) => !v)}
                  selectedId={selected?.id ?? null}
                  onPick={setPicked}
                  nowMs={nowMs}
                />
              </div>
              <div className="mc-col">
                {selected ? <DeviceDetail device={selected} nowMs={nowMs} /> : null}
                <EventLog alerts={alerts.data?.alerts} failed={alerts.isError} />
              </div>
            </div>
          </>
        )
      ) : null}
    </div>
  );
}

function FleetStrip({
  devices,
  stats,
  nowMs,
  lastKnown,
}: {
  devices: DeviceHealth[];
  stats: FleetStats | undefined;
  nowMs: number;
  lastKnown: boolean;
}) {
  const observedAtSec = newestTelemetryTs(devices);
  const c = countStates(devices);
  const meta = { observedAtSec, nowMs, lastKnown };
  const hr = formatHashrate(stats?.total_hashrate_hs);
  const pw = formatPower(stats?.total_power_w);
  const total = toFiniteNumber(stats?.total_devices) ?? devices.length;
  return (
    <section className="strip mc-strip" aria-label="Frota">
      <Reading label="Hashrate total" value={hr?.value ?? null} unit={hr?.unit} {...meta} />
      <Reading label="Potência" value={pw?.value ?? null} unit={pw?.unit} {...meta} />
      <Reading label="Eficiência" value={num(stats?.efficiency_jth, 2)} unit="J/TH · calc" {...meta} />
      <Reading label="Temperatura média" value={num(stats?.avg_temperature_c)} unit="°C" {...meta} />
      <div className="mc-counts">
        <div className="strip__label">Canais</div>
        <dl>
          {(['ok', 'warn', 'down', 'nodata'] as DeviceState[]).map((s) => (
            <div key={s} className={`mc-count mc-count--${s}`}>
              <dt>{STATE_LABEL[s]}</dt>
              <dd>{c[s]}</dd>
            </div>
          ))}
        </dl>
        <div className="mc-counts__total">{total} no total</div>
      </div>
    </section>
  );
}

function Matrix({
  devices,
  selectedId,
  onPick,
}: {
  devices: DeviceHealth[];
  selectedId: string | null;
  onPick: (id: string) => void;
}) {
  const labeled = devices.length <= LABELED_MATRIX_MAX;
  const dense = devices.length > 120;
  return (
    <section className="mc-panel" aria-label="Matriz da frota">
      <h2 className="mc-h">Matriz da frota</h2>
      <div
        className={`mc-matrix${labeled ? ' mc-matrix--labeled' : ''}${dense ? ' mc-matrix--dense' : ''}`}
        role="group"
        aria-label="Máquinas: use as setas para percorrer e Enter para abrir os traços"
        onKeyDown={onMatrixKey}
      >
        {devices.map((d, i) => {
          const s = deviceState(d);
          const issues = issueLabels(d);
          const label = `${deviceName(d)}: ${STATE_LABEL[s]}${issues.length ? ` (${issues.join(', ')})` : ''}`;
          return (
            <button
              key={d.id}
              type="button"
              className={`mc-cell mc-cell--${s}`}
              aria-label={label}
              title={label}
              aria-pressed={d.id === selectedId}
              // Tabindex rotativo: entra pela máquina aberta (ou a primeira).
              tabIndex={d.id === selectedId || (selectedId == null && i === 0) ? 0 : -1}
              onClick={() => onPick(d.id)}
            >
              {labeled ? (
                <>
                  <span className="mc-cell__name">{deviceName(d)}</span>
                  <span className="mc-cell__state">{STATE_LABEL[s]}</span>
                </>
              ) : null}
            </button>
          );
        })}
      </div>
      <p className="mc-legend">
        <span className="mc-legend__item mc-legend__item--ok">NOMINAL</span>
        <span className="mc-legend__item mc-legend__item--warn">ATENÇÃO</span>
        <span className="mc-legend__item mc-legend__item--down">OFFLINE</span>
        <span className="mc-legend__item mc-legend__item--nodata">SEM DADOS</span>
        <span className="mc-legend__hint">clique numa máquina, ou use as setas, para abrir os traços</span>
      </p>
    </section>
  );
}

function ChannelTable({
  devices,
  total,
  showAll,
  onToggle,
  selectedId,
  onPick,
  nowMs,
}: {
  devices: DeviceHealth[];
  total: number;
  showAll: boolean;
  onToggle: () => void;
  selectedId: string | null;
  onPick: (id: string) => void;
  nowMs: number;
}) {
  return (
    <section className="mc-panel" aria-label="Canais">
      <h2 className="mc-h">
        Canais <span className="mc-h__sub">mais graves primeiro</span>
      </h2>
      <div className="mc-table-wrap">
        <table className="mc-table">
          <thead>
            <tr>
              <th scope="col">Máquina</th>
              <th scope="col">Estado</th>
              <th scope="col" className="mc-num">Hashrate</th>
              <th scope="col" className="mc-num">ASIC °C</th>
              <th scope="col" className="mc-num">Reg. °C</th>
              <th scope="col" className="mc-num">W</th>
              <th scope="col" className="mc-num">J/TH</th>
              <th scope="col" className="mc-num">Idade</th>
            </tr>
          </thead>
          <tbody>
            {devices.map((d) => {
              const s = deviceState(d);
              const t = d.telemetry ?? {};
              const hr = formatHashrate(t.hashrate_hs);
              const ts = telemetryTs(d);
              const eff = num(t.efficiency_jth, 2);
              const issues = issueLabels(d);
              return (
                <tr key={d.id} className={d.id === selectedId ? 'is-selected' : undefined}>
                  <th scope="row">
                    <button type="button" className="mc-link" onClick={() => onPick(d.id)}>
                      {deviceName(d)}
                    </button>
                    <span className="mc-model">{d.model ?? ''}</span>
                  </th>
                  <td className="mc-statecell">
                    <span className={`mc-state mc-state--${s}`}>{STATE_LABEL[s]}</span>
                    {issues.length ? <span className="mc-issues">{issues.join(', ')}</span> : null}
                  </td>
                  <td className="mc-num">{hr ? `${hr.value} ${hr.unit}` : '—'}</td>
                  <td className="mc-num">{num(t.temperature) ?? '—'}</td>
                  <td className="mc-num">{num(vrTemp(d)) ?? '—'}</td>
                  <td className="mc-num">{num(t.power_watts) ?? '—'}</td>
                  <td className="mc-num">{eff ? `${eff}${t.efficiency_calc ? ' calc' : ''}` : '—'}</td>
                  <td className="mc-num">{ts == null ? 'nunca' : formatAge(Math.max(0, nowMs / 1000 - ts))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {total > TABLE_LIMIT ? (
        <button type="button" className="mc-more" onClick={onToggle}>
          {showAll ? `mostrar só ${TABLE_LIMIT}` : `mostrar todas (${total})`}
        </button>
      ) : null}
    </section>
  );
}

function DeviceDetail({ device, nowMs }: { device: DeviceHealth; nowMs: number }) {
  const chart = useDeviceChart(device.id);
  const s = deviceState(device);
  const series = chart.data?.series;
  const ts = series?.ts ?? [];
  const lastTs = ts.length ? toUnixSeconds(ts[ts.length - 1]) : null;
  const issues = issueLabels(device);
  const hs = hashScale(series?.hashrate_hs);
  return (
    <section className="mc-panel" aria-label={`Máquina ${deviceName(device)}`}>
      <h2 className="mc-h">
        {deviceName(device)} <span className={`mc-state mc-state--${s}`}>{STATE_LABEL[s]}</span>
      </h2>
      <p className="mc-detail-meta">
        {device.model ?? 'modelo não informado'}
        {/\d/.test(device.telemetry?.uptime_str ?? '') ? ` · ligada há ${device.telemetry?.uptime_str}` : ''}
        {issues.length ? ` · ${issues.join(', ')}` : ''}
      </p>
      {chart.isError ? (
        <p className="mc-note mc-note--warn">Histórico indisponível agora (falha ao buscar os pontos).</p>
      ) : chart.data == null ? (
        <p className="mc-note">Carregando histórico…</p>
      ) : (
        <>
          <Trace
            label="Hashrate"
            unit={hs.unit}
            ts={ts}
            values={series?.hashrate_hs}
            scale={(v) => v / hs.div}
            digits={2}
          />
          <Trace label="Temperatura ASIC" unit="°C" ts={ts} values={series?.temperature} />
          <Trace label="Potência" unit="W" ts={ts} values={series?.power_watts} />
          <p className="mc-note">
            {chart.data.count} amostras · último ponto{' '}
            {lastTs == null ? 'sem horário' : `${utcClock(lastTs * 1000)} UTC (${formatAge(nowMs / 1000 - lastTs)})`}
          </p>
        </>
      )}
    </section>
  );
}

function EventLog({ alerts, failed }: { alerts: FleetAlert[] | undefined; failed: boolean }) {
  return (
    <section className="mc-panel" aria-label="Registro de eventos">
      <h2 className="mc-h">Registro de eventos</h2>
      {failed ? (
        <p className="mc-note mc-note--warn">Não foi possível ler os alertas agora.</p>
      ) : alerts == null ? (
        <p className="mc-note">Carregando…</p>
      ) : alerts.length === 0 ? (
        <p className="mc-note">Nenhum alerta ativo.</p>
      ) : (
        <ol className="mc-log">
          {alerts.map((a) => {
            const t = toUnixSeconds(a.ts);
            const sev = String(a.severity ?? 'INFO').toUpperCase();
            return (
              <li key={a.id} className={`mc-log__row mc-log__row--${sev.toLowerCase()}`}>
                <time className="mc-log__time">{t == null ? '--:--:--' : utcClock(t * 1000)}</time>
                <span className="mc-log__sev">{sev}</span>
                <span className="mc-log__msg">{a.message ?? ''}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
