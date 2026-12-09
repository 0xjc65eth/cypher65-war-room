import { Suspense, lazy, useCallback, useMemo, useState, type KeyboardEvent } from 'react';
import {
  useActiveAlerts,
  useDeviceChart,
  useFleetHealth,
  type DeviceHealth,
  type FleetAlert,
  type FleetStats,
} from '../api/fleet';
import { ApiError } from '../api/client';
import { STALE_AFTER_SEC, formatAge } from '../telemetry/freshness';
import { ALERTS_LIMIT, useAlertList } from '../alerts/api';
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
import { SceneBoundary } from '../scene3d/SceneBoundary';
import { demoFleet } from '../scene3d/demo';
import { hasWebGL } from '../scene3d/webgl';
import type { AgentPresence, SceneDevice } from '../scene3d/layout';
import './MissionControl.css';

// three.js só baixa quando alguém escolhe 3D: o caminho 2D não ganha nenhum KB.
const FleetScene3D = lazy(() => import('../scene3d/FleetScene3D'));

const TABLE_LIMIT = 25;
const LABELED_MATRIX_MAX = 12;
export const VIEW_KEY = 'v3.mc.view';

type View = '2d' | '3d';

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === '3d' ? '3d' : '2d';
  } catch {
    return '2d';
  }
}

function demoRequested(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('demo') === '1';
  } catch {
    return false;
  }
}

/** Padrão 2D; a escolha fica no localStorage. 3D só se houver WebGL e a cena não tiver falhado. */
function useView() {
  const [view, setViewState] = useState<View>(readView);
  const [failure, setFailure] = useState<string | null>(null);
  const setView = useCallback((v: View) => {
    setViewState(v);
    if (v === '3d') setFailure(null);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* modo privado: a escolha vale só nesta visita */
    }
  }, []);
  const webgl = useMemo(() => (view === '3d' ? hasWebGL() : true), [view]);
  const notice =
    view !== '3d'
      ? null
      : !webgl
        ? 'WebGL indisponível neste navegador: mostrando a vista 2D.'
        : failure
          ? `Vista 3D falhou (${failure}): mostrando a vista 2D.`
          : null;
  return { view, setView, webgl, show3d: view === '3d' && webgl && !failure, notice, fail: setFailure };
}

const MOVE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

