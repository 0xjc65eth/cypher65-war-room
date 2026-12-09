// Mapeamento puro frota -> cena 3D. Sem three.js aqui: tudo testável em jsdom
// e nada disso pesa no chunk principal. Nenhuma função inventa valor: o que
// o backend não mediu continua null e a cena simplesmente não desenha o efeito.
import type { DeviceHealth, DeviceTelemetry, FleetAlert } from '../api/fleet';
import { toFiniteNumber } from '../ui/format';
import { freshness } from '../telemetry/freshness';
import { deviceName, deviceState, telemetryTs, type DeviceState } from '../mission/model';

/** Campos que /api/axe-fleet/health envia de fato além do tipo base (inventário do backend). */
export interface SceneTelemetry extends DeviceTelemetry {
  pool_url?: string | null;
  pool_user?: string | null;
  fan_speed?: number | null;
  temp_asic?: number | null;
}

/** device.pool (backend claude/team-backend): derivado de telemetry.pool_url pelo registro de provedores. */
export interface DevicePool {
  provider_id?: string | null;
  label?: string | null;
  kind?: string | null;
  chain?: string | null;
  host?: string | null;
  has_stats_api?: boolean | null;
}

export interface SceneDevice extends DeviceHealth {
  telemetry?: SceneTelemetry | null;
  /** null/ausente = a máquina não informou pool: sem enlace. */
  pool?: DevicePool | null;
  /** Só existe quando o backend passar a emitir; até lá não há ligação com o agente. */
  agent_managed?: boolean | null;
}

export interface AgentPresence {
  alive?: boolean | null;
  last_seen?: number | null;
}

export type Vec3 = [number, number, number];

/** Token de cor 3D (web/src/theme/tokens.css) + hex de reserva (jsdom devolve ''). */
export interface ColorToken {
  token: string;
  fallback: string;
}

export interface StateVisual {
  state: DeviceState;
  color: ColorToken;
  /** Intensidade do LED de estado (0 = apagado). */
  emissive: number;
  /** Pulso do LED [min, max] a PULSE_HZ; só ATENÇÃO pulsa. */
  pulse: [number, number] | null;
  /** Corpo esmaecido (OFFLINE). */
  dim: boolean;
  /** Faixa hachurada cinza, sem emissão (SEM DADOS, como a célula tracejada do 2D). */
  hatched: boolean;
}

export const PULSE_HZ = 0.8;

export const SCENE_COLORS = {
  bg: { token: '--scene-bg', fallback: '#0a0b0d' },
  floor: { token: '--scene-floor', fallback: '#0f1113' },
  floorLine: { token: '--scene-floor-line', fallback: '#1b1f23' },
  metal: { token: '--scene-metal', fallback: '#2b3035' },
  chassis: { token: '--scene-chassis', fallback: '#4a5056' },
  heatsink: { token: '--scene-heatsink', fallback: '#8a9096' },
  pcb: { token: '--scene-pcb', fallback: '#17302a' },
  fan: { token: '--scene-fan', fallback: '#1c2024' },
  link: { token: '--scene-link', fallback: '#4ea1ff' },
  hover: { token: '--scene-hover', fallback: '#a7aaae' },
  select: { token: '--scene-select', fallback: '#e9e7e2' },
  focus: { token: '--scene-focus', fallback: '#f7931a' },
  demo: { token: '--scene-demo', fallback: '#9b8cff' },
} satisfies Record<string, ColorToken>;

const VISUALS: Record<DeviceState, StateVisual> = {
  ok: { state: 'ok', color: { token: '--scene-ok', fallback: '#22c55e' }, emissive: 0.6, pulse: null, dim: false, hatched: false },
  warn: { state: 'warn', color: { token: '--scene-attention', fallback: '#f5a524' }, emissive: 1, pulse: [0.5, 1], dim: false, hatched: false },
  down: { state: 'down', color: { token: '--scene-offline', fallback: '#f43f5e' }, emissive: 0.7, pulse: null, dim: true, hatched: false },
  nodata: { state: 'nodata', color: { token: '--scene-nodata', fallback: '#8b9095' }, emissive: 0, pulse: null, dim: false, hatched: true },
};

