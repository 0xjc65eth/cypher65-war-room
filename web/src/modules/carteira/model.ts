// Modelos puros do módulo Carteira (somente leitura).
// Fontes:
// - conta e identidade: /api/snapshot. `account` vem de services/polling.py
//   (_do_poll: account da pool + diffRank/loyaltyRank/combinedScore do
//   leaderboard), `btc_address` do mesmo poll. Tenants nomeados recebem só
//   PUBLIC_SNAPSHOT_KEYS (routes/dashboard_routes.py api_snapshot): sem conta.
// - upgrade-btc: GET /api/license-status (app.py api_license_status +
//   services/licensing.py license_status). Sem efeitos colaterais: lê env e,
//   sem chave de licença no pedido, não consulta o banco.
// Ausente -> null ("—" com motivo), nunca 0 inventado.
import { ApiError } from '../../api/client';
import type { Snapshot } from '../../api/types';
import { formatDifficulty, formatNumber, toFiniteNumber } from '../../ui/format';

export type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown): Obj => (isObj(v) ? v : {});
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());
const raw = (snap: Snapshot): Obj => snap as unknown as Obj;

export function isAuthError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

export type SourceStatus = 'loading' | 'auth' | 'error' | 'ok';

/** Estado da fonte. Com dado em mãos o erro de um refetch não apaga a tela. */
export function sourceStatus(data: unknown, error: unknown): SourceStatus {
  if (data) return 'ok';
  if (error == null) return 'loading';
  return isAuthError(error) ? 'auth' : 'error';
}

/** Snapshot de tenant nomeado: os campos do operador foram retirados. */
export function isScoped(snap: Snapshot): boolean {
  return Boolean(snap.tenant_scope) || Boolean(snap.data_scope);
}

export interface Item {
  key: string;
  label: string;
  value: string | null;
  unit?: string;
  note?: string;
}

// ── Conta ───────────────────────────────────────────────────────────

const EMPTY_RANK = new Set(['', '—', '--']);

/**
 * Mesmo resolvedor de acctRankLabels (static/src/41-automations.js): sem
 * rank da pool, o legado deriva um rótulo do número de blocos. Aqui o rótulo
 * derivado é marcado como tal (`derived`), nunca apresentado como rank real.
 */
export function rankLabels(acct: Obj): {
  diff: string | null;
  loyalty: string | null;
  combined: string | null;
  diffDerived: boolean;
  loyaltyDerived: boolean;
  combinedDerived: boolean;
} {
  const meta = obj(acct.metadata);
  const bc = toFiniteNumber(meta.block_count ?? acct.blocks_found ?? acct.blocksFound, 0) ?? 0;
  const rank = str(acct.diff_rank ?? acct.diffRank);
  let diff: string | null;
  let diffDerived = false;
  if (!EMPTY_RANK.has(rank)) diff = rank;
  else {
    diffDerived = bc > 0;
    if (bc >= 10000) diff = 'TOP 1%';
    else if (bc >= 1000) diff = 'TOP 10%';
    else if (bc >= 100) diff = 'TOP 25%';
    else if (bc > 0) diff = 'ATIVO';
    else diff = null;
  }
  const loyaltyRaw = str(acct.loyalty_rank ?? acct.loyaltyRank);
  const loyaltyDerived = EMPTY_RANK.has(loyaltyRaw) && bc > 0;
  const loyalty = !EMPTY_RANK.has(loyaltyRaw) ? loyaltyRaw : bc > 0 ? 'ATIVO' : null;
  const combinedRaw = toFiniteNumber(acct.combined_score ?? acct.combinedScore);
  let combined: string | null;
  let combinedDerived = false;
  if (combinedRaw != null && combinedRaw > 0) {
    combined = combinedRaw >= 1000 ? formatNumber(Math.round(combinedRaw), 0) : formatNumber(combinedRaw, 2);
  } else if (diff != null && diff !== 'ATIVO') {
    combined = `D:${diff}`;
    combinedDerived = true;
  } else combined = null;
  return { diff, loyalty, combined, diffDerived, loyaltyDerived, combinedDerived };
}

export type ContaModel =
  | { kind: 'scoped' }
  | { kind: 'absent' }
  | { kind: 'ok'; blocks: number | null; items: Item[] };

