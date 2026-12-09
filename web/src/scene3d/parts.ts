// Geometria procedural das peças (só no chunk 3D). Nada baixado: CSP sem
// blob, sem worker, sem wasm. Origem de cada máquina = centro da base da
// placa, sobre a prateleira; frente = +z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RACK_DEPTH, RACK_WIDTH } from './layout';

function box(w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

function cyl(r: number, h: number, x: number, y: number, z: number, seg = 12): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, h, seg);
  g.translate(x, y, z);
  return g;
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()), false)!;
  for (const p of parts) p.dispose();
  return g;
}

/** Alturas da máquina estilo Bitaxe (m). */
export const U = {
  standoff: 0.03,
  boardTop: 0.065,
  sinkBase: 0.115,
  finTop: 0.235,
  fanTop: 0.275,
  sinkX: -0.04,
  sinkZ: -0.03,
};

export interface PartGeometries {
  board: THREE.BufferGeometry;
  parts: THREE.BufferGeometry;
  heatsink: THREE.BufferGeometry;
  fanFrame: THREE.BufferGeometry;
  rotor: THREE.BufferGeometry;
  led: THREE.BufferGeometry;
  strip: THREE.BufferGeometry;
  hatch: THREE.BufferGeometry;
  gauge: THREE.BufferGeometry;
  marker: THREE.BufferGeometry;
  hit: THREE.BufferGeometry;
  boxUnit: THREE.BufferGeometry;
  edges: THREE.BufferGeometry;
  ring: THREE.BufferGeometry;
  post: THREE.BufferGeometry;
  shelf: THREE.BufferGeometry;
  plinth: THREE.BufferGeometry;
  contact: THREE.BufferGeometry;
  poolBase: THREE.BufferGeometry;
  poolMast: THREE.BufferGeometry;
  poolHead: THREE.BufferGeometry;
  poolBand: THREE.BufferGeometry;
  agentBody: THREE.BufferGeometry;
  agentLed: THREE.BufferGeometry;
}

