#!/usr/bin/env node
// Orçamento do bundle v3 (web/dist). Falha o CI se:
//  - o chunk lazy da cena 3D passar de 300 kB gzip (adendo 3D, §desempenho);
//  - o chunk de entrada passar de 130 kB gzip;
//  - código do three.js vazar para o chunk de entrada (o 2D não paga pelo 3D).
// Uso: node scripts/check_v3_bundle_budget.mjs [dist-dir]
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const KB = 1024;
const BUDGET = { scene3d: 300 * KB, entry: 130 * KB };
const assets = join(process.argv[2] ?? 'web/dist', 'assets');

const files = readdirSync(assets).filter((f) => f.endsWith('.js'));
const gz = (f) => gzipSync(readFileSync(join(assets, f))).length;
const kb = (n) => `${(n / KB).toFixed(1)} kB`;

const errors = [];
const entry = files.filter((f) => f.startsWith('index-'));
const scene = files.filter((f) => f.startsWith('FleetScene3D-'));

if (entry.length !== 1) errors.push(`esperado 1 chunk de entrada index-*.js, achei ${entry.length}`);
if (scene.length !== 1) errors.push(`esperado 1 chunk lazy FleetScene3D-*.js, achei ${scene.length}`);

for (const f of entry) {
  const size = gz(f);
  console.log(`entrada  ${f}: ${kb(size)} gzip (teto ${kb(BUDGET.entry)})`);
  if (size > BUDGET.entry) errors.push(`${f} acima do teto`);
  if (readFileSync(join(assets, f), 'utf8').includes('WebGLRenderer')) {
    errors.push(`${f} contém three.js (WebGLRenderer): a cena 3D deve ficar no chunk lazy`);
  }
}
for (const f of scene) {
  const size = gz(f);
  console.log(`cena 3D  ${f}: ${kb(size)} gzip (teto ${kb(BUDGET.scene3d)})`);
  if (size > BUDGET.scene3d) errors.push(`${f} acima do teto`);
}

if (errors.length) {
  for (const e of errors) console.error(`ERRO: ${e}`);
  process.exit(1);
}
console.log('orçamento do bundle v3: ok');