export function buildConta(snap: Snapshot): ContaModel {
  if (isScoped(snap)) return { kind: 'scoped' };
  const acctRaw = raw(snap).account;
  if (!isObj(acctRaw)) return { kind: 'absent' };
  const acct = acctRaw;
  const meta = obj(acct.metadata);
  const ln = str(acct.ln_address ?? acct.lightning) || null;
  const diff = formatDifficulty(acct.total_diff ?? acct.totalDifficulty);
  const highest = toFiniteNumber(meta.highest_blockheight, 0);
  const blocks = toFiniteNumber(meta.block_count ?? acct.blocks_found ?? acct.blocksFound, 0);
  const r = rankLabels(acct);
  const derivedNote = 'derivado do nº de blocos, não é o rank da pool';
  return {
    kind: 'ok',
    blocks,
    items: [
      { key: 'ln', label: 'Endereço Lightning', value: ln, note: ln ? undefined : 'a pool não informou' },
      {
        key: 'total-diff',
        label: 'Dificuldade total',
        value: diff ? diff.value : null,
        unit: diff?.unit || undefined,
        note: diff ? undefined : 'a pool não informou',
      },
      {
        key: 'highest',
        label: 'Bloco mais alto',
        value: highest != null ? `#${formatNumber(highest, 0)}` : null,
        note: highest != null ? undefined : 'sem bloco registrado na conta',
      },
      { key: 'combined', label: 'Combinado', value: r.combined, note: r.combinedDerived ? derivedNote : r.combined ? undefined : 'sem pontuação da pool' },
      { key: 'diff-rank', label: 'Rank de dificuldade', value: r.diff, note: r.diffDerived ? derivedNote : r.diff ? undefined : 'fora do leaderboard da pool' },
      { key: 'loyalty', label: 'Rank de fidelidade', value: r.loyalty, note: r.loyaltyDerived ? derivedNote : r.loyalty ? undefined : 'fora do leaderboard da pool' },
    ],
  };
}

// ── Identidade da wallet ───────────────────────────────────────────

export interface AddressParts {
  type: 'bech32' | 'base58' | 'other';
  prefix: string;
  body: string;
  checksum: string;
  full: string;
}

/** Mesmo corte de walletAddressParts (static/src/37-wallet-support.js). */
export function addressParts(addr: unknown): AddressParts | null {
  const a = str(addr);
  if (!a) return null;
  if (a.toLowerCase().startsWith('bc1') && a.length >= 10) return { type: 'bech32', prefix: a.slice(0, 3), body: a.slice(3, -6), checksum: a.slice(-6), full: a };
  if ((a[0] === '1' || a[0] === '3') && a.length >= 8) return { type: 'base58', prefix: a[0], body: a.slice(1, -6), checksum: a.slice(-6), full: a };
  return { type: 'other', prefix: '', body: a.length > 6 ? a.slice(0, -6) : '', checksum: a.slice(-6), full: a };
}

export interface HealthCheck {
  key: string;
  label: string;
  ok: boolean;
}

export type HealthStatus = 'SAUDÁVEL' | 'DEGRADADA' | 'CRÍTICA';

/** Limiares do legado (walletHealth em static/src/37-wallet-support.js). */
export const FRESH_SEC = 300;
export const RECENT_SHARE_SEC = 7200;

export type IdentidadeModel =
  | { kind: 'scoped' }
  | { kind: 'none' }
  | {
      kind: 'ok';
      address: AddressParts;
      worker: string | null;
      checks: HealthCheck[];
      passed: number;
      score: number;
      status: HealthStatus;
    };

