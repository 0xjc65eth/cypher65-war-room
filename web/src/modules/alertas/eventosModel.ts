// Eventos / shares (#events-panel): maiores dificuldades por bloco na pool.
// Origem no legado: renderEvents em static/src/41-automations.js, chamado por
// render() em static/src/39b-dashboard.js com snap.highest_diffs. No backend:
// services/polling.py (API pública da pool, /highest-diff?type=user-diffs, até
// 20 itens: block_height, top_diff_address|address, difficulty, claimed,
// block_timestamp). Contas nomeadas não recebem highest_diffs (PUBLIC_SNAPSHOT_KEYS).
import type { Snapshot } from '../../api/types';
import { formatDifficulty, toFiniteNumber, toUnixSeconds } from '../../ui/format';

export interface HighDiffRow {
  key: string;
  block: string | null;
  address: string | null;
  difficulty: string | null;
  tsSec: number | null;
  claimed: boolean | null;
}

export type Absence = 'operator' | 'missing' | null;

export interface HighDiffModel {
  absence: Absence;
  rows: HighDiffRow[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Endereço curto (fmt.shortAddr do legado): 10 primeiros … 6 últimos. */
export function shortAddr(a: unknown): string | null {
  if (typeof a !== 'string' || !a.trim()) return null;
  const s = a.trim();
  return s.length <= 16 ? s : `${s.slice(0, 10)}…${s.slice(-6)}`;
}

function diffText(raw: unknown): string | null {
  const f = formatDifficulty(raw);
  if (f) return `${f.value} ${f.unit}`.trim();
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

export function buildHighDiffs(snap: Snapshot | undefined): HighDiffModel {
  const s = (snap ?? {}) as Snapshot & Record<string, unknown>;
  const list = s.highest_diffs;
  if (!Array.isArray(list)) {
    const named = typeof s.data_scope === 'string' || typeof s.tenant_scope === 'string';
    return { absence: snap && named ? 'operator' : 'missing', rows: [] };
  }
  const rows = list.filter(isObj).map((e, i): HighDiffRow => {
    const height = toFiniteNumber(e.block_height ?? e.block, 1);
    return {
      key: `${height ?? 'x'}-${i}`,
      block: height != null ? `#${Math.round(height)}` : null,
      address: shortAddr(e.address ?? e.top_diff_address),
      difficulty: diffText(e.difficulty),
      tsSec: toUnixSeconds(e.block_timestamp ?? e.ts),
      claimed: typeof e.claimed === 'boolean' ? e.claimed : e.claimed === 1 ? true : e.claimed === 0 ? false : null,
    };
  });
  return { absence: null, rows };
}