export function buildParts(): PartGeometries {
  const { standoff, boardTop, sinkBase, finTop, fanTop, sinkX, sinkZ } = U;
  const boardH = boardTop - standoff;
  const board = merged([
    box(0.92, boardH, 0.92, 0, standoff + boardH / 2, 0),
    // espaçadores nos quatro cantos
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => cyl(0.022, standoff, sx * 0.4, standoff / 2, sz * 0.4, 8))),
  ]);

  // Componentes reais de uma placa de mineração pequena: módulo ESP32 blindado,
  // indutores do regulador, capacitores, conector de força, USB-C, botões.
  const t = boardTop;
  const parts = merged([
    box(0.2, 0.025, 0.27, 0.29, t + 0.0125, -0.22), // ESP32 com blindagem
    box(0.16, 0.004, 0.06, 0.29, t + 0.027, -0.07), // antena impressa
    ...[-0.18, -0.06, 0.06, 0.18].map((z) => box(0.075, 0.05, 0.075, -0.37, t + 0.025, z)), // indutores
    ...[-0.12, 0, 0.12].map((z) => cyl(0.022, 0.05, -0.27, t + 0.025, z + 0.06, 10)), // capacitores
    box(0.13, 0.09, 0.15, -0.3, t + 0.045, -0.37), // conector de força (barrel)
    box(0.09, 0.03, 0.07, 0.08, t + 0.015, -0.425), // USB-C
    box(0.04, 0.02, 0.04, 0.3, t + 0.01, 0.3), // botão BOOT
    box(0.04, 0.02, 0.04, 0.38, t + 0.01, 0.3), // botão RESET
    box(0.22, 0.012, 0.12, 0.24, t + 0.006, 0.14), // display OLED (corpo)
  ]);

  const fins: THREE.BufferGeometry[] = [];
  const nFins = 11;
  for (let i = 0; i < nFins; i++) {
    const x = sinkX - 0.22 + (i * 0.44) / (nFins - 1);
    fins.push(box(0.016, finTop - sinkBase, 0.46, x, (sinkBase + finTop) / 2, sinkZ));
  }
  const heatsink = merged([box(0.48, sinkBase - boardTop, 0.48, sinkX, (boardTop + sinkBase) / 2, sinkZ), ...fins]);

  // Ventoinha de 50 mm sobre o dissipador: moldura quadrada fixa + rotor que gira em Y.
  const fy = (finTop + fanTop) / 2;
  const fh = fanTop - finTop;
  const fanFrame = merged([
    box(0.5, fh, 0.05, sinkX, fy, sinkZ - 0.225),
    box(0.5, fh, 0.05, sinkX, fy, sinkZ + 0.225),
    box(0.05, fh, 0.4, sinkX - 0.225, fy, sinkZ),
    box(0.05, fh, 0.4, sinkX + 0.225, fy, sinkZ),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => cyl(0.012, fh + 0.004, sinkX + sx * 0.215, fy, sinkZ + sz * 0.215, 6))),
  ]);
  const blades: THREE.BufferGeometry[] = [cyl(0.07, fh * 0.9, 0, 0, 0, 20)];
  for (let i = 0; i < 7; i++) {
    const b = new THREE.BoxGeometry(0.15, fh * 0.35, 0.055);
    b.rotateX(0.45); // passo da pá
    b.translate(0.13, 0, 0);
    b.rotateY((i * Math.PI * 2) / 7);
    blades.push(b);
  }
  const rotor = merged(blades); // centrado na origem; a instância põe em (sinkX, fy, sinkZ)

  const led = box(0.05, 0.03, 0.035, 0.4, t + 0.015, 0.42);
  const strip = box(0.52, 0.014, 0.014, -0.12, t + 0.007, 0.452);
  const hatch = box(0.52, 0.004, 0.09, -0.12, t + 0.002, 0.4);
  const gauge = box(0.035, 1, 0.035, 0, 0.5, 0); // escala y = altura
  const marker = new THREE.ConeGeometry(0.075, 0.17, 3);
  marker.rotateX(Math.PI);
  const hit = box(1, 0.32, 1, 0, 0.16, 0); // altura real da máquina: não rouba o clique da prateleira de baixo
  const boxUnit = box(0.92, 0.26, 0.92, 0, 0.13, 0);
  const edges = new THREE.EdgesGeometry(box(1.02, 0.36, 1.02, 0, 0.18, 0));
  const ring = new THREE.RingGeometry(0.68, 0.71, 64);
  ring.rotateX(-Math.PI / 2);

  const post = box(0.06, 1, 0.06, 0, 0.5, 0);
  const shelf = merged([
    box(RACK_WIDTH, 0.03, RACK_DEPTH, 0, -0.015, 0),
    box(RACK_WIDTH, 0.05, 0.025, 0, -0.025, RACK_DEPTH / 2), // lábio frontal
    box(RACK_WIDTH, 0.05, 0.025, 0, -0.025, -RACK_DEPTH / 2),
  ]);
  const plinth = box(RACK_WIDTH + 0.12, 0.08, RACK_DEPTH + 0.12, 0, 0.04, 0);
  const contact = new THREE.PlaneGeometry(RACK_WIDTH + 1.2, RACK_DEPTH + 1.2);
  contact.rotateX(-Math.PI / 2);

  // Pool: um poste com "cabeça" de servidor; só existe para pools vistos na telemetria.
  const poolBase = cyl(0.35, 0.06, 0, 0.03, 0, 24);
  const poolMast = cyl(0.05, 1, 0, 0.5, 0, 10); // escala y = altura até a cabeça
  const poolHead = merged([
    box(0.9, 0.45, 0.5, 0, 0, 0),
    ...[-0.12, 0, 0.12].map((y) => box(0.7, 0.012, 0.01, 0, y, 0.255)), // frisos da frente do servidor
  ]);
  const poolBand = box(0.92, 0.04, 0.52, 0, -0.2, 0);
  const agentBody = merged([box(0.5, 0.12, 0.35, 0, 0.06, 0), box(0.44, 0.02, 0.29, 0, 0.13, 0)]);
  const agentLed = box(0.06, 0.03, 0.02, 0.17, 0.08, 0.18);

  return {
    board, parts, heatsink, fanFrame, rotor, led, strip, hatch, gauge, marker, hit, boxUnit, edges, ring,
    post, shelf, plinth, contact, poolBase, poolMast, poolHead, poolBand, agentBody, agentLed,
  };
}

export function disposeParts(p: PartGeometries): void {
  for (const g of Object.values(p)) g.dispose();
}

/** Listras diagonais 8×8 para a faixa SEM DADOS (equivalente à célula tracejada do 2D). */
export function hatchTexture(): THREE.DataTexture {
  const n = 8;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const on = (x + y) % n < n / 2 ? 255 : 70;
      data.set([on, on, on, 255], (y * n + x) * 4);
    }
  const tex = new THREE.DataTexture(data, n, n);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Sombra de contato barata (radial) para aparelhos sem sombra em tempo real. */
export function contactTexture(): THREE.DataTexture {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / n - 0.5;
      const dy = (y + 0.5) / n - 0.5;
      const r = Math.min(1, Math.max(Math.abs(dx), Math.abs(dy)) * 2);
      const a = Math.round(255 * Math.pow(1 - r, 1.6));
      data.set([0, 0, 0, a], (y * n + x) * 4);
    }
  const tex = new THREE.DataTexture(data, n, n);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