export function stateVisual(state: DeviceState): StateVisual {
  return VISUALS[state];
}

/**
 * Giro visual da ventoinha em voltas/s. O rpm real (~4000–6000) giraria a
 * 70–100 voltas/s e serrilharia; a escala é monotônica e limitada a 2.
 * Sem rpm medido, ou máquina offline/sem dados: parada (0). Nunca gira por padrão.
 */
export function fanSpin(rpm: unknown, state: DeviceState): number {
  if (state === 'down' || state === 'nodata') return 0;
  const n = toFiniteNumber(rpm, 0);
  if (n == null) return 0;
  return Math.min(2, n / 3000);
}

/** Host do pool normalizado: sem esquema, usuário, porta ou caminho; minúsculo. '' / ausente -> null. */
export function poolHost(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  let s = url.trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.replace(/^[^@/]*@/, '');
  s = s.split(/[/?#]/)[0];
  if (s.startsWith('[')) s = s.slice(0, s.indexOf(']') + 1);
  else s = s.replace(/:\d*$/, '');
  return s || null;
}

/**
 * Pool de uma máquina: { key, label } ou null (sem enlace).
 * Só de device.pool não nulo (o backend o deriva de telemetry.pool_url pelo
 * registro de provedores). Chave = provider_id registrado, senão o host.
 */
export function devicePool(d: SceneDevice): { key: string; label: string } | null {
  if (!d.pool || typeof d.pool !== 'object') return null;
  const host = poolHost(d.pool.host);
  const pid = typeof d.pool.provider_id === 'string' ? d.pool.provider_id.trim() : '';
  const key = pid && pid !== 'unknown' ? pid : host;
  if (!key) return null;
  const label = typeof d.pool.label === 'string' && d.pool.label.trim() ? d.pool.label.trim() : host ?? key;
  return { key, label };
}

/** Alertas por máquina: só quando device_id é igual e não vazio. Nada de casar por nome na mensagem. */
export function alertsByDevice(
  alerts: FleetAlert[] | undefined,
  deviceIds: Set<string>,
): { byDevice: Map<string, FleetAlert[]>; unmatched: number } {
  const byDevice = new Map<string, FleetAlert[]>();
  let unmatched = 0;
  for (const a of alerts ?? []) {
    const id = typeof a.device_id === 'string' ? a.device_id : '';
    if (id && deviceIds.has(id)) {
      const list = byDevice.get(id) ?? [];
      list.push(a);
      byDevice.set(id, list);
    } else unmatched++;
  }
  return { byDevice, unmatched };
}

const SEV_RANK: Record<string, number> = { CRIT: 3, CRITICAL: 3, ERROR: 3, WARN: 2, WARNING: 2, INFO: 1 };

export function worstSeverity(alerts: FleetAlert[]): 'crit' | 'warn' | 'info' {
  let best = 0;
  for (const a of alerts) best = Math.max(best, SEV_RANK[String(a.severity ?? '').toUpperCase()] ?? 1);
  return best >= 3 ? 'crit' : best === 2 ? 'warn' : 'info';
}

// ── Geometria do salão (unidades ≈ metros, y para cima) ────────────────
export const SLOTS_PER_SHELF = 4;
export const MAX_SHELVES = 5;
export const PER_RACK = SLOTS_PER_SHELF * MAX_SHELVES;
export const SLOT_PITCH = 1.2;
export const SHELF_PITCH = 0.75;
export const SHELF_Y0 = 0.3;
export const RACK_WIDTH = SLOTS_PER_SHELF * SLOT_PITCH + 0.4;
export const RACK_DEPTH = 1.3;
export const RACK_PITCH_X = RACK_WIDTH + 1.4;
export const ROW_PITCH_Z = RACK_DEPTH + 2.2;
export const UNIT_SIZE: Vec3 = [1, 0.36, 1];

/** Acima disto as peças finas (ventoinha, aletas, componentes) somem: só caixas. */
export const BOX_LOD_ABOVE = 100;

export interface PlacedUnit {
  id: string;
  name: string;
  device: SceneDevice;
  index: number;
  rack: number;
  shelf: number;
  slot: number;
  /** Centro da base da placa, sobre a prateleira. */
  position: Vec3;
  visual: StateVisual;
  /** Voltas/s visuais (0 = parada). */
  fanSpin: number;
  /** Hashrate / maior hashrate medido na frota; null se esta máquina não mediu. */
  hashFrac: number | null;
  /**
   * Leitura que não é ao vivo: ts velho (> STALE_AFTER_SEC), desconhecido/futuro, ou o
   * enlace caiu (quadro da última leitura). Congela ventoinha e pulso e esmaece a máquina.
   */
  stale: boolean;
  /** Chave do pool (ver devicePool); null = sem enlace. */
  pool: string | null;
  alerts: FleetAlert[];
  alertLevel: 'crit' | 'warn' | 'info' | null;
}

export interface RackFrame {
  index: number;
  shelves: number;
  /** Centro da base do rack no piso. */
  position: Vec3;
}

export interface PoolNode {
  key: string;
  label: string;
  position: Vec3;
  deviceIds: string[];
}

export interface Link {
  /** Máquinas que este enlace representa: uma, ou todas as de um rack quando agregado. */
  ids: string[];
  from: Vec3;
  to: Vec3;
  /** Alguma máquina em operação (NOMINAL/ATENÇÃO): linha mais opaca. */
  active: boolean;
}

/** Acima disto um enlace por máquina vira emaranhado: agrega por rack → destino. */
export const LINKS_PER_DEVICE_MAX = 40;

/** Altura do tampo de um rack com `shelves` prateleiras. */
export function rackTopY(shelves: number): number {
  return SHELF_Y0 + (shelves - 1) * SHELF_PITCH + 0.55;
}

export interface FleetLayout {
  units: PlacedUnit[];
  racks: RackFrame[];
  pools: PoolNode[];
  poolLinks: Link[];
  agent: { position: Vec3; alive: boolean } | null;
  agentLinks: Link[];
  /**
   * focus = alvo da câmera inicial: meio caminho entre o salão (máquinas, centrado na origem)
   * e o centro de tudo. Pools e agente ficam atrás/à esquerda; mirar só no centro geral
   * cortava a máquina mais à frente na borda de baixo do quadro.
   */
  bounds: { min: Vec3; max: Vec3; center: Vec3; focus: Vec3; radius: number };
  lod: 'full' | 'box';
  /** O quadro inteiro é a última leitura conhecida (enlace perdido ou quadro velho). */
  lastKnown: boolean;
  unmatchedAlerts: number;
  counts: Record<DeviceState, number>;
}

/** Ordem estável por nome/id: a posição de uma máquina não salta quando o estado muda. */
function stableOrder(devices: SceneDevice[]): SceneDevice[] {
  return [...devices].sort((a, b) => deviceName(a).localeCompare(deviceName(b)) || a.id.localeCompare(b.id));
}

export function layoutFleet(
  devices: SceneDevice[],
  opts: {
    alerts?: FleetAlert[];
    agent?: AgentPresence | null;
    /** Relógio para a idade de cada leitura; sem ele nenhuma máquina é marcada velha. */
    nowMs?: number;
    lastKnown?: boolean;
  } = {},
): FleetLayout {
  const ordered = stableOrder(devices);
  const n = ordered.length;
  const rackCount = Math.max(1, Math.ceil(n / PER_RACK));
  const racksPerRow = Math.max(1, Math.ceil(Math.sqrt(rackCount * 1.6)));
  const { byDevice, unmatched } = alertsByDevice(opts.alerts, new Set(ordered.map((d) => d.id)));

  let maxHash = 0;
  for (const d of ordered) {
    const h = toFiniteNumber(d.telemetry?.hashrate_hs, 0);
    if (h != null && h > maxHash) maxHash = h;
  }

  const counts: Record<DeviceState, number> = { ok: 0, warn: 0, down: 0, nodata: 0 };
  const rackXZ = (r: number): [number, number] => [(r % racksPerRow) * RACK_PITCH_X, Math.floor(r / racksPerRow) * ROW_PITCH_Z];

  const units: PlacedUnit[] = ordered.map((device, index) => {
    const rack = Math.floor(index / PER_RACK);
    const within = index % PER_RACK;
    const shelf = Math.floor(within / SLOTS_PER_SHELF);
    const slot = within % SLOTS_PER_SHELF;
    const [rx, rz] = rackXZ(rack);
    const state = deviceState(device);
    counts[state]++;
    const t = device.telemetry ?? {};
    const h = toFiniteNumber(t.hashrate_hs, 0);
    const alerts = byDevice.get(device.id) ?? [];
    // Cada leitura passa pelo mesmo crivo de idade do resto do v3 (freshness/STALE_AFTER_SEC).
    const fresh = opts.nowMs == null ? 'live' : freshness(telemetryTs(device), opts.nowMs).state;
    const stale = opts.lastKnown === true || (state !== 'nodata' && fresh !== 'live');
    return {
      id: device.id,
      name: deviceName(device),
      device,
      index,
      rack,
      shelf,
      slot,
      position: [rx + (slot - (SLOTS_PER_SHELF - 1) / 2) * SLOT_PITCH, SHELF_Y0 + shelf * SHELF_PITCH, rz],
      visual: stale ? { ...stateVisual(state), pulse: null, dim: true } : stateVisual(state),
      fanSpin: stale ? 0 : fanSpin(t.fan_rpm, state),
      hashFrac: h == null || state === 'down' || state === 'nodata' ? null : maxHash > 0 ? h / maxHash : 0,
      stale,
      pool: devicePool(device)?.key ?? null,
      alerts,
      alertLevel: alerts.length ? worstSeverity(alerts) : null,
    };
  });

  const racks: RackFrame[] = Array.from({ length: rackCount }, (_, r) => {
    const inRack = Math.min(PER_RACK, Math.max(0, n - r * PER_RACK));
    const [rx, rz] = rackXZ(r);
    return { index: r, shelves: Math.max(1, Math.ceil(inRack / SLOTS_PER_SHELF)), position: [rx, 0, rz] };
  });

  // Centraliza o salão na origem.
  const xs = racks.map((r) => r.position[0]);
  const zs = racks.map((r) => r.position[2]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  for (const r of racks) r.position = [r.position[0] - cx, 0, r.position[2] - cz];
  for (const u of units) u.position = [u.position[0] - cx, u.position[1], u.position[2] - cz];

  const halfW = (Math.max(...xs) - Math.min(...xs)) / 2 + RACK_WIDTH / 2;
  const halfD = (Math.max(...zs) - Math.min(...zs)) / 2 + RACK_DEPTH / 2;
  const topY = SHELF_Y0 + (Math.max(...racks.map((r) => r.shelves)) - 1) * SHELF_PITCH + 0.6;

  // Pools: só os que aparecem em device.pool, atrás e acima dos racks.
  const poolMap = new Map<string, string[]>();
  const poolLabel = new Map<string, string>();
  for (const u of units) {
    const p = devicePool(u.device);
    if (!p) continue;
    poolMap.set(p.key, [...(poolMap.get(p.key) ?? []), u.id]);
    if (!poolLabel.has(p.key)) poolLabel.set(p.key, p.label);
  }
  const hosts = [...poolMap.keys()].sort();
  const poolZ = -halfD - 3;
  const poolY = topY + 0.3;
  const spread = Math.max(halfW * 2, (hosts.length - 1) * 3);
  const pools: PoolNode[] = hosts.map((host, i) => ({
    key: host,
    label: poolLabel.get(host) ?? host,
    position: [hosts.length === 1 ? 0 : -spread / 2 + (i * spread) / (hosts.length - 1), poolY, poolZ],
    deviceIds: poolMap.get(host)!,
  }));
  const poolAt = new Map(pools.map((p) => [p.key, p.position]));
  const live = (u: PlacedUnit) => u.visual.state === 'ok' || u.visual.state === 'warn';
  const aggregate = n > LINKS_PER_DEVICE_MAX;
  const makeLinks = (
    members: PlacedUnit[],
    keyOf: (u: PlacedUnit) => string | null,
    to: (key: string) => Vec3,
    from: (u: PlacedUnit) => Vec3,
    fromRack: (r: RackFrame) => Vec3,
    perRack = aggregate,
  ): Link[] => {
    if (!perRack) {
      return members.flatMap((u) => {
        const k = keyOf(u);
        return k ? [{ ids: [u.id], from: from(u), to: to(k), active: live(u) }] : [];
      });
    }
    const groups = new Map<string, { rack: number; key: string; us: PlacedUnit[] }>();
    for (const u of members) {
      const k = keyOf(u);
      if (!k) continue;
      const g = `${u.rack}\u0000${k}`;
      if (!groups.has(g)) groups.set(g, { rack: u.rack, key: k, us: [] });
      groups.get(g)!.us.push(u);
    }
    return [...groups.values()].map(({ rack, key, us }) => ({
      ids: us.map((u) => u.id),
      from: fromRack(racks[rack]),
      to: to(key),
      active: us.some(live),
    }));
  };
  const poolLinks = makeLinks(
    units,
    (u) => u.pool,
    (k) => poolAt.get(k)!,
    (u) => [u.position[0], u.position[1] + 0.18, u.position[2] - UNIT_SIZE[2] / 2],
    (r) => [r.position[0] + 0.4, rackTopY(r.shelves), r.position[2] - RACK_DEPTH / 2],
  );

  // Agente local: uma presença por conta. O nó aparece se alguma máquina é agent_managed;
  // as ligações só existem com o agente vivo (agent.alive === true).
  const managed = units.filter((u) => u.device.agent_managed === true);
  const agent = managed.length
    ? { position: [-halfW - 2.5, 0, -halfD - 1.5] as Vec3, alive: opts.agent?.alive === true }
    : null;
  const agentLinks: Link[] = agent?.alive
    ? makeLinks(
        managed,
        () => 'agent',
        () => [agent.position[0], 0.14, agent.position[2]],
        (u) => [u.position[0] - 0.3, u.position[1] + 0.12, u.position[2] - UNIT_SIZE[2] / 2],
        (r) => [r.position[0] - RACK_WIDTH / 2, 0.1, r.position[2] - RACK_DEPTH / 2],
        true, // presença do agente é da conta: um enlace por máquina não diz nada a mais
      )
    : [];

  const min: Vec3 = [-halfW, 0, pools.length ? poolZ - 1 : -halfD];
  const max: Vec3 = [halfW, pools.length ? poolY + 0.8 : topY, halfD];
  if (agent) {
    min[0] = Math.min(min[0], agent.position[0] - 1);
    min[2] = Math.min(min[2], agent.position[2] - 1);
  }
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
  const focus: Vec3 = [center[0] / 2, Math.min(1, center[1]), center[2] / 2];

  return {
    units,
    racks,
    pools,
    poolLinks,
    agent,
    agentLinks,
    bounds: { min, max, center, focus, radius },
    lod: n > BOX_LOD_ABOVE ? 'box' : 'full',
    lastKnown: opts.lastKnown === true,
    unmatchedAlerts: unmatched,
    counts,
  };
}

/** Resumo para aria-label do canvas: o estado nunca fica só na cor. */
export function sceneSummary(layout: FleetLayout, demo = false, signal = ''): string {
  const c = layout.counts;
  const n = layout.units.length;
  const parts = [`${c.ok} nominal`, `${c.warn} em atenção`, `${c.down} offline`, `${c.nodata} sem dados`];
  return `${demo ? 'DEMONSTRAÇÃO, dados fictícios. ' : ''}${signal ? `${signal}. ` : ''}Vista 3D: ${n} ${
    n === 1 ? 'máquina' : 'máquinas'
  }, ${parts.join(', ')}`;
}

/** "última leitura · quadro há X" quando o quadro não é ao vivo; '' quando é. */
export function signalPrefix(lastKnown: boolean, frameAge: string): string {
  return lastKnown ? `última leitura · quadro ${frameAge}` : '';
}
