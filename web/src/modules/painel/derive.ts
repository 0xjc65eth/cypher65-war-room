// Modelo do console do Painel (somente leitura). Origem no legado:
// templates/dashboard.html#operation-console e buildOperationConsoleModel /
// renderOperationConsole em static/src/39b-dashboard.js.
// Sem relógio aqui: as idades são calculadas no render, por quem assina
// useNowMs(). Nada é inventado: ausente -> null, com o motivo quando há um.
import type { Snapshot } from '../../api/types';
import { observedWorkers, workerSourceStale } from '../../shell/status';
import { formatDifficulty, formatHashrate, groupDigits, toFiniteNumber, toUnixSeconds } from '../../ui/format';

export interface PainelReading {
  key: string;
  label: string;
  value: string | null;
  unit?: string;
  /** Horário da fonte (unix s). O snapshot não traz ts por fonte: usa snap.ts. */
  observedAtSec: number | null;
  /** A fonte sinalizou cache/reserva: nunca "ao vivo". */
  forceStale: boolean;
  /** Último poll falhou: "última leitura". */
  lastKnown: boolean;
  /** Fonte, escopo ou motivo da ausência. */
  note?: string;
  /**
   * Quando definido, o valor exibido é a idade deste instante (unix s),
   * calculada no render com o relógio de 1 s (ex.: última share).
   */
  valueAgeOfSec?: number | null;
}

export interface WorkerRow {
  id: string;
  name: string;
  hashrateHs: number | null;
  hashrate: { value: string; unit: string } | null;
  lastShareAtSec: number | null;
  observedAtSec: number | null;
  forceStale: boolean;
  lastKnown: boolean;
}

export interface PainelModel {
  cotacoes: PainelReading[];
  kpis: PainelReading[];
  workers: WorkerRow[];
  /** Por que a tabela está vazia (null quando há linhas). */
  workersEmptyReason: string | null;
  /** Entradas de all_workers sem nome nem id (o legado também as omite). */
  unnamedWorkers: number;
  /**
   * Origem das linhas: 'pool' (all_workers) ou 'selected' (lista vazia, só o
   * worker selecionado, como no legado). null quando não há linhas.
   */
  workersSource: 'pool' | 'selected' | null;
  /** Com 'selected': por que a lista da pool não está aqui (nunca uma contagem). */
  workersSourceNote: string | null;
}

