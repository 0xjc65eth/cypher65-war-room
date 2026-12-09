// Gera a figura isométrica "Enlace máquinas → pool" com o kit Anatomy.
// Saída: src/figures/enlace.svg.ts (SVG estático em string; a casca React só
// liga/desliga partes conforme as leituras reais). `--preview <arquivo>`
// também grava uma página HTML avulsa para conferir no navegador.
//   node scripts/build-figures.mjs [--preview /caminho/enlace.html]
import { writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as k from './anatomy/iso-kit.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const WIDTH = 640;
const HEIGHT = 340;

// ── Mundo (x, y no chão, z para cima; 1 unidade ≈ 1 px) ─────────────────
const PLATE = { x: -158, y: -58, w: 316, d: 122, r: 8 };
const PLATE_H = 10;
const FOOT_H = 4;

const RIG = { x: -134, y: -34, w: 100, d: 58, r: 2 };
const RIG_Z = 6;
const RIG_TOP = 40;
const FANS = [-108, -60];
const FAN_R = 15;

const RACK = { x: 64, y: -24, w: 46, d: 46, r: 2 };
const PED = { x: 58, y: -30, w: 58, d: 58, r: 3 };
const PED_H = 6;
const RACK_TOP = 50;
const MAST = [87, -1];
const LAMP_Z = 92;

const RIG_PORT = [-54, RIG.y + RIG.d + 3, 15];
const RACK_PORT = [80, RACK.y + RACK.d + 3, 14];
const CABLE_Y = 42;

const P = k.fitProjection(
  [...k.boxCorners(PLATE, -PLATE_H - FOOT_H, 0), [MAST[0], MAST[1], LAMP_Z + 12], [RIG.x, RIG.y, RIG_TOP + 6]],
  WIDTH,
  HEIGHT,
  { pad: 26, azimuth: 40 },
);

const at = (p) => k.iso(p, P);
const S = (paths, style) => k.solidSvg(paths, style);
const L = (d, style) => k.lineSvg(d, style);
const D = (points, style) => k.dotsSvg(points, style);
const byDepth = (pts) => [...pts].sort((a, b) => k.depthOf([a[0], a[1], 0], P) - k.depthOf([b[0], b[1], 0], P));

function plate() {
  const out = [`<path class="iso-halo" d="${k.haloOf(PLATE, -PLATE_H - FOOT_H, PLATE_H, P)}"/>`];
  for (const [x, y] of byDepth(k.corners(PLATE, 20))) {
    out.push(S(k.cylinder(x, y, 6.5, -PLATE_H - FOOT_H, 1.4, P, 28), { tone: 'lo' }));
    out.push(S(k.cylinder(x, y, 5, -PLATE_H - FOOT_H + 1.4, FOOT_H - 1.4, P, 28), { tone: 'mid' }));
  }
  out.push(S(k.slabOf(PLATE, -PLATE_H, PLATE_H, P, 8, 1.4), { tone: 'mid' }));
  out.push(L(k.planOutline(k.insetPlan(PLATE, 5), 0, P), { tone: 'lo' }));
  const screws = k.corners(PLATE, 10);
  out.push(L(screws.map(([x, y]) => k.ring(x, y, 2.2, 0, P, 16)).join(''), { tone: 'lo' }));
  out.push(D(screws.map(([x, y]) => at([x, y, 0])), { size: 0.5 }));
  // Régua na borda da frente.
  const strip = { x: -126, y: PLATE.y + PLATE.d - 13, w: 252, d: 6, r: 1 };
  out.push(S(k.slabOf(strip, 0, 0.6, P, 3), { tone: 'lo', crease: 'none' }));
  const ticks = k.topTicks(strip.x + 4, strip.x + strip.w - 4, 4, 5, strip.y + 0.8, 0.6, [1.8, 3.4], P);
  out.push(L(ticks.minor, { tone: 'lo' }), L(ticks.major, { tone: 'mid' }));
  out.push(D([at([strip.x + 2, strip.y + 3, 0.6]), at([strip.x + strip.w - 2, strip.y + 3, 0.6])], { size: 0.45 }));
  // Plaqueta de identificação com três linhas gravadas.
  const tag = { x: -150, y: 18, w: 12, d: 30, r: 1 };
  out.push(S(k.slabOf(tag, 0, 0.8, P, 3, 0.3), { tone: 'mid' }));
  for (const x of [-147, -144, -141]) {
    out.push(L(k.lineOnTop([x, tag.y + 6], [x, tag.y + tag.d - 6], 0.8, P), { tone: 'lo', free: 'both' }));
  }
  out.push(D([at([-144, tag.y + 2.5, 0.8]), at([-144, tag.y + tag.d - 2.5, 0.8])], { size: 0.4 }));
  return out.join('');
}

function rig() {
  const out = [`<path class="iso-halo" d="${k.haloOf(k.insetPlan(RIG, 2), 0, 0.1, P)}" style="filter:blur(4px)"/>`];
  // Trilhos sob o chassi.
  for (const y of [RIG.y + 4, RIG.y + RIG.d - 10]) {
    out.push(S(k.slabOf({ x: RIG.x + 4, y, w: RIG.w - 8, d: 6, r: 1 }, 0, RIG_Z, P, 3, 0.4), { tone: 'lo' }));
    out.push(D([RIG.x + 9, RIG.x + RIG.w - 9].map((x) => at([x, y + 3, RIG_Z])), { size: 0.4 }));
  }
  // Chassi com costuras laterais.
  out.push(
    S(k.slabOf(RIG, RIG_Z, RIG_TOP - RIG_Z, P, 4, 0.8), {
      tone: 'mid',
      inner: L(k.sideSeam(RIG, 16, P, 4) + k.sideSeam(RIG, 30, P, 4), { tone: 'faint' }),
    }),
  );
  // Aletas do dissipador na face da frente (y+): fendas fechadas.
  const front = RIG.y + RIG.d;
  const vent = [[RIG.x + 6, front, 18], [RIG.x + 42, front, 18], [RIG.x + 42, front, 28], [RIG.x + 6, front, 28]];
  out.push(L(k.pathOf(vent.map(at), true), { tone: 'faint' }));
  for (let x = RIG.x + 10; x <= RIG.x + 38; x += 4) {
    out.push(L(k.segment([x, front, 18], [x, front, 28], P), { tone: 'lo' }));
  }
  // Porta de rede e LEDs de status.
  out.push(S(k.slabOf({ x: RIG_PORT[0] - 5, y: front, w: 10, d: 3, r: 0.6 }, 11, 8, P, 2, 0.3), { tone: 'mid' }));
  out.push(D([at([RIG_PORT[0] - 12, front, 26]), at([RIG_PORT[0] - 8, front, 26])], { size: 0.6, tone: 'hi' }));
  out.push(k.faceTextSvg(k.sideMatrix([RIG.x + 50, front], 30, P, 'left'), 'C65', { size: 3.2, tone: 'lo' }));
  // Ventoinhas no topo: carcaça, anel, cubo e pás (as pás giram só com leitura ao vivo).
  for (const cx of FANS) {
    const box = { x: cx - FAN_R - 3, y: -FAN_R - 8, w: FAN_R * 2 + 6, d: FAN_R * 2 + 6, r: 2 };
    out.push(S(k.slabOf(box, RIG_TOP, 3, P, 4, 0.5), { tone: 'mid' }));
    out.push(D(k.corners(box, 3).map(([x, y]) => at([x, y, RIG_TOP + 3])), { size: 0.45 }));
    out.push(L(k.ring(cx, -5, FAN_R, RIG_TOP + 3, P, 48), { tone: 'lo' }));
    out.push(L(k.ring(cx, -5, FAN_R - 2.5, RIG_TOP + 3, P, 48), { tone: 'faint' }));
    const blades = Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * Math.PI * 2;
      const p = (r, t) => `${(Math.cos(a + t) * r).toFixed(2)} ${(Math.sin(a + t) * r).toFixed(2)}`;
      return `M${p(4.2, 0)}Q${p(9, 0.35)} ${p(FAN_R - 3, 0.75)}`;
    }).join('');
    out.push(
      `<g transform="${k.topMatrix([cx, -5], RIG_TOP + 3, P)}"><g data-part="fan"><path class="iso-line" data-tone="mid" d="${blades}"/>` +
        `<animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="1.1s" repeatCount="indefinite"/></g></g>`,
    );
    out.push(S(k.cylinder(cx, -5, 4, RIG_TOP + 3, 1.2, P, 24), { tone: 'hi', crease: 'lo' }));
    out.push(D([at([cx, -5, RIG_TOP + 4.2])], { size: 0.5, tone: 'mid' }));
  }
  return out.join('');
}