/** Setas percorrem os botões de máquina (matriz 2D e lista do 3D). */
function onCellsKey(e: KeyboardEvent<HTMLDivElement>) {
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

const num = (v: unknown, digits = 1): string | null => {
  const n = toFiniteNumber(v);
  return n == null ? null : formatNumber(n, digits);
};

export function MissionControl({ nowMs }: { nowMs: number }) {
  const health = useFleetHealth();
  const alerts = useActiveAlerts();
  const [picked, setPicked] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const { setView, webgl, show3d, notice, fail } = useView();
  const [demo, setDemo] = useState(demoRequested);
  // Marcadores 3D: a lista de 200 do módulo de alertas (só leitura), buscada só com o 3D aberto.
  const sceneAlerts = useAlertList(show3d && !demo);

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
  // A cena só parece viva com quadro ao vivo: falha de busca ou quadro velho = última leitura.
  const lastKnown = lost || (frameAgeSec != null && frameAgeSec > STALE_AFTER_SEC);
  const sceneAlertList = sceneAlerts.data?.alerts;

  return (
    <div className="mc">
      <header className="mc-signal" aria-label="Enlace de telemetria">
        <span className="mc-signal__clock">
          <span className="mc-k">UTC</span> {utcClock(nowMs)}
        </span>
        {demo ? (
          // Na demonstração o enlace real não aparece sobre a cena fictícia.
          <>
            <span className="mc-signal__link mc-signal__link--demo">DEMONSTRAÇÃO</span>
            <span className="mc-signal__meta">dados fictícios · nenhuma leitura real nesta tela</span>
          </>
        ) : (
          <>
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
          </>
        )}
      </header>

      {demo ? (
        <DemoPanel nowMs={nowMs} onExit={() => setDemo(false)} />
      ) : authFailed ? (
        <p className="mc-empty" role="alert">
          Sessão expirada ou ausente: entre de novo pelo <a href="/">painel atual</a> e volte a esta página.
        </p>
      ) : hasFrame ? (
        devices.length === 0 ? (
          <div className="mc-empty">
            <p className="mc-empty__text">
              Nenhuma máquina nesta conta. Instale o agente local na sua rede para que as máquinas apareçam aqui.
            </p>
            <button type="button" className="mc-more" onClick={() => setDemo(true)}>
              ver demonstração
            </button>
          </div>
        ) : (
          <>
            <FleetStrip devices={devices} nowMs={nowMs} lastKnown={lost} stats={health.data?.fleet_stats} />
            <div className="mc-grid">
              <div className="mc-col">
                <div className="mc-viewbar">
                  {/* O alternador mostra a vista que está de fato na tela (sem WebGL fica no 2D). */}
                  <ViewToggle view={show3d ? '3d' : '2d'} onChange={setView} disabled3d={!webgl} />
                  {notice ? (
                    <p className="mc-note mc-note--warn" role="status" data-testid="fleet-3d-fallback">
                      {notice}
                    </p>
                  ) : null}
                </div>
                {show3d ? (
                  <section className="mc-panel mc-panel--3d" aria-label="Vista 3D da frota">
                    <h2 className="mc-h">Vista 3D da frota</h2>
                    <SceneBoundary onFail={fail}>
                      <Suspense fallback={<p className="mc-note">Carregando vista 3D…</p>}>
                        <FleetScene3D
                          devices={devices as SceneDevice[]}
                          alerts={sceneAlertList}
                          alertsUnavailable={sceneAlerts.isError}
                          alertsTruncatedAt={(sceneAlertList?.length ?? 0) >= ALERTS_LIMIT ? ALERTS_LIMIT : null}
                          signal={{ lastKnown, frameAge: formatAge(frameAgeSec) }}
                          agent={(health.data as { agent?: AgentPresence } | undefined)?.agent ?? null}
                          // Só a escolha explícita: a cena não voa sozinha quando o padrão muda
                          // numa leitura, e Esc limpa de fato. O detalhe 2D segue o padrão.
                          selectedId={picked}
                          onSelect={setPicked}
                          nowMs={nowMs}
                          onFail={fail}
                        />
                      </Suspense>
                    </SceneBoundary>
                    <Matrix
                      devices={devices}
                      selectedId={selected?.id ?? null}
                      onPick={setPicked}
                      label="Máquinas (3D)"
                      hint="setas percorrem, Enter seleciona e enquadra na cena"
                      compact
                    />
                  </section>
                ) : (
                  <Matrix devices={devices} selectedId={selected?.id ?? null} onPick={setPicked} />
                )}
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

function ViewToggle({ view, onChange, disabled3d = false }: { view: View; onChange: (v: View) => void; disabled3d?: boolean }) {
  return (
    <div className="mc-toggle" role="group" aria-label="Visualização">
      {(['2d', '3d'] as const).map((v) => (
        <button
          key={v}
          type="button"
          className="mc-toggle__btn"
          aria-pressed={view === v}
          data-testid={`mc-view-${v}`}
          disabled={v === '3d' && disabled3d}
          onClick={() => onChange(v)}
        >
          {v.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

/**
 * Demonstração: frota FICTÍCIA, com selo permanente, seleção própria e nunca
 * misturada às máquinas reais (o corpo real some enquanto ela está aberta).
 */
function DemoPanel({ nowMs, onExit }: { nowMs: number; onExit: () => void }) {
  const [fleet] = useState(() => demoFleet(Math.floor(nowMs / 1000)));
  const [picked, setPicked] = useState<string | null>(null);
  const webgl = useMemo(hasWebGL, []);
  const [failure, setFailure] = useState<string | null>(null);
  return (
    <section className="mc-panel mc-demo" aria-label="Demonstração 3D">
      <div className="mc-viewbar">
        <p className="mc-demo__badge" data-testid="demo-badge">
          DEMONSTRAÇÃO — dados fictícios
        </p>
        <button type="button" className="mc-more" onClick={onExit}>
          sair da demonstração
        </button>
      </div>
      {!webgl || failure ? (
        <p className="mc-note mc-note--warn" role="status" data-testid="fleet-3d-fallback">
          {!webgl ? 'WebGL indisponível neste navegador: a demonstração 3D precisa de WebGL.' : `Vista 3D falhou (${failure}).`}
        </p>
      ) : (
        <SceneBoundary onFail={setFailure}>
          <Suspense fallback={<p className="mc-note">Carregando vista 3D…</p>}>
            <FleetScene3D
              devices={fleet.devices}
              agent={fleet.agent}
              selectedId={picked}
              onSelect={setPicked}
              nowMs={nowMs}
              demo
              onFail={setFailure}
            />
          </Suspense>
        </SceneBoundary>
      )}
      {/* Mesmo caminho de teclado / leitor de tela do modo real, só com máquinas fictícias. */}
      <Matrix
        devices={fleet.devices}
        selectedId={picked}
        onPick={setPicked}
        label="Máquinas (demonstração)"
        hint="fictícias · setas percorrem, Enter seleciona e enquadra na cena"
        compact
      />
    </section>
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
  label = 'Matriz da frota',
  hint = 'clique numa máquina para abrir os traços',
  compact = false,
}: {
  devices: DeviceHealth[];
  selectedId: string | null;
  onPick: (id: string) => void;
  label?: string;
  hint?: string;
  /** Lista de teclado sob a cena 3D: sem legenda repetida. */
  compact?: boolean;
}) {
  const labeled = devices.length <= LABELED_MATRIX_MAX;
  const dense = devices.length > 120;
  return (
    <section className={compact ? 'mc-sublist' : 'mc-panel'} aria-label={label}>
      <h2 className={compact ? 'mc-h mc-h--sub' : 'mc-h'}>{label}</h2>
      <div
        className={`mc-matrix${labeled ? ' mc-matrix--labeled' : ''}${dense ? ' mc-matrix--dense' : ''}`}
        role="group"
        aria-label="Máquinas: use as setas para percorrer e Enter para abrir os traços"
        onKeyDown={onCellsKey}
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
        {compact ? null : (
          <>
            <span className="mc-legend__item mc-legend__item--ok">NOMINAL</span>
            <span className="mc-legend__item mc-legend__item--warn">ATENÇÃO</span>
            <span className="mc-legend__item mc-legend__item--down">OFFLINE</span>
            <span className="mc-legend__item mc-legend__item--nodata">SEM DADOS</span>
          </>
        )}
        <span className="mc-legend__hint">{hint}</span>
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
