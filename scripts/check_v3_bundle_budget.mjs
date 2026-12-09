#!/usr/bin/env node
// Orçamento do bundle v3 (web/dist). Falha o CI se:
//  - o carregamento inicial (entrada + chunks que ela importa estaticamente) passar de 130 kB gzip
//    ou contiver código do three.js (o 2D não paga pelo 3D);
//  - a cena 3D (chunk lazy FleetScene3D + chunks que só ela puxa) passar de 300 kB gzip.
// Segue os imports estáticos, então three.js movido para um chunk compartilhado também é contado.
// Uso: node scripts/check_v3_bundle_budget.mjs [dist-dir]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const KB = 1024;
const BUDGET = { scene3d: 300 * KB, entry: 130 * KB };
const THREE_MARKER = 'WebGLRenderer';
const assets = join(process.argv[2] ?? 'web/dist', 'assets');

if (!existsSync(assets)) {
  console.error(`ERRO: ${assets} não existe (rode o build antes)`);
  process.exit(1);
}

const files = readdirSync(assets).filter((f) => f.endsWith('.js'));
const src = new Map(files.map((f) => [f, readFileSync(join(assets, f), 'utf8')]));
const gz = (f) => gzipSync(src.get(f)).length;
const kb = (n) => `${(n / KB).toFixed(1)} kB`;

// Imports estáticos (`import … from "./x.js"`, `import "./x.js"`); import() dinâmico fica de fora.
const STATIC_IMPORT = /\bimport\s*(?:[\w$*{}\s,]+?\s*from\s*)?["']\.\/([^"']+\.js)["']/g;
function staticClosure(start) {
  const seen = new Set();
  const stack = [start];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f) || !src.has(f)) continue;
    seen.add(f);
    for (const m of src.get(f).matchAll(STATIC_IMPORT)) stack.push(m[1]);
  }
  return seen;
}
const sum = (set) => [...set].reduce((n, f) => n + gz(f), 0);

const errors = [];
const entry = files.filter((f) => f.startsWith('index-'));
const scene = files.filter((f) => f.startsWith('FleetScene3D-'));
if (entry.length !== 1) errors.push(`esperado 1 chunk de entrada index-*.js, achei ${entry.length}`);
if (scene.length !== 1) errors.push(`esperado 1 chunk lazy FleetScene3D-*.js, achei ${scene.length}`);

if (entry.length === 1 && scene.length === 1) {
  const initial = staticClosure(entry[0]);
  const sceneOnly = new Set([...staticClosure(scene[0])].filter((f) => !initial.has(f)));

  const initialSize = sum(initial);
  console.log(`inicial  ${[...initial].join(', ')}: ${kb(initialSize)} gzip (teto ${kb(BUDGET.entry)})`);
  if (initialSize > BUDGET.entry) errors.push('carregamento inicial acima do teto');
  for (const f of initial) {
    if (src.get(f).includes(THREE_MARKER)) errors.push(`${f} (carregamento inicial) contém three.js`);
  }
  if (initial.has(scene[0])) errors.push(`${scene[0]} é importado estaticamente pela entrada: deveria ser lazy`);

  const sceneSize = sum(sceneOnly);
  console.log(`cena 3D  ${[...sceneOnly].join(', ')}: ${kb(sceneSize)} gzip (teto ${kb(BUDGET.scene3d)})`);
  if (sceneSize > BUDGET.scene3d) errors.push('cena 3D acima do teto');
}

if (errors.length) {
  for (const e of errors) console.error(`ERRO: ${e}`);
  process.exit(1);
}
console.log('orçamento do bundle v3: ok');