function cableBack() {
  // Grampos de cabo no chão, desenhados antes do cabo.
  return [-14, 30]
    .map((x) => S(k.slabOf({ x: x - 3, y: CABLE_Y - 4, w: 6, d: 8, r: 1 }, 0, 0.8, P, 2, 0.2), { tone: 'lo' }) + D([at([x, CABLE_Y - 2.6, 0.8]), at([x, CABLE_Y + 2.6, 0.8])], { size: 0.35 }))
    .join('');
}

function cable() {
  const route = [
    RIG_PORT,
    [RIG_PORT[0], RIG_PORT[1] + 5, RIG_PORT[2]],
    [RIG_PORT[0], CABLE_Y, 1.2],
    [RACK_PORT[0], CABLE_Y, 1.2],
    [RACK_PORT[0], RACK_PORT[1] + 5, RACK_PORT[2]],
    RACK_PORT,
  ].map(at);
  const d = k.pathOf(route);
  return (
    `<g class="iso-wire" data-tone="mid"><path data-part="cable" class="iso-line" data-tone="mid" d="${d}" style="stroke-width:1.4"/>` +
    `<circle class="iso-wire-end" cx="${route[0][0].toFixed(1)}" cy="${route[0][1].toFixed(1)}" r="1.3"/>` +
    `<circle class="iso-wire-end" cx="${route[5][0].toFixed(1)}" cy="${route[5][1].toFixed(1)}" r="1.3"/></g>` +
    // Tiras dos grampos por cima do cabo.
    [-14, 30].map((x) => L(k.lineOnTop([x, CABLE_Y - 2.4], [x, CABLE_Y + 2.4], 2.2, P), { tone: 'hi' })).join('')
  );
}

