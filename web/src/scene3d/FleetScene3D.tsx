// Vista 3D da frota (chunk lazy). Só leitura: nenhum comando, nenhum fetch.
// Cada efeito vem de um valor medido; o estado também está em texto/aria.
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { FleetAlert } from '../api/fleet';
import { STATE_LABEL, issueLabels } from '../mission/model';
import { detailRows, readingAge } from './detail';
import {
  PULSE_HZ,
  SCENE_COLORS,
  SHELF_PITCH,
  SHELF_Y0,
  RACK_DEPTH,
  RACK_WIDTH,
  layoutFleet,
  rackTopY,
  sceneSummary,
  signalPrefix,
  stateVisual,
  type AgentPresence,
  type ColorToken,
  type FleetLayout,
  type Link,
  type PlacedUnit,
  type SceneDevice,
  type Vec3,
} from './layout';
import { U, buildParts, contactTexture, disposeParts, hatchTexture, type PartGeometries } from './parts';
import { isLowPower, isSoftwareRenderer, prefersReducedMotion, watchContextLoss } from './webgl';
import './FleetScene3D.css';

export interface FleetScene3DProps {
  devices: SceneDevice[];
  alerts?: FleetAlert[];
  agent?: AgentPresence | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  nowMs: number;
  demo?: boolean;
  /** Contexto WebGL perdido ou falha do renderizador: quem chama volta ao 2D. */
  onFail?: (reason: string) => void;
  /**
   * Estado do enlace. lastKnown = o quadro é a última leitura (falha de busca ou quadro
   * velho): a cena congela, esmaece e diz "última leitura · quadro há X".
   */
  signal?: { lastKnown: boolean; frameAge: string };
  /** Leitura de alertas falhou: os marcadores não refletem o agora e somem. */
  alertsUnavailable?: boolean;
  /** Os alertas vieram truncados no limite do backend. */
  alertsTruncatedAt?: number | null;
  /** Liga o crivo de idade por máquina (desligado na demonstração, que é fictícia). */
  checkFreshness?: boolean;
}

/** Relógio da idade por máquina em degraus de 10 s: a cena não é refeita a cada segundo. */
const FRESH_STEP_MS = 10_000;

const FOV = 35;
const DEG = Math.PI / 180;
const HOME_AZIMUTH = 45 * DEG;
const HOME_POLAR = 60 * DEG;
const CAMERA_EASE_MS = 400;
const CLICK_SLOP_PX = 4;

function cssColor(tok: ColorToken): THREE.Color {
  let raw = '';
  try {
    raw = getComputedStyle(document.documentElement).getPropertyValue(tok.token).trim();
  } catch {
    /* jsdom / sem CSS */
  }
  const c = new THREE.Color(tok.fallback);
  if (raw) {
    try {
      c.setStyle(raw);
    } catch {
      c.set(tok.fallback);
    }
  }
  return c;
}

/** Fator do LED: 0 = apagado (cinza sem emissão), 1 = cor plena do token. */
function ledFactor(intensity: number): number {
  return intensity <= 0 ? 0.32 : 0.45 + 0.55 * intensity;
}

function fitDistance(radius: number): number {
  return Math.max(4, radius / Math.sin((FOV / 2) * DEG));
}