export function buildIdentidade(snap: Snapshot, nowSec: number): IdentidadeModel {
  if (isScoped(snap)) return { kind: 'scoped' };
  const address = addressParts(raw(snap).btc_address);
  if (!address) return { kind: 'none' };
  const worker = isObj(snap.worker) ? snap.worker : null;
  const pool = isObj(snap.pool) ? snap.pool : null;
  const hashrate = toFiniteNumber(worker?.hashrate, 0);
  const last = toFiniteNumber(worker?.lastSubmission, 0);
  const lastSec = last != null && last > 1e11 ? last / 1000 : last;
  const checks: HealthCheck[] = [
    { key: 'connected', label: 'Endereço definido', ok: true },
    { key: 'fresh', label: `Dado recente (< ${FRESH_SEC / 60} min)`, ok: snap.ts > 0 && nowSec - snap.ts < FRESH_SEC },
    { key: 'worker', label: 'Worker encontrado', ok: worker != null },
    { key: 'hashing', label: 'Calculando hashes', ok: hashrate != null && hashrate > 0 },
    { key: 'share', label: `Share recente (< ${RECENT_SHARE_SEC / 3600} h)`, ok: lastSec != null && lastSec > 0 && nowSec - lastSec < RECENT_SHARE_SEC },
    { key: 'pool', label: 'Pool respondendo', ok: pool != null && pool._stale !== true && pool.stale !== true },
  ];
  const passed = checks.filter((c) => c.ok).length;
  const score = Math.round((passed / checks.length) * 100);
  const status: HealthStatus = score >= 80 ? 'SAUDÁVEL' : score >= 50 ? 'DEGRADADA' : 'CRÍTICA';
  const name = str(worker?.name ?? worker?.workerName ?? worker?.id) || null;
  return { kind: 'ok', address, worker: name, checks, passed, score, status };
}

// ── Upgrade BTC (estado do plano e do checkout) ─────────────────────

/** Subconjunto lido de /api/license-status. `payment_btc_address` é ignorado de propósito. */
export interface LicenseStatus {
  mode?: string;
  tier?: string;
  pro?: boolean;
  premium?: boolean;
  license_state?: string;
  upgrade?: { plan?: string; price_usd_month?: number } | null;
  payments?: string | null;
  btcpay?: boolean;
  webln?: boolean;
  checkout_state?: string;
  payment_state?: string;
  checkout_unavailable_reason?: string | null;
  ai_configured?: boolean;
}

const MODE_TEXT: Record<string, string> = {
  open: 'Beta aberto · todos os recursos liberados, sem checkout',
  licensed: 'Licenciado · recursos pagos exigem chave',
};

const REASON_TEXT: Record<string, string> = {
  deployment_policy_disabled: 'pagamentos reais desativados pela política desta instalação',
  reconciliation_required: 'BTCPay configurado, mas a conciliação ainda não foi verificada',
  provider_not_configured: 'nenhum provedor de pagamento configurado',
};

const TIER_TEXT: Record<string, string> = { free: 'GRÁTIS', pro: 'PRO', premium: 'PREMIUM' };

export interface PlanoModel {
  mode: string;
  tierNoKey: string | null;
  upgrade: { plan: string; price: string | null } | null;
  checkout: { available: boolean | null; text: string };
  providers: Item[];
  aiConfigured: boolean | null;
}

export function buildPlano(s: LicenseStatus): PlanoModel {
  const mode = MODE_TEXT[str(s.mode)] ?? (str(s.mode) ? str(s.mode) : 'modo não informado');
  const tier = TIER_TEXT[str(s.tier)] ?? null;
  const up = isObj(s.upgrade) ? s.upgrade : null;
  const price = toFiniteNumber(up?.price_usd_month, 0);
  const upgrade = up && str(up.plan) ? { plan: str(up.plan).toUpperCase(), price: price != null ? `US$ ${formatNumber(price, 0)}/mês` : null } : null;
  const state = str(s.checkout_state);
  const reason = str(s.checkout_unavailable_reason);
  const checkout =
    state === 'available'
      ? { available: true, text: 'Checkout disponível nesta instalação' }
      : state === 'unavailable'
        ? { available: false, text: `Checkout indisponível · ${REASON_TEXT[reason] ?? (reason || 'motivo não informado')}` }
        : { available: null, text: 'Estado do checkout não informado' };
  const yesNo = (v: unknown) => (v === true ? 'ativo' : v === false ? 'inativo' : null);
  return {
    mode,
    tierNoKey: tier,
    upgrade,
    checkout,
    providers: [
      { key: 'btcpay', label: 'BTCPay (on-chain/Lightning)', value: yesNo(s.btcpay), note: s.btcpay == null ? 'não informado' : undefined },
      { key: 'webln', label: 'WebLN (Lightning no navegador)', value: yesNo(s.webln), note: s.webln == null ? 'não informado' : undefined },
      { key: 'card', label: 'Cartão', value: str(s.payments) ? 'ativo' : s.payments === null ? 'inativo' : null, note: s.payments === undefined ? 'não informado' : undefined },
    ],
    aiConfigured: typeof s.ai_configured === 'boolean' ? s.ai_configured : null,
  };
}