function receiver() {
  const out = [`<path class="iso-halo" d="${k.haloOf(PED, 0, 0.1, P)}" style="filter:blur(4px)"/>`];
  out.push(S(k.slabOf(PED, 0, PED_H, P, 4, 0.6), { tone: 'lo' }));
  out.push(D(k.corners(PED, 3.5).map(([x, y]) => at([x, y, PED_H])), { size: 0.45 }));
  out.push(
    S(k.slabOf(RACK, PED_H, RACK_TOP - PED_H, P, 4, 0.8), {
      tone: 'mid',
      inner: L(k.sideSeam(RACK, 20, P, 4) + k.sideSeam(RACK, 35, P, 4), { tone: 'lo' }),
    }),
  );
  const front = RACK.y + RACK.d;
  for (const z of [27, 42]) {
    out.push(D([RACK.x + 8, RACK.x + 12, RACK.x + 16].map((x) => at([x, front, z])), { size: 0.55, tone: 'hi' }));
    out.push(L(k.segment([RACK.x + 24, front, z], [RACK.x + 40, front, z], P), { tone: 'lo', free: 'both' }));
  }
  out.push(S(k.slabOf({ x: RACK_PORT[0] - 5, y: front, w: 10, d: 3, r: 0.6 }, 10, 8, P, 2, 0.3), { tone: 'mid' }));
  out.push(L(k.planOutline(k.insetPlan(RACK, 4), RACK_TOP, P, 4), { tone: 'faint' }));
  // Mastro com colares e a lâmpada da pool no topo.
  out.push(S(k.cylinder(MAST[0], MAST[1], 5, RACK_TOP, 3, P, 28, 0.4), { tone: 'mid' }));
  out.push(S(k.cylinder(MAST[0], MAST[1], 2.2, RACK_TOP + 3, LAMP_Z - RACK_TOP - 3, P, 20), { tone: 'mid', crease: 'none' }));
  for (const z of [66, 80]) out.push(S(k.cylinder(MAST[0], MAST[1], 3.4, z, 2, P, 24), { tone: 'mid' }));
  out.push(S(k.cylinder(MAST[0], MAST[1], 3.6, LAMP_Z - 2, 2, P, 24), { tone: 'mid' }));
  out.push(`<g data-part="lamp">${S(k.cylinder(MAST[0], MAST[1], 6, LAMP_Z, 8, P, 36, 0.6), { tone: 'hi', crease: 'lo' })}</g>`);
  out.push(L(k.sideArc(MAST[0], MAST[1], 6, LAMP_Z + 4, P, 24), { tone: 'lo' }));
  out.push(S(k.cylinder(MAST[0], MAST[1], 6.6, LAMP_Z + 8, 2, P, 36, 0.4), { tone: 'mid' }));
  out.push(D([at([MAST[0], MAST[1], LAMP_Z + 10])], { size: 0.55, tone: 'hi' }));
  return out.join('');
}

const svg = k.figureSvg({
  width: WIDTH,
  height: HEIGHT,
  label:
    'Bancada com um rig de mineração à esquerda e o receptor da pool à direita, ligados por um cabo. As ventoinhas do rig giram só quando as máquinas informam hashrate ao vivo; a lâmpada do receptor acende só quando a pool vê o worker; pulsos correm no cabo apenas com os dois lados ao vivo.',
  body: [plate(), cableBack(), rig(), receiver(), cable()],
});

const outTs = `// GERADO por scripts/build-figures.mjs (kit Anatomy). Não edite à mão.\nexport const ENLACE_SVG = ${JSON.stringify(svg)};\n`;
writeFileSync(join(HERE, '..', 'src', 'figures', 'enlace.svg.ts'), outTs);
console.log('wrote src/figures/enlace.svg.ts');

const previewAt = process.argv.indexOf('--preview');
if (previewAt > 0) {
  const css = readFileSync(join(HERE, '..', 'src', 'figures', 'iso.css'), 'utf8');
  const page = `<!doctype html><html><head><meta charset="utf-8"><style>${css}body{margin:0;padding:24px;background:#05070b}</style></head><body class="iso"><div style="max-width:680px;margin:auto">${svg}</div></body></html>`;
  writeFileSync(process.argv[previewAt + 1], page);
  console.log('wrote', process.argv[previewAt + 1]);
}