function homePose(layout: FleetLayout) {
  const target = new THREE.Vector3(layout.bounds.center[0], Math.min(1, layout.bounds.center[1]), layout.bounds.center[2]);
  const dist = fitDistance(layout.bounds.radius) * 0.68;
  const offset = new THREE.Vector3().setFromSphericalCoords(dist, HOME_POLAR, HOME_AZIMUTH);
  return { target, position: target.clone().add(offset) };
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq?.addEventListener) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || !document.hidden);
  useEffect(() => {
    const on = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible;
}

export default function FleetScene3D({
  devices,
  alerts,
  agent,
  selectedId,
  onSelect,
  nowMs,
  demo = false,
  onFail,
  signal,
  alertsUnavailable = false,
  alertsTruncatedAt = null,
  checkFreshness = !demo,
}: FleetScene3DProps) {
  const lastKnown = signal?.lastKnown === true;
  const freshClock = checkFreshness ? Math.floor(nowMs / FRESH_STEP_MS) * FRESH_STEP_MS : undefined;
  const layout = useMemo(
    () => layoutFleet(devices, { alerts: alertsUnavailable ? undefined : alerts, agent, nowMs: freshClock, lastKnown }),
    [devices, alerts, alertsUnavailable, agent, freshClock, lastKnown],
  );
  const prefix = signalPrefix(lastKnown, signal?.frameAge ?? 'idade desconhecida');
  const reduced = useReducedMotion();
  const visible = usePageVisible();
  // Renderizador por software (SwiftShader etc.): dpr 1, sem antialias, sem sombra, sem PMREM.
  const software = useMemo(isSoftwareRenderer, []);
  const lowPower = useMemo(() => software || isLowPower(), [software]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [recenter, setRecenter] = useState(0);

  // GL por software: tudo parado como em movimento reduzido (só desenha quando algo muda),
  // para a aba nunca travar. O rpm continua no painel como texto.
  const still = reduced || software;
  // Enlace perdido / quadro velho: units já vêm congeladas do layout (fanSpin 0, sem pulso).
  const animating = !still && visible && !lastKnown && layout.units.some((u) => u.fanSpin > 0 || u.visual.pulse);
  const counts = {
    pools: layout.pools.length,
    poolLinks: layout.poolLinks.length,
    agent: layout.agent ? (layout.agent.alive ? 'alive' : 'down') : 'absent',
    agentLinks: layout.agentLinks.length,
  };

  // Contexto perdido só conta enquanto a cena está montada (o R3F força a perda no unmount).
  const stopWatch = useRef<(() => void) | null>(null);
  useEffect(() => () => stopWatch.current?.(), []);
  const selected = layout.units.find((u) => u.id === selectedId) ?? null;

  // Estáveis entre os ticks do relógio: a cena não re-renderiza a cada segundo.
  const onHover = useCallback(
    (i: number | null, x: number, y: number) => {
      setHover(i);
      const tip = tipRef.current;
      if (!tip) return;
      const u = i == null ? undefined : layout.units[i];
      if (!u) {
        tip.hidden = true;
        return;
      }
      tip.textContent = `${u.name} · ${STATE_LABEL[u.visual.state]}`;
      tip.hidden = false;
      const stage = tip.parentElement;
      const sw = stage?.clientWidth ?? 0;
      const sh = stage?.clientHeight ?? 0;
      const tw = tip.offsetWidth;
      const th = tip.offsetHeight;
      const px = x + 12 + tw > sw ? x - 12 - tw : x + 12;
      const py = y + 12 + th > sh ? y - 12 - th : y + 12;
      tip.style.transform = `translate(${Math.round(Math.max(0, px))}px, ${Math.round(Math.max(0, py))}px)`;
    },
    [layout],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onSelect(null);
  };

  return (
    <div
      className={`s3d${demo ? ' s3d--demo' : ''}${lastKnown ? ' s3d--frozen' : ''}`}
      data-testid="fleet-3d"
      data-frozen={lastKnown ? 'true' : 'false'}
      data-pools={counts.pools}
      data-pool-links={counts.poolLinks}
      data-agent={counts.agent}
      data-agent-links={counts.agentLinks}
      ref={wrapRef}
      onKeyDown={onKeyDown}
    >
      {lastKnown ? (
        <p className="s3d__signal" role="status" data-testid="fleet-3d-signal">
          {prefix}: nada aqui é ao vivo
        </p>
      ) : null}
      <div
        className="s3d__stage"
        data-testid="fleet-3d-scene"
        role="img"
        aria-label={sceneSummary(layout, demo, prefix)}
        tabIndex={0}
        style={{ cursor: hover != null ? 'pointer' : 'grab' }}
      >
        <Canvas
          dpr={software ? 1 : [1, 1.5]}
          frameloop={animating ? 'always' : 'demand'}
          shadows={lowPower ? false : 'percentage'}
          camera={{ fov: FOV, near: 0.1, far: 2000, position: homePose(layout).position.toArray() }}
          gl={{ antialias: !software, preserveDrawingBuffer: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            stopWatch.current?.();
            stopWatch.current = watchContextLoss(gl.domElement, () => onFail?.('contexto WebGL perdido'));
          }}
        >
          <Hall
            layout={layout}
            selectedId={selectedId}
            hover={hover}
            reduced={still}
            lowPower={lowPower}
            software={software}
            recenter={recenter}
            onHover={onHover}
            onPick={onSelect}
            wrap={wrapRef}
          />
        </Canvas>
        <div className="s3d__tip" ref={tipRef} hidden aria-hidden="true" />
      </div>

      {/* Em demonstração o selo persistente fica no painel que monta a cena (um só selo,
          visível também durante o carregamento e no fallback); aqui o texto vai no aria-label. */}
      <div className="s3d__tools">
        <button type="button" className="s3d__btn" onClick={() => setRecenter((n) => n + 1)}>
          Recentrar
        </button>
      </div>

      {selected ? <Detail unit={selected} nowMs={nowMs} demo={demo} prefix={prefix} /> : null}

      <SceneFoot
        layout={layout}
        reduced={still || lastKnown}
        prefix={prefix}
        alertsUnavailable={alertsUnavailable}
        alertsTruncatedAt={alertsTruncatedAt}
      />
    </div>
  );
}

function Detail({ unit, nowMs, demo, prefix }: { unit: PlacedUnit; nowMs: number; demo: boolean; prefix: string }) {
  const s = unit.visual.state;
  const issues = issueLabels(unit.device);
  const rows = detailRows(unit.device);
  return (
    <section className="s3d__detail" role="region" aria-label={`Resumo 3D ${unit.name}`} data-testid="fleet-3d-detail">
      <h3 className="s3d__name">
        {unit.name} <span className={`mc-state mc-state--${s}`}>{STATE_LABEL[s]}</span>
      </h3>
      {prefix ? <p className="s3d__note s3d__note--warn">{prefix}</p> : null}
      <p className="s3d__meta">
        {unit.device.model ?? 'modelo não informado'} · {unit.stale ? 'última leitura' : 'leitura'}{' '}
        {readingAge(unit.device, nowMs)}
        {demo ? ' · fictício' : ''}
      </p>
      {issues.length ? <p className="s3d__issues">{issues.join(', ')}</p> : null}
      <dl className="s3d__rows">
        {rows.map((r) => (
          <div key={r.key} className="s3d__row">
            <dt className="mc-k">{r.label}</dt>
            <dd className="mc-num">
              {r.value == null ? (
                <>
                  — <span className="s3d__none">sem valor</span>
                </>
              ) : (
                <>
                  {r.value} {r.unit ? <span className="mc-unit">{r.unit}</span> : null}
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {unit.fanSpin === 0 && s !== 'down' && s !== 'nodata' ? (
        <p className="s3d__note">Ventoinha parada na cena: sem rpm medido acima de zero.</p>
      ) : null}
      {unit.alerts.length ? (
        <p className="s3d__note s3d__note--warn">
          {unit.alerts.length} {unit.alerts.length === 1 ? 'alerta ativo' : 'alertas ativos'} desta máquina
        </p>
      ) : null}
    </section>
  );
}

function SceneFoot({
  layout,
  reduced,
  prefix,
  alertsUnavailable,
  alertsTruncatedAt,
}: {
  layout: FleetLayout;
  reduced: boolean;
  prefix: string;
  alertsUnavailable: boolean;
  alertsTruncatedAt: number | null;
}) {
  return (
    <div className="s3d__foot">
      <span className="mc-legend__item mc-legend__item--ok">NOMINAL</span>
      {/* O texto descreve o que está na tela: com movimento reduzido o LED não pulsa. */}
      <span className="mc-legend__item mc-legend__item--warn">{reduced ? 'ATENÇÃO' : 'ATENÇÃO (pulsa)'}</span>
      <span className="mc-legend__item mc-legend__item--down">OFFLINE</span>
      <span className="mc-legend__item mc-legend__item--nodata">SEM DADOS</span>
      <span className="s3d__foot-text">
        {layout.pools.length
          ? `Pools (da telemetria): ${layout.pools.map((p) => `${p.label} · ${p.deviceIds.length}`).join(' | ')}`
          : 'Nenhum pool informado na telemetria: sem enlaces.'}
      </span>
      {prefix ? <span className="s3d__foot-text s3d__foot-text--warn">{prefix}: ventoinhas e pulsos parados</span> : null}
      {alertsUnavailable ? (
        <span className="s3d__foot-text s3d__foot-text--warn">alertas indisponíveis agora: marcadores ocultos</span>
      ) : alertsTruncatedAt ? (
        <span className="s3d__foot-text">marcadores dos {alertsTruncatedAt} alertas mais recentes</span>
      ) : null}
      {layout.unmatchedAlerts ? (
        <span className="s3d__foot-text">
          {layout.unmatchedAlerts} {layout.unmatchedAlerts === 1 ? 'alerta' : 'alertas'} sem máquina identificada (ver registro de eventos)
        </span>
      ) : null}
      <span className="s3d__foot-text">arraste para girar · role para aproximar · clique numa máquina · Esc limpa</span>
    </div>
  );
}

// ── Cena ────────────────────────────────────────────────────────────────

interface HallProps {
  layout: FleetLayout;
  selectedId: string | null;
  hover: number | null;
  reduced: boolean;
  lowPower: boolean;
  software: boolean;
  recenter: number;
  onHover: (index: number | null, x: number, y: number) => void;
  onPick: (id: string | null) => void;
  wrap: React.RefObject<HTMLDivElement | null>;
}

interface Palette {
  [k: string]: THREE.Color;
}

const Hall = memo(function Hall({ layout, selectedId, hover, reduced, lowPower, software, recenter, onHover, onPick, wrap }: HallProps) {
  const geo = useMemo(buildParts, []);
  useEffect(() => () => disposeParts(geo), [geo]);
  const pal = useMemo<Palette>(() => {
    const p: Palette = {};
    for (const [k, tok] of Object.entries(SCENE_COLORS)) p[k] = cssColor(tok);
    for (const s of ['ok', 'warn', 'down', 'nodata'] as const) p[s] = cssColor(stateVisual(s).color);
    return p;
  }, []);
  // Lido da paleta (getComputedStyle uma vez), nunca por quadro.
  const stateColor = useCallback((u: PlacedUnit) => pal[u.visual.state], [pal]);

  const selIndex = layout.units.findIndex((u) => u.id === selectedId);
  const pick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > CLICK_SLOP_PX || e.instanceId == null) return;
    const u = layout.units[e.instanceId];
    if (u) onPick(u.id);
  };

  return (
    <>
      <color attach="background" args={[pal.bg]} />
      <fog attach="fog" args={[pal.bg, fitDistance(layout.bounds.radius) * 1.5, fitDistance(layout.bounds.radius) * 3.2]} />
      <Lights layout={layout} shadows={!lowPower} sky={software ? 1.2 : 0.5} />
      {software ? null : <Environment />}
      <Floor layout={layout} pal={pal} />
      <Racks layout={layout} geo={geo} pal={pal} lowPower={lowPower} />
      <Units layout={layout} geo={geo} pal={pal} reduced={reduced} stateColor={stateColor} lite={software} />
      <Links
        layout={layout}
        pal={pal}
        focusIds={[hover != null ? layout.units[hover]?.id : null, selIndex >= 0 ? layout.units[selIndex].id : null]}
      />
      <Pools layout={layout} geo={geo} pal={pal} />
      <Highlight geo={geo} unit={hover != null ? layout.units[hover] : null} color={pal.hover} ring={false} />
      <Highlight geo={geo} unit={selIndex >= 0 ? layout.units[selIndex] : null} color={pal.select} ring />
      <Hits
        layout={layout}
        geo={geo}
        onMove={(e) => {
          e.stopPropagation();
          onHover(e.instanceId ?? null, e.nativeEvent.offsetX, e.nativeEvent.offsetY);
        }}
        onOut={() => onHover(null, 0, 0)}
        onClick={pick}
      />
      <CameraRig layout={layout} selectedId={selectedId} reduced={reduced} recenter={recenter} wrap={wrap} />
      <FirstFrame wrap={wrap} />
    </>
  );
});

function Lights({ layout, shadows, sky }: { layout: FleetLayout; shadows: boolean; sky: number }) {
  const key = useRef<THREE.DirectionalLight>(null);
  const r = layout.bounds.radius;
  const [cx, , cz] = layout.bounds.center;
  useLayoutEffect(() => {
    const l = key.current;
    if (!l) return;
    // Direções do adendo, escaladas ao tamanho do salão; a sombra cobre a frota toda.
    const k = Math.max(1, r / 8);
    l.position.set(cx + 6 * k, 10 * k, cz + 6 * k);
    l.target.position.set(cx, 0, cz);
    l.target.updateMatrixWorld();
    const cam = l.shadow.camera;
    cam.left = cam.bottom = -r * 1.1;
    cam.right = cam.top = r * 1.1;
    cam.near = 0.5;
    cam.far = 40 * k;
    cam.updateProjectionMatrix();
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.02;
  }, [r, cx, cz]);
  return (
    <>
      <hemisphereLight args={['#a7aaae', '#0a0b0d', sky]} />
      <directionalLight
        ref={key}
        color="#fff4e6"
        intensity={2}
        castShadow={shadows}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <directionalLight color="#cfd8e3" intensity={0.6} position={[-8, 4, -2]} />
      <directionalLight color="#9fb4c8" intensity={1} position={[-2, 6, -10]} />
    </>
  );
}

/** RoomEnvironment local via PMREM: reflexo do metal sem HDR baixado. */
function Environment() {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.35;
    invalidate();
    return () => {
      scene.environment = null;
      env.dispose();
      room.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, invalidate]);
  return null;
}

function Floor({ layout, pal }: { layout: FleetLayout; pal: Palette }) {
  const size = Math.ceil(layout.bounds.radius * 4 + 10);
  const grid = useMemo(() => {
    const g = new THREE.GridHelper(size, size, pal.floorLine, pal.floorLine);
    (g.material as THREE.Material).depthWrite = false;
    g.position.set(layout.bounds.center[0], 0.002, layout.bounds.center[2]);
    return g;
  }, [size, pal, layout.bounds.center]);
  useEffect(() => () => grid.dispose(), [grid]);
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} position={[layout.bounds.center[0], 0, layout.bounds.center[2]]} receiveShadow>
        <planeGeometry args={[size, size]} />
        <meshStandardMaterial color={pal.floor} roughness={0.95} metalness={0} />
      </mesh>
      <primitive object={grid} />
    </>
  );
}

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const S = new THREE.Vector3();
const P = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

function at(p: Vec3, dx = 0, dy = 0, dz = 0, sx = 1, sy = 1, sz = 1, ry = 0): THREE.Matrix4 {
  Q.setFromAxisAngle(UP, ry);
  return M.compose(P.set(p[0] + dx, p[1] + dy, p[2] + dz), Q, S.set(sx, sy, sz));
}

/** InstancedMesh com matrizes (e cores) postas uma vez por layout. */
function useInstances(
  ref: React.RefObject<THREE.InstancedMesh | null>,
  count: number,
  fill: (i: number, mesh: THREE.InstancedMesh) => void,
  deps: unknown[],
) {
  const { invalidate } = useThree();
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    for (let i = 0; i < count; i++) fill(i, mesh);
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

function Racks({ layout, geo, pal, lowPower }: { layout: FleetLayout; geo: PartGeometries; pal: Palette; lowPower: boolean }) {
  const racks = layout.racks;
  const shelfCount = racks.reduce((n, r) => n + r.shelves + 1, 0);
  const posts = useRef<THREE.InstancedMesh>(null);
  const shelves = useRef<THREE.InstancedMesh>(null);
  const plinths = useRef<THREE.InstancedMesh>(null);
  const contacts = useRef<THREE.InstancedMesh>(null);
  const metal = useMemo(() => new THREE.MeshStandardMaterial({ color: pal.metal, roughness: 0.62, metalness: 0.7 }), [pal]);
  const contactMat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: contactTexture(), transparent: true, opacity: 0.35, depthWrite: false }),
    [],
  );
  useEffect(() => () => (metal.dispose(), contactMat.map?.dispose(), contactMat.dispose()), [metal, contactMat]);

  const height = rackTopY;
  useInstances(
    posts,
    racks.length * 4,
    (i, mesh) => {
      const r = racks[Math.floor(i / 4)];
      const c = i % 4;
      const sx = c % 2 ? 1 : -1;
      const sz = c < 2 ? 1 : -1;
      mesh.setMatrixAt(i, at(r.position, sx * (RACK_WIDTH / 2 - 0.03), 0, sz * (RACK_DEPTH / 2 - 0.03), 1, height(r.shelves), 1));
    },
    [layout],
  );
  useInstances(
    shelves,
    shelfCount,
    (() => {
      const flat: { p: Vec3; y: number }[] = [];
      for (const r of racks) {
        for (let s = 0; s < r.shelves; s++) flat.push({ p: r.position, y: SHELF_Y0 + s * SHELF_PITCH });
        flat.push({ p: r.position, y: height(r.shelves) }); // tampo
      }
      return (i: number, mesh: THREE.InstancedMesh) => mesh.setMatrixAt(i, at(flat[i].p, 0, flat[i].y));
    })(),
    [layout],
  );
  useInstances(plinths, racks.length, (i, mesh) => mesh.setMatrixAt(i, at(racks[i].position)), [layout]);
  useInstances(contacts, racks.length, (i, mesh) => mesh.setMatrixAt(i, at(racks[i].position, 0, 0.004)), [layout]);

  return (
    <>
      <instancedMesh key={`p${racks.length}`} ref={posts} args={[geo.post, metal, racks.length * 4]} castShadow receiveShadow />
      <instancedMesh key={`s${shelfCount}`} ref={shelves} args={[geo.shelf, metal, shelfCount]} castShadow receiveShadow />
      <instancedMesh key={`b${racks.length}`} ref={plinths} args={[geo.plinth, metal, racks.length]} receiveShadow />
      {lowPower ? <instancedMesh key={`c${racks.length}`} ref={contacts} args={[geo.contact, contactMat, racks.length]} /> : null}
    </>
  );
}