export interface DerivePainelOptions {
  connectionError?: boolean;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const flagged = (v: unknown) => isObject(v) && (v.stale === true || v._stale === true);

function workerName(w: Record<string, unknown>): string | null {
  for (const k of ['name', 'workername', 'id']) {
    const v = w[k];
    if ((typeof v === 'string' && v.trim()) || typeof v === 'number') return String(v);
  }
  return null;
}

const LABELS = {
  btc: 'Preço BTC / USD',
  height: 'Altura da rede',
  difficulty: 'Dificuldade da rede',
  hashrate: 'Hashrate do worker',
  best: 'Melhor share',
  workers: 'Workers observados',
  lastShare: 'Última share',
} as const;

function emptyModel(lastKnown: boolean): PainelModel {
  const r = (key: keyof typeof LABELS, note?: string): PainelReading => ({
    key,
    label: LABELS[key],
    value: null,
    observedAtSec: null,
    forceStale: false,
    lastKnown,
    note,
  });
  const note = lastKnown ? 'nenhuma resposta recebida' : 'aguardando o primeiro snapshot';
  return {
    cotacoes: [r('btc', note), r('height', note), r('difficulty', note)],
    kpis: [r('hashrate', note), r('best', note), r('workers', note), r('lastShare', note)],
    workers: [],
    workersEmptyReason: lastKnown ? 'nenhuma resposta do servidor ainda' : 'aguardando o primeiro snapshot',
    unnamedWorkers: 0,
    workersSource: null,
    workersSourceNote: null,
  };
}

export function derivePainel(snap: Snapshot | undefined, opts: DerivePainelOptions = {}): PainelModel {
  const lastKnown = opts.connectionError === true;
  if (!snap) return emptyModel(lastKnown);

  const ts = toFiniteNumber(snap.ts);
  const base = { observedAtSec: ts, lastKnown };

  // Cotações: cada fonte com o próprio sinal de cache.
  const btc = isObject(snap.btc_price) ? snap.btc_price : null;
  const net = isObject(snap.network) ? snap.network : null;
  const price = btc ? toFiniteNumber(btc.usd, Number.MIN_VALUE) : null;
  const height = net ? toFiniteNumber(net.height, 1) : null;
  const diff = net ? toFiniteNumber(net.difficulty, Number.MIN_VALUE) : null;
  const diffFmt = diff === null ? null : formatDifficulty(diff);
  const priceStale = flagged(btc);
  const netStale = flagged(net);
  const cotacoes: PainelReading[] = [
    {
      key: 'btc',
      label: LABELS.btc,
      value: price === null ? null : groupDigits(price),
      unit: 'USD',
      ...base,
      forceStale: priceStale,
      note: price === null ? 'preço não informado' : priceStale ? 'fonte BTC em cache' : 'cotação do snapshot',
    },
    {
      key: 'height',
      label: LABELS.height,
      value: height === null ? null : groupDigits(height),
      unit: 'blocos',
      ...base,
      forceStale: netStale,
      note: height === null ? 'rede não informada' : netStale ? 'rede em cache' : 'última altura informada',
    },
    {
      key: 'difficulty',
      label: LABELS.difficulty,
      value: diffFmt?.value ?? null,
      unit: diffFmt?.unit,
      ...base,
      forceStale: netStale,
      note: diffFmt === null ? 'dificuldade não informada' : 'referência da rede Bitcoin',
    },
  ];

  // Worker e pool: mesmo critério de "fonte desatualizada" do legado
  // (poolStale em 39b-dashboard.js: pool.stale/_stale ou worker.stale/_stale).
  const worker = isObject(snap.worker) ? snap.worker : null;
  const poolStale = flagged(snap.pool) || workerSourceStale(snap);
  const outOfScope = !worker && snap.tenant_scope ? 'worker da pool fora do escopo desta conta' : null;
  const noWorker = outOfScope ?? 'a pool não informou o worker selecionado';
  const name = worker ? workerName(worker) : null;
  const hs = worker ? formatHashrate(worker.hashrate) : null;
  const best = worker ? formatDifficulty(worker.bestDifficulty ?? worker.best_diff) : null;
  const lastShareAt = worker ? toUnixSeconds(worker.lastSubmission) : null;
  const count = observedWorkers(snap);
  const wbase = { ...base, forceStale: poolStale };
  const kpis: PainelReading[] = [
    {
      key: 'hashrate',
      label: LABELS.hashrate,
      value: hs?.value ?? null,
      unit: hs?.unit,
      ...wbase,
      note: !worker ? noWorker : hs === null ? 'hashrate não informado' : `worker · ${name ?? 'nome não informado'}`,
    },
    {
      key: 'best',
      label: LABELS.best,
      value: best?.value ?? null,
      unit: best?.unit,
      ...wbase,
      note: !worker ? noWorker : best === null ? 'melhor share não informada' : 'histórico do worker',
    },
    {
      key: 'workers',
      label: LABELS.workers,
      value: count.value === null ? null : String(count.value),
      ...wbase,
      note: count.reason ?? 'nomes informados pela pool',
    },
    {
      key: 'lastShare',
      label: LABELS.lastShare,
      value: null,
      valueAgeOfSec: lastShareAt,
      ...wbase,
      note: !worker ? noWorker : lastShareAt === null ? 'horário da share não informado' : 'última submissão do worker',
    },
  ];

  // Tabela: valores individuais informados pela pool, nunca o hashrate do
  // worker selecionado distribuído entre nomes.
  const list = Array.isArray(snap.all_workers) ? snap.all_workers.filter(isObject) : [];
  let unnamedWorkers = 0;
  const workers: WorkerRow[] = [];
  const toRow = (w: Record<string, unknown>, id: string, rowName: string): WorkerRow => {
    const hashrateHs = toFiniteNumber(w.hashrate, 0);
    return {
      id,
      name: rowName,
      hashrateHs,
      hashrate: formatHashrate(hashrateHs),
      lastShareAtSec: toUnixSeconds(w.lastSubmission),
      ...wbase,
    };
  };
  list.forEach((w, i) => {
    const n = workerName(w);
    if (n === null) unnamedWorkers += 1;
    else workers.push(toRow(w, `${n}#${i}`, n));
  });
  let workersSource: PainelModel['workersSource'] = workers.length ? 'pool' : null;
  let workersSourceNote: string | null = null;
  // Legado: sem lista, mostra a linha do worker selecionado (marcada se em
  // reserva). Rotulada como tal, para não parecer uma contagem da pool.
  if (!workers.length && unnamedWorkers === 0 && worker) {
    workers.push(toRow(worker, 'selected-worker', name ?? 'Worker selecionado'));
    workersSource = 'selected';
    workersSourceNote = count.reason;
  }

  let workersEmptyReason: string | null = null;
  if (!workers.length) {
    workersEmptyReason = unnamedWorkers
      ? `a pool informou ${unnamedWorkers} worker(s) sem nome`
      : (outOfScope ?? count.reason ?? 'a pool não listou workers neste snapshot');
  }

  return { cotacoes, kpis, workers, workersEmptyReason, unnamedWorkers, workersSource, workersSourceNote };
}

export type SortKey = 'name' | 'hashrate' | 'lastShare';
export type SortDir = 'asc' | 'desc';

/** Direção inicial ao escolher uma coluna: nome A→Z, hashrate maior, share mais recente. */
export const DEFAULT_DIR: Record<SortKey, SortDir> = { name: 'asc', hashrate: 'desc', lastShare: 'desc' };

const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });

/** Ordenação estável; valores ausentes sempre por último; empate pelo nome. */
export function sortWorkers(rows: WorkerRow[], key: SortKey, dir: SortDir): WorkerRow[] {
  const sign = dir === 'asc' ? 1 : -1;
  const num = (r: WorkerRow) => (key === 'hashrate' ? r.hashrateHs : r.lastShareAtSec);
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      if (key === 'name') return sign * collator.compare(a.row.name, b.row.name) || a.index - b.index;
      const x = num(a.row);
      const y = num(b.row);
      if (x === null || y === null) {
        if (x !== y) return x === null ? 1 : -1;
      } else if (x !== y) {
        return sign * (x - y);
      }
      return collator.compare(a.row.name, b.row.name) || a.index - b.index;
    })
    .map(({ row }) => row);
}