function Units({
  layout,
  geo,
  pal,
  reduced,
  stateColor,
  lite,
}: {
  layout: FleetLayout;
  geo: PartGeometries;
  pal: Palette;
  reduced: boolean;
  stateColor: (u: PlacedUnit) => THREE.Color;
  /** GL por software: só caixas, metal fosco (sem mapa de ambiente o metal sairia preto). */
  lite: boolean;
}) {
  const units = layout.units;
  const n = units.length;
  const full = layout.lod === 'full' && !lite;
  const metal = lite ? 0.3 : 1;
  const mats = useMemo(() => {
    const hatch = hatchTexture();
    return {
      pcb: new THREE.MeshStandardMaterial({ color: pal.pcb, roughness: 0.72, metalness: 0.05 }),
      parts: new THREE.MeshStandardMaterial({ color: pal.chassis, roughness: 0.48, metalness: 0.78 * metal }),
      sink: new THREE.MeshStandardMaterial({ color: pal.heatsink, roughness: 0.38, metalness: 0.95 * metal }),
      fan: new THREE.MeshStandardMaterial({ color: pal.fan, roughness: 0.6, metalness: 0 }),
      chassis: new THREE.MeshStandardMaterial({ color: pal.chassis, roughness: 0.5, metalness: 0.78 * metal }),
      led: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      hatch: new THREE.MeshStandardMaterial({ color: pal.nodata, map: hatch, roughness: 0.9, metalness: 0 }),
      gauge: new THREE.MeshBasicMaterial({ color: pal.link, toneMapped: false }),
      marker: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    };
  }, [pal, metal]);
  useEffect(
    () => () => {
      mats.hatch.map?.dispose();
      for (const m of Object.values(mats)) m.dispose();
    },
    [mats],
  );

  const board = useRef<THREE.InstancedMesh>(null);
  const parts = useRef<THREE.InstancedMesh>(null);
  const sink = useRef<THREE.InstancedMesh>(null);
  const frame = useRef<THREE.InstancedMesh>(null);
  const rotor = useRef<THREE.InstancedMesh>(null);
  const angles = useRef<Float32Array>(new Float32Array(0));
  const body = useRef<THREE.InstancedMesh>(null);
  const led = useRef<THREE.InstancedMesh>(null);
  const strip = useRef<THREE.InstancedMesh>(null);
  const hatch = useRef<THREE.InstancedMesh>(null);
  const gauge = useRef<THREE.InstancedMesh>(null);
  const marker = useRef<THREE.InstancedMesh>(null);

  const dimColor = useMemo(() => new THREE.Color(0.5, 0.5, 0.52), []);
  const white = useMemo(() => new THREE.Color(1, 1, 1), []);
  const tmp = useMemo(() => new THREE.Color(), []);
  const bodyTint = (u: PlacedUnit) => (u.visual.dim ? dimColor : white);
  const place = (mesh: THREE.InstancedMesh, i: number, tint = true) => {
    mesh.setMatrixAt(i, at(units[i].position));
    if (tint) mesh.setColorAt(i, bodyTint(units[i]));
  };
  const deps = [layout];
  useInstances(board, n, (i, m) => place(m, i), deps);
  useInstances(parts, n, (i, m) => place(m, i), deps);
  useInstances(sink, n, (i, m) => place(m, i), deps);
  useInstances(frame, n, (i, m) => place(m, i, false), deps);
  useInstances(body, n, (i, m) => place(m, i), deps);
  useInstances(
    rotor,
    n,
    (i, m) =>
      m.setMatrixAt(i, at(units[i].position, U.sinkX, (U.finTop + U.fanTop) / 2, U.sinkZ, 1, 1, 1, angles.current[i] ?? i * 0.7)),
    deps,
  );
  const ledColor = (u: PlacedUnit, intensity = u.visual.emissive) => tmp.copy(stateColor(u)).multiplyScalar(ledFactor(intensity));
  const top = full ? 0 : 0.26 - U.boardTop;
  useInstances(
    led,
    n,
    (i, m) => {
      m.setMatrixAt(i, at(units[i].position, 0, top));
      m.setColorAt(i, ledColor(units[i]));
    },
    deps,
  );
  useInstances(
    strip,
    n,
    (i, m) => {
      const u = units[i];
      m.setMatrixAt(i, u.visual.hatched ? ZERO : at(u.position, 0, top));
      m.setColorAt(i, ledColor(u));
    },
    deps,
  );
  useInstances(hatch, n, (i, m) => m.setMatrixAt(i, units[i].visual.hatched ? at(units[i].position, 0, top) : ZERO), deps);
  useInstances(
    gauge,
    n,
    (i, m) => {
      const u = units[i];
      m.setMatrixAt(i, u.hashFrac == null ? ZERO : at(u.position, -0.43, U.boardTop + top, -0.43, 1, 0.04 + 0.42 * u.hashFrac, 1));
    },
    deps,
  );
  useInstances(
    marker,
    n,
    (i, m) => {
      const u = units[i];
      m.setMatrixAt(i, u.alertLevel ? at(u.position, 0, 0.62, 0) : ZERO);
      const c = u.alertLevel === 'crit' ? pal.down : u.alertLevel === 'warn' ? pal.warn : pal.nodata;
      m.setColorAt(i, c ?? white);
    },
    deps,
  );

  // Ventoinhas (rpm real) e pulso de ATENÇÃO. Com movimento reduzido: tudo parado, LED fixo em 1.0.
  useLayoutEffect(() => {
    // Mesmo número de máquinas: a fase das pás continua (sem salto a cada leitura de 15 s).
    if (angles.current.length !== units.length) angles.current = Float32Array.from(units, (_, i) => i * 0.7);
    if (reduced) {
      const m = led.current;
      const s = strip.current;
      units.forEach((u, i) => {
        if (!u.visual.pulse) return;
        m?.setColorAt(i, ledColor(u, u.visual.pulse[1]));
        if (!u.visual.hatched) s?.setColorAt(i, ledColor(u, u.visual.pulse[1]));
      });
      if (m?.instanceColor) m.instanceColor.needsUpdate = true;
      if (s?.instanceColor) s.instanceColor.needsUpdate = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, reduced]);
  const spinning = useMemo(() => units.map((u, i) => (u.fanSpin > 0 ? i : -1)).filter((i) => i >= 0), [units]);
  const pulsing = useMemo(() => units.map((u, i) => (u.visual.pulse ? i : -1)).filter((i) => i >= 0), [units]);
  useFrame((state, dt) => {
    if (reduced) return;
    const step = Math.min(dt, 0.1);
    if (full && spinning.length && rotor.current) {
      for (const i of spinning) {
        angles.current[i] += units[i].fanSpin * Math.PI * 2 * step;
        rotor.current.setMatrixAt(
          i,
          at(units[i].position, U.sinkX, (U.finTop + U.fanTop) / 2, U.sinkZ, 1, 1, 1, angles.current[i]),
        );
      }
      rotor.current.instanceMatrix.needsUpdate = true;
    }
    if (pulsing.length && led.current) {
      const w = 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * Math.PI * 2 * PULSE_HZ);
      for (const i of pulsing) {
        const [lo, hi] = units[i].visual.pulse!;
        const c = ledColor(units[i], lo + (hi - lo) * w);
        led.current.setColorAt(i, c);
        strip.current?.setColorAt(i, c);
      }
      if (led.current.instanceColor) led.current.instanceColor.needsUpdate = true;
      if (strip.current?.instanceColor) strip.current.instanceColor.needsUpdate = true;
    }
  });

  if (n === 0) return null;
  return (
    <>
      {full ? (
        <>
          <instancedMesh key={`bd${n}`} ref={board} args={[geo.board, mats.pcb, n]} castShadow receiveShadow />
          <instancedMesh key={`pt${n}`} ref={parts} args={[geo.parts, mats.parts, n]} castShadow />
          <instancedMesh key={`hs${n}`} ref={sink} args={[geo.heatsink, mats.sink, n]} castShadow receiveShadow />
          <instancedMesh key={`ff${n}`} ref={frame} args={[geo.fanFrame, mats.fan, n]} castShadow />
          <instancedMesh key={`ro${n}`} ref={rotor} args={[geo.rotor, mats.fan, n]} />
        </>
      ) : (
        <instancedMesh key={`bx${n}`} ref={body} args={[geo.boxUnit, mats.chassis, n]} castShadow receiveShadow />
      )}
      <instancedMesh key={`ld${n}`} ref={led} args={[geo.led, mats.led, n]} />
      <instancedMesh key={`st${n}`} ref={strip} args={[geo.strip, mats.led, n]} />
      <instancedMesh key={`ht${n}`} ref={hatch} args={[geo.hatch, mats.hatch, n]} />
      <instancedMesh key={`gg${n}`} ref={gauge} args={[geo.gauge, mats.gauge, n]} />
      <instancedMesh key={`mk${n}`} ref={marker} args={[geo.marker, mats.marker, n]} />
    </>
  );
}

function Hits({
  layout,
  geo,
  onMove,
  onOut,
  onClick,
}: {
  layout: FleetLayout;
  geo: PartGeometries;
  onMove: (e: ThreeEvent<PointerEvent>) => void;
  onOut: () => void;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  const n = layout.units.length;
  useInstances(ref, n, (i, m) => m.setMatrixAt(i, at(layout.units[i].position)), [layout]);
  if (!n) return null;
  return (
    <instancedMesh
      key={`hit${n}`}
      name="s3d-hits"
      ref={ref}
      args={[geo.hit, mat, n]}
      onPointerMove={onMove}
      onPointerOut={onOut}
      onClick={onClick}
    />
  );
}

function Highlight({ geo, unit, color, ring }: { geo: PartGeometries; unit: PlacedUnit | null; color: THREE.Color; ring: boolean }) {
  const { invalidate } = useThree();
  useEffect(() => invalidate(), [unit, invalidate]);
  if (!unit) return null;
  const [x, y, z] = unit.position;
  return (
    <group position={[x, y, z]}>
      <lineSegments geometry={geo.edges}>
        <lineBasicMaterial color={color} toneMapped={false} />
      </lineSegments>
      {ring ? (
        <mesh geometry={geo.ring} position={[0, 0.004, 0]}>
          <meshBasicMaterial color={color} toneMapped={false} side={THREE.DoubleSide} transparent opacity={0.7} depthWrite={false} />
        </mesh>
      ) : null}
    </group>
  );
}

function segments(links: Link[]): THREE.BufferGeometry | null {
  if (!links.length) return null;
  const arr = new Float32Array(links.length * 6);
  links.forEach((l, i) => arr.set([...l.from, ...l.to], i * 6));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  return g;
}

function Links({ layout, pal, focusIds }: { layout: FleetLayout; pal: Palette; focusIds: (string | null | undefined)[] }) {
  const all = useMemo(() => [...layout.poolLinks, ...layout.agentLinks], [layout]);
  const sets = useMemo(
    () => ({ on: segments(all.filter((l) => l.active)), off: segments(all.filter((l) => !l.active)) }),
    [all],
  );
  useEffect(() => () => (sets.on?.dispose(), sets.off?.dispose()), [sets]);
  const [fa, fb] = focusIds;
  const focus = useMemo(
    () => segments(all.filter((l) => (fa != null && l.ids.includes(fa)) || (fb != null && l.ids.includes(fb)))),
    [all, fa, fb],
  );
  useEffect(() => () => focus?.dispose(), [focus]);
  const { invalidate } = useThree();
  useEffect(() => invalidate(), [focus, invalidate]);
  return (
    <>
      {sets.on ? (
        <lineSegments geometry={sets.on}>
          <lineBasicMaterial color={pal.link} transparent opacity={0.35} toneMapped={false} />
        </lineSegments>
      ) : null}
      {sets.off ? (
        <lineSegments geometry={sets.off}>
          <lineBasicMaterial color={pal.link} transparent opacity={0.12} toneMapped={false} />
        </lineSegments>
      ) : null}
      {focus ? (
        <lineSegments geometry={focus}>
          <lineBasicMaterial color={pal.link} transparent opacity={0.8} toneMapped={false} />
        </lineSegments>
      ) : null}
    </>
  );
}

function Pools({ layout, geo, pal }: { layout: FleetLayout; geo: PartGeometries; pal: Palette }) {
  return (
    <>
      {layout.pools.map((p) => (
        // Poste apoiado no piso; a cabeça fica na altura onde os enlaces chegam.
        <group key={p.key} position={[p.position[0], 0, p.position[2]]}>
          <mesh geometry={geo.poolBase} castShadow receiveShadow>
            <meshStandardMaterial color={pal.metal} roughness={0.6} metalness={0.7} />
          </mesh>
          <mesh geometry={geo.poolMast} scale={[1, Math.max(0.1, p.position[1] - 0.22), 1]} castShadow>
            <meshStandardMaterial color={pal.metal} roughness={0.6} metalness={0.7} />
          </mesh>
          <group position={[0, p.position[1], 0]}>
            <mesh geometry={geo.poolHead} castShadow>
              <meshStandardMaterial color={pal.chassis} roughness={0.5} metalness={0.78} />
            </mesh>
            <mesh geometry={geo.poolBand}>
              <meshBasicMaterial color={pal.link} toneMapped={false} />
            </mesh>
          </group>
        </group>
      ))}
      {layout.agent ? (
        <group position={layout.agent.position}>
          <mesh geometry={geo.agentBody} castShadow>
            <meshStandardMaterial color={pal.chassis} roughness={0.5} metalness={0.78} />
          </mesh>
          <mesh geometry={geo.agentLed}>
            <meshBasicMaterial color={layout.agent.alive ? pal.ok : pal.down} toneMapped={false} />
          </mesh>
        </group>
      ) : null}
    </>
  );
}

// ── Câmera, picks e prontidão ──────────────────────────────────────────

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

function CameraRig({
  layout,
  selectedId,
  reduced,
  recenter,
  wrap,
}: {
  layout: FleetLayout;
  selectedId: string | null;
  reduced: boolean;
  recenter: number;
  wrap: React.RefObject<HTMLDivElement | null>;
}) {
  const { camera, gl, invalidate, size, scene } = useThree();
  const controls = useRef<OrbitControls | null>(null);
  const tween = useRef<{ t0: number; fromT: THREE.Vector3; toT: THREE.Vector3; fromP: THREE.Vector3; toP: THREE.Vector3 } | null>(null);
  const fit = fitDistance(layout.bounds.radius);
  const picksTimer = useRef<number | undefined>(undefined);

  const reportPicks = useCallback(() => {
    window.clearTimeout(picksTimer.current);
    picksTimer.current = window.setTimeout(() => {
      const el = wrap.current;
      if (!el) return;
      const w = gl.domElement.clientWidth;
      const h = gl.domElement.clientHeight;
      const v = new THREE.Vector3();
      const ray = new THREE.Raycaster();
      const ndc = new THREE.Vector2();
      const hits = scene.getObjectByName('s3d-hits');
      const picks: { id: string; x: number; y: number }[] = [];
      // Ponto na borda frontal (visível da câmera); só entra se um raio ali acerta esta máquina primeiro.
      layout.units.forEach((u, i) => {
        v.set(u.position[0], u.position[1] + 0.12, u.position[2] + 0.42).project(camera);
        if (v.z > 1 || Math.abs(v.x) > 0.98 || Math.abs(v.y) > 0.98) return;
        if (hits) {
          ray.setFromCamera(ndc.set(v.x, v.y), camera);
          if (ray.intersectObject(hits, false)[0]?.instanceId !== i) return;
        }
        picks.push({ id: u.id, x: Math.round(((v.x + 1) / 2) * w), y: Math.round(((1 - v.y) / 2) * h) });
      });
      el.setAttribute('data-picks', JSON.stringify(picks));
    }, 150);
  }, [camera, gl, layout, wrap, scene]);
  useEffect(() => () => window.clearTimeout(picksTimer.current), []);

  useEffect(() => {
    const c = new OrbitControls(camera, gl.domElement);
    const home = homePose(layout);
    camera.position.copy(home.position);
    c.target.copy(home.target);
    c.enableDamping = !reduced;
    c.dampingFactor = 0.08;
    c.minPolarAngle = 20 * DEG;
    c.maxPolarAngle = 80 * DEG;
    c.minAzimuthAngle = HOME_AZIMUTH - 90 * DEG;
    c.maxAzimuthAngle = HOME_AZIMUTH + 90 * DEG;
    // Mínimo menor que 0,5× o enquadramento: numa frota grande é preciso chegar perto de uma máquina.
    c.minDistance = Math.max(2, fit * 0.12);
    c.maxDistance = fit * 2;
    c.screenSpacePanning = false;
    const { min, max } = layout.bounds;
    const onChange = () => {
      c.target.set(
        THREE.MathUtils.clamp(c.target.x, min[0], max[0]),
        THREE.MathUtils.clamp(c.target.y, 0, Math.max(1, max[1])),
        THREE.MathUtils.clamp(c.target.z, min[2], max[2]),
      );
      invalidate();
      reportPicks();
    };
    c.addEventListener('change', onChange);
    c.update();
    controls.current = c;
    invalidate();
    reportPicks();
    return () => {
      c.removeEventListener('change', onChange);
      c.dispose();
      controls.current = null;
    };
    // Recria só quando o salão muda de tamanho, não a cada quadro de telemetria.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, gl, layout.bounds.radius, layout.units.length, reduced]);

  useEffect(() => reportPicks(), [size.width, size.height, layout, reportPicks]);

  const goTo = useCallback(
    (toT: THREE.Vector3, toP: THREE.Vector3) => {
      const c = controls.current;
      if (!c) return;
      if (reduced) {
        c.target.copy(toT);
        camera.position.copy(toP);
        c.update();
        invalidate();
        return;
      }
      tween.current = { t0: performance.now(), fromT: c.target.clone(), toT, fromP: camera.position.clone(), toP };
      invalidate();
    },
    [camera, invalidate, reduced],
  );

  // Enquadra a máquina quando a seleção muda (não na montagem: a vista inicial é a frota).
  const lastSel = useRef(selectedId);
  useEffect(() => {
    if (lastSel.current === selectedId) return;
    lastSel.current = selectedId;
    const u = layout.units.find((x) => x.id === selectedId);
    const c = controls.current;
    if (!u || !c) return;
    const toT = new THREE.Vector3(u.position[0], u.position[1] + 0.2, u.position[2]);
    const dir = camera.position.clone().sub(c.target).normalize();
    const dist = Math.min(camera.position.distanceTo(c.target), Math.max(c.minDistance, Math.min(9, fit * 0.45)));
    goTo(toT, toT.clone().addScaledVector(dir, dist));
  }, [selectedId, layout, camera, fit, goTo]);

  const lastRecenter = useRef(recenter);
  useEffect(() => {
    if (lastRecenter.current === recenter) return;
    lastRecenter.current = recenter;
    const home = homePose(layout);
    goTo(home.target, home.position);
  }, [recenter, layout, goTo]);

  useFrame(() => {
    const c = controls.current;
    if (!c) return;
    const tw = tween.current;
    if (tw) {
      const k = Math.min(1, (performance.now() - tw.t0) / CAMERA_EASE_MS);
      const e = easeOut(k);
      c.target.lerpVectors(tw.fromT, tw.toT, e);
      camera.position.lerpVectors(tw.fromP, tw.toP, e);
      if (k >= 1) tween.current = null;
      invalidate();
    }
    c.update(); // amortecimento: 'change' chama invalidate enquanto a câmera ainda se move
  });
  return null;
}

function FirstFrame({ wrap }: { wrap: React.RefObject<HTMLDivElement | null> }) {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    requestAnimationFrame(() => wrap.current?.setAttribute('data-ready', 'true'));
  });
  return null;
}
