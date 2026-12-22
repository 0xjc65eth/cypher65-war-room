/* ════════════════════════════════════════════════════════════════════════
   CYPHER65 · WAR ROOM · client logic
   ────────────────────────────────────────────────────────────────────────
   ⚠️  ARQUIVO GERADO — NÃO EDITE À MÃO.

   A fonte vive em `static/src/*.js` e este arquivo é montado por:
       node scripts/build_app_js.cjs

   O CI roda `--check` e BLOQUEIA O MERGE se este arquivo divergir das
   fontes (RFC 478 · Opção A · Issue #489). Edite o fragmento, não o build.
   ════════════════════════════════════════════════════════════════════════ */

(() => {
  'use strict';

  // ── constants ─────────────────────────────────────────────────────────
  const POLL_MS = window.POLL_INTERVAL_MS || 15000;
  let nextPollAt = Date.now() + POLL_MS;

  // ── formatters ────────────────────────────────────────────────────────
  // Issue #490: `isFinite(...)` (global) coage — `isFinite(null)`,
  // `isFinite('')` e `isFinite(' ')` são `true`. Só número real ou string
  // numérica não-vazia é valor; o resto é dado ausente (em-dash). Imports de
  // API devolvem `null` e a normalização do backend usa `''` para "sem dado".
  function _finiteNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'string') {
      const t = v.trim();
      if (t === '') return null;
      const n = Number(t);
      return isFinite(n) ? n : null;
    }
    return null;
  }

  const fmt = {
    hashrate(h) {
      if (!h && h !== 0) return '\u2014';
      const v = Number(h);
      const units = ['H/s', 'kH/s', 'MH/s', 'GH/s', 'TH/s', 'PH/s', 'EH/s'];
      let i = 0; let x = v;
      while (x >= 1000 && i < units.length - 1) { x /= 1000; i++; }
      return `${x.toFixed(x >= 100 ? 1 : 2)} ${units[i]}`;
    },
    diff(s) {
      if (!s && s !== 0) return '\u2014';
      if (typeof s === 'number') return fmt._diffFromNum(s);
      const str = String(s).trim();
      const m = str.match(/^([\d.,]+)\s*([a-zA-Z]*)$/);
      if (!m) return str;
      const num = parseFloat(m[1].replace(',', '.'));
      const suf = (m[2] || '').toUpperCase();
      const multMap = { '': 1, K: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18 };
      return fmt._diffFromNum(num * (multMap[suf] || 1));
    },
    _diffFromNum(v) {
      if (!isFinite(v) || v === 0) return '0';
      v = Math.abs(v);
      const units = ['', 'K', 'M', 'G', 'T', 'P', 'E'];
      let i = 0; let x = v;
      while (x >= 1000 && i < units.length - 1) { x /= 1000; i++; }
      return `${x.toFixed(x >= 100 ? 0 : 2)} ${units[i]}`.trim();
    },
    uptime(s) {
      if (!s && s !== 0) return '\u2014';
      // The pool API can return the literal string 'N/A' — guard non-numeric
      // values so we render a clean em-dash instead of NaN.
      if (!isFinite(Number(s))) return '\u2014';
      s = Math.floor(Number(s));
      if (s < 60) return `${s}s`;
      const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600),
            m = Math.floor((s % 3600) / 60);
      const parts = [];
      if (d) parts.push(`${d}d`);
      if (h) parts.push(`${h}h`);
      if (m && !d) parts.push(`${m}m`);
      return parts.join(' ') || '0m';
    },
    age(ts) {
      if (!ts) return '\u2014';
      const d = Math.max(0, Math.floor((Date.now() / 1000) - Number(ts)));
      if (d < 60) return `${d}s ago`;
      if (d < 3600) return `${Math.floor(d / 60)}m ago`;
      // Issue #490: era `/ 86400` — toda idade entre 1h e 24h renderizava
      // "0h ago" no dashboard (último bloco, last share, eventos, alertas).
      if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
      return `${Math.floor(d / 86400)}d ago`;
    },
    shortAddr(a) {
      if (!a) return '';
      if (a.length <= 16) return a;
      return `${a.slice(0, 10)}\u2026${a.slice(-6)}`;
    },
    chunkAddr(a) {
      if (!a) return '';
      var prefix = '';
      var rest = a;
      if (a.indexOf('bc1') === 0) { prefix = 'bc1'; rest = a.slice(3); }
      else if (a.indexOf('1') === 0 || a.indexOf('3') === 0) { prefix = a[0]; rest = a.slice(1); }
      var chunks = [];
      for (var i = 0; i < rest.length; i += 4) {
        chunks.push(rest.slice(i, i + 4));
      }
      return prefix + ' ' + chunks.join(' ');
    },
    shortAddrChunk(a) {
      if (!a) return '';
      if (a.length <= 20) return fmt.chunkAddr(a);
      return a.slice(0, 6) + '...' + a.slice(-4);
    },
    // Issue #490: dado ausente não é zero — null/undefined/''/NaN/' ' viram
    // em-dash; um zero real continua sendo `0.00%`.
    pct(n) { const v = _finiteNum(n); return v === null ? '\u2014' : `${v.toFixed(2)}%`; },
    usd(n) { if (!n) return '\u2014'; return `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`; },
    // Shared numeric guard (Fase 5): telemetry fields may hold the literal
    // string "NOT AVAILABLE" after backend normalization — only real finite
    // numbers are treated as values.
    num(v) { return typeof v === 'number' && isFinite(v); },
    expectedBlock(workerHr, networkDiff) {
      if (!workerHr || !networkDiff) return null;
      const secs = (networkDiff * Math.pow(2, 32)) / workerHr * 65536;
      return secs;
    },
    secsToHuman(s) {
      // Issue #490: o guard antigo (`isFinite(s)`) aceitava null e strings
      // em branco e então estourava em `null.toFixed` — `_finiteNum` recusa
      // null/undefined/''/' '/NaN/'N/A' com em-dash e devolve número de fato.
      const v = _finiteNum(s);
      if (v === null) return '\u2014';
      s = v;
      if (s < 60) return `${s.toFixed(1)}s`;
      const min = s / 60; if (min < 60) return `${min.toFixed(1)}m`;
      const h = min / 60; if (h < 24) return `${h.toFixed(1)}h`;
      const d = h / 24; if (d < 365) return `${d.toFixed(1)}d`;
      return `${(d / 365).toFixed(2)}y`;
    },
  };

  // ── BTC upgrade helpers (Issue 249) ────────────────────────────────────
  // Pure functions mirrored in tests/test_app_js_core.js — keep in sync.
  function fmtSats(n) {
    n = Math.max(0, Math.round(Number(n) || 0));
    return n.toLocaleString('en-US') + ' sats';
  }
  function countdownLabel(ms) {
    if (!isFinite(Number(ms)) || Number(ms) <= 0) return '00:00';
    const s = Math.floor(Number(ms) / 1000);
    const m = Math.floor(s / 60); const r = s % 60;
    return (m < 10 ? '0' + m : String(m)) + ':' + (r < 10 ? '0' + r : String(r));
  }
  // BOLT11 amount (msat → sats): lnbc<number><multiplier>1... where the
  // multiplier (m/u/n/p) scales the BTC figure to millisatoshis. Requiring
  // the mandatory '1' HRP separator avoids misreading amountless invoices
  // (lnbc1... — wallet decides the value) as '1 BTC'. Returns null when the
  // amount can't be parsed (amountless or malformed).
  function bolt11AmountSats(invoice) {
    if (!invoice) return null;
    const m = String(invoice).match(/^(?:lnbc|lntb)(?:(\d+)([munp]?))?1/i);
    if (m && m[1] !== undefined) {
      const mult = { '': 1e11, m: 1e8, u: 1e5, n: 1e2, p: 1e-1 }[m[2] || ''];
      if (mult !== undefined) {
        return Math.round((parseInt(m[1], 10) * mult) / 1000);
      }
    }
    return null;
  }

  // ── Metric provenance (Issue #536) ─────────────────────────────────────
  // Honest labels for any dashboard number. ESTIMATED always wins over LIVE
  // so modeled profit cannot look like a pool payout. Missing values are
  // NO DATA, never a silent gap without a seal.
  var METRIC_LIVE_MAX_S = 30;

  function metricProvenance(value, opts) {
    opts = opts || {};
    if (value === null || value === undefined || value === '' ||
        value === 'NOT AVAILABLE' || value === '\u2014' || value === '—') {
      return 'NO DATA';
    }
    if (opts.estimated === true) return 'ESTIMATED';
    var ageS = opts.ageS;
    if (ageS === null || ageS === undefined || ageS === '') return 'SYNCED';
    var age = Number(ageS);
    if (!isFinite(age) || age < 0) return 'SYNCED';
    var liveMax = Number(opts.liveMaxS);
    if (!isFinite(liveMax) || liveMax <= 0) liveMax = METRIC_LIVE_MAX_S;
    if (opts.stale === true) return 'SYNCED';
    if (age <= liveMax) return 'LIVE';
    return 'SYNCED';
  }

  function snapshotFreshness(snap, nowSec) {
    const data = snap || {};
    const rawTs = Number(data.ts);
    const ts = rawTs > 1e11 ? rawTs / 1000 : rawTs;
    const now = Number(nowSec) || Math.floor(Date.now() / 1000);
    const age = ts > 0 ? Math.max(0, now - ts) : null;
    const staleSources = [];
    if (data.network && data.network.stale === true) staleSources.push('rede');
    if (data.btc_price && data.btc_price.stale === true) staleSources.push('preço BTC');
    if (data.pool && data.pool._stale === true) staleSources.push('pool');
    const snapshotStale = age !== null && age > 150;
    if (!snapshotStale && staleSources.length === 0) return { stale: false, age: age, sources: [] };
    return { stale: true, age: age, sources: staleSources };
  }

  function snapshotFreshnessLabel(freshness, ageText) {
    const data = freshness || {};
    if (data.age === null || data.age === undefined) {
      return { text: 'NO DATA', tone: 'mute', hidden: false };
    }
    const age = ageText || (String(data.age) + 's');
    if (data.stale) {
      return { text: 'DADOS ANTIGOS · ' + age, tone: 'stale', hidden: false };
    }
    if (data.age <= METRIC_LIVE_MAX_S) {
      return { text: 'LIVE · ' + age, tone: 'live', hidden: false };
    }
    return { text: 'SYNCED · ' + age, tone: 'synced', hidden: false };
  }

  function liveMetricsFromSnapshot(snap) {
    const data = snap || {};
    const worker = data.worker || {};
    const pool = data.pool || {};
    const fleet = Array.isArray(data.axe_fleet) ? data.axe_fleet : [];
    const temps = [];
    for (var i = 0; i < fleet.length; i++) {
      var device = fleet[i] || {};
      var tel = device.telemetry || device._telemetry || {};
      var raw = tel.temperature;
      if (raw === null || raw === undefined) raw = device.temperature;
      var n = Number(raw);
      if (isFinite(n)) temps.push(n);
    }
    return {
      type: 'live',
      ts: data.ts,
      worker_hashrate: worker.hashrate,
      pool_hashrate: pool.hashrate,
      fleet_avg_temp: temps.length ? Math.round((temps.reduce(function (a, b) { return a + b; }, 0) / temps.length) * 10) / 10 : null,
    };
  }

  function liveMetricsPatch(live) {
    const data = live || {};
    const temp = data.fleet_avg_temp;
    var tempText = (temp === null || temp === undefined || temp === '') ? '\u2014' : (Number(temp).toFixed(1) + '\u00b0C');
    if (!isFinite(Number(temp)) && temp !== 0) tempText = '\u2014';
    return {
      hashrateText: fmt.hashrate(data.worker_hashrate),
      poolHashrateText: fmt.hashrate(data.pool_hashrate),
      tempText: tempText,
      ts: data.ts,
    };
  }

  function mergeLeaderboardHead(currentRows, freshHead) {
    const current = Array.isArray(currentRows) ? currentRows : [];
    const head = Array.isArray(freshHead) ? freshHead.slice() : [];
    return head.concat(current.length > head.length ? current.slice(head.length) : []);
  }
  // ── DOM cache ─────────────────────────────────────────────────────────
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);
  const dom = {
    topbarAddress: $('#topbar-address'), statusPill: $('#status-pill'), statusText: $('#status-text'), topbarFreshness: $('#topbar-freshness'),
    topbarInstance: $('#topbar-instance'),
    clock: $('#clock'), nextPoll: $('#next-poll'), refreshNow: $('#refresh-now'),
    workerRankBadge: $('#worker-rank-badge'), workerUptimeBadge: $('#worker-uptime-badge'),
    mHashrate: $('#m-hashrate'), mHashrateSub: $('#m-hashrate-sub'), mBestDiff: $('#m-bestdiff'), mBestDiffSub: $('#m-bestdiff-sub'),
    mLastShare: $('#m-lastshare'), mLastShareSub: $('#m-lastshare-sub'), mState: $('#m-state'), mStateSub: $('#m-state-sub'),
    mSharePct: $('#m-share-pct'), mFairDiff: $('#m-fair-diff'), mExpectedShare: $('#m-expected-share'), mExpectedBlock: $('#m-expected-block'),
    poolUptime: $('#pool-uptime'), pHashrate: $('#p-hashrate'), pWorkers: $('#p-workers'), pHighDiff: $('#p-high-diff'),
    topbarProBadge: $('#topbar-pro-badge'),
    pLastBlock: $('#p-last-block'), pLastBlockTime: $('#p-last-block-time'), pWorkNum: $('#p-work-num'), pWorkFill: $('#p-work-fill'), pExpectedBlocks: $('#p-expected-blocks'),
    pStaleBadge: $('#p-stale-badge'),
    pdStrip: $('#pool-detect'), pdProvider: $('#pd-provider'), pdProviderSub: $('#pd-provider-sub'),
    pdChain: $('#pd-chain'), pdChainSub: $('#pd-chain-sub'), pdSource: $('#pd-source'), pdSourceSub: $('#pd-source-sub'),
    acctBlocksBadge: $('#acct-blocks-badge'), acctLn: $('#acct-ln'), acctTotalDiff: $('#acct-total-diff'),
    acctHighestBlock: $('#acct-highest-block'), acctCombined: $('#acct-combined'), acctDiffRank: $('#acct-diff-rank'), acctLoyaltyRank: $('#acct-loyalty-rank'),
    netStatus: $('#net-status'), nHeight: $('#n-height'), nDiff: $('#n-diff'), nHashrate: $('#n-hashrate'),
    nBtcUsd: $('#n-btc-usd'), nBtcBrl: $('#n-btc-brl'), nBtcEur: $('#n-btc-eur'), nBtcGbp: $('#n-btc-gbp'), nBtcJpy: $('#n-btc-jpy'), nBtcKrw: $('#n-btc-krw'), nBtcCny: $('#n-btc-cny'),
    eventsTbody: $('#events-tbody'), lbTbody: $('#lb-tbody'), logEventsCount: $('#log-events-count'), terminal: $('#terminal'),
    alertsList: $('#alerts-list'), alertsCountBadge: $('#alerts-count-badge'),
    timelineFeed: $('#timeline-feed'), timelineSharesBadge: $('#timeline-shares-badge'), timelineBumpsBadge: $('#timeline-bumps-badge'), timelineRateBadge: $('#timeline-rate-badge'),
    terminalEventsList: $('#terminal-events-list'), terminalEventCount: $('#terminal-event-count'),
    tStatLastShare: $('#t-stat-lastshare'), tStat1h: $('#t-stat-1h'), tStat24h: $('#t-stat-24h'), tStatBumps: $('#t-stat-bumps'),
    hBlocks: $('#h-blocks'), hDays: $('#h-days'), hCurReward: $('#h-cur-reward'), hNextReward: $('#h-next-reward'), hNextHeight: $('#h-next-height'), halvingEpochBadge: $('#halving-epoch-badge'),
    feesStatus: $('#fees-status'), feeEconomy: $('#fee-economy'), feeHour: $('#fee-hour'), feeHalfhour: $('#fee-halfhour'), feeFastest: $('#fee-fastest'), feeMinimum: $('#fee-minimum'),
    profitShareBadge: $('#profit-share-badge'), profitCostBadge: $('#profit-cost-badge'), pBtcDay: $('#p-btc-day'),
    pFiatDay: $('#p-fiat-day'), pFiatDayWeek: $('#p-fiat-day-week'), pFiatMonth: $('#p-fiat-month'), pFiatMonthSub: $('#p-fiat-month-sub'),
    pBreakeven: $('#p-breakeven'), pBreakevenSub: $('#p-breakeven-sub'), pBtcSub: $('#p-btc-sub'), profitFootnote: $('#profit-footnote'), pCurBadge: $('#p-cur-badge'), profitFiatRow: $('#profit-fiat-row'),
    hrReported: $('#hr-reported'), hrObserved: $('#hr-observed'), hrDeviationVal: $('#hr-deviation-val'), hrDeviationBadge: $('#hr-deviation-badge'),
    gaugeLabel: $('#gauge-label'), gaugeWorkerCanvas: $('#gauge-worker-canvas'), gaugePoolCanvas: $('#gauge-pool-canvas'), gaugeLuckCanvas: $('#gauge-luck-canvas'),
    gaugeWorkerPct: $('#gauge-worker-pct'), gaugePoolPct: $('#gauge-pool-pct'), gaugeLuckPct: $('#gauge-luck-pct'), gaugeWorkerBlockchance: $('#gauge-worker-blockchance'),
    badgesStrip: $('#badges-strip'), milestonesCount: $('#milestones-count'),
    proxPctBadge: $('#prox-pct-badge'), proxAlltimeBadge: $('#prox-alltime-badge'), proxStreakBadge: $('#prox-streak-badge'), proxArc: $('#prox-arc'),
    proxHeroPct: $('#prox-hero-pct'), proxHeroSub: $('#prox-hero-sub'), proxHeroBest: $('#prox-hero-best'),
    proxChance: $('#prox-chance'), proxTime: $('#prox-time'), proxTimeSub: $('#prox-time-sub'), proxDistance: $('#prox-distance'), proxTrend: $('#prox-trend'), proxTrendSub: $('#prox-trend-sub'),
    proxLadderRow: $('#prox-ladder-row'), proxSparkline: $('#prox-sparkline'), proxTip: document.getElementById('prox-tip'),
    lcTimeBig: $('#lc-time-big'), lcSessionShareCount: $('#lc-session-share-count'), lcShareDiff: $('#lc-share-diff'), lcHashes: $('#lc-hashes'),
    lcTimeObs: $('#lc-time-obs'), lcPBlock: $('#lc-p-block'), lcInstHr: $('#lc-inst-hr'), lcSessionShares: $('#lc-session-shares'),
    lcAvgShareDiff: $('#lc-avg-share-diff'), lcCumP: $('#lc-cum-p'), lcExpectedBlocks: $('#lc-expected-blocks'), lcTickerList: $('#lc-ticker-list'), lcEstimatedBadge: $('#lc-estimated-badge'),
    qlStatusBadge: $('#ql-status-badge'), qlScoreBadge: $('#ql-score-badge'), qlBarFill: $('#ql-bar-fill'),
    qlCompShares: $('#ql-comp-shares'), qlCompProx: $('#ql-comp-prox'), qlCompPower: $('#ql-comp-power'), qlCompMomentum: $('#ql-comp-momentum'), qlLabel: $('#ql-label'),
    lmStatusBadge: $('#lm-status-badge'), lmWorkersBadge: $('#lm-workers-badge'),
    fccSummaryHr: $('#fcc-summary-hr'), fccSummaryHrSpark: $('#fcc-summary-hr-spark'),
    fccSummaryOnline: $('#fcc-summary-online'), fccSummaryWarn: $('#fcc-summary-warn'), fccSummaryOffline: $('#fcc-summary-offline'),
    fccSummaryTemp: $('#fcc-summary-temp'), fccSummaryPower: $('#fcc-summary-power'), fccSummaryEff: $('#fcc-summary-eff'),
    fccSummaryPing: $('#fcc-summary-ping'), fccSummaryEarnings: $('#fcc-summary-earnings'),
    fccExceptions: $('#fcc-exceptions'), fccPlanNotice: $('#fcc-plan-notice'), fccThermalGrid: $('#fcc-thermal-grid'),
    lmNetworkDiff: $('#lm-network-diff'), lmNetworkHr: $('#lm-network-hr'), lmNetworkHeight: $('#lm-network-height'),
    lmNetworkBlock: $('#lm-network-block'), lmNetworkPoolWorkers: $('#lm-network-pool-workers'), lmNetworkLastBlock: $('#lm-network-last-block'),
    lmBestShare: $('#lm-best-share'), lmBestShareVal: $('#lm-best-share-val'), lmBestShareWorker: $('#lm-best-share-worker'), lmBestShareTime: $('#lm-best-share-time'),
    lmWorkers: $('#lm-workers'), lmWorkersGrid: $('#lm-workers-grid'), lmWorkersCount: $('#lm-workers-count'), lmFlow: $('#lm-flow'), lmFlowRaster: $('#lm-flow-raster'),
    lmEventLogTerminal: $('#lm-event-log-terminal'),
    hsNonceBar: $('#hs-nonce-bar'), hsNoncesSearched: $('#hs-nonces-searched'), hsNoncePct: $('#hs-nonce-pct'), hsHashesPerSec: $('#hs-hashes-per-sec'),
    hsBestDiff: $('#hs-best-diff'), hsTargetDiff: $('#hs-target-diff'), hsTargetBar: $('#hs-target-bar'), hsTargetMarker: $('#hs-target-marker'),
    hsBlockProb: $('#hs-block-prob'), hsExpectedTime: $('#hs-expected-time'), hsStatusText: $('#hs-status-text'),
    openWallet: $('#open-wallet'), walletModal: $('#wallet-modal'), walletStatus: $('#wallet-status'),
    walletAddressInput: $('#wallet-address-input'), walletWorkerInput: $('#wallet-worker-input'),
    walletCurrentAddr: $('#wallet-current-addr'), walletCurrentWorker: $('#wallet-current-worker'), walletCurrentStatus: $('#wallet-current-status'),
    walletSave: $('#wallet-save'),
    openSettings: $('#open-settings'), openExports: $('#open-exports'), settingsModal: $('#settings-modal'), exportModal: $('#export-modal'),
    settingsBody: $('#settings-body'), settingsStatus: $('#settings-status'),
    openAlertCenter: $('#open-alert-center'), alertCenterModal: $('#alert-center-modal'), alertCenterStatus: $('#alert-center-status'),
    acTabs: $$('.ac-tab'), acPanes: $$('.ac-pane'), acFilters: $$('.ac-filter'),
    acActiveList: $('#ac-active-list'), acHistoryList: $('#ac-history-list'), acRulesList: $('#ac-rules-list'), acExecList: $('#ac-exec-list'),
    acRefreshActive: $('#ac-refresh-active'), acRefreshHistory: $('#ac-refresh-history'), acRefreshRules: $('#ac-refresh-rules'),
    acAddRule: $('#ac-add-rule'), acRuleForm: $('#ac-rule-form'), acRuleSave: $('#ac-rule-save'), acRuleCancel: $('#ac-rule-cancel'),
    acRuleName: $('#ac-rule-name'), acRuleDevice: $('#ac-rule-device'), acRuleMetric: $('#ac-rule-metric'), acRuleOp: $('#ac-rule-op'),
    acRuleValue: $('#ac-rule-value'), acRuleAction: $('#ac-rule-action'), acRuleStatus: $('#ac-rule-status'),

    // ── AXE FLEET ──
    axeFleetPanel: $('#axe-fleet-panel'),
    axeFleetStatusBadge: $('#axe-fleet-status-badge'),
    axeFleetCountBadge: $('#axe-fleet-count-badge'),
    axeSummaryHr: $('#axe-summary-hr'),
    axeSummaryOnline: $('#axe-summary-online'),
    axeSummaryOffline: $('#axe-summary-offline'),
    axeSummaryTemp: $('#axe-summary-temp'),
    axeSummaryBest: $('#axe-summary-best'),
    axeGrid: $('#axe-grid'),
    axeAddForm: $('#axe-add-form'),
    axeAddIp: $('#axe-add-ip'),
    axeAddName: $('#axe-add-name'),
    axeAddSave: $('#axe-add-save'),
    axeAddCancel: $('#axe-add-cancel'),
    axeAddStatus: $('#axe-add-status'),
    axeScanCidr: $('#axe-scan-cidr'),
    axeScanBtn: $('#axe-scan-btn'),
    axeScanStatus: $('#axe-scan-status'),
    axeScanResults: $('#axe-scan-results'),
    axeFleetAdd: $('#axe-fleet-add'),
    axeFleetScan: $('#axe-fleet-scan'),
    axeTestConn: $('#axe-test-conn'),
    axeTestResult: $('#axe-test-result'),
    axeWizSteps: $('#axe-wiz-steps'),
    axeWizConfirm: $('#axe-wiz-confirm'),
    axeManualNameRow: $('#axe-manual-name-row'),
    axeEmptyAdd: $('#axe-empty-add'),

    // New summary items
    axeSummaryWarning: $('#axe-summary-warning'),
    axeSummaryHealth: $('#axe-summary-health'),
    axeSummaryPower: $('#axe-summary-power'),
    axeSummaryEff: $('#axe-summary-eff'),

    // Device detail panel
    axeDetail: $('#axe-detail'),
    axeDetailTitle: $('#axe-detail-title'),
    axeDetailBody: $('#axe-detail-body'),
    axeDetailClose: $('#axe-detail-close'),

    // ── STATUS BAR ──
    sbLed: $('#sb-led'),
    sbStatus: $('#sb-status'),
    sbWorkers: $('#sb-workers'),
    sbHashrate: $('#sb-hashrate'),
    sbBestdiff: $('#sb-bestdiff'),
    sbLastshare: $('#sb-lastshare'),
    sbPoolHr: $('#sb-pool-hr'),
    sbPoolWorkers: $('#sb-pool-workers'),
    sbPoolBlock: $('#sb-pool-block'),
    sbNetDiff: $('#sb-net-diff'),
    sbNetPrice: $('#sb-net-price'),
    sbNetHeight: $('#sb-net-height'),
    sbFleetOnline: $('#sb-fleet-online'),
    sbFleetTotal: $('#sb-fleet-total'),
    sbFleetHr: $('#sb-fleet-hr'),
    sbWalletAddr: $('#sb-wallet-addr'),
    statusBar: $('#status-bar'),

    // ── HUD bar elements ──
    hudBar: $('#hud-bar'),
    hudHashrate: $('#hud-hashrate'),
    hudBestdiff: $('#hud-bestdiff'),
    hudShares: $('#hud-shares'),
    hudPoolhr: $('#hud-poolhr'),

    // ── KPI cards ──
    kpiHashrate: $('#kpi-hashrate'),
    kpiBestdiff: $('#kpi-bestdiff'),
    kpiShares: $('#kpi-shares'),
    kpiPoolhr: $('#kpi-poolhr'),

    // ── TENANT AUTH ──
    // Note: authLoginBtn/authLogoutBtn use the `Btn` suffix to avoid
    // clashing with the authLogin()/authLogout() functions in this scope.
    authToggle: $('#auth-toggle'),
    authModal: $('#auth-modal'),
    authStatus: $('#auth-status'),
    authApiKey: $('#auth-api-key'),
    authLoginBtn: $('#auth-login'),
    authLogoutBtn: $('#auth-logout'),
    authCurrentTenant: $('#auth-current-tenant'),
    axeFleetTenantBadge: $('#axe-fleet-tenant-badge'),
  };

  
  // ── Design tokens para o canvas (Issue #216) ───────────────────────
  // O canvas não resolve CSS var() — lê o valor real do :root. Zero hex
  // fora do style.css: todo consumo de cor passa pelo token system.
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '';
  }

  // ── Icon sweep (Issue #236): Lucide 24×24 stroke icons via helper (zero emoji) ──
  // Mesma linguagem visual do sidebar: stroke currentColor, viewBox 0 0 24 24.
  // Uso: _ic('zap', 12, true) → svg 12px com gap para texto ao lado.
  function _ic(name, size, gap) {
    var ICONS = {
      zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
      sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
      moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
      settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
      search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
      flask: '<path d="M10 2v7.527a2 2 0 0 1-.211.896L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.069-10.127A2 2 0 0 1 14 9.527V2"/><path d="M8.5 2h7"/><path d="M7 16h10"/>',
      x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
      check: '<path d="M20 6 9 17l-5-5"/>',
      alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 20h16a2 2 0 0 0 1.73-2Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
      rotate: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
      refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
      send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
      ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
      robot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
      key: '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
      package: '<path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
      thumbsUp: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
      thumbsDown: '<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>',
      trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>'
    };
    var s = size || 12;
    var st = ' style="vertical-align:-2px' + (gap ? ';margin-right:4px' : '') + '"';
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' + st + '>' + (ICONS[name] || '') + '</svg>';
  }

  // ── FASE 2: Toast notification (design system: classes .toast + tokens) ──
  function showToast(type, message) {
    var t = document.getElementById('toast-container');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast-container';
      t.setAttribute('role', 'status');
      t.setAttribute('aria-live', 'polite');
      t.setAttribute('aria-atomic', 'true');
      document.body.appendChild(t);
    }
    var el = document.createElement('div');
    var kind = type === 'success' ? 'success' : (type === 'warn' || type === 'warning') ? 'warn' : (type === 'info' ? 'info' : 'error');
    el.className = 'toast toast--' + kind;
    el.textContent = message;
    t.appendChild(el);
    requestAnimationFrame(function() { el.classList.add('visible'); });
    setTimeout(function() {
      el.classList.remove('visible');
      setTimeout(function() { el.remove(); }, 300);
    }, 3000);
  }

// ── escape HTML ───────────────────────────────────────────────────────
  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c])); }

  // ── Rentals provider auth state (Issue #152) ────────────────────────
  // A CONFIGURED-but-rejected key (401/403, or MRR's classic 'Not
  // Authenticated - Invalid Key - Bad Nonce.') is a CREDENTIAL problem, not
  // a missing-credential state and not a concurrency bug. These pure
  // helpers classify the rejection and build the FIX guidance per provider;
  // mirrored in tests/test_app_js_core.js.
  function rentalsAuthRejected(errMsg, authRejected) {
    if (authRejected) return true;
    return /rejected|401|403|unauthor|forbidden|bad nonce|not authenticated|invalid key/i.test(String(errMsg || ''));
  }
  function rentalsAuthGuide(provider, errMsg) {
    const safe = escapeHtml(String(errMsg || ''));
    if (provider === 'contracts') {
      return 'A chave Braiins está configurada, mas a API a rejeitou: ' + safe +
        '. Gere um novo owner token em hashpower.braiins.com e atualize no Settings (⚙).';
    }
    return 'A chave MRR está configurada, mas a API a rejeitou: ' + safe +
      '. Causa provável: credencial inválida/desatualizada (ou tracker de nonce da chave preso) ' +
      '— NÃO é bug de concorrência. Regenerar a API key + secret em miningrigrentals.com ' +
      '→ My Account → API Access e atualizar no Settings (⚙).';
  }
  // Rentals payload freshness (Issue #187): a payload built by OLD server
  // code (no version stamp) cannot PROVE the account is empty — it may
  // predate the missing-key guard. Returns a LEVEL: 0 fresh · 1 age-stale
  // (data older than the panel's refresh cadence → soft 'dados
  // desatualizados' + reload) · 2 old-code (no version stamp → credential
  // hint, the case that used to render the misleading 'No contracts rentals
  // on this account'). Only level 2 claims the config may be missing; level 1
  // never lies about credentials on an idle-but-open tab. Pure helper
  // mirrored in tests/test_app_js_core.js.
  const RENTALS_PAYLOAD_VERSION = 2;
  const RENTALS_STALE_MAX_AGE_S = 300;  // panel re-fetches every 15s — 5min = not trustworthy
  function rentalsPayloadStale(payload, nowSec) {
    const p = payload || {};
    const version = Number(p.rentals_payload_version) || 0;
    if (version < RENTALS_PAYLOAD_VERSION) return 2;
    // Sentinel policy (Issue #203): a missing/epoch stamp must never fabricate
    // age (now - 0 → huge → false 'stale'). No stamp → unknown freshness → 0,
    // so valid data is never hidden by an absent field.
    const upd = Number(p.updated_at);
    if (!(upd > 0)) return 0;
    const age = (nowSec || Math.floor(Date.now() / 1000)) - upd;
    return age > RENTALS_STALE_MAX_AGE_S ? 1 : 0;
  }
  // Rentals count surface (Issue #200): "X de N" when the paginated fetch
  // hit the rate-budget safety cap (truncated) — never show a partial count
  // as if it were the whole account. Pure helper — mirrored in
  // tests/test_app_js_core.js. Returns {text, title}; text null = no truncation.
  function rentalsCountSurface(rendered, total) {
    const r = Number(rendered);
    const t = Number(total);
    if (isFinite(r) && isFinite(t) && t > 0 && r < t) {
      return {
        text: r + ' de ' + t,
        title: 'exibindo ' + r + ' de ' + t + ' rentals (limite de segurança do fetch)',
      };
    }
    return { text: null, title: '' };
  }

  // ══════════════════════════════════════════════════════════════════════
  // WALLET + SUPPORT — R3 + R20 do RFC 478 (Issue 551 · PR 9)
  // ══════════════════════════════════════════════════════════════════════
  // Blocos movidos VERBATIM de static/src/40-app-logic.js (sem reindentar,
  // sem reescrever comentário, sem "aproveitar para limpar"):
  //   · R3  44–642   (599 linhas) Wallet crypto — WebLN, bech32, validação
  //                  de endereço, gerador de QR (buildQrMath/QrPoly/qrEncode/
  //                  qrSvg) e identidade/health da wallet.
  //   · R20 2599–3031 (433 linhas) Support — doações, LN (sendLNPayment),
  //                  modal/histórico da wallet.
  //
  // ── POR QUE ESTE FRAGMENTO VEM ANTES DO `40-app-logic.js` ──────────────
  // As 18 statements de topo do domínio (renderSupportMethods(), loadDonations(),
  // toggleWalletCTA(), QrPoly.prototype.*, o IIFE buildQrMath e os listeners de
  // wallet) executam DURANTE a avaliação do fragmento. No arquivo original elas
  // rodavam ANTES do `boot();` (linha 3260 do god file). Se este fragmento
  // viesse depois do 40, elas rodariam DEPOIS do boot — inversão de ordem
  // silenciosa. Antes do 40, a ordem relativa é preservada (mesmo raciocínio do
  // 38-billing-auth.js e do 39-terminal.js).
  //
  // Dependências das statements de topo resolvem por HOISTING (`escapeHtml`,
  // `cssVar`, `openModalAnimated`, `authFetch` são function declarations dentro
  // do IIFE único) ou por fragmento ANTERIOR (`dom` é `const` no
  // 20-dom-primitives.js). Nenhuma lê `const`/`let` definido depois.
  //
  // Divergências do recorte verbatim em relação ao god file: o `dom.walletSave`
  // (linha 2928) já estava em COLUNA 0 no original — preservado assim, de
  // propósito, para não inflar o diff e manter a prova de permutação.
  // ══════════════════════════════════════════════════════════════════════

  // ── WebLN detection ───────────────────────────────────────────────────
  var _weblnProvider = null;
  var _weblnConnecting = false;

  function detectWebLN(timeout) {
    timeout = timeout || 3000;
    return new Promise(function(resolve) {
      if (window.webln && typeof window.webln.enable === 'function') {
        resolve(window.webln);
        return;
      }
      var handler = function() {
        document.removeEventListener('webln:ready', handler);
        resolve(window.webln || null);
      };
      document.addEventListener('webln:ready', handler, { once: true });
      setTimeout(function() {
        document.removeEventListener('webln:ready', handler);
        resolve(window.webln || null);
      }, timeout);
    });
  }

  async function connectWebLN() {
    if (_weblnConnecting) return;
    _weblnConnecting = true;
    var statusEl = document.getElementById('webln-status');
    var previewEl = document.getElementById('webln-preview');
    if (!statusEl || !previewEl) { _weblnConnecting = false; return; }

    statusEl.textContent = '\uD83D\uDD0D Detecting Lightning wallet...';
    statusEl.className = 'webln-status webln-status--pending';

    var provider = await detectWebLN(4000);
    if (!provider) {
      statusEl.textContent = '\u26A0 No WebLN wallet detected. Install Alby or Joule browser extension.';
      statusEl.className = 'webln-status webln-status--error';
      _weblnConnecting = false;
      return;
    }

    statusEl.textContent = '\uD83D\uDD11 Requesting permission...';
    try {
      await provider.enable();
    } catch (e) {
      statusEl.textContent = '\u26A0 Permission denied: ' + (e.message || 'user cancelled');
      statusEl.className = 'webln-status webln-status--error';
      _weblnConnecting = false;
      return;
    }

    statusEl.textContent = '\uD83D\uDCE1 Fetching node info...';
    try {
      var info = await provider.getInfo();
      var nodeAlias = info.node && info.node.alias ? info.node.alias : 'Unknown Node';
      var nodePubkey = info.node && info.node.pubkey ? info.node.pubkey : '';
      var lnAddr = info.node && info.node.lightning_address ? info.node.lightning_address : '';
      _weblnProvider = provider;

      previewEl.style.display = 'block';
      previewEl.innerHTML =
        '<div class="webln-preview__header">\u26A1 Lightning Wallet Detected</div>' +
        '<div class="webln-preview__body">' +
          '<div class="webln-preview__row"><span class="webln-preview__label">Provider</span><span class="webln-preview__val">' + escapeHtml(info.providerName || info.node && info.node.alias || 'WebLN') + '</span></div>' +
          '<div class="webln-preview__row"><span class="webln-preview__label">Node</span><span class="webln-preview__val">' + escapeHtml(nodeAlias) + '</span></div>' +
          (nodePubkey ? '<div class="webln-preview__row"><span class="webln-preview__label">Pubkey</span><span class="webln-preview__val mono">' + escapeHtml(fmt.shortAddr(nodePubkey)) + '</span></div>' : '') +
          (lnAddr ? '<div class="webln-preview__row"><span class="webln-preview__label">LN Addr</span><span class="webln-preview__val mono">' + escapeHtml(lnAddr) + '</span></div>' : '') +
        '</div>' +
        '<div class="webln-preview__actions">' +
          '<button class="btn btn--primary" id="webln-confirm-btn">\u2713 CONFIRM & CONNECT</button>' +
          '<button class="btn" id="webln-cancel-btn">\u2715 CANCEL</button>' +
        '</div>';

      statusEl.textContent = '\u2713 WebLN wallet ready — review and confirm';
      statusEl.className = 'webln-status webln-status--success';

      document.getElementById('webln-confirm-btn')?.addEventListener('click', function() {
        var btcAddr = info.walletAddress || '';
        if (btcAddr && dom.walletAddressInput) {
          dom.walletAddressInput.value = btcAddr;
          var evt = new Event('input', { bubbles: true });
          dom.walletAddressInput.dispatchEvent(evt);
          setTimeout(function() { dom.walletSave?.click(); }, 300);
        } else {
          statusEl.textContent = '\u2139 Your LN wallet did not provide a BTC address. Enter it manually above.';
          statusEl.className = 'webln-status webln-status--info';
          previewEl.style.display = 'none';
          _weblnProvider = null;
          setTimeout(function() { dom.walletAddressInput?.focus(); }, 100);
        }
      });
      document.getElementById('webln-cancel-btn')?.addEventListener('click', function() {
        previewEl.style.display = 'none';
        previewEl.innerHTML = '';
        statusEl.textContent = '';
        statusEl.className = 'webln-status';
        _weblnProvider = null;
        _weblnConnecting = false;
      });

    } catch (e) {
      statusEl.textContent = '\u26A0 Failed to get node info: ' + (e.message || 'unknown error');
      statusEl.className = 'webln-status webln-status--error';
    }
    _weblnConnecting = false;
  }

  // ── Bitcoin address validation (Bech32 + Base58Check) ──────────────
  const _BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
  const _VALIDATE_BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

  function _bech32Polymod(values) {
    var GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
    var chk = 1;
    for (var i = 0; i < values.length; i++) {
      var top = chk >> 25;
      chk = ((chk & 0x1ffffff) << 5) ^ values[i];
      for (var j = 0; j < 5; j++) {
        if ((top >> j) & 1) chk ^= GEN[j];
      }
    }
    return chk;
  }

  // ── Real-time wallet address validation ──
  var _walletValidationTimer = null;
  function _updateWalletValidation() {
    var input = dom.walletAddressInput;
    var statusEl = document.getElementById('wallet-validation-status');
    if (!input || !statusEl) return;
    var addr = input.value.trim();
    if (!addr) {
      statusEl.textContent = '';
      statusEl.className = 'wallet-validation-status';
      input.classList.remove('field__input--valid', 'field__input--invalid');
      return;
    }
    var result = validateBitcoinAddress(addr);
    if (result.valid) {
      input.classList.remove('field__input--invalid');
      input.classList.add('field__input--valid');
      var typeLabel = addr.indexOf('bc1') === 0 ? 'Bech32' : 'Base58';
      statusEl.textContent = '\u2713 Valid ' + typeLabel + ' address';
      statusEl.className = 'wallet-validation-status wallet-validation-status--valid';
    } else {
      input.classList.remove('field__input--valid');
      input.classList.add('field__input--invalid');
      statusEl.textContent = '\u2717 ' + result.error;
      statusEl.className = 'wallet-validation-status wallet-validation-status--invalid';
    }
  }

  // Wire up real-time validation on input + debounced keyup
  dom.walletAddressInput?.addEventListener('input', _updateWalletValidation);
  dom.walletAddressInput?.addEventListener('keyup', function() {
    if (_walletValidationTimer) clearTimeout(_walletValidationTimer);
    _walletValidationTimer = setTimeout(_updateWalletValidation, 200);
  });

  function validateBitcoinAddress(addr) {
    if (!addr || typeof addr !== 'string') return { valid: false, error: 'Address is required' };
    addr = addr.trim();
    if (addr.length < 26 || addr.length > 90) return { valid: false, error: 'Invalid length (' + addr.length + ' chars)' };

    // FULL & FREE whitelist: every greeted wallet (WALLET_GREETINGS keys) is
    // entitled, so its exact address is accepted even when it doesn't match
    // the strict BTC prefix rules (e.g. the DOGE/LTC addresses). Only the
    // exact greeted addresses bypass — everything else is validated strictly.
    if (walletGreeting(addr)) return { valid: true, note: 'FULL & FREE wallet' };

    // Bech32 (bc1...)
    if (addr.indexOf('bc1') === 0 || addr.indexOf('BC1') === 0) {
      var lower = addr.toLowerCase();
      var pos = lower.lastIndexOf('1');
      if (pos < 1 || pos + 7 > lower.length) return { valid: false, error: 'Invalid Bech32 format' };
      var hrp = lower.slice(0, pos);
      var data = lower.slice(pos + 1);
      if (hrp !== 'bc') return { valid: false, error: 'Invalid prefix (expected bc1)' };
      if (data.length < 6) return { valid: false, error: 'Data part too short' };
      for (var i = 0; i < data.length; i++) {
        if (_BECH32_CHARSET.indexOf(data[i]) === -1) return { valid: false, error: 'Invalid Bech32 character' };
      }
      var values = [];
      for (var j = 0; j < data.length; j++) values.push(_BECH32_CHARSET.indexOf(data[j]));
      var hrpExpand = [];
      for (var k = 0; k < hrp.length; k++) hrpExpand.push(hrp.charCodeAt(k) >> 5);
      hrpExpand.push(0);
      for (var l = 0; l < hrp.length; l++) hrpExpand.push(hrp.charCodeAt(l) & 31);
      var all = hrpExpand.concat(values);
      if (_bech32Polymod(all) !== 1) return { valid: false, error: 'Invalid Bech32 checksum' };
      return { valid: true };
    }

    // Base58Check (1... or 3...)
    if (addr.indexOf('1') === 0 || addr.indexOf('3') === 0) {
      for (var m = 0; m < addr.length; m++) {
        if (_VALIDATE_BASE58.indexOf(addr[m]) === -1) return { valid: false, error: 'Invalid Base58 character' };
      }
      // Decode Base58 to hex and verify checksum
      try {
        var n = 0n;
        for (var p = 0; p < addr.length; p++) {
          n = n * 58n + BigInt(_VALIDATE_BASE58.indexOf(addr[p]));
        }
        var hex = n.toString(16);
        if (hex.length % 2 === 1) hex = '0' + hex;
        // Count leading '1's (each = leading zero byte)
        var lead1 = 0;
        while (lead1 < addr.length && addr[lead1] === '1') lead1++;
        if (lead1 > 0) hex = '00'.repeat(lead1) + hex;
        if (hex.length < 10) return { valid: false, error: 'Address too short for checksum' };
        var payload = hex.slice(0, hex.length - 8);
        var checksum = hex.slice(hex.length - 8);
        // We'd need SHA256 here, but can't in pure JS without crypto subtle
        // For now, do a basic format check and let backend do full checksum
        return { valid: true, note: 'Format OK — backend will verify checksum' };
      } catch (e) {
        return { valid: false, error: 'Invalid Base58 format' };
      }
    }

    return { valid: false, error: 'Address must start with bc1, 1, or 3' };
  }

  // ══════════════════════════════════════════════════════════════════════
  //  P0-4 · QR CODE CORE — ISO/IEC 18004, byte mode, versions 1-10
  //  Pure functions (no DOM) — mirrored in tests/test_app_js_core.js and
  //  validated cell-by-cell against golden matrices produced by the
  //  independent Kazuhiko Arase QRCode implementation (MIT-licensed, the
  //  vendor inside qrcode-terminal). All ECC levels L/M/Q/H supported;
  //  any valid BTC address (<= 90 chars) fits version <= 10.
  // ══════════════════════════════════════════════════════════════════════
  const QR_ECC = { L: 1, M: 0, Q: 3, H: 2 }; // values = 2-bit format field
  const QR_MODE_8BIT = 4;
  const QR_PAD0 = 0xEC, QR_PAD1 = 0x11;
  // GF(256) tables (primitive poly x^8+x^4+x^3+x^2+1)
  const QR_EXP = new Array(256), QR_LOG = new Array(256);
  (function buildQrMath() {
    for (let i = 0; i < 8; i++) QR_EXP[i] = 1 << i;
    for (let i = 8; i < 256; i++) QR_EXP[i] = QR_EXP[i - 4] ^ QR_EXP[i - 5] ^ QR_EXP[i - 6] ^ QR_EXP[i - 8];
    for (let i = 0; i < 255; i++) QR_LOG[QR_EXP[i]] = i;
  })();
  function qrGexp(n) { while (n < 0) n += 255; while (n >= 256) n -= 255; return QR_EXP[n]; }
  function qrGlog(n) { if (n < 1) throw new Error('qr glog(' + n + ')'); return QR_LOG[n]; }

  // Polynomial over GF(256) with leading-zero trim + shift (Arase semantics)
  function QrPoly(num, shift) {
    let offset = 0;
    while (offset < num.length && num[offset] === 0) offset++;
    this.num = new Array(num.length - offset + shift);
    for (let i = 0; i < num.length - offset; i++) this.num[i] = num[i + offset];
  }
  QrPoly.prototype.get = function (i) { return this.num[i]; };
  QrPoly.prototype.getLength = function () { return this.num.length; };
  QrPoly.prototype.multiply = function (e) {
    const num = new Array(this.getLength() + e.getLength() - 1);
    for (let i = 0; i < this.getLength(); i++) {
      for (let j = 0; j < e.getLength(); j++) {
        num[i + j] ^= qrGexp(qrGlog(this.get(i)) + qrGlog(e.get(j)));
      }
    }
    return new QrPoly(num, 0);
  };
  QrPoly.prototype.mod = function (e) {
    if (this.getLength() - e.getLength() < 0) return this;
    const ratio = qrGlog(this.get(0)) - qrGlog(e.get(0));
    const num = new Array(this.getLength());
    for (let i = 0; i < this.getLength(); i++) num[i] = this.get(i);
    for (let x = 0; x < e.getLength(); x++) num[x] ^= qrGexp(qrGlog(e.get(x)) + ratio);
    return new QrPoly(num, 0).mod(e);
  };

  // RS block table: rows are [L, M, Q, H] per version (v1-v10)
  const QR_RS_BLOCKS = [
    [1, 26, 19], [1, 26, 16], [1, 26, 13], [1, 26, 9],
    [1, 44, 34], [1, 44, 28], [1, 44, 22], [1, 44, 16],
    [1, 70, 55], [1, 70, 44], [2, 35, 17], [2, 35, 13],
    [1, 100, 80], [2, 50, 32], [2, 50, 24], [4, 25, 9],
    [1, 134, 108], [2, 67, 43], [2, 33, 15, 2, 34, 16], [2, 33, 11, 2, 34, 12],
    [2, 86, 68], [4, 43, 27], [4, 43, 19], [4, 43, 15],
    [2, 98, 78], [4, 49, 31], [2, 32, 14, 4, 33, 15], [4, 39, 13, 1, 40, 14],
    [2, 121, 97], [2, 60, 38, 2, 61, 39], [4, 40, 18, 2, 41, 19], [4, 40, 14, 2, 41, 15],
    [2, 146, 116], [3, 58, 36, 2, 59, 37], [4, 36, 16, 4, 37, 17], [4, 36, 12, 4, 37, 13],
    [2, 86, 68, 2, 87, 69], [4, 69, 43, 1, 70, 44], [6, 43, 19, 2, 44, 20], [6, 43, 15, 2, 44, 16],
  ];
  function qrGetRsBlocks(type, ecl) {
    const row = QR_RS_BLOCKS[(type - 1) * 4 + ({ 1: 0, 0: 1, 3: 2, 2: 3 })[ecl]];
    const list = [];
    for (let i = 0; i < row.length / 3; i++) {
      const count = row[i * 3], total = row[i * 3 + 1], data = row[i * 3 + 2];
      for (let j = 0; j < count; j++) list.push({ totalCount: total, dataCount: data });
    }
    return list;
  }

  const QR_PATTERN_POS = [
    [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
  ];
  const QR_G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | (1 << 0);
  const QR_G18 = (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | (1 << 0);
  const QR_G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);
  function qrBchDigit(d) { let n = 0; while (d !== 0) { n++; d >>>= 1; } return n; }
  function qrBchTypeInfo(data) {
    let d = data << 10;
    while (qrBchDigit(d) - qrBchDigit(QR_G15) >= 0) d ^= QR_G15 << (qrBchDigit(d) - qrBchDigit(QR_G15));
    return ((data << 10) | d) ^ QR_G15_MASK;
  }
  function qrBchTypeNumber(data) {
    let d = data << 12;
    while (qrBchDigit(d) - qrBchDigit(QR_G18) >= 0) d ^= QR_G18 << (qrBchDigit(d) - qrBchDigit(QR_G18));
    return (data << 12) | d;
  }
  function qrGetMask(mask, i, j) {
    switch (mask) {
      case 0: return (i + j) % 2 === 0;
      case 1: return i % 2 === 0;
      case 2: return j % 3 === 0;
      case 3: return (i + j) % 3 === 0;
      case 4: return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0;
      case 5: return (i * j) % 2 + (i * j) % 3 === 0;
      case 6: return ((i * j) % 2 + (i * j) % 3) % 2 === 0;
      case 7: return ((i * j) % 3 + (i + j) % 2) % 2 === 0;
      default: throw new Error('bad maskPattern:' + mask);
    }
  }
  function qrErrorCorrectPoly(len) {
    let a = new QrPoly([1], 0);
    for (let i = 0; i < len; i++) a = a.multiply(new QrPoly([1, qrGexp(i)], 0));
    return a;
  }
  function qrLengthInBits(type) { return type < 10 ? 8 : 16; }

  function qrCreateData(type, ecl, text) {
    const blocks = qrGetRsBlocks(type, ecl);
    let totalData = 0;
    blocks.forEach(b => { totalData += b.dataCount; });
    const bits = [];
    let bitLen = 0;
    function put(num, len) {
      for (let i = 0; i < len; i++) {
        bits.push(((num >>> (len - i - 1)) & 1) === 1);
        bitLen++;
      }
    }
    put(QR_MODE_8BIT, 4);
    put(text.length, qrLengthInBits(type));
    for (let i = 0; i < text.length; i++) put(text.charCodeAt(i) & 0xff, 8);
    if (bitLen + 4 <= totalData * 8) put(0, 4);
    while (bitLen % 8 !== 0) put(0, 1);
    while (true) {
      if (bitLen >= totalData * 8) break;
      put(QR_PAD0, 8);
      if (bitLen >= totalData * 8) break;
      put(QR_PAD1, 8);
    }
    const buf = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | (bits[i + j] ? 1 : 0);
      buf.push(byte);
    }
    let offset = 0, maxDc = 0, maxEc = 0;
    const dcdata = [], ecdata = [];
    for (let r = 0; r < blocks.length; r++) {
      const dcCount = blocks[r].dataCount;
      const ecCount = blocks[r].totalCount - dcCount;
      maxDc = Math.max(maxDc, dcCount);
      maxEc = Math.max(maxEc, ecCount);
      const dc = [];
      for (let i = 0; i < dcCount; i++) dc.push(buf[i + offset]);
      offset += dcCount;
      const rsPoly = qrErrorCorrectPoly(ecCount);
      const rawPoly = new QrPoly(dc, rsPoly.getLength() - 1);
      const modPoly = rawPoly.mod(rsPoly);
      const ec = new Array(rsPoly.getLength() - 1);
      for (let x = 0; x < ec.length; x++) {
        const modIndex = x + modPoly.getLength() - ec.length;
        ec[x] = modIndex >= 0 ? modPoly.get(modIndex) : 0;
      }
      dcdata[r] = dc; ecdata[r] = ec;
    }
    let total = 0;
    blocks.forEach(b => { total += b.totalCount; });
    const data = new Array(total);
    let index = 0;
    for (let z = 0; z < maxDc; z++) for (let s = 0; s < blocks.length; s++) if (z < dcdata[s].length) data[index++] = dcdata[s][z];
    for (let z = 0; z < maxEc; z++) for (let s = 0; s < blocks.length; s++) if (z < ecdata[s].length) data[index++] = ecdata[s][z];
    return data;
  }

  function qrMakeImpl(type, ecl, test, mask, data) {
    const mc = type * 4 + 17;
    const mods = [];
    for (let r = 0; r < mc; r++) { mods[r] = new Array(mc); for (let c = 0; c < mc; c++) mods[r][c] = null; }
    function probe(row, col) {
      for (let r = -1; r <= 7; r++) {
        if (row + r <= -1 || mc <= row + r) continue;
        for (let c = -1; c <= 7; c++) {
          if (col + c <= -1 || mc <= col + c) continue;
          mods[row + r][col + c] =
            ((0 <= r && r <= 6 && (c === 0 || c === 6)) ||
             (0 <= c && c <= 6 && (r === 0 || r === 6)) ||
             (2 <= r && r <= 4 && 2 <= c && c <= 4));
        }
      }
    }
    probe(0, 0); probe(mc - 7, 0); probe(0, mc - 7);
    const pos = QR_PATTERN_POS[type - 1];
    for (let i = 0; i < pos.length; i++) {
      for (let j = 0; j < pos.length; j++) {
        const row = pos[i], col = pos[j];
        if (mods[row][col] !== null) continue;
        for (let r = -2; r <= 2; r++) {
          for (let c = -2; c <= 2; c++) {
            mods[row + r][col + c] = (Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0));
          }
        }
      }
    }
    for (let r = 8; r < mc - 8; r++) if (mods[r][6] === null) mods[r][6] = (r % 2 === 0);
    for (let c = 8; c < mc - 8; c++) if (mods[6][c] === null) mods[6][c] = (c % 2 === 0);
    const fbits = qrBchTypeInfo((ecl << 3) | mask);
    for (let v = 0; v < 15; v++) {
      const mod = !test && (((fbits >> v) & 1) === 1);
      if (v < 6) mods[v][8] = mod;
      else if (v < 8) mods[v + 1][8] = mod;
      else mods[mc - 15 + v][8] = mod;
    }
    for (let h = 0; h < 15; h++) {
      const mod = !test && (((fbits >> h) & 1) === 1);
      if (h < 8) mods[8][mc - h - 1] = mod;
      else if (h < 9) mods[8][15 - h - 1 + 1] = mod;
      else mods[8][15 - h - 1] = mod;
    }
    mods[mc - 8][8] = !test;
    if (type >= 7) {
      const vbits = qrBchTypeNumber(type);
      for (let i = 0; i < 18; i++) {
        const mod = !test && (((vbits >> i) & 1) === 1);
        mods[Math.floor(i / 3)][i % 3 + mc - 8 - 3] = mod;
      }
      for (let x = 0; x < 18; x++) {
        const mod = !test && (((vbits >> x) & 1) === 1);
        mods[x % 3 + mc - 8 - 3][Math.floor(x / 3)] = mod;
      }
    }
    let inc = -1, row = mc - 1, bitIndex = 7, byteIndex = 0;
    for (let col = mc - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      while (true) {
        for (let c = 0; c < 2; c++) {
          if (mods[row][col - c] === null) {
            let dark = false;
            if (byteIndex < data.length) dark = (((data[byteIndex] >>> bitIndex) & 1) === 1);
            if (qrGetMask(mask, row, col - c)) dark = !dark;
            mods[row][col - c] = dark;
            bitIndex--;
            if (bitIndex === -1) { byteIndex++; bitIndex = 7; }
          }
        }
        row += inc;
        if (row < 0 || mc <= row) { row -= inc; inc = -inc; break; }
      }
    }
    return mods;
  }

  function qrLostPoint(mods) {
    const mc = mods.length;
    let lp = 0;
    for (let row = 0; row < mc; row++) {
      for (let col = 0; col < mc; col++) {
        let sameCount = 0; const dark = mods[row][col];
        for (let r = -1; r <= 1; r++) {
          if (row + r < 0 || mc <= row + r) continue;
          for (let c = -1; c <= 1; c++) {
            if (col + c < 0 || mc <= col + c) continue;
            if (r === 0 && c === 0) continue;
            if (dark === mods[row + r][col + c]) sameCount++;
          }
        }
        if (sameCount > 5) lp += 3 + sameCount - 5;
      }
    }
    for (let row = 0; row < mc - 1; row++) {
      for (let col = 0; col < mc - 1; col++) {
        let count = 0;
        if (mods[row][col]) count++;
        if (mods[row + 1][col]) count++;
        if (mods[row][col + 1]) count++;
        if (mods[row + 1][col + 1]) count++;
        if (count === 0 || count === 4) lp += 3;
      }
    }
    for (let row = 0; row < mc; row++) {
      for (let col = 0; col < mc - 6; col++) {
        if (mods[row][col] && !mods[row][col + 1] && mods[row][col + 2] && mods[row][col + 3] && mods[row][col + 4] && !mods[row][col + 5] && mods[row][col + 6]) lp += 40;
      }
    }
    for (let col = 0; col < mc; col++) {
      for (let row = 0; row < mc - 6; row++) {
        if (mods[row][col] && !mods[row + 1][col] && mods[row + 2][col] && mods[row + 3][col] && mods[row + 4][col] && !mods[row + 5][col] && mods[row + 6][col]) lp += 40;
      }
    }
    let darkCount = 0;
    for (let col = 0; col < mc; col++) for (let row = 0; row < mc; row++) if (mods[row][col]) darkCount++;
    lp += Math.abs(100 * darkCount / mc / mc - 50) / 5 * 10;
    return lp;
  }

  // Public encode: returns { modules: 2D bool, size, type, ecl, mask }
  function qrEncode(text, ecl) {
    text = String(text || '');
    ecl = QR_ECC[ecl] !== undefined ? QR_ECC[ecl] : QR_ECC.M;
    let type = 1;
    for (type = 1; type <= 10; type++) {
      const blocks = qrGetRsBlocks(type, ecl);
      let totalData = 0;
      blocks.forEach(b => { totalData += b.dataCount; });
      const bitLen = 4 + qrLengthInBits(type) + text.length * 8;
      if (bitLen <= totalData * 8) break;
    }
    if (type > 10) throw new Error('QR input too long (' + text.length + ' chars)');
    const data = qrCreateData(type, ecl, text);
    let minLp = 0, pattern = 0;
    for (let i = 0; i < 8; i++) {
      const m = qrMakeImpl(type, ecl, true, i, data);
      const lp = qrLostPoint(m);
      if (i === 0 || minLp > lp) { minLp = lp; pattern = i; }
    }
    const modules = qrMakeImpl(type, ecl, false, pattern, data);
    return { modules, size: type * 4 + 17, type, ecl, mask: pattern };
  }

  // Render the module matrix as a crisp inline SVG (quiet zone = 4 modules)
  function qrSvg(modules) {
    const size = modules.length;
    const q = 4;
    const cells = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (modules[r][c]) cells.push('M' + (c + q) + ' ' + (r + q) + 'h1v1h-1z');
      }
    }
    const dim = size + q * 2;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + dim + ' ' + dim + '" shape-rendering="crispEdges" role="img" aria-label="QR code">' +
      '<rect width="' + dim + '" height="' + dim + '" fill="' + cssVar('--text-primary') + '"/>' +
      (cells.length ? '<path d="' + cells.join('') + '" fill="' + cssVar('--bg-deep') + '"/>' : '') +
      '</svg>';
  }

  // ── P0-4 · Wallet identity: checksum split + health ──────────────────
  // Pure helpers mirrored in tests. walletAddressParts splits an address
  // into {type, prefix, body, checksum, full} so the UI can highlight the
  // checksum region (the classic wrong-address ticket killer).
  function walletAddressParts(addr) {
    if (!addr) return null;
    addr = String(addr).trim();
    if (!addr) return null;
    const lower = addr.toLowerCase();
    // Bech32: checksum is exactly the last 6 chars (BIP-173) — highlight them.
    if (lower.indexOf('bc1') === 0 && addr.length >= 10) {
      return { type: 'bech32', prefix: 'bc1', body: addr.slice(3, -6), checksum: addr.slice(-6), full: addr };
    }
    // Base58 (legacy/P2SH): the trailing chars are the check digits operators
    // compare against their wallet app — highlight the real trailing substring
    // (never a byte-derived string that would differ from the displayed address).
    if ((addr[0] === '1' || addr[0] === '3') && addr.length >= 8) {
      return { type: 'base58', prefix: addr[0], body: addr.slice(1, -6), checksum: addr.slice(-6), full: addr };
    }
    return { type: 'other', prefix: '', body: addr.length > 6 ? addr.slice(0, -6) : '', checksum: addr.slice(-6), full: addr };
  }

  // Wallet health from the live snapshot (honest: every check gates on real
  // observed data — never fabricates). Returns {status, score, checks, connected}.
  function walletHealth(snap, now) {
    snap = snap || {};
    now = now || Math.floor(Date.now() / 1000);
    const connected = !!snap.btc_address;
    const worker = snap.worker || {};
    const pool = snap.pool || {};
    const checks = [
      { key: 'connected', label: 'Address set', ok: connected },
      { key: 'fresh', label: 'Data fresh', ok: !!snap.ts && (now - snap.ts) < 300 },
      { key: 'worker', label: 'Worker found', ok: !!snap.worker },
      { key: 'hashing', label: 'Hashing', ok: Number(worker.hashrate || 0) > 0 },
      { key: 'share', label: 'Recent share', ok: !!worker.lastSubmission && (now - Number(worker.lastSubmission)) < 7200 },
      { key: 'pool', label: 'Pool responding', ok: !!snap.pool && !pool._stale },
    ];
    const passed = checks.filter(c => c.ok).length;
    const score = Math.round(passed / checks.length * 100);
    let status;
    if (!connected) status = 'NO_WALLET';
    else if (score >= 80) status = 'HEALTHY';
    else if (score >= 50) status = 'DEGRADED';
    else status = 'CRITICAL';
    return { status, score, checks, connected, passed };
  }

  // ── LN Payment ──
  var _lnPaying = false;

  // Populate LN address from support config on open
  function _populateLNAddress() {
    return renderSupportMethods(); // One owner/epoch for config and its recipient address.
  }

  // ── Render donation methods into the compact bar + full modal grid ──
  // Fixes the orphaned containers (#support-bar-methods / #support-modal-grid)
  // which had CSS + a copy handler but were never populated by JS. The copy
  // button reads the previous sibling's data-copy attribute (see FASE 3).
  var _supportMethodsGeneration = 0;
  function renderSupportMethods() {
    const generation = ++_supportMethodsGeneration;
    ['support-bar-methods', 'support-modal-grid'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = 'Loading support configuration…'; });
    return fetch('/api/support-config').then(function(r) { if (!r.ok) throw new Error((r.status === 401 || r.status === 403 ? 'Access required' : 'Support configuration unavailable') + ' (HTTP ' + r.status + ')'); return r.json(); }).then(function(cfg) {
      if (generation !== _supportMethodsGeneration) return;
      if (!cfg || !Array.isArray(cfg.methods) || cfg.methods.some(method => !method || typeof method.address !== 'string' || typeof method.label !== 'string')) throw new Error('Invalid support configuration');
      var methods = cfg.methods;
      var manifesto = cfg && cfg.manifesto ? cfg.manifesto : '';

      // Manifesto (authored, cypherpunk) into the dedicated modal block.
      // Injected BEFORE the methods guard so it renders even if the config
      // ever ships with an empty methods list.
      var maniEl = document.getElementById('support-modal-manifesto');
      if (maniEl) maniEl.textContent = '';
      if (maniEl && manifesto) {
        maniEl.innerHTML = manifesto.split('\n').map(function(line) {
          if (!line.trim()) return '<br>';
          return escapeHtml(line).replace(/^— (.*)$/,  '<span class="support-modal__sign">— $1</span>');
        }).join(' ');
      }

      const lnAddress = document.getElementById('support-ln-address');
      if (lnAddress) lnAddress.textContent = '—';
      if (!methods.length) {
        ['support-bar-methods', 'support-modal-grid'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = 'No support methods configured'; });
        return;
      }

      // Compact chips for the fixed footer bar
      var bar = document.getElementById('support-bar-methods');
      if (bar) {
        bar.innerHTML = methods.map(function(m) {
          return '<span class="support-method support-bar__method" title="' + escapeHtml(m.label) + '">' +
            '<span class="support-method-tag" style="color:' + escapeHtml(m.color || cssVar('--green')) + '">' + escapeHtml(m.icon || '₿') + ' ' + escapeHtml(m.label) + '</span>' +
            '<span class="support-method-addr" title="' + escapeHtml(m.label) + ': ' + escapeHtml(m.address) + '" data-copy="' + escapeHtml(m.address) + '">' + escapeHtml(m.address) + '</span>' +
            '<button class="support-method-copy" data-copy-btn aria-label="Copy ' + escapeHtml(m.label) + ' address">⧉</button>' +
            '</span>';
        }).join('');
      }

      // Full cards for the modal grid
      var grid = document.getElementById('support-modal-grid');
      if (grid) {
        grid.innerHTML = methods.map(function(m) {
          return '<div class="support-modal__card">' +
            '<div class="support-modal__card-icon" style="color:' + escapeHtml(m.color || cssVar('--green')) + '">' + escapeHtml(m.icon || '₿') + '</div>' +
            '<div class="support-modal__card-label">' + escapeHtml(m.label) + '</div>' +
            (m.note ? '<div class="support-modal__card-note">' + escapeHtml(m.note) + '</div>' : '') +
            '<div class="support-modal__card-addr" data-copy="' + escapeHtml(m.address) + '">' + escapeHtml(m.address) + '</div>' +
            '<button class="support-modal__card-copy" data-copy-btn>⧉ copy</button>' +
            '</div>';
        }).join('');
      }

      // LN recipient row — same config object, no second fetch needed
      var lnEl = document.getElementById('support-ln-address');
      var ln = methods.find(function(m) { return m.id === 'lightning'; });
      if (lnEl && ln && ln.address && lnEl.textContent === '—') {
        lnEl.textContent = ln.address;
      }
    }).catch(function(error) {
      if (generation !== _supportMethodsGeneration) return;
      ['support-bar-methods', 'support-modal-grid'].forEach(id => { const el = document.getElementById(id); if (el) el.textContent = String(error.message || 'Support configuration unavailable') + '. Reopen Support to retry.'; });
      const address = document.getElementById('support-ln-address');
      if (address) address.textContent = '—';
    });
  }

  // ── Recent Donations list (Support modal) ──
  // Fed by GET /api/donations. Shows total + recent confirmed donations so
  // the operator can answer "como saber quem doou".
  function loadDonations() {
    authFetch('/api/donations').then(function(r) { return r.json(); }).then(function(d) {
      var box = document.getElementById('support-modal-donations');
      if (!box) return;
      var stats = document.getElementById('donations-stats');
      var list = document.getElementById('donations-list');
      if (!stats || !list) return;
      var don = d.donations || [];
      if (!don.length) {
        box.style.display = 'none';
        return;
      }
      box.style.display = '';
      var total = d.total || 0;
      var totalSat = d.total_sat || 0;
      stats.textContent = total + ' doação' + (total === 1 ? '' : 'ões') + ' · ' + (totalSat >= 1e8 ? (totalSat / 1e8).toFixed(8).replace(/\.?0+$/, '') + ' BTC' : totalSat.toLocaleString('en-US') + ' sats') + ' recebidos';
      list.innerHTML = don.slice(0, 6).map(function(row) {
        var methodIcon = { lightning: '⚡', btc: '₿', hashpower: '⛏' }[row.method] || '♥';
        var amt = row.amount_sat != null ? escapeHtml(row.amount_sat >= 1e8 ? (row.amount_sat / 1e8).toFixed(8).replace(/\.?0+$/, '') + ' BTC' : row.amount_sat.toLocaleString('en-US') + ' sats') : '—';
        var t = new Date((row.ts || 0) * 1000);
        var ts = t.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
        var proof = row.txid ? escapeHtml(row.txid.slice(0, 10)) + '…' : (row.preimage ? 'preimage ' + escapeHtml(row.preimage.slice(0, 10)) + '…' : '');
        // verified = onchain (mempool watcher) or manual (operator-confirmed);
        // webln = client-reported, not verified on-chain
        var badge = row.source !== 'webln'
          ? '<span class="donation-row__badge is-verified" title="Confirmado on-chain (mempool)">✓</span>'
          : '<span class="donation-row__badge" title="Relatado pelo doador via WebLN — não verificado on-chain">~</span>';
        return '<div class="donation-row">' +
          '<span class="donation-row__icon">' + methodIcon + '</span>' +
          '<span class="donation-row__amt">' + amt + '</span>' +
          '<span class="donation-row__proof mono">' + (proof ? proof : escapeHtml(row.note || '')) + '</span>' +
          badge +
          '<span class="donation-row__ts">' + ts + '</span>' +
          '</div>';
      }).join('');
    }).catch(function() { /* donations not available */ });
  }

  // Render once on boot so the footer bar has the chips immediately
  renderSupportMethods();
  loadDonations();
  // Listen for support panel opening — only the ◈ Details button opens the
  // modal (clicks on the compact bar's copy chips must NOT open the full
  // panel); both entry points still populate the LN address.
  document.addEventListener('click', function _onSupportOpen(e) {
    var onExpand = e.target.closest('#support-expand-btn');
    if (onExpand || e.target.closest('#support-bar-methods')) {
      if (onExpand) {
        var panel = document.getElementById('support-panel');
        if (panel) openModalAnimated(panel);
      }
      setTimeout(_populateLNAddress, 200);
      // Re-render on open so a failed boot fetch self-heals when the panel
      // is actually opened (same retry semantics as _populateLNAddress).
      setTimeout(renderSupportMethods, 250);
      setTimeout(loadDonations, 300);
    }
  });

  async function sendLNPayment() {
    if (_lnPaying) return;
    _lnPaying = true;
    var invoiceInput = document.getElementById('ln-invoice-input');
    var statusEl = document.getElementById('ln-payment-status');
    if (!invoiceInput || !statusEl) { _lnPaying = false; return; }

    try {
      var invoice = invoiceInput.value.trim();
      if (!invoice) {
        statusEl.textContent = '\u26A0 Please paste a BOLT11 invoice';
        statusEl.className = 'support-modal__ln-status support-modal__ln-status--error';
        return;
      }
      // Smart validation: help the donor paste the RIGHT thing. The spark
      // address / lightning addresses / on-chain addrs are NOT BOLT11 —
      // give a specific hint instead of a generic rejection. Flat chain:
      // spark1 → lnurl → lightning-address → on-chain → BOLT12 → BOLT11 ok.
      var lower = invoice.toLowerCase();
      if (lower.indexOf('spark1') === 0) {
        statusEl.textContent = '\u26A0 Essa é a spark address (destino), não um invoice. Gere um invoice BOLT11 (lnbc1...) na sua wallet para pagar aqui.';
        statusEl.className = 'support-modal__ln-status support-modal__ln-status--error';
        return;
      }
      if (lower.indexOf('lnurl') === 0) {
        statusEl.textContent = '\u26A0 Isso é um lnurl, não um invoice BOLT11. Cole o invoice (lnbc1...) que sua wallet gerou para pagar.';
        statusEl.className = 'support-modal__ln-status support-modal__ln-status--error';
        return;
      }
      if (lower.indexOf('@') > 0) {
        statusEl.textContent = '\u26A0 Isso é um lightning address (user@domínio). Cole o invoice BOLT11 (lnbc1...) gerado na sua wallet.';
        statusEl.className = 'support-modal__ln-status support-modal__ln-status--error';
        return;
      }
      if (lower.indexOf('bc1') === 0 || lower.indexOf('1') === 0 || lower.indexOf('3') === 0) {
        statusEl.textContent = '\u26A0 Isso é um endereço on-chain (BTC). Para Lightning, cole um invoice BOLT11 (lnbc1...).';
        statusEl.className = 'support-modal__ln-status support-modal__ln-status--error';
        return;
      }
      if (lower.indexOf('lno1') === 0) {
        statusEl.textContent = '\u26A0 Isso é um offer BOLT12 (lno1...), ainda não suportado. Cole um invoice BOLT11 (lnbc1...).';
        statusEl.className = 'support-modal__ln-status support-modal__ln-status--error';
        return;
      }
      if (lower.indexOf('lnbc') !== 0 && lower.indexOf('lntb') !== 0) {
        statusEl.textContent = '\u26A0 Invoice inválido — um invoice BOLT11 começa com lnbc1 (mainnet) ou lntb1 (testnet).';
        statusEl.className = 'support-modal__ln-status support-modal__ln-status--error';
        return;
      }
      // Extract the invoice amount (msat → sat) for the donation record.
      // Shared BOLT11 parser — see bolt11AmountSats() (Issue 249).
      var invAmtSat = bolt11AmountSats(invoice);

      statusEl.textContent = '\uD83D\uDD0D Connecting Lightning wallet...';
      statusEl.className = 'support-modal__ln-status support-modal__ln-status--pending';

      var provider = await detectWebLN(5000);
      if (!provider) {
        statusEl.textContent = '\u26A0 No WebLN wallet detected. Install Alby or Joule browser extension.';
        statusEl.className = 'support-modal__ln-status support-modal__ln-status--error';
        return;
      }

      statusEl.textContent = '\uD83D\uDD11 Requesting permission to pay...';
      await provider.enable();

      statusEl.textContent = '\uD83D\uDCB8 Sending payment...';
      var result = await provider.sendPayment(invoice);
      var preimage = result && result.preimage ? result.preimage : '';
      var shortPreimage = preimage ? preimage.slice(0, 16) + '...' : '';
      statusEl.innerHTML = '\u2713 Payment sent! ' + (shortPreimage ? 'Preimage: <code class="mono">' + shortPreimage + '</code>' : '') + '<br><span class="support-modal__ln-footnote">Check your wallet for confirmation.</span>';
      statusEl.className = 'support-modal__ln-status support-modal__ln-status--success';
      invoiceInput.value = '';
      _weblnProvider = provider;
      // Record the donation server-side (dedup by preimage) so the operator
      // can see it in the Recent Donations list + Alerts panel. Sends the
      // invoice amount (parsed above) so the list shows sats, not '—'.
      if (preimage) {
        try {
          authFetch('/api/donations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ method: 'lightning', preimage: preimage, amount_sat: invAmtSat, source: 'webln' })
          }).then(function() { loadDonations(); }).catch(function() {});
        } catch (e) { /* non-fatal */ }
      }
    } catch (e) {
      statusEl.textContent = '\u2717 Payment ' + (e.message && e.message.indexOf('denied') !== -1 ? 'denied' : 'failed') + ': ' + (e.message || 'unknown error');
      statusEl.className = 'support-modal__ln-status support-modal__ln-status--error';
    } finally {
      _lnPaying = false;
    }
  }

  // Wire up LN Pay button
  document.addEventListener('click', function(e) {
    if (e.target.closest('#ln-pay-btn')) sendLNPayment();
  });

  // ── Wallet modal ──
  function openWalletModal() {
    openModalAnimated(dom.walletModal);
    // Fill current address info (NOT CONNECTED state when no wallet yet)
    var walletConnected = !!window.BTC_ADDRESS;
    if (dom.walletCurrentAddr) {
      dom.walletCurrentAddr.textContent = walletConnected ? fmt.chunkAddr(window.BTC_ADDRESS) : 'NOT CONNECTED';
      dom.walletCurrentAddr.classList.toggle('wallet-current__addr--empty', !walletConnected);
    }
    if (dom.walletCurrentWorker) dom.walletCurrentWorker.textContent = walletConnected ? (window.WORKER_NAME || '—') : '—';
    if (dom.walletCurrentStatus) {
      dom.walletCurrentStatus.style.display = 'inline-flex';
      dom.walletCurrentStatus.textContent = walletConnected ? '● CONNECTED' : '○ NO WALLET CONNECTED';
      dom.walletCurrentStatus.classList.toggle('wallet-current__status--ok', walletConnected);
      dom.walletCurrentStatus.classList.toggle('wallet-current__status--empty', !walletConnected);
    }
    if (dom.walletAddressInput) dom.walletAddressInput.value = '';
    if (dom.walletWorkerInput) dom.walletWorkerInput.value = '';
    if (dom.walletStatus) dom.walletStatus.textContent = '';
    // P0-4: render the identity card (QR + checksum + health) from the
    // latest snapshot — a wallet may already be connected on open.
    renderWalletIdentity(prevSnapshot);
    // Focus the address input
    setTimeout(() => dom.walletAddressInput?.focus(), 100);
    // ── Hitórico de wallets ──
    fetchWalletHistory();
  }
  function closeWalletModal() {
    closeModalAnimated(dom.walletModal);
    if (dom.walletStatus) dom.walletStatus.textContent = '';
  }
  // Onboarding CTA: show when NO wallet is connected, hide once one is
  function toggleWalletCTA() {
    var cta = document.getElementById('wallet-cta');
    if (!cta) return;
    cta.style.display = window.BTC_ADDRESS ? 'none' : 'flex';
  }
  // CTA button opens the same wallet modal as the topbar ⚡ CONNECT
  document.getElementById('wallet-cta-open')?.addEventListener('click', openWalletModal);
  // Show the onboarding CTA immediately at boot (no wallet yet) instead of
  // waiting for the first snapshot render (~15s)
  toggleWalletCTA();
  dom.walletModal?.addEventListener('click', (e) => { if (e.target.matches('[data-close]')) closeWalletModal(); });
  dom.openWallet?.addEventListener('click', openWalletModal);
  document.getElementById('webln-connect-btn')?.addEventListener('click', connectWebLN);

  // Save wallet

  // ── FASE 2: Fetch wallet history ──
  var _walletHistoryGeneration = 0;
  function resetWalletHistoryEvidence() {
    _walletHistoryGeneration++;
    const list = document.getElementById('wallet-history-list');
    if (list) list.textContent = 'Wallet history not loaded for this session';
  }
  async function fetchWalletHistory() {
    const generation = ++_walletHistoryGeneration;
    const list = document.getElementById('wallet-history-list');
    if (list) list.textContent = 'Loading saved wallets…';
    try {
      const resp = await authFetch('/api/wallet/history');
      if (generation !== _walletHistoryGeneration) return;
      if (!resp.ok) throw new Error((resp.status === 401 || resp.status === 403 ? 'Access required' : 'Wallet history unavailable') + ' (HTTP ' + resp.status + ')');
      const data = await resp.json();
      if (generation !== _walletHistoryGeneration) return;
      if (!data || !data.success || !Array.isArray(data.history) || data.history.some(entry => !entry || typeof entry.address !== 'string')) throw new Error('Invalid wallet history response');
      if (!list) return;
      list.textContent = data.history.length ? '' : 'No saved wallets';
      data.history.forEach(entry => {
        const button = document.createElement('button');
        button.className = 'wallet-history__item';
        button.textContent = entry.address.slice(0, 10) + '... ' + (entry.worker || '');
        button.onclick = () => {
          const input = document.getElementById('wallet-address-input');
          if (input) input.value = entry.address;
          const worker = document.getElementById('wallet-worker-input');
          if (worker) worker.value = entry.worker || '';
        };
        list.appendChild(button);
      });
    } catch (error) {
      if (generation !== _walletHistoryGeneration) return;
      if (list) list.textContent = String(error.message || 'Wallet history unavailable') + '. Reopen Wallet to retry.';
    }
  }  // ── Personalized wallet greetings (by address) ───────────────────
  // Wallets in this map are community / early-supporters: they receive a
  // personalized welcome AND hold FULL & FREE access to the tool (policy:
  // every greeted wallet is entitled).
  const WALLET_GREETINGS = {
    'bc1qftl45m5jq7hjd0n62yuxesmss478xl2wvfkeed': '👋 Bem vindo barone (barone club)',
    'bc1qffk82prrxn84e8y9l0z5yflsqclhyc9ptphgmf': '👋 Bem vindo filipe silva — comunidade bitminer33',
    'bc1q029y2atdtvth4puv2mm5w49m32n278jtz2sxqn': '👋 Bem vindo DIGO GARABELI — acesso FULL & FREE',
    'dhr7a2ihqou5w5r5cpvsuvcnw4jg32qlwx': '👋 Bem vindo DIGO GARABELI — acesso FULL & FREE',
    '1473pql42jvtwxaaxcvsocrf6ytb8teted': '👋 Bem vindo DIGO GARABELI — acesso FULL & FREE',
  };

  function walletGreeting(address) {
    if (!address) return null;
    return WALLET_GREETINGS[String(address).toLowerCase()] || null;
  }

  // Policy: every wallet with a personalized greeting holds FULL & FREE
  // access to the tool. Kept as an explicit helper so the connect flow
  // (and any future gated feature) treats greeted wallets as entitled.
  function walletHasFullAccess(address) {
    return walletGreeting(address) !== null;
  }

dom.walletSave?.addEventListener('click', async () => {
    const status = dom.walletStatus;
    if (!status) return;
    const address = dom.walletAddressInput?.value?.trim() || '';
    if (!address) {
      status.textContent = '⚠ paste a BTC address first';
      status.style.color = 'var(--accent-red)';
      return;
    }
    status.textContent = '⏳ connecting...';
    status.style.color = 'var(--text-tertiary)';
    try {
      const resp = await authFetch('/api/set-address', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        status.textContent = '⚠ ' + (data.error || 'request failed');
        status.style.color = 'var(--accent-red)';
        return;
      }
      status.textContent = '✅ connected — updating...';
      status.style.color = 'var(--accent-green)';
      // Update globals
      window.BTC_ADDRESS = data.address;
      toggleWalletCTA(); // instant feedback: hide the onboarding CTA now
      localStorage.setItem('_wallet_connected', 'true');
      showToast('success', 'Wallet connectada: ' + data.address.slice(0, 10) + '...');
      // Personalized welcome for known community wallets
      const greeting = walletGreeting(data.address);
      if (greeting) showToast('success', greeting);
      // Greeted wallets hold FULL & FREE access — surface it so the
      // entitlement is visible, not silent.
      if (walletHasFullAccess(data.address)) {
        showToast('success', '⚡ Acesso FULL & FREE confirmado');
      }
      // HOTFIX: Trigger immediate data fetch after wallet connect
      // This forces an immediate poll instead of waiting ~15s
      window.dispatchEvent(new CustomEvent('wallet-changed', { detail: { address: data.address } }));
      // Update topbar — show just the address
      if (dom.topbarAddress) {
        dom.topbarAddress.textContent = fmt.shortAddr(data.address) || '—';
      }
      // Close modal after a short delay. The refresh itself is handled by
      // the wallet-changed listener (dispatched above) — refreshUntilWalletReady
      // — so no second retry chain is started here.
      setTimeout(() => {
        closeWalletModal();
      }, 300);
    } catch (e) {
      status.textContent = '⚠ network error: ' + e.message;
      status.style.color = 'var(--accent-red)';
    }
  });
  document.getElementById('settings-save')?.addEventListener('click', async () => {
    const form = document.getElementById('settings-body');
    if (!form) return;
    const data = {};
    form.querySelectorAll('input, select, textarea').forEach(el => {
      if (!el.name) return;
      // Secrets/URLs must be trimmed: an owner token pasted with a trailing
      // newline makes the `apikey` header invalid → 401 "key rejected".
      const _trim = ['braiins_api_key', 'mrr_api_key', 'mrr_api_secret', 'webhook_url'].includes(el.name);
      const value = el.type === 'checkbox' ? (el.checked ? '1' : '0') : (_trim ? el.value.trim() : el.value);
      // Credential fields are write-only. Empty means "preserve existing",
      // never "erase"; explicit clearing uses the backend clear contract.
      if (el.type === 'password' && value === '') return;
      data[el.name] = value;
    });
    try {
      const r = await authFetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      const result = await r.json();
      const status = document.getElementById('settings-status');
      // Backend POST /api/settings returns {applied:[], rejected:[]} — no `ok`
      // key. Success = zero rejected keys.
      const rejected = (result && result.rejected) || [];
      const savedOk = r.ok && rejected.length === 0;
      if (status) {
        status.textContent = savedOk ? 'SAVED' : 'ERROR';
        status.className = savedOk ? 'badge badge--green' : 'badge badge--red';
        setTimeout(() => { if (status) status.textContent = ''; }, 2000);
      }
      if (savedOk) {
        // Credentials changed → invalidate the lazy RENTALS cache and refetch
        // NOW (the tab may already be activated, so the activation hook alone
        // would never re-run and the panel would keep showing 🔑/⚠).
        _rentalsLoaded = false;
        _rentalsData = null;
        loadRentals();
        if (typeof fetchSnapshot === 'function') fetchSnapshot();
        setTimeout(() => closeSettingsModal(), 800);
      }
    } catch (e) {
      const status = document.getElementById('settings-status');
      if (status) { status.textContent = 'NETWORK ERROR'; status.className = 'badge badge--red'; }
    }
  });

  // ═════════════════════════════════════════════════════════════════════
  // Billing / Auth
  // — domínio extraído de `40-app-logic.js` (RFC 478 · PR 8 · Issue 545)
  // ═════════════════════════════════════════════════════════════════════
  // Movimento MECÂNICO: nenhum nome, id de DOM, contrato de fetch ou formato de
  // payload mudou — as 924 linhas abaixo foram recortadas verbatim. Cobre:
  //   · SESSÃO/TENANT (`AUTH_SESSION_KEY`, `authLoadSession`/`authSaveSession`/
  //     `authClearSession`, `authBuildHeaders`, `authFetch`, `authRefresh`,
  //     `authLogin`, `authLogout`, `authUpdateUi`, `authIsExpired`,
  //     `authSessionValid`, `authGetToken`, `initAuth`).
  //   · LICENÇA/PRO (`LICENSE_STORAGE_KEY`, `licenseKey`, `_license`,
  //     `fetchLicenseStatus`, `initLicensing`, `renderLicenseBadge`,
  //     `syncAiPremiumUi`, `redeemLicenseKey`, `handleLicenseRequired`).
  //   · FUNIL + UPGRADE on-chain (`funnelId`, `trackConversionEvent`,
  //     `openUpgradeModal`/`closeUpgradeModal`/`syncUpgradeModal`, `buyUpgrade`/
  //     `buyPro`, `_btcUpgrade`, `_upgradeTab`, `setUpgradeTab`,
  //     `startBtcUpgrade`, `pollBtcStatus`, `startBtcCountdown`, `copyBtcPayload`,
  //     `payBtcWithWebLN`, `applyUpgradeKey`, `renderBtcPending`).
  //   · INDICADOR DE INSTÂNCIA (`instanceClassify`, `initInstanceIndicator`).
  //
  // ⚠ POR QUE ESTE FRAGMENTO VEM **ANTES** DO 40 — ao contrário do 41 e do 42, e
  // como o `39-terminal.js`. A regra da §3.3 é sobre ESTADO lido por chamada
  // de nível de módulo, e o prefixo SÍNCRONO do `boot()` (dentro do 40) lê
  // este domínio diretamente:
  //   · `initLicensing()` → `_license` (`let`), via `renderLicenseBadge()`,
  //     `syncUpgradeModal()`, `syncAiPremiumUi()` e `_initUpgradeBindings()`;
  //   · `initAuth()` → `AUTH_SESSION_KEY` + `authSessionValid`/`authUpdateUi`;
  //   · `initInstanceIndicator()` → estado/DOM do indicador.
  // Com o fragmento DEPOIS do 40, esses `let`/`const` estariam em TDZ nesse
  // instante → `ReferenceError` no boot.
  //
  // Além disso é a ORDEM ORIGINAL: o R1 era o topo do god file (linha 1),
  // ANTES do bloco de terminal (linha 2.540+). Como o `39-terminal.js` já está
  // antes do 40, entrar como `38` restaura a ordem relativa do arquivo original
  // — e o error boundary do 39 volta a cobrir a avaliação deste domínio,
  // exatamente como cobria antes do split.
  //
  // Verificações feitas antes de mover: 1 statement de topo na faixa
  // (`window.openUpgradeModal = openUpgradeModal;`, que só atribui uma
  // referência de função); ZERO declarações/statements em coluna 0; nenhuma
  // linha de nível de módulo daqui lê estado definido mais adiante no IIFE;
  // zero colisão dos 7 nomes de estado com os outros 13 fragmentos; e o único
  // consumo externo do estado (`_license` em `aiCanUseReal()`, aninhada no
  // `_initAiChat` do god file) é caminho de runtime, não de módulo.

  // ── Tenant Auth (Fase 4 · B1-frontend) ─────────────────────────────
  // Stores the JWT session in localStorage and attaches
  // `Authorization: Bearer <token>` to every /api/axe-fleet/* request so
  // the backend's require_tenant() isolates per tenant.
  // Pure helpers below (authBuildHeaders/authIsExpired/authSessionValid) are
  // NOT mirrored: tests/test_app_js_core.js loads them from THIS fragment via
  // loadFragment() (Issue #559), como já faz para o Market (Issue #515), o
  // Block Hunt (Issue #548) e a Wallet (Issue #553). O espelho havia divergido
  // aqui: ele ignorava `licenseKey()`, então o header `X-License-Key` (tier
  // PRO) não era coberto.
  const AUTH_SESSION_KEY = '_cypher65_auth_session';
  let _authSessionGeneration = 0;

  function authLoadSession() {
    try {
      const raw = localStorage.getItem(AUTH_SESSION_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      return (s && s.access_token) ? s : null;
    } catch (e) { return null; }
  }
  function authSaveSession(s) {
    _authSessionGeneration++;
    try { localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(s)); } catch (e) {}
    if (typeof syncOperationalEvidenceSession === 'function') syncOperationalEvidenceSession(s && s.tenant_id, !!(s && s.access_token));
  }
  function authClearSession() {
    _authSessionGeneration++;
    try { localStorage.removeItem(AUTH_SESSION_KEY); } catch (e) {}
    if (typeof syncOperationalEvidenceSession === 'function') syncOperationalEvidenceSession('default', false);
  }

  // R1 (PRO tier): the operator's license key rides along on every API call
  // via X-License-Key (persisted in localStorage by initLicensing). Open
  // mode (no PRO_LICENSE_KEYS on the server) ignores it — this header only
  // matters once the gate is active.
  const LICENSE_STORAGE_KEY = '_cypher65_license';
  function licenseKey() {
    try { return localStorage.getItem(LICENSE_STORAGE_KEY) || ''; } catch (e) { return ''; }
  }
  function authBuildHeaders(token) {
    const h = {};
    const lk = licenseKey();
    if (lk) h['X-License-Key'] = lk;
    if (token) h['Authorization'] = 'Bearer ' + token;
    return h;
  }
  // PRO licensing state (open/free/pro) — populated by initLicensing() on
  // boot and used to render the topbar badge + upgrade CTA on 402s.
  let _license = {
    mode: 'loading', tier: 'free', pro: false, premium: false,
    ai_configured: false, checkout_state: 'loading', payment_state: 'not_started',
  };
  async function fetchLicenseStatus(candidateKey) {
    const headers = {};
    const key = typeof candidateKey === 'string' ? candidateKey : licenseKey();
    if (key) headers['X-License-Key'] = key;
    const r = await fetch('/api/license-status', { headers: headers });
    if (!r.ok) throw new Error('license status unavailable');
    return r.json();
  }
  async function initLicensing() {
    try {
      _license = await fetchLicenseStatus();
    } catch (e) {
      _license = {
        mode: 'error', tier: 'free', pro: false, premium: false,
        checkout_state: 'error', payment_state: 'error', ai_configured: false,
      };
    } finally {
      renderLicenseBadge();
      syncUpgradeModal();
      syncAiPremiumUi();
      _initUpgradeBindings();
    }
  }
  function renderLicenseBadge() {
    const badge = dom.topbarProBadge;
    if (!badge) return;
    if (_license.mode === 'open' || _license.premium || _license.pro) {
      // Open mode (everything free), PREMIUM, or PRO — quiet tier tag.
      // O selo PREMIUM aparece SÓ em licensed mode + chave premium (open mode
      // mostra PRO como antes — o operador self-host não vê tier pago).
      const premiumTag = _license.mode === 'licensed' && _license.premium;
      badge.hidden = false;
      badge.textContent = _license.mode === 'open' ? 'BETA' : (premiumTag ? 'PREMIUM' : (_license.pro ? 'PRO' : 'FREE'));
      badge.classList.toggle('is-pro', !!(_license.premium || _license.pro));
      badge.title = premiumTag
        ? 'PREMIUM license active — AI Operator real liberado'
        : (_license.mode === 'open' ? 'Beta/trial access active — checkout is not required' : (_license.pro ? 'PRO license active' : 'Free tier'));
      badge.onclick = null;  // clear any leftover upgrade-CTA handler (audit)
      syncUpgradeModal();
      syncAiPremiumUi();
      return;
    }
    // Licensed mode + free tier → gate is live; badge is the upgrade CTA.
    badge.hidden = false;
    badge.textContent = 'UPGRADE';
    badge.classList.toggle('is-pro', false);
    const stateTitles = {
      revoked: 'License revoked — open for details',
      expired: 'License expired — open for details',
      invalid: 'Stored license is invalid — open for details',
    };
    badge.title = stateTitles[_license.license_state] || 'PRO features locked — open access options';
    badge.onclick = openUpgradeModal;
    syncUpgradeModal();
    syncAiPremiumUi();
  }
  // AI Operator premium CTA (panel header) — shown only in licensed mode
  // WITHOUT a premium key; clicking opens the payload-driven upgrade modal.
  function syncAiPremiumUi() {
    const cta = document.getElementById('ai-premium-cta');
    if (!cta) return;
    const locked = _license.mode === 'licensed' && !_license.premium;
    cta.hidden = !locked;
    if (locked) {
      cta.innerHTML = _ic('robot', 12, true) + (_license.pro ? 'AI PREMIUM' : 'AI = PREMIUM');
      cta.onclick = openUpgradeModal;
    } else {
      cta.onclick = null;
    }
  }
  // R1 revenue: upgrade modal — buy via Lemon Squeezy checkout or redeem a key.
  // CFO: firing the funnel events is best-effort and silent — telemetry must
  // never delay or break the UI (no await on the happy path).
  function funnelId() {
    // Issue #155: anonymous browser session id for funnel attribution.
    // PII-free random token generated once and kept in localStorage — it lets
    // paywall/modal/checkout/paid form a per-user path server-side without
    // storing any personal data (never sent as email, only echoed into the
    // Lemon Squeezy checkout `custom` field and back via the webhook).
    try {
      let id = localStorage.getItem('c65_funnel_id');
      if (!id) {
        id = 'f_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem('c65_funnel_id', id);
      }
      return id;
    } catch (e) { return ''; }
  }
  function trackConversionEvent(event, meta) {
    try {
      const m = meta || {};
      if (!m.funnel_id) m.funnel_id = funnelId();
      fetch('/api/conversion/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: event, meta: m }),
      }).catch(function () { /* fire-and-forget */ });
    } catch (e) { /* never break the UI for telemetry */ }
  }
  function openUpgradeModal() {
    const m = document.getElementById('upgrade-modal');
    openModalAnimated(m);
    // Fresh invoice every open — never resume a stale pending payment.
    resetBtcUpgradePane();
    const status = document.getElementById('upgrade-status');
    if (status) { status.textContent = ''; status.className = 'modal__status'; }
    syncUpgradeModal();
    const up = _license.upgrade || {};
    trackConversionEvent('modal_open', { plan: (up.plan || 'PRO').toLowerCase() });
  }
  // Exposed for e2e + support console (the PRO badge already wires onclick).
  window.openUpgradeModal = openUpgradeModal;
  function closeUpgradeModal() {
    stopBtcTimers();
    closeModalAnimated(document.getElementById('upgrade-modal'));
  }
  // Show the Buy button only when the server has a payment provider configured,
  // and drive its price copy from the server payload (single source of truth).
  function syncUpgradeModal() {
    const buy = document.getElementById('upgrade-buy-btn');
    const pbuy = document.getElementById('upgrade-premium-buy-btn');
    const up = _license.upgrade || {};
    // Server-driven tier target: upgrade.plan === 'PREMIUM' means the user
    // is PRO (not premium) → the modal sells the PREMIUM upsell; else PRO.
    const wantsPremium = up.plan === 'PREMIUM';
    const cardPlans = _license.payment_plans || {};
    const cardLive = !!_license.payments;
    const targetCardLive = wantsPremium ? !!cardPlans.premium : !!cardPlans.pro;
    if (buy) {
      buy.hidden = !cardLive || !cardPlans.pro || wantsPremium;
      buy.textContent = 'Buy PRO — $' + ((up && up.price_usd_month) || 9) + '/mo';
    }
    if (pbuy) {
      pbuy.hidden = !cardLive || !cardPlans.premium || !wantsPremium;
      pbuy.textContent = 'Buy PREMIUM — $' + ((up && up.price_usd_month) || 29) + '/mo';
    }
    // Issue 249: payment tabs — Bitcoin is the DEFAULT when a BTC provider is
    // live (BTCPay or WebLN fallback); Card is the discreet fallback.
    const btcLive = btcProviderLive();
    const checkoutLive = btcLive || targetCardLive;
    const tabs = document.getElementById('upgrade-tabs');
    const tabBtc = document.getElementById('upgrade-tab-btc');
    const tabCard = document.getElementById('upgrade-tab-card');
    const loading = document.getElementById('upgrade-loading');
    const unavailable = document.getElementById('upgrade-unavailable');
    const statusLoading = _license.checkout_state === 'loading';
    const statusError = _license.checkout_state === 'error';
    if (loading) {
      loading.hidden = !(statusLoading || statusError);
      loading.classList.toggle('upgrade-availability--error', statusError);
      if (statusError) loading.textContent = 'Não foi possível verificar o checkout. Nenhuma compra foi habilitada.';
    }
    if (unavailable) unavailable.hidden = statusLoading || statusError || checkoutLive;
    if (tabs) tabs.hidden = !checkoutLive;
    if (tabBtc) tabBtc.hidden = !btcLive;
    if (tabCard) tabCard.hidden = !targetCardLive;
    // Default tab is only locked when the tabs are actually visible — a boot
    // in open mode (no provider) must never pin 'card' before the real
    // license-status arrives (Issue 249 default: Bitcoin).
    if (checkoutLive) {
      if (!_upgradeTabSet) setUpgradeTab(btcLive ? 'btc' : 'card');
      else if (_upgradeTab === 'btc' && !btcLive) setUpgradeTab('card');
      else if (_upgradeTab === 'card' && !targetCardLive) setUpgradeTab('btc');
    } else {
      const paneBtc = document.getElementById('upgrade-pane-btc');
      const paneCard = document.getElementById('upgrade-pane-card');
      if (paneBtc) paneBtc.hidden = true;
      if (paneCard) paneCard.hidden = true;
      _upgradeTabSet = false;
    }
    const title = document.getElementById('upgrade-modal-title');
    if (title) title.textContent = wantsPremium ? '🤖 CYPHER65 PREMIUM' : '⚡ CYPHER65 PRO';
    const copy = document.getElementById('upgrade-modal-copy');
    if (copy) {
      copy.innerHTML = wantsPremium
        ? 'Unlock the <strong>real AI Operator</strong> (LLM — fleet, pool, probability &amp; market answers) on top of every PRO feature.'
        : 'Unlock <strong>Monte Carlo scenarios</strong>, <strong>best-share ratio history</strong>, <strong>30d history</strong> &amp; <strong>webhooks</strong>. Models are not predictions.';
    }
    // BTC start pane: server-driven price (single source of truth) + tier.
    const btcPrice = document.getElementById('upgrade-btc-price');
    if (btcPrice) {
      const usd = (up && up.price_usd_month) || (wantsPremium ? 29 : 9);
      btcPrice.textContent = (wantsPremium ? 'PREMIUM' : 'PRO') + ' — $' + usd + '/mo via Bitcoin';
    }
    const btcStart = document.getElementById('upgrade-btc-start-btn');
    if (btcStart) {
      btcStart.dataset.plan = wantsPremium ? 'premium' : 'pro';
      btcStart.hidden = !btcLive;
    }
    const stateStatus = document.getElementById('upgrade-status');
    if (stateStatus && !stateStatus.textContent) {
      const stateMessages = {
        revoked: 'A licença salva foi revogada. Ative outra chave válida.',
        expired: 'A licença salva expirou. Ative outra chave válida.',
        invalid: 'A licença salva é inválida. Nenhum recurso pago foi liberado.',
      };
      if (stateMessages[_license.license_state]) {
        stateStatus.textContent = stateMessages[_license.license_state];
        stateStatus.className = 'modal__status modal__status--error';
      }
    }
  }
  async function buyUpgrade(plan) {
    const tier = plan === 'premium' ? 'premium' : 'pro';
    const btn = document.getElementById(tier === 'premium' ? 'upgrade-premium-buy-btn' : 'upgrade-buy-btn');
    const status = document.getElementById('upgrade-status');
    setBtnLoading(btn, true);
    if (status) { status.textContent = 'Preparando checkout seguro…'; status.className = 'modal__status'; }
    trackConversionEvent('checkout_start', { plan: tier });
    try {
      const r = await fetch('/api/upgrade/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: tier, funnel_id: funnelId() }),
      });
      let data = {};
      try { data = await r.json(); } catch (e) {}
      if (r.ok && data.checkout_url) {
        window.open(data.checkout_url, '_blank', 'noopener');
        if (status) status.textContent = 'Checkout aberto. O pagamento está pendente até a confirmação do provedor.';
      } else {
        if (status) { status.textContent = (data && data.error) || 'Checkout indisponível'; status.className = 'modal__status modal__status--error'; }
        logMessage(tier.toUpperCase(), (data && data.error) || 'Checkout unavailable', 'WARN');
      }
    } catch (e) {
      if (status) { status.textContent = 'Checkout indisponível. Nenhuma cobrança foi iniciada.'; status.className = 'modal__status modal__status--error'; }
      logMessage(tier.toUpperCase(), 'Checkout unavailable', 'WARN');
    } finally {
      setBtnLoading(btn, false);
    }
  }
  // Legacy name kept for e2e / support console compatibility.
  async function buyPro() { return buyUpgrade('pro'); }
  // Wire the modal CTA buttons once (tabs / Buy PRO / Buy PREMIUM / BTC / key).
  let _upgradeBound = false;
  function _initUpgradeBindings() {
    if (_upgradeBound) return;
    _upgradeBound = true;
    const buy = document.getElementById('upgrade-buy-btn');
    const pbuy = document.getElementById('upgrade-premium-buy-btn');
    const redeem = document.getElementById('upgrade-redeem-btn');
    if (buy) buy.addEventListener('click', function () { buyUpgrade('pro'); });
    if (pbuy) pbuy.addEventListener('click', function () { buyUpgrade('premium'); });
    if (redeem) redeem.addEventListener('click', redeemLicenseKey);
    // Issue 249: Bitcoin tab wiring.
    const tabBtc = document.getElementById('upgrade-tab-btc');
    const tabCard = document.getElementById('upgrade-tab-card');
    const btcStart = document.getElementById('upgrade-btc-start-btn');
    const btcCopy = document.getElementById('upgrade-btc-copy');
    const btcOpen = document.getElementById('upgrade-btc-open');
    const btcWebln = document.getElementById('upgrade-btc-webln');
    const btcNew = document.getElementById('upgrade-btc-new');
    if (tabBtc) tabBtc.addEventListener('click', function () { setUpgradeTab('btc'); });
    if (tabCard) tabCard.addEventListener('click', function () { setUpgradeTab('card'); });
    if (btcStart) btcStart.addEventListener('click', startBtcUpgrade);
    if (btcCopy) btcCopy.addEventListener('click', copyBtcPayload);
    if (btcOpen) {
      btcOpen.addEventListener('click', function () {
        if (_btcUpgrade.checkoutUrl) window.open(_btcUpgrade.checkoutUrl, '_blank', 'noopener');
      });
    }
    if (btcWebln) btcWebln.addEventListener('click', payBtcWithWebLN);
    if (btcNew) btcNew.addEventListener('click', function () { resetBtcUpgradePane(); });
    // Late-injected WebLN extension (webln:ready) → reveal the pay CTA.
    document.addEventListener('webln:ready', function () {
      const wl = document.getElementById('upgrade-btc-webln');
      if (wl && _btcUpgrade.started && _btcUpgrade.provider === 'webln') wl.hidden = false;
    });
  }
  async function redeemLicenseKey() {
    const input = document.getElementById('upgrade-key-input');
    const btn = document.getElementById('upgrade-redeem-btn');
    const status = document.getElementById('upgrade-status');
    const key = (input && input.value || '').trim();
    if (!key) return;
    setBtnLoading(btn, true);
    if (status) { status.textContent = 'Validando licença no servidor…'; status.className = 'modal__status'; }
    try {
      const verified = await fetchLicenseStatus(key);
      if (!verified.key_valid) {
        const keyState = verified.submitted_license_state || verified.license_state;
        const messages = {
          revoked: 'Esta licença foi revogada.',
          expired: 'Esta licença expirou.',
          invalid: 'Licença inválida. Nenhuma alteração foi aplicada.',
        };
        if (status) { status.textContent = messages[keyState] || 'Licença não aceita.'; status.className = 'modal__status modal__status--error'; }
        logMessage('LICENSE', messages[keyState] || 'license key rejected', 'WARN');
        return;
      }
      try { localStorage.setItem(LICENSE_STORAGE_KEY, key); } catch (e) {}
      _license = verified;
      renderLicenseBadge();
      syncUpgradeModal();
      syncAiPremiumUi();
      renderCharts();
      trackConversionEvent('key_activated');
      if (status) { status.textContent = verified.license_state === 'trial_active' ? 'Trial ativado.' : 'Licença paga ativada.'; status.className = 'modal__status modal__status--success'; }
      logMessage('LICENSE', 'license key accepted — ' + verified.tier.toUpperCase() + ' unlocked', 'SUCCESS');
      if (input) input.value = '';
    } catch (e) {
      if (status) { status.textContent = 'Não foi possível validar a licença. Tente novamente.'; status.className = 'modal__status modal__status--error'; }
    } finally {
      setBtnLoading(btn, false);
    }
  }

  // ── BTC upgrade (Issue 249): Bitcoin tab — BTCPay invoice or WebLN BOLT-11 ──
  // The checkout payload is the single source of truth for amount/provider;
  // the BTC tab only ever renders what the backend returned (the BTCPay
  // hosted checkout renders its OWN per-invoice QR — the fixed
  // PAYMENT_BTC_ADDRESS never settles a BTCPay invoice, so we never show it
  // as a payment target here).
  const _btcUpgrade = {
    plan: 'pro', started: false, provider: '', // 'btcpay' | 'webln'
    invoiceId: '', statusToken: '', checkoutUrl: '', bolt11: '', paymentHash: '',
    amountSat: 0, expiresAt: 0,
    pollTimer: null, countdownTimer: null, statusTries: 0,
  };
  let _upgradeTab = 'btc';
  let _upgradeTabSet = false;

  function btcProviderLive() { return !!(_license.btcpay || _license.webln); }

  function weblnPresentSync() {
    return !!(window.webln && typeof window.webln.sendPayment === 'function');
  }

  function stopBtcTimers() {
    if (_btcUpgrade.pollTimer) { clearInterval(_btcUpgrade.pollTimer); _btcUpgrade.pollTimer = null; }
    if (_btcUpgrade.countdownTimer) { clearInterval(_btcUpgrade.countdownTimer); _btcUpgrade.countdownTimer = null; }
  }

  function setUpgradeTab(tab) {
    _upgradeTab = tab === 'card' ? 'card' : 'btc';
    _upgradeTabSet = true;
    const isBtc = _upgradeTab === 'btc';
    const tabBtc = document.getElementById('upgrade-tab-btc');
    const tabCard = document.getElementById('upgrade-tab-card');
    const paneBtc = document.getElementById('upgrade-pane-btc');
    const paneCard = document.getElementById('upgrade-pane-card');
    if (tabBtc) { tabBtc.classList.toggle('is-active', isBtc); tabBtc.setAttribute('aria-selected', isBtc ? 'true' : 'false'); }
    if (tabCard) { tabCard.classList.toggle('is-active', !isBtc); tabCard.setAttribute('aria-selected', isBtc ? 'false' : 'true'); }
    if (paneBtc) paneBtc.hidden = !isBtc;
    if (paneCard) paneCard.hidden = isBtc;
  }

  // Reset the BTC pane to the "start" step (fresh invoice). Keeps the
  // pending/paid step untouched unless explicitly requested.
  function resetBtcUpgradePane() {
    stopBtcTimers();
    _btcUpgrade.started = false;
    _btcUpgrade.invoiceId = ''; _btcUpgrade.statusToken = ''; _btcUpgrade.checkoutUrl = '';
    _btcUpgrade.bolt11 = ''; _btcUpgrade.paymentHash = '';
    _btcUpgrade.amountSat = 0; _btcUpgrade.expiresAt = 0; _btcUpgrade.statusTries = 0;
    const startEl = document.getElementById('upgrade-btc-start');
    const pendingEl = document.getElementById('upgrade-btc-pending');
    const paidEl = document.getElementById('upgrade-btc-paid');
    if (startEl) startEl.hidden = false;
    if (pendingEl) pendingEl.hidden = true;
    if (paidEl) paidEl.hidden = true;
    const qr = document.getElementById('upgrade-btc-qr'); if (qr) qr.innerHTML = '';
    const amt = document.getElementById('upgrade-btc-amount'); if (amt) amt.textContent = '—';
    const cd = document.getElementById('upgrade-btc-countdown'); if (cd) cd.textContent = '—';
    const st = document.getElementById('upgrade-btc-status'); if (st) { st.textContent = '—'; st.className = 'upgrade-btc__status'; }
    const wl = document.getElementById('upgrade-btc-webln'); if (wl) wl.hidden = true;
    const op = document.getElementById('upgrade-btc-open'); if (op) op.hidden = true;
    const keyEl = document.getElementById('upgrade-btc-paid-key'); if (keyEl) keyEl.textContent = '';
  }

  function showBtcStatus(msg, kind) {
    const el = document.getElementById('upgrade-btc-status');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'upgrade-btc__status' + (kind ? ' upgrade-btc__status--' + kind : '');
  }

  async function startBtcUpgrade() {
    const btn = document.getElementById('upgrade-btc-start-btn');
    const modalStatus = document.getElementById('upgrade-status');
    const plan = (btn && btn.dataset && btn.dataset.plan) || 'pro';
    setBtnLoading(btn, true);
    if (modalStatus) { modalStatus.textContent = 'Criando invoice segura…'; modalStatus.className = 'modal__status'; }
    trackConversionEvent('checkout_start', { plan: plan, method: 'btc' });
    try {
      const r = await fetch('/api/upgrade/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: plan, method: 'btc', funnel_id: funnelId() }),
      });
      let data = {};
      try { data = await r.json(); } catch (e) {}
      if (!r.ok || !data.ok) {
        showBtcStatus((data && data.error) || 'Checkout unavailable', 'error');
        if (modalStatus) { modalStatus.textContent = (data && data.error) || 'Checkout indisponível. Nenhuma cobrança foi iniciada.'; modalStatus.className = 'modal__status modal__status--error'; }
        return;
      }
      _btcUpgrade.started = true;
      _btcUpgrade.plan = plan;
      _btcUpgrade.provider = data.provider || (data.method === 'lightning' ? 'webln' : 'btcpay');
      _btcUpgrade.amountSat = Number(data.amount_sat) || 0;
      if (_btcUpgrade.provider === 'webln') {
        _btcUpgrade.bolt11 = data.bolt11 || '';
        _btcUpgrade.paymentHash = data.payment_hash || '';
      } else {
        _btcUpgrade.invoiceId = data.invoice_id || '';
        _btcUpgrade.statusToken = data.status_token || '';
        _btcUpgrade.checkoutUrl = data.checkout_url || '';
        _btcUpgrade.expiresAt = Date.now() + (Number(data.expires_in_min) || 15) * 60000;
      }
      renderBtcPending();
      if (modalStatus) modalStatus.textContent = '';
    } catch (e) {
      showBtcStatus('Checkout unavailable', 'error');
      if (modalStatus) { modalStatus.textContent = 'Checkout indisponível. Nenhuma cobrança foi iniciada.'; modalStatus.className = 'modal__status modal__status--error'; }
    } finally {
      setBtnLoading(btn, false);
    }
  }

  function renderBtcPending() {
    const startEl = document.getElementById('upgrade-btc-start');
    const pendingEl = document.getElementById('upgrade-btc-pending');
    const paidEl = document.getElementById('upgrade-btc-paid');
    if (startEl) startEl.hidden = true;
    if (paidEl) paidEl.hidden = true;
    if (pendingEl) pendingEl.hidden = false;
    const isWebln = _btcUpgrade.provider === 'webln';
    // Amount: exact sats from the checkout payload + USD reference.
    const amt = document.getElementById('upgrade-btc-amount');
    if (amt) {
      const up = _license.upgrade || {};
      const usd = (up && up.price_usd_month) || (_btcUpgrade.plan === 'premium' ? 29 : 9);
      amt.textContent = fmtSats(_btcUpgrade.amountSat) + ' · ≈ $' + usd + '/mo';
    }
    // QR: BOLT-11 (WebLN fallback — real payment QR) or the hosted BTCPay
    // checkout URL (scan opens the page that renders the per-invoice BIP-21).
    const qrBox = document.getElementById('upgrade-btc-qr');
    if (qrBox) {
      try {
        const payload = isWebln ? _btcUpgrade.bolt11 : _btcUpgrade.checkoutUrl;
        if (payload) {
          const qr = qrEncode(payload, 'M');
          qrBox.innerHTML = qrSvg(qr.modules);
          qrBox.setAttribute('aria-label', isWebln ? 'QR code do invoice Lightning (BOLT-11)' : 'QR code do checkout Bitcoin');
          qrBox.title = payload;
        }
      } catch (e) {
        qrBox.innerHTML = '<div class="upgrade-btc__qr-error">QR unavailable</div>';
      }
    }
    const copy = document.getElementById('upgrade-btc-copy');
    if (copy) copy.textContent = isWebln ? '⧉ COPIAR INVOICE' : '⧉ COPIAR LINK';
    const open = document.getElementById('upgrade-btc-open');
    if (open) open.hidden = isWebln;
    const wl = document.getElementById('upgrade-btc-webln');
    // CTA only when a WebLN provider is actually present (Issue 249: no
    // webln → CTA disappears, never errors). Late-injected extensions re-show
    // it via the 'webln:ready' listener wired in _initUpgradeBindings.
    if (wl) wl.hidden = !isWebln || !weblnPresentSync();
    if (isWebln) {
      showBtcStatus('Abra o invoice na sua wallet ou pague com Lightning', 'info');
    } else {
      const cd = document.getElementById('upgrade-btc-countdown');
      if (cd) cd.textContent = countdownLabel(_btcUpgrade.expiresAt - Date.now());
      startBtcPoll();
      startBtcCountdown();
      pollBtcStatus();
    }
  }

  function startBtcPoll() {
    stopBtcPoll();
    _btcUpgrade.pollTimer = setInterval(pollBtcStatus, 5000);
  }
  function stopBtcPoll() {
    if (_btcUpgrade.pollTimer) { clearInterval(_btcUpgrade.pollTimer); _btcUpgrade.pollTimer = null; }
  }
  async function pollBtcStatus() {
    if (!_btcUpgrade.started || _btcUpgrade.provider !== 'btcpay' || !_btcUpgrade.invoiceId) return;
    if (Date.now() > _btcUpgrade.expiresAt) {
      showBtcStatus('Invoice expirada — gere uma nova.', 'error');
      stopBtcPoll(); stopBtcCountdown();
      return;
    }
    try {
      const statusUrl = '/api/upgrade/status/' + encodeURIComponent(_btcUpgrade.invoiceId);
      const r = await fetch(statusUrl, {
        headers: { 'X-Checkout-Token': _btcUpgrade.statusToken }
      });
      const d = await r.json().catch(function () { return {}; });
      if (!r.ok) {
        _btcUpgrade.statusTries++;
        if (_btcUpgrade.statusTries >= 6) {
          showBtcStatus('Não foi possível consultar o status — tente novamente.', 'error');
          stopBtcPoll();
        }
        return;
      }
      _btcUpgrade.statusTries = 0;
      const st = String(d.status || '').toLowerCase();
      const paymentState = String(d.payment_state || '').toLowerCase();
      if (paymentState === 'confirmed' || st === 'settled') {
        // Webhook may still be in flight — keep polling until the key lands.
        if (d.license_key) applyUpgradeKey(d.license_key);
        else showBtcStatus('Pagamento confirmado — ativando PRO...', 'pending');
        return;
      }
      if (paymentState === 'expired' || paymentState === 'invalid' || st === 'expired' || st === 'invalid') {
        showBtcStatus('Invoice expirada/inválida — gere uma nova.', 'error');
        stopBtcPoll(); stopBtcCountdown();
        return;
      }
      showBtcStatus(
        st === 'processing' ? 'Pagamento recebido — aguardando confirmação...' : 'Aguardando pagamento...',
        st === 'processing' ? 'pending' : 'info'
      );
    } catch (e) { /* keep polling silently */ }
  }

  function startBtcCountdown() {
    stopBtcCountdown();
    const el = document.getElementById('upgrade-btc-countdown');
    if (!el) return;
    const tick = function () {
      const left = _btcUpgrade.expiresAt - Date.now();
      el.textContent = countdownLabel(left);
      if (left <= 0) {
        stopBtcCountdown();
        showBtcStatus('Invoice expirada — gere uma nova.', 'error');
        stopBtcPoll();
      }
    };
    tick();
    _btcUpgrade.countdownTimer = setInterval(tick, 1000);
  }
  function stopBtcCountdown() {
    if (_btcUpgrade.countdownTimer) { clearInterval(_btcUpgrade.countdownTimer); _btcUpgrade.countdownTimer = null; }
  }

  function copyBtcPayload() {
    const payload = _btcUpgrade.provider === 'webln' ? _btcUpgrade.bolt11 : _btcUpgrade.checkoutUrl;
    if (!payload) return;
    const btn = document.getElementById('upgrade-btc-copy');
    const done = function () {
      if (!btn) return;
      const orig = btn.textContent;
      btn.textContent = '✓ copiado';
      setTimeout(function () { btn.textContent = orig; }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(payload).then(done).catch(done);
    } else {
      // Legacy fallback: hidden textarea + execCommand.
      const ta = document.createElement('textarea');
      ta.value = payload;
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      done();
    }
  }

  async function payBtcWithWebLN() {
    if (!_btcUpgrade.bolt11) return;
    showBtcStatus('Conectando wallet Lightning...', 'pending');
    try {
      const provider = await detectWebLN(5000);
      if (!provider) {
        showBtcStatus('Nenhuma wallet WebLN detectada. Instale Alby ou Joule.', 'error');
        return;
      }
      await provider.enable();
      showBtcStatus('Enviando pagamento...', 'pending');
      const result = await provider.sendPayment(_btcUpgrade.bolt11);
      const preimage = (result && result.preimage) ? String(result.preimage) : '';
      // Record on the donations ledger (existing pattern, dedup by preimage)
      // so the operator sees the payment in Recent Donations + Alerts.
      if (preimage) {
        try {
          authFetch('/api/donations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ method: 'lightning', preimage: preimage, amount_sat: _btcUpgrade.amountSat, source: 'webln' }),
          }).catch(function () {});
        } catch (e) { /* non-fatal */ }
      }
      if (!preimage) {
        showBtcStatus('Pagamento enviado — aguardando confirmação.', 'info');
        return;
      }
      showBtcStatus('Pagamento confirmado — ativando PRO...', 'pending');
      // Server-side activation: sha256(preimage) == payment_hash proof.
      try {
        const r = await fetch('/api/upgrade/webln/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ payment_hash: _btcUpgrade.paymentHash, preimage: preimage }),
        });
        const d = await r.json().catch(function () { return {}; });
        if (r.ok && d.license_key) {
          applyUpgradeKey(d.license_key);
        } else {
          showBtcStatus('Pagamento registrado — se a key não ativar, use ACTIVATE KEY na aba Card.', 'info');
        }
      } catch (e) {
        showBtcStatus('Pagamento enviado — aguardando confirmação.', 'info');
      }
    } catch (e) {
      const denied = e && e.message && e.message.indexOf('denied') !== -1;
      showBtcStatus((denied ? 'Pagamento negado: ' : 'Pagamento falhou: ') + ((e && e.message) || 'erro'), 'error');
    }
  }

  async function applyUpgradeKey(key) {
    if (!key) return;
    let verified;
    try {
      verified = await fetchLicenseStatus(key);
    } catch (e) {
      showBtcStatus('Pagamento confirmado, mas a licença ainda não pôde ser validada.', 'error');
      return;
    }
    if (!verified.key_valid || verified.license_state !== 'paid_active') {
      showBtcStatus('Pagamento confirmado, mas a licença retornada é inválida.', 'error');
      return;
    }
    try { localStorage.setItem(LICENSE_STORAGE_KEY, key); } catch (e) {}
    _license = verified;
    stopBtcPoll(); stopBtcCountdown();
    const pendingEl = document.getElementById('upgrade-btc-pending');
    const paidEl = document.getElementById('upgrade-btc-paid');
    const keyEl = document.getElementById('upgrade-btc-paid-key');
    if (pendingEl) pendingEl.hidden = true;
    if (paidEl) paidEl.hidden = false;
    if (keyEl) keyEl.textContent = key;
    showBtcStatus('PRO ativado — key aplicada', 'success');
    trackConversionEvent('key_activated');
    renderLicenseBadge();
    syncUpgradeModal();
    syncAiPremiumUi();
    renderCharts();
    logMessage('PRO', 'BTC payment confirmed — PRO unlocked', 'SUCCESS');
  }

  // Shared handler for 402 (PRO required) responses: surface the upgrade CTA.
  async function handleLicenseRequired(res) {
    let data = {};
    try { data = await res.json(); } catch (e) {}
    renderLicenseBadge();
    logMessage('PRO', (data && data.error) || 'PRO feature locked — license key required', 'WARN');
  }
  function authIsExpired(expiresAt, now) {
    if (!expiresAt) return true;
    now = now || Math.floor(Date.now() / 1000);
    return now >= (Number(expiresAt) - 30); // 30s safety margin
  }
  function authSessionValid(session, now) {
    if (!session || !session.access_token) return false;
    return !authIsExpired(session.expires_at, now);
  }

  function authGetToken() {
    const s = authLoadSession();
    return (s && authSessionValid(s)) ? s.access_token : null;
  }

  // Fetch wrapper: attach Bearer header; on 401 try a refresh once, retry.
  // IMPORTANT: /api/axe-fleet/* routes use @require_tenant (not @require_auth),
  // so an invalid/expired token NEVER returns 401 — the server silently falls
  // back to tenant 'default'. We therefore refresh PROACTIVELY whenever the
  // stored token is near/past expiry (authIsExpired already applies a 30s
  // safety margin), so the isolated tenant is never dropped at the refresh
  // boundary. The 401-retry below is a belt-and-suspenders for routes that
  // DO hard-require auth.
  function authSameSession(before, after) {
    if (!before || !after) return !before && !after;
    return (before.tenant_id || 'default') === (after.tenant_id || 'default') &&
      (before.refresh_token ? before.refresh_token === after.refresh_token : before.access_token === after.access_token);
  }

  async function authFetch(url, opts) {
    opts = opts || {};
    const session = authLoadSession();
    if (session && session.refresh_token && authIsExpired(session.expires_at)) {
      await authRefresh();
    }
    if (!authSameSession(session, authLoadSession())) throw new Error('Session changed during request');
    const token = authGetToken();
    const headers = Object.assign({}, opts.headers || {}, authBuildHeaders(token));
    let res = await fetch(url, Object.assign({}, opts, { headers }));
    if (!authSameSession(session, authLoadSession())) throw new Error('Session changed during request');
    if (res.status === 401 && token) {
      const refreshed = await authRefresh();
      if (!authSameSession(session, authLoadSession())) throw new Error('Session changed during request');
      if (refreshed) {
        const headers2 = Object.assign({}, opts.headers || {}, authBuildHeaders(authGetToken()));
        res = await fetch(url, Object.assign({}, opts, { headers: headers2 }));
      }
    }
    if (!authSameSession(session, authLoadSession())) throw new Error('Session changed during request');
    return res;
  }

  async function authRefresh() {
    const s = authLoadSession();
    if (!s || !s.refresh_token) return false;
    const generation = _authSessionGeneration;
    try {
      const r = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: s.refresh_token }),
      });
      if (!r.ok) return false;
      const data = await r.json();
      if (generation !== _authSessionGeneration || !authSameSession(s, authLoadSession()) || !data.access_token) return false;
      authSaveSession({
        access_token: data.access_token,
        refresh_token: s.refresh_token,
        expires_at: data.expires_at,
        tenant_id: data.tenant_id || s.tenant_id || 'default',
      });
      return true;
    } catch (e) { return false; }
  }

  async function authLogin(apiKey) {
    if (!apiKey) return { ok: false, error: 'API key is required' };
    const generation = ++_authSessionGeneration;
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: apiKey }),
      });
      const data = await r.json().catch(() => ({}));
      if (generation !== _authSessionGeneration) return { ok: false, error: 'Session changed; retry login' };
      if (!r.ok || !data.access_token) return { ok: false, error: data.error || ('login failed (' + r.status + ')') };
      if (typeof syncOperationalEvidenceSession === 'function') syncOperationalEvidenceSession(data.tenant_id || 'default', true, true);
      authSaveSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: data.expires_at,
        tenant_id: data.tenant_id || 'default',
      });
      authUpdateUi();
      return { ok: true, tenant_id: data.tenant_id || 'default' };
    } catch (e) {
      return { ok: false, error: e.message || 'network error' };
    }
  }

  async function authLogout() {
    const s = authLoadSession();
    authClearSession();
    authUpdateUi();
    if (s && s.access_token) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ access_token: s.access_token }),
        });
      } catch (e) {}
    }
  }

  function authUpdateUi() {
    const s = authLoadSession();
    const connected = authSessionValid(s);
    const tenant = connected ? (s.tenant_id || 'default') : 'default';
    if (typeof syncConsoleHistorySession === 'function') syncConsoleHistorySession(tenant, connected);
    if (typeof syncOperationalEvidenceSession === 'function') syncOperationalEvidenceSession(tenant, connected);
    const toggle = dom.authToggle;
    if (toggle) {
      toggle.innerHTML = _ic('key', 12, true) + escapeHtml(connected ? tenant.toUpperCase() : 'LOGIN');
      toggle.classList.toggle('is-authed', connected);
      toggle.title = connected ? 'Tenant: ' + tenant + ' — click to manage' : 'Tenant Login';
    }
    const badge = dom.axeFleetTenantBadge;
    if (badge) {
      badge.textContent = 'TENANT: ' + tenant;
      badge.classList.toggle('badge--green', connected);
      badge.classList.toggle('badge--mute', !connected);
    }
    const cur = dom.authCurrentTenant;
    if (cur) cur.textContent = connected ? tenant : '—';
    if (dom.authLogoutBtn) dom.authLogoutBtn.style.display = connected ? '' : 'none';
    if (dom.authStatus && !connected) dom.authStatus.textContent = '';
  }

  function initAuth() {
    // boot() starts before the later stateful UI fragments are initialized.
    Promise.resolve().then(authUpdateUi);
    const toggle = dom.authToggle;
    const modal = dom.authModal;
    if (toggle && modal) {
      toggle.addEventListener('click', function() {
        authUpdateUi();
        openModalAnimated(modal);
      });
    }
    const loginBtn = dom.authLoginBtn;
    if (loginBtn) {
      loginBtn.addEventListener('click', async function() {
        const keyInput = dom.authApiKey;
        const statusEl = dom.authStatus;
        const key = keyInput ? keyInput.value.trim() : '';
        if (!key) { if (statusEl) statusEl.textContent = '⚠ API key required'; return; }
        if (statusEl) { statusEl.textContent = 'connecting…'; statusEl.className = 'modal__status'; }
        const res = await authLogin(key);
        if (statusEl) {
          statusEl.textContent = res.ok ? '✓ connected as ' + res.tenant_id : '✗ ' + res.error;
          statusEl.className = res.ok ? 'modal__status modal__status--ok' : 'modal__status modal__status--err';
        }
        if (res.ok) {
          setTimeout(function() {
            closeModalAnimated(modal);
            fetchAxeFleet();
          }, 400);
        }
      });
    }
    if (dom.authLogoutBtn) {
      dom.authLogoutBtn.addEventListener('click', async function() {
        await authLogout();
        closeModalAnimated(modal);
        fetchAxeFleet();
      });
    }
    if (dom.authApiKey && loginBtn) {
      dom.authApiKey.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') loginBtn.click();
      });
    }
  }

  // ── Instance indicator (Issue #198) ─────────────────────────────────
  // Deixa EXPLÍCITO em qual instância/URL o dashboard está. Resolve a
  // confusão real de salvar chaves MRR/Braiins na instância errada (local
  // vs cloud): o pill no topbar mostra o host + color-code por tipo, e o
  // tooltip/clique expõe o origin completo para conferir antes de salvar.
  // Pure classifier — espelhado em tests/test_app_js_core.js.
  function instanceClassify(host) {
    let h = String(host || '').toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
    // Forma IPv6 com brackets "[::1]:8765" → "::1" (porta separada).
    const bracket = h.match(/^\[([^\]]+)\](?::\d+)?$/);
    if (bracket) h = bracket[1];
    // Strip de porta numérica — NUNCA para o loopback IPv6 cru "::1"
    // (o regex :\d+$ casaria o "1" final e destruiria o host).
    const hostOnly = h === '::1' ? '::1' : h.replace(/:\d+$/, '');
    if (!hostOnly) return { kind: 'remote', icon: '⌁' };
    const isLocal =
      hostOnly === 'localhost' || hostOnly === '127.0.0.1' || hostOnly === '0.0.0.0' || hostOnly === '::1' ||
      hostOnly.endsWith('.local') ||
      /^192\.168\./.test(hostOnly) || /^10\./.test(hostOnly) || /^172\.(1[6-9]|2\d|3[01])\./.test(hostOnly);
    const isCloud = /\.onrender\.com$/.test(hostOnly) || /\.render\.com$/.test(hostOnly);
    if (isLocal) return { kind: 'local', icon: '🖥' };
    if (isCloud) return { kind: 'cloud', icon: '☁' };
    return { kind: 'remote', icon: '⌁' };
  }
  function initInstanceIndicator() {
    const el = dom.topbarInstance;
    if (!el) return;
    const origin = window.location.origin || '';
    const host = window.location.host || 'self-hosted';
    const cls = instanceClassify(host);
    const labels = { local: 'LOCAL', cloud: 'CLOUD', remote: 'REMOTE' };
    let display = host;
    if (display.length > 30) display = display.slice(0, 28) + '…';
    el.textContent = cls.icon + ' ' + display;
    el.classList.add('topbar__instance--' + cls.kind);
    el.title = labels[cls.kind] + ' instance · ' + origin +
      '\n(settings/chaves salvam nesta origem — clique para copiar o URL)';
    // A11y: interativo por teclado também (Enter/Space = copiar), como um
    // button de verdade — não só mouse.
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    const copyOrigin = function () {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(origin).then(function () {
            showToast('success', 'Instance URL copiado: ' + origin);
          }).catch(function () { /* clipboard denied */ });
        } else {
          showToast('success', origin);
        }
      } catch (e) { /* never break the topbar for a copy */ }
    };
    el.onclick = copyOrigin;
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); copyOrigin(); }
    });
  }
  // ══════════════════════════════════════════════════════════════════════
  // Terminal / SSE — domínio extraído de `40-app-logic.js`
  // ══════════════════════════════════════════════════════════════════════
  // RFC 478 (Issue 529). Movimento MECÂNICO: nenhum nome, id de DOM, contrato
  // de fetch ou formato de payload mudou — as 752 linhas abaixo foram
  // recortadas verbatim. Cobre os três painéis: o terminal de eventos do LIVE
  // MINING (`_lm*`, `_initLmEventLogControls`), o log/timeline de eventos com o
  // error boundary global (`logMessage`, `window.onerror`, `renderTerminalEvents`
  // / `renderTimelineFeed` / `renderTimelineStats`) e o TERMINAL SOLO
  // interativo (`_soloTerm*`, `_termBindInput`, `_soloTermInit`, `_liveTermInit`).
  //
  // ⚠ POR QUE ESTE FRAGMENTO VEM ANTES DE `40-app-logic.js` — e não depois,
  // como 45-49. O `boot()` é CHAMADO no topo do IIFE, dentro do próprio
  // `40-app-logic.js` (linha 6388 pré-recorte). O corpo SÍNCRONO do `boot` roda,
  // portanto, durante a avaliação do fragmento 40 — antes de 45-49 existirem. E
  // ele toca este domínio de forma direta:
  //   · `_initLmEventLogControls()`               (boot, síncrono)
  //   · `_liveTermInit()`                         (boot, síncrono)
  //   · `logMessage('SYSTEM', 'WAR ROOM ONLINE')` (boot, síncrono)
  // `_initLmEventLogControls` termina em `_lmRenderStats()`, que lê o `const
  // _lmStats`; e `logMessage` faz `events.push(...)` sobre o `let events`. Se
  // este fragmento fosse posicionado DEPOIS do 40, esse estado estaria em TDZ
  // nesse instante → ReferenceError no boot. ANTES do 40, ele já está
  // inicializado quando o `boot` roda. Verificado: nenhuma linha de nível de
  // módulo aqui lê estado do `40-app-logic.js` (os 3 statements de topo só usam
  // `window`/`document` e declaram handlers que rodam depois).
  //
  // (Não é caso isolado: vale para todo domínio cujo estado seja lido por chamada
  // de nível de módulo do app-logic — ex.: o `renderSupportMethods()` do domínio
  // Wallet/Support, no PR 9 do RFC.)
  //
  // Estado que NÃO veio junto, de propósito:
  //   · `_lastSnapshot` — global compartilhado (poll/SSE escrevem; AXE Fleet e o
  //     próprio snapshot leem); ficou em `40-app-logic.js` até o PR 10
  //     (RFC 478 · Issue 561), quando foi com o resto do domínio de poll para o
  //     `39b-dashboard.js` — que também é avaliado ANTES deste fragmento.
  //   · `_ccLastFleet`/`_ccView`/`_ccHrSeries`/`_ccHrHist`/`_ccShareSeen` —
  //     estado do FLEET COMMAND CENTER (`48-fleet-cc.js`), que morava no meio do
  //     bloco de estado daqui. Ficou em `40-app-logic.js` porque o `boot()` chama
  //     `initFleetCommandCenterControls()` (que lê/escreve `_ccView`) de forma
  //     síncrona ANTES de o fragmento 48 ser avaliado — movê-lo para o 48 seria
  //     um ReferenceError.
  //
  // Statements de execução no topo: 3 — o error boundary global (`window.onerror`,
  // `unhandledrejection`) e o listener de `#clear-logs`. Consequência deliberada
  // de vir antes do 40: o error boundary passa a cobrir TAMBÉM a avaliação do
  // `40-app-logic.js` (no arquivo original ele só passava a existir na linha
  // 2625). É estritamente mais proteção, nunca menos.

  // ── Live Log ──
  let events = []; let renderedEventCount = 0;
  function logMessage(tag, msg, sev) {
    const now = new Date();
    const ts = String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0')+':'+String(now.getSeconds()).padStart(2,'0');
    const cls = `tag-${(sev || 'info').toLowerCase()}`;
    const line = `<div class="terminal__line"><span class="ts">[${ts}]</span><span class="tag ${cls}">${tag}</span>${escapeHtml(msg)}</div>`;
    events.push(line); renderedEventCount++;
    if (dom.terminal) {
      dom.terminal.insertAdjacentHTML('beforeend', line);
      while (renderedEventCount > 100) { const f = dom.terminal.querySelector('.terminal__line'); if (!f) break; f.remove(); renderedEventCount--; }
      dom.terminal.scrollTop = dom.terminal.scrollHeight;
    }
    if (dom.logEventsCount) dom.logEventsCount.textContent = `${renderedEventCount} events`;
  }

  // ── Global error boundary (Fase 1.2 · UI audit) ─────────────────────
  // The dashboard had no global safety net: a render exception or an
  // unhandled promise rejection died silently, leaving a frozen panel with
  // zero signal. These handlers catch both and surface them in the Live Log
  // (tag ERROR) instead of failing silently. Best-effort by design: the
  // handlers are wrapped so a logging failure can never recurse into itself.
  // Throttled so a repeating error (e.g. a broken poll payload) logs once per
  // window instead of spamming 1000 lines/min.
  const _EB_MAX_PER_MIN = 5;
  const _EB_WINDOW_MS = 60000;
  const _ebRecent = {};  // msgKey → { count, firstTs }

  // Pure: converts any thrown value / event into { msg, sev } for the log.
  // Mirrored in tests/test_app_js_core.js (formatClientErrorMirror).
  function formatClientError(err) {
    if (err == null) return { msg: 'unknown error', sev: 'WARN' };
    if (typeof err === 'string') return { msg: err.slice(0, 200), sev: 'WARN' };
    if (err instanceof Error) {
      return { msg: String(err.message || err).slice(0, 200), sev: 'WARN' };
    }
    // ErrorEvent ('error') carries message + filename/lineno; keep the file
    // short (basename:line) so the terminal line stays readable.
    if (typeof err === 'object' && err !== null) {
      if (err.reason != null && err.reason !== err) return formatClientError(err.reason);
      if (err.message) {
        let m = String(err.message);
        if (err.filename) {
          const base = String(err.filename).split('/').pop();
          m += ` (${base}:${err.lineno || '?'})`;
        }
        return { msg: m.slice(0, 200), sev: 'WARN' };
      }
      // Event object with no message/reason (e.g. bare PromiseRejectionEvent)
      // — a clean fallback beats logging "[object X]" garbage.
      return { msg: 'unhandled error (no message)', sev: 'WARN' };
    }
    try { return { msg: String(err).slice(0, 200), sev: 'WARN' }; }
    catch (e) { return { msg: 'unknown error', sev: 'WARN' }; }
  }

  function _ebThrottled(msg) {
    const now = Date.now();
    const key = String(msg).slice(0, 80);
    const hit = _ebRecent[key];
    if (hit && now - hit.firstTs < _EB_WINDOW_MS) {
      if (hit.count >= _EB_MAX_PER_MIN) return false;
      hit.count++;
    } else {
      _ebRecent[key] = { count: 1, firstTs: now };
    }
    // Keep the throttle map bounded on long-running dashboards.
    if (Object.keys(_ebRecent).length > 200) {
      for (const k of Object.keys(_ebRecent)) {
        if (now - _ebRecent[k].firstTs > _EB_WINDOW_MS) delete _ebRecent[k];
      }
    }
    return true;
  }

  function _surfaceClientError(source, err) {
    try {
      const { msg, sev } = formatClientError(err);
      const full = (source ? `[${source}] ` : '') + msg;
      if (_ebThrottled(full)) logMessage('ERROR', full, sev);
    } catch (e) { /* never let the boundary itself throw */ }
  }

  // Register once — errors that occur before this point (very early boot) are
  // not caught, which is acceptable: the boundary covers runtime failures.
  window.addEventListener('error', function (e) {
    // Only surface real JS runtime errors. The 'error' event ALSO fires for
    // resource-load failures (broken <script>/<img>/CSS or cross-origin
    // scripts), where e.target is the failing element and the message is
    // empty/'Script error.' — those aren't exceptions and would spam the
    // Live Log with noise. A real window error has e.target === window.
    if (e && e.target && e.target !== window) return;
    _surfaceClientError('window', e);
  });
  window.addEventListener('unhandledrejection', function (e) {
    _surfaceClientError('promise', e);
  });

  document.getElementById('clear-logs')?.addEventListener('click', () => {
    events.length = 0; renderedEventCount = 0;
    dom.terminal.innerHTML = '<div class="terminal__line ts-mute">cleared</div>';
    dom.logEventsCount.textContent = '0 events';
  });

  // ── Timeline ──
  const TIMELINE_MAX = 80; const timelineIdsRendered = new Set(); let timelineTotalRendered = 0;
  // ── Normalize timeline event: handle both {ts, type, message} and [ts, type, severity, message] formats ──
  function _normalizeTimelineEvent(e) {
    if (Array.isArray(e)) {
      // Format from backend: [ts, event_type, severity, message] or [ts, event_type, message]
      return { id: e[0] + '_' + String(Math.random()).slice(2, 8), ts: e[0], event_type: e[1] || 'EVENT', severity: e[2] || 'INFO', message: e.length > 3 ? e[3] : (e[2] || '') };
    }
    return e; // already an object
  }

  function renderTimelineFeed(list) {
    if (!dom.timelineFeed) return;
    if (!list || !list.length) return;
    // Normalize all events first (handle array format from backend)
    const normalized = list.map(_normalizeTimelineEvent);
    const ordered = normalized.slice().reverse();
    const newOnes = ordered.filter(e => !timelineIdsRendered.has(e.id));
    if (!newOnes.length) return;
    const rows = newOnes.map(ev => {
      const d = new Date((ev.ts || 0) * 1000);
      const ts = String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')+':'+String(d.getSeconds()).padStart(2,'0');
      return `<div class="timeline-row tf-${escapeHtml((ev.severity||'INFO').toLowerCase())}" data-id="${escapeHtml(String(ev.id))}"><span class="tf-time">${ts}</span><span class="tf-type">${escapeHtml(ev.event_type||'EVENT')}</span><span class="tf-msg">${escapeHtml(ev.message||'')}</span></div>`;
    }).join('');
    if (timelineTotalRendered === 0) dom.timelineFeed.innerHTML = '';
    dom.timelineFeed.insertAdjacentHTML('beforeend', rows);
    newOnes.forEach(e => timelineIdsRendered.add(e.id)); timelineTotalRendered += newOnes.length;
    while (timelineTotalRendered > TIMELINE_MAX) { const f = dom.timelineFeed.querySelector('.timeline-row'); if (!f) break; f.remove(); timelineTotalRendered--; }
    dom.timelineFeed.scrollTop = dom.timelineFeed.scrollHeight;
  }

  // ── EVENT STREAM — mirror of timeline_last_n into the terminal panel ──
  function renderTerminalEvents(list) {
    if (!dom.terminalEventsList) return;
    if (!list || !list.length) {
      setHtmlIfChanged(dom.terminalEventsList, '<div class="terminal-empty">awaiting events from pool polling...</div>');
      if (dom.terminalEventCount) dom.terminalEventCount.textContent = '0';
      return;
    }
    const normalized = list.map(_normalizeTimelineEvent);
    const ordered = normalized.slice().reverse();
    const rows = ordered.slice(0, 60).map(ev => {
      const d = new Date((ev.ts || 0) * 1000);
      const ts = String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')+':'+String(d.getSeconds()).padStart(2,'0');
      const sev = (ev.severity || 'INFO').toLowerCase();
      return `<div class="terminal-events-row"><span class="ts">[${ts}]</span><span class="tag tag-${sev}">${escapeHtml(ev.event_type || 'EVENT')}</span>${escapeHtml(ev.message || '')}</div>`;
    }).join('');
    setHtmlIfChanged(dom.terminalEventsList, rows);
    if (dom.terminalEventCount) dom.terminalEventCount.textContent = String(normalized.length);
  }

  // ── SHARE TIMELINE summary cards + badges ──
  // Pure aggregation (mirrored in tests/test_app_js_core.js): counts
  // SHARE_FOUND / BEST_DIFF_BUMP events inside the 1h / 24h windows from a
  // timeline event list. Used as a client-side fallback when the DB-derived
  // aggregates (event_stats.db_*) are absent — e.g. on the very first poll
  // or after a SQLite write failure. Returns numbers; 0 is a real count.
  function computeTimelineStats(list, nowSec) {
    const now = nowSec || Math.floor(Date.now() / 1000);
    const out = { shares1h: 0, shares24h: 0, bumps24h: 0 };
    if (!list || !list.length) return out;
    list.forEach(e => {
      if (!e) return;
      const ev = _normalizeTimelineEvent(e);
      const t = Number(ev.ts);
      if (!t || !isFinite(t)) return;
      const age = now - t;
      if (age < 0) return; // future ts (clock skew) never counts
      if (ev.event_type === 'SHARE_FOUND') {
        if (age <= 3600) out.shares1h++;
        if (age <= 86400) out.shares24h++;
      } else if (ev.event_type === 'BEST_DIFF_BUMP') {
        if (age <= 86400) out.bumps24h++;
      }
    });
    return out;
  }

  // Latest SHARE_FOUND ts from the timeline list (fallback for LAST SHARE
  // when the session-scoped last_submit_ts is 0 — e.g. right after a server
  // restart, where the DB still holds rows but the in-memory tracker is
  // freshly primed). Only events within the last 24h count, so an old share
  // never claims to be "last".
  function lastShareTsFromTimeline(list, nowSec) {
    const now = nowSec || Math.floor(Date.now() / 1000);
    let latest = 0;
    if (!list || !list.length) return 0;
    list.forEach(e => {
      if (!e) return;
      const ev = _normalizeTimelineEvent(e);
      const t = Number(ev.ts);
      if (!t || !isFinite(t)) return;
      if (ev.event_type !== 'SHARE_FOUND') return;
      const age = now - t;
      if (age < 0 || age > 86400) return;
      if (t > latest) latest = t;
    });
    return latest;
  }

  // Renders the 4 summary cards (LAST SHARE / 1H / 24H / BUMPS 24H) and the
  // 3 header badges from snap.event_stats. DB-derived window counts are
  // authoritative; client-side aggregation of the current timeline list is
  // the fallback. A 0 renders as "0" (a real count) — only a missing value
  // renders as the em-dash placeholder.
  function renderTimelineStats(snap) {
    const es = (snap && snap.event_stats) || {};
    const fb = computeTimelineStats(snap && snap.timeline_recent, Math.floor(Date.now() / 1000));
    const shares1h = es.db_shares_last_hour != null ? Number(es.db_shares_last_hour) : fb.shares1h;
    const shares24h = es.db_shares_last_day != null ? Number(es.db_shares_last_day) : fb.shares24h;
    const bumps24h = es.db_best_diffs_last_day != null ? Number(es.db_best_diffs_last_day) : fb.bumps24h;
    if (dom.tStatLastShare) {
      const lastTs = es.last_submit_ts || lastShareTsFromTimeline(snap && snap.timeline_recent, Math.floor(Date.now() / 1000));
      if (lastTs) {
        const d = new Date(Number(lastTs) * 1000);
        dom.tStatLastShare.textContent =
          String(d.getHours()).padStart(2, '0') + ':' +
          String(d.getMinutes()).padStart(2, '0') + ':' +
          String(d.getSeconds()).padStart(2, '0');
      } else {
        dom.tStatLastShare.textContent = '\u2014';
      }
    }
    if (dom.tStat1h) dom.tStat1h.textContent = String(shares1h);
    if (dom.tStat24h) dom.tStat24h.textContent = String(shares24h);
    if (dom.tStatBumps) dom.tStatBumps.textContent = String(bumps24h);
    if (dom.timelineSharesBadge) dom.timelineSharesBadge.textContent = String(es.session_share_count || 0);
    if (dom.timelineBumpsBadge) dom.timelineBumpsBadge.textContent = String(es.session_best_diff_bumps || 0) + ' best';
    if (dom.timelineRateBadge) {
      const rate = Number(es.rolling_shares_per_hour);
      dom.timelineRateBadge.textContent = (es.rolling_shares_per_hour != null && isFinite(rate))
        ? rate.toFixed(1) + '/h'
        : '\u2014/h';
    }
  }

  // ══════════════════════════════════════════════════════════════════════
  // CYPHER // LIVE MINING — Summary, Best Share, Event Log
  // ══════════════════════════════════════════════════════════════════════

  let _lmLoggedActive = false;
  let _lmBestShareEver = 0; let _lmBestShareWorker = ''; let _lmBestShareTime = '';
  // P0-6 audit: professional terminal — bounded ring buffer (never unbounded
  // DOM growth), user scroll lock (never yank the reader back down), pause /
  // filter / live stats. Pure helpers mirrored in tests/test_app_js_core.js.
  let _lmEventCount = 0; const _LM_EVENT_MAX = 200;
  let _lmPaused = false;
  let _lmFilter = 'all';
  let _lmUserScrolled = false;
  const _lmStats = { total: 0, shares: 0, err: 0 };

  // P0-6: event type → badge class (color-coded terminal). Mirrored in tests.
  function lmEventTypeClass(type) {
    const t = String(type || '').toUpperCase();
    if (t === 'SHARE') return 'tag-share';
    if (t === 'BEST') return 'tag-best';
    if (t === 'JOB') return 'tag-job';
    if (t === 'ERR' || t === 'ERROR') return 'tag-error';
    return 'tag-info';
  }
  // P0-6: does an event pass the current filter? Mirrored in tests.
  function lmFilterMatches(filter, type) {
    const f = String(filter || 'all').toLowerCase();
    if (!f || f === 'all') return true;
    const t = String(type || '').toUpperCase();
    if (f === 'err') return t === 'ERR' || t === 'ERROR';
    return t === f.toUpperCase();
  }
  // P0-6: is the user reading history (not pinned to the newest line)?
  // Mirrored in tests.
  function lmUserScrolled(scrollTop, scrollHeight, clientHeight) {
    return scrollHeight - scrollTop - clientHeight > 24;
  }
  function _lmEventLineHtml(type, msg, ts) {
    const cls = lmEventTypeClass(type);
    // The type label is escaped too (defense-in-depth — the classifier maps
    // known types, but an unexpected value must never become raw HTML).
    return `<div class="lm-event-log__line"><span class="ts">[${ts}]</span><span class="${cls}">${escapeHtml(String(type).toUpperCase())}</span> ${escapeHtml(msg)}</div>`;
  }
  function _lmRenderStats() {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
    set('lm-stat-total', _lmStats.total);
    set('lm-stat-shares', _lmStats.shares);
    set('lm-stat-err', _lmStats.err);
  }
  // P0-6: connection status dot — LIVE (green) when the last snapshot is
  // fresh, STALE (amber) when the poll recently failed/aged, DOWN (red)
  // when we're pre-first-poll. Called from the main render path. Uses the
  // server-computed network.stale flag (single source of truth) so client
  // clock skew never mislabels the state.
  function _lmSetConn(snap) {
    const dot = document.getElementById('lm-conn-dot');
    if (!dot) return;
    dot.classList.remove('is-stale', 'is-down');
    const ts = snap && snap.ts;
    if (!ts) {
      dot.classList.add('is-down');
      dot.title = 'waiting for first poll';
    } else if ((snap.network && snap.network.stale === true) ||
               (Math.floor(Date.now() / 1000) - Number(ts) > 150)) {
      dot.classList.add('is-stale');
      dot.title = 'stale — network data aged';
    } else {
      dot.title = 'live';
    }
  }
  function _lmApplyFilter() {
    const term = dom.lmEventLogTerminal;
    if (!term) return;
    const keep = term.querySelectorAll('.lm-event-log__line');
    keep.forEach(el => {
      const typeEl = el.querySelector('.tag-share, .tag-best, .tag-job, .tag-error, .tag-info');
      const type = typeEl ? (typeEl.textContent || '').trim() : '';
      el.style.display = lmFilterMatches(_lmFilter, type) ? '' : 'none';
    });
    _lmSyncScrollLock();
  }
  function _lmSyncScrollLock() {
    const term = dom.lmEventLogTerminal;
    const jump = document.getElementById('lm-event-log-jump');
    if (!term) return;
    _lmUserScrolled = lmUserScrolled(term.scrollTop, term.scrollHeight, term.clientHeight);
    if (jump) jump.hidden = !_lmUserScrolled;
  }
  function _lmJumpToBottom() {
    const term = dom.lmEventLogTerminal;
    if (!term) return;
    _lmUserScrolled = false;
    term.scrollTop = term.scrollHeight;
    const jump = document.getElementById('lm-event-log-jump');
    if (jump) jump.hidden = true;
  }
  function _lmAppendEvent(type, msg) {
    const term = dom.lmEventLogTerminal;
    if (!term) return;
    // Every appended line (events AND the pause-resume marker) counts toward
    // the ring buffer — otherwise the count drifts from the real DOM size.
    _lmEventCount++;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const ms = String(now.getMilliseconds()).padStart(3, '0');
    const ts = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${ms}`;
    term.insertAdjacentHTML('beforeend', _lmEventLineHtml(type, msg, ts));
    while (_lmEventCount > _LM_EVENT_MAX) {
      const f = term.querySelector('.lm-event-log__line');
      if (!f) break;
      f.remove(); _lmEventCount--;
    }
    if (!_lmUserScrolled) term.scrollTop = term.scrollHeight;
    _lmRenderStats();
  }

  function _initLmEventLogControls() {
    const clearBtn = document.getElementById('lm-event-log-clear');
    if (clearBtn) clearBtn.addEventListener('click', () => {
      if (dom.lmEventLogTerminal) dom.lmEventLogTerminal.innerHTML = '<div class="lm-event-log__line ts-mute">> CLEARED</div>';
      _lmEventCount = 1;
      _lmStats.total = 0; _lmStats.shares = 0; _lmStats.err = 0;
      _lmRenderStats();
    });
    const pauseBtn = document.getElementById('lm-event-log-pause');
    if (pauseBtn) pauseBtn.addEventListener('click', () => {
      _lmPaused = !_lmPaused;
      pauseBtn.textContent = _lmPaused ? '▶ resume' : '⏸ pause';
      pauseBtn.classList.toggle('is-active', _lmPaused);
      pauseBtn.title = _lmPaused ? 'Resume the event stream' : 'Pause the event stream';
      if (!_lmPaused) {
        // Unpause marker so the operator knows where the stream restarted.
        _lmAppendEvent('JOB', 'stream resumed');
      }
    });
    const filtersEl = document.getElementById('lm-event-log-filters');
    if (filtersEl) {
      filtersEl.querySelectorAll('.chip--filter').forEach(chip => {
        chip.addEventListener('click', () => {
          filtersEl.querySelectorAll('.chip--filter').forEach(c => c.classList.remove('is-active'));
          chip.classList.add('is-active');
          _lmFilter = chip.getAttribute('data-lm-filter') || 'all';
          _lmApplyFilter();
        });
      });
    }
    const jumpBtn = document.getElementById('lm-event-log-jump');
    if (jumpBtn) jumpBtn.addEventListener('click', _lmJumpToBottom);
    const term = dom.lmEventLogTerminal;
    if (term) {
      term.addEventListener('scroll', _lmSyncScrollLock, { passive: true });
      term.addEventListener('wheel', _lmSyncScrollLock, { passive: true });
    }
    _lmRenderStats();
  }

  // ══════════════════════════════════════════════════════════════════════
  // SOLO MINING TERMINAL — interactive CLI
  // ══════════════════════════════════════════════════════════════════════

  const _soloTerm = {
    output: null, input: null, history: [], historyIdx: -1,
  };

  function _soloTermPrint(text, out) {
    out = out || _soloTerm.output;
    if (!out) return;
    const lines = String(text).split('\n');
    for (const line of lines) {
      const div = document.createElement('div');
      div.className = 'solo-term__line';
      div.textContent = line;
      out.appendChild(div);
    }
    out.scrollTop = out.scrollHeight;
  }

  function _soloTermPrintHTML(html, out) {
    out = out || _soloTerm.output;
    if (!out) return;
    const div = document.createElement('div');
    div.className = 'solo-term__line';
    div.innerHTML = html;
    out.appendChild(div);
    out.scrollTop = out.scrollHeight;
  }

  // Return the latest known snapshot, fetching only if not yet loaded.
  // Reuses the cached snapshot the dashboard already polls, so terminal
  // commands respond instantly instead of blocking on /api/snapshot's
  // external market-offers fetch (E2E terminal tests wait only 1s).
  async function _soloTermCachedSnapshot() {
    if (_lastSnapshot) return _lastSnapshot;
    const r = await (typeof authFetch === 'function' ? authFetch('/api/snapshot') : fetch('/api/snapshot'));
    const snap = await r.json();
    _lastSnapshot = snap;
    return snap;
  }

  // Shared terminal input binder — reuses _soloTermExecute for BOTH the
  // Solo Mining Advisor (#solo-term-input) and the Live Mining terminal
  // (#terminal-input). History navigation + Enter submission in one place.
  function _termBindInput(inputEl, outputEl) {
    if (!inputEl) return;
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const cmd = inputEl.value.trim();
        if (cmd) {
          _soloTerm.history.push(cmd);
          _soloTerm.historyIdx = _soloTerm.history.length;
          _soloTermExecute(cmd, outputEl);
          inputEl.value = '';
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (_soloTerm.historyIdx > 0) {
          _soloTerm.historyIdx--;
          inputEl.value = _soloTerm.history[_soloTerm.historyIdx];
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (_soloTerm.historyIdx < _soloTerm.history.length - 1) {
          _soloTerm.historyIdx++;
          inputEl.value = _soloTerm.history[_soloTerm.historyIdx];
        } else {
          _soloTerm.historyIdx = _soloTerm.history.length;
          inputEl.value = '';
        }
      }
    });
  }

  // Terminal prompt user: the connected wallet address (short form) when
  // available, falling back to a neutral 'miner' for anonymous sessions.
  function _soloTermUser() {
    var addr = window.BTC_ADDRESS || '';
    if (addr) return fmt.shortAddr(addr);
    return 'miner';
  }

  async function _soloTermExecute(cmd, out) {
    if (_soloTerm.loading) return;
    _soloTerm.loading = true;
    out = out || _soloTerm.output;

    // Echo command — prompt shows the connected wallet, never a hardcoded user
    _soloTermPrintHTML('<span class="c-green">' + escapeHtml(_soloTermUser()) + '@cypher</span>:<span class="c-blue">~/solo-mining</span>$ <span class="c-white">' + escapeHtml(cmd) + '</span>', out);

    const parts = cmd.split(/\s+/);
    const verb = (parts[0] || '').toLowerCase();

    if (verb === 'clear' || verb === 'cls') {
      out.innerHTML = '';
      _soloTermPrintHTML('<span class="c-muted">terminal cleared</span>', out);
      _soloTerm.loading = false;
      return;
    }

    if (verb === 'help' || verb === '--help' || verb === '-h') {
      _soloTermPrint('', out);
      _soloTermPrintHTML('<span class="c-amber">Available commands:</span>', out);
      _soloTermPrint('  help ................. Show available commands', out);
      _soloTermPrint('  status ............... Show system status', out);
      _soloTermPrint('  workers .............. Show connected workers and hashrate', out);
      _soloTermPrint('  price ................ Show current BTC price', out);
      _soloTermPrint('  network .............. Show current Bitcoin network data', out);
      _soloTermPrint('', out);
      _soloTermPrint('  calc --hashrate <value> --duration <h> [--difficulty <d>]', out);
      _soloTermPrint('       Calculate solo mining probabilities for a given hashrate', out);
      _soloTermPrint('', out);
      _soloTermPrint('  compare --budget <btc> --duration <h> --braiins <price> --mrr <price>', out);
      _soloTermPrint('          Compare Braiins vs MRR rental options', out);
      _soloTermPrint('', out);
      _soloTermPrint('  clear ................ Clear terminal output', out);
      _soloTerm.loading = false;
      return;
    }

    // ── status: system/worker state from the live snapshot ──
    if (verb === 'status') {
      _soloTermPrintHTML('<span class="c-muted">fetching system status...</span>', out);
      try {
        const snap = await _soloTermCachedSnapshot();
        const w = snap.worker || {};
        const net = snap.network || {};
        const pool = snap.pool || {};
        _soloTermPrint('', out);
        _soloTermPrintHTML('<span class="c-green">[OK] CYPHER65 WAR ROOM — SYSTEM STATUS</span>', out);
        // The war room is ONLINE whenever the snapshot has been fetched.
        _soloTermPrint('  system............ ' + (snap && snap.ts > 0 ? 'ONLINE' : 'OFFLINE'), out);
        _soloTermPrint('  worker............ ' + (w.name || 'N/A'), out);
        _soloTermPrint('  hashrate.......... ' + (w.hashrate ? fmt.hashrate(w.hashrate) : 'N/A'), out);
        _soloTermPrint('  best diff......... ' + (w.bestDifficulty ? fmt.diff(w.bestDifficulty) : 'N/A'), out);
        _soloTermPrint('  network diff...... ' + (net.difficulty ? fmt.diff(net.difficulty) : 'N/A'), out);
        _soloTermPrint('  height............ ' + (net.height ? '#' + net.height : 'N/A'), out);
        _soloTermPrint('  pool hashrate..... ' + (pool.hashrate ? fmt.hashrate(pool.hashrate) : 'N/A'), out);
      } catch (e) {
        _soloTermPrintHTML('<span class="c-red">[ERROR] ' + escapeHtml(e.message) + '</span>', out);
      }
      _soloTerm.loading = false;
      return;
    }

    // ── workers: connected worker list + total hashrate ──
    if (verb === 'workers') {
      _soloTermPrintHTML('<span class="c-muted">fetching workers...</span>', out);
      try {
        const snap = await _soloTermCachedSnapshot();
        const workers = snap.all_workers || [];
        const w = snap.worker || {};
        _soloTermPrint('', out);
        _soloTermPrintHTML('<span class="c-green">[OK] workers: ' + workers.length + ' connected</span>', out);
        workers.slice(0, 10).forEach((wr, i) => {
          const hr = wr.hashrate || wr.hashrate1m || 0;
          _soloTermPrint('  #' + (i+1) + ' ' + (wr.name || wr.worker || 'unknown') + ' .... HR ' + (hr ? fmt.hashrate(hr) : 'N/A'), out);
        });
        if (!workers.length) _soloTermPrint('  (no worker data yet)', out);
        _soloTermPrint('', out);
        _soloTermPrint('  total HR.......... ' + (w.hashrate ? fmt.hashrate(w.hashrate) : 'N/A'), out);
      } catch (e) {
        _soloTermPrintHTML('<span class="c-red">[ERROR] ' + escapeHtml(e.message) + '</span>', out);
      }
      _soloTerm.loading = false;
      return;
    }

    // ── price: current BTC price ──
    if (verb === 'price') {
      _soloTermPrintHTML('<span class="c-muted">fetching BTC price...</span>', out);
      try {
        const snap = await _soloTermCachedSnapshot();
        const btc = snap.btc_price || {};
        _soloTermPrint('', out);
        _soloTermPrintHTML('<span class="c-green">[OK] BTC price</span>', out);
        _soloTermPrint('  BTC/USD........... ' + (btc.usd ? '$' + Number(btc.usd).toLocaleString() : 'N/A'), out);
        _soloTermPrint('  BTC/BRL........... ' + (btc.brl ? 'R$' + Number(btc.brl).toLocaleString() : 'N/A'), out);
      } catch (e) {
        _soloTermPrintHTML('<span class="c-red">[ERROR] ' + escapeHtml(e.message) + '</span>', out);
      }
      _soloTerm.loading = false;
      return;
    }

    if (verb === 'network') {
      _soloTermPrintHTML('<span class="c-muted">fetching network data...</span>', out);
      try {
        const r = await fetch('/api/solo-mining/network');
        const data = await r.json();
        if (data.error) {
          _soloTermPrintHTML('<span class="c-red">[ERROR] ' + escapeHtml(data.error) + '</span>', out);
          _soloTerm.loading = false;
          return;
        }
        _soloTermPrint('', out);
        _soloTermPrintHTML('<span class="c-green">[OK] Network data fetched</span>', out);
        _soloTermPrint('  difficulty........ ' + (data.difficulty ? fmt.diff(data.difficulty) : 'UNAVAILABLE'), out);
        _soloTermPrint('  btc/usd........... ' + (data.btc_price_usd ? '$' + Number(data.btc_price_usd).toLocaleString() : 'UNAVAILABLE'), out);
        _soloTermPrint('  height............ ' + (data.height ? '#' + data.height : 'UNAVAILABLE'), out);
        _soloTermPrint('  source............ ' + (data.source || 'mempool.space'), out);
      } catch (e) {
        _soloTermPrintHTML('<span class="c-red">[ERROR] Failed to fetch network data: ' + escapeHtml(e.message) + '</span>', out);
      }
      _soloTerm.loading = false;
      return;
    }

    if (verb === 'calc') {
      let hashrate = null, duration = null, difficulty = null;
      for (let i = 1; i < parts.length; i++) {
        if (parts[i] === '--hashrate' && parts[i+1]) { hashrate = parts[i+1]; i++; }
        else if (parts[i] === '--duration' && parts[i+1]) { duration = parts[i+1].replace(/[^0-9.]/g, ''); i++; }
        else if (parts[i] === '--difficulty' && parts[i+1]) { difficulty = parts[i+1]; i++; }
      }
      if (!hashrate || !duration) {
        _soloTermPrintHTML('<span class="c-red">[ERROR] Missing required flags. Usage: calc --hashrate <value> --duration <h></span>', out);
        _soloTerm.loading = false;
        return;
      }
      const params = new URLSearchParams({ hashrate: hashrate, duration: duration, user: _soloTermUser() });
      if (difficulty) params.set('difficulty', difficulty);
      _soloTermPrintHTML('<span class="c-muted">running calculations...</span>', out);
      try {
        const r = await fetch('/api/solo-mining/calc?' + params.toString());
        const data = await r.json();
        if (data.error) {
          _soloTermPrintHTML('<span class="c-red">[ERROR] ' + escapeHtml(data.error) + '</span>', out);
          _soloTerm.loading = false;
          return;
        }
        _soloTermPrint('', out);
        const output = data.terminal_output || data.output || '';
        const lines = output.split('\n');
        for (const line of lines) {
          if (line.startsWith('[OK]')) _soloTermPrintHTML('<span class="c-green">' + escapeHtml(line) + '</span>', out);
          else if (line.startsWith('[WARN]')) _soloTermPrintHTML('<span class="c-amber">' + escapeHtml(line) + '</span>', out);
          else if (line.startsWith('[ERROR]')) _soloTermPrintHTML('<span class="c-red">' + escapeHtml(line) + '</span>', out);
          else _soloTermPrint(line, out);
        }
      } catch (e) {
        _soloTermPrintHTML('<span class="c-red">[ERROR] ' + escapeHtml(e.message) + '</span>', out);
      }
      _soloTerm.loading = false;
      return;
    }

    if (verb === 'compare') {
      let budget = null, duration = null, braiins = null, mrr = null, objective = 'EV';
      for (let i = 1; i < parts.length; i++) {
        if (parts[i] === '--budget' && parts[i+1]) { budget = parts[i+1]; i++; }
        else if (parts[i] === '--duration' && parts[i+1]) { duration = parts[i+1].replace(/[^0-9.]/g, ''); i++; }
        else if (parts[i] === '--braiins' && parts[i+1]) { braiins = parts[i+1]; i++; }
        else if (parts[i] === '--mrr' && parts[i+1]) { mrr = parts[i+1]; i++; }
        else if (parts[i] === '--objective' && parts[i+1]) { objective = parts[i+1].toUpperCase(); i++; }
      }
      if (!budget || !duration) {
        _soloTermPrintHTML('<span class="c-red">[ERROR] Missing required flags. Usage: compare --budget <btc> --duration <h> [--braiins <price>] [--mrr <price>]</span>', out);
        _soloTerm.loading = false;
        return;
      }
      const params = new URLSearchParams({ budget: budget, duration: duration, objective, auto_fetch: '1', user: _soloTermUser() });
      if (braiins) params.set('braiins_price', braiins);
      if (mrr) params.set('mrr_price', mrr);
      _soloTermPrintHTML('<span class="c-muted">comparing rental options...</span>', out);
      try {
        const r = await fetch('/api/solo-mining/compare?' + params.toString());
        const data = await r.json();
        if (data.error) {
          _soloTermPrintHTML('<span class="c-red">[ERROR] ' + escapeHtml(data.error) + '</span>', out);
          _soloTerm.loading = false;
          return;
        }
        _soloTermPrint('', out);
        const output = data.terminal_output || data.output || '';
        const lines = output.split('\n');
        for (const line of lines) {
          if (line.startsWith('[OK]')) _soloTermPrintHTML('<span class="c-green">' + escapeHtml(line) + '</span>', out);
          else if (line.startsWith('[WARN]')) _soloTermPrintHTML('<span class="c-amber">' + escapeHtml(line) + '</span>', out);
          else if (line.startsWith('[ERROR]')) _soloTermPrintHTML('<span class="c-red">' + escapeHtml(line) + '</span>', out);
          else _soloTermPrint(line, out);
        }
      } catch (e) {
        _soloTermPrintHTML('<span class="c-red">[ERROR] ' + escapeHtml(e.message) + '</span>', out);
      }
      _soloTerm.loading = false;
      return;
    }

    _soloTermPrintHTML('<span class="c-red">[ERROR] Unknown command: ' + escapeHtml(verb) + '. Type help for available commands.</span>', out);
    _soloTerm.loading = false;
  }

  function _soloTermInit() {
    _soloTerm.output = document.getElementById('solo-term-output');
    _soloTerm.input = document.getElementById('solo-term-input');
    if (!_soloTerm.input) return;

    _termBindInput(_soloTerm.input, _soloTerm.output);

    // Keep focus on input when clicking anywhere in the terminal
    const term = document.getElementById('solo-term');
    if (term) {
      term.addEventListener('click', () => _soloTerm.input && _soloTerm.input.focus());
    }

    // Clear button
    document.getElementById('solo-term-clear')?.addEventListener('click', () => {
      if (_soloTerm.output) _soloTerm.output.innerHTML = '';
      _soloTermPrintHTML('<span class="c-muted">terminal cleared — type help for commands</span>', _soloTerm.output);
    });

    // Help button
    document.getElementById('solo-term-help')?.addEventListener('click', () => {
      _soloTermExecute('help', _soloTerm.output);
    });

    // Welcome message
    _soloTermPrintHTML('<span class="c-muted">CYPHER SOLO MINING ADVISOR v1.0</span>', _soloTerm.output);
    _soloTermPrintHTML('<span class="c-muted">Type </span><span class="c-green">help</span><span class="c-muted"> for available commands.</span>', _soloTerm.output);
    _soloTermPrintHTML('<span class="c-muted">Examples:</span>', _soloTerm.output);
    _soloTermPrintHTML('<span class="c-muted">  calc --hashrate 225TH --duration 24h</span>', _soloTerm.output);
    _soloTermPrintHTML('<span class="c-muted">  compare --budget 0.01 --duration 24 --braiins 0.002 --mrr 0.0015</span>', _soloTerm.output);
    _soloTermPrintHTML('<span class="c-muted">  network</span>', _soloTerm.output);
    _soloTermPrint('', _soloTerm.output);

    // Focus input
    _soloTerm.input.focus();
  }

  // ── LIVE MINING TERMINAL (#terminal-input) ──────────────────────────
  // Binds the Live Terminal pane to the SAME command engine used by the
  // Solo Mining Advisor (_soloTermExecute). Previously #terminal-input had
  // no Enter keydown handler — only a .focus() call — so the E2E terminal
  // tests could never submit commands. Now help/status/workers/price/clear
  // all work from the Live Mining terminal. (Fase 5 · terminal unification)
  function _liveTermInit() {
    const output = document.getElementById('terminal-body');
    const input = document.getElementById('terminal-input');
    if (!input || !output) return;

    _termBindInput(input, output);

    // Keep focus on input when clicking anywhere in the terminal pane
    const panel = document.getElementById('terminal-panel');
    if (panel) {
      panel.addEventListener('click', () => input.focus());
    }

    // Clear button
    document.getElementById('terminal-clear')?.addEventListener('click', () => {
      output.innerHTML = '';
      _soloTermPrintHTML('<span class="c-muted">terminal cleared</span>', output);
    });

    // Welcome message
    _soloTermPrintHTML('<span class="c-muted">CYPHER65 WAR ROOM TERMINAL — type </span><span class="c-green">help</span><span class="c-muted"> for available commands.</span>', output);
  }
  // ═════════════════════════════════════════════════════════════════════
  // Dashboard / render() — HUD, painéis, gráficos, poll e KPI cards
  // — domínio extraído de `40-app-logic.js` (RFC 478 · PR 10 · Issue 561)
  // ═════════════════════════════════════════════════════════════════════
  // Movimento MECÂNICO: nenhum nome, id de DOM, contrato de fetch ou formato de
  // payload mudou — as 1.082 linhas abaixo são 6 recortes VERBATIM (na ordem do
  // arquivo), somando 40 declarações (31 funções + 9 de estado) e ZERO
  // statements de topo:
  //   · R5  `209–504` (296) — HUD/status bar/freshness + Operational Overview
  //          (`renderHUD`, `renderStatusBar`, `renderSnapshotFreshness`,
  //           `_operationalFleetData`/`_operationalFleetError`,
  //           `buildOperationalOverviewModel`, `renderOperationalOverview`).
  //   · R6  `506–753` (248) — `initOperationalOverviewControls` + painéis do
  //          dashboard (`renderWalletIdentity`, `renderHostCore`, `renderHero`,
  //          `renderMinersXRay`, `renderPool`, `renderNetwork`).
  //   · R8  `769–869` (101) — `CHART_METRICS`, `_chartRange`, `_fmtChartLabel`,
  //          `_updateShareDistBadge`, `_applyShareDistTarget`, `loadChartData`,
  //          `renderCharts`.
  //   · R18 `1364–1723` (360) — `render()` + infraestrutura de gráficos
  //          (`prevSnapshot`, `charts`, `computeSMA`, `buildChartAnnotations`,
  //          `chartEventAnnotationsPlugin`, `clampZoomRange`, `_attachChartZoom`,
  //          `makeChart`, `loadChart`, `initCharts`, `_resetChartZoom`,
  //          `bindChartRanges`).
  //   · R24 `2031–2082` (52) — poll/relógio/snapshot (`_lastSnapshot`,
  //          `updateNextPoll`, `updateClock`, `_snapshotFetching`,
  //          `fetchSnapshot`).
  //   · R31 `3264–3288` (25) — `renderKpiCards`.
  //
  // ⚠ POR QUE ESTE FRAGMENTO VEM **ANTES** DO 40 — como o 37, o 38 e o 39. A
  // régua da §3.3 é sobre ESTADO lido por chamada de NÍVEL DE MÓDULO, e o
  // `boot()` é **chamado no topo do god file** (`40:2232`). O corpo síncrono
  // dele — antes do primeiro `await` — toca este domínio:
  //   · `initCharts()` (1a instrução do `boot()`) escreve/lê `const charts` (R18);
  //   · `await fetchSnapshot()` chama `fetchSnapshot()` (R24), que antes do
  //     primeiro `await` LÊ E ESCREVE `let _snapshotFetching`;
  //   · `updateClock()`/`updateNextPoll()` (R24) e
  //     `initOperationalOverviewControls()` (R5) são chamados nesse prefixo.
  // Com o fragmento DEPOIS do 40, tudo isso seria TDZ → `ReferenceError` no boot.
  //
  // O que este fragmento NÃO tem: statements de topo. É o primeiro domínio
  // extraído sem NENHUM (nem listener, nem `window.X = …`), então não há ordem
  // de execução a preservar do lado dele — a única restrição é a de POSIÇÃO
  // acima. Os 9 inicializadores de estado são literais (`null`/`false`/`{}`/
  // objetos), logo nenhum avalia código no momento da declaração.
  //
  // Verificações feitas antes de mover: zero colisão de declaração dos 40 nomes
  // com os outros 15 fragmentos; zero statement de topo (em qualquer fragmento)
  // que mencione um nome movido; e os consumidores externos são todos de
  // RUNTIME (hoisting de `function` no IIFE único) — `37-wallet-support.js`
  // (`renderWalletIdentity(prevSnapshot)` no `openWalletModal`, `fetchSnapshot()`
  // no save de settings), `38-billing-auth.js` (`renderCharts()` em
  // `pollBtcStatus`/`applyUpgradeKey`), `39-terminal.js` (o handler de comando
  // lê/escreve `_lastSnapshot`) e `49-axe-fleet.js` (`fetchAxeFleet` escreve
  // `_operationalFleetData`/`_operationalFleetError` e chama
  // `renderOperationalOverview(_lastSnapshot || {}, …)`).
  //
  // Desvio de ordem ORIGINAL, registrado: no arquivo pré-split, R5/R6/R8/R18
  // ficavam ANTES do bloco de terminal (R9), e agora caem depois do
  // `39-terminal.js`. Sem efeito observável — não há statement de topo deste
  // lado para ordenar (ver parágrafo acima).

  // ── HUD — fixed bar with critical metrics ──
  function renderHUD(snap) {
    const w = snap.worker || {};
    const pool = snap.pool || {};
    const prox = snap.proximity || {};
    const workers = snap.all_workers || [];

    if (!dom.hudBar) return;
    if (!snap.worker) { dom.hudBar.style.display = 'none'; return; }
    dom.hudBar.style.display = 'flex';
    // Idle worker (hr=0) still renders — bestDiff/lastSubmission/uptime visible

    if (dom.hudHashrate) dom.hudHashrate.textContent = fmt.hashrate(w.hashrate);
    if (dom.hudBestdiff) dom.hudBestdiff.textContent = fmt.diff(w.bestDifficulty);
    const shares = prox.live_calc?.session_totals?.shares_so_far || 0;
    if (dom.hudShares) dom.hudShares.textContent = shares.toLocaleString();
    if (dom.hudPoolhr) dom.hudPoolhr.textContent = fmt.hashrate(pool.hashrate);
  }

  // Pool adapters historically put a height in lastBlockTime. Never feed
  // that legacy height to fmt.age; timestamps must belong to Bitcoin's era.
  function poolLastBlock(pool, nowSec = Date.now() / 1000) {
    pool = pool || {};
    const number = v => (typeof v === 'number' || (typeof v === 'string' && v.trim())) ? Number(v) : NaN;
    const height = v => { const n = number(v); return Number.isSafeInteger(n) && n > 0 && n < 1231006505 ? n : null; };
    const legacy = number(pool.lastBlockTime);
    const blockHeight = height(pool.lastBlockHeight ?? pool.lastBlock ?? pool.lastBlockTime);
    let timestamp = number(pool.lastBlockTimestamp ?? (legacy >= 1231006505 ? legacy : null));
    if (timestamp >= 1e12) timestamp /= 1000;
    if (!Number.isFinite(timestamp) || timestamp < 1231006505 || timestamp > nowSec) timestamp = null;
    return { height: blockHeight, timestamp };
  }

  function renderTopbarMetrics(snap) {
    const w = snap.worker;
    const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    const freshness = snapshotFreshness(snap);
    const stale = freshness.stale || (w && (w.stale || w._stale));
    set('tbar-status', !w || !Number.isFinite(w.hashrate) || w.hashrate < 0 ? 'NO DATA' : (stale ? 'STALE' : (freshness.age === null ? 'UNKNOWN' : (w.hashrate > 0 ? 'ONLINE' : 'IDLE'))));
    set('tbar-best', w && w.bestDifficulty != null ? fmt.diff(w.bestDifficulty) : '—');
    set('tbar-workers', Array.isArray(snap.all_workers) ? String(snap.all_workers.length) : '—');
    set('tbar-btc', snap.btc_price && snap.btc_price.usd != null ? fmt.usd(snap.btc_price.usd) : '—');
  }

  function renderStatusBar(snap) {
    const w = snap.worker || {};
    const pool = snap.pool || {};
    const net = snap.network || {};
    const btc = snap.btc_price || {};
    const workers = snap.all_workers || [];
    const axeFleet = snap.axe_fleet || [];

    // System block
    if (dom.sbLed) {
      const isOnline = !!snap.worker;
      dom.statusBar?.classList.toggle('is-online', isOnline);
      dom.sbLed.style.background = isOnline ? 'var(--accent-green)' : 'var(--accent-red)';
    }
    if (dom.sbStatus) dom.sbStatus.textContent = snap.worker ? (snap.worker.hashrate ? 'ONLINE' : 'IDLE') : 'OFFLINE';
    if (dom.sbWorkers) dom.sbWorkers.textContent = `${workers.length} worker${workers.length === 1 ? '' : 's'}`;

    // Mining block
    if (dom.sbHashrate) dom.sbHashrate.textContent = fmt.hashrate(w.hashrate);
    if (dom.sbBestdiff) dom.sbBestdiff.textContent = fmt.diff(w.bestDifficulty);
    if (dom.sbLastshare) dom.sbLastshare.textContent = w.lastSubmission ? fmt.age(w.lastSubmission) : '\u2014';

    // Pool block
    if (dom.sbPoolHr) dom.sbPoolHr.textContent = fmt.hashrate(pool.hashrate);
    if (dom.sbPoolWorkers) dom.sbPoolWorkers.textContent = `${pool.workers || 0}`;
    // Share the block contract with the pool panel; never render a timestamp as height.
    const poolBlock = poolLastBlock(pool).height;
    if (dom.sbPoolBlock) dom.sbPoolBlock.textContent = poolBlock ? `#${poolBlock.toLocaleString()}` : '\u2014';

    // Network block
    if (dom.sbNetDiff) dom.sbNetDiff.textContent = fmt.diff(net.difficulty);
    if (dom.sbNetPrice) dom.sbNetPrice.textContent = btc.usd ? `$${Number(btc.usd).toLocaleString()}` : '\u2014';
    if (dom.sbNetHeight) dom.sbNetHeight.textContent = net.height ? `#${net.height}` : '\u2014';
    _staleChip(dom.sbNetPrice, btc.stale, 'cache');
    _staleChip(dom.sbNetDiff, net.stale, 'cache');

    // Fleet block
    const online = axeFleet.filter(d => d.status === 'ONLINE').length;
    const total = axeFleet.length;
    if (dom.sbFleetOnline) dom.sbFleetOnline.textContent = online;
    if (dom.sbFleetTotal) dom.sbFleetTotal.textContent = total;
    let fleetHr = 0;
    axeFleet.forEach(d => { fleetHr += Number(d.hashrate || 0); });
    if (dom.sbFleetHr) dom.sbFleetHr.textContent = fleetHr > 0 ? fmt.hashrate(fleetHr) : '\u2014';

    // Wallet block — show connected BTC address from snapshot with the
    // checksum region highlighted (P0-4: the wrong-address ticket killer).
    // shortAddrChunk + a checksum span so the operator can visually verify
    // the trailing check digits against their own wallet app.
    if (dom.sbWalletAddr) {
      var addr = snap.btc_address || window.BTC_ADDRESS || '';
      if (addr) {
        var parts = walletAddressParts(addr);
        var ck = (parts && parts.checksum) ? parts.checksum : addr.slice(-6);
        var head = addr.length > 12 ? addr.slice(0, 6) : addr.slice(0, addr.length - 6);
        dom.sbWalletAddr.innerHTML = '<span title="' + escapeHtml(addr) + '">' + escapeHtml(head) + '…<span class="addr-ck">' + escapeHtml(ck) + '</span></span>';
      } else {
        dom.sbWalletAddr.innerHTML = '—';
      }
      dom.sbWalletAddr.title = addr || 'no wallet connected';
    }
    // Wallet connection state — only topbar button remains
    // Connection state tracked via localStorage.getItem('_wallet_connected')
  }

  // A single, quiet freshness signal for the operational shell. Individual
  // panels retain their detailed badges; this one prevents a stale network,
  // BTC price, pool, or entire snapshot from being missed while another module
  // is open. It deliberately does not animate because it can update every poll.
  // snapshotFreshness / snapshotFreshnessLabel live in 10-core-fmt.js (Issue #536)
  // so the age is always visible — LIVE / SYNCED / DADOS ANTIGOS / NO DATA.
  function renderSnapshotFreshness(snap) {
    const el = dom.topbarFreshness;
    if (!el) return;
    const freshness = snapshotFreshness(snap);
    const ageText = freshness.age === null ? 'idade desconhecida' : fmt.secsToHuman(freshness.age);
    const label = snapshotFreshnessLabel(freshness, ageText);
    el.hidden = !!label.hidden;
    el.textContent = label.text;
    el.classList.remove('topbar__freshness--live', 'topbar__freshness--synced', 'topbar__freshness--stale', 'topbar__freshness--mute');
    el.classList.add('topbar__freshness--' + label.tone);
    const sourceText = freshness.sources.length ? freshness.sources.join(', ') : 'snapshot';
    el.title = label.tone === 'stale'
      ? ('Dados desatualizados: ' + sourceText + ' · última atualização ' + ageText + ' atrás.')
      : ('Atualizado há ' + ageText + ' · ' + sourceText);
  }

  // Operation console: inventory, measurements and source failures are distinct.
  let _consoleSource = '';
  let _consoleQuery = '';
  let _consoleRows = [];
  let _consoleSelection = null;
  let _operationalFleetReadAt = null;

  /**
   * Parse a finite measurement within inclusive field-specific bounds.
   * @param {unknown} value Raw telemetry number or numeric string.
   * @param {number} [minimum=0] Lower bound; Celsius permits -40.
   * @param {number} [maximum=Infinity] Upper bound; Celsius permits 150.
   * @returns {number|null} Valid measurement, otherwise unavailable.
   * @example consoleNumber('-5', -40, 150); // -5 Celsius
   * @example consoleNumber(-5); // null for unsigned measurements
   */
  function consoleNumber(value, minimum = 0, maximum = Infinity) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && !value.trim()) return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= minimum && number <= maximum ? number : null;
  }
  function consoleAge(ts, now) {
    const raw = consoleNumber(ts);
    const seconds = raw !== null && raw > 1e11 ? raw / 1000 : raw;
    return seconds !== null && seconds > 0 && seconds <= now ? now - seconds : null;
  }
  function consoleAgeText(age) { return age === null ? 'horário não informado' : 'há ' + fmt.secsToHuman(age); }

  function buildOperationConsoleModel(snap, fleetData, fleetError, source, readAt, now) {
    now = now || Date.now() / 1000;
    snap = snap || {};
    const devices = fleetData && Array.isArray(fleetData.device_health) ? fleetData.device_health : [];
    const stats = fleetData && fleetData.fleet_stats;
    const snapshotAge = consoleAge(snap.ts, now);
    const pool = snap.pool || {};
    const poolStale = pool.stale === true || pool._stale === true || !!(snap.worker && (snap.worker.stale || snap.worker._stale)) || (snapshotAge !== null && snapshotAge > 150);
    const snapshotPresent = !!snap.ts;
    const localRows = devices.map(function(device) {
      const telemetry = device.telemetry || {};
      let age = consoleAge(telemetry.ts, now);
      if ((telemetry.ts === null || telemetry.ts === undefined) && consoleNumber(telemetry.age_seconds) !== null) age = Number(telemetry.age_seconds) + (readAt ? Math.max(0, now - readAt) : 0);
      const old = fleetError || age === null || age > 150 || String(device.status).toUpperCase() === 'STALE';
      const reportedStatus = String(device.status || 'UNKNOWN').toUpperCase();
      const statuses = { ONLINE: 'Online', HASHING: 'Minerando', IDLE: 'Ocioso', WARNING: 'Atenção', OFFLINE: 'Offline', PAUSED: 'Pausado', MAINTENANCE: 'Manutenção', STALE: 'Dados antigos' };
      let state = fleetError || old ? 'Último estado: ' + (statuses[reportedStatus] || 'não informado') : (statuses[reportedStatus] || 'Estado não informado');
      // Online but with an active issue (heat, low hashrate) also needs a look.
      const hasIssue = !old && Array.isArray(device.issues) && device.issues.some(function(code) { return code !== 'telemetry_stale' && code !== 'device_offline'; });
      const needsAttention = old || hasIssue || !['ONLINE', 'HASHING', 'IDLE'].includes(reportedStatus);
      if (hasIssue) {
        const issueText = { high_temperature: 'temperatura alta', high_vr_temperature: 'regulador quente', low_hashrate: 'hashrate abaixo do esperado', zero_hashrate: 'sem hashrate', high_hw_error_rate: 'erros de hardware' };
        const named = device.issues.map(function(code) { return issueText[code]; }).filter(Boolean);
        if (named.length) state += ' · ' + named.join(', ');
      }
      const stateRank = { PAUSED: 0, STALE: 1, WARNING: 2, ERROR: 3, CRITICAL: 3, OFFLINE: 4, IDLE: 5, ONLINE: 6, HASHING: 6 };
      const rank = Object.prototype.hasOwnProperty.call(stateRank, reportedStatus) ? stateRank[reportedStatus] : 7;
      const last = consoleNumber(telemetry.last_known_hashrate_hs);
      const hash = reportedStatus === 'OFFLINE' && last !== null ? last : consoleNumber(telemetry.hashrate_hs);
      return { id: String(device.id || ''), kind: 'fleet', name: String(device.name || device.hostname || device.id || 'Equipamento sem nome'), model: String(device.model || ''), state: state, reportedState: statuses[reportedStatus] || reportedStatus, tone: old ? 'warning' : reportedStatus === 'OFFLINE' ? 'critical' : (reportedStatus === 'WARNING' || hasIssue) ? 'warning' : 'neutral', old: old, attention: needsAttention, rank: rank, hash: hash, hashNote: old || reportedStatus === 'OFFLINE' ? 'última observação' : 'informado pelo equipamento', temperature: consoleNumber(telemetry.temperature, -40, 150), power: consoleNumber(telemetry.power_watts), age: age, shareAge: consoleAge(telemetry.last_share_ts, now), accepted: consoleNumber(telemetry.shares_accepted), rejected: consoleNumber(telemetry.shares_rejected), telemetry: telemetry };
    }).sort(function(a, b) { return Number(b.attention) - Number(a.attention) || a.rank - b.rank || a.name.localeCompare(b.name); });
    const workers = Array.isArray(snap.all_workers) ? snap.all_workers : [];
    // Never distribute the selected worker's hashrate over reported worker names.
    const identified = workers.filter(function(worker) { return worker && (worker.name || worker.workername || worker.id); });
    const workerRows = identified.map(function(worker) {
      const age = consoleAge(worker.lastSubmission, now);
      return { id: String(worker.name || worker.workername || worker.id), kind: 'pool', name: String(worker.name || worker.workername || worker.id), model: '', state: poolStale ? 'Fonte desatualizada' : 'Reportado pela pool', reportedState: 'Reportado pela pool', tone: poolStale ? 'warning' : 'neutral', old: poolStale, attention: poolStale, hash: consoleNumber(worker.hashrate), hashNote: 'janela não informada', age: age, accepted: consoleNumber(worker.shares), rejected: consoleNumber(worker.rejected), shareAge: age };
    });
    if (!workerRows.length && snap.worker) {
      const worker = snap.worker;
      workerRows.push({ id: 'selected-worker', kind: 'pool', name: String(worker.name || worker.workername || 'Worker selecionado'), model: '', state: poolStale ? 'Fonte desatualizada' : 'Reportado pela pool', reportedState: 'Reportado pela pool', tone: poolStale ? 'warning' : 'neutral', old: poolStale, attention: poolStale, hash: consoleNumber(worker.hashrate), hashNote: 'janela não informada', age: consoleAge(worker.lastSubmission, now), shareAge: consoleAge(worker.lastSubmission, now), accepted: consoleNumber(worker.shares), rejected: consoleNumber(worker.rejected) });
    }
    const mode = source === 'pool' || source === 'fleet' && localRows.length ? source : localRows.length ? 'fleet' : 'pool';
    const fresh = localRows.filter(function(row) { return !row.old; });
    const measured = fresh.filter(function(row) { return row.hash !== null && ['Online', 'Minerando', 'Ocioso', 'Atenção'].includes(row.reportedState); });
    const recent = localRows.filter(function(row) { return row.age !== null && row.age <= 150; });
    const unknown = localRows.length - fresh.length;
    const exception = localRows.find(function(row) { return row.attention; });
    let notice = null;
    if (fleetError) notice = { title: 'Consulta à frota indisponível', detail: localRows.length ? 'A tabela mantém as últimas observações. O estado atual dos equipamentos não pôde ser confirmado.' : 'Sem dados locais disponíveis. A observação pela pool continua independente.', action: 'Tentar novamente', target: 'retry' };
    else if (mode === 'fleet' && unknown) notice = { title: 'Telemetria local incompleta ou antiga', detail: unknown + ' equipamento(s) sem amostra recente. Confira a comunicação do agente antes de concluir o estado atual.', action: 'Ver equipamentos', target: 'fleet' };
    else if (mode === 'fleet' && exception) notice = { title: exception.name + ' · ' + exception.state.toLowerCase(), detail: 'Última amostra ' + consoleAgeText(exception.age) + '. Investigue a observação antes de executar uma ação.', action: 'Ver detalhe', target: 'detail', id: exception.id };
    else if (poolStale && mode === 'pool') notice = { title: 'Dados da pool desatualizados', detail: 'O snapshot está antigo ou a fonte sinalizou cache. Os valores exibidos são as últimas observações disponíveis.', action: 'Atualizar', target: 'retry' };
    const fleetKnown = !!stats && !fleetError;
    const inventory = stats ? consoleNumber(stats.total_devices) : null;
    const agentAge = fleetData && fleetData.agent ? consoleAge(fleetData.agent.last_seen, now) : null;
    return { mode: mode, rows: mode === 'fleet' ? localRows : workerRows, localRows: localRows, title: mode === 'fleet' ? (fleetError ? 'Últimas observações dos equipamentos' : 'Equipamentos monitorados') : 'Mineração observada pela pool', coverage: mode === 'fleet' ? 'Telemetria local · inventário e amostras dos equipamentos' : 'Pool · temperatura e potência exigem telemetria local', notice: notice, total: inventory, measured: measured.length, recent: recent.length, verified: fresh.length, unknown: unknown, attention: fleetError || !fresh.length ? null : fresh.filter(function(row) { return row.attention; }).length, hashrate: measured.length ? measured.reduce(function(sum, row) { return sum + row.hash; }, 0) : null, poolSource: 'Snapshot da pool: ' + (poolStale ? 'dados antigos · ' : '') + consoleAgeText(snapshotAge), fleetSource: 'ASICs locais: ' + (fleetError ? 'consulta indisponível' : fleetKnown ? inventory === 0 ? 'nenhum cadastrado' : inventory === null ? 'inventário não informado' : inventory + ' cadastrado(s)' : 'aguardando consulta') + (agentAge !== null ? ' · agente ' + consoleAgeText(agentAge) : ''), networkSource: 'Rede Bitcoin: ' + (snap.network && snap.network.height ? '#' + snap.network.height + (snap.network.stale ? ' · cache' : '') : 'sem dados'), loading: !snapshotPresent && !fleetData && !fleetError };
  }

  // Premium dashboard uses identified worker snapshots and tenant-scoped
  // device history. Never turn the global chart API into a worker timeline.
  let _consoleHistoryDevice = '';
  let _consoleHistoryMetric = 'hashrate';
  let _consoleHistoryRequest = 0;
  let _consoleHistory = { id: '', rows: [], readAt: 0, pending: false, error: false };
  let _consoleHistorySession = '';
  function syncConsoleHistorySession(tenant, connected) {
    const context = (connected ? 'authenticated:' : 'public:') + tenant;
    if (_consoleHistorySession && _consoleHistorySession !== context) {
      ++_consoleHistoryRequest;
      _consoleHistory = { id: '', rows: [], readAt: 0, pending: false, error: true };
      const root = document.getElementById('operation-console');
      if (root && root.dataset.source === 'fleet') renderConsoleHistory();
    }
    _consoleHistorySession = context;
  }


  function buildConsoleHistorySeries(history, metric, now) {
    now = now || Date.now() / 1000;
    const field = ['hashrate', 'temperature', 'power_watts'].includes(metric) ? metric : 'hashrate';
    const byTime = new Map();
    (Array.isArray(history) ? history : []).forEach(function(row) {
      if (!row || typeof row !== 'object') return;
      let ts = consoleNumber(row.ts);
      if (ts !== null && ts > 1e11) ts /= 1000;
      if (ts === null || ts <= 0 || ts > now) return;
      byTime.set(ts, { ts: ts, value: consoleNumber(row[field]) });
    });
    const points = Array.from(byTime.values()).sort(function(a, b) { return a.ts - b.ts; }).slice(-120);
    const segments = []; let segment = []; let previous = null;
    points.forEach(function(point) {
      if (point.value === null || previous !== null && point.ts - previous > 150) {
        if (segment.length) segments.push(segment);
        segment = [];
      }
      if (point.value !== null) segment.push(point);
      previous = point.ts;
    });
    if (segment.length) segments.push(segment);
    const measured = points.filter(function(point) { return point.value !== null; });
    return { points: points, segments: segments, measured: measured, min: measured.length ? Math.min.apply(null, measured.map(function(p) { return p.value; })) : null, max: measured.length ? Math.max.apply(null, measured.map(function(p) { return p.value; })) : null };
  }

  function buildPremiumOperationModel(model, snap) {
    const eligible = model.localRows.filter(function(row) { return !row.old && ['Online', 'Minerando', 'Ocioso', 'Atenção'].includes(row.reportedState); });
    const powered = eligible.filter(function(row) { return row.power !== null; });
    const workers = model.rows.filter(function(row) { return row.kind === 'pool' && row.hash !== null; }).sort(function(a, b) { return b.hash - a.hash || a.name.localeCompare(b.name); });
    const primary = (Array.isArray(snap.all_workers) ? snap.all_workers : []).find(function(worker) { return worker.is_primary; });
    const selected = snap.worker || primary || {};
    return { workers: workers, powered: powered.length, power: powered.length ? powered.reduce(function(sum, row) { return sum + row.power; }, 0) : null, lastShareAge: consoleAge(selected.lastSubmission, Date.now()/1000), recent: model.recent, unknown: model.unknown };
  }

  function consoleHistoryValue(value, metric) {
    if (value === null) return '—';
    return metric === 'hashrate' ? fmt.hashrate(value) : value.toFixed(metric === 'temperature' ? 1 : 0) + (metric === 'temperature' ? ' °C' : ' W');
  }
  function consoleHistoryTime(ts) { return new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }

  async function loadConsoleHistory(force) {
    const id = _consoleHistoryDevice;
    if (!id || document.body.dataset.activeModule !== 'dashboard' || document.getElementById('operation-console').dataset.source !== 'fleet') return;
    if (!force && _consoleHistory.id === id && (_consoleHistory.pending || Date.now() - _consoleHistory.readAt < 30000)) return;
    const request = ++_consoleHistoryRequest;
    const previous = _consoleHistory.id === id ? _consoleHistory.rows : [];
    _consoleHistory = { id: id, rows: previous, readAt: Date.now(), pending: true, error: false };
    renderConsoleHistory();
    try {
      const response = await authFetch('/api/axe-fleet/devices/' + encodeURIComponent(id) + '/history?limit=120');
      if (request !== _consoleHistoryRequest || id !== _consoleHistoryDevice) return;
      if (!response.ok) {
        // Authorization failures must not retain data from an earlier session.
        if (response.status === 401 || response.status === 403 || response.status === 404) _consoleHistory.rows = [];
        throw new Error('history unavailable');
      }
      const data = await response.json();
      if (request !== _consoleHistoryRequest || id !== _consoleHistoryDevice) return;
      if (String(data.device_id) !== id || !Array.isArray(data.history)) throw new Error('history scope mismatch');
      _consoleHistory.rows = data.history;
    } catch (_) {
      if (request !== _consoleHistoryRequest || id !== _consoleHistoryDevice) return;
      _consoleHistory.error = true;
    } finally {
      if (request === _consoleHistoryRequest && id === _consoleHistoryDevice) {
        _consoleHistory.pending = false;
        if (document.getElementById('operation-console').dataset.source === 'fleet') renderConsoleHistory();
      }
    }
  }

  function renderConsoleHistory() {
    const target = document.getElementById('console-visual');
    if (!target || document.getElementById('operation-console').dataset.source !== 'fleet') return;
    const state = _consoleHistory;
    const series = buildConsoleHistorySeries(state.rows, _consoleHistoryMetric);
    target.setAttribute('aria-busy', String(state.pending));
    document.getElementById('console-history-refresh').disabled = state.pending;
    document.getElementById('console-history-stats').hidden = !series.measured.length;
    document.getElementById('console-history-data').hidden = !series.points.length;
    const note = document.getElementById('console-visual-note');
    if (state.pending && !series.measured.length) {
      target.innerHTML = '<div class="console-chart-empty">Carregando o histórico individual…</div>';
      skelShow(target, 'chart'); note.textContent = 'Consultando a fonte autorizada do equipamento.'; return;
    }
    skelHide(target);
    if (!series.measured.length) {
      target.innerHTML = '<div class="console-chart-empty"><strong>' + (state.error ? 'Histórico indisponível' : 'Sem amostras para esta métrica') + '</strong><span>' + (state.error ? 'Confira sua sessão e a comunicação do agente. A tabela mantém seu próprio estado de consulta.' : 'O gráfico aparecerá quando o equipamento enviar observações válidas.') + '</span></div>';
      note.textContent = 'Nenhuma curva foi estimada a partir do snapshot.'; return;
    }
    const start = series.points[0].ts; const end = series.points[series.points.length - 1].ts;
    const lastMeasured = series.measured[series.measured.length - 1];
    const width = Math.max(320, target.clientWidth || 720); const height = 180; const left = 82; const right = 20; const top = 16; const bottom = 36;
    const maximum = series.max > 0 ? series.max * 1.12 : 1;
    const x = ts => left + (end === start ? 0.5 : (ts - start) / (end - start)) * (width - left - right);
    const y = value => height - bottom - value / maximum * (height - top - bottom);
    let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-labelledby="console-history-svg-title"><title id="console-history-svg-title">' + escapeHtml(document.getElementById('console-history-metric').selectedOptions[0].textContent) + ': ' + series.measured.length + ' amostras individuais. Lacunas acima de 150 segundos não são conectadas.</title>';
    for (let i = 0; i <= 3; i++) {
      const value = maximum * i / 3; const pos = y(value);
      svg += '<line class="console-chart-grid" x1="' + left + '" x2="' + (width-right) + '" y1="' + pos + '" y2="' + pos + '"/><text class="console-chart-label" x="' + (left-12) + '" y="' + (pos+4) + '" text-anchor="end">' + escapeHtml(consoleHistoryValue(value, _consoleHistoryMetric)) + '</text>';
    }
    series.segments.forEach(function(segment) {
      if (segment.length > 1) svg += '<polyline class="console-chart-line" points="' + segment.map(function(point) { return x(point.ts)+','+y(point.value); }).join(' ') + '"/>';
      segment.forEach(function(point) { svg += '<circle class="console-chart-point" cx="' + x(point.ts) + '" cy="' + y(point.value) + '" r="3"><title>' + escapeHtml(consoleHistoryTime(point.ts) + ' · ' + consoleHistoryValue(point.value, _consoleHistoryMetric)) + '</title></circle>'; });
    });
    svg += '<text class="console-chart-label" x="' + left + '" y="' + (height-9) + '">' + escapeHtml(consoleHistoryTime(start)) + '</text><text class="console-chart-label" x="' + (width-right) + '" y="' + (height-9) + '" text-anchor="end">' + escapeHtml(consoleHistoryTime(end)) + '</text></svg>';
    setHtmlIfChanged(target, svg);
    note.textContent = (state.error ? 'Consulta indisponível · últimas observações. ' : state.pending ? 'Atualizando · últimas observações. ' : '') + series.measured.length + ' amostras · última medição válida ' + consoleAgeText(consoleAge(lastMeasured.ts, Date.now()/1000)) + ' · lacunas >150 s não conectadas';
    document.getElementById('console-history-stats').innerHTML = [['Mínimo', series.min], ['Máximo', series.max], ['Última medição válida', lastMeasured.value]].map(function(item) { return '<div><span>' + item[0] + '</span><strong>' + escapeHtml(consoleHistoryValue(item[1], _consoleHistoryMetric)) + '</strong></div>'; }).join('');
    document.getElementById('console-history-samples').innerHTML = '<p>Todas as ' + escapeHtml(String(series.points.length)) + ' amostras do gráfico. Horário local do navegador.</p><table><thead><tr><th>Horário</th><th>Medição</th></tr></thead><tbody>' + series.points.map(function(point) { return '<tr><td>' + escapeHtml(consoleHistoryTime(point.ts)) + '</td><td>' + escapeHtml(consoleHistoryValue(point.value, _consoleHistoryMetric)) + '</td></tr>'; }).join('') + '</tbody></table>';
  }

  function renderPremiumOperation(model, snap) {
    const premium = buildPremiumOperationModel(model, snap);
    const put = function(id, value) { document.getElementById(id).textContent = value; };
    put('console-worker-count', model.mode === 'pool' ? model.rows.length : '—');
    put('console-worker-count-scope', premium.workers.length + ' com hashrate informado');
    put('console-last-share', premium.lastShareAge === null ? '—' : fmt.secsToHuman(premium.lastShareAge));
    put('console-last-share-scope', 'última submissão do worker');
    put('console-power', premium.power === null ? '—' : premium.power.toLocaleString(undefined, { maximumFractionDigits: 0 }) + ' W');
    put('console-power-scope', premium.powered + ' de ' + model.localRows.length + ' equipamentos com leitura recente');
    const controls = document.getElementById('console-history-controls');
    controls.hidden = model.mode !== 'fleet';
    put('console-visual-title', model.mode === 'fleet' ? 'Evolução do equipamento' : 'Produção por worker');
    put('console-visual-origin', model.mode === 'fleet' ? 'Histórico individual' : 'Últimos valores da pool');
    put('console-observation-origin', model.mode === 'fleet' ? 'Local' : 'Pool');
    const target = document.getElementById('console-visual');
    if (model.mode === 'fleet') {
      const select = document.getElementById('console-history-device');
      if (!model.localRows.some(function(row) { return row.id === _consoleHistoryDevice; })) _consoleHistoryDevice = (model.localRows.find(function(row) { return !row.old && row.reportedState !== 'Offline'; }) || model.localRows[0] || {}).id || '';
      setHtmlIfChanged(select, model.localRows.map(function(row) { return '<option value="' + escapeHtml(row.id) + '">' + escapeHtml(row.name) + '</option>'; }).join(''));
      select.value = _consoleHistoryDevice;
      // A changed entity cannot render the previous entity's series even briefly.
      if (_consoleHistory.id !== _consoleHistoryDevice) { ++_consoleHistoryRequest; _consoleHistory = { id: _consoleHistoryDevice, rows: [], readAt: 0, pending: false, error: false }; }
      renderConsoleHistory(); loadConsoleHistory(false);
    } else {
      skelHide(target); target.setAttribute('aria-busy', 'false');
      document.getElementById('console-history-stats').hidden = true;
      document.getElementById('console-history-data').hidden = true;
      const maximum = premium.workers.length ? premium.workers[0].hash : 0;
      setHtmlIfChanged(target, premium.workers.length ? '<div class="console-bars">' + premium.workers.slice(0, 6).map(function(row, index) { return '<div class="console-bar"><div><span><span class="console-bar-rank">' + String(index+1).padStart(2,'0') + '</span> ' + escapeHtml(row.name) + '</span><strong>' + escapeHtml(fmt.hashrate(row.hash)) + '</strong></div><div class="console-bar-track" aria-hidden="true"><span style="width:' + (maximum > 0 ? row.hash / maximum * 100 : 0) + '%"></span></div></div>'; }).join('') + '</div>' : '<div class="console-chart-empty"><strong>Sem medições de workers</strong><span>Conecte o endereço observado pela pool para comparar a produção.</span></div>');
      put('console-visual-note', (model.rows.some(function(row) { return row.old; }) ? 'Dados antigos · ' : '') + Math.min(6, premium.workers.length) + ' de ' + model.rows.length + ' workers exibidos · comparação de valores reportados, sem histórico individual');
    }
    const observed = model.mode === 'fleet' ? model.localRows : model.rows;
    let context = '';
    if (model.mode === 'fleet') {
      const total = observed.length;
      const verified = model.verified;
      context += '<div class="console-coverage-summary"><strong>' + verified + '<span> / ' + total + '</span></strong><span>estados com amostra recente confirmada</span></div><div class="console-coverage-track" aria-hidden="true"><span style="width:' + (total ? verified/total*100 : 0) + '%"></span></div><p class="console-context-note">' + model.unknown + ' sem confirmação atual · não representa uptime</p>';
      const exceptions = observed.filter(function(row) { return row.attention; }).slice(0,3);
      context += '<ul class="console-activity">' + (exceptions.length ? exceptions.map(function(row) { return '<li><span class="console-activity-dot console-activity-dot--' + row.tone + '"></span><div><strong>' + escapeHtml(row.name) + '</strong><span>' + escapeHtml(row.state) + '</span></div><small>' + escapeHtml(consoleAgeText(row.age)) + '</small></li>'; }).join('') : '<li><div><strong>Sem exceções nas amostras verificadas</strong><span>Consulte a idade de cada equipamento.</span></div></li>') + '</ul>';
      context += '<div class="console-local-context"><span>Inventário local</span><strong id="console-total">' + (model.total === null ? '—' : model.total) + '</strong><small>equipamentos cadastrados</small></div>';
    } else {
      context += '<ul class="console-activity">' + observed.slice().sort(function(a,b) { return (a.age === null ? Infinity : a.age) - (b.age === null ? Infinity : b.age); }).slice(0,3).map(function(row) { return '<li><span class="console-activity-dot"></span><div><strong>' + escapeHtml(row.name) + '</strong><span>última share informada</span></div><small>' + escapeHtml(consoleAgeText(row.age)) + '</small></li>'; }).join('') + '</ul><p class="console-local-context"><strong>Telemetria dos equipamentos</strong><span>' + (model.localRows.length ? model.localRows.length + ' equipamentos cadastrados · selecione Telemetria local' : 'Telemetria local não configurada.') + '</span></p>';
    }
    // Inventory ID exists in both modes for the original renderer contract.
    if (model.mode === 'pool') context += '<span id="console-total" hidden>' + (model.total === null ? '—' : model.total) + '</span>';
    setHtmlIfChanged(document.getElementById('console-observations-body'), context);
    const net = snap.network || {}; const btc = snap.btc_price || {};
    const price = consoleNumber(btc.usd); const height = consoleNumber(net.height); const difficulty = consoleNumber(net.difficulty);
    put('console-btc-price', price === null ? '—' : '$' + price.toLocaleString(undefined, { maximumFractionDigits: 0 }));
    put('console-btc-scope', !price ? (btc.unavailable ? 'fonte BTC indisponível · sem cache' : 'aguardando primeira leitura') : btc.stale || btc._stale ? 'fonte BTC · dados em cache' : 'cotação informada · snapshot');
    put('console-network-height', height === null ? '—' : '#' + height.toLocaleString());
    put('console-network-diff', difficulty === null ? '—' : fmt.diff(difficulty));
    put('console-network-scope', height === null ? (net.unavailable ? 'fonte de rede indisponível · sem cache' : 'aguardando primeira leitura') : net.stale || net._stale ? 'rede · dados em cache' : 'última altura informada');
    document.querySelectorAll('[data-console-mirror]').forEach(function(mirror) {
      const source = document.getElementById(mirror.getAttribute('data-console-mirror'));
      if (source) mirror.textContent = source.textContent;
    });
  }

  function renderOperationConsole(snap, fleetData, fleetError) {
    const root = document.getElementById('operation-console');
    if (!root) return;
    const model = buildOperationConsoleModel(snap, fleetData, fleetError, _consoleSource, _operationalFleetReadAt);
    _consoleRows = model.rows;
    root.dataset.source = model.mode;
    root.setAttribute('aria-busy', String(model.loading));
    const tableWrap = root.querySelector('.console-table-wrap');
    if (model.loading) skelShow(tableWrap, 'table'); else skelHide(tableWrap);
    const put = function(id, value) { const node = document.getElementById(id); if (node) node.textContent = value; };
    put('console-title', model.title); put('console-coverage', model.coverage);
    renderPremiumOperation(model, snap);
    put('console-attention-count', model.attention === null ? '—' : model.attention);
    put('console-attention-coverage', model.attention === null ? 'estado atual não verificado' : 'entre ' + model.verified + ' amostras verificadas');
    put('console-hashrate', model.hashrate === null ? '—' : fmt.hashrate(model.hashrate));
    put('console-hashrate-coverage', fleetError ? 'hashrate atual não confirmado' : model.measured + ' de ' + model.localRows.length + ' equipamentos com medição recente');
    put('console-measured', model.recent + ' / ' + model.localRows.length);
    put('console-recent-scope', fleetError ? 'consulta indisponível · estado atual não confirmado' : 'amostras com até 150 s');
    const primary = (Array.isArray(snap.all_workers) ? snap.all_workers : []).find(function(worker) { return worker.is_primary; });
    const selectedName = primary && (primary.name || primary.id) || snap.worker && (snap.worker.name || snap.worker.workername) || 'nome não informado';
    put('console-worker-scope', 'worker · ' + selectedName);
    put('console-best-scope', 'histórico · ' + selectedName);
    put('console-pool-source', model.poolSource); put('console-fleet-source', model.fleetSource); put('console-network-source', model.networkSource);
    document.getElementById('console-source-pool').setAttribute('aria-pressed', String(model.mode === 'pool'));
    const fleetButton = document.getElementById('console-source-fleet');
    fleetButton.disabled = !model.localRows.length;
    fleetButton.setAttribute('aria-pressed', String(model.mode === 'fleet'));
    const notice = document.getElementById('console-notice');
    notice.hidden = !model.notice;
    if (model.notice) {
      put('console-notice-title', model.notice.title); put('console-notice-detail', model.notice.detail);
      const action = document.getElementById('console-notice-action'); action.textContent = model.notice.action; action.dataset.target = model.notice.target; action.dataset.id = model.notice.id || '';
    }
    put('console-table-title', model.mode === 'fleet' ? 'Equipamentos' : 'Workers da pool');
    put('console-table-note', model.mode === 'fleet' ? 'Ordenados por atenção. Dados antigos permanecem identificados.' : 'Valores individuais, conforme informados pela pool.');
    const labels = model.mode === 'fleet' ? ['Equipamento', 'Estado observado', 'Hashrate', 'Temperatura', 'Potência', 'Última amostra'] : ['Worker', 'Fonte / estado', 'Hashrate', 'Última share'];
    document.getElementById('console-table-head').innerHTML = '<tr>' + labels.map(function(label) { return '<th scope="col">' + label + '</th>'; }).join('') + '</tr>';
    const rows = model.rows.filter(function(row) { return (row.name + ' ' + row.model + ' ' + row.state).toLowerCase().includes(_consoleQuery); });
    const html = rows.map(function(row) {
      const values = model.mode === 'fleet' ? [null, row.state, row.hash === null ? '—' : fmt.hashrate(row.hash), row.temperature === null ? '' : row.temperature.toFixed(1) + ' °C', row.power === null ? '' : row.power.toFixed(0) + ' W', consoleAgeText(row.age)] : [null, row.state, row.hash === null ? '—' : fmt.hashrate(row.hash), consoleAgeText(row.age)];
      return '<tr class="console-row console-row--' + row.tone + '">' + values.map(function(value, index) {
        if (index === 0) return '<th scope="row"><button class="console-entity" data-console-id="' + escapeHtml(row.id) + '">' + escapeHtml(row.name) + '<span aria-hidden="true">↗</span></button>' + (row.model ? '<small>' + escapeHtml(row.model) + '</small>' : '') + '</th>';
        return '<td data-label="' + labels[index] + '"' + (index > 1 ? ' class="console-numeric"' : '') + '>' + escapeHtml(value) + (index === 1 && row.old && row.kind === 'fleet' ? '<small>' + (fleetError ? 'consulta indisponível' : 'amostra antiga ou idade não informada') + '</small>' : '') + (index === 2 && row.hash !== null ? '<small>' + escapeHtml(row.hashNote) + '</small>' : '') + '</td>';
      }).join('') + '</tr>';
    }).join('');
    const focusedId = document.activeElement && document.activeElement.dataset.consoleId;
    setHtmlIfChanged(document.getElementById('console-table-body'), html || '<tr><td colspan="' + labels.length + '" class="console-table-empty">' + (_consoleQuery ? 'Nenhum resultado para esse filtro.' : model.loading ? 'Aguardando dados das fontes…' : model.mode === 'pool' ? 'Nenhum worker identificado pela pool. Conecte seu endereço ou confira a configuração da pool.' : 'Nenhum equipamento identificado.') + '</td></tr>');
    if (focusedId && !document.getElementById('console-detail').open) {
      const replacement = Array.from(root.querySelectorAll('[data-console-id]')).find(function(button) { return button.dataset.consoleId === focusedId; });
      if (replacement) replacement.focus({ preventScroll: true });
    }
    put('console-row-count', rows.length + ' de ' + model.rows.length + (model.mode === 'fleet' ? ' equipamentos' : ' workers identificados'));
    if (_consoleSelection) renderConsoleDetail(_consoleSelection);
  }

  function renderConsoleDetail(id) {
    const row = _consoleRows.find(function(item) { return item.id === id; });
    if (!row) {
      // A successful refresh supersedes the old observation. The native close
      // handler restores focus to the surviving entity or the search fallback.
      const dialog = document.getElementById('console-detail');
      if (dialog && dialog.open) dialog.close();
      return;
    }
    document.getElementById('console-detail-title').textContent = row.name;
    document.getElementById('console-detail-source').textContent = row.kind === 'fleet' ? 'TELEMETRIA LOCAL' : 'OBSERVAÇÃO PELA POOL';
    document.getElementById('console-detail-status').textContent = row.state + ' · ' + (row.kind === 'pool' ? 'última share ' : 'amostra ') + consoleAgeText(row.age) + (row.old ? ' · último estado informado: ' + row.reportedState : '');
    const fields = [['Hashrate', row.hash === null ? 'Não informado' : fmt.hashrate(row.hash) + ' · ' + row.hashNote], ['Shares aceitas', row.accepted === null ? 'Não informado' : row.accepted], ['Shares rejeitadas', row.rejected === null ? 'Não informado' : row.rejected]];
    if (row.kind === 'fleet') fields.push(['Modelo', row.model || 'Não informado'], ['Temperatura', row.temperature === null ? 'Não informado' : row.temperature.toFixed(1) + ' °C'], ['Potência', row.power === null ? 'Não informado' : row.power.toFixed(0) + ' W']);
    else fields.push(['Temperatura / potência', 'Exigem telemetria local']);
    document.getElementById('console-detail-fields').innerHTML = fields.map(function(field) { return '<div><dt>' + field[0] + '</dt><dd>' + escapeHtml(String(field[1])) + '</dd></div>'; }).join('');
    const diagnostic = document.getElementById('console-detail-diagnostic'); diagnostic.textContent = row.kind === 'fleet' ? 'Abrir diagnóstico do equipamento' : 'Abrir eventos da pool'; diagnostic.dataset.kind = row.kind; diagnostic.dataset.id = row.id;
  }
  function initOperationConsoleControls() {
    const root = document.getElementById('operation-console');
    if (!root) return;
    const update = function() { renderOperationConsole(_lastSnapshot || {}, _operationalFleetData, _operationalFleetError); };
    const narrow = window.matchMedia('(max-width: 900px)');
    const disclose = function() { document.getElementById('console-observation-disclosure').open = !narrow.matches; };
    disclose(); narrow.addEventListener('change', disclose);
    ['pool', 'fleet'].forEach(function(source) { document.getElementById('console-source-' + source).addEventListener('click', function() { _consoleSource = source; update(); }); });
    document.getElementById('console-history-device').addEventListener('change', function(event) { _consoleHistoryDevice = event.target.value; update(); });
    document.getElementById('console-history-metric').addEventListener('change', function(event) { _consoleHistoryMetric = event.target.value; renderConsoleHistory(); });
    document.getElementById('console-history-refresh').addEventListener('click', function() { loadConsoleHistory(true); });
    document.getElementById('console-search').addEventListener('input', function(event) { _consoleQuery = event.target.value.toLowerCase(); update(); });
    document.getElementById('console-open-fleet').addEventListener('click', function() { activateModule('fleet'); });
    document.getElementById('console-open-analysis').addEventListener('click', function() { activateModule('analysis'); });
    const commandForm = document.getElementById('desk-command');
    if (commandForm) commandForm.addEventListener('submit', function(event) {
      event.preventDefault();
      const input = document.getElementById('desk-command-input');
      const command = input.value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      input.value = '';
      if (command === 'pool') { _consoleSource = 'pool'; update(); return; }
      if (command === 'frota') { _consoleSource = 'fleet'; update(); return; }
      const modules = { fleet: 'fleet', equipamentos: 'fleet', alerta: 'alerts', alertas: 'alerts', analise: 'analysis', mercado: 'market' };
      if (Object.prototype.hasOwnProperty.call(modules, command)) activateModule(modules[command]);
    });
    const dialog = document.getElementById('console-detail');
    const openDetail = function(id, keyboard) { _consoleSelection = id; renderConsoleDetail(id); dialog.classList.toggle('console-detail--instant', keyboard); if (!dialog.open) dialog.showModal(); };
    document.getElementById('console-table-body').addEventListener('click', function(event) { const button = event.target.closest('[data-console-id]'); if (button) openDetail(button.dataset.consoleId, event.detail === 0); });
    document.getElementById('console-detail-close').addEventListener('click', function() { dialog.close(); });
    dialog.addEventListener('close', function() {
      const selected = _consoleSelection; _consoleSelection = null;
      if (document.body.dataset.activeModule !== 'dashboard') return;
      const origin = Array.from(root.querySelectorAll('[data-console-id]')).find(function(button) { return button.dataset.consoleId === selected; });
      (origin || document.getElementById('console-search')).focus({ preventScroll: true });
    });
    document.getElementById('console-detail-diagnostic').addEventListener('click', function(event) { const button = event.currentTarget; dialog.close(); activateModule(button.dataset.kind === 'fleet' ? 'fleet' : 'live'); if (button.dataset.kind === 'fleet') openAxeDetail(button.dataset.id); });
    document.getElementById('console-notice-action').addEventListener('click', async function(event) {
      const button = event.currentTarget;
      if (button.dataset.target === 'detail') { openDetail(button.dataset.id, event.detail === 0); return; }
      if (button.dataset.target === 'fleet') { activateModule('fleet'); return; }
      button.disabled = true; button.textContent = 'Atualizando…';
      try { await Promise.all([fetchSnapshot(), fetchAxeFleet()]); } finally { update(); button.disabled = false; }
    });
  }

  // ── Operational Overview (Issue 367) ─────────────────────────────────
  // Combines the real snapshot with the independently polled fleet health
  // endpoint. The model is pure and mirrored in the JS core suite. A missing
  // value remains unavailable — zero is shown only when the source proves it.
  let _operationalFleetData = null;
  let _operationalFleetError = false;

  function buildOperationalOverviewModel(snap, fleetData, fleetError, nowSec) {
    const data = snap || {};
    const fleet = fleetData && fleetData.fleet_stats;
    const devices = fleetData && Array.isArray(fleetData.device_health) ? fleetData.device_health : [];
    const freshness = snapshotFreshness(data, nowSec);
    const fleetAges = devices.map(function(d) {
      const raw = d && d.telemetry && d.telemetry.age_seconds;
      return raw === null || raw === undefined || raw === '' ? null : Number(raw);
    }).filter(function(v) { return v !== null && isFinite(v) && v >= 0; });
    const fleetAge = fleetAges.length ? Math.max.apply(null, fleetAges) : null;
    const fleetTelemetryStale = fleetAge !== null && fleetAge > 150;
    const staleSources = freshness.sources.slice();
    if (freshness.stale && freshness.sources.length === 0) staleSources.push('snapshot');
    if (fleetTelemetryStale) staleSources.push('fleet telemetry');
    // Combined freshness cannot be called LIVE when the snapshot has no
    // timestamp, even if the independently fetched Fleet samples are recent.
    const dataAge = freshness.age === null ? null : (fleetAge === null ? freshness.age : Math.max(freshness.age, fleetAge));
    const dataStale = freshness.stale || fleetTelemetryStale;

    const profit = data.profitability || {};
    const costValuePresent = profit.cost_per_day_usd !== null && profit.cost_per_day_usd !== undefined && profit.cost_per_day_usd !== '';
    const rawCost = Number(profit.cost_per_day_usd);
    const hasCost = profit.cost_model_configured === true && costValuePresent && isFinite(rawCost) && rawCost >= 0;

    const model = {
      loading: !fleet && !fleetError,
      fleetError: !!fleetError,
      empty: false,
      overall: 'LOADING',
      tone: 'neutral',
      health: 'WAITING',
      healthDetail: 'Reading fleet telemetry…',
      attention: null,
      attentionDetail: 'Waiting for devices…',
      lostHashrateHs: null,
      lossBaselineDevices: 0,
      costPerDayUsd: hasCost ? rawCost : null,
      costDetail: hasCost ? String(profit.cost_label || 'Configured cost model') : 'Cost model not configured',
      freshness: dataStale ? 'STALE' : (dataAge === null ? 'NO DATA' : 'LIVE'),
      dataAge: dataAge,
      freshnessDetail: staleSources.length ? staleSources.join(', ') : (dataAge === null ? 'Snapshot timestamp unavailable' : 'Snapshot and fleet telemetry'),
      actionTitle: 'WAIT FOR DATA',
      actionTarget: '',
      actionPanel: '',
      actionEnabled: false,
      stateText: 'Loading real operational data…',
    };

    if (fleetError) {
      model.loading = false;
      model.overall = 'UNAVAILABLE';
      model.tone = 'critical';
      model.health = 'UNAVAILABLE';
      model.healthDetail = 'Fleet health endpoint unavailable';
      model.attentionDetail = 'Cannot verify ASIC state';
      model.freshness = 'PARTIAL';
      model.freshnessDetail = 'Fleet telemetry unavailable';
      model.actionTitle = 'OPEN FLEET DIAGNOSTIC';
      model.actionTarget = 'fleet';
      model.actionPanel = 'axe-fleet-panel';
      model.actionEnabled = true;
      model.stateText = 'Fleet data could not be loaded. Snapshot metrics may still be current.';
      return model;
    }
    if (!fleet) return model;

    const total = Math.max(0, Number(fleet.total_devices) || 0);
    const offline = Math.max(0, Number(fleet.offline) || 0);
    const warning = Math.max(0, Number(fleet.warning) || 0);
    const online = Math.max(0, Number(fleet.online) || 0);
    const attention = offline + warning;
    const healthScore = Number(fleet.avg_health_score);
    const baselineCount = Math.max(0, Number(fleet.hashrate_loss_baseline_devices) || 0);
    const lost = Number(fleet.hashrate_lost_hs);
    model.loading = false;
    model.attention = attention;
    model.attentionDetail = warning + ' warning · ' + offline + ' offline';
    model.lossBaselineDevices = baselineCount;
    model.lostHashrateHs = baselineCount > 0 && isFinite(lost) && lost >= 0 ? lost : null;

    if (total === 0) {
      model.empty = true;
      model.overall = dataStale ? 'STALE DATA' : 'NO FLEET';
      model.tone = dataStale ? 'warning' : 'neutral';
      model.health = 'NO FLEET';
      model.healthDetail = 'No ASIC registered';
      model.attentionDetail = '0 registered devices';
      model.actionTitle = 'REGISTER OR DISCOVER ASIC';
      model.actionTarget = 'fleet';
      model.actionPanel = 'axe-fleet-panel';
      model.actionEnabled = true;
      model.stateText = 'No ASIC is registered; fleet health and hashrate loss cannot be calculated.';
      return model;
    }

    if (offline > 0 || (isFinite(healthScore) && healthScore < 30)) {
      model.overall = 'CRITICAL';
      model.tone = 'critical';
      model.health = 'CRITICAL';
    } else if (warning > 0 || (isFinite(healthScore) && healthScore < 60)) {
      model.overall = 'ATTENTION';
      model.tone = 'warning';
      model.health = 'DEGRADED';
    } else {
      model.overall = 'HEALTHY';
      model.tone = 'healthy';
      model.health = 'HEALTHY';
    }
    model.healthDetail = online + '/' + total + ' reachable · health ' + (isFinite(healthScore) ? Math.round(healthScore) + '/100' : 'unavailable');
    if (dataStale) {
      model.overall = 'STALE DATA';
      if (model.tone === 'healthy') model.tone = 'warning';
    }
    model.stateText = attention > 0
      ? attention + ' ASIC exception' + (attention === 1 ? '' : 's') + ' require operator diagnosis.'
      : (dataStale ? 'One or more operational sources are stale; verify data before deciding.' : 'Fleet telemetry is loaded and current.');

    // Exception-first action. Snapshot Command Center cards are advisory, but
    // this surface intentionally ignores external URLs and only navigates to
    // an internal diagnostic module. It cannot dispatch a device command.
    let action = null;
    if (dataStale) {
      action = fleetTelemetryStale
        ? { title: 'VERIFY STALE FLEET TELEMETRY', target: 'fleet', panel: 'axe-fleet-panel' }
        : { title: 'VERIFY STALE DATA SOURCES', target: 'dashboard', panel: staleSources.indexOf('rede') !== -1 || staleSources.indexOf('preço BTC') !== -1 ? 'network-panel' : 'pool-overview' };
    } else if (attention > 0) {
      action = { title: 'INSPECT ' + attention + ' ASIC EXCEPTION' + (attention === 1 ? '' : 'S'), target: 'fleet', panel: 'axe-fleet-panel' };
    } else {
      const cards = Array.isArray(data.command_center) ? data.command_center : [];
      const card = cards.find(function(c) {
        return c && c.target && c.id !== 'affiliate_buy' && !c.url;
      });
      if (card) action = { title: String(card.title || 'OPEN DIAGNOSTIC').toUpperCase(), target: String(card.target), panel: String(card.panel || '') };
    }
    if (!action && !hasCost) {
      action = { title: 'CONFIGURE OPERATIONAL COST', target: 'dashboard', panel: 'profit-panel' };
    }
    if (action) {
      model.actionTitle = action.title;
      model.actionTarget = action.target;
      model.actionPanel = action.panel;
      model.actionEnabled = true;
    } else {
      model.actionTitle = 'NO ACTION REQUIRED';
      model.stateText = dataStale ? 'Operation appears stable, but one or more data sources are stale.' : 'Operation is healthy and current; no operator action is required.';
    }
    return model;
  }

  function renderOperationalOverview(snap, fleetData, fleetError) {
    renderOperationConsole(snap, fleetData, fleetError);
    const root = document.getElementById('operational-overview');
    if (!root) return;
    const model = buildOperationalOverviewModel(snap, fleetData, fleetError);
    const put = function(id, value) { const node = document.getElementById(id); if (node) node.textContent = value; };
    root.setAttribute('aria-busy', model.loading ? 'true' : 'false');
    root.classList.toggle('is-critical', model.tone === 'critical');
    root.classList.toggle('is-warning', model.tone === 'warning');
    root.classList.toggle('is-healthy', model.tone === 'healthy');
    put('op-overall-status', model.overall);
    const badge = document.getElementById('op-overall-status');
    if (badge) badge.className = 'badge ' + (model.tone === 'critical' ? 'badge--red' : model.tone === 'warning' ? 'badge--amber' : model.tone === 'healthy' ? 'badge--green' : 'badge--mute');
    put('op-health', model.health);
    put('op-health-detail', model.healthDetail);
    put('op-attention', model.empty || model.attention === null ? 'INDISPONÍVEL' : String(model.attention));
    put('op-attention-detail', model.attentionDetail);
    put('op-lost-hashrate', model.lostHashrateHs === null ? '—' : fmt.hashrate(model.lostHashrateHs));
    put('op-lost-hashrate-detail', model.lossBaselineDevices > 0 ? 'Baseline available for ' + model.lossBaselineDevices + ' ASIC' + (model.lossBaselineDevices === 1 ? '' : 's') : 'Baseline unavailable');
    put('op-cost', model.costPerDayUsd === null ? 'NOT CONFIGURED' : '$' + model.costPerDayUsd.toFixed(2) + '/day');
    put('op-cost-detail', model.costDetail);
    put('op-freshness', model.freshness + (model.dataAge === null ? '' : ' · ' + fmt.secsToHuman(model.dataAge)));
    put('op-freshness-detail', model.freshnessDetail);
    put('op-action-title', model.actionTitle);
    put('op-action-detail', model.actionEnabled ? 'Opens diagnostic only · no command is executed' : 'Advisory only · no command is executed');
    put('op-state', model.stateText);
    const evidence = snap && snap.operations_overview;
    const evidenceRoot = document.getElementById('op-evidence-domains');
    if (evidenceRoot && evidence && Array.isArray(evidence.domains)) {
      const domains = evidence.domains;
      const byId = {};
      domains.forEach(function(domain) { if (domain && domain.id) byId[domain.id] = domain; });
      const expected = ['mining', 'fleet', 'pool', 'data', 'economics'];
      const complete = expected.filter(function(id) { return byId[id] && byId[id].status === 'observed'; }).length;
      put('op-evidence-coverage', complete + '/' + expected.length + ' domains fully observed · ' + String(evidence.status || 'missing').toUpperCase());
      const valueText = function(value, unit) {
        if (value === null || value === undefined || value === '') return '—';
        const n = Number(value);
        const shown = value && typeof value === 'object'
          ? JSON.stringify(value)
          : (isFinite(n)
            ? (Math.abs(n) >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : String(n))
            : String(value));
        return shown + (unit ? ' ' + unit : '');
      };
      const ageText = function(age) {
        if (age === null || age === undefined || !isFinite(Number(age))) return 'age unavailable';
        return fmt.secsToHuman(Number(age)) + ' old';
      };
      const html = expected.map(function(id) {
        const domain = byId[id] || { id: id, label: id.toUpperCase(), status: 'missing', source: 'unavailable', signals: [], missing_signals: [], evidence_target: '' };
        const status = ['observed', 'partial', 'stale', 'missing'].indexOf(domain.status) !== -1 ? domain.status : 'missing';
        const signals = Array.isArray(domain.signals) ? domain.signals : [];
        const signalHtml = signals.map(function(item) {
          const title = String(item.name || 'signal').replace(/_/g, ' ');
          const provenance = String(item.source || domain.source || 'source unavailable') + ' · ' + ageText(item.age_seconds) + ' · ' + String(item.window || 'window unavailable');
          return '<p class="op-evidence__signal">' + escapeHtml(title) + ': <strong>' + escapeHtml(valueText(item.value, item.unit)) + '</strong><small class="op-evidence__provenance">' + escapeHtml(provenance) + '</small></p>';
        }).join('');
        const missing = Array.isArray(domain.missing_signals) ? domain.missing_signals : [];
        const missingHtml = (!signals.length ? '<p class="op-evidence__missing">No signals observed</p>' : '') + (missing.length ? '<p class="op-evidence__missing">Missing: ' + escapeHtml(missing.join(', ').replace(/_/g, ' ')) + '</p>' : '');
        const target = String(domain.evidence_target || '');
        const link = target && document.getElementById(target) ? '<button class="op-evidence__open" type="button" data-evidence-target="' + escapeHtml(target) + '">Open evidence</button>' : '';
        return '<article class="op-evidence__domain" data-status="' + status + '"><div class="op-evidence__domain-head"><strong>' + escapeHtml(domain.label || id.toUpperCase()) + '</strong><span class="op-evidence__status">' + status.toUpperCase() + '</span></div>' + signalHtml + missingHtml + link + '</article>';
      }).join('');
      if (typeof setHtmlIfChanged === 'function') setHtmlIfChanged(evidenceRoot, html);
      else if (evidenceRoot.innerHTML !== html) evidenceRoot.innerHTML = html;
      const limits = [];
      if (Array.isArray(evidence.change_comparison) && evidence.change_comparison.length) limits.push(evidence.change_comparison.join('; '));
      else limits.push((evidence.change_comparison && evidence.change_comparison.reason) || 'Change over time not established');
      if (Array.isArray(evidence.anomalies) && evidence.anomalies.length) limits.push(evidence.anomalies.map(function(anomaly) { return String(anomaly.count || 1) + ' ' + String(anomaly.status || 'observed').toUpperCase() + ' device exception(s)'; }).join(' · '));
      else limits.push('No anomaly asserted');
      if (Array.isArray(evidence.explanations) && evidence.explanations.length) limits.push(evidence.explanations.length + ' supported explanation(s)');
      else limits.push('No cause inferred');
      limits.push(evidence.economic_impact_status === 'established' ? 'Economic impact has evidence' : 'Economic impact not established');
      put('op-evidence-limits', limits.join(' · '));
    } else {
      put('op-evidence-coverage', 'Evidence summary unavailable');
      if (evidenceRoot) evidenceRoot.innerHTML = '<div class="op-evidence__domain" data-status="missing"><div class="op-evidence__domain-head"><strong>OPERATIONS EVIDENCE</strong><span class="op-evidence__status">MISSING</span></div><p class="op-evidence__missing">Backend evidence summary unavailable.</p></div>';
    }
    const action = document.getElementById('op-action');
    if (action) {
      action.disabled = !model.actionEnabled;
      action.dataset.target = model.actionTarget;
      action.dataset.panel = model.actionPanel;
      action.textContent = model.actionEnabled ? 'OPEN DIAGNOSTIC' : 'NO ACTION';
    }
  }
  function initOperationalOverviewControls() {
    initOperationConsoleControls();
    const action = document.getElementById('op-action');
    if (!action) return;
    const evidenceDomains = document.getElementById('op-evidence-domains');
    if (evidenceDomains) evidenceDomains.addEventListener('click', function(event) {
      const button = event.target.closest('[data-evidence-target]');
      if (!button) return;
      const targetId = button.dataset.evidenceTarget || '';
      const panel = document.getElementById(targetId);
      if (!panel) return;
      const module = panel.getAttribute('data-module') || 'analysis';
      activateModule(module.split(/\s+/)[0]);
      setTimeout(function() {
        const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        panel.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      }, 140);
    });
    action.addEventListener('click', function() {
      if (action.disabled) return;
      const target = action.dataset.target || '';
      const panel = action.dataset.panel || '';
      if (target) activateModule(target);
      if (panel) {
        setTimeout(function() {
          const node = document.getElementById(panel);
          if (!node) return;
          const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          node.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
          node.focus && node.focus({ preventScroll: true });
        }, 140);
      }
    });
  }

  // ── P0-4 · Wallet identity card (QR + checksum + health) ─────────────
  // Renders the CONNECT WALLET modal's WALLET IDENTITY block: a scannable
  // QR of the full address, the address with its checksum highlighted, a
  // copy button and a live health strip computed from the snapshot.
  function renderWalletIdentity(snap) {
    var box = document.getElementById('wallet-id');
    if (!box) return;
    var addr = (snap && snap.btc_address) || window.BTC_ADDRESS || '';
    if (!addr) {
      box.style.display = 'none';
      return;
    }
    box.style.display = '';
    // QR (pure JS encoder — no external service, address never leaves browser).
    // setHtmlIfChanged: the QR SVG is byte-identical for the same address, so
    // re-encoding on every 15s poll made the identity card visibly flicker.
    var qrBox = document.getElementById('wallet-id-qr');
    if (qrBox) {
      try {
        var qr = qrEncode(addr, 'M');
        setHtmlIfChanged(qrBox, qrSvg(qr.modules));
      } catch (e) {
        setHtmlIfChanged(qrBox, '<div class="wallet-id__qr-error">QR unavailable</div>');
      }
    }
    // Checksum-highlighted address
    var addrEl = document.getElementById('wallet-id-addr');
    if (addrEl) {
      var parts = walletAddressParts(addr);
      if (parts) {
        setHtmlIfChanged(addrEl, '<span class="addr-pfx">' + escapeHtml(parts.prefix) + '</span>' +
          '<span class="addr-body">' + escapeHtml(parts.body) + '</span>' +
          '<span class="addr-ck">' + escapeHtml(parts.checksum) + '</span>');
      } else {
        addrEl.textContent = addr;
      }
    }
    // Copy button
    var copyBtn = document.getElementById('wallet-id-copy');
    if (copyBtn) {
      copyBtn.onclick = function() {
        if (navigator.clipboard && addr) {
          navigator.clipboard.writeText(addr).then(function() {
            var orig = copyBtn.textContent;
            copyBtn.textContent = '[copied]';
            setTimeout(function() { copyBtn.textContent = orig; }, 1800);
          });
        }
      };
    }
    // Health strip
    var health = walletHealth(snap || {});
    var hEl = document.getElementById('wallet-id-health');
    if (hEl) {
      hEl.className = 'wallet-id__health wallet-id__health--' + health.status.toLowerCase();
      hEl.textContent = health.connected
        ? health.status + ' · ' + health.score + '% (' + health.passed + '/' + health.checks.length + ' checks)'
        : 'NO WALLET CONNECTED';
      hEl.title = health.checks.map(function(c) { return (c.ok ? '✓' : '✗') + ' ' + c.label; }).join('\n');
    }
    var checksEl = document.getElementById('wallet-id-checks');
    if (checksEl && health.connected) {
      checksEl.style.display = '';
      setHtmlIfChanged(checksEl, health.checks.map(function(c) {
        return '<li class="wallet-id__check wallet-id__check--' + (c.ok ? 'ok' : 'bad') + '">' +
          '<span class="wallet-id__check-dot"></span>' + escapeHtml(c.label) + '</li>';
      }).join(''));
    } else if (checksEl) {
      checksEl.style.display = 'none';
      setHtmlIfChanged(checksEl, '');
    }
  }

  // ── HOST CORE — populate the organism mission-control hub ──
  function renderHostCore(snap) {
    const w = snap.worker || {};
    const net = snap.network || {};
    const pool = snap.pool || {};
    const axeFleet = snap.axe_fleet || [];
    const prox = snap.proximity || {};
    const alerts = snap.alerts_recent || [];

    const hcBadge = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };

    hcBadge('hc-hr-badge', fmt.hashrate(w.hashrate));
    hcBadge('hc-net-badge', net.difficulty ? 'diff ' + fmt.diff(net.difficulty) : '—');
    hcBadge('hc-colony-hr', fmt.hashrate(w.hashrate) + ' / ' + fmt.hashrate(net.hashrate));
    hcBadge('hc-best-diff', fmt.diff(w.bestDifficulty));
    hcBadge('hc-network', net.height ? '#' + net.height : '—');

    // Fleet health
    const total = axeFleet.length;
    const online = axeFleet.filter(d => d.status === 'ONLINE').length;
    const healthStr = total > 0 ? (online / total * 100).toFixed(0) + '%' : '—';
    hcBadge('hc-fleet-health', total > 0 ? online + '/' + total + ' (' + healthStr + ')' : '—');

    // Block probability — show ~0% for vanishingly small values
    const pBlock = prox.chance_per_share_pct;
    const pctVal = pBlock != null ? Number(pBlock) * 100 : 0;
    hcBadge('hc-block-prob', pBlock != null ? (pctVal < 0.000001 ? '~0%' : pctVal.toFixed(6) + '%') : '—');

    // Alerts
    hcBadge('hc-alerts', alerts.length > 0 ? alerts.length + ' active' : 'nominal');
  }

  function renderHero(snap) {
    const w = snap.worker || {};
    smoothUpdate(dom.mHashrate, fmt.hashrate(w.hashrate));
    smoothUpdate(dom.mBestDiff, fmt.diff(w.bestDifficulty));
    if (dom.mLastShare) dom.mLastShare.textContent = w.lastSubmission ? fmt.age(w.lastSubmission) : '\u2014';
    if (dom.mState) {
      dom.mState.textContent = w.hashrate ? 'HASHING' : 'IDLE';
      dom.mState.classList.toggle('metric__value--idle', !w.hashrate);
    }
    if (dom.mStateSub) dom.mStateSub.textContent = w.hashrate ? 'active' : 'connected · no shares';
  }


  // ── HOTFIX: Render Raio X miner fleet ──
  function renderMinersXRay(snap) {
    var workers = snap.all_workers || [];
    var section = document.getElementById('raio-x');
    var grid = document.getElementById('raio-x-grid');
    var count = document.getElementById('raio-x-count');
    if (!section || !grid) return;

    if (!workers || workers.length === 0) {
      section.style.display = 'none';
      return;
    }

    section.style.display = 'block';
    var totalHr = 0;
    var online = 0;
    var html = '';
    workers.forEach(function(w) {
      // Field name fallbacks: handle variations from different APIs
      var hr = parseFloat(w.hashrate || w.hashrate1m || w.hashrate1h || w.hr || 0);
      totalHr += hr;
      var isOnline = hr > 0;
      if (isOnline) online++;
      var statusClass = isOnline ? 'raio-x__led--on' : 'raio-x__led--off';
      var statusLabel = isOnline ? 'ONLINE' : 'OFFLINE';
      var hrStr = hr >= 1e12 ? (hr/1e12).toFixed(2) + ' TH/s' : hr >= 1e9 ? (hr/1e9).toFixed(2) + ' GH/s' : hr + ' H/s';
      var rawName = String(w.name || w.worker || w.id || 'unknown');
      var name = decodeHtmlEntities(rawName);
      var shortName = name.length > 20 ? name.slice(0, 18) + '...' : name;
      var best = w.bestDifficulty || w.best_diff || w.bestShare || w.best_share || '';
      var bestStr = best ? String(best) : '';
      var bestShort = bestStr.length > 12 ? bestStr.slice(0, 10) + '...' : bestStr || '—';
      var uptime = w.uptime || w.up_time || w.uptimeSeconds || w.runtime || '—';
      var lastSub = parseInt(w.lastSubmission || w.last_submission || w.last_share || w.lastShare || 0);
      var age = lastSub > 0 ? Math.floor((Date.now()/1000 - lastSub) / 60) + 'm ago' : '—';
      var temp = w.temperature || w.temp || w.temp_pcb || w.temp_chip || null;
      var tempStr = temp !== null ? temp + '°C' : '—';
      var eff = w.efficiency || w.eff || null;
      var effStr = eff !== null ? eff.toFixed(1) + ' J/TH' : '';

      html += '<div class="raio-x__card">';
      html += '<div class="raio-x__header">';
      html += '<span class="raio-x__led ' + statusClass + '"></span>';
      html += '<span class="raio-x__status ' + statusClass + '">' + statusLabel + '</span>';
      html += '<span class="raio-x__name" title="' + name + '">' + shortName + '</span>';
      html += '</div>';
      html += '<div class="raio-x__metrics">';
      html += '<div class="raio-x__metric"><span class="raio-x__m-label">HR</span><span class="raio-x__m-val">' + hrStr + '</span></div>';
      html += '<div class="raio-x__metric"><span class="raio-x__m-label">Best</span><span class="raio-x__m-val">' + bestShort + '</span></div>';
      html += '<div class="raio-x__metric"><span class="raio-x__m-label">Temp</span><span class="raio-x__m-val">' + tempStr + '</span></div>';
      html += '<div class="raio-x__metric"><span class="raio-x__m-label">Last</span><span class="raio-x__m-val">' + age + '</span></div>';
      html += '<div class="raio-x__metric"><span class="raio-x__m-label">Up</span><span class="raio-x__m-val">' + uptime + '</span></div>';
      if (effStr) {
        html += '<div class="raio-x__metric raio-x__metric--wide"><span class="raio-x__m-label">Eff</span><span class="raio-x__m-val">' + effStr + '</span></div>';
      }
      html += '</div></div>';
    });

    grid.innerHTML = html;
    if (count) {
      var totalHrStr = totalHr >= 1e12 ? (totalHr/1e12).toFixed(2) + ' TH/s' : totalHr >= 1e9 ? (totalHr/1e9).toFixed(2) + ' GH/s' : totalHr + ' H/s';
      count.textContent = workers.length + ' miners · ' + online + ' online · ' + totalHrStr;
    }
  }

function renderPool(pool, luck) {
    pool = pool || {};
    // ── FASE 1: Stale data indicator ──
    const isStale = pool._stale === true;
    const panel = document.getElementById('pool-overview');
    if (panel) {
      panel.classList.toggle('is-stale', isStale);
      if (isStale && dom.pStaleBadge) {
        dom.pStaleBadge.textContent = 'STALE (' + (pool._stale_since_ts ? fmt.age(pool._stale_since_ts) : 'old') + ')';
        dom.pStaleBadge.style.display = 'inline';
      } else if (dom.pStaleBadge) {
        dom.pStaleBadge.style.display = 'none';
      }
    }
    if (dom.pHashrate) dom.pHashrate.textContent = fmt.hashrate(pool.hashrate);
    if (dom.pWorkers) dom.pWorkers.textContent = `${pool.workers || 0} / ${pool.users || 0}`;
    if (dom.pHighDiff) dom.pHighDiff.textContent = fmt.diff(pool.highestDiff);
    // FIX: p-last-block — truncate hash to short label + show full hash on hover
    if (dom.pLastBlock) {
      // Normalize legacy height separately from explicit timestamp fields.
      var blockNum = poolLastBlock(pool).height;
      var refHash = pool.lastBlockHash || '';
      dom.pLastBlock.textContent = blockNum > 0 ? '#' + blockNum.toLocaleString() : '\u2014';
      dom.pLastBlock.title = refHash || '';
    }
    const blockTimestamp = poolLastBlock(pool).timestamp;
    if (dom.pLastBlockTime) dom.pLastBlockTime.textContent = blockTimestamp === null ? 'Timestamp unavailable' : fmt.age(blockTimestamp);
    // FIX: p-work-fill — use round_progress_pct from luck_estimate
    if (dom.pWorkFill && luck && luck.round_progress_pct != null) {
      var pct = Math.min(100, Math.max(0, luck.round_progress_pct));
      dom.pWorkFill.style.width = pct + '%';
    }
    // FIX: p-work-num — format workSinceLastBlock
    if (dom.pWorkNum) {
      var w = Number(pool.workSinceLastBlock) || 0;
      dom.pWorkNum.textContent = w > 0 ? fmt.diff(w) + ' work' : '\u2014';
    }
  }

  // ── Pool detectada a partir do report do ASIC (Issue #574) ────────────
  // A telemetria de frota já carrega o `stratumURL` de cada minerador, então o
  // painel pode dizer EM QUAL pool esta carteira minera sem ninguém chamar
  // endpoint nenhum. O view-model sai de uma função PURA (sem DOM, sem global)
  // para a suíte JS core fixar os rótulos exatos a partir do fonte real.
  //
  // Registry capability is not evidence that a provider has no public API:
  // stratum-only entries lack a verified integration, so their source is ASIC.
  // An integrated API that falls back to ASIC is a separate degraded state.
  const POOL_SOURCE_LABELS = { api: 'API DA POOL', asic: 'ASIC' };
  const POOL_KIND_LABELS = { solo: 'SOLO', pool: 'POOL', both: 'SOLO/POOL' };
  const _pdStr = (v) => (v === null || v === undefined ? '' : String(v).trim());

  /**
   * Describe pool identity and the source actually used for this snapshot.
   * An unintegrated API is not treated as absent or as a failed request.
   * @param {Object|null} snap Snapshot containing pool_detection and pool_worker.
   * @returns {Object|null} Presentation labels, or null when no report exists.
   * @example
   * poolDetectionView({
   *   pool_detection: { provider_id: 'btcpowlab', has_stats_api: false },
   *   pool_worker: { source: 'asic' }
   * }).sourceSub; // 'API não integrada'
   */
  function poolDetectionView(snap) {
    const det = (snap && snap.pool_detection) || null;
    const worker = (snap && snap.pool_worker) || null;
    // Nada honesto a mostrar: nenhum ASIC reportou pool ainda.
    if (!det && !worker) return null;
    const d = det || {};
    const w = worker || {};

    const host = _pdStr(d.host);
    const known = _pdStr(d.provider_id) !== '' && d.provider_id !== 'unknown';
    const provider = _pdStr(d.label) || _pdStr(w.label) || host || 'não identificada';
    const kind = POOL_KIND_LABELS[_pdStr(w.kind) || _pdStr(d.kind)] || '';
    // A sub-linha carrega a evidência: de onde veio o endpoint e se o registro
    // conhece a pool. Host fora do registro é rotulado como tal, nunca maquiado.
    const providerSub = [host, kind, known ? '' : 'fora do registro'].filter(Boolean).join(' · ')
      || 'sem host reportado';

    const chainSource = _pdStr(d.chain_source);
    const chain = (_pdStr(w.chain) || _pdStr(d.chain)).toUpperCase();
    // Ausência de chain é dita como ausência: BTC e BSV compartilham base58
    // `1…`/`3…`, então o endereço não distingue as duas.
    const chainSub = !chain ? 'não declarada — o endereço não distingue BTC de BSV'
      : chainSource === 'provider_registry' ? 'pool do registro'
      : chainSource === 'host_label' ? 'pelo host do ASIC'
      : 'declarada';

    const raw = _pdStr(w.source).toLowerCase();
    const source = POOL_SOURCE_LABELS[raw] ? raw : '';
    const hasApi = d.has_stats_api === true;
    const apiMiss = hasApi && source === 'asic';
    const sourceLabel = source ? POOL_SOURCE_LABELS[source] : '—';
    const sourceSub = apiMiss ? 'API da pool não respondeu'
      : source === 'asic' ? 'API não integrada'
      : source === 'api' ? 'dados públicos da pool'
      : 'sem leitura';
    // Detalhe no hover: a URL pública que respondeu, ou o erro que a derrubou.
    const sourceTitle = apiMiss ? _pdStr(w.error)
      : source === 'api' ? _pdStr(w.stats_url)
      : '';
    return {
      provider: provider,
      providerSub: providerSub,
      chain: chain || 'não declarada',
      chainSub: chainSub,
      source: source,
      sourceLabel: sourceLabel,
      sourceSub: sourceSub,
      sourceTitle: sourceTitle,
      // Borda: âmbar quando a API falhou (precisa de olho), neutra quando a pool
      // está fora do registro — os dois são avisos, não o mesmo aviso.
      accent: apiMiss ? 'degraded' : (known ? '' : 'unknown'),
    };
  }

  function renderPoolDetection(snap) {
    const strip = dom.pdStrip;
    if (!strip) return;
    const view = poolDetectionView(snap);
    if (!view) {
      // Oculta em vez de preencher com zeros: células vazias leriam como "pool
      // desconhecida" quando o fato é "nada a reportar ainda".
      strip.hidden = true;
      return;
    }
    strip.hidden = false;
    strip.classList.toggle('pool-detect--degraded', view.accent === 'degraded');
    strip.classList.toggle('pool-detect--unknown', view.accent === 'unknown');
    if (dom.pdProvider) dom.pdProvider.textContent = view.provider;
    if (dom.pdProviderSub) {
      dom.pdProviderSub.textContent = view.providerSub;
      dom.pdProviderSub.title = view.providerSub;
    }
    if (dom.pdChain) {
      dom.pdChain.textContent = view.chain;
      dom.pdChain.classList.toggle('pool-detect__val--chain-bsv', view.chain === 'BSV');
    }
    if (dom.pdChainSub) {
      dom.pdChainSub.textContent = view.chainSub;
      dom.pdChainSub.title = view.chainSub;
    }
    if (dom.pdSource) {
      dom.pdSource.textContent = view.sourceLabel;
      dom.pdSource.title = view.sourceTitle;
      dom.pdSource.classList.toggle('badge--green', view.source === 'api');
      dom.pdSource.classList.toggle('badge--amber', view.accent === 'degraded');
      dom.pdSource.classList.toggle('badge--mute', view.source !== 'api' && view.accent !== 'degraded');
    }
    if (dom.pdSourceSub) {
      dom.pdSourceSub.textContent = view.sourceSub;
      dom.pdSourceSub.title = view.sourceTitle || view.sourceSub;
    }
  }

  function renderNetwork(net) {
    if (!net) return;
    if (dom.nHeight) dom.nHeight.textContent = net.height ? `#${net.height}` : '\u2014';
    if (dom.nDiff) dom.nDiff.textContent = fmt.diff(net.difficulty);
    if (dom.nHashrate) dom.nHashrate.textContent = fmt.hashrate(net.hashrate);
    _staleChip(dom.nDiff, net.stale, 'dados em cache');
  }
  // ── Charts — renderChart fetches data and updates Chart.js instances ──
  const CHART_METRICS = {
    'chart-hashrate': { chart: 'hashrate', label: 'Worker Hashrate', color: 'rgb(6,214,240)' },
    'chart-pool': { chart: 'pool', label: 'Pool Hashrate', color: 'rgb(247,147,26)' },
    'chart-bestdiff': { chart: 'bestdiff', label: 'Best Difficulty', color: 'rgb(16,185,129)' },
    'chart-net': { chart: 'net', label: 'Network Difficulty', color: 'rgb(168,85,247)' },
    'chart-cumulative-p': { chart: 'cum_p', label: 'Cumulative P(Block)', color: 'rgb(168,85,247)' },
    'chart-share-dist': { chart: 'share_dist', label: 'Share Difficulty', color: 'rgb(16,185,129)' },
  };
  // Selected time-range per chart id (default 1h). Persisted so the 15s
  // renderCharts refresh keeps the user's toolbar choice instead of silently
  // resetting every chart back to 1h (audit: range chips were being ignored).
  const _chartRange = {};
  const _chartRequest = {};
  function _fmtChartLabel(t, cfg, id) {
    if (cfg.chart === 'share_dist') return String(t); // histogram bucket labels
    const d = new Date(t);
    const rng = _chartRange[id] || '1h';
    const hm = d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
    // Ranges ≥24h span multiple days — include dd/mm so the axis stays honest.
    if (rng === '24h' || rng === '7d' || rng === '30d' || rng === 'all') {
      return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + hm;
    }
    return hm;
  }
  // The Share-Distribution panel badge reflects the real histogram count.
  function _updateShareDistBadge(cfg, data, values) {
    if (!cfg || cfg.chart !== 'share_dist') return;
    const badge = document.getElementById('share-dist-count-badge');
    if (!badge) return;
    const n = (data && data.count != null) ? data.count : values.reduce((a, b) => a + (Number(b) || 0), 0);
    badge.textContent = `${n} shares`;
  }


  function _updateShareDistSummary(data) {
    const summary = document.getElementById('share-dist-summary');
    if (!summary) return;
    const stats = data && data.share_statistics;
    if (!stats || stats.status === 'NO_DATA') {
      summary.textContent = 'P50 — · P75 — · P90 — · P95 — · P99 — · MAX — · SAMPLE — · WINDOW —';
      return;
    }
    const value = (number) => number == null ? '—' : fmt.diff(number);
    const window = stats.observed_window || (stats.window_seconds != null ? `${stats.window_seconds}s` : '—');
    summary.textContent = `P50 ${value(stats.p50)} · P75 ${value(stats.p75)} · P90 ${value(stats.p90)} · P95 ${value(stats.p95)} · P99 ${value(stats.p99)} · MAX ${value(stats.max)} · SAMPLE ${stats.sample_count == null ? '—' : stats.sample_count} · WINDOW ${window}`;
  }
  // P0-1: overlay the network target difficulty on the share histogram — a
  // solid purple reference line + readable badge so the operator sees how far
  // shares are from block-winning difficulty at a glance.
  function _applyShareDistTarget(cfg, data, chart) {
    if (!cfg || cfg.chart !== 'share_dist' || !chart) return;
    const bucket = (data && data.target_bucket != null) ? data.target_bucket : null;
    if (bucket != null) {
      chart._annotations = (chart._annotations || []).concat([{ index: bucket, target: true }]);
    }
    const badge = document.getElementById('share-dist-target-badge');
    if (badge) {
      badge.textContent = (data && data.target_diff) ? 'target ' + fmt.diff(data.target_diff) : 'target —';
    }
  }

  async function loadChartData(id) {
    const cfg = CHART_METRICS[id];
    if (!cfg) return;
    const chart = _ensureDashboardChart(id);
    if (!chart) return;
    const range = _chartRange[id] || '1h';
    const request = (_chartRequest[id] || 0) + 1;
    _chartRequest[id] = request;
    const isCurrent = () => _chartRequest[id] === request && charts[id] === chart &&
      chart.canvas === document.getElementById(id) && Chart.getChart(chart.canvas) === chart &&
      (_chartRange[id] || '1h') === range;
    try {
      const r = await fetch(`/api/chart-data?chart=${cfg.chart}&range=${range}`);
      if (!isCurrent()) return;
      if (r.status === 402) {
        // Consume the async body before surfacing the lock; a newer range may
        // have been selected while either fetch or JSON was in flight.
        let locked = {};
        try { locked = await r.json(); } catch (e) { /* status still proves a lock */ }
        if (!isCurrent()) return;
        await handleLicenseRequired({ json: async () => locked });
        if (!isCurrent()) return;
        _chartRange[id] = '1h';
        const target = document.getElementById('share-dist-target-badge');
        if (target) target.textContent = 'target —';
        return;
      }
      if (!r.ok) return;
      const data = await r.json();
      if (!isCurrent()) return;
      const rawLabels = (data.labels || []);
      const values = (data.datasets?.[0]?.data || data.datasets?.[0]?.values || []);
      chart.data.labels = rawLabels.map(t => _fmtChartLabel(t, cfg, id));
      chart.data.datasets[0].data = values;
      _updateShareDistBadge(cfg, data, values);
      _updateShareDistSummary(data);
      // Fase 2.1: SMA overlay + shares bar + event annotations
      if (chart.data.datasets[1] && cfg.chart !== 'share_dist') {
        chart.data.datasets[1].data = computeSMA(values, Math.max(3, Math.round(values.length / 10)));
      }
      if (chart.data.datasets[2] && Array.isArray(data.shares)) {
        chart.data.datasets[2].data = data.shares;
        chart.options.scales.y1.display = data.shares.some(s => s > 0);
      }
      chart._annotations = buildChartAnnotations(data.events || [], rawLabels);
      _applyShareDistTarget(cfg, data, chart);
      chart.update('none');
    } catch (e) {
      if (isCurrent()) logMessage('CHART', 'Falha ao carregar ' + cfg.label, 'WARN');
    }
  }
  // R1: gated chart-data ranges (30d/all) return 402 when the gate is live
  // and no key is present — reset the range to 1h and surface the CTA so the
  // chart never silently renders an empty panel.
  function renderCharts() {
    // Charts can only be measured when their canvases are visible.
    // In module-mode the tab panes are controlled by activateModule();
    // in legacy tab mode they are gated by the .active class.
    var chartsTab = document.getElementById('tab-charts');
    var inModuleMode = document.body.classList.contains('module-mode');
    if (!chartsTab) return;
    if (!inModuleMode && !chartsTab.classList.contains('active')) return;
    Object.keys(CHART_METRICS).forEach(id => {
      const canvas = document.getElementById(id);
      // Release removed/replaced canvases even while their module is hidden.
      if (charts[id] && charts[id].canvas !== canvas) _releaseDashboardChart(id);
      if (!canvas || (inModuleMode && canvas.offsetParent === null)) return;
      loadChartData(id);
    });
  }

  // ── Main render ──
  let prevSnapshot = null;
  function render(snap) {
    if (!_skeletonsHidden) hideSkeletons();
    // Sync window.BTC_ADDRESS from snapshot so modal and other components stay consistent
    window.BTC_ADDRESS = snap.btc_address || window.BTC_ADDRESS || '';
    toggleWalletCTA();
    renderHUD(snap);
    renderStatusBar(snap);
    renderTopbarMetrics(snap);
    renderSnapshotFreshness(snap);
    renderOperationalOverview(snap, _operationalFleetData, _operationalFleetError);
    // P0-4 fix: an empty shortAddr('') collapses the topbar span to a
    // zero-width box (Playwright/flex reports it hidden on wallet-less
    // boots). Keep the '—' placeholder (same convention as #sb-wallet-addr)
    // so the element always has a real box.
    if (dom.topbarAddress) dom.topbarAddress.textContent = `${fmt.shortAddr(snap.btc_address || window.BTC_ADDRESS || '') || '—'}`;
    if (dom.statusText) {
      dom.statusText.textContent = snap.worker ? (snap.worker.hashrate ? 'ONLINE' : 'IDLE') : 'OFFLINE';
    }
    if (dom.statusPill) {
      dom.statusPill.classList.toggle('is-online', !!(snap.worker && snap.worker.hashrate));
      dom.statusPill.classList.toggle('is-idle', !!(snap.worker && !snap.worker.hashrate));
    }
    renderHero(snap);
    renderHostCore(snap);
    renderPool(snap.pool, snap.luck_estimate);
    renderPoolDetection(snap);
    renderMinersXRay(snap);
    renderNetwork(snap.network);
    renderAccount(snap.account);
    renderBtcPrices(snap.btc_price);
    renderHalving(snap.halving);
    renderMempoolFees(snap.mempool_fees);
    renderProfitability(snap.profitability);
    renderDecisionMatrix(snap.profitability);
    renderComparison(snap);
    renderSoloStats(snap.proximity);
    renderProximity(snap.proximity);
    renderSessionEvidence(snap.proximity);
    renderLiveCalc(snap.proximity);
    renderNetworkGauge(snap);
    renderMilestones(snap.milestones);
    renderAlerts(snap.alerts_recent);
    renderEvents(snap.highest_diffs);
    resetLeaderboardFromSnapshot(snap);
    applyLiveMetrics(liveMetricsFromSnapshot(snap));
    if (typeof updateSidebarStatus === 'function') {
      updateSidebarStatus(!!snap.worker);
    }
    renderTimelineFeed(snap.timeline_recent || snap.timeline_last_n);
    renderTerminalEvents(snap.timeline_last_n || snap.timeline_recent);
    renderTimelineStats(snap);
    renderBlockHunt(snap);
    renderCommandCenter(snap);
    renderMarket(snap);
    renderAiOperator(snap);
    renderFleetCommandCenter(snap);
    renderWalletIdentity(snap);
    _lmSetConn(snap);
    renderCharts();
    prevSnapshot = snap;
  }

  // ══════════════════════════════════════════════════════════════════════
  // CHARTS
  // ══════════════════════════════════════════════════════════════════════
  const charts = {};
  // ══════════════════════════════════════════════════════════════════════
  //  FASE 2.1 — PROFESSIONAL CHARTS
  //  moving averages · bar+line overlays · zoom/pan · event annotations
  //  Pure helpers below are mirrored in tests/test_app_js_core.js.
  // ══════════════════════════════════════════════════════════════════════

  // Simple moving average (window in points). Mirrors numpy-rolling mean so
  // the SMA line starts at the first point (partial window at the head).
  function computeSMA(values, windowSize) {
    if (!Array.isArray(values) || !values.length) return [];
    windowSize = Math.max(1, Math.floor(Number(windowSize) || 7));
    const out = [];
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += Number(values[i]) || 0;
      if (i >= windowSize) sum -= Number(values[i - windowSize]) || 0;
      const n = Math.min(i + 1, windowSize);
      out.push(Number((sum / n).toFixed(2)));
    }
    return out;
  }

  // Map persisted timeline events (ts in seconds) to the nearest label index
  // so the annotation plugin can draw vertical lines at the right x position
  // (category axis — no time adapter needed, stays offline-friendly).
  function buildChartAnnotations(events, labels) {
    if (!Array.isArray(events) || !Array.isArray(labels) || !labels.length) return [];
    const out = [];
    events.forEach(ev => {
      const ts = Number(ev.ts || 0) * 1000;
      if (!ts) return;
      let idx = 0, best = Infinity;
      for (let i = 0; i < labels.length; i++) {
        const d = Math.abs(Number(labels[i]) - ts);
        if (d < best) { best = d; idx = i; }
      }
      out.push({
        index: idx,
        severity: ev.severity || 'INFO',
        message: String(ev.message || ev.event_type || ''),
      });
    });
    return out;
  }

  // ── Zero-dependency annotation plugin (inline, per-chart) ───────────
  // Draws subtle vertical dashed lines at event positions. Bumps/alerts are
  // critical (red), share finds are neutral (amber). Driven by
  // chart._annotations = buildChartAnnotations(...) set on each load.
  const chartEventAnnotationsPlugin = {
    id: 'cypher65EventAnnotations',
    afterDraw(chart) {
      const anns = chart._annotations || [];
      if (!anns.length) return;
      const xScale = chart.scales.x;
      const area = chart.chartArea;
      if (!xScale || !area) return;
      const ctx = chart.ctx;
      ctx.save();
      anns.forEach(a => {
        const x = xScale.getPixelForValue(a.index);
        if (x < area.left || x > area.right) return;
        // P0-1: network target difficulty reference line (solid purple).
        if (a.target) {
          ctx.strokeStyle = 'rgba(168,85,247,0.9)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([]);
          ctx.beginPath(); ctx.moveTo(x, area.top); ctx.lineTo(x, area.bottom); ctx.stroke();
          return;
        }
        const critical = a.severity === 'CRIT' || a.severity === 'GOLD';
        ctx.strokeStyle = critical ? 'rgba(255,94,94,0.55)' : 'rgba(255,196,0,0.30)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(x, area.top); ctx.lineTo(x, area.bottom); ctx.stroke();
        ctx.setLineDash([]);
      });
      ctx.restore();
    },
  };

  // Pure zoom-range clamp for the category axis (x min/max are POINT INDICES,
  // not timestamps). Expressed in point counts so it works on any dataset size.
  // Mirrored in tests/test_app_js_core.js.
  function clampZoomRange(currentRange, factor, minPoints, maxPoints) {
    const next = currentRange * factor;
    const upper = Math.max(minPoints, maxPoints);
    return Math.max(minPoints, Math.min(next, upper));
  }

  // ── Lightweight zoom/pan (wheel zoom + drag pan + dblclick reset) ───
  // Implemented against Chart.js scale min/max directly — no CDN plugin, so
  // the self-hosted dashboard keeps working fully offline.
  // IMPORTANT: the x scale is CATEGORY (labels are HH:mm strings), so min/max
  // are point indices — zoom bounds are clamped in POINT COUNTS (min 5 points,
  // max = full label count), never wall-clock ms.
  // Drag uses Pointer Capture bound to the canvas only — no window listeners,
  // so re-initializing charts can never leak handlers.
  function _attachChartZoom(chart) {
    const canvas = chart.canvas;
    if (!canvas) return;
    const controller = new AbortController();
    chart._zoomController = controller;
    const on = (event, handler, options = {}) => canvas.addEventListener(event, handler, { ...options, signal: controller.signal });
    const MIN_POINTS = 5;
    const maxPoints = () => Math.max(MIN_POINTS, (chart.data.labels || []).length);
    const resetZoom = () => {
      delete chart.options.scales.x.min;
      delete chart.options.scales.x.max;
      chart.update('none');
    };
    on('wheel', e => {
      e.preventDefault();
      const xs = chart.scales.x;
      if (!xs) return;
      const range = xs.max - xs.min;
      if (!range) return;
      const cursor = (e.offsetX / canvas.clientWidth);
      const anchor = xs.min + range * cursor;
      const factor = e.deltaY > 0 ? 1.2 : 0.8333;
      const newRange = clampZoomRange(range, factor, MIN_POINTS, maxPoints());
      const newMin = anchor - newRange * cursor;
      chart.options.scales.x.min = newMin;
      chart.options.scales.x.max = newMin + newRange;
      chart.update('none');
    }, { passive: false });
    let drag = null;
    on('pointerdown', e => {
      if (e.button !== 0) return;
      const xs = chart.scales.x;
      if (!xs) return;
      drag = { startX: e.clientX, startMin: xs.min };
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      canvas.style.cursor = 'grabbing';
    });
    on('pointermove', e => {
      if (!drag) return;
      const xs = chart.scales.x;
      if (!xs || !(xs.max - xs.min)) return;
      const dx = (e.clientX - drag.startX) / canvas.clientWidth * (xs.max - xs.min);
      const newMin = drag.startMin - dx;
      chart.options.scales.x.min = newMin;
      chart.options.scales.x.max = newMin + (xs.max - xs.min);
      chart.update('none');
    });
    on('pointerup', () => {
      drag = null;
      canvas.style.cursor = '';
    });
    on('pointercancel', () => {
      drag = null;
      canvas.style.cursor = '';
    });
    on('dblclick', resetZoom);
    canvas.title = 'scroll to zoom · drag to pan · double-click to reset';
  }

  function makeChart(id, label, color) {
    const canvas = document.getElementById(id);
    if (!canvas) return null;
    // Issue #186: defensivo — app.js roda com defer após o Chart.js, mas se o
    // CDN falhar (offline/blocked) o boot não pode crashar. Null é tratado
    // pelos call sites (mesma convenção do canvas ausente).
    if (typeof Chart === 'undefined') return null;
    const ctx = canvas.getContext('2d');
    const cfg = CHART_METRICS[id];
    // Human-readable Y ticks: hashrate/pool render fmt.hashrate (TH/s), best
    // diff/net render fmt.diff — raw 4.7e12 / 1.26e14 labels were unreadable.
    const isHrAxis = cfg && (cfg.chart === 'hashrate' || cfg.chart === 'pool');
    const isDiffAxis = cfg && (cfg.chart === 'bestdiff' || cfg.chart === 'net');
    const yTickCb = isHrAxis ? (v) => fmt.hashrate(v) : isDiffAxis ? (v) => fmt.diff(v) : undefined;
    // P0-5 audit: the share-difficulty histogram was rendered as a line chart
    // with pointRadius 0 + fill alpha 0.1 — with a handful of shares the
    // series was effectively invisible ("empty graph" despite 13+ shares).
    // Histograms belong on bars: one visible column per difficulty bucket.
    const isHistogram = cfg && cfg.chart === 'share_dist';
    const datasets = [
      isHistogram
        ? { label, data: [], borderColor: color, backgroundColor: color.replace(')', ',0.55)').replace('rgb','rgba'), borderWidth: 1, maxBarThickness: 34 }
        : { label, data: [], borderColor: color, backgroundColor: color.replace(')', ',0.1)').replace('rgb','rgba'), fill: true, tension: 0.4, pointRadius: 0 },
    ];
    // Fase 2.1: moving-average overlay (dashed, no fill) on time series
    if (!isHistogram) {
      datasets.push({ label: label + ' · SMA', data: [], borderColor: 'rgba(234,234,235,0.55)', backgroundColor: 'transparent', borderDash: [5, 3], fill: false, tension: 0.4, pointRadius: 0, borderWidth: 1.5 });
    }
    // Fase 2.1: share-volume bar overlay (2nd y-axis, right) on hashrate
    if (cfg && cfg.chart === 'hashrate') {
      datasets.push({ type: 'bar', label: 'Shares/min', data: [], yAxisID: 'y1', backgroundColor: 'rgba(6,214,240,0.14)', borderColor: 'rgba(6,214,240,0.35)', borderWidth: 1, order: 3 });
    }
    const chart = new Chart(ctx, {
      type: isHistogram ? 'bar' : 'line',
      data: { labels: [], datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: { ticks: { color: cssVar('--text-tertiary'), maxTicksLimit: 8, font: { family: 'JetBrains Mono, monospace', size: 10 } }, grid: { color: 'rgba(94,89,82,0.14)' } },
          y: { ticks: { color: cssVar('--text-tertiary'), font: { family: 'JetBrains Mono, monospace', size: 10 }, ...(yTickCb ? { callback: yTickCb } : {}) }, grid: { color: 'rgba(94,89,82,0.14)' } },
          y1: { position: 'right', display: false, grid: { drawOnChartArea: false }, ticks: { color: cssVar('--brand'), font: { family: 'JetBrains Mono, monospace', size: 10 } } },
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(17,18,20,0.94)',
            borderColor: 'rgba(255,255,255,0.08)',
            borderWidth: 1,
            titleColor: cssVar('--text-primary'),
            bodyColor: cssVar('--text-secondary'),
            padding: 10,
            boxPadding: 4,
            usePointStyle: true,
            font: { family: 'JetBrains Mono, monospace', size: 11 },
          },
        },
      },
      plugins: [chartEventAnnotationsPlugin, {
        id: 'dashboardZoomCleanup',
        afterDestroy(chart) {
          if (chart._zoomController) chart._zoomController.abort();
        },
      }],
    });
    if (!isHistogram) _attachChartZoom(chart);
    return chart;
  }

  function _releaseDashboardChart(id) {
    const chart = charts[id];
    delete charts[id];
    _chartRequest[id] = (_chartRequest[id] || 0) + 1;
    if (chart && chart.canvas) chart.destroy();
  }

  function _ensureDashboardChart(id) {
    const canvas = document.getElementById(id);
    if (charts[id] && (charts[id].canvas !== canvas ||
        (typeof Chart !== 'undefined' && Chart.getChart(canvas) !== charts[id]))) {
      _releaseDashboardChart(id);
    }
    if (!canvas || typeof Chart === 'undefined') return null;
    if (!charts[id]) {
      const cfg = CHART_METRICS[id];
      charts[id] = Chart.getChart(canvas) || makeChart(id, cfg.label, cfg.color);
    }
    return charts[id];
  }

  async function loadChart(id, metric, range) {
    _chartRange[id] = range || '1h';
    return loadChartData(id);
  }

  function initCharts() {
    Object.keys(CHART_METRICS).forEach(_ensureDashboardChart);
  }

  // Fase 2.1: clear any manual zoom/pan state so the chart renders the full
  // window again (used when switching ranges or pressing the ⟲ button).
  // Only re-renders when zoom state actually existed (cheap no-op otherwise).
  function _resetChartZoom(chart) {
    if (!chart || !chart.options || !chart.options.scales || !chart.options.scales.x) return;
    const hadZoom = chart.options.scales.x.min !== undefined || chart.options.scales.x.max !== undefined;
    delete chart.options.scales.x.min;
    delete chart.options.scales.x.max;
    if (hadZoom) chart.update('none');
  }

  function bindChartRanges() {
    document.querySelectorAll('.chart-range').forEach(row => {
      const target = row.dataset.target;
      // Only real range chips carry data-range; the ⟲ reset button (data-zoom-reset)
      // is bound separately below so it is never treated as a range.
      row.querySelectorAll('button[data-range]').forEach(btn => {
        btn.addEventListener('click', () => {
          row.querySelectorAll('button[data-range]').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          // Fase 2.2: use the BACKEND chart names (hashrate|pool|bestdiff|net).
          // Passing DB column names (worker_hashrate etc.) made every range
          // click fetch an unknown chart and render the panel blank.
          const metricMap = { 'chart-hashrate': 'hashrate', 'chart-pool': 'pool', 'chart-bestdiff': 'bestdiff', 'chart-net': 'net' };
          // Switching ranges resets any manual zoom/pan from the old window.
          _resetChartZoom(charts[target]);
          loadChart(target, metricMap[target] || target.replace('chart-',''), btn.dataset.range);
        });
      });
    });
    // Fase 2.1: explicit ⟲ reset-zoom buttons in each chart toolbar.
    document.querySelectorAll('[data-zoom-reset]').forEach(btn => {
      btn.addEventListener('click', () => {
        _resetChartZoom(charts[btn.dataset.zoomReset]);
      });
    });
  }
  // Latest dashboard snapshot received via polling/SSE. Terminal commands
  // (status/workers/price) read this instead of fetching /api/snapshot,
  // which internally triggers external hashrate-market offers and can take
  // >1s — the E2E terminal tests only wait 1000ms after Enter.
  let _lastSnapshot = null;

  // → domínio Terminal/SSE extraído para `static/src/39-terminal.js` (RFC 478, Issue 529)

// ══════════════════════════════════════════════════════════════════════
  // POLLING
  // ══════════════════════════════════════════════════════════════════════



  function updateNextPoll() {
    nextPollAt = Date.now() + POLL_MS;
    if (dom.nextPoll) dom.nextPoll.textContent = `${Math.ceil(POLL_MS/1000)}s`;
  }

  // ── Clock ──
  let _freshnessClockUpdatedAt = 0;
  function updateClock() {
    if (dom.clock) dom.clock.textContent = new Date().toLocaleTimeString();
    // Age continues to increase even when every network request fails.
    // Reuse the clock; no additional polling, chart rendering or timer.
    if (_lastSnapshot && Date.now() - _freshnessClockUpdatedAt >= 5000) {
      _freshnessClockUpdatedAt = Date.now();
      renderSnapshotFreshness(_lastSnapshot);
      renderTopbarMetrics(_lastSnapshot);
      renderOperationalOverview(_lastSnapshot, _operationalFleetData, _operationalFleetError);
    }
  }

  function applyFullSnapshot(snap) {
    if (!snap || typeof snap !== 'object' || Array.isArray(snap) ||
        !Number.isFinite(snap.ts) || snap.ts < 0) throw new Error('Invalid snapshot timestamp');
    const timestamp = snap.ts > 1e11 ? snap.ts / 1000 : snap.ts;
    const previousTs = _lastSnapshot && _lastSnapshot.ts;
    const previous = previousTs > 1e11 ? previousTs / 1000 : previousTs;
    // Poll and SSE share one full-snapshot contract. Equal timestamps may
    // contain updates produced within the same second and remain valid.
    if (Number.isFinite(previous) && timestamp < previous) return false;
    _lastSnapshot = snap;
    render(snap);
    return true;
  }

  // ── Snapshot fetch dedup ──
  // Guards against concurrent /api/snapshot fetches (e.g. rapid market-module
  // activations each firing fetchSnapshot) so render() never runs twice in
  // parallel with two different snapshots. The poll loop and manual refreshes
  // both go through fetchSnapshot, so this keeps a single in-flight fetch.
  let _snapshotFetching = false;
  async function fetchSnapshot() {
    if (_snapshotFetching) return;
    _snapshotFetching = true;
    try {
      // authFetch carries the signed-in account: a plain fetch is anonymous,
      // which on an open self-host instance returns the OPERATOR's snapshot.
      const r = await (typeof authFetch === 'function' ? authFetch('/api/snapshot') : fetch('/api/snapshot'));
      if (!r.ok) throw new Error('snapshot failed');
      const snap = await r.json();
      if (applyFullSnapshot(snap)) fetchAxeFleet();
      updateNextPoll();
    } catch (e) {
      // Sev-1 (UI audit 2026-08): a failed first fetch must NEVER leave the
      // boot skeletons stuck — the old code only logged, so a fetch failure
      // (network, rate limit on mobile) froze the whole dashboard in a
      // skeleton overlay with the status bar stuck at INIT. Hide on EVERY
      // outcome; the panels then show their honest empty/error state.
      hideSkeletons();
      logMessage('ERROR', e.message, 'WARN');
    }
    finally { _snapshotFetching = false; }
  }
  // ── KPI Cards render ──
  function renderKpiCards(snap) {
    if (!snap) return;
    var w = snap.worker || {};
    var pool = snap.pool || {};
    var prox = snap.proximity || {};
    var workers = snap.all_workers || [];
    const shareScope = document.getElementById('console-shares-scope');
    if (shareScope) shareScope.textContent = prox.share_rate_hourly > 0 ? 'estimativa por hora' : prox.live_calc?.session_totals?.shares_so_far > 0 ? 'sessão observada' : 'sem contagem informada';

    if (dom.kpiHashrate) dom.kpiHashrate.textContent = fmt.hashrate(w.hashrate);
    if (dom.kpiBestdiff) dom.kpiBestdiff.textContent = fmt.diff(w.bestDifficulty || w.best_diff);
    if (dom.kpiPoolhr) dom.kpiPoolhr.textContent = fmt.hashrate(pool.hashrate);

    // Share rate — from active workers or timeline
    if (dom.kpiShares) {
      var sharesCount = prox.live_calc?.session_totals?.shares_so_far || 0;
      var shareRate = prox.share_rate_hourly || 0;
      if (shareRate > 0) {
        dom.kpiShares.textContent = shareRate.toFixed(0) + '/h';
      } else if (sharesCount > 0) {
        dom.kpiShares.textContent = sharesCount + ' total';
      } else {
        dom.kpiShares.textContent = '\u2014';
      }
    }
  }
  // → domínio Billing/Auth extraído para `static/src/38-billing-auth.js` (RFC 478, Issue 545)

  // ── Theme Toggle ─────────────────────────────────────────────────────
  // Persists the light/dark preference and toggles the <html data-theme>
  // attribute consumed by the CSS :root[data-theme='light'] selectors.
  // Dark = attribute absent (null) — matches the E2E theme test assertions.
  const THEME_STORAGE_KEY = '_cypher65_theme';

  function themeApply(pref) {
    const isLight = pref === 'light';
    const root = document.documentElement;
    if (isLight) root.setAttribute('data-theme', 'light');
    else root.removeAttribute('data-theme');
  }

  function themeCurrent() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }

  function themeToggle() {
    const next = themeCurrent() === 'light' ? 'dark' : 'light';
    themeApply(next);
    try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch (e) { /* storage unavailable */ }
    const btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.innerHTML = next === 'light' ? _ic('moon', 14) : _ic('sun', 14);
      btn.title = next === 'light' ? 'Switch to dark theme' : 'Switch to light theme';
    }
  }

  function initThemeToggle() {
    // Apply persisted preference on boot (fresh sessions default to dark).
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      themeApply(saved === 'light' ? 'light' : 'dark');
    } catch (e) { /* storage unavailable */ }
    const btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.addEventListener('click', function() { themeToggle(); });
      btn.innerHTML = themeCurrent() === 'light' ? _ic('moon', 14) : _ic('sun', 14);
    }
  }

  // → domínios Wallet crypto (R3) e Support (R20) extraídos para `static/src/37-wallet-support.js` (RFC 478, Issue 551)

  // ── decode HTML entities (reverse of escapeHtml) ────────────────────
  function decodeHtmlEntities(s) {
    if (!s) return '';
    var txt = document.createElement('textarea');
    txt.innerHTML = String(s);
    return txt.value;
  }

  // ── normalize worker name: decode HTML + trim + lowercase ───────────
  function normalizeWorkerName(s) {
    return decodeHtmlEntities(String(s || '')).trim().toLowerCase();
  }

  // ── Professional value transition ──
  function smoothUpdate(el, newText) {
    if (!el) return;
    const old = el.textContent;
    if (old !== newText && old !== '\u2014' && newText !== '\u2014') {
      el.classList.remove('value-flash'); void el.offsetWidth; el.classList.add('value-flash');
    }
    el.textContent = newText;
  }

  // ── Count-up animation ──
  const _countUpState = new WeakMap();
  function _parseNum(txt) { if (!txt) return NaN; const m = String(txt).match(/([\d.,]+)/); if (!m) return NaN; return parseFloat(m[1].replace(/,/g, '')); }
  function countUpValue(el, targetText, durationMs) {
    durationMs = durationMs || 420;
    if (!el) return;
    const existing = _countUpState.get(el);
    if (existing && existing.raf != null) cancelAnimationFrame(existing.raf);
    _countUpState.delete(el);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = targetText; return; }
    const num = _parseNum(targetText);
    if (isNaN(num)) { el.textContent = targetText; return; }
    const prefix = String(targetText).replace(/^([^\d]*).*/, '$1');
    const suffix = String(targetText).replace(/^.*?([^\d]*)$/, '$1');
    const decimals = (String(targetText).match(/\.(\d+)/) || ['', ''])[1].length;
    const start = performance.now();
    const from = isNaN(_parseNum(el.textContent)) ? 0 : _parseNum(el.textContent);
    const state = { raf: null };
    _countUpState.set(el, state);
    const step = () => {
      if (_countUpState.get(el) !== state) return;
      const t = Math.min(1, (performance.now() - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const current = from + (num - from) * eased;
      el.textContent = prefix + current.toFixed(decimals) + suffix;
      if (t < 1) state.raf = requestAnimationFrame(step);
      else { el.textContent = targetText; _countUpState.delete(el); }
    };
    state.raf = requestAnimationFrame(step);
  }

  // ── Skeleton loading (design-motion-principles) ──
  let _skeletonsHidden = false;
  // Shape set per container kind — header line + rows (chart/KPI variants).
  function _skelShapes(kind) {
    if (kind === 'kpi') return ['skel--kpi','skel--kpi','skel--kpi','skel--kpi'];
    if (kind === 'chart') return ['skel--chart','skel--line w-60','skel--line w-40'];
    if (kind === 'table') return ['skel--row','skel--row','skel--row','skel--row w-80','skel--row w-60'];
    return ['skel--line w-40','skel--line w-90','skel--line w-70','skel--line w-50'];
  }
  function _skelKind(p) {
    const id = (p && p.id) || '';
    if (p && p.classList.contains('kpi-row')) return 'kpi';
    if (id.indexOf('chart') !== -1 || id.indexOf('trend') !== -1) return 'chart';
    if (id.indexOf('market') !== -1) return 'table';  // offers grid dominates the panel
    if (id.indexOf('table') !== -1 || (p && p.classList.contains('rentals-list'))) return 'table';
    return '';
  }
  // Build a skeleton overlay INSIDE a container (used both at boot and for
  // lazy module loads). Decorative only — pointer-events:none, aria-hidden.
  function _skelBuild(container, kind) {
    if (container.querySelector('.skel-overlay')) return;
    const ov = document.createElement('div');
    ov.className = 'skel-overlay';
    ov.setAttribute('aria-hidden', 'true');
    _skelShapes(_skelKind(container) || kind).forEach(function (cls) {
      const s = document.createElement('div'); s.className = 'skel ' + cls;
      ov.appendChild(s);
    });
    container.appendChild(ov);
  }
  function skelShow(container, kind) { if (container) _skelBuild(container, kind); }

  // ── Flicker dedup (audit 18-Ago) ────────────────────────────────────────
  // renderMarketGrid / renderTerminalEvents / renderLeaderboard etc. wrote
  // innerHTML on EVERY 15s snapshot even when the rendered content was
  // byte-identical — destroying/recreating rows every poll ("infinite
  // blinking"). Same root cause the Command Center had (_lastCcKey fix);
  // generalize it: skip the DOM write when the serialized HTML matches the
  // last write for that element. WeakMap keyed by element keeps zero state
  // on window and auto-GCs. Returns true when the write happened.
  const _lastSetHtml = new WeakMap();
  function setHtmlIfChanged(el, html) {
    if (!el || typeof el.innerHTML !== 'string') return false;
    if (_lastSetHtml.get(el) === html) return false;
    _lastSetHtml.set(el, html);
    el.innerHTML = html;
    return true;
  }

  function skelHide(container) {
    if (!container) return;
    const ov = container.querySelector('.skel-overlay');
    if (ov) { ov.remove(); }
  }
  // Skeleton around an async load: show → await → hide. Reused by manual
  // refresh buttons and module re-activation when the panel is empty, so the
  // shimmer is identical to the boot skeleton (transform-only, Emil <300ms).
  function skelRefresh(container, kind, p) {
    if (!container) return Promise.resolve(p);
    skelShow(container, kind);
    return Promise.resolve(p).then(
      function (v) { skelHide(container); return v; },
      function (e) { skelHide(container); throw e; }
    );
  }
  function showSkeletons() {
    document.querySelectorAll('.panel').forEach(p => _skelBuild(p, ''));
    // KPI row is the most prominent loading surface — give it KPI-shaped
    // blocks too (review fix: the kpi branch was previously dead code).
    document.querySelectorAll('#kpi-row').forEach(k => _skelBuild(k, 'kpi'));
  }
  function hideSkeletons() {
    document.querySelectorAll('.skel-overlay').forEach(o => o.remove());
    _skeletonsHidden = true;
  }

  // ── Button loading state ──
  function setBtnLoading(btn, on) {
    if (!btn) return;
    btn.classList.toggle('is-loading', on);
    btn.disabled = on;
  }

  // ── Modal exit (Jakub: exit subtler than enter) ──
  // Add .modal--closing, wait for the 120ms fade, then drop .modal--open.
  // Pending close timers are tracked per-modal so a rapid reopen cancels the
  // exit (review fix: close → reopen within 140ms must not force-close).
  const _modalCloseTimers = new Map();
  function closeModalAnimated(modal) {
    if (!modal || !modal.classList.contains('modal--open')) return;
    if (_modalCloseTimers.has(modal)) return;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    modal.classList.add('modal--closing');
    const timer = setTimeout(function () {
      _modalCloseTimers.delete(modal);
      modal.classList.remove('modal--closing');
      modal.classList.remove('modal--open');
    }, reduce ? 0 : 140);
    _modalCloseTimers.set(modal, timer);
  }
  // Open helper: cancels any pending close + clears the exit class so a modal
  // reopened mid-exit animates in (not out). Pure add otherwise.
  function openModalAnimated(modal) {
    if (!modal) return;
    const t = _modalCloseTimers.get(modal);
    if (t) { clearTimeout(t); _modalCloseTimers.delete(modal); }
    modal.classList.remove('modal--closing');
    modal.classList.add('modal--open');
  }

  // ══════════════════════════════════════════════════════════════════════
  // RENDER FUNCTIONS
  // ══════════════════════════════════════════════════════════════════════

  // → domínio Dashboard/render() extraído para `static/src/39b-dashboard.js` (RFC 478, Issue 561)

  // → domínio Dashboard/render() extraído para `static/src/39b-dashboard.js` (RFC 478, Issue 561)

  // → domínio Automations/Alerts/Auto-Pilot/Decision Matrix extraído para `static/src/41-automations.js` (RFC 478, Issue 540)

  function applyLiveMetrics(live) {
    const patch = liveMetricsPatch(live);
    const hr = document.getElementById('tbar-hr');
    if (hr) hr.textContent = patch.hashrateText;
    const temp = document.getElementById('tbar-temp');
    if (temp) temp.textContent = patch.tempText;
    if (dom.mHashrate) dom.mHashrate.textContent = patch.hashrateText;
    if (dom.hudHashrate) dom.hudHashrate.textContent = patch.hashrateText;
    if (dom.pHashrate) dom.pHashrate.textContent = patch.poolHashrateText;
    renderSnapshotFreshness({ ts: live && live.ts });
  }

  // → domínio Dashboard/render() extraído para `static/src/39b-dashboard.js` (RFC 478, Issue 561)

  // → domínio Terminal/SSE extraído para `static/src/39-terminal.js` (RFC 478, Issue 529)

  // → domínio Probability/Block Model extraído para `static/src/42-probability.js` (RFC 478, Issue 542)

  // → domínio Automations/Alerts/Auto-Pilot/Decision Matrix extraído para `static/src/41-automations.js` (RFC 478, Issue 540)

  // ── Braiins spot buy modal (real money — explicit confirm only) ───────
  let _braiinsBuyQuote = null;   // last /quote payload
  let _braiinsBuyOrderId = '';   // idempotency key, regenerated per modal session
  let _braiinsBuyBalance = null; // {available_sat,...} or null (unknown/failed)

  function _braiinsBuyModal() { return document.getElementById('braiins-buy-modal'); }

  function _braiinsBuySet(id, v) { const e = document.getElementById(id); if (e) e.textContent = v; }

  function openBraiinsBuyModal(prefill) {
    const modal = _braiinsBuyModal();
    if (!modal) return;
    // Reset the form + status on every open (never carry a stale bid).
    ['braiins-buy-th', 'braiins-buy-amount', 'braiins-buy-stratum',
     'braiins-buy-identity', 'braiins-buy-memo', 'braiins-buy-type'].forEach(id => {
      const e = document.getElementById(id); if (e) e.value = '';
    });
    const ack = document.getElementById('braiins-buy-ack'); if (ack) ack.checked = false;
    _braiinsBuySet('braiins-buy-calc', '—');
    _braiinsBuySet('braiins-buy-status', '');
    // Reset balance display + guard (the quote below re-fills them). Classes
    // are reset too — a previous is-exceeded/is-unknown must not flash red
    // through the 'carregando…' state.
    _braiinsBuyBalance = null;
    _braiinsBuySet('braiins-buy-balance', 'saldo: carregando…');
    _syncBraiinsBalanceClass('loading');
    const submit = document.getElementById('braiins-buy-submit');
    if (submit) submit.disabled = true;
    openModalAnimated(modal);
    _braiinsBuyOrderId = 'c65-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    // 'comprar agora' prefill: derive TH + budget from the arbitrage signal's
    // CURRENT market price (e.g. 1000 TH/s ≈ 1 PH/s × ~24h at that price), so
    // the user only adds their stratum + typed confirmation. The live quote
    // below still wins for the actual bid price.
    const _prefillPrice = (prefill && prefill.price_sats_per_thh > 0)
      ? prefill.price_sats_per_thh : 0;
    if (_prefillPrice > 0) {
      // TH prefill: explicit override > tenant's typical order size
      // (suggested_th from the arbitrage signal) > 1000 TH default.
      const th = prefill.th || prefill.suggested_th || 1000;
      const amount = Math.max(1000, Math.round(_prefillPrice * th * 24 / 1000) * 1000);
      const thEl = document.getElementById('braiins-buy-th'); if (thEl) thEl.value = th;
      const amtEl = document.getElementById('braiins-buy-amount'); if (amtEl) amtEl.value = amount;
    }
    _braiinsBuyCalc();
    // Load the live ask + tenant balance to prefill the quote line. When the
    // prefill came from an arbitrage signal, show THAT price explicitly so the
    // 'preço atual pré-preenchido' is visible even if the live quote fails
    // (the live ask overwrites this line on success).
    _braiinsBuySet('braiins-buy-quote', _prefillPrice > 0
      ? '⚡ pré-preenchido do sinal: ' + _prefillPrice + ' sats/TH·h · carregando cotação live…'
      : 'carregando cotação…');
    _renderBraiinsBuyUnit();
    fetch('/api/rentals/braiins/quote')
      .then(r => r.ok ? r.json() : null)
      .then(q => {
        _braiinsBuyQuote = q;
        if (!q || !q.available) {
          _braiinsBuySet('braiins-buy-quote', '⚠ ' + ((q && q.error) || 'cotação indisponível'));
          // Balance stays unknown — surface the is-unknown state (this branch
          // previously returned before _renderBraiinsBuyBalance, leaving the
          // line stuck on 'carregando…' forever).
          _renderBraiinsBuyBalance();
          return;
        }
        const bal = q.balance || {};
        const balTxt = bal.available ? (bal.available_sat != null ? Number(bal.available_sat).toLocaleString('en-US') + ' sats disponíveis' : 'saldo: verifique na conta') : ((bal.error || '') ? 'saldo indisponível (' + bal.error + ')' : '—');
        _braiinsBuySet('braiins-buy-quote',
          'ASK MENOR: ' + q.price_sats_per_thh + ' sats/TH·h · ' + q.price_sat_per_ph_day + ' sats/PH·dia · ' + balTxt);
        // Balance guard: keep the raw number so _braiinsBuyCalc can BLOCK the
        // submit when the budget exceeds the available sats.
        _braiinsBuyBalance = bal.available && bal.available_sat != null
          ? bal : null;
        _renderBraiinsBuyBalance();
        _braiinsBuyCalc();
      })
      .catch(() => _braiinsBuySet('braiins-buy-quote', '⚠ falha ao carregar cotação'));
  }

  function _syncBraiinsBalanceClass(state) {
    // Single source of truth for the balance-line state classes — called
    // from every path (open / quote ok / quote fail / calc) so the visual
    // state can never drift from the actual guard.
    //   state: 'loading' | 'known' | 'exceeded' | 'unknown'
    const el = document.getElementById('braiins-buy-balance');
    if (!el) return;
    el.classList.remove('is-known', 'is-exceeded', 'is-unknown');
    if (state === 'known') el.classList.add('is-known');
    else if (state === 'exceeded') el.classList.add('is-exceeded');
    else if (state === 'unknown') el.classList.add('is-unknown');
  }

  function _renderBraiinsBuyBalance() {
    const bal = _braiinsBuyBalance;
    if (bal) {
      const sat = Number(bal.available_sat) || 0;
      _braiinsBuySet('braiins-buy-balance', 'SALDO DISPONÍVEL: ' + sat.toLocaleString('en-US') + ' sats');
      _syncBraiinsBalanceClass('known');
      _braiinsBuyCalc();  // re-evaluate the guard when balance arrives
    } else {
      _braiinsBuySet('braiins-buy-balance', 'saldo: indisponível — verifique sua chave Braiins no Settings');
      _syncBraiinsBalanceClass('unknown');
    }
  }

  function _renderBraiinsBuyUnit() {
    // Live pricing unit + F7 bid cap (GET /api/rentals/braiins/market) — shows
    // the account's unit next to the quote and the active-bid count against
    // max_bids_per_subaccount (N/M), so a non-PH/day account AND a cap
    // situation are visible before any money moves. Never blocks the modal:
    // on failure the chip stays '—' (the 400 fail-closed in
    // create_braiins_bid is the guard).
    const el = document.getElementById('braiins-buy-unit');
    if (!el) return;
    _braiinsBuySet('braiins-buy-unit', 'unit: —');  // reset on every open — never carry a stale unit
    el.classList.remove('is-active', 'is-danger');
    fetch('/api/rentals/braiins/market')
      .then(r => (r.ok ? r.json() : null))
      .then(m => {
        const hr = m && m.market && m.market.hr_unit;
        if (!hr) return;
        const maxBids = m.market.max_bids_per_subaccount;
        const active = m.active_bids_count;
        let txt = 'unit: ' + hr;
        if (maxBids != null) {
          txt += ' · bids ' + (active != null ? active : '?') + '/' + maxBids;
        }
        el.textContent = txt;
        el.classList.add('is-active');
        // At the cap: the submit would 400 (F7) — surface it in red.
        if (maxBids != null && active != null && active >= maxBids) {
          el.classList.add('is-danger');
        }
      })
      .catch(() => {});
  }

  function _braiinsBuyCalc() {
    const th = parseFloat(document.getElementById('braiins-buy-th')?.value) || 0;
    const amount = parseInt(document.getElementById('braiins-buy-amount')?.value, 10) || 0;
    const q = _braiinsBuyQuote;
    let out = '—';
    if (q && q.available && th > 0) {
      const ph = th / 1000;
      // At the cheapest ask, how long does the budget last (TH·h / TH = h)?
      const thh = amount > 0 && q.price_sats_per_thh > 0 ? amount / q.price_sats_per_thh : 0;
      const hours = thh > 0 && th > 0 ? thh / th : 0;
      out = th.toLocaleString('en-US') + ' TH/s = ' + ph.toLocaleString('en-US', { maximumFractionDigits: 3 }) + ' PH/s';
      if (amount > 0 && hours > 0) {
        out += ' · budget cobre ~' + (hours >= 1 ? Math.round(hours) + 'h' : Math.round(hours * 60) + 'min') + ' de hashrate';
      }
    }
    // Balance guard: budget > available sats → warn + keep submit BLOCKED.
    const bal = _braiinsBuyBalance;
    const balSat = bal ? (Number(bal.available_sat) || 0) : null;
    const exceeded = balSat != null && amount > balSat;
    if (exceeded) {
      out += ' · ⚠ budget EXCEDE o saldo em ' + (amount - balSat).toLocaleString('en-US') + ' sats';
      // Sync BOTH ways: when the user lowers the budget back under the
      // balance the class must clear, not linger red forever.
      _syncBraiinsBalanceClass('exceeded');
    } else if (balSat != null) {
      _syncBraiinsBalanceClass('known');
    }
    _braiinsBuySet('braiins-buy-calc', out);
    // Enable only when: live quote present, hashrate > 0, budget + stratum
    // present, budget ≤ available balance, ack checked, typed COMPRAR. A
    // missing quote (network down / no ask) BLOCKS the order — never bid
    // blind with real money.
    const quoteOk = !!(q && q.available);
    const typed = (document.getElementById('braiins-buy-type')?.value || '').trim().toUpperCase() === 'COMPRAR';
    const ack = document.getElementById('braiins-buy-ack')?.checked || false;
    const stratum = (document.getElementById('braiins-buy-stratum')?.value || '').trim();
    const identity = (document.getElementById('braiins-buy-identity')?.value || '').trim();
    const submit = document.getElementById('braiins-buy-submit');
    if (submit) submit.disabled = !(quoteOk && th > 0 && amount >= 1000 && !exceeded && stratum && identity && typed && ack);
    // F4 hint: worker identity is REQUIRED (Braiins contract) — never leave
    // the operator guessing why the button is dead. Set when missing, and
    // CLEAR the hint once filled (stale-hint bug: the status must not keep
    // saying "informe a worker identity" after the field is filled).
    if (!identity && th > 0 && stratum) {
      const cur = document.getElementById('braiins-buy-status')?.textContent || '';
      if (!cur) _braiinsBuySet('braiins-buy-status', 'informe a worker identity (user.worker) para liberar a compra');
    } else if (identity) {
      const cur = document.getElementById('braiins-buy-status')?.textContent || '';
      if (cur.includes('worker identity')) _braiinsBuySet('braiins-buy-status', '');
    }
  }

  async function submitBraiinsBid() {
    const submit = document.getElementById('braiins-buy-submit');
    setBtnLoading(submit, true);
    _braiinsBuySet('braiins-buy-status', 'enviando ordem…');
    try {
      const th = parseFloat(document.getElementById('braiins-buy-th')?.value) || 0;
      const amount = parseInt(document.getElementById('braiins-buy-amount')?.value, 10) || 0;
      const body = {
        speed_limit_th: th,
        amount_sat: amount,
        price_sat: (_braiinsBuyQuote && _braiinsBuyQuote.price_sat_per_ph_day) || 0,
        upstream_url: (document.getElementById('braiins-buy-stratum')?.value || '').trim(),
        upstream_identity: (document.getElementById('braiins-buy-identity')?.value || '').trim(),
        memo: (document.getElementById('braiins-buy-memo')?.value || '').trim(),
        cl_order_id: _braiinsBuyOrderId,
      };
      // Server-side two-phase safety: validate a read-only preview first, then
      // bind the one-time confirmation token to this exact payload. The same
      // client order id is also the persistent idempotency key.
      _braiinsBuySet('braiins-buy-status', 'validando ordem (dry-run)…');
      const previewResponse = await authFetch('/api/rentals/braiins/bid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, dry_run: true }),
      });
      const preview = await previewResponse.json().catch(() => ({}));
      if (!previewResponse.ok || !preview.success || !preview.confirmation_token) {
        _braiinsBuySet('braiins-buy-status', '⚠ ' + (preview.error || 'dry-run rejeitado'));
        setBtnLoading(submit, false);
        return;
      }
      _braiinsBuySet('braiins-buy-status', 'dry-run aprovado · enviando uma única ordem…');
      const r = await authFetch('/api/rentals/braiins/bid', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': _braiinsBuyOrderId,
        },
        body: JSON.stringify({
          ...body,
          dry_run: false,
          confirmation_token: preview.confirmation_token,
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.success) {
        setBtnLoading(submit, false);
        _braiinsBuySet('braiins-buy-status', '✅ ordem enviada — id ' + (data.bid && data.bid.id ? data.bid.id : 'confirmada na Braiins'));
        // Conversion telemetry is recorded SERVER-SIDE on bid success
        // (single source of truth — no double counting).
      } else if (data.state === 'unknown' || data.reconciliation?.state === 'unknown') {
        _braiinsBuySet('braiins-buy-status', '⚠ resultado desconhecido — NÃO tente novamente; reconcilie com a Braiins');
        setBtnLoading(submit, false);
      } else {
        _braiinsBuySet('braiins-buy-status', '⚠ ' + (data.error || 'falha ao enviar ordem'));
        setBtnLoading(submit, false);
      }
    } catch (e) {
      _braiinsBuySet('braiins-buy-status', '⚠ erro de rede ao enviar ordem');
      setBtnLoading(submit, false);
    }
  }

  function _initBraiinsBuyModal() {
    const modal = _braiinsBuyModal();
    if (!modal) return;
    modal.addEventListener('click', (e) => {
      if (e.target.matches('[data-close]') || e.target === modal) closeModalAnimated(modal);
    });
    ['braiins-buy-th', 'braiins-buy-amount', 'braiins-buy-stratum', 'braiins-buy-identity', 'braiins-buy-type']
      .forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', _braiinsBuyCalc);
      });
    const ack = document.getElementById('braiins-buy-ack');
    if (ack) ack.addEventListener('change', _braiinsBuyCalc);
    const submit = document.getElementById('braiins-buy-submit');
    if (submit) submit.addEventListener('click', submitBraiinsBid);
  }
  _initBraiinsBuyModal();

  // ── AI Operator render ──
  let _aiInited = false;
  function renderAiOperator(snap) {
    if (!_aiInited) {
      _aiInited = true;
      _initAiChat();
    }

    // Update context sidebar
    const w = snap.worker || {};
    const net = snap.network || {};
    const fleet = snap.axe_fleet || [];
    const prox = snap.proximity || {};

    document.getElementById('ai-ctx-status') && (document.getElementById('ai-ctx-status').textContent = snap.worker ? (snap.worker.hashrate ? 'ONLINE' : 'IDLE') : 'OFFLINE');
    document.getElementById('ai-ctx-hr') && (document.getElementById('ai-ctx-hr').textContent = fmt.hashrate(w.hashrate));
    document.getElementById('ai-ctx-best') && (document.getElementById('ai-ctx-best').textContent = fmt.diff(w.bestDifficulty));
    document.getElementById('ai-ctx-net') && (document.getElementById('ai-ctx-net').textContent = fmt.diff(net.difficulty));
    // Real-user audit: Net HR / Height / Price were never populated — the
    // CONTEXT sidebar showed "—" for three of nine rows forever. Same
    // sources the status bar uses (network.hashrate, network.height,
    // btc_price.usd).
    document.getElementById('ai-ctx-nethr') && (document.getElementById('ai-ctx-nethr').textContent = fmt.hashrate(net.hashrate));
    document.getElementById('ai-ctx-net-height') && (document.getElementById('ai-ctx-net-height').textContent = net.height ? '#' + net.height : '—');
    const btcUsdCtx = (snap.btc_price && snap.btc_price.usd) || (net.btc_usd) || null;
    document.getElementById('ai-ctx-price') && (document.getElementById('ai-ctx-price').textContent = btcUsdCtx ? '$' + Number(btcUsdCtx).toLocaleString() : '—');
    document.getElementById('ai-ctx-fleet') && (document.getElementById('ai-ctx-fleet').textContent = fleet.length + ' devices');
    document.getElementById('ai-ctx-pblock') && (document.getElementById('ai-ctx-pblock').textContent = prox.chance_per_share_pct ? (Number(prox.chance_per_share_pct) * 100).toFixed(6) + '%' : '—');

    // ── Auto-Pilot armed state (server truth from snapshot) → toggle UI ──
    const ap = snap.auto_pilot || {};
    _apSetUi(!!ap.armed);
    _initAutoPilotToggle();
    _initAutoPilotAutoToggle();
    _initAutoPilotAdvisory();
    _initAutoPilotDryRun();
  }

  // → domínio Automations/Alerts/Auto-Pilot/Decision Matrix extraído para `static/src/41-automations.js` (RFC 478, Issue 540)

  function _initAiChat(suffix = '') {
    const input = document.getElementById('ai-input' + suffix);
    const send = document.getElementById('ai-send' + suffix);
    const clear = document.getElementById('ai-clear' + suffix);
    const messages = document.getElementById('ai-messages' + suffix);
    if (!input || !send || !messages) return;

    const responses = {
      'hashrate': 'Current hashrate is **{hr}**. This is the speed at which your miners are computing SHA-256 hashes. To improve: add more ASICs, optimize your fleet, or rent hashpower from the market.',
      'temperature': 'Monitoring fleet temperature is critical. Keep ASICs below 75°C for optimal lifespan. Check the Axe Fleet panel for per-device telemetry.',
      'probability': 'Block finding probability depends on your hashrate vs the network difficulty. Currently {pblock}. With solo mining, each share is an independent lottery ticket.',
      'difficulty': 'Network difficulty adjusts every 2016 blocks. Your best difficulty is historical context only; it is not progress toward a block.',
      'best diff': 'Best difficulty is the highest observed share difficulty. It is historical context, not progress, and does not change the next-hash odds.',
      'market': 'Hashrate market data shows rental prices from various providers. Compare costs and expected value before renting hashpower.',
      'fleet': 'Your fleet dashboard shows {fleet} devices. Each device reports hashrate, temperature, power draw, and shares. Monitor for anomalies.',
      'profitability': 'Scenario economics uses the current hashrate, difficulty, configured costs and BTC price. It is a constant-input estimate, not a profit promise.',
      'hello': 'I\'m CYPHER AI, your mining operations intelligence. Ask me about your fleet, probability calculations, market opportunities, or mining metrics.',
    };

    function addMessage(role, content) {
      const div = document.createElement('div');
      div.className = 'ai-msg ai-msg--' + role;
      div.innerHTML = '<div class="ai-msg__header">' + (role === 'user' ? 'You' : '◆ CYPHER AI') + '</div><div class="ai-msg__content">' + content + '</div>';
      messages.appendChild(div);
      messages.scrollTop = messages.scrollHeight;
    }

    function findBestResponse(query) {
      const q = query.toLowerCase();
      const keys = Object.keys(responses);
      let bestKey = 'default';
      let bestScore = 0;
      for (const k of keys) {
        let score = 0;
        const words = k.split(' ');
        for (const w of words) { if (q.includes(w)) score += 10; }
        for (const w of q.split(' ')) { if (k.includes(w) && w.length > 2) score += 5; }
        if (score > bestScore) { bestScore = score; bestKey = k; }
      }
      if (bestScore < 5) return null;
      return bestKey;
    }

    function getResponse(query) {
      const key = findBestResponse(query);
      if (!key) {
        return 'I\'m not sure about that. Try asking about: hashrate, probability, difficulty, market, fleet, profitability, or temperature.';
      }
      let resp = responses[key] || 'Processing your query...';
      // Fill in dynamic context
      const hr = document.getElementById('ai-ctx-hr')?.textContent || '—';
      const pblock = document.getElementById('ai-ctx-pblock')?.textContent || '—';
      const fleetCt = document.getElementById('ai-ctx-fleet')?.textContent || '—';
      resp = resp.replace('{hr}', hr).replace('{pblock}', pblock).replace('{fleet}', fleetCt);
      return resp;
    }

    // PREMIUM (Issue #182): o AI real (LLM via SSE) é o recurso premium.
    // Entitled quando open mode (tudo grátis) OU tier PREMIUM — e o servidor
    // tem chave de LLM configurada (ai_configured). Senão, bot local.
    function aiCanUseReal() {
      return !!(_license.ai_configured && (_license.mode === 'open' || _license.premium));
    }

    function showPremiumCta(d) {
      logMessage('PREMIUM', (d && d.error) || 'AI Operator real é PREMIUM — upgrade necessário', 'WARN');
      openUpgradeModal();
    }

    // Streams /api/ai/query (SSE). On success morphs typingDiv into the real
    // answer; returns true when a real response was shown (text or a handled
    // provider error). False → caller falls back to the local bot.
    async function tryRealAi(text, typingDiv) {
      // Timeout: um LLM pendurado não pode deixar o indicador de typing
      // para sempre — aborta após 45s e o caller cai no bot local.
      const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      const timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 45000) : null;
      try {
        const r = await authFetch('/api/ai/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: text }),
          signal: ctrl ? ctrl.signal : undefined,
        });
        if (!r.ok) {
          if (r.status === 402) {
            const d = await r.json().catch(() => ({}));
            if (d && d.required_tier === 'premium') showPremiumCta(d);
          }
          return false;
        }
        if (!r.body || !r.body.getReader) return false;
        const reader = r.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        let acc = '';
        let sawText = false;
        let sawError = false;
        const contentEl = document.createElement('div');
        contentEl.className = 'ai-msg__content';
        typingDiv.innerHTML = '<div class="ai-msg__header">◆ CYPHER AI</div>';
        typingDiv.appendChild(contentEl);
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buf.indexOf('\n\n')) !== -1) {
            const raw = buf.slice(0, idx).trim();
            buf = buf.slice(idx + 2);
            if (!raw.startsWith('data:')) continue;
            let obj = {};
            try { obj = JSON.parse(raw.slice(5).trim()); } catch (e) { continue; }
            if (obj.type === 'text') {
              sawText = true;
              acc += obj.content || '';
              contentEl.textContent = acc;
              messages.scrollTop = messages.scrollHeight;
            } else if (obj.type === 'error') {
              sawError = true;
              contentEl.textContent = obj.message || 'AI error';
            } else if (obj.type === 'done') {
              break;
            }
          }
        }
        if (!sawText && !sawError) return false;
        return true;
      } catch (e) {
        return false;  // aborted (timeout), rede ou 5xx → fallback pro bot local
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    async function handleSend() {
      try {
        const text = input.value.trim();
        if (!text) return;
        input.value = '';
        send.disabled = true;

        addMessage('user', escapeHtml(text));

        // Show typing indicator
        const typingDiv = document.createElement('div');
        typingDiv.className = 'ai-msg ai-msg--assistant';
        typingDiv.innerHTML = '<div class="ai-msg__header">◆ CYPHER AI</div><div class="ai-typing"><span class="ai-typing__dot"></span><span class="ai-typing__dot"></span><span class="ai-typing__dot"></span></div>';
        messages.appendChild(typingDiv);
        messages.scrollTop = messages.scrollHeight;

        // Real AI (PREMIUM/open mode) ou bot local — nunca quebra o chat.
        let usedReal = false;
        if (aiCanUseReal()) {
          usedReal = await tryRealAi(text, typingDiv);
        }
        if (!usedReal) {
          // Brief processing delay (bot local)
          await new Promise(r => setTimeout(r, 200 + Math.random() * 300));
          typingDiv.remove();
          const response = getResponse(text);
          const formatted = response.replace(/\*\*(.*?)\*\*/g, '<strong style="color:var(--accent-btc)">$1</strong>');
          const age = document.getElementById('topbar-freshness')?.textContent || 'age unavailable';
          addMessage('assistant', '<strong>Local guide · no provider response.</strong> Snapshot context: ' + escapeHtml(age) + '.<br>' + formatted);
        }
      } finally {
        send.disabled = false;
      }
    }

    send.addEventListener('click', handleSend);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } });
    clear?.addEventListener('click', () => {
      messages.innerHTML = '';
      addMessage('assistant', 'Chat cleared. Ask me anything about your mining operation.');
    });
  }

  // → domínio Dashboard/render() extraído para `static/src/39b-dashboard.js` (RFC 478, Issue 561)

  // ── Settings ──
  const SETTINGS_CACHE = { data: null };
  const SETTINGS_SELECTS = { cost_mode: ['none','rental','power'], active_currency: ['USD','BRL','EUR','GBP','JPY','KRW','CNY'], webhook_min_severity: ['INFO','WARN','CRIT','GOLD','SUCCESS'], rental_auto_blacklist_grade: ['A','B','C','D','F'] };
  const SETTINGS_CHECKBOX = { show_test_alerts: true };
  // Didactic hints shown under each settings field so users configure the
  // cost model correctly (Fase: LEASE mode — rental_usd_per_th_day is the
  // rate the LENDER charges, i.e. revenue, not a plain "cost").
  // Pure builder for the Settings → webhook preview (mirrored in JS tests).
  // Shows the operator the exact JSON payload that polling fires per alert.
  function webhookPreviewPayload(severity, message, worker, address) {
    return {
      event: 'cypher65_war_room_alert',
      severity: severity || 'WARN',
      category: 'alert',
      message: message || '⚠ [WARN] exemplo de alerta — configuração de webhook do CYPHER65',
      ts: Math.floor(Date.now() / 1000),
      worker: worker || 'primary',
      address: address || '',
    };
  }

  const SETTINGS_HINTS = {
    mrr_api_key: 'MiningRigRentals API key — crie em miningrigrentals.com → My Account → API Access (gerada uma vez, junto com o secret). Destrava histórico + performance no painel RENTALS.',
    mrr_api_secret: 'MiningRigRentals API secret — par da key acima (mostrado uma vez na criação). Guarde com segurança; nunca compartilhe.',
    braiins_api_key: 'Braiins Hashpower owner token (mostrado UMA vez no registro em hashpower.braiins.com; se perder, regenere em Settings → API Tokens) — destrava bids, contratos e saldo no painel RENTALS. Header de auth: `apikey`.',
    cost_mode: 'none = no cost · rental = pay per TH/s rented · power = rig kWh cost',
    rental_usd_per_th_day: '📤 LEASE: o que VOCÊ cobra ao alugar seu hashrate (receita) · 📦 RENTAL: o que você paga para alugar hashrate. Usado no modo LEASE do Profitability.',
    power_watts: 'Consumo do rig (W) — usado para o custo de energia no modo POWER e no LEASE.',
    power_kwh_usd: 'Tarifa de eletricidade ($/kWh) — usada junto com power_watts no modo POWER e no LEASE.',
    pool_fee_pct: 'Taxa da pool (%) aplicada à receita de mineração.',
    active_currency: 'Moeda exibida nos valores fiat (USD|BRL|EUR|GBP|JPY|KRW|CNY).',
    rental_pl_alert_pct: 'ALERTA CFO: dispara webhook + push quando um aluguel FECHA com P/L econômico abaixo deste % (ex: -50). Vazio ou 0 = desativado. Como o P/L vs yield costuma ser muito negativo, use um limiar realista (ex: -90) para só alertar os piores — ou deixe vazio para desligar. (Sem network hashrate, a checagem usa overpay vs preço de mercado.)',
    rental_pl_alert_window_hours: 'Janela: só alerta aluguéis que FECHARAM nas últimas N horas — evita enxurrada de alertas antigos ao habilitar a primeira vez.',
    rental_market_overpay_pct: 'ALERTA OVERPAY: dispara webhook + push quando o preço PAGO de um aluguel ficar este % ACIMA do mercado NA HORA DA COMPRA (preço acordado vs mercado histórico na data do start). Ex: 100 = alerta se pagou 2× o mercado. Vazio ou 0 = desativado. Dispara também para aluguéis ativos comprados nas últimas N horas.',
    rentals_min_delivery_pct: 'ANÁLISE DE RENDIMENTO (CSV): entrega mínima aceitável por aluguel (default 90). Abaixo dela o aluguel é marcado cancelled_performance no CSV e o reembolso devido é calculado (regra MRR: <80% = total; 80%..mín = proporcional).',
    rental_market_arb_pct: 'ALERTA ARBITRAGEM: dispara webhook + push quando o mercado AGORA estiver este % ABAIXO dos seus custos históricos (seus próprios aluguéis — abra o painel RENTALS uma vez para popular). Compara com 3 referências: CUSTO MÉDIO anunciado, CUSTO EFETIVO com entrega real (paid ÷ TH·h entregues — sobe quando a entrega é <100%) e o ÚLTIMO aluguel; a referência MAIS ALTA dispara o sinal. Ex: 30 = alerta quando o mercado estiver ≥30% mais barato que sua referência mais cara — janela de compra. Vazio ou 0 = desativado. 100% local, custo zero de provider.',
    rental_market_arb_cooldown_hours: 'Cooldown da arbitragem: repete o alerta de oportunidade no máximo 1× a cada N horas (padrão 24). Mercado barato persistente avisa diariamente, sem spam.',
    rental_reco_worse_alert: 'ALERTA RECOMENDAÇÃO ACEITA PIOROU: dispara webhook + push quando um rig que você blacklistou (recomendação aceita) termina com veredito PIOROU — ele voltou a entregar mal DEPOIS da exclusão, o blacklist não resolveu. 0/1, default 0 (off). Decisões revogadas nunca disparam.',
    rental_auto_exclude_alert: 'ALERTA AUTO-EXCLUSÃO: dispara webhook + push quando o sweep automático excluir um rig por sub-entrega (grade ≤ seu floor com amostras suficientes). A mensagem inclui a causa (entrega %, amostras, régua vigente). 0/1, default 0 (off).',
    rental_auto_blacklist_min_samples: 'AUTO-EXCLUSÃO: mínimo de amostras de entrega antes de excluir automaticamente um rig que entrega mal (default 2). Quanto mais alto, mais conservadora a decisão do piloto — precisa de mais histórico para excluir.',
    rental_auto_blacklist_grade: 'AUTO-EXCLUSÃO: o rig é auto-excluído quando a grade de entrega é PIOR OU IGUAL a esta letra (default F = só F). Ex: D exclui D e F; C exclui C, D e F. Grades vêm do trust score (median delivery + consistência).',
  };
  function renderSettingsForm() {
    const box = dom.settingsBody;
    if (!box) return;
    const settings = SETTINGS_CACHE.data;
    if (!settings || !Object.keys(settings).length) {
      box.innerHTML = '<div class="mkt-empty" style="padding:16px;text-align:center">settings unavailable</div>';
      return;
    }
    const order = ['cost_mode','rental_usd_per_th_day','power_watts','power_kwh_usd','btc_block_reward','btc_avg_tx_fee','pool_fee_pct','orphan_rate_pct','active_currency','active_fiat','stale_share_minutes','hashrate_drop_pct','webhook_url','webhook_min_severity','rental_pl_alert_pct','rental_pl_alert_window_hours','rental_market_overpay_pct','rental_market_arb_pct','rental_market_arb_cooldown_hours','rental_reco_worse_alert','rental_auto_exclude_alert','rentals_min_delivery_pct','rental_auto_blacklist_min_samples','rental_auto_blacklist_grade','show_test_alerts','mrr_api_key','mrr_api_secret','braiins_api_key'];
    const keys = Object.keys(settings).sort((a,b) => {
      const ia = order.indexOf(a), ib = order.indexOf(b);
      return (ia<0?99:ia) - (ib<0?99:ib);
    });
    let html = '<div style="display:flex;flex-direction:column;gap:8px;padding:4px 0">';
    keys.forEach(k => {
      const s = settings[k] || {};
      const val = s.secret ? '' : ((s.value !== undefined && s.value !== null && s.value !== '') ? s.value : s.default);
    const label = escapeHtml(s.label || k);
    const hint = SETTINGS_HINTS[k] ? `<small style="color:${cssVar('--text-tertiary')};font-size:10px;line-height:1.3">${escapeHtml(SETTINGS_HINTS[k])}</small>` : '';
    if (SETTINGS_SELECTS[k]) {
      const opts = SETTINGS_SELECTS[k].map(o => `<option value="${o}" ${String(val)===o?'selected':''}>${o}</option>`).join('');
      html += `<label style="display:flex;flex-direction:column;gap:2px;font-size:11px"><span>${label}</span><select name="${k}" class="field__input">${opts}</select>${hint}</label>`;
    } else if (SETTINGS_CHECKBOX[k]) {
      html += `<label style="display:flex;gap:6px;font-size:11px;align-items:center"><input type="checkbox" name="${k}" ${String(val)==='1'?'checked':''}> ${label}${hint}</label>`;
    } else {
      const inputType = s.secret ? 'password' : 'text';
      const placeholder = s.secret && s.configured ? 'Configurado — deixe vazio para preservar' : '';
      const configured = s.secret && s.configured ? '<small class="settings-secret-state">✓ configurado · valor nunca é retornado pelo servidor</small>' : '';
      html += `<label style="display:flex;flex-direction:column;gap:2px;font-size:11px"><span>${label}</span><input type="${inputType}" name="${k}" value="${escapeHtml(String(val ?? ''))}" placeholder="${escapeHtml(placeholder)}" autocomplete="new-password" class="field__input">${configured}${hint}</label>`;
    }
    });
    // Credential sanity helpers for the RENTALS providers. Env-var override
    // warning: on a deployed instance (Render) BRAIINS_API_KEY set in the
    // environment silently wins over this field — tell the operator, or they
    // edit the field, nothing changes, and the panel keeps saying "rejected".
    if ((SETTINGS_CACHE.env || {}).braiins_api_key && settings['braiins_api_key']) {
      html += '<div style="margin-top:2px;border:1px solid var(--accent-orange);border-radius:4px;padding:6px 8px;font-size:10px;line-height:1.4;color:var(--text-muted)">⚠ O servidor tem <code>BRAIINS_API_KEY</code> definida como env var — ela <b>SOBRESCREVE</b> o valor abaixo. Remova a env var (Render → Environment) para usar a chave do Settings.</div>';
    }
    // Same override warning for the MRR key/secret pair (Issue #189): the
    // per-user model is Settings-only — env vars are a default-tenant trap
    // that silently wins over the fields below.
    const mrrEnv = (SETTINGS_CACHE.env || {}).mrr_api_key || (SETTINGS_CACHE.env || {}).mrr_api_secret;
    if (mrrEnv && (settings['mrr_api_key'] || settings['mrr_api_secret'])) {
      html += '<div style="margin-top:2px;border:1px solid var(--accent-orange);border-radius:4px;padding:6px 8px;font-size:10px;line-height:1.4;color:var(--text-muted)">⚠ O servidor tem <code>MRR_API_KEY/MRR_API_SECRET</code> como env var — elas <b>SOBRESCREVEM</b> os valores abaixo. Remova as env vars (Render → Environment) para usar as chaves do Settings.</div>';
    }
    // "Test connection" for Braiins: probes the live API and reports the same
    // verdict the RENTALS panel derives (ok / rejected / missing).
    if (settings['braiins_api_key']) {
      html += '<div style="display:flex;align-items:center;gap:6px;margin-top:2px;flex-wrap:wrap">' +
        '<button type="button" class="btn btn--primary btn--mini" id="braiins-test">' + _ic('key', 12, true) + 'TESTAR CHAVE BRAIINS</button>' +
        '<span id="braiins-test-status" style="font-size:10px;color:var(--text-muted)"></span>' +
        '</div>';
    }
    if (settings['mrr_api_key'] && settings['mrr_api_secret']) {
      html += '<div style="display:flex;align-items:center;gap:6px;margin-top:2px;flex-wrap:wrap">' +
        '<button type="button" class="btn btn--primary btn--mini" id="mrr-test">' + _ic('key', 12, true) + 'TESTAR MRR (READ-ONLY)</button>' +
        '<span id="mrr-test-status" style="font-size:10px;color:var(--text-muted)"></span>' +
        '</div>';
    }
    // Webhook preview + test send (UX audit Quick Win): the operator sees
    // the exact JSON payload fired per alert, and can validate the channel
    // without waiting for a real event. Only rendered when a URL is actually
    // configured — otherwise the ENVIAR TESTE button would dead-end in a 400.
    const whConfigured = (settings['webhook_url'] && settings['webhook_url'].value) ? String(settings['webhook_url'].value).trim() : '';
    if (whConfigured) {
      html += '<div class="wh-preview" style="margin-top:6px;border:1px dashed var(--border);border-radius:4px;padding:8px">' +
        '<div style="font-size:10px;color:var(--text-tertiary);letter-spacing:0.06em">WEBHOOK PREVIEW — payload enviado a cada alerta (JSON)</div>' +
        '<pre id="wh-preview-payload" style="background:' + cssVar('--bg-input') + ';padding:6px;border-radius:4px;font-size:9px;line-height:1.5;overflow:auto;margin:6px 0;max-height:140px;color:var(--green)"></pre>' +
        '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
        '<button type="button" class="btn btn--primary btn--mini" id="wh-send-test">' + _ic('send', 12, true) + 'ENVIAR TESTE</button>' +
        '<span id="wh-test-status" style="font-size:10px;color:var(--text-muted)"></span>' +
        '</div></div>';
    }
    // "Test alert" for the AUTO-EXCLUSION family (Issue #104): fires the SAME
    // message the sweep dispatches on a real exclusion, through the SAME
    // builders (send_webhook_for_alert + notify_tenant_alert), synchronously —
    // webhook + push verdict in one click. Always visible so the operator can
    // validate the tenant config BEFORE enabling rental_auto_exclude_alert.
    if (settings['rental_auto_exclude_alert']) {
      html += '<div style="margin-top:6px;border:1px dashed var(--border);border-radius:4px;padding:8px">' +
        '<div style="font-size:10px;color:var(--text-tertiary);letter-spacing:0.06em">ALERTA AUTO-EXCLUSÃO — teste do canal (webhook + push)</div>' +
        '<div style="font-size:10px;color:var(--text-muted);line-height:1.4;margin:4px 0 6px">Envia uma mensagem de exemplo do tipo que o piloto dispara quando o sweep exclui um rig por sub-entrega. Nenhuma exclusão real é feita.</div>' +
        '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
        '<button type="button" class="btn btn--primary btn--mini" id="ae-send-test">' + _ic('flask', 12, true) + 'TESTAR ALERTA</button>' +
        '<span id="ae-test-status" style="font-size:10px;color:var(--text-muted)"></span>' +
        '</div></div>';
    }
    html += '</div>';
    box.innerHTML = html;
    // Live-update the preview as the operator edits webhook fields, and wire
    // the "send test" button to POST a real sample payload to the channel.
    const whInput = box.querySelector('input[name="webhook_url"]');
    const whSev = box.querySelector('select[name="webhook_min_severity"]');
    const whPreview = document.getElementById('wh-preview-payload');
    function updateWhPreview() {
      if (!whPreview) return;
      const sev = whSev ? whSev.value : (settings['webhook_min_severity'] && settings['webhook_min_severity'].value) || 'WARN';
      whPreview.textContent = JSON.stringify(webhookPreviewPayload(sev), null, 2);
    }
    if (whInput && whPreview) {
      whInput.addEventListener('input', updateWhPreview);
      if (whSev) whSev.addEventListener('change', updateWhPreview);
      updateWhPreview();
    }
    const whTestBtn = document.getElementById('wh-send-test');
    if (whTestBtn) {
      whTestBtn.addEventListener('click', async function() {
        const st = document.getElementById('wh-test-status');
        if (st) { st.textContent = 'enviando…'; st.style.color = 'var(--text-muted)'; }
        try {
          const r = await authFetch('/api/settings/test-webhook', { method: 'POST' });
          const d = await r.json();
          if (st) {
            if (r.ok && d.success) { st.textContent = '✓ enviado (HTTP ' + d.status_code + ')'; st.style.color = 'var(--green)'; }
            else { st.textContent = '✗ ' + (d.error || ('HTTP ' + r.status)); st.style.color = 'var(--accent-red)'; }
          }
        } catch (e) {
          if (st) { st.textContent = '✗ network error: ' + e.message; st.style.color = 'var(--accent-red)'; }
        }
      });
    }
    const braiinsTestBtn = document.getElementById('braiins-test');
    if (braiinsTestBtn) {
      braiinsTestBtn.addEventListener('click', async function() {
        const st = document.getElementById('braiins-test-status');
        if (st) { st.textContent = 'testando… (pode levar ~10s)'; st.style.color = 'var(--text-muted)'; }
        try {
          // The probe can hit up to 4 Braiins endpoints — never let the button
          // hang indefinitely (AbortController 20s hard cap).
          const ctrl = new AbortController();
          const _timer = setTimeout(() => ctrl.abort(), 20000);
          const r = await authFetch('/api/settings/test-braiins', { method: 'POST', signal: ctrl.signal });
          clearTimeout(_timer);
          const d = await r.json();
          if (!st) return;
          if (r.ok && d.success) {
            st.textContent = '✓ chave aceita — ' + d.contracts + ' contrato(s)/bid(s) encontrados' + (d.env_override ? ' (via env var)' : '');
            st.style.color = 'var(--green)';
          } else if (!d.configured) {
            st.textContent = '✗ nenhuma chave configurada — cole o owner token acima' + (d.env_override ? ' (env var presente, mas inválida)' : '');
            st.style.color = 'var(--accent-red)';
          } else {
            st.textContent = '✗ ' + (d.error || 'falhou') + (d.env_override ? ' — a env var BRAIINS_API_KEY SOBRESCREVE este campo' : '');
            st.style.color = 'var(--accent-red)';
          }
        } catch (e) {
          if (st) { st.textContent = '✗ network error: ' + e.message; st.style.color = 'var(--accent-red)'; }
        }
      });
    }
    const mrrTestBtn = document.getElementById('mrr-test');
    if (mrrTestBtn) {
      mrrTestBtn.addEventListener('click', async function() {
        const st = document.getElementById('mrr-test-status');
        if (st) { st.textContent = 'testando /whoami…'; st.style.color = 'var(--text-muted)'; }
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 20000);
        try {
          const r = await authFetch('/api/settings/test-mrr', { method: 'POST', signal: ctrl.signal });
          const d = await r.json();
          if (!st) return;
          const labels = {
            accepted: '✓ credenciais aceitas pelo MRR',
            missing: '✗ key e secret não estão configuradas',
            rejected: '✗ MRR rejeitou a credencial — regenere o par key/secret',
            timeout: '✗ timeout ao alcançar o MRR',
            provider_unavailable: '✗ MRR indisponível ou resposta inválida',
            upstream_error: '✗ MRR respondeu HTTP ' + (d.http_status || 'erro'),
            unexpected_response: '✗ resposta de autenticação não reconhecida',
          };
          st.textContent = labels[d.status] || ('✗ diagnóstico: ' + (d.status || 'erro'));
          if (d.env_override) st.textContent += ' · credencial vem da env var';
          st.style.color = d.status === 'accepted' ? 'var(--green)' : 'var(--accent-red)';
        } catch (e) {
          if (st) { st.textContent = e.name === 'AbortError' ? '✗ timeout local (20s)' : '✗ network error'; st.style.color = 'var(--accent-red)'; }
        } finally {
          clearTimeout(timer);
        }
      });
    }
    const aeTestBtn = document.getElementById('ae-send-test');
    if (aeTestBtn) {
      aeTestBtn.addEventListener('click', async function() {
        const st = document.getElementById('ae-test-status');
        if (st) { st.textContent = 'enviando…'; st.style.color = 'var(--text-muted)'; }
        try {
          const r = await authFetch('/api/settings/test-auto-exclude-alert', { method: 'POST' });
          const d = await r.json();
          if (!st) return;
          if (!r.ok) {
            st.textContent = '✗ ' + (d.error || ('HTTP ' + r.status));
            st.style.color = 'var(--accent-red)';
            return;
          }
          if (d.success) {
            const bits = [];
            if (d.webhook_ok) bits.push('webhook ✓');
            if (d.push_targets > 0) bits.push('push → ' + d.push_targets + ' dispositivo(s)');
            // Green success must NOT mask a dead webhook — that's the config
            // failure this button exists to catch (e.g. broken URL + push ok).
            const whWarn = (d.webhook_configured && !d.webhook_ok) ? ('⚠ webhook: ' + (d.webhook_reason || 'falhou')) : '';
            st.textContent = '✓ ' + bits.join(' · ') + (whWarn ? ' · ' + whWarn : '');
            st.style.color = whWarn ? 'var(--accent-orange)' : 'var(--green)';
          } else {
            const why = d.webhook_configured
              ? 'webhook: ' + (d.webhook_reason || 'falhou') + (d.push_targets === 0 ? ' · push sem dispositivos' : '')
              : 'nenhum canal entregou';
            st.textContent = '✗ ' + why + (d.guidance ? ' — ' + d.guidance : '');
            st.style.color = 'var(--accent-red)';
          }
        } catch (e) {
          if (st) { st.textContent = '✗ network error: ' + e.message; st.style.color = 'var(--accent-red)'; }
        }
      });
    }
  }
  async function loadSettings() {
    try {
      const r = await authFetch('/api/settings');
      const _j = await r.json();
      SETTINGS_CACHE.data = (_j.settings || []).reduce((acc, s) => { acc[s.key] = s; return acc; }, {});
      // env_overrides: which credentials are set as env vars on the SERVER —
      // they silently beat the field below (Render deploy gotcha).
      SETTINGS_CACHE.env = _j.env_overrides || {};
      renderSettingsForm();
    } catch (e) {}
  }
  function openSettingsModal() {
    openModalAnimated(dom.settingsModal);
    if (dom.settingsBody && !dom.settingsBody.innerHTML.trim()) renderSettingsForm();
  }
  function closeSettingsModal() { closeModalAnimated(dom.settingsModal); }
  dom.settingsModal?.addEventListener('click', (e) => { if (e.target.matches('[data-close]')) closeSettingsModal(); });
  dom.openSettings?.addEventListener('click', openSettingsModal);

  // → domínios Wallet crypto (R3) e Support (R20) extraídos para `static/src/37-wallet-support.js` (RFC 478, Issue 551)

  // ── Export ──
  function openExportModal() { openModalAnimated(dom.exportModal); }
  function closeExportModal() { closeModalAnimated(dom.exportModal); }
  dom.exportModal?.addEventListener('click', (e) => { if (e.target.matches('[data-close]')) closeExportModal(); });
  dom.openExports?.addEventListener('click', openExportModal);

  // ── Keyboard shortcuts ──
  dom.refreshNow?.addEventListener('click', fetchSnapshot);
  document.addEventListener('keydown', (e) => {
    const anyModalOpen = () => !!document.querySelector('.modal-overlay.modal--open, dialog[open]');
    if (e.key.toLowerCase() === 'r' && !anyModalOpen() && document.activeElement.tagName !== 'INPUT' && !e.metaKey && !e.ctrlKey) fetchSnapshot();
    else if (e.key === 'Escape') { closeWalletModal(); closeSettingsModal(); closeExportModal(); }
    else if (e.key.toLowerCase() === 'w' && !anyModalOpen() && document.activeElement.tagName !== 'INPUT' && !e.metaKey && !e.ctrlKey) {
      openWalletModal();
    }
  });

  // → domínio Terminal/SSE extraído para `static/src/39-terminal.js` (RFC 478, Issue 529)
  // FLEET COMMAND CENTER state (fleet-fed panel).
  let _ccLastFleet = [];
  let _ccView = 'grid';
  const _ccHrSeries = [];   // fleet total-HR history (KPI sparkline)
  const _ccHrHist = {};     // per-device HR history (card sparklines)
  const _ccShareSeen = {};  // ticker share dedupe (by ts)
  // → domínio Terminal/SSE extraído para `static/src/39-terminal.js` (RFC 478, Issue 529)

  // → domínio Terminal/SSE extraído para `static/src/39-terminal.js` (RFC 478, Issue 529)

  // → domínio Dashboard/render() extraído para `static/src/39b-dashboard.js` (RFC 478, Issue 561)

  // ── Boot ──
  async function boot() {
    initCharts(); bindChartRanges(); loadSettings(); initMarketControls(); initDecisionMatrixControls(); initCommandCenterControls(); initOperationalOverviewControls(); _initRentalsPanel();
    _initLmEventLogControls();
    initLicensing();  // R1: PRO badge + license state (off-by-default, no-op in open mode)
    fetchTailscale();
    if (typeof fetchRemoteOnboarding === 'function') fetchRemoteOnboarding();
    updateClock(); setInterval(updateClock, 1000);
    // ── Service Worker: unregister old caches, force fresh install ──
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then(registrations => {
        for (const reg of registrations) {
          reg.unregister();
          console.log('[boot] unregistered old SW:', reg.scope);
        }
        // Register fresh with cache bust
        navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(reg => {
          console.log('[boot] new SW registered');
          // Web Push: subscribe after the SW is ready (never blocks boot).
          setTimeout(() => enablePush(reg), 1500);
        }).catch(e => {
          console.warn('[boot] SW registration failed:', e);
        });
      });
      // Web Push bootstrap — registers a per-tenant push subscription with the
      // server so mining alerts reach this browser even when the tab is closed.
      // Degrades silently: no VAPID key → no prompt; permission denied → no-op.
      async function enablePush(reg) {
        try {
          if (!('PushManager' in window)) return;
          if (!reg || typeof reg.pushManager !== 'object') return;
          // Only offer push when the server has VAPID configured.
          let vapidKey = null;
          try {
            const r = await fetch('/api/push/vapid-key');
            if (r.ok) vapidKey = (await r.json()).vapid_public_key || null;
          } catch (e) { /* offline / push unconfigured — skip silently */ }
          if (!vapidKey) return;
          const sub = await reg.pushManager.getSubscription();
          if (sub) return;  // already subscribed
          let permission = 'default';
          try { permission = await Notification.requestPermission(); } catch (e) {}
          if (permission !== 'granted') return;
          const newSub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidKey),
          });
          const raw = newSub.toJSON();
          // Issue #115: attach the Bearer token when present so the
          // subscription is stored under the CALLER's tenant (JWT sub is the
          // only authority for a non-empty tenant); anonymous visitors still
          // subscribe under the operator tenant with an https:// endpoint.
          const pushHeaders = { 'Content-Type': 'application/json' };
          const tok = (typeof authGetToken === 'function') ? authGetToken() : '';
          if (tok) pushHeaders['Authorization'] = 'Bearer ' + tok;
          const subRes = await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: pushHeaders,
            body: JSON.stringify({ endpoint: raw.endpoint, keys: raw.keys }),
          });
          if (!subRes.ok) {
            // 401 = token revoked/invalid, 429 = per-IP budget hit, … —
            // surface it instead of pretending push is armed. Never retry
            // WITHOUT the token (that would defeat the Issue #115 boundary).
            console.warn('[push] subscribe rejected (' + subRes.status + ') — push not armed');
            return;
          }
          console.log('[push] subscribed for mining alerts');
        } catch (e) {
          console.warn('[push] enable failed (silent):', e && e.message);
        }
      }
      // VAPID applicationServerKey expects a Uint8Array.
      function urlBase64ToUint8Array(base64String) {
        const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
        const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
        const rawData = atob(base64);
        const output = new Uint8Array(rawData.length);
        for (let i = 0; i < rawData.length; ++i) output[i] = rawData.charCodeAt(i);
        return output;
      }
      // Listen for updates and reload when a new SW takes over
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        console.log('[boot] new SW activated — reloading');
        window.location.reload();
      });
    }

    showSkeletons();
    // Sev-1 watchdog (UI audit 2026-08): the first fetch has NO timeout — if
    // it hangs (network blackout, proxy stall) the boot skeletons would stay
    // forever. Force-hide after 20s so the panels degrade to their honest
    // empty/error state instead of a frozen skeleton screen.
    setTimeout(function () { hideSkeletons(); }, 20000);
    initLeaderboardPager();
    initFleetCommandCenterControls();
    // UMA vez. Havia duas chamadas idênticas aqui (artefato de merge), então
    // TODO botão do Fleet ganhava dois listeners no boot: como cada
    // `initAxeFleetControls()` tem o próprio estado, o `if (phase === 'working')`
    // de um não bloqueava o outro. Nos handlers idempotentes passou despercebido;
    // no REVOKE AGENTS (Issue #582) significava revogar duas vezes com um clique —
    // o segundo incremento mataria também o token recém-gerado pelo usuário.
    // Achado pelo e2e `agent-revoke.spec.js` (contagem de POSTs).
    initAxeFleetControls();
    initAuth();
    initThemeToggle();
    initInstanceIndicator();
    _liveTermInit();
    await fetchSnapshot();
    setInterval(fetchSnapshot, POLL_MS);
    // ── SSE live stream ── subscribe to push updates at ~3s intervals
    // Fallback: if EventSource fails, the regular 15s poll still works.
    try {
      // EventSource cannot send the account token and /api/stream carries the
      // operator's live worker metrics, so named accounts stay on the poll.
      var _sseSession = typeof authLoadSession === 'function' ? authLoadSession() : null;
      var _sseNamedTenant = !!(_sseSession && _sseSession.access_token && _sseSession.tenant_id && _sseSession.tenant_id !== 'default');
      if (typeof EventSource !== 'undefined' && !_sseNamedTenant) {
        var es = new EventSource('/api/stream');
        var sseRetries = 0;
        var sseLastErrorTs = 0;
        var sseLastFleetFetch = 0;
        es.onmessage = function(e) {
          try {
            var msg = JSON.parse(e.data);
            if (msg && msg.type === 'live') {
              applyLiveMetrics(msg);
              return;
            }
            if (msg && msg.ts) {
              if (!applyFullSnapshot(msg)) return;
              var now = Date.now();
              if (now - sseLastFleetFetch > 10000) {
                sseLastFleetFetch = now;
                fetchAxeFleet();
              }
            }
          } catch(err) { logMessage('SSE', 'Invalid snapshot message', 'WARN'); }
        };
        es.onerror = function() {
          var now = Date.now();
          // Debounce: ignore errors within 2s (EventSource auto-reconnects)
          if (now - sseLastErrorTs < 2000) return;
          sseLastErrorTs = now;
          sseRetries++;
          if (sseRetries > 5) {
            // After 5 distinct error events (>=2s apart), close SSE and rely on polling
            es.close();
            logMessage('SSE', 'Live stream disconnected — falling back to polling', 'WARN');
          }
        };
      }
    } catch(e) { /* SSE not supported */ }

    logMessage('SYSTEM', 'WAR ROOM ONLINE', 'SUCCESS');
  }

  boot();

  // → domínio Automations/Alerts/Auto-Pilot/Decision Matrix extraído para `static/src/41-automations.js` (RFC 478, Issue 540)

  // ── Sidebar toggle (desktop collapse + mobile open/close) ──
  const sidebar = document.getElementById('sidebar');
  const sidebarBackdrop = document.getElementById('sidebar-backdrop');
  const sidebarOverlay = document.getElementById('sidebar-overlay');
  const sidebarToggle = document.getElementById('sidebar-toggle');
  const sidebarMobileToggle = document.getElementById('sidebar-mobile-toggle');
  const sidebarLinks = document.querySelectorAll('.sidebar__link');

  // MODULE_MAP — módulo → título/descrição do header
  const MODULE_MAP = {
    'dashboard':   { title: 'OPERAÇÃO', desc: 'Fontes, equipamentos e workers' },
    'analysis': { title: 'ANÁLISE', desc: 'Rede Bitcoin, pool e cenários' },
    'wallet':      { title: 'WALLET',        desc: 'Conexão e status da wallet' },
    'fleet':       { title: 'FLEET',         desc: 'Visão dos miners' },
    'live':        { title: 'LIVE MINING',   desc: 'Dados ao vivo' },
    'probability': { title: 'BLOCK MODEL',   desc: 'Estatísticas por janela · sem prazo ou previsão' },
    'market':      { title: 'HASH MARKET',   desc: 'Mercado e cotações' },
    'rentals':     { title: 'RENTALS',       desc: 'Performance dos aluguéis (MRR + Braiins)' },
    'alerts':      { title: 'ALERTS',        desc: 'Alertas e eventos' },
    'automations': { title: 'AUTOMATIONS',   desc: 'Regras e automação' },
    'docs':        { title: 'DOCS / GUIDE',  desc: 'Manual de uso' },
    'learning':    { title: 'LEARNING',      desc: 'Bitcoin Academy — whitepaper, livros e Ordinals' },
    'support':     { title: 'SUPPORT',       desc: 'Doação e apoio' },
    'admin':       { title: 'ADMIN · CFO',   desc: 'Operador: pool health + funil PRO + LTV/CAC' },
  };

  const MODULE_SOURCES = {
    dashboard: 'Fonte: seleção Pool ou Fleet. Cada equipamento mantém sua origem e idade da observação.',
    analysis: 'Fontes: rede Bitcoin, pool e entradas do operador. Custos e cenários dependem das premissas informadas.',
    wallet: 'Fonte: wallet conectada e status do provedor. Conexão não comprova saldo liquidado nem envia fundos.',
    fleet: 'Fonte: registro e telemetria local via agente. A API cloud não descobre diretamente a LAN do cliente.',
    live: 'Fontes: resumo Fleet e eventos reportados. Cache ou falha de consulta não confirmam estado físico atual.',
    probability: 'Fontes: rede, pool e entradas manuais. Estatísticas por janela são modelos, sem prazo ou previsão.',
    market: 'Fontes: provedores configurados de mercado e hashprice. Disponibilidade e idade pertencem a cada cotação.',
    rentals: 'Fontes: contratos MRR/Braiins e observações disponíveis. Hashrate contratado e observado são distintos.',
    alerts: 'Fonte: alertas reportados. Uma lista vazia não estabelece a saúde dos equipamentos ou dos provedores.',
    automations: 'Fontes: regras, advisory e dry runs. Acesso, capacidades e confirmação limitam ações operacionais.',
    docs: 'Fonte: documentação local do projeto. Use as seções para configuração, limites e procedimentos.',
    learning: 'Fontes: material educacional e referências externas. Conteúdo de estudo não é telemetria operacional.',
    support: 'Fonte: métodos de apoio configurados pelo operador. Escolher um método não comprova pagamento.',
    admin: 'Fontes: endpoints restritos do operador. Cada dataset pode falhar separadamente; falha não significa zero.',
  };

  function openSupportModal(panel) {
    openModalAnimated(panel);
    const close = panel.querySelector('.modal__close');
    if (close) close.focus({ preventScroll: true });
    renderSupportMethods();
  }

  function renderModuleSections(name) {
    const context = document.getElementById('module-evidence-context');
    const destination = document.getElementById(name === 'dashboard' ? 'operation-console' : 'module-header');
    if (context && destination && context.parentElement !== destination) destination.appendChild(context);
    const source = document.getElementById('module-source-context');
    const nav = document.getElementById('module-section-nav');
    if (source) source.textContent = MODULE_SOURCES[name] || '';
    if (!nav) return;
    nav.replaceChildren();
    let targets = Array.from(document.querySelectorAll('[data-module].panel, section[data-module].section, .operation-console[data-module], .operational-overview[data-module]'));
    if (name === 'docs') targets = Array.from(document.querySelectorAll('#section-docs .doc-section[id]'));
    if (name === 'learning') targets = Array.from(document.querySelectorAll('#learning-panel .doc-section[id]'));
    if (name === 'support') targets = [document.getElementById('support-panel')].filter(Boolean);
    // Closed disclosures expose their visible summary; navigation opens them.
    targets = Array.from(new Set(targets.map(target => {
      const disclosure = target.closest('details');
      return disclosure && !disclosure.open && disclosure.id ? disclosure : target;
    })));
    targets.filter(target => {
      if (!target.id || target.hidden || target.classList.contains('module-hidden')) return false;
      if (name !== 'docs' && name !== 'learning' && name !== 'support' && !(target.getAttribute('data-module') || '').split(/\s+/).includes(name)) return false;
      if (name === 'support') return true;
      const pane = target.closest('.tab-pane');
      if (pane && !pane.classList.contains('active')) return false;
      return target.getClientRects().length > 0;
    }).forEach(target => {
      const heading = target.querySelector('h2, h3, .modal__title');
      const label = (heading && heading.textContent.trim()) || target.getAttribute('aria-label') || (MODULE_MAP[name] || {}).title;
      if (!label) return;
      const link = document.createElement('a');
      link.className = 'module-section-link';
      link.href = '#' + target.id;
      link.textContent = label;
      link.addEventListener('click', event => {
        event.preventDefault();
        if (name === 'support') { openSupportModal(target); return; }
        // Section navigation is frequent and keyboard-accessible: no motion.
        const disclosure = target.closest('details');
        if (disclosure) disclosure.open = true;
        if (target.classList.contains('panel--collapsible')) {
          target.classList.remove('collapsed');
          const toggle = target.querySelector('.panel__toggle');
          if (toggle) { toggle.classList.remove('collapsed'); toggle.setAttribute('aria-expanded', 'true'); }
        }
        target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start', behavior: 'instant' });
      });
      nav.appendChild(link);
    });
    nav.hidden = !nav.children.length;
  }

  function openSidebar() {
    sidebar.classList.add('open');
    if (sidebarBackdrop) sidebarBackdrop.classList.add('visible');
    if (sidebarOverlay) sidebarOverlay.classList.add('visible');
  }
  function closeSidebar() {
    sidebar.classList.remove('open');
    if (sidebarBackdrop) sidebarBackdrop.classList.remove('visible');
    if (sidebarOverlay) sidebarOverlay.classList.remove('visible');
  }
  function toggleSidebar() {
    sidebar.classList.contains('open') ? closeSidebar() : openSidebar();
  }

  if (sidebarToggle) {
    sidebarToggle.addEventListener('click', () => {
      // Em viewport mobile, o ☰ do topbar ABRE a sidebar (não colapsa)
      if (window.innerWidth <= 1100) { toggleSidebar(); return; }
      // CSS usa .sidebar.collapsed (compatível com o media query mobile)
      sidebar.classList.toggle('collapsed');
      sidebarToggle.textContent = sidebar.classList.contains('collapsed') ? '▶' : '◀';
    });
  }

  if (sidebarMobileToggle) sidebarMobileToggle.addEventListener('click', toggleSidebar);
  if (sidebarBackdrop) sidebarBackdrop.addEventListener('click', closeSidebar);
  if (sidebarOverlay) sidebarOverlay.addEventListener('click', closeSidebar);

  // ── MODULE SYSTEM: mostra só os painéis do módulo ativo ──
  // Helper puro (espelhado em tests/test_app_js_core.js): decide quais
  // abas (tab-panes) ficam ativas para um módulo. Cada módulo tem UMA aba
  // dona — sem esse mapeamento, painéis do mesmo módulo espalhados por
  // várias abas (ex.: LIVE MINING — painel principal em tab-charts,
  // terminal em tab-terminal, timeline/gráficos/logs em tab-fleet)
  // ativavam VÁRIAS abas ao mesmo tempo: página gigante com scroll
  // infinito + overflow horizontal no mobile. Módulos fora do mapa
  // mantêm o comportamento antigo (ativa TODAS as abas com painel
  // visível — a 1ª que aparecer também, sem exclusividade).
  const _MODULE_OWNED_PANES = {
    // LIVE MINING: só o painel principal (CYPHER // LIVE MINING) + o
    // terminal de comandos. Timeline/gráficos ficam fora do módulo para o
    // layout voltar a ser focado (sem scroll infinito). O LIVE LOG (#logs-
    // panel, data-module="live") vive DENTRO de #tab-terminal — painel de
    // mesmo módulo — para ficar visível aqui (era inalcançável em #tab-fleet).
    live: ['tab-charts', 'tab-terminal'],
  };
  function moduleActivePanes(name, paneHasVisible) {
    const owned = _MODULE_OWNED_PANES[name];
    if (owned) return owned.slice();
    return (paneHasVisible || []).filter(p => p.visible).map(p => p.id);
  }
  // Module navigation with exit/enter motion (design-motion-principles).
  // Exit (120ms) plays BEFORE the switch so display:none doesn't kill it;
  // ── Beta analytics: self-hosted usage tracking (Issue #353) ──
  const ANALYTICS_MIN_INTERVAL_MS = 1100;
  const _analytics = {
    _lastModule: null,
    _lastModuleTs: 0,
    _lastSentAt: 0,
    _flushTimer: 0,
    _queue: [],
  };
  function analyticsNextDelay(lastSentAt, nowMs) {
    return Math.max(0, ANALYTICS_MIN_INTERVAL_MS - (nowMs - lastSentAt));
  }
  function _sendBetaAnalytics(event, meta) {
    try {
      if (navigator.sendBeacon) {
        const blob = new Blob([JSON.stringify({ event: event, meta: meta || {} })],
          { type: 'application/json' });
        navigator.sendBeacon('/api/analytics/track', blob);
      } else {
        fetch('/api/analytics/track', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event: event, meta: meta || {} }),
          keepalive: true,
        }).catch(function() {});
      }
    } catch(e) {}
  }
  function _flushBetaAnalytics() {
    if (!_analytics._queue.length) return;
    const delay = analyticsNextDelay(_analytics._lastSentAt, Date.now());
    if (delay > 0) {
      if (!_analytics._flushTimer) {
        _analytics._flushTimer = window.setTimeout(function() {
          _analytics._flushTimer = 0;
          _flushBetaAnalytics();
        }, delay);
      }
      return;
    }
    const next = _analytics._queue.shift();
    _analytics._lastSentAt = Date.now();
    _sendBetaAnalytics(next.event, next.meta);
    if (_analytics._queue.length) _flushBetaAnalytics();
  }
  function _betaTrack(event, meta) {
    // The server remains the abuse-control authority. This small client queue
    // avoids known-good dashboard navigation creating visible 429 responses.
    _analytics._queue.push({ event: event, meta: meta || {} });
    _flushBetaAnalytics();
  }
  function _betaTrackModuleSwitch(toMod) {
    var prev = _analytics._lastModule;
    var prevTs = _analytics._lastModuleTs;
    var now = Date.now();
    if (prev && prevTs) {
      var secs = Math.round((now - prevTs) / 1000);
      if (secs > 0 && secs < 3600) {
        _betaTrack('module_time', { module: prev, seconds: secs });
      }
    }
    _analytics._lastModule = toMod;
    _analytics._lastModuleTs = now;
    _betaTrack('module_switch', { from: prev || '(boot)', to: toMod });
  }

  // Boot event
  (function() {
    try {
      _betaTrack('boot', {
        vw: (window.innerWidth || 0) + 'x' + (window.innerHeight || 0),
        ua: navigator.userAgent ? navigator.userAgent.substring(0, 128) : '',
        ts: Date.now(),
      });
    } catch(e) {}
  })();

  // the switch is deferred by the same amount and token-guarded so rapid
  // sidebar clicks cancel the pending transition (Emil: interruptible).
  let _moduleNavToken = 0;
  function activateModule(name) {
    document.body.classList.add('module-mode');
    // A compact console is used repeatedly: module switches are immediate.
    const reduceMotion = document.body.classList.contains('terminal-ui') || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const token = ++_moduleNavToken;
    if (!reduceMotion) {
      let leavingCount = 0;
      document.querySelectorAll('[data-module].panel, [data-module].kpi-row').forEach(function(el) {
        if (el.classList.contains('sidebar__link')) return;
        const mods = (el.getAttribute('data-module') || '').split(/\s+/);
        if (mods.indexOf(name) === -1 && !el.classList.contains('module-hidden')) {
          el.classList.add('module-leave');
          leavingCount++;
        }
      });
      if (leavingCount > 0) {
        setTimeout(function() {
          if (token !== _moduleNavToken) return;  // superseded by a newer click
          _doActivateModule(name, reduceMotion);
        }, 120);
        return;
      }
    }
    _doActivateModule(name, reduceMotion);
  }
  function _doActivateModule(name, reduceMotion) {
    document.body.dataset.activeModule = name;
    // Mostra/esconde cada painel com data-module — MAS nunca os links da
    // sidebar (eles também têm data-module; escondê-los quebraria a navegação)
    document.querySelectorAll('[data-module]').forEach(function(el) {
      // Links da sidebar nunca são escondidos (senão a navegação quebra)
      if (el.classList.contains('sidebar__link')) return;
      const mods = (el.getAttribute('data-module') || '').split(/\s+/);
      const show = mods.indexOf(name) !== -1;
      el.classList.toggle('module-hidden', !show);
      if (show) el.classList.remove('module-leave');
    });
    // Tab panes: apenas as abas que o módulo possui (ou, fora do mapa,
    // as que contêm painel visível) ficam ativas — nunca várias ao mesmo
    // tempo (causa do scroll infinito / overflow no Live Mining).
    const paneStates = Array.prototype.map.call(
      document.querySelectorAll('.tab-pane'),
      function(pane) {
        return {
          id: pane.id,
          visible: !!pane.querySelector('[data-module]:not(.module-hidden)'),
          el: pane,
        };
      }
    );
    const activeIds = moduleActivePanes(name, paneStates);
    paneStates.forEach(function(p) {
      p.el.classList.toggle('active', activeIds.indexOf(p.id) !== -1);
    });
    // Sidebar active state
    sidebarLinks.forEach(function(l) {
      l.classList.toggle('active', l.getAttribute('data-module') === name);
    });
    // Module header
    const info = MODULE_MAP[name] || {};
    const mhTitle = document.getElementById('module-header-title');
    const mhDesc = document.getElementById('module-header-desc');
    if (mhTitle) mhTitle.textContent = info.title || name.toUpperCase();
    if (mhDesc) mhDesc.textContent = info.desc || '';
    // Persist
    try { localStorage.setItem('_active_module', name); } catch(e) {}
    // Beta analytics: track module switch + time in previous module
    try { _betaTrackModuleSwitch(name); } catch(e) {}
    closeSidebar();
    // Depois que a visibilidade estabiliza: resize dos charts já criados
    // E cria/atualiza charts dos canvases que acabaram de ficar visíveis
    // (renderCharts pula canvases ocultos, então é seguro chamá-lo aqui)
    renderModuleSections(name);
    requestAnimationFrame(function() {
      if (document.body.dataset.activeModule !== name) return;
      if (name === 'automations') { _apRefreshStatus(); _apRefreshAutoStatus(); }
      // Motion: staggered enter for the panels that just became visible
      // (opacity + translateY + blur, 200ms, 24ms stagger — Emil <300ms).
      if (!reduceMotion) {
        let idx = 0;
        document.querySelectorAll('[data-module].panel:not(.module-hidden), [data-module].kpi-row:not(.module-hidden)').forEach(function(el) {
          el.classList.remove('module-in');
          void el.offsetWidth; // restart animation on rapid re-triggers
          el.style.setProperty('--i', String(idx++));
          el.classList.add('module-in');
          setTimeout(function() { el.classList.remove('module-in'); }, 500);
        });
      }
      Object.keys(charts).forEach(function(id) {
        const ch = charts[id];
        if (ch && typeof ch.resize === 'function') ch.resize();
      });
      if (typeof renderCharts === 'function') renderCharts();
      // Hash Market: lazy-load the 7d trend chart on first module activation.
      // On failure the flag is reset so the next activation retries.
      if (name === 'market' && !_mktTrendLoaded) {
        _mktTrendLoaded = true;
        skelShow(document.getElementById('market-panel'), 'chart');
        loadMarketTrend().then(ok => {
          skelHide(document.getElementById('market-panel'));
          if (!ok) _mktTrendLoaded = false;
        });
      }
      // Rentals: lazy-load the operator rental list on first module activation.
      if (name === 'rentals' && !_rentalsLoaded) {
        _rentalsLoaded = true;
        skelShow(document.getElementById('rentals-panel'), 'table');
        loadRentals().then(ok => {
          skelHide(document.getElementById('rentals-panel'));
          if (!ok) _rentalsLoaded = false;
        });
      }
      // Hash Market: also refresh the snapshot — the boot-time snapshot can be
      // stale (fetched before the warmup cache is hot), so the grid would open
      // with 0 offers until the next 15s poll. Same pattern as the fleet fix.
      if (name === 'admin' && typeof fetchAdminData === 'function') {
        fetchAdminData();
      }
      if (name === 'market' && typeof fetchSnapshot === 'function') {
        // Re-activation with an EMPTY grid (e.g. offers never landed): show
        // the same table skeleton until the fresh snapshot renders offers.
        const mktPanel = document.getElementById('market-panel');
        const gridEmpty = !_mktOffers || _mktOffers.length === 0;
        if (mktPanel && gridEmpty) skelShow(mktPanel, 'table');
        Promise.resolve(fetchSnapshot()).then(() => { skelHide(mktPanel); });
      }
      // Live Mining / Terminal: foca o input para digitação imediata
      if (name === 'live') {
        const termInput = document.getElementById('terminal-input');
        if (termInput) termInput.focus();
      }
      // Fleet: garante que o grid renderize imediatamente ao ativar a aba.
      // Antes o fetchAxeFleet() só rodava no poll/SSE, então a aba abria
      // com o empty-state estático mesmo com devices registrados.
      if (name === 'fleet' && typeof fetchAxeFleet === 'function') {
        const fleetPanel = document.getElementById('axe-fleet-panel');
        // Only skeleton when the grid is empty (first activation or a
        // previous fetch failed) — with devices already rendered a refresh
        // keeps them visible and skips the overlay (no flash).
        // #axe-grid starts with a static empty-state in the template, so
        // count only real device cards — with cards rendered the refresh
        // keeps them visible (no overlay flash).
        const fleetEmpty = !dom.axeGrid || !dom.axeGrid.querySelector('.axe-card, .device-card, [data-device-id]');
        if (fleetPanel && fleetEmpty) skelShow(fleetPanel, 'table');
        const _fleetP = Promise.resolve(fetchAxeFleet());
        if (typeof fetchRemoteOnboarding === 'function') fetchRemoteOnboarding();
        _fleetP.then(() => { skelHide(fleetPanel); });
      }
      // Support: abre o modal completo (manifesto + endereços) em vez de só
      // rolar até a barra compacta — o texto autoral e os endereços grandes
      // ficam no modal.
      if (name === 'support') {
        const panel = document.getElementById('support-panel');
        if (panel) {
          openSupportModal(panel);  // also fills the LN recipient row
        }
      }
    });
  }

  sidebarLinks.forEach(function(link) {
    link.addEventListener('click', function() {
      const name = link.getAttribute('data-module');
      if (name) activateModule(name);
    });
  });

  // UX audit (Quick Win): KPI cards are drill-down shortcuts to modules.
  // Clicking Total HR → Live Mining, Best Diff → Probability (Block Hunt),
  // etc. Uses event delegation so the (re-rendered) cards stay bound.
  const kpiRow = document.getElementById('kpi-row');
  if (kpiRow) {
    kpiRow.addEventListener('click', function(e) {
      const card = e.target.closest('.kpi-card[data-kpi-target]');
      if (!card) return;
      activateModule(card.getAttribute('data-kpi-target'));
    });
  }

  // P0-1: CTA do histograma de Share Difficulty → Probability (solo stats).
  // Live Mining alimenta a previsão — um clique leva ao cálculo já carregado.
  const shareDistGotoProb = document.getElementById('share-dist-goto-prob');
  if (shareDistGotoProb) {
    shareDistGotoProb.addEventListener('click', function() {
      activateModule('probability');
      const solo = document.getElementById('solo-stats-panel');
      if (solo) solo.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // UX audit (Módulo_05): WHAT-IF difficulty slider — simulate the impact of
  // a network difficulty change on P(block)/share, expected time, distance
  // and cumulative P. Pure simulation, never mutates the live snapshot.
  const bhSlider = document.getElementById('bh-whatif-slider');
  if (bhSlider) {
    bhSlider.addEventListener('input', _bhRenderWhatIf);
    const bhReset = document.getElementById('bh-whatif-reset');
    if (bhReset) {
      bhReset.addEventListener('click', function() {
        bhSlider.value = 0;
        _bhRenderWhatIf();
      });
    }
  }

  // Restore active module from localStorage on boot
  (function restoreActiveModule() {
    try {
      const saved = localStorage.getItem('_active_module');
      activateModule(saved && MODULE_MAP[saved] ? saved : 'dashboard');
    } catch(e) { activateModule('dashboard'); }
  })();

  // Close sidebar on Escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sidebar.classList.contains('open')) closeSidebar();
  });

  // Update sidebar status (called from render)
  function updateSidebarStatus(isOnline) {
    const led = document.getElementById('sidebar-led');
    const text = document.getElementById('sidebar-status-text');
    if (led) led.style.background = isOnline ? 'var(--accent-green)' : 'var(--accent-red)';
    if (text) text.textContent = isOnline ? 'ONLINE' : 'OFFLINE';
  }


  // ── Wallet-refresh gate (pure, mirrored in tests) ──
  // A snapshot is "fresh for the new wallet" when it carries the new address
  // AND has been re-polled (ts > 0). /api/set-address resets the snapshot
  // (ts=0) and forces a background poll; a brand-new wallet legitimately has
  // worker=null (pool returns 0 — a valid response, not an error), so ts is
  // the reliable "poll landed" signal — not worker presence.
  function snapshotFreshForWallet(snap, address) {
    return !!(snap &&
      String(snap.btc_address || '').toLowerCase() === String(address || '').toLowerCase() &&
      snap.ts > 0);
  }

  // ── HOTFIX v2: deterministic refresh after wallet connect ──
  // A fixed-delay fetch (1.2s) can race a slow pool API and render the
  // still-empty snapshot (ts=0), leaving the dashboard blank until the next
  // poll. The forced poll (set-address → poll_once) runs many external
  // fetches and only stamps ts at the END, so it can take 10-30s. Retry
  // every 1.5s for up to ~30s until the snapshot carries the new address
  // AND ts>0, so the dashboard lights up the moment real data lands. Give
  // up after the budget and render whatever exists — honest: the wallet IS
  // connected; data will arrive on the next scheduled poll.
  //
  // Generation guard: _walletRefreshTarget holds the LATEST wallet the user
  // asked to refresh. A retry chain that started for an older wallet stops
  // silently on its next tick (rapid A→B switching must never let the A
  // chain render B's data or a stale reset state). Only the newest chain
  // renders.
  var _walletRefreshTarget = '';
  function refreshUntilWalletReady(address, attempt) {
    _walletRefreshTarget = address;
    attempt = attempt || 0;
    (typeof authFetch === 'function' ? authFetch('/api/snapshot') : fetch('/api/snapshot'))
      .then(function(r) { return r.json(); })
      .then(function(snap) {
        // A newer wallet was connected — this chain is obsolete, stop now.
        if (address !== _walletRefreshTarget) return;
        if (snapshotFreshForWallet(snap, address)) {
          render(snap);
          return;
        }
        if (attempt < 20) {
          setTimeout(function() { refreshUntilWalletReady(address, attempt + 1); }, 1500);
        } else if (snap) {
          render(snap);
        }
      })
      .catch(function(err) { console.warn('[wallet-changed] refresh error:', err); });
  }

  window.addEventListener('wallet-changed', function(e) {
    var addr = e.detail && e.detail.address;
    if (addr) refreshUntilWalletReady(addr);
  });
  // The IIFE continues below — do NOT close it here!

  // ── FASE 3: Clipboard copy for donation footer ──
  document.addEventListener('click', function(e) {
    var btn = e.target.closest('[data-copy-btn]');
    if (btn) {
      var code = btn.previousElementSibling;
      var addr = code ? code.getAttribute('data-copy') || code.textContent : '';
      if (addr && navigator.clipboard) {
        navigator.clipboard.writeText(addr).then(function() {
          var orig = btn.textContent;
          btn.textContent = '[copied]';
          setTimeout(function() { btn.textContent = orig; }, 2000);
        });
      }
    }
  });

  // ════════════════════════════════════════════════════════════════════════
  // INSTITUTIONAL DASHBOARD · UI CONTROLLER
  // ════════════════════════════════════════════════════════════════════════
  const InstitutionalUI = {
    init: function() {
      this.bindTabs();
      this.bindAIOperator();
    },
    bindTabs: function() {
      var tabBtns = document.querySelectorAll('.tab-btn');
      var tabPanes = document.querySelectorAll('.tab-pane');
      if (!tabBtns.length) return;
      tabBtns.forEach(function(btn) {
        btn.addEventListener('click', function(e) {
          var targetId = e.currentTarget.getAttribute('data-target');
          var targetPane = document.getElementById(targetId);
          if (!targetPane) return;
          tabBtns.forEach(function(b) { b.classList.remove('active'); });
          tabPanes.forEach(function(p) { p.classList.remove('active'); });
          e.currentTarget.classList.add('active');
          targetPane.classList.add('active');
          // When Deep Analytics tab is clicked, resize charts
          // (canvases have display:none; Chart.js can't measure them)
          // requestAnimationFrame ensures browser computed layout after display:block
          if (targetId === 'tab-charts' && typeof charts !== 'undefined') {
            requestAnimationFrame(function() {
              Object.values(charts).forEach(function(ch) {
                if (ch && typeof ch.resize === 'function') ch.resize();
              });
            });
          }
        });
      });
    },
    bindAIOperator: function() {
      var aiToggleBtn = document.getElementById('sidebar-toggle');
      var aiPanel = document.getElementById('ai-operator-panel');
      if (!aiToggleBtn || !aiPanel) return;
      aiToggleBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        aiPanel.classList.toggle('active');
      });
      document.addEventListener('click', function(e) {
        if (aiPanel.classList.contains('active') && !aiPanel.contains(e.target) && !aiToggleBtn.contains(e.target)) {
          aiPanel.classList.remove('active');
        }
      });
    }
  };

  // ════════════════════════════════════════════════════════════════════════
  // INSTITUTIONAL DASHBOARD · CORE DATA BINDER
  // ════════════════════════════════════════════════════════════════════════
  var DashboardCore = {
    renderSnapshot: function(snap) {
      if (!snap) return;
      this.updateTopbar(snap.network, snap.mempool_fees, snap.btc_price, snap.alerts_recent);
      this.updateCommandCenter(snap.worker, snap.axe_fleet, snap.pool, snap.profitability);
      this.updateRadar(snap.proximity, snap.worker);
      this.setSystemStatus('online');
    },
    setText: function(id, text) {
      var el = document.getElementById(id);
      if (el) el.textContent = text || '\u2014';
    },
    setSystemStatus: function(status) {
      var pill = document.getElementById('status-pill');
      if (pill) { pill.className = 'status-indicator ' + status; }
    },
    formatHashrate: function(hs) {
      if (!hs) return '0 H/s';
      if (hs > 1e18) return (hs / 1e18).toFixed(2) + ' EH/s';
      if (hs > 1e15) return (hs / 1e15).toFixed(2) + ' PH/s';
      if (hs > 1e12) return (hs / 1e12).toFixed(2) + ' TH/s';
      if (hs > 1e9) return (hs / 1e9).toFixed(2) + ' GH/s';
      return Number(hs).toLocaleString() + ' H/s';
    },
    updateTopbar: function(net, fees, btc, alerts) {
      var btcPrice = btc && btc.usd ? '$' + Number(btc.usd).toLocaleString() : '--';
      this.setText('n-btc-usd', btcPrice);
      // Network metrics belong to renderNetwork(), including stale badges.
      this.setText('fee-fastest', fees && fees.fastestFee != null ? fees.fastestFee + ' sat/vB' : '--');
      var alertBadge = document.getElementById('alerts-count-badge');
      if (alertBadge && alerts) {
        alertBadge.textContent = alerts.length;
        alertBadge.style.display = alerts.length > 0 ? 'inline-block' : 'none';
      }
    },
    updateCommandCenter: function(worker, fleet, pool, profit) {
      // Issue #51 (audit): do NOT setText on #hero-worker — that id is the
      // WHOLE panel section, so el.textContent wipes every child metric
      // (m-hashrate, m-state, hc-*, hero grid). The hero values are owned by
      // renderHero()/renderHostCore() (called by the original render).
      // p-hashrate, p-workers handled by renderPool() — do not duplicate
      if (profit) {
        this.setText('p-btc-day', profit.net_btc_per_day_pool != null ? profit.net_btc_per_day_pool.toFixed(6) + ' BTC' : '--');
        var fiatDay = profit.fiat_per_day_pool ? profit.fiat_per_day_pool.USD : null;
        this.setText('p-fiat-day', fiatDay != null ? '$' + Number(fiatDay).toLocaleString(undefined, {maximumFractionDigits: 0}) : '--');
      }
    },
    updateRadar: function(prox, worker) {
      if (prox) {
        this.setText('prox-hero-pct', prox.pct_of_network_cur != null ? prox.pct_of_network_cur.toFixed(4) + '%' : '--');
        this.setText('prox-chance', prox.chance_per_share_label || '--');
        this.setText('prox-time', prox.expected_time_human || '--');
        this.setText('bh-distance', prox.distance_label || '--');
        this.setText('bh-p-block', prox.chance_per_share_pct != null ? (Number(prox.chance_per_share_pct) * 100).toFixed(6) + '%' : '--');
      }
      this.setText('prox-hero-best', prox && prox.all_time_best_diff_str ? 'best ' + prox.all_time_best_diff_str : '--');
      this.setText('hunt-metrics-bestdiff', worker && worker.bestDifficulty ? String(worker.bestDifficulty) : '--');
    },
  };

  // ── Extend existing InstitutionalUI to also handle off-canvas AI panel ──
  if (typeof InstitutionalUI !== 'undefined' && InstitutionalUI) {
    var _origBindAI = InstitutionalUI.bindAIOperator;
    InstitutionalUI.bindAIOperator = function() {
      // Call original binding for inline ai-operator-panel
      if (_origBindAI) _origBindAI.call(this);

      // Also bind off-canvas-ai panel — a DEDICATED trigger (#ai-panel-toggle),
      // never the #sidebar-toggle: reusing the sidebar button made the
      // off-canvas panel (z-index 500) cover the ☰ button when both opened,
      // so the second click never reached the sidebar toggle and the sidebar
      // stayed stuck open (E2E topbar-responsive caught it). The AI panel
      // keeps its own close button and outside-click dismiss.
      var toggleBtn = document.getElementById('ai-panel-toggle');
      var panel = document.getElementById('off-canvas-ai');
      var closeBtn = document.getElementById('off-canvas-ai-close');
      if (!toggleBtn || !panel) return;
      _initAiChat('-offcanvas');
      toggleBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        panel.classList.toggle('active');
        if (panel.classList.contains('active')) {
          var input = document.getElementById('ai-input-offcanvas');
          requestAnimationFrame(function() {
            if (input && panel.classList.contains('active')) input.focus({preventScroll: true});
          });
        } else { toggleBtn.focus(); }
      });
      if (closeBtn) {
        closeBtn.addEventListener('click', function() {
          panel.classList.remove('active');
          toggleBtn.focus();
        });
      }
      panel.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && panel.classList.contains('active')) {
          panel.classList.remove('active');
          toggleBtn.focus();
        }
      });
      document.addEventListener('click', function(e) {
        if (panel.classList.contains('active') && !panel.contains(e.target) && !toggleBtn.contains(e.target)) {
          panel.classList.remove('active');
        }
      });
    };

  }

  // Bind only after the drawer extension exists. Deferred/cached scripts
  // can run with an already-ready DOM; initializing above skipped its binding.
  if (document.readyState !== 'loading') {
    InstitutionalUI.init();
  } else {
    document.addEventListener('DOMContentLoaded', function() { InstitutionalUI.init(); });
  }

  // ── Wire DashboardCore into the existing render cycle ──
    var _origRender = render;
    render = function(snap) {
      _origRender(snap);
      DashboardCore.renderSnapshot(snap);
      renderKpiCards(snap);
    };

    // NOTE (dom-scope fix): the main IIFE opened at the top of this file must
    // close at the very END of the file. Previously a stray `})();` here closed
    // the IIFE early, pushing renderKpiCards() and everything below into GLOBAL
    // scope where `dom` (a const inside the IIFE) does not exist — every render
    // (o `renderKpiCards()` citado abaixo mora hoje no `39b-dashboard.js`)
    // threw "ReferenceError: dom is not defined" (throttled to ~5/min in the
    // LIVE LOG). The IIFE now continues to the file's last line.

  // ── Sidebar collapse toggle ──
  document.getElementById('sidebar-collapse')?.addEventListener('click', function() {
    document.getElementById('sidebar')?.classList.toggle('collapsed');
    var btn = document.getElementById('sidebar-collapse');
    if (btn) btn.textContent = document.getElementById('sidebar')?.classList.contains('collapsed') ? '▶' : '◀';
  });

  // ── Docs: IntersectionObserver for active section ──
  var _docsObserver = null;
  var _docsSearchInitialized = false;
  function _initDocsObserver() {
    if (_docsObserver) return;
    // Scoped to the docs container: the LEARNING panel also uses .doc-section
    // markup (whitepaper/library) but must NOT feed the docs active-link
    // highlight — otherwise its sections would steal the observer's focus.
    var docsContainer = document.querySelector('.docs-container');
    var sections = docsContainer ? docsContainer.querySelectorAll('.doc-section') : [];
    if (!sections.length) return;
    var links = document.querySelectorAll('.docs-index__link');
    _docsObserver = new IntersectionObserver(function(entries) {
      var visible = [];
      entries.forEach(function(entry) {
        if (entry.isIntersecting) visible.push(entry.target.id);
      });
      if (!visible.length) return;
      var topId = visible.reduce(function(a, b) {
        var elA = document.getElementById(a), elB = document.getElementById(b);
        return (elA && elA.getBoundingClientRect().top || 0) < (elB && elB.getBoundingClientRect().top || 0) ? a : b;
      });
      links.forEach(function(link) {
        link.classList.toggle('docs-index__link--active', link.getAttribute('data-section') === topId);
      });
    }, { rootMargin: '-80px 0px -60% 0px', threshold: 0 });
    sections.forEach(function(s) { _docsObserver.observe(s); });
  }

  // ── Docs: Search / filter + AUTOCOMPLETE (UX audit · Módulo_09) ──
  // Pure helpers below (docsBuildIndex/docsSearchSuggestions/docsSnippet/
  // docsHighlight) are mirrored in tests/test_app_js_core.js (SUITE 34).
  var _docsIndex = [];       // built once from the .docs-container sections
  var _docsSuggestions = []; // current autocomplete results
  var _docsActive = -1;      // keyboard cursor into _docsSuggestions

  // Build the search index from the docs container (scoped — the LEARNING
  // panel reuses .doc-section markup and must NOT pollute the docs index).
  function docsBuildIndex() {
    var container = document.querySelector('.docs-container');
    if (!container) return [];
    var sections = container.querySelectorAll('.doc-section');
    var idx = [];
    sections.forEach(function(sec) {
      var titleEl = sec.querySelector('.doc-section__title');
      idx.push({
        id: sec.id || '',
        title: titleEl ? titleEl.textContent.trim() : '',
        text: (sec.textContent || '').trim(),
      });
    });
    return idx;
  }

  // Pure: rank sections by query relevance. Title hits rank far above body
  // hits; earlier positions beat later ones. Returns up to `limit` entries
  // as {id, title, snippet} where snippet is a text window around the hit.
  function docsSearchSuggestions(index, q, limit) {
    limit = limit || 6;
    q = String(q || '').trim().toLowerCase();
    if (!q || !index.length) return [];
    var scored = [];
    index.forEach(function(sec) {
      var titleLow = (sec.title || '').toLowerCase();
      var textLow = (sec.text || '').toLowerCase();
      var titleIdx = titleLow.indexOf(q);
      var textIdx = textLow.indexOf(q);
      if (titleIdx === -1 && textIdx === -1) return;
      var score = titleIdx !== -1 ? 100 - titleIdx : 40 - Math.min(textIdx, 40);
      scored.push({ sec: sec, score: score, titleIdx: titleIdx, textIdx: textIdx });
    });
    scored.sort(function(a, b) { return b.score - a.score; });
    return scored.slice(0, limit).map(function(item) {
      var pos = item.titleIdx !== -1 ? Math.max(0, item.titleIdx) : Math.max(0, item.textIdx);
      return {
        id: item.sec.id,
        title: item.sec.title,
        snippet: docsSnippet(item.sec.text, q, pos),
      };
    });
  }

  // Pure: a text window of ±radius chars around `pos`, collapsing whitespace.
  function docsSnippet(text, q, pos, radius) {
    radius = radius || 60;
    var t = String(text || '').replace(/\s+/g, ' ');
    q = String(q || '');
    var start = Math.max(0, pos - radius);
    var end = Math.min(t.length, pos + q.length + radius);
    var snippet = t.slice(start, end);
    if (start > 0) snippet = '\u2026' + snippet;
    if (end < t.length) snippet = snippet + '\u2026';
    return snippet;
  }

  // Pure: escape text and wrap every case-insensitive occurrence of `q` in
  // <mark> for visual highlight inside the suggestion item.
  function docsHighlight(text, q) {
    var t = String(text || '');
    var needle = String(q || '').trim();
    if (!needle) return escapeHtml(t);
    var lower = t.toLowerCase();
    var nl = needle.toLowerCase();
    var out = '';
    var i = 0;
    while (i < t.length) {
      var hit = lower.indexOf(nl, i);
      if (hit === -1) { out += escapeHtml(t.slice(i)); break; }
      out += escapeHtml(t.slice(i, hit));
      out += '<mark>' + escapeHtml(t.slice(hit, hit + needle.length)) + '</mark>';
      i = hit + needle.length;
    }
    return out;
  }

  // ── Learning FAQ loop (Issue #19) — 'was this helpful?' widget ───────
  // Pure helpers below (docsFeedbackPct/docsFeedbackSectionLabel) are
  // mirrored in tests/test_app_js_core.js (SUITE 35).
  function docsFeedbackPct(helpful, total) {
    if (!total) return null;  // honest — no votes, no fabricated %
    return Math.round(helpful / total * 1000) / 10;
  }
  function docsFeedbackSectionLabel(sectionId) {
    const m = String(sectionId || '').match(/^docs[-_](.+)$/);
    return m ? m[1].replace(/[-_]/g, ' ') : String(sectionId || '—');
  }

  var _docsFeedbackState = {};      // section_id -> {helpful, voted}
  var _docsFeedbackInitialized = false;

  function _initDocsFeedback() {
    if (_docsFeedbackInitialized) return;
    const container = document.querySelector('.docs-container');
    if (!container) return;
    const sections = container.querySelectorAll('.doc-section');
    if (!sections.length) return;
    _docsFeedbackInitialized = true;

    sections.forEach(function(sec) {
      const id = sec.id;
      if (!id || sec.querySelector('.doc-feedback')) return;
      const widget = document.createElement('div');
      widget.className = 'doc-feedback';
      widget.setAttribute('data-section', id);
      widget.innerHTML =
        '<span class="doc-feedback__ask">Was this section helpful?</span>' +
        '<button type="button" class="doc-feedback__btn doc-feedback__btn--yes" data-helpful="1" title="Yes — it helped">' + _ic('thumbsUp', 12, true) + 'Yes</button>' +
        '<button type="button" class="doc-feedback__btn doc-feedback__btn--no" data-helpful="0" title="No — could be better">' + _ic('thumbsDown', 12, true) + 'No</button>' +
        '<span class="doc-feedback__state" aria-live="polite"></span>' +
        '<div class="doc-feedback__comment" hidden>' +
        '  <textarea class="doc-feedback__textarea" rows="2" maxlength="500" placeholder="What were you looking for? (feeds the FAQ loop)"></textarea>' +
        '  <button type="button" class="doc-feedback__send">Send</button>' +
        '</div>';
      sec.appendChild(widget);
      _bindDocFeedbackWidget(widget, id);
    });

    // Restore the current tenant's votes so thumbs stay across module switches.
    authFetch('/api/docs/feedback').then(function(r) {
      if (!r.ok) return;
      return r.json();
    }).then(function(data) {
      (data && data.votes || []).forEach(function(v) {
        if (!v || !v.section_id) return;
        // The GET was issued before any POST — skip sections the user already
        // voted on locally so a stale restore never reverts a fresh vote.
        if (_docsFeedbackState[v.section_id]) return;
        _docsFeedbackState[v.section_id] = { helpful: !!v.helpful, voted: true };
        const w = container.querySelector('.doc-feedback[data-section="' + v.section_id + '"]');
        if (w) _docsFeedbackSetState(w, v.section_id, !!v.helpful, '');
      });
    }).catch(function() { /* offline — votes stay local */ });
  }

  function _bindDocFeedbackWidget(widget, sectionId) {
    const yesBtn = widget.querySelector('.doc-feedback__btn--yes');
    const noBtn = widget.querySelector('.doc-feedback__btn--no');
    const commentWrap = widget.querySelector('.doc-feedback__comment');
    const textarea = widget.querySelector('.doc-feedback__textarea');
    const sendBtn = widget.querySelector('.doc-feedback__send');

    yesBtn.addEventListener('click', function() {
      if (_docsFeedbackState[sectionId] && _docsFeedbackState[sectionId].voted) return;
      commentWrap.hidden = true;
      _docsFeedbackVote(sectionId, true, widget, '');
    });
    noBtn.addEventListener('click', function() {
      if (_docsFeedbackState[sectionId] && _docsFeedbackState[sectionId].voted) return;
      commentWrap.hidden = false;
      textarea.focus();
    });
    sendBtn.addEventListener('click', function() {
      if (_docsFeedbackState[sectionId] && _docsFeedbackState[sectionId].voted) return;
      const comment = textarea.value.trim();
      _docsFeedbackVote(sectionId, false, widget, comment);
    });
  }

  function _docsFeedbackVote(sectionId, helpful, widget, comment) {
    const stateEl = widget.querySelector('.doc-feedback__state');
    authFetch('/api/docs/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section_id: sectionId, helpful: helpful, comment: comment })
    }).then(function(r) {
      if (!r.ok) { stateEl.textContent = 'could not save — try again'; return; }
      _docsFeedbackState[sectionId] = { helpful: helpful, voted: true };
      _docsFeedbackSetState(widget, sectionId, helpful, comment);
    }).catch(function() {
      stateEl.textContent = 'offline — not saved';
    });
  }

  function _docsFeedbackSetState(widget, sectionId, helpful, comment) {
    const yesBtn = widget.querySelector('.doc-feedback__btn--yes');
    const noBtn = widget.querySelector('.doc-feedback__btn--no');
    const stateEl = widget.querySelector('.doc-feedback__state');
    const commentWrap = widget.querySelector('.doc-feedback__comment');
    yesBtn.classList.toggle('is-active', !!helpful);
    noBtn.classList.toggle('is-active', !helpful);
    yesBtn.disabled = true;
    noBtn.disabled = true;
    stateEl.textContent = helpful
      ? 'Thanks — glad it helped ✓'
      : (comment ? 'Thanks — we\'ll improve this section' : 'Thanks — feedback recorded');
    commentWrap.hidden = true;
  }

  function _docsCloseSuggestions() {
    var box = document.getElementById('docs-search-suggestions');
    var input = document.getElementById('docs-search-input');
    if (box) { box.innerHTML = ''; box.classList.remove('open'); }
    if (input) input.setAttribute('aria-expanded', 'false');
    _docsSuggestions = [];
    _docsActive = -1;
  }

  function _docsGoTo(id) {
    var el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    var links = document.querySelectorAll('.docs-index__link');
    links.forEach(function(link) {
      link.classList.toggle('docs-index__link--active', link.getAttribute('data-section') === id);
    });
    _docsCloseSuggestions();
  }

  // Render the autocomplete dropdown for the current query. Empty query or
  // no matches produce an honest empty state instead of stale suggestions.
  function _docsRenderSuggestions(q) {
    var box = document.getElementById('docs-search-suggestions');
    var input = document.getElementById('docs-search-input');
    if (!box || !input) return;
    if (!q) { _docsCloseSuggestions(); return; }
    _docsSuggestions = docsSearchSuggestions(_docsIndex, q, 6);
    if (!_docsSuggestions.length) {
      box.innerHTML = '<div class="docs-search__empty">no matches for \u201c' + escapeHtml(q) + '\u201d</div>';
      box.classList.add('open');
      input.setAttribute('aria-expanded', 'true');
      return;
    }
    box.innerHTML = _docsSuggestions.map(function(s, i) {
      return '<button type="button" class="docs-search__item' + (i === _docsActive ? ' active' : '') + '" data-docs-id="' + escapeHtml(s.id) + '" role="option" aria-selected="' + (i === _docsActive) + '">' +
        '<span class="docs-search__item-title">' + docsHighlight(s.title, q) + '</span>' +
        '<span class="docs-search__item-snippet">' + docsHighlight(s.snippet, q) + '</span>' +
        '</button>';
    }).join('');
    box.classList.add('open');
    input.setAttribute('aria-expanded', 'true');
  }

  function _initDocsSearch() {
    if (_docsSearchInitialized) return;
    var input = document.getElementById('docs-search-input');
    var clear = document.getElementById('docs-search-clear');
    var box = document.getElementById('docs-search-suggestions');
    var links = document.querySelectorAll('.docs-index__links .docs-index__link');
    if (!input || !links.length) return;
    _docsSearchInitialized = true;
    _docsIndex = docsBuildIndex();

    input.addEventListener('input', function() {
      var q = this.value.trim().toLowerCase();
      _docsActive = -1;  // reset the keyboard cursor on a new query
      _docsRenderSuggestions(q);
      links.forEach(function(link) {
        var section = document.getElementById(link.getAttribute('data-section'));
        if (!section) return;
        if (!q) {
          section.style.display = '';
          link.style.display = '';
        } else {
          var match = section.textContent.toLowerCase().indexOf(q) !== -1;
          section.style.display = match ? '' : 'none';
          link.style.display = match ? '' : 'none';
        }
      });
      // `block` (not '' — an empty string would remove the inline style and
      // restore the stylesheet's `display:none`, keeping the ✕ button forever
      // invisible; found by the docs-autocomplete E2E).
      if (clear) clear.style.display = q ? 'block' : 'none';
    });

    // Keyboard: ↑/↓ move the cursor, Enter opens the selected section,
    // Escape closes the dropdown.
    input.addEventListener('keydown', function(e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!_docsSuggestions.length) return;
        var step = e.key === 'ArrowDown' ? 1 : -1;
        _docsActive = Math.max(0, Math.min(_docsSuggestions.length - 1, _docsActive + step));
        _docsRenderSuggestions(this.value.trim().toLowerCase());
      } else if (e.key === 'Enter') {
        if (_docsActive >= 0 && _docsSuggestions[_docsActive]) {
          e.preventDefault();
          _docsGoTo(_docsSuggestions[_docsActive].id);
        }
      } else if (e.key === 'Escape') {
        _docsCloseSuggestions();
      }
    });

    // mousedown (not click) so the blur handler below never beats it — the
    // suggestion fires before the input loses focus.
    if (box) {
      box.addEventListener('mousedown', function(e) {
        var item = e.target.closest('.docs-search__item');
        if (item) { e.preventDefault(); _docsGoTo(item.getAttribute('data-docs-id')); }
      });
      // Hover moves the keyboard cursor for Enter-to-open consistency.
      box.addEventListener('mouseover', function(e) {
        var item = e.target.closest('.docs-search__item');
        if (!item) return;
        _docsActive = Array.prototype.indexOf.call(box.children, item);
        var items = box.querySelectorAll('.docs-search__item');
        items.forEach(function(el, i) { el.classList.toggle('active', i === _docsActive); });
      });
    }

    input.addEventListener('blur', function() {
      setTimeout(_docsCloseSuggestions, 120);
    });

    clear?.addEventListener('click', function() {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
  }

  // Initialize docs features once at boot if the section exists
  if (document.getElementById('section-docs')) {
    // Use requestIdleCallback or on first scroll to not block initial render
    var _initDocs = function() {
      _initDocsObserver();
      _initDocsSearch();
      _initDocsFeedback();
    };
    if (window.requestIdleCallback) {
      requestIdleCallback(_initDocs, { timeout: 2000 });
    } else {
      setTimeout(_initDocs, 1500);
    }
  }

  // ── Collapsible FAQ ──
  document.addEventListener('click', function(e) {
    var faqQ = e.target.closest('.doc-faq-item__q');
    if (faqQ) {
      var answer = faqQ.nextElementSibling;
      if (answer && answer.classList.contains('doc-faq-item__a')) {
        if (answer.style.display === 'none') {
          answer.style.display = '';
          faqQ.classList.remove('doc-faq-item__q--collapsed');
        } else {
          answer.style.display = 'none';
          faqQ.classList.add('doc-faq-item__q--collapsed');
        }
      }
    }
  });

  // ── Sidebar module navigation — implemented via activateModule() above ──
  // (SECTION_MAP removido — a navegação agora usa data-module)

  // ── Collapsible panels toggle ──
  document.addEventListener('click', function(e) {
    var toggle = e.target.closest('.panel__toggle');
    if (!toggle) return;
    var panel = toggle.closest('.panel--collapsible');
    if (!panel) return;
    panel.classList.toggle('collapsed');
    toggle.classList.toggle('collapsed');
  });

  // → domínio Dashboard/render() extraído para `static/src/39b-dashboard.js` (RFC 478, Issue 561)

  // ── Close the main IIFE (opened at the top of the file) ──
  // Every handler above lives INSIDE this scope so `dom`, `fmt`, etc. resolve
  // correctly. Do not add code after this line. (O `renderKpiCards()` — citado
  // aqui até o PR 9 — saiu para `static/src/39b-dashboard.js` no PR 10, RFC 478
  // · Issue 561.)
  // ══════════════════════════════════════════════════════════════════════
  // Automations / Alerts / Auto-Pilot / Decision Matrix
  // — domínio extraído de `40-app-logic.js` (RFC 478 · PR 6 · Issue 540)
  // ═════════════════════════════════════════════════════════════════════
  // Movimento MECÂNICO: nenhum nome, id de DOM, contrato de fetch ou formato de
  // payload mudou — as 1.073 linhas abaixo foram recortadas verbatim. Quatro
  // blocos contíguos da tabela de inventário da §3.3:
  //   · R7  — feixes de ALERTAS/EVENTOS do dashboard (`acctRankLabels`,
  //           `renderAccount`, `_staleChip`, `renderBtcPrices`, `renderHalving`,
  //           `renderMempoolFees`, `renderAlerts`, `renderEvents`,
  //           `renderLeaderboard`).
  //   · R13 — DECISION MATRIX + COMMAND CENTER (`renderDecisionMatrix`,
  //           `initDecisionMatrixControls`, `commandCenterCardHtml`,
  //           `_lastCcKey`, `renderCommandCenter`, `initCommandCenterControls`).
  //   · R16 — AUTO-PILOT: arming (`_apArmed`/`_apSetUi`/`_apSetArmed`/
  //           `_initAutoPilotToggle`/`_initAutoPilotAutoToggle`), advisory e
  //           dry-run (`_apDr*`, `_initAutoPilotDryRun`).
  //   · R26 — ALERT CENTER / AUTOMATIONS (`acState`, `severityClass`,
  //           `severityLabel`, `ac*`, `acShowTab` e o bloco de topo que injeta a
  //           tab-strip e registra os listeners).
  //
  // ⚠ POR QUE ESTE FRAGMENTO PODE VIR **DEPOIS** DO 40 (ao contrário do
  // `39-terminal.js`, que precisou vir antes) — a regra da §3.3 é sobre
  // ESTADO lido por chamada de nível de módulo, e aqui isso não acontece:
  //   · R7/R13/R16 têm ZERO statements de topo; R26 tem UM
  //     (`if (dom.openAlertCenter) { … }`), que só injeta a tab-strip e
  //     registra listeners — inerte por ordem.
  //   · o prefixo SÍNCRONO do `boot()` chama `initDecisionMatrixControls()` e
  //     `initCommandCenterControls()` (R13). São declarações de função
  //     (hoisted em todo o IIFE) e ambas leem apenas `document` — nenhum
  //     estado movido.
  //   · os 12 nomes de estado movido (`_lastCcKey`, `_apArmed`,
  //     `_apToggleInit`, `_apAuto`, `_apAutoToggleInit`, `_apRecs`, `_apAudit`,
  //     `_apRecsInit`, `_apDrInit`, `acState`, `severityClass`,
  //     `severityLabel`) não são lidos em NENHUM outro ponto do 40 fora
  //     dos blocos (a única menção é um comentário em
  //     `setHtmlIfChanged`) nem em nenhum outro fragmento.
  //   · `render()` (fica no god file) chama `renderAccount`, `renderBtcPrices`,
  //     `renderHalving`, `renderMempoolFees`, `renderDecisionMatrix`,
  //     `renderAlerts`, `renderEvents`, `renderLeaderboard`,
  //     `renderCommandCenter` e `renderAiOperator` → `_apSetUi`/
  //     `_initAutoPilot*`; esses caminhos só existem via `await
  //     fetchSnapshot()` ou pelo `onmessage` do SSE — isto é, depois de o
  //     IIFE inteiro ser avaliado.
  //   · `restoreActiveModule` (IIFE de topo) → `activateModule` →
  //     `_doActivateModule` foi varrido: não chama nenhum símbolo movido.
  //   · a direção inversa é segura por construção: 41 é avaliado depois do
  //     39b e do 40, então todo `const`/`let` do god file (incl.
  //     `_lastSnapshot`, hoje no `39b-dashboard.js` — PR 10 · Issue 561) já
  //     está inicializado.
  //
  // Estado compartilhado que NÃO viajou: o do Fleet Command Center
  // (`_ccLastFleet`/`_ccView`/`_ccHrSeries`/`_ccHrHist`/`_ccShareSeen`, que o
  // `boot()` toca de forma síncrona antes de o 48 existir) — permanece no
  // `40-app-logic.js`. O `_lastSnapshot` que este arquivo citava saiu para o
  // `39b-dashboard.js` no PR 10, sem mudar a conclusão acima (39b < 41).

  // ↳ R7 — feeds de alertas/eventos do dashboard + painel de conta

// P0-5 // Pure wallet-rank resolver — single source of truth for the
// COMBINED / DIFF RANK / LOYALTY RANK account panel. The pool account API
// often omits these fields, so the C3 fallback derives an honest label from
// metadata.block_count (blocks found in this pool session). Combined is
// derived from the diff+block signals when the backend sends no score.
// Mirrored in tests/test_app_js_core.js.
function acctRankLabels(acct) {
  acct = acct || {};
  const bc = (acct.metadata && acct.metadata.block_count) || acct.blocks_found || 0;
  const rank = acct.diff_rank || acct.diffRank;
  let diff;
  if (rank && rank !== '\u2014' && rank !== '--') diff = String(rank);
  else if (bc >= 10000) diff = 'TOP 1%';
  else if (bc >= 1000) diff = 'TOP 10%';
  else if (bc >= 100) diff = 'TOP 25%';
  else if (bc > 0) diff = 'ACTIVE';
  else diff = '\u2014';
  const loyaltyRaw = acct.loyalty_rank || acct.loyaltyRank;
  const loyalty = (loyaltyRaw && loyaltyRaw !== '\u2014' && loyaltyRaw !== '--') ? String(loyaltyRaw)
    : (bc > 0 ? 'ACTIVE' : '\u2014');
  const combinedRaw = acct.combined_score || acct.combinedScore;
  let combined;
  if (combinedRaw != null && combinedRaw !== '' && Number(combinedRaw) > 0) {
    combined = Number(combinedRaw) >= 1000 ? String(Math.round(Number(combinedRaw))) : Number(combinedRaw).toFixed(2);
  } else if (diff !== '\u2014' && diff !== 'ACTIVE') {
    combined = 'D:' + diff;
  } else {
    combined = '\u2014';
  }
  return { diff: diff, loyalty: loyalty, combined: combined };
}

function renderAccount(acct) {
  if (!acct) return;
  if (dom.acctLn) dom.acctLn.textContent = acct.ln_address || acct.lightning || '\u2014';
  if (dom.acctTotalDiff) dom.acctTotalDiff.textContent = fmt.diff(acct.total_diff || acct.totalDifficulty);
  if (dom.acctHighestBlock) dom.acctHighestBlock.textContent = acct.metadata?.highest_blockheight != null ? '#' + Number(acct.metadata.highest_blockheight).toLocaleString() : '\u2014';
  // P0-5: single resolver — diff/loyalty/combined with C3 fallback (was
  // duplicated inline; the DashboardCore.updateDataGrids pass then stomped
  // these with '--', hiding every fallback label).
  const labels = acctRankLabels(acct);
  if (dom.acctDiffRank) dom.acctDiffRank.textContent = labels.diff;
  if (dom.acctLoyaltyRank) dom.acctLoyaltyRank.textContent = labels.loyalty;
  if (dom.acctCombined) dom.acctCombined.textContent = labels.combined;
  if (dom.acctBlocksBadge) {
    const bc = acct.metadata?.block_count || acct.blocks_found || 0;
    dom.acctBlocksBadge.textContent = Number(bc).toLocaleString() + ' BLOCK' + (Number(bc) !== 1 ? 'S' : '');
  }
}

  // Stale-while-revalidate badge: when the backend serves the last REAL
  // cached value (provider briefly down), show an honest "dados em cache"
  // chip instead of pretending the number is live. Each element owns its own
  // chip (el._staleChipEl) so sibling fields in the SAME parent row (e.g.
  // sbNetDiff + sbNetPrice) never remove/overwrite each other's chip.
  function _staleChip(el, stale, label) {
    if (!el) return;
    if (!stale) {
      if (el._staleChipEl) {
        el._staleChipEl.remove();
        el._staleChipEl = null;
      }
      return;
    }
    if (!el._staleChipEl) {
      el._staleChipEl = document.createElement('span');
      el._staleChipEl.className = 'stale-chip';
      el.after(el._staleChipEl);
    }
    el._staleChipEl.textContent = label || 'dados em cache';
    el._staleChipEl.title = 'Fonte externa indisponível — exibindo o último valor real coletado';
  }

  function renderBtcPrices(btc) {
    // Call _staleChip BEFORE the early return so an orphan chip is removed
    // when a later snapshot arrives without a btc_price block (honest state).
    _staleChip(dom.nBtcUsd, !!(btc && btc.stale), 'preço em cache');
    if (!btc) return;
    if (dom.nBtcUsd) dom.nBtcUsd.textContent = btc.usd ? `$${Number(btc.usd).toLocaleString()}` : '\u2014';
    if (dom.nBtcBrl) dom.nBtcBrl.textContent = btc.brl ? `R$${Number(btc.brl).toLocaleString()}` : '\u2014';
    if (dom.nBtcEur) dom.nBtcEur.textContent = btc.eur ? `€${Number(btc.eur).toLocaleString()}` : '\u2014';
    if (dom.nBtcGbp) dom.nBtcGbp.textContent = btc.gbp ? `£${Number(btc.gbp).toLocaleString()}` : '\u2014';
    if (dom.nBtcJpy) dom.nBtcJpy.textContent = btc.jpy ? `¥${Number(btc.jpy).toLocaleString()}` : '\u2014';
    if (dom.nBtcKrw) dom.nBtcKrw.textContent = btc.krw ? `₩${Number(btc.krw).toLocaleString()}` : '\u2014';
    if (dom.nBtcCny) dom.nBtcCny.textContent = btc.cny ? `CN¥${Number(btc.cny).toLocaleString()}` : '\u2014';
  }

  function renderHalving(h) {
    if (!h) return;
    if (dom.hBlocks) dom.hBlocks.textContent = h.blocks_remaining != null ? h.blocks_remaining.toLocaleString() : '\u2014';
    if (dom.hDays) dom.hDays.textContent = h.estimated_days_remaining != null ? `${Math.round(h.estimated_days_remaining)}d` : '\u2014';
    if (dom.hCurReward) dom.hCurReward.textContent = h.current_reward_btc != null ? `${h.current_reward_btc} BTC` : '\u2014';
    if (dom.hNextReward) dom.hNextReward.textContent = h.next_reward_btc != null ? `${h.next_reward_btc} BTC` : '\u2014';
    if (dom.hNextHeight) dom.hNextHeight.textContent = h.next_height != null ? `#${h.next_height.toLocaleString()}` : '\u2014';
  }

  function renderMempoolFees(f) {
    if (!f) return;
    const set = (el, v) => { if (el) el.textContent = v != null ? `${v} sat/vB` : '\u2014'; };
    set(dom.feeEconomy, f.economyFee); set(dom.feeHour, f.hourFee); set(dom.feeHalfhour, f.halfHourFee);
    set(dom.feeFastest, f.fastestFee); set(dom.feeMinimum, f.minimumFee);
  }

  function renderAlerts(alerts) {
    if (!dom.alertsList) return;
    if (alerts == null) {
      setHtmlIfChanged(dom.alertsList, '<li class="alert-empty">loading operational alerts…</li>');
      if (dom.alertsCountBadge) dom.alertsCountBadge.textContent = 'loading';
      return;
    }
    if (!alerts || !alerts.length) {
      setHtmlIfChanged(dom.alertsList, '<li class="alert-empty">no alerts reported — device and source health are not established by an empty alert list</li>');
      if (dom.alertsCountBadge) dom.alertsCountBadge.textContent = '0 active';
      return;
    }
    const severityRank = { CRIT: 4, CRITICAL: 4, ERROR: 4, WARN: 3, WARNING: 3, INFO: 2, SUCCESS: 1 };
    const ordered = alerts.slice().sort((a, b) => {
      const rank = (severityRank[String(b?.severity || '').toUpperCase()] || 0) - (severityRank[String(a?.severity || '').toUpperCase()] || 0);
      return rank || (Number(b?.ts || 0) - Number(a?.ts || 0));
    });
    const criticalCount = ordered.filter(a => (severityRank[String(a?.severity || '').toUpperCase()] || 0) >= 4).length;
    if (dom.alertsCountBadge) dom.alertsCountBadge.textContent = `${alerts.length} active${criticalCount ? ' · ' + criticalCount + ' critical' : ''}`;
    setHtmlIfChanged(dom.alertsList, ordered.slice(0, 10).map(a => `
      <li class="alert-item SEVERITY-${escapeHtml(a.severity || 'INFO')}">
        <span class="alert-icon" aria-hidden="true">!</span>
        <span class="alert-msg"><strong>${escapeHtml(String(a.severity || 'INFO').toUpperCase())}</strong> · ${escapeHtml(a.message || '')}<small>${escapeHtml(a.category || 'uncategorized')}${a.device_id ? ' · ' + escapeHtml(a.device_id) : ''}</small></span>
        <span class="alert-time">${fmt.age(a.ts)}</span>
        ${a.device_id ? '<button type="button" class="chip alert-inspect" data-device-id="' + escapeHtml(a.device_id) + '">INSPECT ASIC</button>' : ''}
      </li>`).join(''));
    dom.alertsList.querySelectorAll('.alert-inspect').forEach(button => {
      button.addEventListener('click', () => {
        activateModule('fleet');
        const id = button.dataset.deviceId;
        if (id) setTimeout(() => openAxeDetail(id), 0);
      });
    });
  }

  function renderEvents(events) {
    if (!dom.eventsTbody) return;
    if (!events || !events.length) { setHtmlIfChanged(dom.eventsTbody, '<tr><td colspan="5" class="empty">awaiting data\u2026</td></tr>'); return; }
    setHtmlIfChanged(dom.eventsTbody, events.map(e => `<tr><td>#${escapeHtml(e.block_height || e.block || '\u2014')}</td><td>${escapeHtml(fmt.shortAddr(e.address || ''))}</td><td>${escapeHtml(fmt.diff(e.difficulty))}</td><td>${escapeHtml(fmt.age(e.block_timestamp || e.ts))}</td><td>${e.claimed ? 'YES' : 'NO'}</td></tr>`).join(''));
  }

  function renderLeaderboard(lb) {
    if (!dom.lbTbody) return;
    if (!lb || !lb.length) { setHtmlIfChanged(dom.lbTbody, '<tr><td colspan="6" class="empty">awaiting data\u2026</td></tr>'); return; }
    setHtmlIfChanged(dom.lbTbody, lb.map((r, i) => `<tr><td>${i+1}</td><td>${escapeHtml(fmt.shortAddr(r.address))}</td><td>${escapeHtml(r.diff_rank || r.diffRank || '\u2014')}</td><td>${escapeHtml(r.loyalty_rank || r.loyalty || '\u2014')}</td><td>${escapeHtml(r.combined_score || r.score || '\u2014')}</td><td>${escapeHtml(r.total_blocks || r.blocks || 0)}</td></tr>`).join(''));
  }

  let _lbRows = [];
  let _lbHasMore = false;
  let _lbLoading = false;
  let _lbTotal = 0;
  let _lbError = '';

  function paintLeaderboardPager() {
    const btn = document.getElementById('lb-load-more');
    const totalEl = document.getElementById('leaderboard-total');
    if (totalEl) {
      totalEl.textContent = String(_lbRows.length) + (_lbTotal > _lbRows.length ? ' / ' + _lbTotal : '') + ' miners';
    }
    if (btn) {
      btn.hidden = !_lbHasMore;
      btn.disabled = _lbLoading;
      btn.setAttribute('aria-busy', _lbLoading ? 'true' : 'false');
      btn.textContent = _lbLoading ? 'LOADING…' : (_lbError ? 'RETRY LOAD MORE' : 'LOAD MORE');
      btn.title = _lbError;
    }
  }

  function resetLeaderboardFromSnapshot(snap) {
    const rows = (snap && snap.leaderboard_table_top_30) || [];
    const head = Array.isArray(rows) ? rows.slice() : [];
    // Keep pages the operator explicitly loaded. The 15s full poll owns the
    // first 30 rows but must not collapse an expanded table back to 30.
    _lbRows = mergeLeaderboardHead(_lbRows, head);
    const total = Number(snap && snap.leaderboard_total);
    _lbTotal = isFinite(total) ? Math.max(total, _lbRows.length) : _lbRows.length;
    _lbHasMore = _lbRows.length < _lbTotal;
    _lbError = '';
    renderLeaderboard(_lbRows);
    paintLeaderboardPager();
  }

  async function loadMoreLeaderboard() {
    if (_lbLoading || !_lbHasMore) return;
    _lbLoading = true;
    _lbError = '';
    paintLeaderboardPager();
    try {
      const r = await fetch('/api/leaderboard?offset=' + _lbRows.length + '&limit=50');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const data = await r.json();
      const extra = Array.isArray(data && data.entries) ? data.entries : [];
      _lbRows = _lbRows.concat(extra);
      const total = Number(data && data.total);
      _lbTotal = isFinite(total) ? Math.max(total, _lbRows.length) : _lbRows.length;
      _lbHasMore = !!(data && data.has_more);
      renderLeaderboard(_lbRows);
    } catch (err) {
      _lbError = 'Leaderboard unavailable; click to retry.';
      logMessage('LEADERBOARD', 'Load more failed: ' + (err && err.message || 'unknown error'), 'WARN');
    } finally {
      _lbLoading = false;
      paintLeaderboardPager();
    }
  }

  function initLeaderboardPager() {
    const btn = document.getElementById('lb-load-more');
    if (!btn || btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', function () { loadMoreLeaderboard(); });
  }

  // ↳ R13 — Decision Matrix + Command Center (cards contextuais do snapshot)

  // ── P0-2: Decision Matrix — solo vs pool vs lease (capital allocation) ──
  // Render the normalized economic scenario matrix, preserving UNKNOWN,
  // NOT CONFIGURED, and N/A instead of translating unavailable values to zero.
  function renderDecisionMatrix(p) {
    const dm = (p && p.decision_matrix) || null;
    const rows = (dm && dm.rows) || {};
    const el = (id) => document.getElementById(id);
    const usd = (v) => (v != null && isFinite(v)) ? '$' + Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '/d' : '—';
    const days = (v) => (v != null && isFinite(v)) ? (v >= 365 ? (v/365).toFixed(1) + 'y' : Math.round(v) + 'd') : '—';
    const pct = (v) => (v != null && isFinite(v)) ? (v < 1 ? v.toFixed(4) : v.toFixed(1)) + '%' : '—';

    const matrix = (p && p.economic_scenarios) || null;
    const scenarios = (matrix && matrix.scenarios) || {};
    const statusText = (cell, formatter) => {
      if (!cell || cell.value == null) return (cell && cell.status) || 'UNKNOWN';
      return formatter(cell.value);
    };
    const scenarioValue = (name, metric, formatter) => statusText(
      scenarios[name] && scenarios[name][metric], formatter
    );
    if (matrix) {
      const poolEl = el('dm-pool-usd'); if (poolEl) poolEl.textContent = scenarioValue('POOL', 'modeled_net_usd_per_day', usd);
      const soloEl = el('dm-solo-time'); if (soloEl) soloEl.textContent = scenarioValue('SOLO', 'modeled_ev_btc_per_day', (v) => Number(v).toFixed(8) + ' BTC/d');
      const soloSub = el('dm-solo-sub');
      if (soloSub) {
        const probability = scenarios.SOLO && scenarios.SOLO.p_block_selected_window_pct;
        const net = scenarios.SOLO && scenarios.SOLO.modeled_net_usd_per_day;
        const pText = statusText(probability, (v) => 'P(block/24h) ' + pct(v));
        const netText = statusText(net, usd);
        soloSub.textContent = 'modeled EV · ' + netText + ' · ' + pText;
      }
      const leaseEl = el('dm-lease-usd'); if (leaseEl) leaseEl.textContent = scenarioValue('LEASE', 'modeled_net_usd_per_day', usd);
      const rentalEl = el('dm-rental-usd'); if (rentalEl) rentalEl.textContent = scenarioValue('RENTAL', 'modeled_net_usd_per_day', usd);
      const poolCost = el('dm-pool-cost'); if (poolCost) poolCost.textContent = scenarioValue('POOL', 'direct_cost_usd_per_day', usd);
      const soloCost = el('dm-solo-cost'); if (soloCost) soloCost.textContent = scenarioValue('SOLO', 'direct_cost_usd_per_day', usd);
      const rentalCost = el('dm-rental-cost'); if (rentalCost) rentalCost.textContent = scenarioValue('RENTAL', 'direct_cost_usd_per_day', usd);
      const leaseCost = el('dm-lease-cost'); if (leaseCost) leaseCost.textContent = scenarioValue('LEASE', 'direct_cost_usd_per_day', usd);
      const horizonEl = el('dm-horizon'); if (horizonEl) horizonEl.textContent = 'MODELED · ' + String(matrix.horizon || 'UNKNOWN');
    } else {
      const poolEl = el('dm-pool-usd'); if (poolEl) poolEl.textContent = usd(rows.pool && rows.pool.net_usd_per_day);
      const soloEl = el('dm-solo-time'); if (soloEl) soloEl.textContent = days(rows.solo && rows.solo.expected_time_days);
      const leaseEl = el('dm-lease-usd'); if (leaseEl) leaseEl.textContent = usd(rows.lease && rows.lease.net_usd_per_day);
    }
    const legacyComparable = Number.isFinite(rows.pool && rows.pool.net_usd_per_day) && Number.isFinite(rows.lease && rows.lease.net_usd_per_day);
    const matrixBest = matrix && ['POOL', 'RENTAL', 'LEASE'].includes(matrix.best_option) ? matrix.best_option.toLowerCase() : null;
    const best = matrix ? matrixBest : (legacyComparable && dm && ['pool', 'lease'].includes(dm.best_option) ? dm.best_option : null);
    const bestEl = el('dm-best-badge'); if (bestEl) bestEl.textContent = best ? 'BEST: ' + best.toUpperCase() : 'INSUFFICIENT DATA';
    const recoEl = el('dm-reco'); if (recoEl) recoEl.textContent = matrix
      ? matrix.recommendation
      : (best ? dm.recommendation : 'Comparable pool and lease estimates are required. Solo shows a model mean, not a deadline or guaranteed payout.');
    const beEl = el('dm-breakeven');
    if (beEl) {
      const be = dm && dm.breakeven_cost_per_th_day;
      beEl.textContent = (be != null && isFinite(be)) ? 'break-even $' + Number(be).toFixed(4) + '/TH·d' : 'break-even —';
    }
    // P0-3: one-click affiliate link — honest, only operator-configured URLs.
    // Null/absent → button stays hidden; the BEST OFFER CTA remains the fallback.
    const buyEl = el('dm-buy-affiliate');
    const aff = dm && dm.affiliate;
    if (buyEl) {
      if (aff && aff.url) {
        buyEl.hidden = false;
        buyEl.innerHTML = _ic('zap', 12, true) + 'BUY ' + escapeHtml(String(aff.provider || '').toUpperCase());
        buyEl.onclick = () => { window.open(aff.url, '_blank', 'noopener'); };
      } else {
        buyEl.hidden = true;
        buyEl.onclick = null;
      }
    }
  }

  // P0-2: CTA — jump to the best offer in the offers grid (no fake affiliate
  // link: the honest action is to surface the cheapest real market quote).
  function initDecisionMatrixControls() {
    const btn = document.getElementById('dm-goto-offers');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const grid = document.getElementById('mkt-grid');
      if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  // ── P0-3: Command Center — contextual action cards ──
  // Renders snap.command_center (backend-aggregated, advisory-only) into the
  // cc-grid. Each card carries only an internal module/panel destination;
  // Command Center never opens commercial URLs. Pure helper mirrored in
  // tests/test_app_js_core.js.
  function commandCenterCardHtml(card) {
    if (!card || typeof card !== 'object') return '';
    const sev = String(card.severity || 'info').toLowerCase();
    const esc = escapeHtml;
    const target = String(card.target || '');
    const panel = String(card.panel || '');
    return (
      '<button type="button" class="cc-card cc-card--' + sev + '" ' +
      'data-cc-target="' + esc(target) + '" ' +
      'data-cc-panel="' + esc(panel) + '">' +
      '<span class="cc-card__title">' + esc(card.title || 'Atenção') + '</span>' +
      '<span class="cc-card__message">' + esc(card.message || '') + '</span>' +
      '<span class="cc-card__action">' + esc(card.action || 'IR') + ' →</span>' +
      '</button>'
    );
  }

  // P0-5 audit: the Command Center re-wrote #cc-grid.innerHTML on EVERY
  // 15s snapshot, even when the cards were byte-identical. With the
  // backend aggregating fresh dicts each poll, the panel visibly flickered
  // ("infinite blinking") as buttons were destroyed/recreated. Skip the
  // DOM write when the serialized cards match the previous render — the
  // badge still updates (cheap), so severity changes always surface.
  let _lastCcKey = null;
  function renderCommandCenter(snap) {
    const grid = document.getElementById('cc-grid');
    if (!grid) return;
    const badge = document.getElementById('cc-status-badge');
    const cards = (snap && Array.isArray(snap.command_center))
      ? snap.command_center.filter(function(c) {
          return c && c.id !== 'affiliate_buy' && !c.url;
        })
      : [];
    // Stable serialization key: id + severity + title + message.
    // Messages are DYNAMIC (proximity_streak embeds the live 1h trend %,
    // negative_operation embeds the $ amount) — a key of id|severity
    // alone froze the card text on the first render (reviewer catch). Only
    // skip the DOM write when the rendered text is truly identical.
    const key = cards.map(c => (c && c.id || '') + '|' + (c && c.severity || '') + '|' + (c && c.title || '') + '|' + (c && c.message || '')).join('\n');
    const keyChanged = key !== _lastCcKey;
    _lastCcKey = key;
    if (keyChanged) {
      if (cards.length === 0) {
        grid.innerHTML = (
          '<div class="empty-state" style="grid-column:1/-1;border:none;padding:10px">' +
          '<div class="empty-state__icon">⌘</div>' +
          '<div class="empty-state__title">Sem diagnósticos</div>' +
          '<div class="empty-state__desc">Nenhum diagnóstico foi gerado para a telemetria disponível.</div>' +
          '</div>'
        );
      } else {
        grid.innerHTML = cards.map(commandCenterCardHtml).join('');
      }
    }
    if (badge) {
      const count = cards.length;
      const next = count + ' action' + (count === 1 ? '' : 's');
      if (badge.textContent !== next) badge.textContent = next;
      const topSev = cards[0] && cards[0].severity;
      const cls = 'badge ' + (topSev === 'crit' || topSev === 'warn' ? 'badge--amber' : topSev === 'gold' ? 'badge--gold' : 'badge--green');
      if (badge.className !== cls) badge.className = cls;
    }
  }

  function initCommandCenterControls() {
    const grid = document.getElementById('cc-grid');
    if (!grid) return;
    grid.addEventListener('click', (e) => {
      const card = e.target.closest ? e.target.closest('.cc-card') : null;
      if (!card) return;
      const target = card.getAttribute('data-cc-target');
      if (target) activateModule(target);
      const panel = card.getAttribute('data-cc-panel');
      if (panel) {
        // Scroll after module activation settles visibility (charts resize,
        // panels unhide). Small delay keeps the scroll target measurable.
        setTimeout(() => {
          const el = document.getElementById(panel);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
    });
  }

  // ↳ R16 — Auto-Pilot: arming, advisory e dry-run

  // ── Auto-Pilot arm/disarm toggle (automations module) ─────────────
  // Backend: POST /api/automation/arm {armed} (fail-closed per tenant) +
  // GET /api/automation/status (armed + action budget). Arming enables
  // autonomous rule actions, so it requires typed confirmation.
  let _apControlSessionGeneration = 0;
  let _apArmedStatusGeneration = 0;
  let _apAutoStatusGeneration = 0;
  let _apArmed = false;
  function _apUnknownControl(kind, reason) {
    const prefix = kind === 'armed' ? 'ap-armed' : 'ap-auto';
    const label = document.getElementById(prefix + '-label');
    const btn = document.getElementById(prefix + '-btn');
    const dot = document.getElementById(prefix + '-dot');
    if (label) label.textContent = 'UNKNOWN';
    if (btn) { btn.disabled = true; btn.classList.remove('is-armed'); btn.title = reason || 'Operational status unavailable; reopen Automations to retry'; }
    if (dot) { dot.style.background = 'var(--text-tertiary)'; dot.style.boxShadow = 'none'; }
    const badge = document.getElementById(kind === 'armed' ? 'ap-budget-badge' : 'ap-auto-pro-badge');
    if (badge) { badge.textContent = '—'; badge.className = 'badge badge--mute'; badge.title = reason || 'Status unknown'; }
  }
  let _apToggleInit = false;

  function _apSetUi(armed) {
    _apArmed = !!armed;
    const btn = document.getElementById('ap-armed-btn');
    const label = document.getElementById('ap-armed-label');
    const dot = document.getElementById('ap-armed-dot');
    if (label) label.textContent = armed ? 'ARM' : 'OFF';
    if (btn) {
      btn.disabled = false;
      btn.classList.toggle('is-armed', armed);
      btn.title = armed
        ? 'Auto-Pilot ARMADO — as regras executam ações sozinhas. Clique para desarmar.'
        : 'Auto-Pilot desarmado — as regras não executam. Clique para armar (requer confirmação por digitação).';
    }
    if (dot) {
      dot.style.background = armed ? 'var(--green)' : 'var(--orange)';
      dot.style.boxShadow = armed ? '0 0 8px rgba(0,200,83,0.8)' : '0 0 6px rgba(255,160,0,0.6)';
    }
  }

  async function _apRefreshStatus() {
    const session = _apControlSessionGeneration, generation = ++_apArmedStatusGeneration;
    try {
      const r = await authFetch('/api/automation/status');
      if (session !== _apControlSessionGeneration || generation !== _apArmedStatusGeneration) return;
      if (!r.ok) throw new Error('Operational status unavailable (HTTP ' + r.status + ')');
      const d = await r.json();
      if (session !== _apControlSessionGeneration || generation !== _apArmedStatusGeneration) return;
      if (!d || typeof d.armed !== 'boolean') throw new Error('Invalid operational status');
      _apSetUi(d.armed);
      const badge = document.getElementById('ap-budget-badge');
      if (badge && typeof d.max_actions_per_window === 'number') {
        const used = d.actions_in_window || 0;
        const mins = Math.round((d.action_window_seconds || 3600) / 60);
        badge.textContent = used + '/' + d.max_actions_per_window + ' ações';
        badge.title = 'Auto-Pilot: ' + used + ' ação(ões) na janela de ' + mins + 'min (limite ' + d.max_actions_per_window + ')';
        badge.classList.toggle('badge--amber', used > 0);
        badge.classList.toggle('badge--mute', used === 0);
      }
    } catch (error) {
      if (session === _apControlSessionGeneration && generation === _apArmedStatusGeneration) _apUnknownControl('armed', error.message);
    }
  }

  async function _apSetArmed(armed) {
    const session = _apControlSessionGeneration;
    const btn = document.getElementById('ap-armed-btn');
    setBtnLoading(btn, true);
    try {
      const r = await authFetch('/api/automation/arm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ armed: armed }),
      });
      const d = await r.json().catch(() => ({}));
      if (session !== _apControlSessionGeneration) return false;
      if (!r.ok || !d.success) {
        showToast('error', '⚠ Auto-Pilot: ' + (d.error || ('HTTP ' + r.status)));
        _apRefreshStatus();
        return false;
      }
      _apSetUi(!!d.armed);
      showToast('success', armed ? '🛡 Auto-Pilot ARMADO — regras executam sozinhas' : 'Auto-Pilot desarmado');
      _apRefreshStatus();
      return true;
    } catch (e) {
      if (session !== _apControlSessionGeneration) return false;
      showToast('error', '⚠ falha de rede ao alterar o Auto-Pilot');
      return false;
    } finally {
      if (session === _apControlSessionGeneration) setBtnLoading(btn, false);
    }
  }

  function _initAutoPilotToggle() {
    if (_apToggleInit) return;
    _apToggleInit = true;

    const btn = document.getElementById('ap-armed-btn');
    if (btn) {
      btn.addEventListener('click', () => {
        if (_apArmed) { _apSetArmed(false); return; }  // disarm is safe — direct
        const m = document.getElementById('ap-arm-modal');
        const input = document.getElementById('ap-arm-type');
        const confirm = document.getElementById('ap-arm-confirm');
        const status = document.getElementById('ap-arm-modal-status');
        if (m && input && confirm) {
          input.value = '';
          confirm.disabled = true;
          if (status) status.textContent = '';
          openModalAnimated(m);
          setTimeout(() => input.focus(), 50);
        }
      });
    }

    const m = document.getElementById('ap-arm-modal');
    if (m) {
      m.addEventListener('click', (e) => {
        if (e.target.matches('[data-close]') || e.target === m) closeModalAnimated(m);
      });
    }

    const input = document.getElementById('ap-arm-type');
    const confirm = document.getElementById('ap-arm-confirm');
    if (input && confirm) {
      const consent = document.getElementById('ap-arm-consent');
      const _checkArmReady = () => {
        confirm.disabled = !(input.value.trim().toUpperCase() === 'ARMAR' && consent && consent.checked);
      };
      input.addEventListener('input', _checkArmReady);
      if (consent) consent.addEventListener('change', _checkArmReady);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !confirm.disabled) confirm.click();
      });
      confirm.addEventListener('click', async () => {
        confirm.disabled = true;
        const ok = await _apSetArmed(true);
        const modal = document.getElementById('ap-arm-modal');
        if (modal) modal.classList.remove('modal--open');
        if (!ok) {
          input.value = '';
        }
      });
    }

    _apRefreshStatus();
    _apRefreshAutoStatus();
  }

  // ── Issue #178 · Auto-Pilot AUTONOMOUS — execução autônoma (PRO gate) ──
  // Backend: GET /api/auto-pilot/autonomous (pro/armed/autonomous),
  // POST /api/auto-pilot/autonomous {autonomous} (gate PRO → 402 em modo
  // licensed sem chave). Fase 4 do Big Bet: quando PRO + armado + ON, o
  // piloto executa sozinho restart/pause das recomendações físicas.
  let _apAuto = false;
  let _apAutoToggleInit = false;

  function _apSetAutoUi(auto) {
    _apAuto = !!auto;
    const btn = document.getElementById('ap-auto-btn');
    const label = document.getElementById('ap-auto-label');
    const dot = document.getElementById('ap-auto-dot');
    if (label) label.textContent = auto ? 'ON' : 'OFF';
    if (btn) {
      btn.disabled = false;
      btn.classList.toggle('is-armed', auto);
      btn.title = auto
        ? 'EXECUÇÃO AUTÔNOMA ON — o piloto executa restart/pause sozinho (PRO + armado). Clique para desligar.'
        : 'EXECUÇÃO AUTÔNOMA OFF — as recomendações ficam manuais. Clique para ligar (requer PRO + armado).';
    }
    if (dot) {
      dot.style.background = auto ? 'var(--green)' : 'var(--orange)';
      dot.style.boxShadow = auto ? '0 0 8px rgba(0,200,83,0.8)' : '0 0 6px rgba(255,160,0,0.6)';
    }
  }

  async function _apRefreshAutoStatus() {
    const session = _apControlSessionGeneration, generation = ++_apAutoStatusGeneration;
    try {
      const r = await authFetch('/api/auto-pilot/autonomous');
      if (session !== _apControlSessionGeneration || generation !== _apAutoStatusGeneration) return;
      if (!r.ok) throw new Error('Autonomous status unavailable (HTTP ' + r.status + ')');
      const d = await r.json();
      if (session !== _apControlSessionGeneration || generation !== _apAutoStatusGeneration) return;
      if (!d || typeof d.autonomous !== 'boolean' || typeof d.pro !== 'boolean') throw new Error('Invalid autonomous status');
      _apSetAutoUi(d.autonomous);
      const badge = document.getElementById('ap-auto-pro-badge');
      if (badge) {
        badge.textContent = d.pro ? 'PRO ✓' : 'PRO 🔒';
        badge.classList.toggle('badge--green', !!d.pro);
        badge.classList.toggle('badge--amber', !d.pro);
        badge.title = d.pro
          ? 'Gate PRO ok — execução autônoma permitida (open mode ou licença válida)'
          : 'Gate PRO fechado — é preciso licença PRO para ligar a execução autônoma';
      }
      if (_apAuto && d.armed === false) {
        const autoBtn = document.getElementById('ap-auto-btn');
        if (autoBtn) autoBtn.title = 'Execução autônoma ON mas o Auto-Pilot está DESARMADO — arme o piloto para ativar.';
      }
    } catch (error) {
      if (session === _apControlSessionGeneration && generation === _apAutoStatusGeneration) _apUnknownControl('auto', error.message);
    }
  }

  async function _apSetAuto(enabled) {
    const session = _apControlSessionGeneration;
    const btn = document.getElementById('ap-auto-btn');
    setBtnLoading(btn, true);
    try {
      const r = await authFetch('/api/auto-pilot/autonomous', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autonomous: enabled }),
      });
      const d = await r.json().catch(() => ({}));
      if (session !== _apControlSessionGeneration) return false;
      if (r.status === 402) {
        const price = d.upgrade && d.upgrade.price_usd_month ? ' ($' + d.upgrade.price_usd_month + '/m)' : '';
        showToast('error', '🔒 EXECUÇÃO AUTÔNOMA é PRO — licença necessária' + price);
        _apRefreshAutoStatus();
        return false;
      }
      if (!r.ok || !d.success) {
        showToast('error', '⚠ Auto-Pilot: ' + (d.error || ('HTTP ' + r.status)));
        _apRefreshAutoStatus();
        return false;
      }
      _apSetAutoUi(!!d.autonomous);
      showToast('success', enabled ? '🤖 EXECUÇÃO AUTÔNOMA ON — o piloto age sozinho (PRO + armado)' : 'Execução autônoma desligada');
      _apRefreshAutoStatus();
      return true;
    } catch (e) {
      if (session !== _apControlSessionGeneration) return false;
      showToast('error', '⚠ falha de rede ao alterar a execução autônoma');
      return false;
    } finally {
      if (session === _apControlSessionGeneration) setBtnLoading(btn, false);
    }
  }

  function _initAutoPilotAutoToggle() {
    if (_apAutoToggleInit) return;
    _apAutoToggleInit = true;

    const btn = document.getElementById('ap-auto-btn');
    if (btn) {
      btn.addEventListener('click', () => {
        if (_apAuto) { _apSetAuto(false); return; }  // disabling is the kill switch — direct
        const m = document.getElementById('ap-auto-modal');
        const input = document.getElementById('ap-auto-type');
        const confirm = document.getElementById('ap-auto-confirm');
        if (m && input && confirm) {
          input.value = '';
          confirm.disabled = true;
          openModalAnimated(m);
          setTimeout(() => input.focus(), 50);
        } else {
          _apSetAuto(true);
        }
      });
    }

    const m = document.getElementById('ap-auto-modal');
    if (m) {
      m.addEventListener('click', (e) => {
        if (e.target.matches('[data-close]') || e.target === m) closeModalAnimated(m);
      });
    }

    const input = document.getElementById('ap-auto-type');
    const confirm = document.getElementById('ap-auto-confirm');
    if (input && confirm) {
      const consent = document.getElementById('ap-auto-consent');
      const _checkAutoReady = () => {
        confirm.disabled = !(input.value.trim().toUpperCase() === 'AUTONOMO' && consent && consent.checked);
      };
      input.addEventListener('input', _checkAutoReady);
      if (consent) consent.addEventListener('change', _checkAutoReady);
      confirm.addEventListener('click', async () => {
        confirm.disabled = true;
        const ok = await _apSetAuto(true);
        const modal = document.getElementById('ap-auto-modal');
        if (modal) modal.classList.remove('modal--open');
        if (!ok) input.value = '';
      });
    }
  }

  // ── Issue #20 · Auto-Pilot ADVISORY — recomendações por device ──────
  // Backend: GET /api/auto-pilot/recommendations (recs + armed),
  // POST /api/auto-pilot/recommendations/<id>/respond {decision} (audited),
  // GET /api/auto-pilot/recommendations/audit (trail). Fase 2 do Big Bet:
  // o piloto consolida por dispositivo o que merece atenção. Aceitar uma
  // recomendação só registra a intenção e abre o módulo seguro de revisão;
  // nunca executa comando, blacklist ou compra por este painel.
  let _apRecs = [];
  let _apAudit = [];
  let _apRecsInit = false;
  let _apRecommendationsGeneration = 0;
  let _apDryRunGeneration = 0;
  function _apSourceMessage(listId, countId, message) {
    const list = document.getElementById(listId);
    const count = document.getElementById(countId);
    if (list) list.textContent = message;
    if (count) count.textContent = '—';
  }
  function resetAutomationEvidence() {
    _apControlSessionGeneration++;
    _apArmedStatusGeneration++; _apAutoStatusGeneration++;
    _apArmed = false; _apAuto = false;
    _apUnknownControl('armed'); _apUnknownControl('auto');
    ['ap-arm-modal', 'ap-auto-modal'].forEach(id => { const modal = document.getElementById(id); if (modal) modal.classList.remove('modal--open'); });
    ['ap-arm-type', 'ap-auto-type'].forEach(id => { const input = document.getElementById(id); if (input) input.value = ''; });
    ['ap-arm-consent', 'ap-auto-consent'].forEach(id => { const checkbox = document.getElementById(id); if (checkbox) checkbox.checked = false; });
    _apRecommendationsGeneration++;
    _apDryRunGeneration++;
    _apRecs = []; _apAudit = [];
    _apSourceMessage('ap-recs-list', 'ap-recs-badge', 'Recommendations not loaded for this session');
    _apSourceMessage('ap-audit-list', 'ap-audit-count', 'Audit not loaded for this session');
    _apSourceMessage('ap-dr-now-list', 'ap-dr-now-count', 'Dry run not loaded for this session');
    _apSourceMessage('ap-dr-replay-list', 'ap-dr-replay-count', 'Replay not loaded for this session');
  }
  async function _apReadSource(url, field) {
    const response = await authFetch(url);
    if (!response.ok) throw new Error((response.status === 401 || response.status === 403 ? 'Access required' : 'Source unavailable') + ' (HTTP ' + response.status + ')');
    const data = await response.json();
    if (!data || !Array.isArray(data[field]) || data.error || data[field].some(row => !row || typeof row !== 'object' || Array.isArray(row))) throw new Error('Invalid source response');
    return data;
  }

  function _apRecCardHtml(rec) {
    if (!rec || typeof rec !== 'object') return '';
    const esc = escapeHtml;
    const sev = String(rec.severity || 'info').toLowerCase();
    const action = (rec.action && typeof rec.action === 'object') ? rec.action : {};
    const actionType = String(action.type || 'navigate');
    const reviewLabel = actionType === 'buy' || actionType === 'blacklist'
      ? 'REVISAR EM RENTALS'
      : 'REVISAR NO FLEET';
    const rawDevice = rec.device_name || rec.device_id || 'device';
    return (
      '<div class="ap-rec ap-rec--' + esc(sev) + '" data-rec-id="' + esc(rec.id || '') + '">' +
      '<div class="ap-rec__head">' +
      '<span class="ap-rec__sev">' + esc(sev) + '</span>' +
      '<span class="ap-rec__dev">' + esc(rawDevice) + '</span>' +
      '<span class="ap-rec__type">' + esc(rec.issue_type || '') + '</span>' +
      '</div>' +
      '<div class="ap-rec__msg">' + esc(rec.message || '') + '</div>' +
      '<div class="ap-rec__actions">' +
      '<button type="button" class="btn btn--primary btn--mini ap-rec-apply" data-action-type="' + esc(actionType) + '" title="Registrar a recomendação e abrir a revisão segura; nenhuma ação será executada">' + reviewLabel + '</button>' +
      '<button type="button" class="btn btn--mini ap-rec-ignore" title="Ignorar e registrar no audit trail">IGNORAR</button>' +
      '</div>' +
      '</div>'
    );
  }

  function _apAuditRowHtml(row) {
    const esc = escapeHtml;
    const decision = String(row.decision || '').toLowerCase();
    const when = row.ts ? fmt.age(row.ts) : '—';
    const body = (row.device_name || row.device_id || 'device') + ' · ' +
      esc(row.issue_type || '') + ' → ' + esc(row.action_type || '?');
    return (
      '<div class="ap-audit__row">' +
      '<span class="ap-audit__decision is-' + esc(decision === 'accept' ? 'accept' : 'ignore') + '">' +
      esc(decision === 'accept' ? 'ACEITO' : 'IGNORADO') + '</span>' +
      '<span class="ap-audit__body" title="' + esc(row.note || body) + '">' + body + '</span>' +
      '<span class="ap-audit__when">' + esc(when) + '</span>' +
      '</div>'
    );
  }

  function _apRenderRecs() {
    const list = document.getElementById('ap-recs-list');
    const badge = document.getElementById('ap-recs-badge');
    if (!list) return;
    if (badge) {
      badge.textContent = String(_apRecs.length);
      badge.classList.toggle('badge--purple', _apRecs.length > 0);
      badge.classList.toggle('badge--mute', _apRecs.length === 0);
      badge.title = _apRecs.length + ' recomendação(ões) ativa(s)';
    }
    if (!_apRecs.length) {
      list.innerHTML =
        '<div class="empty-state" style="grid-column:1/-1;border:none;padding:12px">' +
        '<div class="empty-state__icon">⌘</div>' +
        '<div class="empty-state__title">Sem recomendações no momento</div>' +
        '<div class="empty-state__desc">O Auto-Pilot (advisory) consolida por dispositivo o que merece atenção — OFFLINE, temperatura alta, hashrate abaixo do pico, rig com track record ruim ou janela de arbitragem — com a ação sugerida em um clique.</div>' +
        '</div>';
    } else {
      list.innerHTML = _apRecs.map(_apRecCardHtml).join('');
    }
  }

  function _apRenderAudit() {
    const wrap = document.getElementById('ap-audit-wrap');
    const list = document.getElementById('ap-audit-list');
    const count = document.getElementById('ap-audit-count');
    if (!wrap || !list) return;
    if (!_apAudit.length) {
      wrap.style.display = '';
      if (count) count.textContent = '0';
      list.textContent = 'No recommendation audit entries';
      return;
    }
    wrap.style.display = '';
    if (count) count.textContent = String(_apAudit.length);
    list.innerHTML = _apAudit.slice(0, 12).map(_apAuditRowHtml).join('');
  }

  async function _apLoadRecs() {
    const generation = ++_apRecommendationsGeneration;
    _apSourceMessage('ap-recs-list', 'ap-recs-badge', 'Loading recommendations…');
    _apSourceMessage('ap-audit-list', 'ap-audit-count', 'Loading recommendation audit…');
    const results = await Promise.allSettled([
      _apReadSource('/api/auto-pilot/recommendations', 'recommendations'),
      _apReadSource('/api/auto-pilot/recommendations/audit?limit=50', 'audit'),
    ]);
    if (generation !== _apRecommendationsGeneration) return;
    _apRecs = results[0].status === 'fulfilled' ? results[0].value.recommendations : [];
    _apAudit = results[1].status === 'fulfilled' ? results[1].value.audit : [];
    // Operational controls have one read owner: /api/automation/status.
    // A delayed advisory snapshot must not overwrite a newer confirmed state.
    _apRenderRecs(); _apRenderAudit();
    if (results[0].status === 'rejected') _apSourceMessage('ap-recs-list', 'ap-recs-badge', 'Recommendations unavailable: ' + String(results[0].reason.message) + '. Use Refresh to retry.');
    if (results[1].status === 'rejected') {
      const wrap = document.getElementById('ap-audit-wrap');
      if (wrap) wrap.style.display = '';
      _apSourceMessage('ap-audit-list', 'ap-audit-count', 'Recommendation audit unavailable: ' + String(results[1].reason.message) + '. Use Refresh to retry.');
    }
  }

  async function _apRespond(recId, decision, trigger) {
    const originalText = trigger ? trigger.textContent : '';
    if (trigger) {
      trigger.disabled = true;
      trigger.setAttribute('aria-busy', 'true');
      trigger.textContent = 'REGISTRANDO…';
    }
    try {
      const r = await authFetch('/api/auto-pilot/recommendations/' + encodeURIComponent(recId) + '/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: decision }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) {
        showToast('error', '⚠ Auto-Pilot: ' + (d.error || ('HTTP ' + r.status)));
        return;
      }
      if (decision === 'accept' && d.action_result && d.action_result.ok === false) {
        showToast('error', '⚠ ' + (d.action_result.error || 'não foi possível registrar a recomendação'));
      } else if (decision === 'accept') {
        const destination = d.navigate_to === 'rentals' ? 'Rentals' : 'Fleet';
        showToast('success', '✓ recomendação auditada — revise a ação em ' + destination);
        if (d.navigate_to === 'rentals' || d.navigate_to === 'fleet') {
          activateModule(d.navigate_to);
        }
      } else {
        showToast('success', 'recomendação ignorada (auditado)');
      }
      _apLoadRecs();
    } catch (e) {
      showToast('error', '⚠ Auto-Pilot: ' + (e.message || 'falha de rede'));
    } finally {
      if (trigger && trigger.isConnected) {
        trigger.disabled = false;
        trigger.removeAttribute('aria-busy');
        trigger.textContent = originalText;
      }
    }
  }

  function _initAutoPilotAdvisory() {
    if (_apRecsInit) return;
    _apRecsInit = true;
    const panel = document.getElementById('ap-advisory-panel');
    const refresh = document.getElementById('ap-recs-refresh');
    if (refresh) refresh.addEventListener('click', _apLoadRecs);
    if (panel) {
      panel.addEventListener('click', (e) => {
        const apply = e.target.closest ? e.target.closest('.ap-rec-apply') : null;
        const ignore = e.target.closest ? e.target.closest('.ap-rec-ignore') : null;
        const card = e.target.closest ? e.target.closest('.ap-rec') : null;
        if (!card) return;
        const recId = card.getAttribute('data-rec-id');
        if (!recId) return;
        if (apply) {
          _apRespond(recId, 'accept', apply);
        } else if (ignore) {
          _apRespond(recId, 'ignore');
        }
      });
    }
    _apLoadRecs();
  }

  // ── Issue #76 · Auto-Pilot DRY-RUN (execução simulada) ─────────────
  let _apDrInit = false;

  function _apDrNowCardHtml(a) {
    const esc = escapeHtml;
    const blocked = a.safety_verdict === 'blocked';
    const cancelled = a.conflict === 'cancelled_by_conflict';
    const rated = a.budget === 'rate_limited';
    const cls = cancelled ? 'ap-dr-card--cancel' : (blocked ? 'ap-dr-card--blocked' : (rated ? 'ap-dr-card--rate' : ''));
    const actual = a.actual_value != null ? String(a.actual_value) : '—';
    let chips = cancelled
      ? '<span class="ap-dr-chip ap-dr-chip--mute">cancelada · conflito</span>'
      : (blocked
        ? '<span class="ap-dr-chip ap-dr-chip--bad">safety: BLOQUEADO</span>'
        : '<span class="ap-dr-chip ap-dr-chip--ok">safety: APROVADO</span>');
    if (blocked && a.safety_reason) {
      chips += '<span class="ap-dr-chip ap-dr-chip--bad" title="' + esc(a.safety_reason) + '">motivo</span>';
    }
    if (rated) {
      chips += '<span class="ap-dr-chip ap-dr-chip--warn">budget: rate-limited</span>';
    } else if (!cancelled) {
      chips += '<span class="ap-dr-chip ap-dr-chip--mute">executaria</span>';
    }
    return (
      '<div class="ap-dr-card ' + cls + '">' +
      '<div class="ap-dr-card__head"><span class="ap-dr-card__rule">' + esc(a.rule_name || ('regra #' + String(a.rule_id))) + '</span>' +
      '<span class="ap-dr-card__dev">' + esc(a.device_name || a.device_id || '') + '</span></div>' +
      '<div class="ap-dr-card__cond">' + esc(String(a.condition_metric || '')) + ' ' + esc(String(a.condition_operator || '')) + ' ' + esc(String(a.condition_value != null ? a.condition_value : '')) + ' · atual: ' + esc(actual) + ' → ' + esc(String(a.action_command || '?')) + '</div>' +
      '<div class="ap-dr-card__outcome">' + esc(a.predicted_outcome || '') + '</div>' +
      '<div class="ap-dr-card__chips">' + chips + '</div>' +
      '</div>'
    );
  }

  function _apDrReplayRowHtml(r) {
    const esc = escapeHtml;
    const when = r.first_ts ? fmt.age(r.first_ts) : '';
    return (
      '<div class="ap-dr-replay__row">' +
      '<span class="ap-dr-replay__rule">' + esc(r.rule_name || ('regra #' + String(r.rule_id))) + ' · ' + esc(r.device_name || r.device_id || '') + '</span>' +
      '<span class="ap-dr-replay__action">' + esc(r.action_command || '') + '</span>' +
      '<span class="ap-dr-replay__fires" title="rate-limited: ' + esc(String(r.rate_limited || 0)) + '">' + esc(String(r.fires || 0)) + '×</span>' +
      '<span class="ap-dr-replay__when">' + esc(when) + '</span>' +
      '</div>'
    );
  }

  function _apDrErrHtml(msg) {
    return '<div class="ap-dr-banner" style="border-color:var(--accent-red);color:var(--accent-red)">' +
      '⚠ ' + escapeHtml(msg) + '</div>';
  }

  async function _apDrLoad() {
    const generation = ++_apDryRunGeneration;
    _apSourceMessage('ap-dr-now-list', 'ap-dr-now-count', 'Loading dry run…');
    _apSourceMessage('ap-dr-replay-list', 'ap-dr-replay-count', 'Loading replay…');
    const results = await Promise.allSettled([
      _apReadSource('/api/automation/dry-run', 'actions'),
      _apReadSource('/api/automation/dry-run/replay?hours=24&limit=288', 'per_rule'),
    ]);
    if (generation !== _apDryRunGeneration) return;
    const specs = [
      { list: 'ap-dr-now-list', count: 'ap-dr-now-count', field: 'actions', render: _apDrNowCardHtml, empty: 'Nenhuma regra dispararia agora', label: 'Dry run' },
      { list: 'ap-dr-replay-list', count: 'ap-dr-replay-count', field: 'per_rule', render: _apDrReplayRowHtml, empty: 'Nenhuma regra teria disparado nas últimas 24h', label: 'Replay' },
    ];
    results.forEach((result, index) => {
      const spec = specs[index];
      if (result.status === 'rejected') {
        _apSourceMessage(spec.list, spec.count, spec.label + ' unavailable: ' + String(result.reason.message) + '. Use Refresh to retry.');
        return;
      }
      const data = result.value, rows = data[spec.field];
      const list = document.getElementById(spec.list), count = document.getElementById(spec.count);
      if (count) count.textContent = index === 0 ? String(rows.length) : (data.total_fires != null ? String(data.total_fires) + ' disparos' : '—');
      if (list) {
        if (rows.length) list.innerHTML = rows.map(spec.render).join('');
        else list.textContent = spec.empty;
      }
    });
  }

  function _initAutoPilotDryRun() {
    if (_apDrInit) return;
    _apDrInit = true;
    const refresh = document.getElementById('ap-dr-refresh');
    if (refresh) refresh.addEventListener('click', _apDrLoad);
    _apDrLoad();
  }

  // ↳ R26 — Alert Center / Automations (regras, execuções, histórico)

  // ═════════════════════════════════════════════════════════════════════
  // ALERT CENTER (Milestone 9)
  // ══════════════════════════════════════════════════════════════════════
  let acState = { active: [], history: [], rules: [], executions: [] };
  const severityClass = { CRIT: 'severity--crit', WARN: 'severity--warn', INFO: 'severity--info', GOLD: 'severity--gold', SUCCESS: 'severity--success' };
  const severityLabel = { CRIT: 'CRIT', WARN: 'WARN', INFO: 'INFO', GOLD: 'GOLD', SUCCESS: 'OK' };

  function acSetStatus(msg, isErr) {
    if (!dom.alertCenterStatus) return;
    dom.alertCenterStatus.textContent = msg;
    dom.alertCenterStatus.className = 'modal__status' + (isErr ? ' modal__status--error' : '');
    setTimeout(() => { dom.alertCenterStatus.textContent = ''; }, 3000);
  }

  function acFormatTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts * 1000);
    return d.toLocaleString();
  }

  async function acFetchJson(url, opts) {
    // authFetch attaches the Bearer token: without it the server resolves the
    // caller to the operator's "default" tenant (or 403 once RBAC applies).
    const res = await authFetch(url, opts);
    if (!res.ok) {
      let msg;
      try { msg = (await res.json()).error; } catch (_) { /* ignore */ }
      throw new Error(msg || res.statusText || ('HTTP ' + res.status));
    }
    return res.json();
  }

  function acRenderActive() {
    if (!dom.acActiveList) return;
    const filter = (document.querySelector('.ac-filter.active')?.dataset.filter) || 'all';
    const list = acState.active.filter(a => filter === 'all' || a.severity === filter);
    if (!list.length) {
      dom.acActiveList.innerHTML = '<div class="ac-empty">no active alerts</div>';
      return;
    }
    dom.acActiveList.innerHTML = list.map(a => `
      <div class="ac-item ac-item--${escapeHtml((a.severity || 'INFO').toLowerCase())}">
        <div class="ac-item__meta">
          <span class="ac-item__sev ${severityClass[a.severity] || ''}">${escapeHtml(severityLabel[a.severity] || a.severity)}</span>
          <span class="ac-item__cat">${escapeHtml(a.category)}</span>
          <span class="ac-item__ts">${acFormatTime(a.ts)}</span>
        </div>
        <div class="ac-item__msg">${escapeHtml(a.message)}</div>
        <div class="ac-item__actions">
          <button class="btn btn--mini ac-ack" data-id="${escapeHtml(a.id)}">Acknowledge</button>
        </div>
      </div>
    `).join('');
    dom.acActiveList.querySelectorAll('.ac-ack').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          await acFetchJson('/api/alerts/acknowledge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: parseInt(btn.dataset.id, 10) }),
          });
          acLoadActive();
        } catch (e) { acSetStatus('Acknowledge failed: ' + e.message, true); }
      });
    });
  }

  function acRenderHistory() {
    if (!dom.acHistoryList) return;
    if (!acState.history.length) {
      dom.acHistoryList.innerHTML = '<div class="ac-empty">no history entries</div>';
      return;
    }
    dom.acHistoryList.innerHTML = acState.history.map(h => `
      <div class="ac-item ac-item--history">
        <div class="ac-item__meta">
          <span class="ac-item__sev ${severityClass[h.severity] || ''}">${escapeHtml(severityLabel[h.severity] || h.severity)}</span>
          <span class="ac-item__cat">${escapeHtml(h.alert_type)}</span>
          <span class="ac-item__ts">${acFormatTime(h.ts)}</span>
        </div>
        <div class="ac-item__msg">${escapeHtml(h.action_taken || h.message)}</div>
      </div>
    `).join('');
  }

  function acExecStatusClass(status) {
    const s = String(status || 'ok').toLowerCase();
    if (s.indexOf('ok') === 0 || s.indexOf('succ') === 0 || s === '') return 'severity--success';
    if (s.indexOf('fail') !== -1 || s.indexOf('error') !== -1 || s.indexOf('block') !== -1) return 'severity--crit';
    return '';
  }

  function acRenderExecutions() {
    const list = dom.acExecList;
    if (!list) return;
    if (!acState.executions.length) {
      list.innerHTML = '<span class="ac-empty" style="color:var(--text-muted)">no executions yet — crie uma regra e aguarde o próximo ciclo de polling</span>';
      return;
    }
    list.innerHTML = acState.executions.slice(0, 6).map(x => {
      const cls = acExecStatusClass(x.status);
      return `<div style="display:flex;gap:6px;align-items:center;padding:1px 0">` +
        `<span class="ac-item__sev ${cls}" style="font-size:8px">${escapeHtml(x.status || 'OK')}</span>` +
        `<span style="color:var(--text-muted)">${acFormatTime(x.ts)}</span>` +
        `<span style="color:var(--text-secondary);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(x.rule_name || ('rule #' + (x.rule_id || '?')))} → ${escapeHtml(x.action_command || '?')}</span>` +
        `${x.reason ? `<span style="color:var(--text-tertiary)" title="${escapeHtml(x.reason)}">${escapeHtml(x.reason).slice(0, 28)}</span>` : ''}` +
        `</div>`;
    }).join('');
  }

  function acRenderRules() {
    if (!dom.acRulesList) return;
    if (!acState.rules.length) {
      dom.acRulesList.innerHTML = '<div class="ac-empty">no automation rules</div>';
      return;
    }
    const lastRun = {};
    acState.executions.forEach(function(x) {
      if (!lastRun[x.rule_id] || x.ts > lastRun[x.rule_id].ts) lastRun[x.rule_id] = x;
    });
    dom.acRulesList.innerHTML = acState.rules.map(r => {
      const lr = lastRun[r.id];
      const runLine = lr
        ? `<span class="ac-item__run ${acExecStatusClass(lr.status)}">última: ${acFormatTime(lr.ts)} — ${escapeHtml(lr.status || 'OK')}${lr.reason ? ' (' + escapeHtml(lr.reason) + ')' : ''}</span>`
        : '<span class="ac-item__run" style="color:var(--text-tertiary)">nunca executou</span>';
      return `
      <div class="ac-item ac-item--rule">
        <div class="ac-item__meta">
          <span class="ac-item__sev">${r.is_enabled ? 'ON' : 'OFF'}</span>
          <span class="ac-item__cat">${escapeHtml(r.name)}</span>
        </div>
        <div class="ac-item__msg">WHEN ${escapeHtml(r.condition_metric)} ${escapeHtml(r.condition_operator)} ${escapeHtml(r.condition_value)} THEN ${escapeHtml(r.action_command)}</div>
        <div class="ac-item__actions">${runLine}<button class="btn btn--danger btn--mini ac-rule-del" data-id="${escapeHtml(r.id)}">Delete</button></div>
      </div>
    `;
    }).join('');
    dom.acRulesList.querySelectorAll('.ac-rule-del').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          await acFetchJson('/api/automation-rules/' + btn.dataset.id, { method: 'DELETE' });
          acLoadRules();
        } catch (e) { acSetStatus('Delete failed: ' + e.message, true); }
      });
    });
  }

  async function acLoadActive() {
    try {
      acState.active = (await acFetchJson('/api/alerts?limit=100')).alerts || [];
      acRenderActive();
    } catch (e) { acSetStatus('Load alerts failed: ' + e.message, true); }
  }

  async function acLoadHistory() {
    try {
      acState.history = (await acFetchJson('/api/alerts/history?limit=100')).history || [];
      acRenderHistory();
    } catch (e) { acSetStatus('Load history failed: ' + e.message, true); }
  }

  async function acLoadRules() {
    try {
      acState.rules = (await acFetchJson('/api/automation-rules')).rules || [];
    } catch (e) { acSetStatus('Load rules failed: ' + e.message, true); }
    try {
      acState.executions = (await acFetchJson('/api/automation-executions?limit=50')).executions || [];
    } catch (e) { /* execution log is best-effort */ }
    acRenderRules();
    acRenderExecutions();
  }

  function acShowTab(tab) {
    dom.acTabs.forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
    // Panes are id'd `ac-<tab>-pane` (ac-active-pane / ac-history-pane /
    // ac-rules-pane) and shown via the CSS rule `.ac-pane.active`. The old
    // code compared against `ac-pane-<tab>` — a shape that doesn't exist —
    // so NO pane ever matched and every pane stayed hidden (second bug found
    // by the visual audit; the Rules/History panes were reachable in the DOM
    // but never visible even with the tab strip injected).
    dom.acPanes.forEach(p => p.classList.toggle('active', p.id === 'ac-' + tab + '-pane'));
    if (tab === 'active') acLoadActive();
    if (tab === 'history') acLoadHistory();
    if (tab === 'rules') acLoadRules();
  }

  if (dom.openAlertCenter) {
    // Render the Alert Center tab buttons (Active / History / Rules). The
    // #ac-tabs container ships EMPTY in the template and nothing ever
    // injected the buttons — a pre-existing bug found by the browser visual
    // audit: the History and Rules panes (incl. automation rules + execution
    // log) were unreachable from the UI. The panes exist in the DOM; only
    // the tab strip was missing.
    const acTabsHost = document.getElementById('ac-tabs');
    if (acTabsHost && !acTabsHost.children.length) {
      acTabsHost.innerHTML =
        '<button type="button" class="chip ac-tab active" data-tab="active">Active</button>' +
        '<button type="button" class="chip ac-tab" data-tab="history">History</button>' +
        '<button type="button" class="chip ac-tab" data-tab="rules">Rules</button>';
      dom.acTabs = acTabsHost.querySelectorAll('.ac-tab');
    }
    dom.openAlertCenter.addEventListener('click', () => {
      openModalAnimated(dom.alertCenterModal);
      acShowTab('active');
    });
    dom.alertCenterModal?.querySelectorAll('[data-close]').forEach(el => {
      el.addEventListener('click', () => closeModalAnimated(dom.alertCenterModal));
    });
    dom.acTabs.forEach(t => t.addEventListener('click', () => acShowTab(t.dataset.tab)));
    dom.acFilters.forEach(f => f.addEventListener('click', () => {
      dom.acFilters.forEach(x => x.classList.remove('active'));
      f.classList.add('active');
      acRenderActive();
    }));
    dom.acRefreshActive?.addEventListener('click', acLoadActive);
    dom.acRefreshHistory?.addEventListener('click', acLoadHistory);
    dom.acRefreshRules?.addEventListener('click', acLoadRules);
    dom.acAddRule?.addEventListener('click', () => { dom.acRuleForm.style.display = ''; });
    dom.acRuleCancel?.addEventListener('click', () => { dom.acRuleForm.style.display = 'none'; });
    dom.acRuleSave?.addEventListener('click', async () => {
      const payload = {
        name: dom.acRuleName.value.trim() || 'rule',
        target_device_id: dom.acRuleDevice.value.trim(),
        condition_metric: dom.acRuleMetric.value,
        condition_operator: dom.acRuleOp.value,
        condition_value: parseFloat(dom.acRuleValue.value),
        action_command: dom.acRuleAction.value.trim(),
        action_parameters: {},
        is_enabled: true,
      };
      if (!payload.target_device_id || isNaN(payload.condition_value) || !payload.action_command) {
        acSetStatus('Please fill all fields', true); return;
      }
      try {
        await acFetchJson('/api/automation-rules', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        dom.acRuleForm.style.display = 'none';
        dom.acRuleName.value = ''; dom.acRuleDevice.value = ''; dom.acRuleValue.value = ''; dom.acRuleAction.value = '';
        acLoadRules();
      } catch (e) { acSetStatus('Save rule failed: ' + e.message, true); }
    });
  }
  // ═════════════════════════════════════════════════════════════════════
  // Probability / Block Model
  // — domínio extraído de `40-app-logic.js` (RFC 478 · PR 7 · Issue 542)
  // ═════════════════════════════════════════════════════════════════════
  // Movimento MECÂNICO: nenhum nome, id de DOM, contrato de fetch ou formato de
  // payload mudou — as 635 linhas abaixo foram recortadas verbatim. O cluster
  // é CONTÍGUO (não houve corte no meio de um domínio, como no 4a/4b):
  //   · R10 — PROBABILIDADE / BLOCK MODEL (`_proxSparklineData`,
  //           `renderProximity`, `_drawProximitySparkline`, `renderQuantumLock`,
  //           `_setQlComp`, `renderLiveCalc`, `renderNetworkGauge`, `_drawGauge`).
  //   · R11 — RENTABILIDADE + COMPARAÇÃO/SOLO/MARCOS (`_profitMode`,
  //           `_lastProfitability`, `profitModeView`, `setProfitMode` + o
  //           `window.setProfitMode`, `renderProfitability`, `renderComparison`,
  //           `renderSoloStats`, `renderMilestones`).
  //   · R12 — BLOCK HUNT / what-if de dificuldade (`_bhBase`, `_bhSliderEl`,
  //           `_bhSliderValue`, `_bhFinitePositive`, `simulateDifficultyShift`,
  //           `_bhRenderWhatIf`, `renderBlockHunt`).
  //
  // ⚠ POSICIONAMENTO — depois do god file, como o `41-automations.js` e ao
  // contrário do `39-terminal.js` (a regra da §3.3 é sobre ESTADO lido por
  // chamada de nível de módulo):
  //   · único statement de topo da faixa é `window.setProfitMode =
  //     setProfitMode;`, que viaja junto.
  //   · os 5 nomes de estado (`_proxSparklineData`, `_profitMode`,
  //     `_lastProfitability`, `_bhBase`, `_bhSliderEl`) não são lidos em nenhum
  //     outro ponto do 40 fora da faixa nem em qualquer outro fragmento.
  //   · o prefixo síncrono do `boot()` não chama nenhuma função do domínio;
  //     `render()` chama `renderProfitability`/`renderSoloStats`/
  //     `renderProximity`/`renderQuantumLock`/`renderLiveCalc`/
  //     `renderNetworkGauge`/`renderMilestones`/`renderBlockHunt` só depois do
  //     `await fetchSnapshot()` (ou do SSE).
  //   · o bloco `#bh-whatif-slider` (topo, e que FICA no god file) apenas
  //     registra handlers — `input` → `_bhRenderWhatIf` e o reset — sem
  //     chamada síncrona.

  // ══════════════════════════════════════════════════════════════════════
  // HASH PROXIMITY METER — best diff vs network difficulty
  // ══════════════════════════════════════════════════════════════════════

  function renderProximity(prox) {
    if (!prox || !dom.proxHeroPct) return;
    if (prox.insufficient_data) return;

    // Badges
    if (dom.proxPctBadge) dom.proxPctBadge.textContent = prox.pct_of_network_cur != null ? Number(prox.pct_of_network_cur).toPrecision(3) + '% of target' : '—';
    if (dom.proxAlltimeBadge) dom.proxAlltimeBadge.textContent = prox.all_time_best_diff_str ? 'peak ' + prox.all_time_best_diff_str : 'peak —';
    if (dom.proxStreakBadge) dom.proxStreakBadge.textContent = prox.hot_streak ? 'share diff ↑ 1h' : 'share trend —';

    // Hero
    if (dom.proxHeroPct) dom.proxHeroPct.textContent = prox.pct_of_network_cur != null ? Number(prox.pct_of_network_cur).toPrecision(3) + '%' : '—';
    if (dom.proxHeroSub) dom.proxHeroSub.textContent = 'best-share / target ratio';
    if (dom.proxHeroBest) dom.proxHeroBest.textContent = 'best ' + (prox.all_time_best_diff_str || '—');

    // Side stats
    if (dom.proxChance) dom.proxChance.textContent = prox.chance_per_share_label || '—';
    if (dom.proxTime) dom.proxTime.textContent = prox.expected_time_human || '—';
    if (dom.proxTimeSub && prox.blocks_per_year != null) {
      dom.proxTimeSub.textContent = '~' + Number(prox.blocks_per_year).toPrecision(3) + ' model avg blocks/yr';
    }
    if (dom.proxDistance) dom.proxDistance.textContent = prox.distance_label || '—';
    if (dom.proxTrend) dom.proxTrend.textContent = (prox.trend_1h_pct != null ? (prox.trend_1h_pct >= 0 ? '+' : '') + prox.trend_1h_pct.toFixed(1) + '%' : '—') + ' · ' + (prox.trend_label || 'flat');
    if (dom.proxTrendSub) dom.proxTrendSub.textContent = '1h change vs. network';

    // Milestone ladder
    if (dom.proxLadderRow) {
      const milestones = prox.milestones_achieved || [];
      const next = prox.next_milestone_pct;
      dom.proxLadderRow.innerHTML = milestones.map(m => '<span class="prox-ladder__step prox-ladder__step--done">' + (m >= 1 ? m.toFixed(0) + '%' : m.toFixed(2) + '%') + '</span>').join('')
        + (next != null ? '<span class="prox-ladder__step prox-ladder__step--next">' + (next >= 1 ? next.toFixed(0) + '%' : next.toFixed(2) + '%') + '</span>' : '');
    }

    // Sparkline canvas
    _drawProximitySparkline(prox);
  }

  let _proxSparklineData = [];
  function _drawProximitySparkline(prox) {
    const c = dom.proxSparkline;
    if (!c) return;
    // Add current data point
    const cur = prox.pct_of_network_cur || 0;
    _proxSparklineData.push(cur);
    if (_proxSparklineData.length > 180) _proxSparklineData.shift(); // 3h at 1/min

    const dpr = window.devicePixelRatio || 1;
    // Read the CSS box size (fixed by the #prox-sparkline rule) instead of
    // relying on clientHeight, which can mirror the canvas attribute and
    // grow unboundedly on high-DPI displays.
    const cs = getComputedStyle(c);
    const cssW = parseFloat(cs.width) || c.clientWidth || 220;
    const cssH = parseFloat(cs.height) || c.clientHeight || 28;
    c.width = Math.round(cssW * dpr); c.height = Math.round(cssH * dpr);
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const data = _proxSparklineData;
    if (data.length < 2) return;
    const h = cssH - 4;
    const max = Math.max(...data, 0.001);
    const x = (i) => 2 + (i / Math.max(1, data.length - 1)) * (cssW - 4);
    const y = (v) => cssH - 2 - (v / max) * h;

    // Fill
    const grad = ctx.createLinearGradient(0, 0, 0, cssH);
    grad.addColorStop(0, 'rgba(6,214,240,0.25)');
    grad.addColorStop(1, 'rgba(6,214,240,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x(0), cssH);
    data.forEach((v, i) => ctx.lineTo(x(i), y(v)));
    ctx.lineTo(x(data.length - 1), cssH);
    ctx.closePath();
    ctx.fill();

    // Line
    ctx.strokeStyle = cssVar('--brand');
    ctx.lineWidth = 1;
    ctx.beginPath();
    data.forEach((v, i) => i === 0 ? ctx.moveTo(x(i), y(v)) : ctx.lineTo(x(i), y(v)));
    ctx.stroke();

    // Dot at latest
    ctx.fillStyle = cssVar('--brand');
    ctx.beginPath();
    ctx.arc(x(data.length - 1), y(data[data.length - 1]), 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // ══════════════════════════════════════════════════════════════════════
  // SESSION WORK SIGNAL — legacy payload key `quantum_lock` (0-100 heuristic)
  // ══════════════════════════════════════════════════════════════════════

  function renderQuantumLock(prox) {
    if (!prox || !dom.qlStatusBadge) return;
    const ql = prox.quantum_lock;
    if (!ql || !ql.score) {
      if (dom.qlStatusBadge) dom.qlStatusBadge.textContent = 'NO DATA';
      if (dom.qlScoreBadge) dom.qlScoreBadge.textContent = '0/100';
      if (dom.qlBarFill) dom.qlBarFill.style.width = '0%';
      if (dom.qlLabel) dom.qlLabel.textContent = 'Awaiting share data. This heuristic is not block probability, device health or a prediction.';
      _setQlComp('ql-comp-shares', 0, 30);
      _setQlComp('ql-comp-prox', 0, 40);
      _setQlComp('ql-comp-power', 0, 20);
      _setQlComp('ql-comp-momentum', 0, 10);
      return;
    }
    const score = Math.min(100, Math.max(0, Number(ql.score) || 0));
    if (dom.qlStatusBadge) dom.qlStatusBadge.textContent = ql.status || 'TRACKING';
    if (dom.qlScoreBadge) dom.qlScoreBadge.textContent = Math.round(score) + '/100';
    if (dom.qlBarFill) dom.qlBarFill.style.width = score + '%';
    if (dom.qlLabel) dom.qlLabel.textContent = (ql.label || 'Session work signal') + ' This score does not change the next-hash odds.';
    const comps = ql.components || {};
    _setQlComp('ql-comp-shares', comps.shares, 30);
    _setQlComp('ql-comp-prox', comps.proximity, 40);
    _setQlComp('ql-comp-power', comps.power, 20);
    _setQlComp('ql-comp-momentum', comps.momentum, 10);
  }

  function renderSessionEvidence(prox) {
    const dash = '\u2014';
    const get = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.textContent = value == null ? dash : String(value);
    };
    const se = (prox && (prox.session_evidence || (prox.live_calc && prox.live_calc.session_evidence))) || {};
    const totals = (prox && prox.live_calc && prox.live_calc.session_totals) || {};
    get('se-session-shares', se.session_shares != null ? se.session_shares : totals.shares_so_far);
    get('se-valid-modeled', se.valid_modeled_shares);
    get('se-observed-window', se.observed_window);
    get('se-last-share-age', se.last_share_age);
    get('se-data-gaps', se.data_gaps);
    get('se-avg-share-diff', fmt.diff(se.avg_share_difficulty));
    get('se-share-trend', se.share_difficulty_trend);
    get('se-sample-count', se.sample_count);
    const state = se.evidence_state || se.evidence_state_label || 'NO DATA';
    get('se-evidence-state', state);
    get('se-evidence-state2', state);
  }

  function _setQlComp(barId, val, max) {
    const bar = document.getElementById(barId);
    if (!bar) return;
    const fill = bar.querySelector('span');
    if (!fill) return;
    const pct = Math.min(100, Math.max(0, (Number(val) || 0) / max * 100));
    fill.style.width = pct + '%';
  }

  // ══════════════════════════════════════════════════════════════════════
  // LIVE HASH CALCULATOR — per-share breakdown from proximity.live_calc
  // ══════════════════════════════════════════════════════════════════════

  function renderLiveCalc(prox) {
    if (!prox || !dom.lcShareDiff) return;
    const lc = prox.live_calc || {};
    const latest = lc.latest || {};
    const totals = lc.session_totals || {};
    const dash = '\u2014';

    // Latest per-share breakdown
    if (dom.lcTimeBig) dom.lcTimeBig.textContent = latest.ts ? fmt.age(latest.ts) : dash;
    if (dom.lcSessionShareCount) dom.lcSessionShareCount.textContent = latest.session_share_count_at_time != null ? 'share #' + latest.session_share_count_at_time : dash;
    if (dom.lcShareDiff) dom.lcShareDiff.textContent = latest.share_diff_str || dash;
    if (dom.lcHashes) dom.lcHashes.textContent = latest.hashes_attempted_str || dash;
    if (dom.lcTimeObs) dom.lcTimeObs.textContent = latest.gap != null ? latest.gap + 's' : dash;
    if (dom.lcPBlock) dom.lcPBlock.textContent = latest.p_block_this_share_pct_str || dash;
    if (dom.lcInstHr) dom.lcInstHr.textContent = latest.instantaneous_hr_str || dash;

    // Session totals
    if (dom.lcSessionShares) dom.lcSessionShares.textContent = totals.shares_so_far != null ? totals.shares_so_far : dash;
    if (dom.lcAvgShareDiff) dom.lcAvgShareDiff.textContent = totals.avg_share_diff_str || dash;
    if (dom.lcCumP) dom.lcCumP.textContent = totals.cum_p_block_pct_str || dash;
    if (dom.lcExpectedBlocks) dom.lcExpectedBlocks.textContent = totals.expected_blocks_str || dash;
    if (dom.lcEstimatedBadge) {
      dom.lcEstimatedBadge.style.display = latest.estimated ? '' : 'none';
    }

    // Ticker — newest first
    if (dom.lcTickerList) {
      const ticker = (lc.ticker || []).slice().reverse();
      if (!ticker.length) {
        dom.lcTickerList.innerHTML = '<div class="prox-live-calc__ticker-empty">awaiting share data</div>';
      } else {
        dom.lcTickerList.innerHTML = ticker.map(function(e) {
          return '<div class="lc-ticker-row">' +
            '<span class="lc-ticker-time">' + (e.ts ? fmt.age(e.ts) : '--:--:--') + '</span>' +
            '<span class="lc-ticker-diff">' + escapeHtml(e.share_diff_str || dash) + '</span>' +
            '<span class="lc-ticker-gap">\u0394' + escapeHtml(e.gap || '\u2014') + 's</span>' +
            '<span class="lc-ticker-hr">' + escapeHtml(e.instantaneous_hr_str || dash) + '</span>' +
            '</div>';
        }).join('');
      }
    }
  }

  // ══════════════════════════════════════════════════════════════════════
  // NETWORK SHARE GAUGE — 3 semi-circular canvas gauges
  // ══════════════════════════════════════════════════════════════════════

  function renderNetworkGauge(snap) {
    const gauge = snap.network_share_gauge;
    const luck = snap.luck_estimate || {};

    if (dom.gaugeLabel && gauge) dom.gaugeLabel.textContent = gauge.label || '—';

    // Worker gauge
    if (dom.gaugeWorkerPct && gauge) dom.gaugeWorkerPct.textContent = (gauge.worker_pct || 0).toFixed(6) + '%';
    _drawGauge('gauge-worker-canvas', gauge && gauge.worker_pct ? gauge.worker_pct : 0);

    // Pool gauge
    if (dom.gaugePoolPct && gauge) dom.gaugePoolPct.textContent = (gauge.pool_pct || 0).toFixed(4) + '%';
    _drawGauge('gauge-pool-canvas', gauge && gauge.pool_pct ? gauge.pool_pct : 0);

    // Luck gauge
    const luckPct = luck.round_progress_pct || luck.pool_luck_pct || 0;
    if (dom.gaugeLuckPct) dom.gaugeLuckPct.textContent = luckPct.toFixed(1) + '%';
    _drawGauge('gauge-luck-canvas', Math.min(150, luckPct));
  }

  function _drawGauge(canvasId, pct) {
    const c = document.getElementById(canvasId);
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const cssW = c.clientWidth || 180, cssH = c.clientHeight || 100;
    c.width = cssW * dpr; c.height = cssH * dpr;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const cx = cssW / 2, cy = cssH - 8;
    const r = Math.min(cx - 10, cssH - 12);
    const displayPct = Math.min(100, Math.max(0, pct));

    // Background arc
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI, 0, false);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Value arc
    const angle = Math.PI - (displayPct / 100) * Math.PI;
    const grad = ctx.createLinearGradient(cx - r, 0, cx + r, 0);
    grad.addColorStop(0, cssVar('--green'));
    grad.addColorStop(0.5, cssVar('--brand'));
    grad.addColorStop(1, cssVar('--amber'));
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI, angle, false);
    ctx.strokeStyle = grad;
    ctx.lineWidth = 12;
    ctx.stroke();

    // Center label
    ctx.fillStyle = cssVar('--text-primary');
    ctx.font = 'bold 13px Space Grotesk';
    ctx.textAlign = 'center';
    ctx.fillText(displayPct.toFixed(displayPct < 1 ? 4 : 1) + '%', cx, cy - 6);
  }

  // ── Profitability mode state (POOL | SOLO | RENTAL) ───────────────────
  // Pure selector: returns the values to display for a given mode.
  // Isolated so unit tests can exercise the mode math without DOM.
  let _profitMode = 'pool';
  let _lastProfitability = null;

  function profitModeView(p, mode) {
    if (!p || !Object.keys(p).length) return null;
    const m = (mode === 'solo' || mode === 'rental' || mode === 'lender') ? mode : 'pool';
    const view = { mode: m, btcDay: null, fiatDay: {}, fiatWeek: {}, fiatMonth: {}, breakeven: null, soloStats: null, lenderStats: null };
    if (m === 'solo') {
      view.btcDay = p.net_btc_per_day_solo;
      view.fiatDay = p.fiat_per_day_solo || {};
      view.fiatMonth = p.fiat_per_month_solo || {};
      view.breakeven = null; // solo has no rental break-even — expected time shown instead
      view.soloStats = {
        pToday: p.solo_p_day_pct,
        pYear: p.solo_p_year_pct,
        p5y: p.solo_p_5year_pct,
        blocksYear: p.solo_expected_blocks_per_year,
        expectedDays: p.solo_expected_time_to_block_days,
      };
    } else if (m === 'rental') {
      view.btcDay = p.net_btc_per_day_rental;
      view.fiatDay = p.fiat_per_day_rental || {};
      view.fiatMonth = p.fiat_per_month_rental || {};
      view.breakeven = p.break_even_rental_usd_per_th_day;
    } else if (m === 'lender') {
      view.btcDay = p.lender_net_btc_per_day;
      view.fiatDay = p.lender_fiat_per_day || {};
      view.fiatMonth = p.lender_fiat_per_month || {};
      view.breakeven = p.lender_breakeven_usd_per_th_day;
      view.lenderStats = {
        marketRateUsd: p.lender_market_rate_usd_per_th_day,
        leaseNetUsd: p.lender_net_usd_per_day,
        mineNetUsd: p.lender_mine_net_usd_per_day,
        vsMiningUsd: p.lender_vs_mining_usd_per_day,
        recommendation: p.lender_recommendation,
      };
    } else {
      view.btcDay = p.net_btc_per_day_pool;
      view.fiatDay = p.fiat_per_day_pool || {};
      view.fiatMonth = p.fiat_per_month_pool || {};
      view.breakeven = p.breakeven_cost_per_th_day;
    }
    // Weekly fiat = daily × 7 (client-side; backend only ships daily/monthly per mode)
    Object.keys(view.fiatDay).forEach(c => {
      view.fiatWeek[c] = view.fiatDay[c] != null ? view.fiatDay[c] * 7 : null;
    });
    return view;
  }

  function setProfitMode(mode) {
    if (!['pool', 'solo', 'rental', 'lender'].includes(mode)) return;
    _profitMode = mode;
    document.querySelectorAll('.profit-mode-btn').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-mode') === mode);
    });
    const soloStats = document.getElementById('solo-extra-stats');
    if (soloStats) soloStats.style.display = mode === 'solo' ? '' : 'none';
    const lenderStats = document.getElementById('lender-extra-stats');
    if (lenderStats) lenderStats.style.display = mode === 'lender' ? '' : 'none';
    if (_lastProfitability) renderProfitability(_lastProfitability);
  }
  window.setProfitMode = setProfitMode;

  function honestCostText(p) {
    const label = p && p.cost_label;
    const watts = Number(p && p.cost_power_watts);
    const tariff = Number(p && p.cost_tariff_per_kwh);
    const rental = Number(p && p.cost_rental_usd_per_th_day);
    const mode = p && p.cost_mode;
    if (mode === 'power' && watts > 0 && tariff > 0 && label) return 'custo: ' + label;
    if (mode === 'rental' && rental > 0 && label) return 'custo: ' + label;
    return 'custo: —';
  }

  function renderProfitability(p) {
    if (!p || !Object.keys(p).length) return;
    _lastProfitability = p;
    const cur = (SETTINGS_CACHE.data?.active_currency?.value) || "USD"; const symMap = {USD:"$",BRL:"R$",EUR:"€",GBP:"£",JPY:"¥",KRW:"₩",CNY:"CN¥"}; const sym = symMap[cur] || "$";
    const fiatPerCur = (b) => b != null ? `${sym}${Number(b).toLocaleString(undefined,{maximumFractionDigits:2})}` : '\u2014';
    const view = profitModeView(p, _profitMode);
    if (dom.pBtcDay) dom.pBtcDay.textContent = view.btcDay != null ? `${Number(view.btcDay).toFixed(8)} BTC` : '\u2014';
    if (dom.pFiatDay) dom.pFiatDay.textContent = fiatPerCur(view.fiatDay[cur]);
    if (dom.pFiatDayWeek) dom.pFiatDayWeek.textContent = fiatPerCur(view.fiatWeek[cur]) + '/week';
    if (dom.pFiatMonth) dom.pFiatMonth.textContent = fiatPerCur(view.fiatMonth[cur]);
    const thresholdLabel = document.getElementById('p-breakeven-label');
    // The legacy shared cell remains for compatibility. Its visible label
    // changes by mode so a statistical mean is never presented as break-even.
    if (dom.pBreakeven) {
      if (_profitMode === 'solo' && view.soloStats && view.soloStats.expectedDays != null) {
        if (thresholdLabel) thresholdLabel.childNodes[0].nodeValue = 'INTERVALO · modelo ';
        dom.pBreakeven.textContent = fmt.secsToHuman(view.soloStats.expectedDays * 86400);
        if (dom.pBreakevenSub) dom.pBreakevenSub.textContent = 'not a countdown';
      } else if (_profitMode === 'solo') {
        // Honest telemetry: without solo data the break-even shows '—', so
        // the sub-label must NOT claim 'to block' (that would imply solo
        // stats rendered when they didn't — the old copy misled the UI).
        if (thresholdLabel) thresholdLabel.childNodes[0].nodeValue = 'INTERVALO · modelo ';
        dom.pBreakeven.textContent = '\u2014';
        if (dom.pBreakevenSub) dom.pBreakevenSub.textContent = 'no data';
      } else {
        if (thresholdLabel) thresholdLabel.childNodes[0].nodeValue = 'LIMIAR · modelo ';
        dom.pBreakeven.textContent = view.breakeven != null ? `$${Number(view.breakeven).toFixed(4)}` : '\u2014';
        if (dom.pBreakevenSub) dom.pBreakevenSub.textContent = '$/TH·d';
      }
    }
    if (dom.profitCostBadge) dom.profitCostBadge.textContent = honestCostText(p);
    // Share badge: worker share of network hashrate (pool mode), else 0%
    if (dom.profitShareBadge) {
      const so = p.share_of_network_pct;
      dom.profitShareBadge.textContent = so != null && Number(so) > 0 ? Number(so).toFixed(6) + '%' : '0%';
    }
    if (dom.profitFiatRow) {
      ['USD','BRL','EUR','GBP'].forEach(c => {
        const el = document.getElementById('profit-fiat-' + c);
        if (el) el.textContent = fiatPerCur(view.fiatDay[c]);
      });
    }
    // Solo stats cells (populated whenever solo data exists — they only show
    // when setProfitMode('solo') reveals the #solo-extra-stats strip)
    if (view.soloStats) {
      const setTxt = (id, v, suffix) => {
        const el = document.getElementById(id);
        if (el) el.textContent = v != null ? `${Number(v).toLocaleString(undefined,{maximumFractionDigits:6})}${suffix || ''}` : '\u2014';
      };
      setTxt('solo-p-today', view.soloStats.pToday, '%');
      setTxt('solo-p-year', view.soloStats.pYear, '%');
      setTxt('solo-p-5y', view.soloStats.p5y, '%');
      setTxt('solo-blocks-year', view.soloStats.blocksYear);
      const expEl = document.getElementById('solo-expected-time');
      if (expEl) {
        const expDays = view.soloStats.expectedDays;
        expEl.textContent = expDays != null ? fmt.secsToHuman(expDays * 86400) : '\u2014';
      }
    }
    // Lender stats strip (Scenario D: rent OUT your own hashrate vs mining)
    if (view.lenderStats) {
      const setL = (id, v, suffix, cls) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = v != null ? `$${Number(v).toLocaleString(undefined,{maximumFractionDigits:2})}${suffix || ''}` : '\u2014';
        if (cls) el.className = cls;
      };
      setL('lender-market-rate', view.lenderStats.marketRateUsd, '/TH·d');
      setL('lender-lease-net', view.lenderStats.leaseNetUsd, '/d');
      setL('lender-mine-net', view.lenderStats.mineNetUsd, '/d');
      const vs = view.lenderStats.vsMiningUsd;
      const vsEl = document.getElementById('lender-vs-mining');
      if (vsEl) {
        vsEl.textContent = vs != null
          ? `${vs >= 0 ? '+' : '\u2212'}$${Math.abs(vs).toLocaleString(undefined,{maximumFractionDigits:2})}/d`
          : '\u2014';
        vsEl.className = vs == null ? 'badge badge--mute'
          : vs > 0 ? 'badge badge--green' : 'badge badge--red';
      }
      const rec = view.lenderStats.recommendation;
      const recEl = document.getElementById('lender-recommendation');
      if (recEl) {
        const labels = { lease: 'LEASE > MINE', mine: 'MINE > LEASE', equal: 'EQUAL', insufficient: 'NEEDS DATA' };
        recEl.textContent = labels[rec] || 'NEEDS DATA';
        recEl.className = rec === 'lease' ? 'badge badge--green'
          : rec === 'mine' ? 'badge badge--gold'
          : rec === 'equal' ? 'badge badge--mute' : 'badge badge--mute';
      }
    }
  }

  // The legacy ticker records realized share difficulty / gap, not accepted
  // work at an assigned difficulty over a known worker window. Averaging it
  // cannot establish pool-observed hashrate. Keep this comparison unavailable
  // until the API supplies a validated same-entity, same-window measurement.
  function renderComparison(snap) {
    const reported = snap.worker && snap.worker.hashrate;
    if (dom.hrReported) dom.hrReported.textContent = Number.isFinite(reported) && reported >= 0 ? fmt.hashrate(reported) : '—';
    if (dom.hrObserved) dom.hrObserved.textContent = '—';
    if (dom.hrDeviationVal) dom.hrDeviationVal.textContent = '—';
    if (dom.hrDeviationBadge) {
      dom.hrDeviationBadge.textContent = 'NOT COMPARABLE';
      dom.hrDeviationBadge.className = 'badge badge--mute';
    }
    const status = document.getElementById('hr-status');
    if (status) status.textContent = 'Matching window unavailable';
  }

  // ── SOLO & STATS — writes proximity payload into solo-* ids ──
  function renderSoloStats(prox) {
    if (!prox) return;
    const dash = '\u2014';
    // #solo-expected-time / #solo-blocks-year appear in TWO panels (profit
    // solo-stats + solo-stats-panel) — write every match.
    const setAll = (id, v) => document.querySelectorAll('#' + id).forEach(el => { el.textContent = v; });
    setAll('solo-net-diff', prox.network_difficulty_str || dash);
    setAll('solo-worker-hr', prox.worker_hashrate_ths ? fmt.hashrate(prox.worker_hashrate_ths * 1e12) : dash);
    setAll('solo-p-block', prox.chance_per_share_label || dash);
    // Issue #50 (audit): the solo CARDS panel uses dedicated ids (renamed
    // from the duplicated #solo-expected-time/#solo-blocks-year in the
    // profit strip) so getElementById never hits the wrong node.
    setAll('solo-expected-time', prox.expected_time_human || dash);
    setAll('solo-blocks-year', prox.blocks_per_year != null ? prox.blocks_per_year.toFixed(2) : dash);
    setAll('solo-cards-expected-time', prox.expected_time_human || dash);
    setAll('solo-cards-blocks-year', prox.blocks_per_year != null ? prox.blocks_per_year.toFixed(2) : dash);
    setAll('solo-best-diff', prox.all_time_best_diff_str || dash);
    setAll('solo-status-badge', prox.insufficient_data ? '—' : (prox.best_diff_raw ? 'READY' : '—'));
  }

  function renderMilestones(list) {
    if (!dom.badgesStrip) return;
    if (!list || !list.length) { dom.badgesStrip.innerHTML = '<div class="empty">awaiting data</div>'; return; }
    dom.badgesStrip.innerHTML = list.map(m => `<div class="badge-card"><div class="badge-card__tier">${escapeHtml(m.tier)}</div><div class="badge-card__label">${escapeHtml(m.label)}</div></div>`).join('');
  }

  // ── WHAT-IF difficulty simulator (UX audit · Módulo_05) ──────────────
  // Pure math + small state. `_bhBase` captures the LAST snapshot's Block
  // Hunt values so the simulator recomputes instantly on slider input
  // (no poll round-trip) and re-renders with the same slider position
  // after every snapshot. Mirrored in tests/test_app_js_core.js (SUITE 33).
  let _bhBase = null;          // {netDiff, bestDiff, pBlock, expectedTime, cumulativeP, shares}
  let _bhSliderEl = null;

  function _bhSliderValue() {
    if (!_bhSliderEl) _bhSliderEl = document.getElementById('bh-whatif-slider');
    return _bhSliderEl ? Number(_bhSliderEl.value || 0) : 0;
  }

  // Pure: given the base Block Hunt values + a difficulty shift %, return
  // the simulated metrics. Difficulty scaling is linear for expected time
  // (Poisson: E[time] = diff·2³² / hashrate) and inverse for P(block)/share
  // (p = bestDiff / diff). Cumulative P re-derives from the shifted per-share
  // probability and the session's share count.
  function _bhFinitePositive(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function simulateDifficultyShift(base, pct) {
    base = base || {};
    const mult = 1 + (Number(pct) || 0) / 100;
    const baseNet = _bhFinitePositive(base.netDiff);
    const netDiff = baseNet > 0 ? baseNet * mult : 0;
    const bestDiff = _bhFinitePositive(base.bestDiff);
    const baseP = Number(base.pBlock);
    let pBlock = null;
    if (bestDiff > 0 && netDiff > 0) pBlock = bestDiff / netDiff;
    else if (Number.isFinite(baseP) && baseNet > 0 && netDiff > 0) pBlock = baseP * (baseNet / netDiff);
    const expectedTimeRaw = Number(base.expectedTime);
    const expectedTime = Number.isFinite(expectedTimeRaw) && expectedTimeRaw > 0
      ? expectedTimeRaw * mult
      : (Number.isFinite(expectedTimeRaw) ? expectedTimeRaw : 0);
    const distance = bestDiff > 0 && netDiff > 0 ? netDiff / bestDiff : 0;
    let cumulativeP = Number.isFinite(Number(base.cumulativeP)) ? Number(base.cumulativeP) : base.cumulativeP;
    const shares = _bhFinitePositive(base.shares);
    if (shares > 0 && pBlock != null && Number.isFinite(pBlock) && pBlock > 0) {
      cumulativeP = 1 - Math.pow(1 - pBlock, shares);
    }
    return { shiftPct: Number(pct) || 0, netDiff, pBlock, expectedTime, distance, cumulativeP };
  }

  // Render the WHAT-IF readouts from the current slider position. Honest
  // empty state: without a base netDiff everything shows an em-dash (the
  // panel renders before the first snapshot has real values).
  function _bhRenderWhatIf() {
    const badge = document.getElementById('bh-whatif-badge');
    const diffEl = document.getElementById('bh-whatif-diff');
    const pEl = document.getElementById('bh-whatif-pblock');
    const etEl = document.getElementById('bh-whatif-etime');
    const cumEl = document.getElementById('bh-whatif-cum');
    if (!badge || !diffEl) return;
    const pct = _bhSliderValue();
    badge.textContent = (pct > 0 ? '+' : '') + pct + '%';
    const baseNet = _bhFinitePositive(_bhBase && _bhBase.netDiff);
    if (!_bhBase || !baseNet) {
      diffEl.textContent = '\u2014'; pEl.textContent = '\u2014'; etEl.textContent = '\u2014'; cumEl.textContent = '\u2014';
      return;
    }
    const sim = simulateDifficultyShift(_bhBase, pct);
    const pBlock = Number(sim.pBlock);
    const cumP = Number(sim.cumulativeP);
    diffEl.textContent = Number.isFinite(sim.netDiff) && sim.netDiff > 0 ? fmt.diff(sim.netDiff) : '\u2014';
    pEl.textContent = Number.isFinite(pBlock) ? (pBlock * 100).toExponential(2) + '%' : '\u2014';
    etEl.textContent = sim.expectedTime ? fmt.secsToHuman(sim.expectedTime) : '\u2014';
    cumEl.textContent = Number.isFinite(cumP) ? (cumP * 100).toFixed(4) + '%' : '\u2014';
  }

  // ── Block Hunt render ──
  function renderBlockHunt(snap) {
    const net = snap.network || {};
    const w = snap.worker || {};
    const prox = snap.proximity || {};
    const bh = snap.block_hunt || {};

    const netDiff = net.difficulty || bh.network_difficulty || 0;
    const bestDiff = w.bestDifficulty || bh.best_difficulty || 0;
    const bestShareRatio = bh.best_share_target_ratio != null
      ? Number(bh.best_share_target_ratio)
      : (bh.p_block_per_share != null ? Number(bh.p_block_per_share) : null);
    const pBlock = bh.modeled_share_probability != null
      ? Number(bh.modeled_share_probability)
      : (prox.chance_per_share_pct != null
        ? Number(prox.chance_per_share_pct)
        : (prox.chance_per_share_raw != null && netDiff > 0
          ? Number(prox.chance_per_share_raw) / netDiff
          : null));
    const expectedTime = bh.expected_time_seconds || prox.expected_time_seconds || prox.expected_time_secs;
    const cumulativeP = bh.cumulative_p_block;

    document.getElementById('bh-network-diff') && (document.getElementById('bh-network-diff').textContent = fmt.diff(netDiff));
    document.getElementById('bh-best-diff') && (document.getElementById('bh-best-diff').textContent = fmt.diff(bestDiff));
    document.getElementById('bh-chance-badge') && (document.getElementById('bh-chance-badge').textContent = pBlock != null ? (Number(pBlock) * 100).toExponential(2) + '% modeled/share' : '—');
    document.getElementById('bh-difficulty-badge') && (document.getElementById('bh-difficulty-badge').textContent = 'diff ' + fmt.diff(netDiff));

    // Distance
    if (bestDiff > 0 && netDiff > 0) {
      const ratio = bestShareRatio != null ? bestShareRatio : bestDiff / netDiff;
      document.getElementById('bh-distance') && (document.getElementById('bh-distance').textContent = (ratio * 100).toPrecision(3) + '%');
      document.getElementById('bh-distance-sub') && (document.getElementById('bh-distance-sub').textContent = 'target / historical best-share ratio');
    } else {
      document.getElementById('bh-distance') && (document.getElementById('bh-distance').textContent = '—');
    }

    // P(block) per share
    document.getElementById('bh-p-block') && (document.getElementById('bh-p-block').textContent = pBlock != null ? (Number(pBlock) * 100).toExponential(2) + '%' : '—');

    // Expected time
    document.getElementById('bh-expected-time') && (document.getElementById('bh-expected-time').textContent = expectedTime ? fmt.secsToHuman(expectedTime) : '—');
    if (typeof expectedTime === 'number') {
      const blocksPerYear = expectedTime > 0 ? (365 * 86400) / expectedTime : 0;
      document.getElementById('bh-expected-time-sub') && (document.getElementById('bh-expected-time-sub').textContent = '~' + blocksPerYear.toPrecision(3) + ' model avg blocks/yr · not a countdown');
    }

    // Cumulative P(block) — calculate from shares if not provided
    const _calcCumP = () => {
      if (cumulativeP != null) return cumulativeP;
      const shares = prox.live_calc?.session_totals?.shares_so_far || 0;
      const p = Number(pBlock || 0);
      if (shares > 0 && p > 0) return 1 - Math.pow(1 - p, shares);
      return null;
    };
    const finalCumP = _calcCumP();
    document.getElementById('bh-cumulative-p') && (document.getElementById('bh-cumulative-p').textContent = finalCumP != null ? (Number(finalCumP) * 100).toFixed(4) + '%' : '—');
    document.getElementById('bh-cumulative-p-sub') && (document.getElementById('bh-cumulative-p-sub').textContent = 'session work; next hash remains independent');

    // Best diff sub
    document.getElementById('bh-best-diff-sub') && (document.getElementById('bh-best-diff-sub').textContent = bh.best_diff_worker ? 'by ' + bh.best_diff_worker : 'highest share found');

    // WHAT-IF simulator base: capture the current snapshot's values so the
    // slider recomputes from fresh data on every poll while preserving the
    // operator's chosen shift %. Shares feed the cumulative-P re-derivation.
    _bhBase = {
      netDiff,
      bestDiff,
      pBlock: pBlock != null ? Number(pBlock) : null,
      expectedTime: typeof expectedTime === 'number' ? expectedTime : 0,
      cumulativeP: finalCumP != null ? Number(finalCumP) : null,
      shares: (prox.live_calc && prox.live_calc.session_totals && prox.live_calc.session_totals.shares_so_far) || 0,
    };
    _bhRenderWhatIf();
  }
  // ══════════════════════════════════════════════════════════════════════
  // Hashrate Market — domínio extraído de `40-app-logic.js`
  // ══════════════════════════════════════════════════════════════════════
  // RFC 478 · PR 2 (Issue 513). Movimento MECÂNICO: nenhum nome, id de DOM,
  // contrato de fetch, formato de snapshot ou ordem de execução mudou — as
  // três regiões abaixo foram recortadas verbatim.
  //
  // O `MANIFEST` de `scripts/build_app_js.cjs` É a ordem de execução do IIFE,
  // e este fragmento é o último antes de `50-close.js`. Isso é seguro porque
  // as regiões movidas contêm só DECLARAÇÕES: nenhuma lê o estado do market
  // durante a avaliação. Todos os consumidores vivem em funções que rodam
  // depois (`render()` no poll, `boot()` no DOM-ready, `_doActivateModule()`
  // na troca de aba), quando o IIFE já foi avaliado por inteiro — o `let`
  // deste bloco nunca é lido em TDZ.
  //
  // Regiões movidas (linhas originais):
  //   R1  3416–3428  estado do módulo
  //   R2  4487–4792  helpers de preço + grid institucional + renderMarket
  //   R3  4936–5044  controles (filtros/sort/BUY afiliado) + tendência 7d
  //
  // NÃO fazem parte deste domínio (permaneceram em `40-app-logic.js`):
  //   * Admin/CFO/CRO .................... 3437–4551
  //   * Decision Matrix + Command Center .. 4794–4935
  // ══════════════════════════════════════════════════════════════════════

  // ── Hashrate Market render ──
  // Backend schema: offers carry `price_per_th_day` (BTC/TH/day, often ~1e-8..1e-10).
  // The old field name `price_btc_per_th_day` never exists in the payload, which
  // made every card render '—'. `is_best` is NOT sent by the backend, so the
  // best offer is derived client-side from the highest metrics.score (ROI),
  // falling back to the lowest valid price_per_th_day.
  let _mktFilter = 'all';
  let _mktOffers = [];
  let _mktBtcUsd = null;  // BTC/USD from snapshot — for the USD/TH/d line on cards
  let _mktAffiliate = null;  // market_data.affiliate {provider,url,...} — one-click BUY on the offer card
  let _mktSnapTs = 0;  // top-level snapshot ts — when the whole /api/snapshot was generated
  let _mktTrendLoaded = false;  // lazy: /api/market/trend fetched on first module activation
  let _mktInstitutional = null;  // HashratePulse institutional view {regime, snapshot, venues, notes}

  function _fmtBtcPerTh(v) {
    const n = Number(v);
    if (!isFinite(n) || n <= 0) return '—';
    if (n >= 0.001) return n.toFixed(6) + ' BTC/TH/d';          // readable BTC scale
    return (n * 1e8).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' sats/TH/d';  // tiny prices → sats (community convention)
  }

  // USD/TH/d companion line — BTC/TH/day × BTC/USD. Returns null when the
  // price or the BTC price is unavailable so the card simply omits the USD.
  // $1+ → 2 decimals; below $1 → 3 significant figures (no trailing zeros).
  function _mktUsdPerTh(v, btcUsd) {
    const n = Number(v);
    const usd = Number(btcUsd);
    if (!isFinite(n) || n <= 0 || !isFinite(usd) || usd <= 0) return null;
    const x = n * usd;
    if (x >= 1) return '$' + x.toLocaleString('en-US', { maximumFractionDigits: 2 }) + '/TH/d';
    let s = x.toPrecision(3);
    if (s.indexOf('e') !== -1) s = Number(s).toString();
    else s = s.replace(/\.?0+$/, '');
    return '$' + s + '/TH/d';
  }

  // Origin labels: backend `source` field (braiins|mrr|nicehash|parasite|derived)
  function _mktSourceLabel(src) {
    const map = { braiins: 'BRAIINS', mrr: 'MRR', nicehash: 'NICEHASH', parasite: 'PARASITE', derived: 'DERIVED' };
    return map[src] || (src || 'UNKNOWN').toUpperCase();
  }

  // Best offer: highest metrics.score (backend ROI) wins; only when NO offer
  // carries a finite score do we fall back to the lowest valid price.
  // Two-pass so a low-score offer can never override the score winner via the
  // price fallback (single-pass mixing had that bug).
  // ONLY real marketplace quotes may be crowned "best": estimated offers
  // (parasite pool-fee model) are NOT rental prices —
  // their score is inflated by the fee-only cost base (measured live: ~1
  // sat/TH/d vs ~10k-50k real market), so they must never win the "best"
  // highlight. They still render as cards (ESTIMATED label) but are skipped
  // here — mirroring the backend best_price fix in app.py.
  function _mktBestIndex(offers) {
    if (!offers || !offers.length) return -1;
    // Build the market-only subset, keeping original indices for mapping back.
    const market = [];
    const marketIdx = [];
    offers.forEach((o, idx) => {
      if (!o.estimated) { market.push(o); marketIdx.push(idx); }
    });
    const pool = market.length ? market : offers;           // all-estimated → fallback to full list
    const poolIdx = market.length ? marketIdx : offers.map((_, i) => i);
    // Pass 1: highest finite metrics.score (first max wins on ties).
    let bestPos = -1;
    let bestScore = -Infinity;
    pool.forEach((o, i) => {
      const sc = Number(o.metrics && o.metrics.score);
      if (isFinite(sc) && sc > bestScore) { bestScore = sc; bestPos = i; }
    });
    if (bestPos >= 0) return poolIdx[bestPos];
    // Pass 2: no scores anywhere → lowest valid price_per_th_day.
    let bestVal = Infinity;
    pool.forEach((o, i) => {
      const p = Number(o.price_per_th_day);
      if (isFinite(p) && p > 0 && p < bestVal) { bestVal = p; bestPos = i; }
    });
    return bestPos >= 0 ? poolIdx[bestPos] : -1;
  }

  // ── HashratePulse Enterprise · institutional market grid ────────────
  // Sort state: { key, dir } — dir -1 desc (best price first), 1 asc.
  let _mktSort = { key: 'price', dir: 1 };

  // Render cap (Issue #185): the venue list can grow past 50 rows; the DOM
  // only renders the top-50 of the CURRENT sort. The full count stays honest
  // in the badge and a visible note explains the truncation (never silent).
  const MKT_RENDER_CAP = 50;

  // Pure helper (mirrored in tests/test_app_js_core.js).
  function _mktRenderCap(venues, cap) {
    const total = (venues || []).length;
    const rows = total > cap ? (venues || []).slice(0, cap) : (venues || []);
    return { rows, total, capped: total > cap };
  }

  // Pure sort comparator (mirrored in tests/test_app_js_core.js):
  // returns venues sorted by the chosen key with the current direction.
  function sortMarketVenues(venues, key, dir) {
    const arr = (venues || []).slice();
    const val = (v, k) => {
      if (k === 'venue') return String(v.venue || '').toLowerCase();
      if (k === 'price') return Number(v.price_btc_ph_day);
      // Numeric keys: null/undefined → NaN so missing values sort LAST
      // (Number(null) would be 0 and wrongly sort FIRST — reviewer catch).
      if (k === 'usd') return v.price_usd_th_day != null ? Number(v.price_usd_th_day) : NaN;
      if (k === 'sats') return v.price_sats_th_day != null ? Number(v.price_sats_th_day) : NaN;
      if (k === 'roi') return v.roi_pct != null ? Number(v.roi_pct) : NaN;
      if (k === 'ev') return v.expected_value_btc != null ? Number(v.expected_value_btc) : NaN;
      if (k === 'cost') return v.estimated_cost_btc != null ? Number(v.estimated_cost_btc) : NaN;
      if (k === 'tier') return Number(v.risk_tier);
      return v[k] != null ? Number(v[k]) : NaN;
    };
    arr.sort((a, b) => {
      const va = val(a, key);
      const vb = val(b, key);
      if (va === vb) return 0;
      // Numbers: missing/NaN sort last. Strings: plain compare.
      if (typeof va === 'number' && typeof vb === 'number') {
        if (!isFinite(va)) return 1;
        if (!isFinite(vb)) return -1;
        return (va - vb) * dir;
      }
      return String(va).localeCompare(String(vb)) * dir;
    });
    return arr;
  }

  function renderMarketGrid() {
    const tbody = document.getElementById('mkt-table-body');
    if (!tbody) return;  // Issue #186: Chart.js é defer agora — o DOM nunca é
    // bloqueado pelo CDN; se o tbody ainda não existe, o próximo poll
    // (renderMarket → renderMarketGrid) re-renderiza sozinho.

    const inst = _mktInstitutional || {};
    let venues = (inst.venues || []).filter(v => {
      if (_mktFilter === 'all') return true;
      return (v.venue || '').toLowerCase() === _mktFilter;
    });

    // Executive Snapshot
    const intelligence = (inst && inst.market_intelligence) || {};
    const healthEl = document.getElementById('mkt-provider-health');
    if (healthEl) {
      const count = Number(intelligence.available_provider_count || 0);
      const total = Number(intelligence.total_provider_count || 3);
      healthEl.textContent = String(intelligence.status || 'NO DATA') + ' · ' + count + '/' + total + ' PROVIDERS';
      healthEl.dataset.status = String(intelligence.status || 'NO DATA').toLowerCase().replace(/[^a-z]+/g, '-');
    }
    const rankingsEl = document.getElementById('mkt-provider-rankings');
    if (rankingsEl) {
      const ranks = intelligence.rankings || {};
      const label = (value) => value ? String(value).toUpperCase() : 'NO DATA';
      const html = ['CHEAPEST ' + label(ranks.cheapest), 'BEST SCORE ' + label(ranks.best_score), 'FRESHEST ' + label(ranks.freshest), 'CAPACITY ' + label(ranks.most_capacity)].join(' · ');
      if (rankingsEl.textContent !== html) rankingsEl.textContent = html;
    }
    const cacheAgeEl = document.getElementById('mkt-provider-cache-age');
    if (cacheAgeEl) {
      const age = intelligence.cache_age_seconds;
      const source = intelligence.cache_age_source ? ' · ' + String(intelligence.cache_age_source).toUpperCase() : '';
      cacheAgeEl.textContent = age == null ? 'CACHE AGE UNKNOWN' : 'CACHE AGE ' + Math.floor(Number(age) / 60) + 'm' + source;
    }
    const snap = inst.snapshot || {};
    const bestEl = document.getElementById('mkt-snap-best');
    if (bestEl && snap.best_price_sats_th_day) {
      bestEl.textContent = snap.best_price_sats_th_day + ' sat/TH/d · ' + (snap.best_venue || '').toUpperCase();
    }
    const spreadEl = document.getElementById('mkt-snap-spread');
    if (spreadEl) spreadEl.textContent = snap.spread_vs_second_pct != null ? snap.spread_vs_second_pct + '%' : '—';
    const liqEl = document.getElementById('mkt-snap-liquidity');
    if (liqEl) liqEl.textContent = snap.total_liquidity_eh != null ? snap.total_liquidity_eh + ' EH/s' : '—';
    const vwapEl = document.getElementById('mkt-snap-vwap');
    if (vwapEl && snap.vwap_4h_btc_ph_day) vwapEl.textContent = snap.vwap_4h_btc_ph_day.toFixed(6) + ' BTC/PH/d';
    const btcEl = document.getElementById('mkt-snap-btcusd');
    // Real-user audit: institutional.btc_usd can lag behind the top-level
    // btc_price — fall back to _mktBtcUsd (same source the USD/TH/d column
    // uses) so the Executive Snapshot never shows a stale "—".
    const btcUsdCell = snap.btc_usd || _mktBtcUsd;
    if (btcEl && btcUsdCell) btcEl.textContent = '$' + Number(btcUsdCell).toLocaleString('en-US');

    // CFO: rent-vs-own benchmark cell in the snapshot strip.
    const rvo = snap.rent_vs_own;
    const rvoEl = document.getElementById('mkt-snap-rentvsown');
    if (rvoEl) {
      if (rvo && rvo.ratio != null) {
        rvoEl.textContent = rvo.cheaper_than_own
          ? 'RENT -' + rvo.discount_pct + '% vs own'
          : 'RENT +' + rvo.premium_pct + '% vs own';
        rvoEl.className = 'mkt-snapshot__val' + (rvo.cheaper_than_own ? ' mkt-snapshot__val--green' : ' mkt-snapshot__val--red');
        rvoEl.title = 'Best rental $' + rvo.rental_usd_th_day + '/TH/d vs owned-hardware mining cost $' + rvo.own_cost_usd_th_day + '/TH/d';
      } else {
        rvoEl.textContent = '—';
        rvoEl.className = 'mkt-snapshot__val';
        rvoEl.title = '';
      }
    }

    // Snapshot freshness — how long since the whole /api/snapshot payload
    // was generated (top-level ts stamped by the polling loop). Same badge
    // pattern as per-venue freshness (M4): '—' on legacy payloads, stale
    // when > 10 min. Written via setHtmlIfChanged so a fresh poll every 15s
    // doesn't rewrite the summary DOM (anti-flicker dedup).
    const snapAgeEl = document.getElementById('mkt-snap-age');
    if (snapAgeEl) {
      const snapFresh = venueFreshness(_mktSnapTs);
      const snapAgeHtml = snapFresh
        ? '<span class="mkt-table__fresh' + (snapFresh.stale ? ' mkt-table__fresh--stale' : '') + '" title="snapshot generated ' + new Date(_mktSnapTs * 1000).toLocaleTimeString() + ' (' + snapFresh.mins + 'm ago)">snapshot ' + (snapFresh.stale ? 'STALE ' + snapFresh.mins + 'm' : snapFresh.mins + 'm') + '</span>'
        : '';
      setHtmlIfChanged(snapAgeEl, snapAgeHtml);
    }

    // Regime badge — Dislocated now gets a red treatment (audit: it had NO
    // class, rendering identical to the default badge).
    const regimeEl = document.getElementById('mkt-regime-badge');
    if (regimeEl) {
      regimeEl.textContent = 'REGIME ' + (inst.regime || '—');
      regimeEl.className = 'badge' + (inst.regime === 'Tight' ? ' badge--green' : inst.regime === 'Normal' ? ' badge--blue' : inst.regime === 'Wide' ? ' badge--amber' : inst.regime === 'Dislocated' ? ' badge--red' : '');
    }

    document.getElementById('mkt-best-price-badge') && (document.getElementById('mkt-best-price-badge').textContent = snap.best_price_sats_th_day ? 'best ' + snap.best_price_sats_th_day + ' sat/TH/d' : 'best —');
    document.getElementById('mkt-count-badge') && (document.getElementById('mkt-count-badge').textContent = (snap.offer_count || venues.length) + ' venues');

    if (!venues.length) {
      setHtmlIfChanged(tbody, '<tr><td colspan="12" class="mkt-table__empty">' + (_mktOffers.length ? 'no venues for selected filter' : 'no market data — configure API keys in Settings') + '</td></tr>');
      document.getElementById('mkt-notes') && (document.getElementById('mkt-notes').style.display = 'none');
      return;
    }

    // CFO: USD/TH/d column — convert BTC/PH/d → USD/TH/d (1 PH = 1000 TH).
    // Kept on the venue object so the sort key 'usd' and the render agree.
    venues.forEach(v => {
      const btcUsd = _mktBtcUsd || (snap.btc_usd) || null;
      v.price_usd_th_day = (v.price_btc_ph_day != null && btcUsd)
        ? Number(v.price_btc_ph_day) / 1000 * Number(btcUsd)
        : null;
    });
    venues = sortMarketVenues(venues, _mktSort.key, _mktSort.dir);

    // Render cap: keep the full sorted list for the honest count badge, but
    // render only the top-50 in the DOM. The note makes the truncation
    // explicit (Issue #185) — same pattern as the admin audit undercount.
    const mktCap = _mktRenderCap(venues, MKT_RENDER_CAP);
    const capNoteEl = document.getElementById('mkt-render-cap-note');
    if (capNoteEl) {
      capNoteEl.hidden = !mktCap.capped;
      if (mktCap.capped) {
        const _capText = 'mostrando as ' + mktCap.rows.length + ' melhores venues do sort atual — ' + mktCap.total + ' venues no total (use sort/filtro para refinar)';
        if (capNoteEl.textContent !== _capText) capNoteEl.textContent = _capText;
      }
    }

    // Institutional Notes
    const notes = inst.notes || [];
    const notesEl = document.getElementById('mkt-notes');
    const notesBody = document.getElementById('mkt-notes-body');
    if (notesEl && notesBody) {
      if (notes.length) {
        notesEl.style.display = 'block';
        setHtmlIfChanged(notesBody, notes.map(n => '<div class="mkt-notes__item">' + escapeHtml(n) + '</div>').join(''));
      } else {
        notesEl.style.display = 'none';
      }
    }

    // Sort arrows in the header reflect the active sort.
    document.querySelectorAll('#mkt-table thead th[data-mkt-sort]').forEach(th => {
      const arrow = th.querySelector('.mkt-sort-arrow');
      if (arrow) {
        arrow.textContent = th.getAttribute('data-mkt-sort') === _mktSort.key
          ? (_mktSort.dir === 1 ? '▼' : '▲')
          : '';
      }
    });

    // M4: freshness — how OLD this venue's quote really is (fetched_at from
    // the backend stamp). Shows '—' on legacy payloads; stale when > 10 min.
    function venueFreshness(fetchedAt) {
      if (!fetchedAt) return null;
      const mins = Math.max(0, Math.floor((Date.now() / 1000 - fetchedAt) / 60));
      return { mins, stale: mins > 10 };
    }
    // M2: provider metadata surfaced as a hover detail line (asks/bids/rigs/
    // orders/pool stats the fetchers already attach — never exposed before).
    function venueMetaDetail(v) {
      const m = v.meta || {};
      const bits = [];
      if (m.available_asks != null) bits.push('asks ' + m.available_asks);
      if (m.available_bids != null) bits.push('bids ' + m.available_bids);
      if (m.total_listings != null) bits.push(m.total_listings + ' rigs');
      if (m.rig_name) bits.push(String(m.rig_name));
      if (m.available_orders != null) bits.push(m.available_orders + ' orders');
      if (m.pool_hashrate_hs != null) bits.push('pool ' + fmt.hashrate(m.pool_hashrate_hs));
      // No escaping here — the whole string is escapeHtml()'d once at the
      // title attribute (double-escaping would show literal '&amp;').
      return bits.join(' · ');
    }

    setHtmlIfChanged(tbody, mktCap.rows.map(v => {
      const tierCls = v.risk_tier === 1 ? 'mkt-table__tier--t1' : v.risk_tier === 2 ? 'mkt-table__tier--t2' : v.risk_tier === 3 ? 'mkt-table__tier--t3' : 'mkt-table__tier--t4';
      const spreadCls = v.spread_vs_best_pct <= 2 ? 'mkt-table__spread--tight' : v.spread_vs_best_pct > 20 ? 'mkt-table__spread--wide' : '';
      const recCls = v.recommendation.indexOf('Preferred') === 0 ? 'mkt-table__rec--best' : v.recommendation.indexOf('Avoid') === 0 ? 'mkt-table__rec--avoid' : '';
      const metaDetail = venueMetaDetail(v);
      // M1: sats/TH·h — the unit Braiins actually bills (price_sats_th_day is
      // sats/TH/day; ÷24 → the per-hour rate shown in the buy modal).
      const satsPerThH = v.price_sats_th_day != null ? Number(v.price_sats_th_day) / 24 : null;
      const roi = v.roi_pct != null ? (v.roi_pct >= 0 ? '+' : '') + v.roi_pct + '%' : '—';
      const roiCls = v.roi_pct != null ? (v.roi_pct >= 0 ? 'mkt-table__roi--pos' : 'mkt-table__roi--neg') : '';
      const ev = v.expected_value_btc != null ? Number(v.expected_value_btc).toFixed(8) : '—';
      // Estimated cost for the standard 1-day rental (metrics) — what this
      // venue actually charges to deploy 1 TH for the offer's duration.
      const costBtc = v.estimated_cost_btc != null ? Number(v.estimated_cost_btc).toFixed(8) : '—';
      const fresh = venueFreshness(v.fetched_at);
      const freshBadge = fresh
        ? '<span class="mkt-table__fresh' + (fresh.stale ? ' mkt-table__fresh--stale' : '') + '" title="quote fetched ' + fresh.mins + 'm ago">' + (fresh.stale ? 'STALE ' + fresh.mins + 'm' : fresh.mins + 'm') + '</span>'
        : '';
      const venueTitle = [v.venue + (v.estimated ? ' (modeled)' : ''), metaDetail].filter(Boolean).join(' · ');
      return `<tr>
        <td data-label="Venue"><span class="mkt-table__venue" title="${escapeHtml(venueTitle)}">${escapeHtml(v.venue)}</span>${v.estimated ? ' <span class="mkt-table__est">EST</span>' : ''}${freshBadge}</td>
        <td class="mono" data-label="Price">${v.price_btc_ph_day.toFixed(6)}</td>
        <td class="mono" data-label="USD/TH/d">${v.price_usd_th_day != null ? '$' + v.price_usd_th_day.toFixed(4) : '—'}</td>
        <td class="mono" data-label="sats/TH·h">${satsPerThH != null ? satsPerThH.toFixed(2) : '—'}</td>
        <td class="mono ${spreadCls}" data-label="vs Best">${v.spread_vs_best_pct >= 0 ? '+' : ''}${escapeHtml(v.spread_vs_best_pct)}%</td>
        <td class="mono" data-label="vs 4h VWAP">${v.spread_vs_vwap_pct >= 0 ? '+' : ''}${escapeHtml(v.spread_vs_vwap_pct)}%</td>
        <td class="mono" data-label="Available">${escapeHtml(v.available_ph)} PH/s</td>
        <td class="mono ${roiCls}" data-label="Modeled Return Ratio">${roi}</td>
        <td class="mono" data-label="Modeled Net (BTC)">${ev}</td>
        <td class="mono" data-label="Est. Cost (BTC)" title="est. cost for the offer's listed duration">${costBtc}</td>
        <td data-label="Risk Tier"><span class="mkt-table__tier ${tierCls}">${escapeHtml(v.risk_tier_label)}</span></td>
        <td class="${recCls}" data-label="Recommendation">${escapeHtml(v.recommendation)}</td>
      </tr>`;
    }).join(''));
  }

  function renderMarket(snap) {
    const mkt = snap.market_data || {};
    _mktOffers = mkt.offers || [];
    _mktBtcUsd = Number(snap.btc_price && snap.btc_price.usd) || null;
    _mktAffiliate = mkt.affiliate || null;
    _mktInstitutional = mkt.institutional || null;
    _mktSnapTs = Number(snap && snap.ts) || 0;
    renderMarketGrid();
  }

  // Wire the provider filter chips + ⚙ config button + 7d trend chart.
  function initMarketControls() {
    const filtersEl = document.getElementById('mkt-filters');
    if (filtersEl) {
      filtersEl.querySelectorAll('.chip[data-mkt-filter]').forEach(chip => {
        chip.addEventListener('click', () => {
          filtersEl.querySelectorAll('.chip[data-mkt-filter]').forEach(c => c.classList.remove('active'));
          chip.classList.add('active');
          _mktFilter = chip.getAttribute('data-mkt-filter') || 'all';
          renderMarketGrid();
        });
      });
    }
    // CFO: interactive column sorting — click toggles asc/desc, re-render
    // honors the filter + sort combination.
    document.querySelectorAll('#mkt-table thead th[data-mkt-sort]').forEach(th => {
      th.addEventListener('click', () => {
        const key = th.getAttribute('data-mkt-sort');
        if (_mktSort.key === key) {
          _mktSort.dir = _mktSort.dir === 1 ? -1 : 1;
        } else {
          _mktSort = { key: key, dir: 1 };
        }
        renderMarketGrid();
      });
    });
    const cfgBtn = document.getElementById('mkt-config-btn');
    if (cfgBtn) cfgBtn.addEventListener('click', () => { if (typeof openSettingsModal === 'function') openSettingsModal(); });
    // P0-4: delegated one-click affiliate BUY — the grid re-renders via
    // innerHTML every snapshot, so the listener lives on the grid itself and
    // reads data-aff-url from the clicked button (window.open, new tab).
    const grid = document.getElementById('mkt-grid');
    if (grid) {
      grid.addEventListener('click', (e) => {
        const btn = e.target.closest ? e.target.closest('.mkt-card__buy') : null;
        if (!btn) return;
        const url = btn.getAttribute('data-aff-url');
        if (url) window.open(url, '_blank', 'noopener');
      });
    }
    // NOTE: loadMarketTrend() is lazy — triggered by activateModule('market').
  }

  // Pure builder for the 7d market trend chart (mirrored in JS tests):
  // providers → { times, labels, datasets } with per-provider null gaps so
  // each line only connects the timestamps it actually has points for.
  // Prices arrive in BTC/TH/d and are converted to sats/TH/d for display.
  function buildMarketTrendDatasets(providers) {
    const colors = ['rgb(247,147,26)', 'rgb(6,214,240)', 'rgb(168,85,247)', 'rgb(245,158,11)', 'rgb(16,185,129)'];
    const allTs = new Set();
    Object.values(providers || {}).forEach(pts => (pts || []).forEach(p => { if (p && typeof p.ts === 'number' && Number.isFinite(p.ts) && p.ts > 0 && Number.isFinite(new Date(p.ts * 1000).getTime())) allTs.add(p.ts); }));
    const times = Array.from(allTs).sort((a, b) => a - b);
    const labels = times.map(t => { const d = new Date(t * 1000); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); });
    const datasets = Object.keys(providers || {}).map((name, i) => {
      const byTs = {};
      ((providers[name]) || []).forEach(p => { if (p && typeof p.price_btc_per_th_day === 'number' && Number.isFinite(p.price_btc_per_th_day) && p.price_btc_per_th_day >= 0 && Number.isFinite(p.price_btc_per_th_day * 1e8)) byTs[p.ts] = p.price_btc_per_th_day; });
      return {
        label: name,
        data: times.map(t => byTs[t] != null ? Number(byTs[t]) * 1e8 : null),
        borderColor: colors[i % colors.length],
        backgroundColor: colors[i % colors.length].replace(')', ',0.08)').replace('rgb', 'rgba'),
        tension: 0.4, pointRadius: times.map((t, index) => byTs[t] != null && byTs[times[index - 1]] == null && byTs[times[index + 1]] == null ? 3 : 0), fill: false,
      };
    });
    return { times, labels, datasets };
  }

  let _marketTrendGeneration = 0;
  async function loadMarketTrend() {
    const canvas = document.getElementById('mkt-trend-chart');
    if (!canvas) return false;
    const generation = ++_marketTrendGeneration;
    const countEl = document.getElementById('mkt-trend-count');
    const legendEl = document.getElementById('mkt-trend-legend');
    if (window._mktTrendChart) { window._mktTrendChart.destroy(); window._mktTrendChart = null; }
    canvas.hidden = true;
    if (countEl) countEl.textContent = 'LOADING';
    if (legendEl) legendEl.textContent = 'Loading retained market prices…';
    try {
      const r = await fetch('/api/market/trend');
      if (generation !== _marketTrendGeneration) return false;
      if (!r.ok) throw new Error((r.status === 401 || r.status === 403 ? 'Access required' : 'Source unavailable') + ' (HTTP ' + r.status + ')');
      const data = await r.json();
      if (generation !== _marketTrendGeneration) return false;
      if (!data || !data.providers || typeof data.providers !== 'object' || Array.isArray(data.providers) || Object.values(data.providers).some(points => !Array.isArray(points))) throw new Error('Invalid market trend response');
      const { labels, datasets } = buildMarketTrendDatasets(data.providers);
      const hasPoints = datasets.some(dataset => dataset.data.some(value => value != null && Number.isFinite(value)));
      const suppliedPoints = Object.values(data.providers).some(points => points.length);
      if (!hasPoints && suppliedPoints) {
        if (countEl) countEl.textContent = 'UNKNOWN';
        if (legendEl) legendEl.textContent = 'Retained market rows have no usable timestamps or numeric prices. Reopen Hash Market to retry.';
        return false;
      }
      if (countEl) countEl.textContent = hasPoints ? datasets.length + ' providers' : 'EMPTY';
      if (legendEl) legendEl.textContent = hasPoints ? 'Source: retained market prices · received ' + new Date().toLocaleTimeString() : 'No retained market prices. Retry on the next module activation.';
      if (!hasPoints) return true;
      if (typeof Chart === 'undefined') throw new Error('Chart renderer unavailable');
      canvas.hidden = false;
      window._mktTrendChart = new Chart(canvas.getContext('2d'), {
        type: 'line', data: { labels, datasets },
        options: { responsive: true, maintainAspectRatio: false, animation: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 180 }, scales: { x: { ticks: { color: cssVar('--text-tertiary'), maxTicksLimit: 8 } }, y: { title: { display: true, text: 'sats/TH/day' }, ticks: { color: cssVar('--text-tertiary') } } }, plugins: { legend: { display: true } } }
      });
      return true;
    } catch (error) {
      if (generation !== _marketTrendGeneration) return false;
      canvas.hidden = true;
      if (countEl) countEl.textContent = 'ERROR';
      if (legendEl) legendEl.textContent = String(error.message || 'Market prices unavailable') + '. Reopen Hash Market to retry.';
      return false;
    }
  }
  // ══════════════════════════════════════════════════════════════════════
  // Rentals — domínio extraído de `40-app-logic.js`
  // ══════════════════════════════════════════════════════════════════════
  // RFC 478 · PR 3 (Issue 517). Movimento MECÂNICO: nenhum nome, id de DOM,
  // contrato de fetch, formato de payload ou ordem de execução mudou — as
  // 1.770 linhas abaixo foram recortadas verbatim.
  //
  // O `MANIFEST` de `scripts/build_app_js.cjs` É a ordem de execução do IIFE,
  // e este fragmento é o último antes de `50-close.js`. Isso é seguro porque a
  // região movida contém SÓ DECLARAÇÕES — zero statements no topo (verificado:
  // nenhum `document.*`/`addEventListener` em nível de módulo aqui; os
  // listeners do painel vivem dentro de `_initRentalsPanel()`, chamada no boot).
  // Portanto nada lê o estado do módulo em TDZ.
  //
  // Pontos de toque de fora do fragmento (todos dentro de funções que rodam
  // depois da avaliação do IIFE):
  //   * `_initRentalsPanel()`  — boot, em `40-app-logic.js`
  //   * `loadRentals()`        — poll do snapshot + ativação do módulo
  //   * `_rentalsLoaded`       — guard de lazy-load
  //   * `_rentalsData`         — payload do render
  //
  // NÃO fazem parte deste domínio: o modal de compra spot da Braiins, o
  // AI Operator e o Auto-Pilot (seguem em `40-app-logic.js`).
  // ══════════════════════════════════════════════════════════════════════

  // ── RENTALS panel (P2) — operator rental performance (MRR + Braiins) ──
  let _rentalsLoaded = false;   // lazy: /api/rentals fetched on first module activation
  let _rentalsData = null;      // last payload (kept so filters re-render without refetch)
  let _rentalsFilter = 'active';
  let _rentalsAutoTabbed = false;  // UX: auto-lands on the first tab that has data
  let _rentalsDetailChart = null;
  let _rentalsRigChart = null;     // mini bar chart of same-rig % history
  let _rentalsDetailGeneration = 0;
  let _rentalsEvidenceGeneration = 0;
  let _rentalsEvidenceContext = null;

  function _setRentalsFilter(name) {
    _rentalsFilter = name;
    const chips = document.querySelectorAll('[data-rentals-filter]');
    chips.forEach(c => c.classList.toggle('active', c.getAttribute('data-rentals-filter') === name));
    // Strip cards mirror the filter state (click-first affordance).
    document.querySelectorAll('.rentals-strip__card').forEach(c =>
      c.classList.toggle('active-strip', c.getAttribute('data-rentals-filter') === name));
  }

  // CFO: portfolio band — consolidated spend/cost/delivery across providers
  // (server-side compute_portfolio_summary; hidden when there's no data).
  function _renderRentalsPortfolio() {
    const wrap = document.getElementById('rentals-portfolio');
    if (!wrap || !_rentalsData) return;
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    const p = _rentalsData.portfolio;
    // Hide the band entirely on an empty account (all-'—' row is noise).
    if (!p || !p.spend || !p.spend.count) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const spend = p.spend || {};
    const income = p.income || {};
    set('rentals-port-total', spend.spent_sats != null ? Number(spend.spent_sats).toLocaleString('en-US') + ' sats' + (spend.price_state === 'partial' ? ' · parcial (BTC)' : '') : '—');
    set('rentals-port-avg-cost', spend.avg_cost_sats_per_thh != null ? Number(spend.avg_cost_sats_per_thh).toFixed(1) + ' st/TH·h' : '—');
    set('rentals-port-avg-delivery', spend.avg_delivery_pct != null ? Number(spend.avg_delivery_pct).toFixed(1) + '%' : '—');
    set('rentals-port-delivered', spend.delivered_thh ? Number(spend.delivered_thh).toLocaleString('en-US') + ' TH·h' : '—');
    // Owner side: what rigs leased OUT earned (sats from renters).
    set('rentals-port-income', income.count && income.spent_sats != null ? Number(income.spent_sats).toLocaleString('en-US') + ' sats' + (income.price_state === 'partial' ? ' · parcial (BTC)' : '') : '—');
    const split = p.split || {};
    const parts = [];
    if (split.mrr) parts.push('MRR ' + split.mrr);
    if (split.braiins) parts.push('Braiins ' + split.braiins);
    set('rentals-port-split', parts.join(' · ') || '—');
  }

  // Mirror of services/rental_performance._hash_to_th — MRR reports hashrate
  // as {hash, type} where the raw hash is in the declared hash..EH unit.
  // Unknown units return null: an honest '—' beats a
  // nonsense astronomical number in the AVG/ADVERTISED cell.
  function _mrToTh(v, unit) {
    if ((typeof v !== 'number' && typeof v !== 'string') || String(v).trim() === '') return null;
    const n = Number(v);
    if (!isFinite(n) || n < 0 || typeof unit !== 'string') return null;
    const factors = { hash: 1e-12, kh: 1e-9, mh: 1e-6, gh: 1e-3, th: 1, ph: 1e3, eh: 1e6 };
    const factor = factors[unit.trim().toLowerCase()];
    const converted = factor == null ? null : n * factor;
    return converted != null && isFinite(converted) ? converted : null;
  }

  /** Keep unrepresentable work unavailable; a measured zero rate remains zero. */
  function _rentalWorkThh(rate, hours) {
    if (!Number.isFinite(rate) || !Number.isFinite(hours) || rate < 0 || hours <= 0) return null;
    const work = rate * hours;
    return Number.isFinite(work) && !(rate > 0 && work === 0) ? work : null;
  }

  /** Do not render numeric overflow or underflow as an infinite or free cost. */
  function _rentalUnitCost(paid, work) {
    if (!Number.isFinite(paid) || !Number.isFinite(work) || paid < 0 || work <= 0) return null;
    const cost = paid / work;
    return Number.isFinite(cost) && !(paid > 0 && cost === 0) ? cost : null;
  }

  /** Return sats only for explicitly BTC-denominated raw provider payments. */
  function _rentalPaymentSats(price) {
    if (!price || typeof price.currency !== 'string' || price.currency.trim().toUpperCase() !== 'BTC') return null;
    if ((typeof price.paid !== 'number' && typeof price.paid !== 'string') || String(price.paid).trim() === '') return null;
    const amount = Number(price.paid);
    const sats = amount * 1e8;
    return isFinite(amount) && amount >= 0 && isFinite(sats) ? sats : null;
  }

  /** Display original currency without inventing an FX conversion; null stays unknown. */
  function _rentalRawPriceStr(price) {
    const sats = _rentalPaymentSats(price);
    if (sats != null) return sats.toFixed(0) + ' sats';
    if (!price || typeof price.currency !== 'string' || !price.currency.trim() ||
        (typeof price.paid !== 'number' && typeof price.paid !== 'string') || String(price.paid).trim() === '') return '—';
    const amount = Number(price.paid);
    return isFinite(amount) && amount >= 0
      ? amount.toLocaleString('pt-BR', { maximumSignificantDigits: 10 }) + ' ' + price.currency.trim().toUpperCase() : '—';
  }

  function _rentalStatus(r) {
    if (!r) return '—';
    if (r.ended) return 'ended';
    const st = (r.rig && r.rig.status) || '';
    return st || (r.end ? 'running' : 'active');
  }

  function _rentalHashrateStr(r) {
    if (!r) return '—';
    const avg = r.hashrate_average_th;
    const adv = r.hashrate_advertised_th;
    if (avg && adv) return fmt.hashrate(avg * 1e12) + ' / ' + fmt.hashrate(adv * 1e12) +
      (r.hashrate_percent != null ? ' (' + Number(r.hashrate_percent).toFixed(1) + '%)' : '');
    if (adv) return fmt.hashrate(adv * 1e12);
    return '—';
  }

  function _rentalPriceStr(r) {
    if (!r) return '—';
    if (Object.prototype.hasOwnProperty.call(r, 'price_currency')) {
      const btc = typeof r.price_currency === 'string' && r.price_currency.trim().toUpperCase() === 'BTC';
      return _rentalRawPriceStr({ paid: r.price_paid_amount != null ? r.price_paid_amount : (btc ? r.price_paid_btc : null), currency: r.price_currency });
    }
    return _rentalRawPriceStr({ paid: r.price_paid_btc, currency: 'BTC' });
  }

  // CFO: rig trust — is this rig blacklisted (manual OR auto-excluded) or a
  // known bad performer? Returns {blacklisted, auto, grade} for the badges.
  function _rentalRigTrust(r) {
    if (!r || !r.rig) return { blacklisted: false, auto: false, grade: null };
    const bl = (_rentalsData && _rentalsData.rig_blacklist) || [];
    const auto = (_rentalsData && _rentalsData.rig_auto_blacklist) || [];
    const rid = r.rig.id != null ? String(r.rig.id) : null;
    return {
      blacklisted: !!(rid && bl.indexOf(rid) !== -1),
      auto: !!(rid && auto.indexOf(rid) !== -1),
      grade: r.rig_trust && r.rig_trust.grade ? r.rig_trust.grade : null,
    };
  }

  // CFO: should this rental card be hidden by the "hide bad rigs" toggle?
  // Hidden when the rig is blacklisted (manual or auto) OR scored grade F.
  function _rentalIsBad(r) {
    const t = _rentalRigTrust(r);
    return t.blacklisted || t.auto || t.grade === 'F';
  }

  // CFO recommendation engine: 'where to rent again' — top rigs by
  // reliability × price vs market, with an avoid counter.
  function _renderRentalsReco() {
    const wrap = document.getElementById('rentals-reco');
    if (!wrap || !_rentalsData) return;
    const rec = _rentalsData.recommendations;
    const hasTop = !!(rec && rec.top && rec.top.length);
    const hasAvoid = !!(rec && rec.avoid && rec.avoid.length);
    if (!hasTop && !hasAvoid) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const meta = document.getElementById('rentals-reco-meta');
    if (meta) {
      meta.textContent = rec.tracked + ' rigs rastreados' +
        (rec.avoid_count ? ' · ' + rec.avoid_count + ' evitar' : '');
    }
    const topEl = document.getElementById('rentals-reco-cards');
    if (topEl) setHtmlIfChanged(topEl, (rec.top || []).map(t => {
      const vMkt = t.vs_market_pct != null
        ? (t.vs_market_pct <= 0 ? '✓ ' : '') + (t.vs_market_pct > 0 ? '+' : '') + Number(t.vs_market_pct).toFixed(0) + '% vs mkt'
        : '';
      const trend = t.trend_pct != null
        ? '<span class="rentals-reco__trend ' + (t.trend_pct >= 0 ? 'is-good' : 'is-bad') + '">' +
          (t.trend_pct >= 0 ? '▲' : '▼') + Math.abs(Number(t.trend_pct)).toFixed(1) + '%</span>' : '';
      const badge = t.grade
        ? '<span class="rentals-trust__badge rentals-trust__badge--' + escapeHtml(String(t.grade)) + '">' + escapeHtml(String(t.grade)) + '</span>' : '';
      const score = t.score != null ? Number(t.score).toFixed(0) : '—';
      const samples = t.samples != null ? t.samples + ' amostras' : '';
      return '<div class="rentals-reco__card rentals-reco__card--clickable" data-rig-id="' + escapeHtml(String(t.rig_id != null ? t.rig_id : '')) + '" data-rig-name="' + escapeHtml(String(t.name || '')) + '" title="clique p/ ver o track record do rig ' + escapeHtml(String(t.rig_id)) + '">' +
        '<div class="rentals-reco__name">' + escapeHtml(String(t.name || t.rig_id)) + badge + '</div>' +
        '<div class="rentals-reco__row"><span>SCORE</span><strong>' + score + '</strong>' +
        '<span>MEDIAN</span><strong>' + (t.median_pct != null ? Number(t.median_pct).toFixed(1) + '%' : '—') + '</strong>' +
        '<span>COST</span><strong>' + (t.avg_cost_sats_per_thh != null ? Number(t.avg_cost_sats_per_thh).toFixed(0) + ' st' : '—') + '</strong></div>' +
        '<div class="rentals-reco__row rentals-reco__row--sub"><span>' + escapeHtml(vMkt || '') + '</span><span>' + samples + '</span>' + trend + '</div>' +
        '</div>';
    }).join(''));
    // Pilot's avoid case — grade-F rigs with a ONE-CLICK accept (blacklist).
    const avoidHead = document.getElementById('rentals-avoid-head');
    if (avoidHead) avoidHead.hidden = !hasAvoid;
    const avoidEl = document.getElementById('rentals-avoid-cards');
    if (avoidEl) setHtmlIfChanged(avoidEl, (rec.avoid || []).map(t => {
      const trend = t.trend_pct != null
        ? '<span class="rentals-reco__trend ' + (t.trend_pct >= 0 ? 'is-good' : 'is-bad') + '">' +
          (t.trend_pct >= 0 ? '▲' : '▼') + Math.abs(Number(t.trend_pct)).toFixed(1) + '%</span>' : '';
      const badge = t.grade
        ? '<span class="rentals-trust__badge rentals-trust__badge--' + escapeHtml(String(t.grade)) + '">' + escapeHtml(String(t.grade)) + '</span>' : '';
      const samples = t.samples != null ? t.samples + ' amostras' : '';
      return '<div class="rentals-reco__card rentals-reco__card--avoid" data-rig-id="' + escapeHtml(String(t.rig_id != null ? t.rig_id : '')) + '" data-rig-name="' + escapeHtml(String(t.name || '')) + '" title="clique p/ ver o track record do rig ' + escapeHtml(String(t.rig_id)) + '">' +
        '<div class="rentals-reco__name">' + escapeHtml(String(t.name || t.rig_id)) + badge + '</div>' +
        '<div class="rentals-reco__row"><span>MEDIAN</span><strong>' + (t.median_pct != null ? Number(t.median_pct).toFixed(1) + '%' : '—') + '</strong>' +
        '<span>WORST</span><strong>' + (t.worst_pct != null ? Number(t.worst_pct).toFixed(1) + '%' : '—') + '</strong>' +
        '<span>COST</span><strong>' + (t.avg_cost_sats_per_thh != null ? Number(t.avg_cost_sats_per_thh).toFixed(0) + ' st' : '—') + '</strong></div>' +
        '<div class="rentals-reco__row rentals-reco__row--sub"><span>' + samples + '</span>' + trend + '</div>' +
        '<button type="button" class="btn btn--mini btn--danger rentals-reco__blacklist" data-rig-id="' + escapeHtml(String(t.rig_id != null ? t.rig_id : '')) + '" title="aceitar a sugestão do piloto: nunca alugar este rig de novo">' + _ic('ban', 12, true) + 'BLACKLISTAR</button>' +
        '</div>';
    }).join(''));
  }

  // CFO: accepted recommendations — rigs que o piloto sugeriu blacklistar e
  // o operador ACEITOU (manual = blacklist, auto = exclusão automática).
  // Mostra o caso do piloto no momento (entrega antes) e o RESULTADO da
  // entrega DEPOIS da decisão: evitado / melhorou / piorou / estável.
  function _renderRentalsAccepted() {
    const wrap = document.getElementById('rentals-accepted');
    if (!wrap || !_rentalsData) return;
    const recos = (_rentalsData.accepted_recos || {}).accepted || [];
    if (!recos.length) { wrap.hidden = true; wrap.innerHTML = ''; return; }
    wrap.hidden = false;
    const meta = document.getElementById('rentals-accepted-meta');
    if (meta) {
      const total = (_rentalsData.accepted_recos || {}).count || recos.length;
      const avoided = recos.filter(r => r.verdict === 'avoided').length;
      meta.textContent = total + ' aceita' + (total === 1 ? '' : 's') + (avoided ? ' · ' + avoided + ' evitada' + (avoided === 1 ? '' : 's') : '');
    }
    const list = document.getElementById('rentals-accepted-list');
    list.innerHTML = recos.map(r => {
      const src = r.source === 'auto'
        ? '<span class="rentals-accepted__src is-auto" title="exclusão automática (sub-entrega)">AUTO</span>'
        : '<span class="rentals-accepted__src is-manual" title="blacklist manual — você aceitou a sugestão do piloto">MANUAL</span>';
      // Honest framing: a manual blacklist of a rig the pilot NEVER flagged
      // (grade ≠ F) renders 'não sugerido' instead of implying it was a
      // pilot recommendation.
      const ns = r.pilot_flagged === false
        ? '<span class="rentals-accepted__src is-ns" title="blacklist manual de um rig que o piloto não havia sinalizado">NÃO SUGERIDO</span>' : '';
      const grade = r.grade
        ? '<span class="rentals-trust__badge rentals-trust__badge--' + escapeHtml(String(r.grade)) + '">' + escapeHtml(String(r.grade)) + '</span>' : '';
      const verdictMap = {
        revoked: ['REVOGADA', 'is-warn', 'decisão revogada — rig restaurado da blacklist'],
        avoided: ['EVITADO', 'is-good', 'sem novos aluguéis após a decisão'],
        improved: ['MELHOROU', 'is-good', 'entrega subiu após a decisão'],
        worse: ['PIOROU', 'is-bad', 'entrega caiu após a decisão'],
        same: ['ESTÁVEL', 'is-mid', 'entrega sem mudança relevante'],
        no_before: ['SEM DADOS', 'is-mid', 'sem referência de entrega anterior'],
      };
      const v = verdictMap[r.verdict] || ['—', 'is-mid', ''];
      const before = r.delivery_pct != null ? Number(r.delivery_pct).toFixed(1) + '%' : '—';
      const after = r.delivery_after_pct != null ? Number(r.delivery_after_pct).toFixed(1) + '%' : '—';
      const when = r.ts ? new Date(Number(r.ts) * 1000).toLocaleDateString('pt-BR') : '—';
      return '<div class="rentals-accepted__card" data-rig-id="' + escapeHtml(String(r.rig_id != null ? r.rig_id : '')) + '" data-rig-name="' + escapeHtml(String(r.name || '')) + '" title="clique p/ ver o track record do rig ' + escapeHtml(String(r.rig_id)) + '">' +
        '<div class="rentals-accepted__name">' + escapeHtml(String(r.name || r.rig_id)) + grade + src + ns + '</div>' +
        '<div class="rentals-accepted__row"><span>ACEITO</span><strong>' + escapeHtml(when) + '</strong>' +
        '<span>ENTREGA</span><strong>' + before + ' → ' + after + '</strong></div>' +
        '<div class="rentals-accepted__row rentals-accepted__row--sub">' +
        '<span class="rentals-accepted__verdict ' + v[1] + '" title="' + escapeHtml(String(v[2] || '')) + '">' + escapeHtml(String(v[0] || '')) + '</span>' +
        (r.samples != null ? '<span>' + escapeHtml(String(r.samples)) + ' amostras</span>' : '') + '</div></div>';
    }).join('');
  }

  // Auto-exclusion history (WHEN + CAUSE): rigs the pilot auto-excluded,
  // with the delivery snapshot at exclusion + the rule that fired. Same
  // card pattern as accepted-recos (click → rig track record).
  function _renderRentalsAutoExclusions() {
    const wrap = document.getElementById('rentals-autoex');
    if (!wrap || !_rentalsData) return;
    const list = document.getElementById('rentals-autoex-list');
    const meta = document.getElementById('rentals-autoex-meta');
    const ex = (_rentalsData.auto_exclusions || {}).exclusions || [];
    if (!list) return;
    if (!ex.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    if (meta) meta.textContent = ex.length + ' rig' + (ex.length === 1 ? '' : 's') + ' auto-excluído' + (ex.length === 1 ? '' : 's');
    list.innerHTML = ex.map(function (x) {
      const grade = x.grade
        ? '<span class="rentals-trust__badge rentals-trust__badge--' + escapeHtml(String(x.grade)) + '">' + escapeHtml(String(x.grade)) + '</span>' : '';
      const when = x.ts ? new Date(Number(x.ts) * 1000).toLocaleDateString('pt-BR') : '—';
      const delivery = x.delivery_pct != null ? Number(x.delivery_pct).toFixed(1) + '%' : '—';
      const samples = x.samples != null ? escapeHtml(String(x.samples)) + ' amostras' : '—';
      const rule = (x.grade_floor || 'F') + ' · mín ' + (x.min_samples != null ? escapeHtml(String(x.min_samples)) : '2');
      return '<div class="rentals-autoex__card" data-rig-id="' + escapeHtml(String(x.rig_id != null ? x.rig_id : '')) + '" data-rig-name="' + escapeHtml(String(x.name || '')) + '" title="clique p/ ver o track record do rig ' + escapeHtml(String(x.rig_id)) + '">' +
        '<div class="rentals-autoex__name">' + escapeHtml(String(x.name || x.rig_id)) + grade + '</div>' +
        '<div class="rentals-autoex__row"><span>QUANDO</span><strong>' + escapeHtml(when) + '</strong>' +
        '<span>ENTREGA</span><strong>' + escapeHtml(delivery) + '</strong></div>' +
        '<div class="rentals-autoex__row rentals-autoex__row--sub">' +
        '<span title="amostras na exclusão">' + samples + '</span>' +
        '<span class="rentals-autoex__rule" title="régua vigente — floor de grade + mín de amostras">régua ' + escapeHtml(rule) + '</span>' +
        '</div>' +
        '<div class="rentals-autoex__cause" title="causa da exclusão">' + escapeHtml(String(x.cause || 'sub-entrega')) + '</div>' +
        '</div>';
    }).join('');
  }

  // Market timing: cheapest live price vs 30-day average (persisted market
  // history) — 'renting expensive right now?'. Mini Chart.js line.
  let _rentalsTimingChart = null;
  function _renderRentalsMarketTiming() {
    const wrap = document.getElementById('rentals-timing');
    if (!wrap || !_rentalsData) return;
    // Click-first: the whole timing block links to the Hash Market module so
    // the operator can compare the real live prices behind the summary.
    if (!wrap.getAttribute('data-timing-click')) {
      wrap.setAttribute('data-timing-click', '1');
      wrap.addEventListener('click', () => { activateModule('market'); });
    }
    const trend = _rentalsData.market_trend;
    if (!trend || !trend.points || trend.points.length < 2) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const s = trend.summary || {};
    const sumEl = document.getElementById('rentals-timing-summary');
    if (sumEl) {
      // Honest label: 'hoje' only when the newest recorded point IS today;
      // a box where polling stopped shows 'último registro dd' instead.
      const newestDay = trend.points[trend.points.length - 1].day;
      const isToday = newestDay === new Date().toISOString().slice(0, 10);
      const when = isToday ? 'hoje' : 'último ' + newestDay;
      const dir = s.vs_avg_pct == null ? '' : (s.vs_avg_pct >= 0 ? ' · ' + when + ' ' + s.vs_avg_pct.toFixed(0) + '% ACIMA da média 30d (caro)' : ' · ' + when + ' ' + Math.abs(s.vs_avg_pct).toFixed(0) + '% ABAIXO da média 30d (barato)');
      sumEl.textContent = when + ' ' + Number(s.current_sats_per_thh).toFixed(0) + ' · média 30d ' + Number(s.avg_sats_per_thh).toFixed(0) + ' st/TH·h' + dir;
    }
    if (_rentalsTimingChart) { _rentalsTimingChart.destroy(); _rentalsTimingChart = null; }
    if (typeof Chart === 'undefined') return;
    const canvas = document.getElementById('rentals-timing-chart');
    if (!canvas) return;
    _rentalsTimingChart = new Chart(canvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: trend.points.map(p => p.day.slice(5)),
        datasets: [{
          label: 'cheapest sats/TH·h',
          data: trend.points.map(p => p.sats_per_thh),
          borderColor: 'rgb(255,215,0)', backgroundColor: 'rgba(255,215,0,0.08)',
          tension: 0.3, pointRadius: 0, fill: true,
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: cssVar('--text-tertiary'), font: { size: 8 }, maxTicksLimit: 8 }, grid: { display: false } },
          y: { ticks: { color: cssVar('--text-tertiary'), font: { size: 8 } }, grid: { color: 'rgba(94,89,82,0.12)' } }
        }
      }
    });
  }

  // CFO: difficulty-adjustment forecast — next retarget from the LOCAL block
  // cadence (snapshots table), 'difficulty +X% em ~N h' verdict for timing
  // rental durations around the adjustment. Rendered inside MARKET TIMING.
  function _renderRentalsForecast() {
    const el = document.getElementById('rentals-timing-forecast');
    if (!el || !_rentalsData) return;
    const f = _rentalsData.difficulty_forecast;
    if (!f || !f.available) { el.hidden = true; return; }
    el.hidden = false;
    const cls = f.direction === 'up' ? 'is-up' : (f.direction === 'down' ? 'is-down' : 'is-flat');
    const arrow = f.direction === 'up' ? '▲' : (f.direction === 'down' ? '▼' : '◆');
    const chg = (f.projected_change_pct >= 0 ? '+' : '') + Number(f.projected_change_pct).toFixed(0) + '%';
    el.className = 'rentals-timing__forecast ' + cls;
    el.innerHTML = '<span class="rentals-timing__fc-icon">' + arrow + '</span>' +
      '<span class="rentals-timing__fc-body"><b>ESTIMATIVA DO RETARGET ATUAL</b> · ' +
      escapeHtml(chg) + ' em ~' + Number(f.hours_to_adjustment).toFixed(0) + 'h ' +
      '(blocos a cada ' + Number(f.avg_block_time_s).toFixed(0) + 's)' +
      '<div class="rentals-timing__fc-verdict">' + escapeHtml(String(f.verdict || '')) +
      ' · Fonte: snapshots locais; janela: até 100 amostras; unidades: % e horas; premissa: cadência recente constante. Não é previsão garantida.</div></span>';
  }

  // Risk alerts fired on this panel load (worst-rig top-N + concentration) —
  // transient banner with severity coloring; dismissible.
  function _renderRentalsRiskBanner() {
    const wrap = document.getElementById('rentals-riskbanner');
    if (!wrap || !_rentalsData) return;
    const alerts = _rentalsData.risk_alerts_fired || [];
    if (!alerts.length) { wrap.hidden = true; wrap.innerHTML = ''; return; }
    wrap.hidden = false;
    wrap.innerHTML = alerts.map(a => {
      const sev = (a.severity || 'WARN') === 'CRIT' ? 'is-crit' : 'is-warn';
      const icon = _ic('alert', 12, true);
      return '<div class="rentals-riskbanner__item ' + sev + '">' + icon + ' ' +
        escapeHtml(String(a.message || '')) + '</div>';
    }).join('');
  }

  // CFO: market-signal banner — 'compras caras detectadas' (overpay) + 'janela
  // de arbitragem aberta'. Data comes DRY-RUN from /api/rentals.market_signals
  // (the webhook dedup is never consumed by the banner). Overpay item jumps to
  // the history tab; arbitrage item opens the Braiins buy flow.
  function _renderRentalsSignals() {
    const wrap = document.getElementById('rentals-signals');
    if (!wrap || !_rentalsData) return;
    const sig = _rentalsData.market_signals || {};
    const overpay = sig.overpay || [];
    const arb = sig.arbitrage || [];
    if (!overpay.length && !arb.length) { wrap.hidden = true; wrap.innerHTML = ''; return; }
    wrap.hidden = false;
    const items = [];
    if (overpay.length) {
      const crit = overpay.some(a => (a.severity || '') === 'CRIT');
      const total = overpay.length;
      const worst = overpay.reduce((m, a) => Math.max(m, Number(a.overpay_pct) || 0), 0);
      items.push('<div class="rentals-signals__item is-overpay' + (crit ? ' is-crit' : '') + '" data-signal="overpay" title="ver histórico — compras caras">' +
        '<span class="rentals-signals__icon">' + _ic('alert', 12) + '</span>' +
        '<span class="rentals-signals__msg"><strong>' + total + ' compra(s) cara(s) detectada(s)</strong> — até ' + Math.round(worst) + '% acima do mercado na compra' +
        (overpay.length <= 3 ? ' · ' + overpay.map(a => '#' + escapeHtml(String(a.rental_id || '?')) + ' +' + Math.round(Number(a.overpay_pct) || 0) + '%').join(' · ') : '') + '</span>' +
        '<span class="rentals-signals__cta">VER HISTÓRICO →</span></div>');
    }
    if (arb.length) {
      const a = arb[0];
      // 'comprar agora' prefills the Braiins spot modal with the CURRENT
      // market price from the signal (dry-run, never the stale bid price).
      const mkt = Number(a.market_price_sats_per_thh) || 0;
      // Prefill TH = the tenant's TYPICAL order size (median of past rentals,
      // from the signal) — falls back to 1000 TH ≈ 1 PH/s on the frontend.
      const sugTh = Number(a.suggested_th) > 0 ? Number(a.suggested_th) : 0;
      const buyCta = mkt > 0
        ? '<button type="button" class="rentals-signals__buy" data-signal="arb-buy" data-price="' + mkt + '" data-th="' + sugTh + '" title="abrir compra Braiins com o preço atual pré-preenchido">' + _ic('zap', 12, true) + 'COMPRAR AGORA</button>'
        : '<span class="rentals-signals__cta">COMPRAR →</span>';
      items.push('<div class="rentals-signals__item is-arb" data-signal="arb" title="abrir compra Braiins — janela aberta">' +
        '<span class="rentals-signals__icon">' + _ic('trophy', 12) + '</span>' +
        '<span class="rentals-signals__msg"><strong>JANELA DE ARBITRAGEM ABERTA</strong> — ' +
        escapeHtml(String(a.message || '')) + '</span>' + buyCta + '</div>');
    }
    wrap.innerHTML = items.join('');
    wrap.querySelectorAll('[data-signal]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        const kind = el.getAttribute('data-signal');
        if (kind === 'overpay') {
          _setRentalsFilter('history');
          document.getElementById('rentals-list')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } else if (kind === 'arb-buy') {
          // Prefill the modal with the signal's market price + the tenant's
          // TYPICAL order size (TH), so the user only confirms (budget
          // derived from both).
          openBraiinsBuyModal({
            price_sats_per_thh: parseFloat(el.getAttribute('data-price')) || 0,
            th: parseFloat(el.getAttribute('data-th')) || 0,
          });
        } else {
          openBraiinsBuyModal();
        }
      });
    });
  }

  // CFO: consolidated portfolio P/L (Issue #21-A) — PRÓPRIO self-mining EV
  // + RENTALS P/L + NET 30d. Hidden until any leg has data.
  function _renderPortfolioConsolidated() {
    const wrap = document.getElementById('portfolio-consolidated');
    if (!wrap) return;
    const gp = (_rentalsData && _rentalsData.global_portfolio) || {};
    const own = gp.own || {};
    const rent = gp.rentals || {};
    const comb = gp.combined || {};
    const hasOwn = own.hashrate_hs > 0;
    const hasRent = rent.pl_30d_sats != null || rent.pl_all_sats != null;
    if (!hasOwn && !hasRent) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const set = function (id, v) {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    };
    const fmtSats = function (v, sign) {
      if (v === null || v === undefined) return '—';
      const n = Number(v);
      if (sign && n > 0) return '+' + n.toLocaleString('en-US') + ' sats';
      return n.toLocaleString('en-US') + ' sats';
    };
    set('portfolio-own-daily',
      own.daily_revenue_sats != null ? fmtSats(own.daily_revenue_sats) + '/dia' : '—');
    set('portfolio-own-month',
      own.month_revenue_sats != null ? fmtSats(own.month_revenue_sats) : '—');
    set('portfolio-rentals-30d', fmtSats(rent.pl_30d_sats, true));
    set('portfolio-rentals-all', fmtSats(rent.pl_all_sats, true));
    set('portfolio-net-30d',
      comb.pl_30d_sats != null ? fmtSats(comb.pl_30d_sats, true) : '—');
    const meta = document.getElementById('portfolio-consolidated-meta');
    if (meta) {
      const src = own.source === 'fleet' ? 'frota física'
        : own.source === 'worker' ? 'worker do pool' : '—';
      const hr = own.hashrate_th != null ? own.hashrate_th + ' TH/s' : 'sem hashrate';
      meta.textContent = own.hashrate_hs > 0
        ? ('ESTIMATE · ' + hr + ' (' + src + ')' + (own.estimate ? ' · EV' : ''))
        : 'ESTIMATE · sem hashrate próprio registrado';
    }
  }

  // CFO: portfolio time series — spent bars + estimated P/L (period and
  // cumulative) from the LOCAL rental_history. Bucket toggle week/month
  // re-fetches server-side data (the API ships the week bucket by default).
  let _rentalsSeriesChart = null;
  let _rentalsSeriesBucket = 'week';

  // Issue #146 (21-C): pure series-datasets builder (mirrored in the JS core
  // tests) — safe Number guards (NaN → null so the chart shows honest gaps),
  // own-EV + consolidated-total series included only when the backend sent
  // them (backward compatible with the pre-21-C payload).
  function buildPortfolioSeriesDatasets(points) {
    const rows = points || [];
    // null/undefined must stay null (Chart.js gap) — Number(null) is 0 and
    // would fabricate a flat 'no loss' bar on a cold box (honest telemetry).
    const num = function (v) {
      if (v === null || v === undefined) return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const hasOwnEv = rows.some(function (p) { return num(p.own_ev_sats) != null; });
    return {
      labels: rows.map(function (p) { return String(p.label || '').replace(/^\d{4}-/, ''); }),
      spent: rows.map(function (p) { return num(p.spent_sats); }),
      pl: rows.map(function (p) { return num(p.pl_sats); }),
      cum: rows.map(function (p) { return num(p.cum_pl_sats); }),
      ownEv: rows.map(function (p) { return hasOwnEv ? num(p.own_ev_sats) : null; }),
      totalCum: rows.map(function (p) { return hasOwnEv ? num(p.cum_total_sats) : null; }),
      hasOwnEv: hasOwnEv
    };
  }

  function _renderRentalsSeries() {
    const wrap = document.getElementById('rentals-series');
    if (!wrap || !_rentalsData) return;
    const series = _rentalsData.portfolio_series;
    if (!series || !series.points || series.points.length < 1) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const meta = document.getElementById('rentals-series-meta');
    if (meta) {
      const t = series.totals || {};
      const plTxt = t.pl_sats != null
        ? (t.pl_sats >= 0 ? '+' : '') + Number(t.pl_sats).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' sats'
        : '—';
      let m = (series.estimate ? 'P/L estimado · rede atual · ' : '') +
        (t.rentals != null ? t.rentals + ' aluguéis · ' : '') +
        (t.spent_sats != null ? Number(t.spent_sats).toLocaleString('en-US') + ' sats gastos · ' : '') +
        'P/L total ' + plTxt;
      if (t.price_state === 'partial') m += ' · gastos parciais (BTC)';
      if (t.price_state === 'unavailable') m += ' · gastos em BTC indisponíveis';
      // Issue #146: when the self-mining EV entered the account, surface the
      // consolidated total + the honest ESTIMATE note (EV, not realized).
      if (t.own_ev_sats != null) {
        const ownTxt = (t.own_ev_sats >= 0 ? '+' : '') +
          Number(t.own_ev_sats).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' sats';
        m += ' · PRÓPRIO EV ' + ownTxt + ' (ESTIMATE)';
        if (t.total_pl_sats != null) {
          const totTxt = (t.total_pl_sats >= 0 ? '+' : '') +
            Number(t.total_pl_sats).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' sats';
          m += ' · TOTAL ' + totTxt;
        }
      }
      meta.textContent = m;
    }
    if (_rentalsSeriesChart) { _rentalsSeriesChart.destroy(); _rentalsSeriesChart = null; }
    if (typeof Chart === 'undefined' || series.points.length < 1) return;
    const canvas = document.getElementById('rentals-series-chart');
    if (!canvas) return;
    const d = buildPortfolioSeriesDatasets(series.points);
    const datasets = [
      { type: 'bar', label: 'gasto (sats)', data: d.spent,
        backgroundColor: 'rgba(94,89,82,0.55)', borderRadius: 2, yAxisID: 'y' },
      { type: 'bar', label: 'P/L período (sats)', data: d.pl,
        backgroundColor: d.pl.map(v => v == null ? 'rgba(94,89,82,0.15)' : (v >= 0 ? 'rgba(0,200,83,0.55)' : 'rgba(255,23,68,0.55)')),
        borderRadius: 2, yAxisID: 'y' },
      { type: 'line', label: 'P/L acumulado (sats)', data: d.cum,
        borderColor: 'rgb(255,215,0)', backgroundColor: 'transparent',
        tension: 0.3, pointRadius: 2, borderWidth: 2, spanGaps: false, yAxisID: 'y' },
    ];
    if (d.hasOwnEv) {
      // Issue #146 (21-C): self-mining EV per bucket (constant daily
      // estimate × days) + the CONSOLIDATED cumulative (rentals P/L + own EV).
      datasets.push({ type: 'bar', label: 'PRÓPRIO EV (sats)', data: d.ownEv,
        backgroundColor: 'rgba(6,214,240,0.35)', borderColor: 'rgb(6,214,240)',
        borderWidth: 1, borderRadius: 2, yAxisID: 'y' });
      datasets.push({ type: 'line', label: 'TOTAL acumulado (sats)', data: d.totalCum,
        borderColor: 'rgb(6,214,240)', backgroundColor: 'transparent',
        tension: 0.3, pointRadius: 2, borderWidth: 2, borderDash: [5, 3], spanGaps: false, yAxisID: 'y' });
    }
    // null P/L (cold box / no computable yield) → gaps, never a flat 0 bar.
    _rentalsSeriesChart = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: { labels: d.labels, datasets: datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false } },
        // Click-first: a bar = the exact list of rentals behind that week /
        // month (drill-down via /api/rentals/series/rentals, local table).
        onClick: (evt, elements) => {
          if (!elements || !elements.length) return;
          const idx = elements[0].index;
          const pt = series.points[idx];
          if (pt) openRentalsBucketDrill(pt.label, series.bucket || _rentalsSeriesBucket);
        },
        scales: {
          x: { ticks: { color: cssVar('--text-tertiary'), font: { size: 9 }, maxTicksLimit: 12 }, grid: { display: false } },
          y: { ticks: { color: cssVar('--text-tertiary'), font: { size: 9 } }, grid: { color: 'rgba(94,89,82,0.12)' } }
        }
      }
    });
  }

  // ── Series drill-down modal: rentals that make up a bar/week ───────────
  let _rentalsDrillBucket = 'week';

  async function openRentalsBucketDrill(label, bucket) {
    const modal = document.getElementById('rentals-drill-modal');
    if (!modal) return;
    _rentalsDrillBucket = bucket || _rentalsDrillBucket;
    modal.classList.add('active');
    const title = document.getElementById('rentals-drill-title');
    if (title) title.textContent = label + ' · rentals deste período';
    const body = document.getElementById('rentals-drill-body');
    if (body) body.innerHTML = '<div class="rentals-detail__loading">carregando…</div>';
    try {
      const r = await authFetch('/api/rentals/series/rentals?bucket=' + encodeURIComponent(_rentalsDrillBucket) + '&label=' + encodeURIComponent(label));
      if (!r.ok) {
        if (body) body.innerHTML = '<div class="rentals-detail__loading">sem dados deste período</div>';
        return;
      }
      const d = await r.json();
      const rows = d.rentals || [];
      if (!rows.length) {
        if (body) body.innerHTML = '<div class="rentals-detail__loading">nenhum aluguel neste período</div>';
        return;
      }
      const list = rows.map(x => {
        const plTxt = x.pl_sats != null
          ? (x.pl_sats >= 0 ? '+' : '') + Number(x.pl_sats).toLocaleString('en-US') + ' sats'
          : '—';
        const spentTxt = x.spent_sats != null ? Number(x.spent_sats).toLocaleString('en-US') + ' sats' : '—';
        const ext = x.rental_id && x.provider !== 'braiins'
          ? '<a class="rentals-item__ext" href="' + escapeHtml(_mrrRentalUrl(x.rental_id)) + '" target="_blank" rel="noopener" title="abrir no MRR">↗</a>'
          : '';
        return '<div class="rentals-drill__row" data-rental-id="' + escapeHtml(String(x.rental_id || '')) + '" data-provider="' + escapeHtml(x.provider || 'mrr') + '">' +
          '<span class="rentals-drill__name">#' + escapeHtml(String(x.rental_id || '—')) + ' · ' + escapeHtml(String(x.rig_name || '')) + ext + '</span>' +
          '<span class="rentals-drill__spent">' + escapeHtml(spentTxt) + '</span>' +
          '<strong class="' + (x.pl_sats != null && x.pl_sats < 0 ? 'is-bad' : 'is-good') + '">' + escapeHtml(plTxt) + '</strong>' +
          '</div>';
      }).join('');
      if (body) body.innerHTML = '<div class="rentals-drill__count">' + rows.length + ' aluguéis</div>' + list;
    } catch (e) {
      if (body) body.innerHTML = '<div class="rentals-detail__loading">erro ao carregar</div>';
    }
  }

  async function setRentalsSeriesBucket(bucket) {
    if (bucket === _rentalsSeriesBucket) return;
    _rentalsSeriesBucket = bucket;
    document.querySelectorAll('[data-series-bucket]').forEach(b =>
      b.classList.toggle('active', b.getAttribute('data-series-bucket') === bucket));
    try {
      const r = await authFetch('/api/rentals/series?bucket=' + bucket);
      if (!r.ok) return;
      const data = await r.json();
      if (data && data.points !== undefined) {
        _rentalsData.portfolio_series = data;
        _renderRentalsSeries();
      }
    } catch (e) { /* fail-closed: keep current bucket */ }
  }

  // ── Click-first analytics renderers (rankings / heatmap / expiring) ──
  // Every cell is a drill-down target: provider ranking → filter tab,
  // rig heatmap cell → rig track record, expiring row → rental detail.

  function _renderRentalsRankings() {
    const wrap = document.getElementById('rentals-rank');
    if (!wrap || !_rentalsData) return;
    const rows = _rentalsData.provider_rankings || [];
    if (!rows.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const grid = document.getElementById('rentals-rank-grid');
    if (!grid) return;
    grid.innerHTML = rows.map(r => {
      const dlv = r.avg_delivery_pct != null ? Number(r.avg_delivery_pct).toFixed(1) + '%' : '—';
      const pl = r.avg_pl_pct != null
        ? (r.avg_pl_pct >= 0 ? '+' : '') + Number(r.avg_pl_pct).toFixed(1) + '%' : '—';
      const cost = r.avg_cost_sats_per_thh != null
        ? Number(r.avg_cost_sats_per_thh).toFixed(1) + ' st/TH·h' : '—';
      const tab = r.provider === 'braiins' ? 'contracts' : 'history';
      return '<div class="rentals-rank__cell" data-rentals-filter="' + escapeHtml(tab) + '" title="clique p/ ver os ' + escapeHtml(String(r.label)) + '">' +
        '<div class="rentals-rank__name">' + escapeHtml(String(r.label)) + ' <span class="rentals-rank__n">' + escapeHtml(String(r.rentals)) + '</span></div>' +
        '<div class="rentals-rank__row"><span>DELIVERY</span><strong>' + escapeHtml(dlv) + '</strong></div>' +
        '<div class="rentals-rank__row"><span>P/L</span><strong class="' + (r.avg_pl_pct != null && r.avg_pl_pct < 0 ? 'is-bad' : 'is-good') + '">' + escapeHtml(pl) + '</strong></div>' +
        '<div class="rentals-rank__row"><span>COST</span><strong>' + escapeHtml(cost) + '</strong></div>' +
        '</div>';
    }).join('');
  }

  function _renderRentalsHeatmap() {
    const wrap = document.getElementById('rentals-heatmap');
    if (!wrap || !_rentalsData) return;
    const cells = _rentalsData.rig_heatmap || [];
    if (!cells.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const grid = document.getElementById('rentals-heatmap-grid');
    if (!grid) return;
    grid.innerHTML = cells.map(c => {
      // Color scale: green ≥95% delivery, amber 90-95%, red <90%.
      const pct = c.avg_delivery_pct;
      const cls = pct == null ? 'is-unknown' : (pct >= 95 ? 'is-good' : (pct >= 90 ? 'is-mid' : 'is-bad'));
      const cost = c.avg_cost_sats_per_thh != null
        ? Number(c.avg_cost_sats_per_thh).toFixed(0) + ' st/TH·h' : '—';
      return '<div class="rentals-heatmap__cell ' + cls + '" data-rig-name="' + escapeHtml(c.rig) + '" title="' + escapeHtml(c.rig) + ' · ' + escapeHtml(String(c.samples)) + ' amostras · clique p/ ver o track record">' +
        '<div class="rentals-heatmap__name">' + escapeHtml(c.rig) + '</div>' +
        '<div class="rentals-heatmap__row"><span>DELIVERY</span><strong>' + (pct != null ? pct.toFixed(1) + '%' : '—') + '</strong></div>' +
        '<div class="rentals-heatmap__row"><span>COST</span><strong>' + escapeHtml(cost) + '</strong></div>' +
        '<div class="rentals-heatmap__sub">' + escapeHtml(String(c.samples)) + ' amostras</div>' +
        '</div>';
    }).join('');
  }

  function _renderRentalsExpiring() {
    const wrap = document.getElementById('rentals-expiring');
    if (!wrap || !_rentalsData) return;
    const rows = _rentalsData.expiring || [];
    if (!rows.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const meta = document.getElementById('rentals-expiring-meta');
    if (meta) meta.textContent = rows.length + ' rentals terminando';
    const list = document.getElementById('rentals-expiring-list');
    if (!list) return;
    list.innerHTML = rows.map(r => {
      const rid = r && r.id != null ? r.id : '';
      const name = (r && r.rig && r.rig.name) || '—';
      const left = r.ends_in_hours != null
        ? (r.ends_in_hours < 1 ? Math.round(r.ends_in_hours * 60) + 'min' : Number(r.ends_in_hours).toFixed(1) + 'h')
        : '—';
      return '<button class="rentals-expiring__row" data-rental-id="' + escapeHtml(String(rid)) + '" title="abrir rental #' + escapeHtml(String(rid)) + '">' +
        '<span class="rentals-expiring__name">#' + escapeHtml(String(rid)) + ' · ' + escapeHtml(name) + '</span>' +
        '<span class="rentals-expiring__time">' + escapeHtml(left) + '</span>' +
        '</button>';
    }).join('');
  }

  // ── Worst-rig leaderboard (CFO risk view) ──────────────────────────────
  // The counterpart to RECOMENDADOS: rigs that BURNED the operator — ranked
  // by EWMA delivery (recent rentals weigh more), failure rate, volatility
  // and a composite danger score. Rows click through to the rig track record.
  function _renderRentalsWorst() {
    const wrap = document.getElementById('rentals-worst');
    if (!wrap || !_rentalsData) return;
    const d = _rentalsData.worst_rigs || {};
    const rows = d.worst || [];
    if (!rows.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const meta = document.getElementById('rentals-worst-meta');
    if (meta) {
      // Honest label: the local ledger mixes renter spend with owner income
      // (same convention as the heatmap) — said out loud, not hidden.
      meta.textContent = d.count + ' rigs com ≥' + (d.min_samples || 2) + ' amostras · EWMA · fail rate · volatilidade · gasto renter (local ledger)';
    }
    const list = document.getElementById('rentals-worst-list');
    if (!list) return;
    list.innerHTML = rows.map((r, i) => {
      // Color coding on the EWMA delivery: green ≥95%, amber 90-95%, red <90%.
      const ewma = r.ewma_delivery_pct;
      const dlvCls = ewma == null ? 'is-unknown' : (ewma >= 95 ? 'is-good' : (ewma >= 90 ? 'is-mid' : 'is-bad'));
      const danger = Number(r.danger_score || 0);
      const dangerCls = danger >= 70 ? 'is-critical' : (danger >= 45 ? 'is-warn' : 'is-mild');
      const pl = r.pl_sats_per_thh != null
        ? (r.pl_sats_per_thh >= 0 ? '+' : '') + Number(r.pl_sats_per_thh).toFixed(1) + ' st/TH·h'
        : '—';
      const trend = r.trend_pct != null
        ? '<span class="rentals-reco__trend ' + (r.trend_pct >= 0 ? 'is-good' : 'is-bad') + '">' +
          (r.trend_pct >= 0 ? '▲' : '▼') + Math.abs(Number(r.trend_pct)).toFixed(1) + '%</span>' : '';
      const blBadge = r.blacklisted
        ? '<span class="rentals-worst__badge rentals-worst__badge--bl" title="blacklist manual">BL</span>' : '';
      const autoBadge = r.auto_blacklisted
        ? '<span class="rentals-worst__badge rentals-worst__badge--auto" title="auto-excluído (grade F)">AUTO</span>' : '';
      // Same trust grade as the rig track record modal — one consistent story
      // between the leaderboard and the detail (never two scoring systems).
      const gradeBadge = r.grade
        ? '<span class="rentals-trust__badge rentals-trust__badge--' + escapeHtml(String(r.grade)) + '" title="trust grade (modal do rig)">' + escapeHtml(String(r.grade)) + '</span>' : '';
      return '<button class="rentals-worst__row" data-rig-id="' + escapeHtml(String(r.rig_id != null ? r.rig_id : '')) + '" data-rig-name="' + escapeHtml(String(r.name || '')) + '" title="clique p/ ver o track record do rig ' + escapeHtml(String(r.rig_id)) + '">' +
        '<span class="rentals-worst__rank">#' + (i + 1) + '</span>' +
        '<span class="rentals-worst__name">' + escapeHtml(String(r.name || r.rig_id)) + gradeBadge + blBadge + autoBadge + '</span>' +
        '<span class="rentals-worst__cell"><i>EWMA</i><b class="' + dlvCls + '">' + (ewma != null ? Number(ewma).toFixed(1) + '%' : '—') + '</b></span>' +
        '<span class="rentals-worst__cell"><i>Pior</i><b>' + (r.worst_pct != null ? Number(r.worst_pct).toFixed(0) + '%' : '—') + '</b></span>' +
        '<span class="rentals-worst__cell"><i>Fail</i><b>' + (r.fail_rate_pct != null ? Number(r.fail_rate_pct).toFixed(0) + '%' : '—') + '</b></span>' +
        '<span class="rentals-worst__cell"><i>Vol</i><b>' + (r.volatility_pct != null ? Number(r.volatility_pct).toFixed(1) + 'σ' : '—') + '</b></span>' +
        '<span class="rentals-worst__cell"><i>P/L TH·h</i><b class="' + (r.pl_sats_per_thh != null && r.pl_sats_per_thh < 0 ? 'is-bad' : 'is-good') + '">' + escapeHtml(pl) + '</b></span>' +
        '<span class="rentals-worst__cell"><i>P/L ' + escapeHtml(String(r.samples)) + 'x</i>' + trend + '</span>' +
        '<span class="rentals-worst__danger ' + dangerCls + '">' + Number(danger).toFixed(0) + '</span>' +
        '</button>';
    }).join('');
  }

  // ── Exposure allocation (Issue #21-B) ───────────────────────────────────
  // PRÓPRIO vs MRR vs BRAIINS — share do hashrate total gerenciado, com o
  // Herfindahl estendido incluindo o próprio como classe de ativo. Mesmo
  // idioma visual da concentração (barras de share + HHI honesto).
  function _renderRentalsExposure() {
    const wrap = document.getElementById('rentals-exposure');
    if (!wrap || !_rentalsData) return;
    const e = _rentalsData.exposure;
    if (!e || !e.available) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const meta = document.getElementById('rentals-exposure-meta');
    const hhi = Number(e.hhi || 0);
    // Base HASHRATE (TH/s) — distinto do HHI de CONCENTRAÇÃO (base gasto em
    // sats): rótulo explícito para o CFO não comparar bases diferentes.
    if (meta) meta.textContent = 'HHI ' + hhi.toFixed(0) + ' · ' + (e.hhi_verdict || '') + ' (hashrate)';
    const bars = document.getElementById('rentals-exposure-bars');
    if (bars) {
      bars.innerHTML = (e.classes || []).map(c =>
        '<div class="rentals-conc__bar"><span class="rentals-conc__bar-label">' + escapeHtml(String(c.label)) + '</span>' +
        '<span class="rentals-conc__bar-track"><i style="width:' + Number(c.share_pct).toFixed(1) + '%"></i></span>' +
        '<span class="rentals-conc__bar-val">' + Number(c.share_pct).toFixed(0) + '% · ' +
        Number(c.hashrate_th).toLocaleString('en-US') + ' TH/s</span></div>').join('');
    }
    const total = document.getElementById('rentals-exposure-total');
    if (total) total.textContent = 'Hashrate gerenciado: ' + Number(e.total_hashrate_th).toLocaleString('en-US') + ' TH/s';
  }

  // ── Concentration risk (portfolio-level) ────────────────────────────────
  // If most spend sits with ONE provider or ONE rig, a single failure hits
  // the whole book. Shows share bars + the top rig + an honest HHI readout.
  function _renderRentalsConcentration() {
    const wrap = document.getElementById('rentals-conc');
    if (!wrap || !_rentalsData) return;
    const c = _rentalsData.concentration;
    if (!c || !c.available) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const meta = document.getElementById('rentals-conc-meta');
    const hhi = Number(c.hhi || 0);
    const hhiTxt = hhi >= 5000 ? 'alta concentração' : (hhi >= 2500 ? 'concentração moderada' : 'diversificado');
    if (meta) meta.textContent = 'HHI ' + hhi.toFixed(0) + ' · ' + hhiTxt;
    const bars = document.getElementById('rentals-conc-bars');
    if (!bars) return;
    const provBars = (c.providers || []).map(p =>
      '<div class="rentals-conc__bar"><span class="rentals-conc__bar-label">' + escapeHtml(String(p.label)) + '</span>' +
      '<span class="rentals-conc__bar-track"><i style="width:' + Number(p.share_pct).toFixed(1) + '%"></i></span>' +
      '<span class="rentals-conc__bar-val">' + Number(p.share_pct).toFixed(0) + '% · ' +
      Number(p.spend_sats).toLocaleString('en-US') + ' sats</span></div>').join('');
    const rigTxt = c.top_rig
      ? '<span class="rentals-conc__rig">Top rig: <b>' + escapeHtml(String(c.top_rig.rig_name || c.top_rig.rig_id)) + '</b> — ' +
        Number(c.top_rig.share_pct).toFixed(0) + '% do gasto (' + Number(c.top_rig.spend_sats).toLocaleString('en-US') + ' sats)</span>'
      : '';
    bars.innerHTML = '<div class="rentals-conc__bars-row">' + provBars + '</div>' + rigTxt;
  }

  // ── Rig track record modal (recommendation card / heatmap cell click) ──
  // Reuses /api/rentals/rig (same analyze_rig shape as the detail route) so
  // a RECO card click shows the full verdict: trust grade, track record,
  // blacklist state — without opening a specific rental.

  async function openRigTrackRecord(rigId, rigName) {
    const modal = document.getElementById('rentals-rig-modal');
    if (!modal) return;
    const body = document.getElementById('rentals-rig-modal-body');
    if (body) body.innerHTML = '<div class="rentals-detail__loading">carregando track record…</div>';
    modal.classList.add('active');
    const title = document.getElementById('rentals-rig-modal-title');
    if (title) title.textContent = 'RIG · ' + (rigName || rigId || '');
    try {
      const q = new URLSearchParams();
      if (rigId) q.set('rig_id', String(rigId));
      if (rigName) q.set('rig_name', rigName);
      const r = await authFetch('/api/rentals/rig?' + q.toString());
      if (!r.ok) {
        if (body) body.innerHTML = '<div class="rentals-detail__loading">erro ao carregar rig</div>';
        return;
      }
      const data = await r.json();
      const trust = data.trust || {};
      const summary = data.summary || {};
      const hist = data.history || [];
      const grade = trust.grade || '—';
      const gradeCls = /^[A-F]$/.test(String(grade)) ? String(grade) : '';
      const badge = '<span class="rentals-trust__badge rentals-trust__badge--' + escapeHtml(gradeCls || 'none') + '">' + escapeHtml(String(grade)) + '</span>';
      const black = data.blacklisted ? '<span class="rentals-trust__flag is-bad">BLACKLISTED</span>' : '';
      const auto = data.auto_blacklisted ? '<span class="rentals-trust__flag is-mid">AUTO-EXCLUÍDO</span>' : '';
      const score = trust.score != null ? Number(trust.score).toFixed(0) : '—';
      const samples = summary.rentals != null ? summary.rentals + ' amostras' : '—';
      const avg = summary.avg_pct != null ? Number(summary.avg_pct).toFixed(1) + '%' : '—';
      const trend = summary.trend_pct != null
        ? (summary.trend_pct >= 0 ? '▲' : '▼') + Math.abs(Number(summary.trend_pct)).toFixed(1) + '%' : '—';
      const cost = summary.cost_avg_sats_thh != null
        ? Number(summary.cost_avg_sats_thh).toFixed(0) + ' st/TH·h' : '—';
      const histRows = hist.slice(0, 12).map(h => {
        const pct = h.percent != null ? Number(h.percent).toFixed(1) + '%' : '—';
        const paid = h.paid_sats != null ? Number(h.paid_sats).toLocaleString('en-US') + ' sats' : '—';
        const date = h.start || '';
        return '<div class="rentals-rig__hist-row"><span>' + escapeHtml(String(date)) + '</span>' +
          '<strong class="' + (h.percent != null && h.percent < 95 ? 'is-bad' : 'is-good') + '">' + escapeHtml(pct) + '</strong>' +
          '<span>' + escapeHtml(paid) + '</span></div>';
      }).join('');
      if (body) body.innerHTML =
        '<div class="rentals-rig__hero">' + badge + black + auto +
          ' <span class="rentals-rig__score">SCORE ' + score + '</span></div>' +
        '<div class="rentals-rig__stats">' +
          '<div class="rentals-rig__stat"><span>DELIVERY MÉDIO</span><strong>' + escapeHtml(avg) + '</strong></div>' +
          '<div class="rentals-rig__stat"><span>COST MÉDIO</span><strong>' + escapeHtml(cost) + '</strong></div>' +
          '<div class="rentals-rig__stat"><span>TREND</span><strong>' + escapeHtml(trend) + '</strong></div>' +
          '<div class="rentals-rig__stat"><span>AMOSTRAS</span><strong>' + escapeHtml(samples) + '</strong></div>' +
        '</div>' +
        '<div class="rentals-rig__hist">' + (histRows || '<div class="rentals-rig__none">sem track record local</div>') + '</div>' +
        (data.blacklisted
          ? '<button class="btn btn--mini" id="rentals-rig-unblacklist" data-rig-id="' + escapeHtml(String(rigId || '')) + '">' + _ic('rotate', 12, true) + 'restaurar rig (remover da blacklist)</button>'
          : '<button class="btn btn--mini btn--danger" id="rentals-rig-blacklist" data-rig-id="' + escapeHtml(String(rigId || '')) + '">' + _ic('x', 12, true) + 'nunca alugar este rig</button>');
      const blBtn = document.getElementById('rentals-rig-blacklist');
      const unBtn = document.getElementById('rentals-rig-unblacklist');
      const handler = (btn, method) => {
        if (!btn) return;
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-rig-id');
          try {
            const opts = { method: method };
            if (method === 'POST') opts.headers = { 'Content-Type': 'application/json' };
            const r = await authFetch('/api/rentals/rig/blacklist' + (method === 'DELETE' ? '?rig_id=' + encodeURIComponent(id) : ''), opts);
            if (!r.ok) return;
            openRigTrackRecord(rigId, rigName);  // re-render fresh state
          } catch (e) { /* fail-closed */ }
        });
      };
      handler(blBtn, 'POST');
      handler(unBtn, 'DELETE');
    } catch (e) {
      if (body) body.innerHTML = '<div class="rentals-detail__loading">erro ao carregar rig</div>';
    }
  }

  // ── Backtest modal: 'what if I rented X TH for Y hours?' ────────────────

  async function runBacktest() {
    const status = document.getElementById('backtest-status');
    if (status) status.textContent = 'calculando…';
    const th = parseFloat(document.getElementById('backtest-th').value || '0');
    const hours = parseFloat(document.getElementById('backtest-hours').value || '0');
    if (!(th > 0) || !(hours > 0)) {
      if (status) status.textContent = 'informe TH/s e horas válidos';
      return;
    }
    try {
      const r = await authFetch('/api/rentals/backtest?th=' + th + '&hours=' + hours);
      if (!r.ok) {
        if (status) status.textContent = 'backtest indisponível';
        return;
      }
      const d = await r.json();
      const out = document.getElementById('backtest-result');
      if (!out) return;
      const cost = d.cost_sats != null ? Number(d.cost_sats).toLocaleString('en-US') + ' sats' : '—';
      const yieldTxt = d.expected_yield_sats != null ? Number(d.expected_yield_sats).toLocaleString('en-US') + ' sats' : '—';
      const pl = d.pl_sats != null
        ? '<strong class="' + (d.pl_sats >= 0 ? 'is-good' : 'is-bad') + '">' + (d.pl_sats >= 0 ? '+' : '') + Number(d.pl_sats).toLocaleString('en-US') + ' sats</strong>' : '—';
      const mkt = d.market_sats_per_thh != null ? Number(d.market_sats_per_thh).toFixed(2) + ' st/TH·h' : '—';
      out.innerHTML =
        '<div class="backtest-row"><span>TH·h</span><strong>' + (d.thh != null ? Number(d.thh).toLocaleString('en-US') : '—') + '</strong></div>' +
        '<div class="backtest-row"><span>CUSTO (preço de mercado ' + escapeHtml(mkt) + ')</span><strong>' + cost + '</strong></div>' +
        '<div class="backtest-row"><span>YIELD BRUTO ESPERADO</span><strong>' + yieldTxt + '</strong></div>' +
        '<div class="backtest-row"><span>P/L</span>' + pl + '</div>' +
        (d.yield_known ? '' : '<div class="backtest-note">yield desconhecido (sem hashrate de rede) — só o custo é mostrado</div>');
      if (status) status.textContent = '';
    } catch (e) {
      if (status) status.textContent = 'erro no backtest';
    }
  }

  function openBacktestModal() {
    const modal = document.getElementById('rentals-backtest-modal');
    if (!modal) return;
    const out = document.getElementById('backtest-result');
    if (out) out.innerHTML = '—';
    const status = document.getElementById('backtest-status');
    if (status) status.textContent = '';
    modal.classList.add('active');
  }

  // ── External deep-links (click-first: ↗ opens the provider site) ───────
  // MRR rental: https://www.miningrigrentals.com/rental/{id}
  // MRR rig:    https://www.miningrigrentals.com/rigs/{id}
  // Braiins:    https://hashpower.braiins.com/ (SPA — no per-order URL)

  function _mrrRentalUrl(id) { return 'https://www.miningrigrentals.com/rental/' + encodeURIComponent(String(id)); }
  function _mrrRigUrl(id) { return 'https://www.miningrigrentals.com/rigs/' + encodeURIComponent(String(id)); }

  function _rentalCardHtml(r) {
    const st = _rentalStatus(r);
    const trust = _rentalRigTrust(r);
    const stCls = [
      r && r.ended ? 'rentals-item--ended' : (st === 'online' ? 'rentals-item--active' : ''),
      trust.blacklisted ? 'rentals-item--blacklisted' : '',
    ].filter(Boolean).join(' ');
    const name = (r && r.rig && r.rig.name) || (r && r.id) || '—';
    const region = (r && r.rig && r.rig.region) || '';
    const span = (r && r.start && r.end) ? (r.start + ' → ' + r.end) : '';
    // Trust grade badge (A-F) on the name line — a rig that under-delivers
    // is visible at a glance before opening the detail.
    const gradeBadge = trust.grade
      ? '<span class="rentals-item__trust rentals-item__trust--' + escapeHtml(trust.grade) + '" title="rig trust grade ' + escapeHtml(trust.grade) + ' (from track record)">' + escapeHtml(trust.grade) + '</span>'
      : '';
    // Click-first: ↗ opens THIS rental on the provider site (real detail,
    // not just our local estimate) — MRR rental URL or Braiins dashboard.
    const rid = r && r.id != null ? String(r.id) : '';
    const rigId = (r && r.rig && r.rig.id != null) ? String(r.rig.id) : '';
    const extUrl = rid ? (r.provider === 'braiins'
      ? 'https://hashpower.braiins.com/'
      : _mrrRentalUrl(rid)) : '';
    const extLink = extUrl
      ? '<a class="rentals-item__ext" href="' + escapeHtml(extUrl) + '" target="_blank" rel="noopener" title="abrir no site do provider" onclick="event.stopPropagation()">↗</a>'
      : '';
    // Rig id is a real MRR profile page — a deep-link to who actually owns
    // the rig, so the operator can check the rig before re-renting.
    const rigLink = rigId && r.provider !== 'braiins'
      ? '<a class="rentals-item__riglink" href="' + escapeHtml(_mrrRigUrl(rigId)) + '" target="_blank" rel="noopener" onclick="event.stopPropagation()">rig #' + escapeHtml(rigId) + ' ↗</a>'
      : '';
    return '<div class="rentals-item ' + stCls + '" data-rental-id="' + escapeHtml(rid) + '">' +
      '<div class="rentals-item__main">' +
        '<div class="rentals-item__name">#' + escapeHtml(rid || '—') + ' · ' + escapeHtml(name) + gradeBadge + extLink + '</div>' +
        '<div class="rentals-item__meta">' + escapeHtml(region || '') + (span ? ' · ' + escapeHtml(span) : '') + (rigLink ? ' · ' + rigLink : '') + '</div>' +
      '</div>' +
      '<div class="rentals-item__stats">' +
        '<div class="rentals-item__stat"><span class="rentals-item__stat-label">HASHRATE</span><span class="rentals-item__stat-value">' + _rentalHashrateStr(r) + '</span></div>' +
        '<div class="rentals-item__stat"><span class="rentals-item__stat-label">PAID</span><span class="rentals-item__stat-value">' + escapeHtml(_rentalPriceStr(r)) + '</span></div>' +
        '<div class="rentals-item__stat"><span class="rentals-item__stat-label">LENGTH</span><span class="rentals-item__stat-value">' + (r && r.length_hours != null ? Number(r.length_hours).toFixed(1) + 'h' : '—') + '</span></div>' +
      '</div>' +
      '<div class="rentals-item__status">' + escapeHtml(st) + '</div>' +
    '</div>';
  }

  function _rentalsLoadErrorHtml(reason) {
    return '<div class="empty-state" role="alert" style="grid-column:1/-1;border:none">' +
      '<div class="empty-state__icon">⚠</div>' +
      '<div class="empty-state__title">Rentals indisponível</div>' +
      '<div class="empty-state__desc">Não foi possível carregar dados reais de MRR/Braiins (' + escapeHtml(reason || 'falha de rede') + '). Nenhum valor foi estimado.</div>' +
      '<button type="button" class="btn btn--primary btn--mini" id="rentals-load-retry">TENTAR NOVAMENTE</button>' +
      '</div>';
  }

  function _renderRentalsLoadError(reason) {
    const listEl = document.getElementById('rentals-list');
    if (!listEl) return;
    listEl.innerHTML = _rentalsLoadErrorHtml(reason);
    const badge = document.getElementById('rentals-count-badge');
    if (badge) {
      badge.textContent = 'erro';
      badge.className = 'badge badge--amber';
    }
    const retry = document.getElementById('rentals-load-retry');
    if (retry) {
      retry.addEventListener('click', function () {
        retry.disabled = true;
        retry.setAttribute('aria-busy', 'true');
        retry.textContent = 'CARREGANDO…';
        const panel = document.getElementById('rentals-panel');
        skelShow(panel, 'table');
        loadRentals(true).then(function () { skelHide(panel); });
      });
    }
  }

  async function loadRentals(force) {
    const listEl = document.getElementById('rentals-list');
    if (!listEl) return false;
    try {
      // authFetch sends the user's Bearer token so the server resolves the
      // caller's TENANT — with 1000+ users each one sees only their own
      // Braiins/MRR credentials and rentals (never the operator's key).
      // force=1 (RECARREGAR on a stale empty-state, Issue #187) bypasses the
      // server TTL cache so credentials just added in Settings show up
      // without a full page reload.
      const r = await authFetch('/api/rentals' + (force ? '?refresh=1' : ''));
      if (!r.ok) {
        _renderRentalsLoadError('HTTP ' + r.status);
        return false;
      }
      _rentalsData = await r.json();
      // UX: on the first load, land on the first tab that actually has data —
      // an empty 'Active' default used to hide the History tab (e.g. the
      // operator has 0 active rentals but 34 completed ones). Manual tab
      // clicks always win afterwards.
      if (!_rentalsAutoTabbed) {
        _rentalsAutoTabbed = true;
        const mrr = _rentalsData.mrr || {};
        const braiins = _rentalsData.braiins || {};
        const counts = {
          active: (mrr.active || []).length,
          history: (mrr.history || []).length,
          owner: (mrr.owner || []).length,
          contracts: (braiins.contracts || []).length,
        };
        if (counts.active === 0) {
          const first = ['history', 'owner', 'contracts'].find(k => counts[k] > 0);
          if (first) _setRentalsFilter(first);
        }
      }
      renderRentals();
      return true;
    } catch (e) {
      _renderRentalsLoadError('rede ou resposta inválida');
      return false;
    }
  }

  function renderRentals() {
    const listEl = document.getElementById('rentals-list');
    if (!listEl || !_rentalsData) return;
    const mrr = _rentalsData.mrr || {};
    const braiins = _rentalsData.braiins || {};

    const cnt = document.getElementById('rentals-count-badge');
    if (cnt) {
      const total = (mrr.active || []).length + (mrr.history || []).length +
        (mrr.owner || []).length + (braiins.contracts || []).length;
      cnt.textContent = total + ' rentals';
    }
    const el = (id) => document.getElementById(id);
    // Strip shows the MRR-reported TOTAL — the paginated fetch (Issue #200)
    // now covers every page up to the safety cap, so the count IS the account
    // (and "X de N" surfaces honestly when the cap cut the series). Missing
    // provider credentials → 🔑 hint (with tooltip) instead of a misleading
    // 0/— that looks like an empty account.
    const _stripVal = (cardId, value, auth, err, authRejected, provider, rendered, total) => {
      const card = el(cardId);
      if (!card) return;
      // A configured-but-rejected key (401/403 / Bad Nonce) is an ERROR, not
      // a missing credential — show ⚠ with the FIX so the user knows to
      // regenerate the key, not just add one (Issue #152).
      const rejected = rentalsAuthRejected(err, authRejected);
      if (auth && !rejected) {
        card.textContent = '🔑';
        card.title = 'credentials missing — configure in Settings (⚙)';
      } else if (rejected) {
        card.textContent = '⚠';
        card.title = rentalsAuthGuide(provider, err);
      } else if (err) {
        card.textContent = '⚠';
        card.title = String(err);
      } else {
        const surf = rentalsCountSurface(rendered, total);
        card.textContent = surf.text != null ? surf.text : value;
        card.title = surf.title || '';
      }
    };
    _stripVal('rentals-mrr-active', mrr.total_active != null ? mrr.total_active : (mrr.active || []).length, mrr.needs_auth, mrr.error, mrr.auth_rejected, 'mrr', mrr.rendered_active, mrr.total_active);
    _stripVal('rentals-mrr-history', mrr.total_history != null ? mrr.total_history : (mrr.history || []).length, mrr.needs_auth, mrr.error, mrr.auth_rejected, 'mrr', mrr.rendered_history, mrr.total_history);
    _stripVal('rentals-mrr-owner', mrr.total_owner != null ? mrr.total_owner : (mrr.owner || []).length, mrr.needs_auth, mrr.error, mrr.auth_rejected, 'mrr', mrr.rendered_owner, mrr.total_owner);
    _stripVal('rentals-braiins', (braiins.contracts || []).length, braiins.needs_auth, braiins.error, braiins.auth_rejected, 'contracts');
    _renderRentalsPortfolio();
    _renderPortfolioConsolidated();
    _renderRentalsSeries();
    _renderRentalsReco();
    _renderRentalsAccepted();
    _renderRentalsAutoExclusions();
    _renderRentalsMarketTiming();
    _renderRentalsRankings();
    _renderRentalsHeatmap();
    _renderRentalsExpiring();
    _renderRentalsWorst();
    _renderRentalsConcentration();
    _renderRentalsExposure();
    _renderRentalsForecast();
    _renderRentalsRiskBanner();
    _renderRentalsSignals();

    let items = [];
    if (_rentalsFilter === 'active') items = mrr.active || [];
    else if (_rentalsFilter === 'history') items = mrr.history || [];
    else if (_rentalsFilter === 'owner') items = mrr.owner || [];
    else if (_rentalsFilter === 'contracts') items = (braiins.contracts || []).map(c => ({
      // Ended contracts must render dimmed like MRR history rows (previously
      // hardcoded false — every Braiins row looked 'active').
      id: c.id,
      ended: !!(c.ended_at) || /finish|complete|ended|done|cancel|expire/i.test(String(c.status || '')),
      provider: 'braiins',
      rig: { name: 'Braiins contract', status: c.status, region: '' },
      hashrate_advertised_th: c.speed_limit_ph ? c.speed_limit_ph * 1000 : null,
      price_paid_btc: c.amount_sat != null ? c.amount_sat / 1e8 : null,
      length_hours: null, start: c.started_at || null, end: c.ended_at || null,
    }));

    // CFO: "hide bad rigs" toggle — excludes blacklisted + grade-F rigs so
    // the operator only sees rigs worth re-renting (count badge reflects it).
    const hideBad = document.getElementById('rentals-hide-bad');
    if (hideBad && hideBad.checked) {
      const before = items.length;
      items = items.filter(x => !_rentalIsBad(x));
      if (cnt && before !== items.length) {
        cnt.textContent = cnt.textContent.replace(/\d+ rentals/, items.length + ' shown');
      }
    }

    if (!items.length) {
      const isContracts = _rentalsFilter === 'contracts';
      const needsAuth = isContracts ? braiins.needs_auth : mrr.needs_auth;
      const errMsg = isContracts ? braiins.error : mrr.error;
      const authRejected = isContracts ? braiins.auth_rejected : mrr.auth_rejected;
      // "Key rejected" (401/403 / Bad Nonce with a CONFIGURED key) is NOT the
      // same as "credentials missing" — surface the real reason + the FIX so
      // the user regenerates the key, not just adds one (Issue #152).
      const rejected = rentalsAuthRejected(errMsg, authRejected);
      // Payload staleness (Issue #187): a payload built by old server code
      // (no version stamp) or too old to trust cannot prove an empty account
      // — it may predate the missing-key guard. Level 2 (old code) shows the
      // config hint; level 1 (age only) shows a soft 'dados desatualizados'
      // + reload. Never the misleading 'No contracts rentals on this
      // account'.
      const staleLevel = rentalsPayloadStale(_rentalsData, Math.floor(Date.now() / 1000));
      const payloadStale = staleLevel > 0;
      const credHint = staleLevel >= 2;
      const title = rejected ? 'API key rejected' : (needsAuth ? 'Credentials required' : (errMsg ? 'Provider error' : (credHint ? 'Configuração não verificada' : (staleLevel === 1 ? 'Dados desatualizados' : 'No rentals'))));
      const staleHint = credHint
        ? (isContracts
          ? 'Dados carregados por uma versão antiga do servidor — não dá para confirmar se a conta está vazia. Adicione o owner token Braiins (hashpower.braiins.com → API Tokens) no Settings (⚙), ou recarregue para verificar:'
          : 'Dados carregados por uma versão antiga do servidor — não dá para confirmar se a conta está vazia. Configure a chave MRR (miningrigrentals.com → My Account → API Access) no Settings (⚙), ou recarregue para verificar:')
        : 'Os dados estão antigos (mais de 5 min) — recarregue para confirmar o estado real da conta.';
      listEl.innerHTML = '<div class="empty-state" style="grid-column:1/-1;border:none">' +
        '<div class="empty-state__icon">' + (rejected || credHint ? _ic('key', 20) : _ic('package', 20)) + '</div>' +
        '<div class="empty-state__title">' + title + '</div>' +
        '<div class="empty-state__desc">' + (rejected
          ? rentalsAuthGuide(_rentalsFilter, errMsg)
          : (needsAuth
            ? (isContracts ? 'Add your Braiins Hashpower owner token to list contracts — where to get it: hashpower.braiins.com → API Tokens.' : 'Add your MiningRigRentals API key + secret to see history & performance — get them at miningrigrentals.com → My Account → API Access.')
            : (errMsg ? escapeHtml(errMsg) : (payloadStale ? staleHint : 'No ' + _rentalsFilter + ' rentals on this account')))) + '</div>' +
        (needsAuth || rejected || credHint ? '<button type="button" class="btn btn--primary btn--mini" id="rentals-open-settings" style="margin-top:8px">' + _ic('settings', 12, true) + 'OPEN SETTINGS</button>' : '') +
        (payloadStale ? '<button type="button" class="btn btn--mini" id="rentals-refresh-btn" style="margin-top:8px">' + _ic('refresh', 12, true) + 'RECARREGAR</button>' : '') +
        '</div>';
      const cta = document.getElementById('rentals-open-settings');
      if (cta) cta.addEventListener('click', function() { openSettingsModal(); });
      // RECARREGAR re-fetches with ?refresh=1 — creds just saved in Settings
      // take effect without a full page reload.
      const refreshBtn = document.getElementById('rentals-refresh-btn');
      if (refreshBtn) refreshBtn.addEventListener('click', function() { loadRentals(true); });
      return;
    }
    listEl.innerHTML = items.map(_rentalCardHtml).join('');
  }

  /**
   * Present the server's sampled-evidence verdict without estimating delivery.
   * @param {Object} evaluation Server evaluation with an explicit status.
   * @returns {{label: string, tone: string}} Portuguese operator-facing status.
   * @example _rentalEvidenceStatus({status: 'stale'}).label // 'Dados antigos'
   */
  function _rentalEvidenceStatus(evaluation) {
    const labels = {
      unconfigured: ['Sem vínculo configurado', ''],
      missing: ['Sem observações', 'is-warn'],
      stale: ['Dados antigos', 'is-warn'],
      insufficient: ['Amostras insuficientes', 'is-warn'],
      healthy: ['Leituras dentro do limite', 'is-good'],
      watching: ['Acompanhando leituras baixas', 'is-warn'],
      under_delivery: ['Leituras abaixo do limite', 'is-bad'],
    };
    const entry = labels[(evaluation || {}).status] || ['Avaliação indisponível', 'is-warn'];
    return { label: entry[0], tone: entry[1] };
  }

  /**
   * Format a server observation time as explicit UTC, retaining missing data.
   * @param {number|null} seconds Unix seconds supplied by the evidence API.
   * @returns {string} UTC ISO timestamp or an em dash.
   * @example _rentalEvidenceUtc(null) // '—'
   */
  function _rentalEvidenceUtc(seconds) {
    if (seconds === null || seconds === undefined || seconds === '') return '—';
    const value = Number(seconds);
    if (!isFinite(value) || value <= 0) return '—';
    const date = new Date(value * 1000);
    return isFinite(date.getTime()) ? date.toISOString().replace('T', ' ').replace('.000Z', 'Z').replace(/Z$/, ' UTC') : '—';
  }

  /** Format a nullable observation; a real zero must remain visible. */
  function _rentalEvidenceNumber(value, suffix) {
    if (value === null || value === undefined || value === '') return '—';
    const number = Number(value);
    return isFinite(number) ? number.toLocaleString('pt-BR', { maximumFractionDigits: 6 }) + suffix : '—';
  }

  function _rentalEvidenceUrl(context, exportCsv) {
    return '/api/rentals/' + encodeURIComponent(context.id) + '/evidence' +
      (exportCsv ? '/export' : '') + '?provider=' + encodeURIComponent(context.provider);
  }

  // Only safe reads retry. Writes can succeed before a connection drops, so
  // retrying a save/delete automatically could change a newer binding.
  async function _rentalEvidenceRequest(url, options, exportCsv) {
    const opts = options || {};
    const attempts = !opts.method || opts.method === 'GET' ? 2 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const controller = new AbortController();
      let timer;
      const timeout = new Promise((resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error('Evidence request timed out'));
        }, 15000);
      });
      try {
        // Bound token refresh, response headers and body parsing together.
        const reading = (async () => {
          const response = await authFetch(url, Object.assign({}, opts, { signal: controller.signal }));
          if (!response.ok) {
            const error = new Error('HTTP ' + response.status);
            error.httpStatus = response.status;
            if (response.status === 400) {
              const details = await response.json().catch(() => null);
              if (details && typeof details.error === 'string') error.publicMessage = details.error.slice(0, 500);
            }
            throw error;
          }
          const payload = exportCsv ? await response.blob() : await response.json();
          if (!exportCsv && (!payload || payload.success !== true)) throw new Error('Invalid evidence response');
          return payload;
        })();
        return await Promise.race([reading, timeout]);
      } catch (error) {
        if ((error.httpStatus && error.httpStatus < 500) || attempt + 1 >= attempts) throw error;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  function _rentalEvidenceMessage(text, error) {
    const element = document.getElementById('rentals-evidence-message');
    if (!element) return;
    element.textContent = text;
    element.classList.toggle('is-error', !!error);
  }

  function _rentalEvidenceBusy(busy) {
    const form = document.getElementById('rentals-evidence-form');
    if (form) Array.from(form.elements).forEach(element => { element.disabled = busy; });
    const refresh = document.getElementById('rentals-evidence-refresh');
    if (refresh) {
      refresh.disabled = busy;
      refresh.textContent = busy ? 'Aguarde…' : 'Atualizar evidência';
    }
    const exportButton = document.getElementById('rentals-evidence-export');
    if (exportButton) exportButton.disabled = busy || !_rentalsEvidenceContext || !_rentalsEvidenceContext.data;
    const summary = document.getElementById('rentals-evidence-summary');
    if (summary) summary.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function _rentalEvidenceMetric(container, label, value, tone) {
    const metric = document.createElement('div');
    metric.className = 'rentals-evidence__metric' + (tone ? ' ' + tone : '');
    const name = document.createElement('span');
    name.textContent = label;
    const text = document.createElement('strong');
    text.textContent = value;
    metric.append(name, text);
    container.appendChild(metric);
  }

  function _renderRentalEvidence(data) {
    const binding = data.binding || null;
    const sources = Array.isArray(data.sources) ? data.sources : [];
    const evaluation = data.evaluation || {};
    const status = _rentalEvidenceStatus(evaluation);
    const linkedSource = binding ? sources.find(source => String(source.id) === String(binding.source_id)) : null;
    const summary = document.getElementById('rentals-evidence-summary');
    if (summary) {
      summary.replaceChildren();
      _rentalEvidenceMetric(summary, 'Avaliação das amostras', status.label, status.tone);
      _rentalEvidenceMetric(summary, 'Fonte das leituras', 'Parasite · pool de destino');
      if (binding) {
        _rentalEvidenceMetric(summary, 'Worker vinculado', linkedSource ? String(linkedSource.worker_key) + ': ' + String(linkedSource.worker_value) : String(binding.source_id));
        _rentalEvidenceMetric(summary, 'Carteira de destino', linkedSource ? String(linkedSource.address) : 'Indisponível na sessão');
        _rentalEvidenceMetric(summary, 'Contrato declarado', _rentalEvidenceNumber(binding.contract_th, ' TH/s'));
      }
      _rentalEvidenceMetric(summary, 'Última observação (UTC)', _rentalEvidenceUtc(evaluation.last_observed_at));
      _rentalEvidenceMetric(summary, 'Trecho de leituras baixas (UTC)', _rentalEvidenceUtc(evaluation.window_start) + ' → ' + _rentalEvidenceUtc(evaluation.window_end));
      _rentalEvidenceMetric(summary, 'Amostras baixas consecutivas', _rentalEvidenceNumber(evaluation.samples, ''));
      const coverage = data.coverage || {};
      _rentalEvidenceMetric(summary, 'Cobertura das amostras retidas', coverage.status === 'AVAILABLE'
        ? _rentalEvidenceNumber(coverage.observed_pct, '%') + ' · ' + _rentalEvidenceNumber(coverage.observed_count, '') + '/' + _rentalEvidenceNumber(coverage.observation_count, '') + ' válidas'
        : 'Sem observações');
      _rentalEvidenceMetric(summary, 'Hashrate observado', _rentalEvidenceNumber(evaluation.observed_th, ' TH/s'));
      _rentalEvidenceMetric(summary, 'Entrega amostrada', _rentalEvidenceNumber(evaluation.delivery_pct, '%'));
      if (!binding) _rentalEvidenceMetric(summary, 'Contrato declarado', 'Não configurado');
      if (binding) _rentalEvidenceMetric(summary, 'Regra declarada', _rentalEvidenceNumber(binding.threshold_pct, '%') + ' · ' + _rentalEvidenceNumber(binding.duration_s, ' s') + ' · lacuna ≤ ' + _rentalEvidenceNumber(binding.max_gap_s, ' s'));
    }
    const select = document.getElementById('rentals-evidence-source');
    if (select) {
      select.replaceChildren();
      const empty = document.createElement('option');
      empty.value = '';
      empty.textContent = sources.length ? 'Selecione um worker' : 'Nenhum worker observado na sessão';
      select.appendChild(empty);
      sources.forEach(source => {
        const option = document.createElement('option');
        option.value = String(source.id);
        option.textContent = String(source.worker_key || 'worker') + '=' + String(source.worker_value || source.id) +
          ' · ' + String(source.address || 'carteira indisponível');
        select.appendChild(option);
      });
      if (binding && !sources.some(source => String(source.id) === String(binding.source_id))) {
        const previous = document.createElement('option');
        previous.value = String(binding.source_id);
        previous.textContent = 'Fonte vinculada indisponível · ' + String(binding.source_id);
        previous.disabled = true;
        select.appendChild(previous);
      }
      select.value = binding ? String(binding.source_id) : '';
    }
    [
      ['rentals-evidence-contract', 'contract_th'],
      ['rentals-evidence-threshold', 'threshold_pct'],
      ['rentals-evidence-duration', 'duration_s'],
      ['rentals-evidence-gap', 'max_gap_s'],
    ].forEach(([id, key]) => {
      const input = document.getElementById(id);
      if (input) input.value = binding && binding[key] != null ? String(binding[key]) : '';
    });
    const exclusive = document.getElementById('rentals-evidence-exclusive');
    if (exclusive) exclusive.checked = !!binding;
    const remove = document.getElementById('rentals-evidence-remove');
    if (remove) remove.hidden = !binding;
    const exportButton = document.getElementById('rentals-evidence-export');
    if (exportButton) {
      exportButton.disabled = false;
      exportButton.textContent = 'Exportar evidência CSV';
    }
    const save = document.getElementById('rentals-evidence-save');
    if (save) save.disabled = !sources.length;
    _rentalEvidenceMessage(status.label + '. ' + (binding ? 'Vínculo declarado ativo. A avaliação usa somente as leituras deste worker.' :
      (sources.length ? 'Escolha o worker e informe sua regra. Nenhum limite é definido automaticamente.' : 'Conecte a carteira do pool de destino e aguarde uma leitura de seus workers.')), false);
    const points = Array.isArray(data.points) ? data.points.slice(-20) : [];
    const observations = document.getElementById('rentals-evidence-observations');
    if (observations) {
      observations.replaceChildren();
      if (points.length) {
        const latest = points[points.length - 1];
        if (summary) {
          _rentalEvidenceMetric(summary, 'Última coleta (UTC)', _rentalEvidenceUtc(latest.collection_started_at) + ' → ' + _rentalEvidenceUtc(latest.collection_completed_at));
          _rentalEvidenceMetric(summary, 'Janela média do pool', 'Não informada');
          _rentalEvidenceMetric(summary, 'Horário de medição do pool', 'Não informado');
          _rentalEvidenceMetric(summary, 'Origem da última coleta', String(latest.source_url || 'Parasite · pool de destino'), 'is-wide');
        }
        const heading = document.createElement('h4');
        heading.textContent = 'Últimas ' + points.length + ' observações · retenção de até 30 dias / 10.000 pontos';
        observations.appendChild(heading);
        const list = document.createElement('div');
        list.setAttribute('role', 'list');
        observations.appendChild(list);
        const qualityLabels = {
          observed: 'Leitura observada', missing: 'Valor ausente', unmapped: 'Worker ausente',
          ambiguous: 'Worker ambíguo', api_error: 'Falha na API do pool',
        };
        points.slice().reverse().forEach(point => {
          const row = document.createElement('div');
          row.className = 'rentals-evidence__observation';
          row.setAttribute('role', 'listitem');
          [
            _rentalEvidenceUtc(point.observed_at),
            qualityLabels[point.quality] || 'Qualidade desconhecida',
            _rentalEvidenceNumber(point.hashrate_th, ' TH/s'),
            _rentalEvidenceNumber(point.delivery_pct, '%'),
            'Parasite · ' + String(point.worker_key || '—') + ': ' + String(point.worker_value || '—'),
            'Coleta: ' + _rentalEvidenceUtc(point.collection_started_at) + ' → ' + _rentalEvidenceUtc(point.collection_completed_at),
            'Regra: revisão ' + String(point.revision == null ? '—' : point.revision),
          ].forEach(value => {
            const cell = document.createElement('span');
            cell.textContent = value;
            row.appendChild(cell);
          });
          list.appendChild(row);
        });
      }
    }
  }

  async function _loadRentalEvidence(context) {
    if (_rentalsEvidenceContext !== context) return;
    const generation = ++_rentalsEvidenceGeneration;
    context.data = null;
    const section = document.getElementById('rentals-evidence');
    const summary = document.getElementById('rentals-evidence-summary');
    if (!section || !summary) return;
    const firstReveal = section.hidden;
    section.hidden = false;
    section.classList.toggle('is-entering', firstReveal);
    summary.replaceChildren();
    const observations = document.getElementById('rentals-evidence-observations');
    if (observations) observations.replaceChildren();
    _rentalEvidenceBusy(true);
    _rentalEvidenceMessage('Carregando evidência do pool de destino…', false);
    skelShow(summary, 'table');
    try {
      const data = await _rentalEvidenceRequest(_rentalEvidenceUrl(context));
      if (_rentalsEvidenceContext !== context || generation !== _rentalsEvidenceGeneration) return;
      context.data = data;
      _rentalEvidenceBusy(false);
      _renderRentalEvidence(data);
    } catch (error) {
      if (_rentalsEvidenceContext !== context || generation !== _rentalsEvidenceGeneration) return;
      context.data = null;
      _rentalEvidenceBusy(false);
      _rentalEvidenceMessage('Não foi possível carregar a evidência. Atualize para tentar novamente.', true);
      const exportButton = document.getElementById('rentals-evidence-export');
      if (exportButton) exportButton.disabled = true;
    } finally {
      if (_rentalsEvidenceContext === context && generation === _rentalsEvidenceGeneration) {
        skelHide(summary);
        summary.setAttribute('aria-busy', 'false');
      }
    }
  }

  async function _saveRentalEvidence(event) {
    event.preventDefault();
    const context = _rentalsEvidenceContext;
    const form = document.getElementById('rentals-evidence-form');
    if (!context || !form) return;
    const gap = document.getElementById('rentals-evidence-gap');
    const duration = document.getElementById('rentals-evidence-duration');
    gap.setCustomValidity(Number(gap.value) > Number(duration.value) ? 'A lacuna máxima deve ser menor ou igual à duração da regra.' : '');
    if (!form.reportValidity()) return;
    const payload = {
      source_id: Number(document.getElementById('rentals-evidence-source').value),
      contract_th: Number(document.getElementById('rentals-evidence-contract').value),
      threshold_pct: Number(document.getElementById('rentals-evidence-threshold').value),
      duration_s: Number(duration.value),
      max_gap_s: Number(gap.value),
      exclusive_worker: document.getElementById('rentals-evidence-exclusive').checked,
    };
    context.data = null;
    const summary = document.getElementById('rentals-evidence-summary');
    if (summary) summary.replaceChildren();
    _rentalEvidenceBusy(true);
    const saveButton = document.getElementById('rentals-evidence-save');
    if (saveButton) saveButton.textContent = 'Salvando…';
    _rentalEvidenceMessage('Salvando vínculo e regra…', false);
    try {
      await _rentalEvidenceRequest(_rentalEvidenceUrl(context), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      if (_rentalsEvidenceContext === context) await _loadRentalEvidence(context);
    } catch (error) {
      if (_rentalsEvidenceContext !== context) return;
      _rentalEvidenceBusy(false);
      const exportButton = document.getElementById('rentals-evidence-export');
      if (exportButton) exportButton.disabled = true;
      _rentalEvidenceMessage(error.publicMessage || 'Não foi possível confirmar o vínculo. Verifique os valores e atualize a evidência antes de tentar novamente.', true);
    } finally {
      if (_rentalsEvidenceContext === context && saveButton) saveButton.textContent = 'Salvar vínculo e regra';
    }
  }

  async function _removeRentalEvidence() {
    const context = _rentalsEvidenceContext;
    if (!context) return;
    context.data = null;
    const summary = document.getElementById('rentals-evidence-summary');
    if (summary) summary.replaceChildren();
    _rentalEvidenceBusy(true);
    const removeButton = document.getElementById('rentals-evidence-remove');
    if (removeButton) removeButton.textContent = 'Desativando…';
    _rentalEvidenceMessage('Desativando vínculo…', false);
    try {
      await _rentalEvidenceRequest(_rentalEvidenceUrl(context), { method: 'DELETE' });
      if (_rentalsEvidenceContext === context) await _loadRentalEvidence(context);
    } catch (error) {
      if (_rentalsEvidenceContext !== context) return;
      _rentalEvidenceBusy(false);
      const exportButton = document.getElementById('rentals-evidence-export');
      if (exportButton) exportButton.disabled = true;
      _rentalEvidenceMessage('Não foi possível confirmar a desativação. Atualize a evidência antes de tentar novamente.', true);
    } finally {
      if (_rentalsEvidenceContext === context && removeButton) removeButton.textContent = 'Desativar vínculo';
    }
  }

  async function _exportRentalEvidence() {
    const context = _rentalsEvidenceContext;
    const button = document.getElementById('rentals-evidence-export');
    if (!context || !context.data || !button) return;
    const generation = _rentalsEvidenceGeneration;
    button.disabled = true;
    button.textContent = 'Exportando…';
    try {
      const blob = await _rentalEvidenceRequest(_rentalEvidenceUrl(context, true), {}, true);
      if (_rentalsEvidenceContext !== context || generation !== _rentalsEvidenceGeneration) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'rental_evidence_' + String(context.id).replace(/[^a-zA-Z0-9_-]/g, '_') + '.csv';
      document.body.appendChild(link);
      link.click();
      setTimeout(() => { URL.revokeObjectURL(url); link.remove(); }, 2000);
      _rentalEvidenceMessage('Evidência CSV exportada. O arquivo preserva origem e horários das leituras.', false);
    } catch (error) {
      if (_rentalsEvidenceContext === context && generation === _rentalsEvidenceGeneration) _rentalEvidenceMessage('Não foi possível exportar a evidência. Tente novamente.', true);
    } finally {
      if (_rentalsEvidenceContext === context && generation === _rentalsEvidenceGeneration) {
        button.disabled = false;
        button.textContent = 'Exportar evidência CSV';
      }
    }
  }

  async function openRentalDetail(id, provider) {
    const panel = document.getElementById('rentals-detail');
    if (!panel) return;
    const detailGeneration = ++_rentalsDetailGeneration;
    _rentalsEvidenceGeneration++;
    _rentalsEvidenceContext = { id: String(id), provider: provider, data: null };
    const evidenceContext = _rentalsEvidenceContext;
    const evidenceSection = document.getElementById('rentals-evidence');
    if (evidenceSection) evidenceSection.hidden = true;
    // Reset the auto-exclusion banner immediately — a stale
    // 'AUTO-EXCLUSÃO DISPARADA' from a previous detail must never linger
    // while the next detail's fetch is in flight (Issue #110).
    const autoExBanner = document.getElementById('rentals-detail-autoex');
    if (autoExBanner) autoExBanner.hidden = true;
    // Same reset for the auth-rejection strip (Issue #174) — a stale
    // 'API KEY REJECTED' from a previous detail must never linger.
    const authBannerEl = document.getElementById('rentals-detail-auth');
    if (authBannerEl) { authBannerEl.hidden = true; authBannerEl.innerHTML = ''; }
    try {
      // Braiins: the contract's static fields are already in the list payload
      // — send them so the backend skips re-probing the list (detail needs
      // only the speed series; faster on mobile and fewer API calls).
      let body = null;
      let url = '/api/rentals/detail?provider=' + encodeURIComponent(provider) + '&id=' + encodeURIComponent(id);
      if (provider === 'braiins') {
        const braiins = (_rentalsData && _rentalsData.braiins) || {};
        const contract = (braiins.contracts || []).find(c => String(c.id) === String(id));
        body = JSON.stringify({ provider: 'braiins', id: id, contract: contract || {} });
        url = '/api/rentals/detail';
      }
      // authFetch (not plain fetch) — tenant-scoped: the server resolves the
      // caller's tenant from the Bearer token to fetch THEIR contracts.
      const r = await authFetch(url, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body,
      });
      if (!r.ok) return;
      const data = await r.json();
      if (detailGeneration !== _rentalsDetailGeneration) return;
      // Auth-rejection guide (Issue #174): a CONFIGURED but rejected key
      // (Bad Nonce / 401/403) on the detail click explains the SAME fix the
      // list already shows — regenerate the key, not a generic error.
      const authBanner = document.getElementById('rentals-detail-auth');
      if (authBanner) {
        const dErr = (data.detail && data.detail.error) || '';
        const rejected = rentalsAuthRejected(dErr, data.auth_rejected);
        if (rejected) {
          authBanner.hidden = false;
          authBanner.innerHTML =
            '<span class="rentals-detail__autoex-icon">' + _ic('key', 12) + '</span>' +
            '<div class="rentals-detail__autoex-body"><strong>API KEY REJECTED</strong>' +
            '<div class="rentals-detail__autoex-sub">' + rentalsAuthGuide(provider, dErr) +
            '</div></div>' +
            '<button type="button" class="rentals-detail__autoex-btn" id="rentals-detail-auth-settings" title="abrir Settings para regenerar a chave">' + _ic('settings', 12, true) + 'OPEN SETTINGS</button>';
          const authCta = document.getElementById('rentals-detail-auth-settings');
          if (authCta) authCta.addEventListener('click', function() { openSettingsModal(); });
        } else {
          authBanner.hidden = true;
          authBanner.innerHTML = '';
        }
      }
      // Auto-exclusion feedback (Issue #110): ONLY the detail call that
      // PERFORMED the exclusion shows the banner + toast and pre-adds the
      // card to the AUTO-EXCLUSÕES section — reopening an already-excluded
      // rig never re-fires (auto_excluded_now is false then). The banner
      // was already hidden at the top of this function.
      if (autoExBanner && data.auto_excluded_now) {
        const rule = data.auto_exclude_rule || {};
        const nAlert = Number(data.auto_exclude_alert_dispatched) || 0;
        const ruleStr = 'floor ' + escapeHtml(String(rule.grade_floor || 'F')) +
          ' · mín ' + escapeHtml(String(rule.min_samples != null ? rule.min_samples : 2));
        // The exact ledger row the AUTO-EXCLUSÕES section shows — also feeds
        // the undo button's rig id (Issue #117).
        const entry = data.auto_exclude_entry;
        const bannerRigId = entry && entry.rig_id != null ? String(entry.rig_id)
          : (data.detail && data.detail.rig && data.detail.rig.id != null
             ? String(data.detail.rig.id) : '');
        autoExBanner.hidden = false;
        autoExBanner.innerHTML =
          '<span class="rentals-detail__autoex-icon">' + _ic('robot', 12) + '</span>' +
          '<div class="rentals-detail__autoex-body">' +
          '<strong>AUTO-EXCLUSÃO DISPARADA</strong>' +
          '<div class="rentals-detail__autoex-sub">régua vigente: ' + ruleStr +
          (nAlert ? ' · alerta webhook/push enviado' : ' · sem canal de alerta configurado (Settings → alertas)') +
          '</div></div>' +
          (bannerRigId
            ? '<button type="button" class="rentals-detail__autoex-btn" id="rentals-detail-autoex-undo" title="desfazer a auto-exclusão e restaurar o rig">↩ DESFAZER</button>'
            : '');
        showToast('success', 'Rig auto-excluído por sub-entrega' + (nAlert ? ' — alerta enviado' : ''));
        // Pre-add the card to the AUTO-EXCLUSÕES section (same local) —
        // dedup by rig_id so a stale entry from an earlier fetch never
        // duplicates. The entry is the exact ledger row the section shows.
        if (entry && entry.rig_id != null && _rentalsData) {
          const ax = (_rentalsData.auto_exclusions = _rentalsData.auto_exclusions || {});
          ax.exclusions = ax.exclusions || [];
          ax.exclusions = ax.exclusions.filter(function (x) {
            return String(x.rig_id) !== String(entry.rig_id);
          });
          ax.exclusions.unshift(entry);
          ax.count = ax.exclusions.length;
          _renderRentalsAutoExclusions();
        }
        // Undo (Issue #117): restaura o rig com confirmação — o backend
        // remove das DUAS blacklists e marca o veredito REVOGADA no ledger
        // (remove_rig_from_blacklist); o detail re-abre sem o banner e o
        // trust re-renderiza sem o estado auto-excluído. Re-exclusão
        // automática volta se o histórico de entrega continuar ruim.
        const undoBtn = document.getElementById('rentals-detail-autoex-undo');
        if (undoBtn && bannerRigId) {
          undoBtn.addEventListener('click', async () => {
            if (!window.confirm('Restaurar o rig ' + bannerRigId + '? A auto-exclusão será revogada — se a entrega continuar ruim, o piloto re-exclui automaticamente.')) return;
            try {
              const r = await authFetch('/api/rentals/rig/blacklist', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ rig_id: bannerRigId }),
              });
              if (!r.ok) return;
              showToast('success', 'Rig ' + bannerRigId + ' restaurado — auto-exclusão revogada');
              // Re-open so trust/blacklist re-render fresh (banner resets).
              openRentalDetail(id, provider);
            } catch (e) { /* fail-closed */ }
          });
        }
      }
      const d = data.detail || {};
      const g = data.graph || {};
      const lg = data.log || {};
      const market = data.market || {};         // cheapest live price (sats/TH/h)
      const rigHistory = data.rig_history || []; // same-rig past rentals
      const title = document.getElementById('rentals-detail-title');
      if (title) title.textContent = (provider === 'braiins' ? 'Braiins contract #' : 'MRR rental #') + id;
      const grid = document.getElementById('rentals-detail-grid');
      const hr = d.hashrate || {};
      const rows = [
        ['Owner', d.owner || '—'],
        ['Renter', d.renter || '—'],
        ['Advertised', hr.advertised ? (hr.advertised.nice || hr.advertised.hash || '—') : '—'],
        ['Average', hr.average ? (hr.average.nice || '—') + (hr.average.percent != null ? ' (' + hr.average.percent + '%)' : '') : '—'],
        ['Pago', _rentalRawPriceStr(d.price)],
        ['Length', d.length != null ? d.length + 'h' : '—'],
        ['Rig', d.rig && d.rig.name ? d.rig.name : '—'],
        ['Region', d.rig && d.rig.region ? d.rig.region : '—'],
        ['Start', d.start || '—'],
        ['End', d.end || '—'],
      ];
      grid.innerHTML = rows.map(x => '<div class="rentals-detail__row"><span>' + escapeHtml(x[0]) + '</span><strong>' + escapeHtml(String(x[1])) + '</strong></div>').join('');
      // Performance verdict — how THIS rental delivered vs what was paid, so
      // the operator can compare rigs/providers before renting again.
      const perfEl = document.getElementById('rentals-detail-perf');
      if (perfEl) {
        const adv = hr.advertised, avg = hr.average;
        // Braiins supplies a normalized Bitcoin contract, not an MRR rig record.
        const modelEligible = (provider === 'braiins' && data.provider === 'braiins') ||
          (d.rig && typeof d.rig.type === 'string' && d.rig.type.trim().toLowerCase() === 'sha256');
        const advTh = modelEligible && adv ? _mrToTh(adv.hash, adv.type) : null;
        const avgTh = modelEligible && avg ? _mrToTh(avg.hash, avg.type) : null;
        const pct = avg && avg.percent != null ? parseFloat(avg.percent)
          : (avgTh && advTh ? (avgTh / advTh) * 100 : null);
        const lenH = d.length != null ? parseFloat(d.length) : 0;
        const paidSats = _rentalPaymentSats(d.price);
        const perf = data.perf || d.perf || {};
        // Braiins duration is rounded for display; its series work is not.
        const delivered = provider === 'braiins' && data.provider === 'braiins' &&
          Number.isFinite(perf.delivered_thh) && perf.delivered_thh >= 0
          ? perf.delivered_thh : _rentalWorkThh(avgTh, lenH);
        const costPerThHour = _rentalUnitCost(paidSats, delivered);
        // Backend pre-computes analytics for BOTH providers (Braiins from the
        // speed series, MRR from the raw detail) — prefer those so the banner
        // renders even when the series is empty or sparse.
        const avgThFinal = avgTh == null ? null : (Object.prototype.hasOwnProperty.call(perf, 'avg_th') ? perf.avg_th : avgTh);
        const pctFinal = perf.percent != null ? perf.percent : pct;
        const costFinal = paidSats == null || !delivered ? null : (Object.prototype.hasOwnProperty.call(perf, 'cost_sats_per_thh') ? (Number.isFinite(perf.cost_sats_per_thh) ? perf.cost_sats_per_thh : null) : costPerThHour);
        const deliveredFinal = delivered == null ? null : (Object.prototype.hasOwnProperty.call(perf, 'delivered_thh') ? (Number.isFinite(perf.delivered_thh) ? perf.delivered_thh : null) : delivered);
        let cls = '', verdict = '—';
        if (pctFinal != null) {
          cls = pctFinal >= 95 ? 'is-good' : (pctFinal >= 80 ? 'is-warn' : 'is-bad');
          verdict = pctFinal.toFixed(1) + '% of advertised';
        }
        // VS MARKET — effective cost vs the cheapest live rental price today
        // (negative % = this rental was cheaper than renting again now).
        let mktVal = '—', mktCls = '', mktTitle = '';
        if (market.available && market.price_sats_per_thh != null && costFinal != null) {
          const diff = ((costFinal - market.price_sats_per_thh) / market.price_sats_per_thh) * 100;
          mktCls = diff <= 0 ? 'is-good' : 'is-bad';
          mktVal = (diff <= 0 ? '−' : '+') + Math.abs(diff).toFixed(0) + '% vs mkt';
          mktTitle = 'market ' + market.price_sats_per_thh.toFixed(2) + ' sats/TH/h (' + (market.provider || '') + ')';
        }
        // P/L — the economic verdict: expected GROSS yield (network hashrate)
        // vs what was paid, computed server-side. Negative = this rental paid
        // more than the hashrate produced at current difficulty.
        const pl = data.pl || {};
        let yieldVal = '—', plVal = '—', plCls = '', plTitle = '';
        if (paidSats != null && delivered != null && Number.isFinite(pl.expected_yield_sats_per_thh)) {
          yieldVal = Number(pl.expected_yield_sats_per_thh).toFixed(2) + ' st/TH·h';
        }
        if (paidSats != null && delivered != null && pl.available !== false && Number.isFinite(pl.pl_sats)) {
          const sign = pl.pl_sats >= 0 ? '+' : '';
          plVal = sign + Number(pl.pl_sats).toFixed(0) + ' sats';
          plCls = pl.pl_sats >= 0 ? 'is-good' : 'is-bad';
          plTitle = pl.pl_pct != null
            ? 'yield vs cost: ' + (pl.pl_sats >= 0 ? '+' : '') + Number(pl.pl_pct).toFixed(1) + '% (gross yield, no pool fee)'
            : 'expected gross yield vs cost';
        }
        const cells = [
          { l: 'PERFORMANCE', v: verdict, c: cls },
          { l: 'AVG / ADVERTISED', v: (avgThFinal != null ? fmt.hashrate(avgThFinal * 1e12) : '—') + ' / ' + (advTh != null ? fmt.hashrate(advTh * 1e12) : '—'), c: '' },
          { l: 'COST (PROVIDER AVG)', v: costFinal != null ? costFinal.toFixed(2) + ' sats/TH/h' : '—', c: '', t: 'Unit cost uses provider-reported average hashrate and duration; destination-pool observations are separate sampled evidence and may have an unknown averaging window.' },
          { l: 'YIELD (exp)', v: yieldVal, c: '', t: 'expected GROSS yield of 1 TH·h at the current network hashrate (before pool fee)' },
          { l: 'DELIVERED', v: deliveredFinal != null ? deliveredFinal.toFixed(0) + ' TH·h' : '—', c: '' },
          { l: 'P/L', v: plVal, c: plCls, t: plTitle },
          { l: 'VS MARKET', v: mktVal, c: mktCls, t: mktTitle },
        ];
        perfEl.innerHTML = cells.map(c =>
          '<div class="rentals-perf__cell' + (c.c ? ' ' + escapeHtml(c.c) : '') + '"' + (c.t ? ' title="' + escapeHtml(c.t) + '"' : '') + '><span class="rentals-perf__label">' + escapeHtml(c.l) + '</span><strong>' + escapeHtml(String(c.v)) + '</strong></div>'
        ).join('');
      }
      // RIG TRUST (CFO) — grade A-F + score + consistency for THIS rig, with
      // a one-click blacklist button so bad performers are excluded everywhere.
      const trustEl = document.getElementById('rentals-detail-trust');
      const rigId = (d.rig && d.rig.id != null) ? String(d.rig.id) : null;
      if (trustEl) {
        const ra = data.rig_analysis || {};
        const trust = ra.trust || {};
        // Auto-excluded (grade-F streak) counts as blacklisted for the UI —
        // the verdict distinguishes AUTO from manual so the CFO knows why.
        const bl = !!ra.blacklisted;
        const autoBl = !!ra.auto_blacklisted;
        const grade = trust.grade;
        if (rigId && (trust.samples > 0 || bl)) {
          trustEl.hidden = false;
          const sum = ra.summary || {};
          const gCls = grade || '';
          const gradeHtml = grade
            ? '<span class="rentals-trust__badge rentals-trust__badge--' + escapeHtml(gCls) + '">GRADE ' + escapeHtml(gCls) + ' · ' + escapeHtml(String(trust.label || '')) + '</span>'
            : '<span class="rentals-trust__badge">NO TRACK RECORD YET</span>';
          const trend = sum.trend_pct;
          const trendStr = trend == null ? '—'
            : (trend >= 0 ? '▲ ' : '▼ ') + Math.abs(trend).toFixed(1) + '%';
          const cells = [
            { l: 'RIG TRUST', v: gradeHtml, cls: '' },
            { l: 'SCORE', v: trust.score != null ? trust.score.toFixed(1) + ' / 100' : '—', cls: gCls },
            { l: 'MEDIAN DELIVERY', v: trust.median_pct != null ? trust.median_pct.toFixed(1) + '%' : '—', cls: '' },
            { l: 'WORST DELIVERY', v: trust.worst_pct != null ? trust.worst_pct.toFixed(1) + '%' : '—', cls: '' },
            { l: 'CONSISTENCY (MAD)', v: trust.mad_pct != null ? '±' + trust.mad_pct.toFixed(1) + '%' : '—', cls: '' },
            { l: 'SAMPLES', v: trust.samples != null ? trust.samples : '—', cls: '' },
            { l: 'AVG COST', v: sum.cost_avg_sats_thh != null ? sum.cost_avg_sats_thh.toFixed(1) + ' st/TH·h' : '—', cls: '' },
            { l: 'TREND (last 3)', v: trendStr, cls: trend == null ? '' : (trend >= 0 ? 'is-good' : 'is-bad') },
          ];
          let verdict = '', vCls = '';
          if (autoBl) {
            verdict = '🤖 AUTO-EXCLUÍDO: 2+ amostras com grade F (under-delivery). Restaure para ver de novo — re-exclui enquanto o histórico de entrega não melhora.';
            vCls = 'rentals-trust__verdict--bad';
          } else if (bl) {
            verdict = '⛔ Este rig está na sua BLACKLIST — não alugue de novo.';
            vCls = 'rentals-trust__verdict--bad';
          } else if (grade === 'A' || grade === 'B') {
            verdict = '✓ Rig confiável — consistente nas entregas. Pode alugar de novo.';
            vCls = 'rentals-trust__verdict--good';
          } else if (grade === 'C') {
            verdict = '⚠ Rig mediano — entregas inconsistentes. Compare com o track record antes de alugar.';
            vCls = 'rentals-trust__verdict--warn';
          } else if (grade === 'D' || grade === 'F') {
            verdict = '⛔ Rig ruim — entrega bem abaixo do anunciado. Considere excluir (blacklist).';
            vCls = 'rentals-trust__verdict--bad';
          } else {
            verdict = 'Sem histórico suficiente deste rig — colete mais amostras antes de confiar.';
          }
          const btn = bl
            ? '<button type="button" class="rentals-trust__btn rentals-trust__btn--restore" id="rentals-trust-toggle">' + _ic('check', 12, true) + 'RESTAURAR RIG</button>'
            : '<button type="button" class="rentals-trust__btn" id="rentals-trust-toggle">' + _ic('ban', 12, true) + 'EXCLUIR RIG (BLACKLIST)</button>';
          trustEl.innerHTML =
            '<div class="rentals-trust__cells">' + cells.map(c =>
              '<div class="rentals-trust__cell"><span class="rentals-trust__label">' + escapeHtml(c.l) + '</span><span class="rentals-trust__value' + (c.cls ? ' rentals-trust__value--' + escapeHtml(c.cls) : '') + '">' + escapeHtml(c.v) + '</span></div>'
            ).join('') + '</div>' +
            '<div class="rentals-trust__verdict ' + vCls + '">' + verdict + '</div>' +
            '<div class="rentals-trust__actions">' + btn + '</div>';
          const toggle = document.getElementById('rentals-trust-toggle');
          if (toggle) toggle.addEventListener('click', async () => {
            try {
              const r = await authFetch('/api/rentals/rig/blacklist', {
                method: bl ? 'DELETE' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ rig_id: rigId }),
              });
              if (!r.ok) return;
              // Re-open the detail so trust/blacklist re-render fresh.
              openRentalDetail(id, provider);
            } catch (e) { /* fail-closed */ }
          });
        } else {
          // Braiins contracts carry no rig identity → no delivery track
          // record. The speed series yields a STABILITY signal (CV) — show it
          // instead of a dead 'NO DATA' box.
          const stab = data.stability || {};
          if (stab && stab.cv_pct != null) {
            trustEl.hidden = false;
            const stCls = stab.grade === 'STABLE' ? 'is-good' : (stab.grade === 'MODERATE' ? 'is-warn' : 'is-bad');
            const stabCells = [
              { l: 'STABILITY', v: '<span class="rentals-trust__badge rentals-trust__badge--' + escapeHtml(String(stab.grade)) + '">' + escapeHtml(String(stab.grade)) + '</span>', cls: '' },
              { l: 'CV (SPEED)', v: Number(stab.cv_pct).toFixed(1) + '%', cls: stCls },
              { l: 'AVG SPEED', v: stab.mean_ph != null ? Number(stab.mean_ph).toFixed(1) + ' PH/s' : '—', cls: '' },
              { l: 'MIN–MAX', v: (stab.min_ph != null && stab.max_ph != null) ? Number(stab.min_ph).toFixed(1) + '–' + Number(stab.max_ph).toFixed(1) + ' PH' : '—', cls: '' },
              { l: 'SAMPLES', v: stab.label === 'NO DATA' ? '—' : 'series points', cls: '' },
            ];
            trustEl.innerHTML =
              '<div class="rentals-trust__cells">' + stabCells.map(c =>
                '<div class="rentals-trust__cell"><span class="rentals-trust__label">' + escapeHtml(c.l) + '</span><span class="rentals-trust__value' + (c.cls ? ' rentals-trust__value--' + escapeHtml(c.cls) : '') + '">' + escapeHtml(c.v) + '</span></div>'
              ).join('') + '</div>' +
              '<div class="rentals-trust__verdict">Contratos Braiins não expõem identidade de rig — a estabilidade vem da série de speed. CV &lt; 5% = previsível; &gt; 15% = arriscado.</div>';
          } else {
            trustEl.hidden = true;
          }
        }
      }
      // RIG TRACK RECORD — histórico de % por rig (same-rig past rentals) so
      // the operator can judge this rig's consistency before renting again.
      const rigEl = document.getElementById('rentals-detail-rig');
      if (rigEl) {
        if (!rigHistory.length) {
          if (_rentalsRigChart) { _rentalsRigChart.destroy(); _rentalsRigChart = null; }
          rigEl.hidden = true;
        } else {
          rigEl.hidden = false;
          // Entries WITH a measured percent only — labels and bars must come
          // from the SAME filtered list so null-percent rentals never shift
          // a bar off its label.
          const chartRows = rigHistory.filter(h => h.percent != null).slice(0, 8);
          const pcts = chartRows.map(h => h.percent);
          const avg = pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null;
          const best = pcts.length ? Math.max.apply(null, pcts) : null;
          const worst = pcts.length ? Math.min.apply(null, pcts) : null;
          const rigName = (d.rig && d.rig.name) || '';
          const rows = rigHistory.slice(0, 8).map(h => {
            const p = h.percent;
            const pCls = p == null ? '' : (p >= 95 ? 'is-good' : (p >= 80 ? 'is-warn' : 'is-bad'));
            const pStr = p != null ? p.toFixed(1) + '%' : '—';
            const costStr = h.cost_sats_per_thh != null ? Number(h.cost_sats_per_thh).toFixed(0) + ' st' : '—';
            return '<div class="rentals-rig__row"><span class="rentals-rig__id">#' + escapeHtml(String(h.id)) + '</span>' +
              '<span class="rentals-rig__date">' + escapeHtml(String(h.start || '—')) + '</span>' +
              '<span class="rentals-rig__cost">' + escapeHtml(costStr) + '</span>' +
              '<span class="rentals-rig__pct ' + pCls + '">' + escapeHtml(pStr) + '</span></div>';
          }).join('');
          rigEl.innerHTML =
            '<div class="rentals-rig__head">RIG TRACK RECORD' +
            (rigName ? ' · ' + escapeHtml(rigName) : '') +
            ' <span class="rentals-rig__sum">' + rigHistory.length + ' prior · avg ' +
            (avg != null ? avg.toFixed(1) + '%' : '—') +
            (best != null ? ' · best ' + best.toFixed(1) + '%' : '') +
            (worst != null ? ' · worst ' + worst.toFixed(1) + '%' : '') + '</span></div>' +
            (pcts.length >= 2 ? '<div class="rentals-rig__chart"><canvas id="rentals-rig-chart"></canvas></div>' : '') +
            '<div class="rentals-rig__rows">' + rows + '</div>';
          // Mini bar chart of % per prior rental (green/amber/red by band).
          if (pcts.length >= 2 && typeof Chart !== 'undefined') {
            const c2 = document.getElementById('rentals-rig-chart');
            if (c2) {
              if (_rentalsRigChart) { _rentalsRigChart.destroy(); _rentalsRigChart = null; }
              _rentalsRigChart = new Chart(c2.getContext('2d'), {
                type: 'bar',
                data: {
                  labels: chartRows.map(h => '#' + h.id),
                  datasets: [{
                    label: '% of advertised',
                    data: pcts,
                    backgroundColor: pcts.map(p => p >= 95 ? 'rgba(0,200,83,0.55)' : (p >= 80 ? 'rgba(255,160,0,0.55)' : 'rgba(255,23,68,0.55)')),
                    borderWidth: 0,
                  }]
                },
                options: {
                  responsive: true, maintainAspectRatio: false,
                  plugins: { legend: { display: false } },
                  scales: {
                    y: { min: 0, max: 110, ticks: { color: cssVar('--text-tertiary'), font: { size: 8 }, callback: function (v) { return v + '%'; } }, grid: { color: 'rgba(94,89,82,0.12)' } },
                    x: { ticks: { color: cssVar('--text-tertiary'), font: { size: 8 } }, grid: { display: false } }
                  }
                }
              });
            }
          }
        }
      }
      // Graph
      const bars = g.chartdata && g.chartdata.bars ? g.chartdata.bars : null;
      if (typeof Chart !== 'undefined') {
        const canvas = document.getElementById('rentals-detail-chart');
        if (canvas) {
          if (_rentalsDetailChart) { _rentalsDetailChart.destroy(); _rentalsDetailChart = null; }
          const labels = [];
          const values = [];
          if (bars && typeof bars === 'string') {
            // MRR format: "[[ts,hash],...]" (ms, hashrate in H/s)
            const m = bars.match(/\[(\d+),([^\]]+)\]/g) || [];
            m.slice(0, 120).forEach(pair => {
              const mm = pair.match(/\[(\d+),([^\]]+)\]/);
              if (mm) { labels.push(new Date(Number(mm[1])).toLocaleTimeString()); values.push(Number(mm[2]) / 1e12); }
            });
          } else if (Array.isArray(g.points)) {
            // Braiins contract speed comes in PH/s — normalize to TH/s so the
            // dataset matches the MRR bars (both plotted as hashrate TH/s).
            g.points.slice(0, 120).forEach(p => {
              // Accept seconds OR millisecond unix timestamps.
              let t = Number(p.ts);
              if (isFinite(t) && t > 0) {
                if (t < 1e12) t = t * 1000;  // seconds → ms
                labels.push(new Date(t).toLocaleTimeString());
              } else {
                labels.push('');
              }
              values.push(p.speed_ph != null ? p.speed_ph * 1000 : 0);
            });
          }
          if (values.length) {
            _rentalsDetailChart = new Chart(canvas.getContext('2d'), {
              type: 'line',
              data: { labels, datasets: [{ label: 'hashrate TH/s', data: values, borderColor: 'rgb(6,214,240)', backgroundColor: 'rgba(6,214,240,0.08)', tension: 0.4, pointRadius: 0, fill: true }] },
              options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
            });
          }
        }
      }
      // Log
      const logEl = document.getElementById('rentals-detail-log');
      if (logEl) {
        const items = (lg.rental_log || []).slice(0, 10);
        logEl.innerHTML = items.length
          ? items.map(l => '<div class="rentals-detail__log-item">' + escapeHtml(l.msg || '') + '</div>').join('')
          : '<div class="rentals-detail__log-item">no log entries</div>';
      }
      panel.hidden = false;
      _loadRentalEvidence(evidenceContext);
    } catch (e) { /* fail-closed: keep panel hidden */ }
  }

  function _initRentalsPanel() {
    const refresh = document.getElementById('rentals-refresh');
    if (refresh) refresh.addEventListener('click', () => {
      _rentalsLoaded = false;
      // Same shimmer as the first-activation skeleton — the table refreshes
      // under an overlay instead of flashing the stale rows.
      skelRefresh(document.getElementById('rentals-panel'), 'table', loadRentals());
    });
    // CFO: CSV export of the full rental ledger (portfólio + track record).
    // Shared downloader — mode 'simple' (default) or 'analysis' (Controle de
    // Rendimento: refund due, spread, real loss, sellers to blacklist).
    async function _downloadRentalsExport(mode, filename) {
      try {
        const q = mode === 'analysis' ? '?mode=analysis' : '';
        const r = await authFetch('/api/rentals/export' + q);
        if (!r.ok) return;
        const blob = await r.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
      } catch (e) { /* fail-closed */ }
    }
    const exportBtn = document.getElementById('rentals-export');
    if (exportBtn) exportBtn.addEventListener('click', () => _downloadRentalsExport('simple', 'rentals.csv'));
    const exportAnalysisBtn = document.getElementById('rentals-export-analysis');
    if (exportAnalysisBtn) exportAnalysisBtn.addEventListener('click', () => _downloadRentalsExport('analysis', 'rentals_analysis.csv'));
    const closeBtn = document.getElementById('rentals-detail-close');
    if (closeBtn) closeBtn.addEventListener('click', () => {
      const p = document.getElementById('rentals-detail');
      if (p) p.hidden = true;
      _rentalsDetailGeneration++;
      _rentalsEvidenceGeneration++;
      _rentalsEvidenceContext = null;
    });
    const evidenceForm = document.getElementById('rentals-evidence-form');
    if (evidenceForm) evidenceForm.addEventListener('submit', _saveRentalEvidence);
    const evidenceRefresh = document.getElementById('rentals-evidence-refresh');
    if (evidenceRefresh) evidenceRefresh.addEventListener('click', () => {
      if (_rentalsEvidenceContext) _loadRentalEvidence(_rentalsEvidenceContext);
    });
    const evidenceRemove = document.getElementById('rentals-evidence-remove');
    if (evidenceRemove) evidenceRemove.addEventListener('click', _removeRentalEvidence);
    const evidenceExport = document.getElementById('rentals-evidence-export');
    if (evidenceExport) evidenceExport.addEventListener('click', _exportRentalEvidence);
    ['rentals-evidence-duration', 'rentals-evidence-gap'].forEach(id => {
      const input = document.getElementById(id);
      if (input) input.addEventListener('input', () => {
        const gap = document.getElementById('rentals-evidence-gap');
        if (gap) gap.setCustomValidity('');
      });
    });
    const filters = document.querySelectorAll('[data-rentals-filter]');
    filters.forEach(chip => {
      chip.addEventListener('click', () => {
        _setRentalsFilter(chip.getAttribute('data-rentals-filter') || 'active');
        renderRentals();
      });
    });
    // Click-first: strip cards switch the list tab (same data-rentals-filter
    // attribute as the chips — one handler set covers both).
    // (already covered by the querySelectorAll above — strip cards carry the
    // same attribute; nothing extra needed.)
    // CFO: "hide bad rigs" re-renders the list live when toggled.
    const hideBad = document.getElementById('rentals-hide-bad');
    if (hideBad) hideBad.addEventListener('change', renderRentals);
    // CFO: portfolio series bucket toggle (week/month) — re-fetches the
    // server-side aggregation from the local rental_history.
    document.querySelectorAll('[data-series-bucket]').forEach(b =>
      b.addEventListener('click', () =>
        setRentalsSeriesBucket(b.getAttribute('data-series-bucket') || 'week')));
    const list = document.getElementById('rentals-list');
    if (list) list.addEventListener('click', (e) => {
      const item = e.target.closest ? e.target.closest('.rentals-item') : null;
      if (!item) return;
      const id = item.getAttribute('data-rental-id');
      const provider = _rentalsFilter === 'contracts' ? 'braiins' : 'mrr';
      if (id) openRentalDetail(id, provider);
    });
    // Click-first: recommendation cards + heatmap cells → rig track record.
    const reco = document.getElementById('rentals-reco-cards');
    if (reco) reco.addEventListener('click', (e) => {
      const card = e.target.closest ? e.target.closest('.rentals-reco__card') : null;
      if (!card) return;
      openRigTrackRecord(card.getAttribute('data-rig-id'), card.getAttribute('data-rig-name'));
    });
    // Pilot's AVOID cards: the BLACKLISTAR button accepts the suggestion in
    // one click (POST blacklist → re-render: the card disappears and the
    // accepted ledger gains the entry). Card body still opens the track
    // record. Delegated — the cards are dynamic innerHTML.
    const avoidCards = document.getElementById('rentals-avoid-cards');
    if (avoidCards) avoidCards.addEventListener('click', async (e) => {
      const bl = e.target.closest ? e.target.closest('.rentals-reco__blacklist') : null;
      if (bl) {
        e.stopPropagation();
        const rid = bl.getAttribute('data-rig-id');
        if (!rid) return;
        bl.disabled = true;
        bl.textContent = '…';
        try {
          const r = await authFetch('/api/rentals/rig/blacklist', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rig_id: rid }),
          });
          if (r.ok) loadRentals();  // avoid shrinks, accepted grows
          else { bl.disabled = false; bl.innerHTML = _ic('ban', 12, true) + 'BLACKLISTAR'; }
        } catch (err) {
          // Fail-closed, but never leave the button stuck on '…'.
          bl.disabled = false;
          bl.innerHTML = _ic('ban', 12, true) + 'BLACKLISTAR';
        }
        return;
      }
      const card = e.target.closest ? e.target.closest('.rentals-reco__card--avoid') : null;
      if (card) openRigTrackRecord(card.getAttribute('data-rig-id'), card.getAttribute('data-rig-name'));
    });
    // Accepted-recommendation cards (dynamic innerHTML — delegated listener)
    // → rig track record modal, same flow as the reco cards.
    const accepted = document.getElementById('rentals-accepted-list');
    if (accepted) accepted.addEventListener('click', (e) => {
      const card = e.target.closest ? e.target.closest('.rentals-accepted__card') : null;
      if (!card) return;
      openRigTrackRecord(card.getAttribute('data-rig-id'), card.getAttribute('data-rig-name'));
    });
    // Auto-exclusion history cards (dynamic innerHTML — delegated listener)
    // → rig track record modal, same flow as the accepted cards.
    const autoex = document.getElementById('rentals-autoex-list');
    if (autoex) autoex.addEventListener('click', (e) => {
      const card = e.target.closest ? e.target.closest('.rentals-autoex__card') : null;
      if (!card) return;
      openRigTrackRecord(card.getAttribute('data-rig-id'), card.getAttribute('data-rig-name'));
    });
    const heatmap = document.getElementById('rentals-heatmap-grid');
    if (heatmap) heatmap.addEventListener('click', (e) => {
      const cell = e.target.closest ? e.target.closest('.rentals-heatmap__cell') : null;
      if (!cell) return;
      openRigTrackRecord('', cell.getAttribute('data-rig-name'));
    });
    // Worst-rig leaderboard rows (dynamic innerHTML — delegated listener)
    // → rig track record modal, same as the reco cards.
    const worst = document.getElementById('rentals-worst-list');
    if (worst) worst.addEventListener('click', (e) => {
      const row = e.target.closest ? e.target.closest('.rentals-worst__row') : null;
      if (!row) return;
      openRigTrackRecord(row.getAttribute('data-rig-id'), row.getAttribute('data-rig-name'));
    });
    // Rank cells are rendered AFTER _initRentalsPanel (dynamic innerHTML) so
    // they need a delegated listener — the static [data-rentals-filter] bind
    // above only covers chips + strip cards that exist at boot.
    const rankGrid = document.getElementById('rentals-rank-grid');
    if (rankGrid) rankGrid.addEventListener('click', (e) => {
      const cell = e.target.closest ? e.target.closest('.rentals-rank__cell') : null;
      if (!cell) return;
      const tab = cell.getAttribute('data-rentals-filter');
      if (tab) {
        _setRentalsFilter(tab);
        renderRentals();
      }
    });
    // Expiring rows + drill-down rows → rental detail (same provider logic).
    const expiring = document.getElementById('rentals-expiring-list');
    if (expiring) expiring.addEventListener('click', (e) => {
      const row = e.target.closest ? e.target.closest('.rentals-expiring__row') : null;
      if (!row) return;
      const id = row.getAttribute('data-rental-id');
      if (id) openRentalDetail(id, 'mrr');
    });
    const drill = document.getElementById('rentals-drill-body');
    if (drill) drill.addEventListener('click', (e) => {
      const row = e.target.closest ? e.target.closest('.rentals-drill__row') : null;
      if (!row) return;
      const id = row.getAttribute('data-rental-id');
      const provider = row.getAttribute('data-provider') || 'mrr';
      if (id) openRentalDetail(id, provider);
    });
    // Backtest modal.
    const backtestBtn = document.getElementById('rentals-backtest');
    if (backtestBtn) backtestBtn.addEventListener('click', openBacktestModal);
    const backtestRun = document.getElementById('backtest-run');
    if (backtestRun) backtestRun.addEventListener('click', runBacktest);
    // Deep-link: #rentals?detail=<id>&provider=mrr opens the panel + detail.
    const applyRentalsHash = () => {
      const m = /^#rentals(?:\?(.*))?$/.exec(window.location.hash || '');
      if (!m) return;
      activateModule('rentals');
      const q = new URLSearchParams(m[1] || '');
      const did = q.get('detail');
      const prov = q.get('provider') || 'mrr';
      if (did) setTimeout(() => openRentalDetail(did, prov), 600);
    };
    applyRentalsHash();
    window.addEventListener('hashchange', applyRentalsHash);
    // ⚡ COMPRAR HASHRATE — Braiins spot (real money, typed confirmation).
    const buyBtn = document.getElementById('rentals-buy');
    if (buyBtn) buyBtn.addEventListener('click', openBraiinsBuyModal);
  }
  // ══════════════════════════════════════════════════════════════════════
  // Admin / CFO / CRO — domínio extraído de `40-app-logic.js`
  // ══════════════════════════════════════════════════════════════════════
  // RFC 478 (Issue 518). Movimento MECÂNICO: nenhum nome, id de DOM, contrato
  // de fetch, formato de payload ou ordem de execução mudou — as 1.057 linhas
  // abaixo foram recortadas verbatim.
  //
  // ⚠️ DIFERENTE DO MARKET E DO RENTALS: este cluster NÃO contém só
  // declarações. Quatro statements executam na avaliação do script (perto do
  // fim): o listener delegado de `#admin-panel` (change → filtros do audit) e
  // os `click` de `#admin-audit-csv`, `#admin-funnel-csv` e
  // `#admin-refresh-btn`. Verificado: nenhum deles depende de ordem em relação
  // aos outros listeners do IIFE, e `static/app.js` é carregado com `defer`
  // (o DOM já está parseado quando qualquer fragmento roda), então rodar mais
  // tarde dentro do MESMO IIFE sincrono não altera o resultado. A cobertura
  // disso é o e2e: `admin-audit.spec.js` exercita `#admin-audit-tenant` /
  // `#admin-audit-verdict` / `#admin-audit-csv` e `conversion-admin.spec.js`
  // clica `#admin-refresh-btn`.
  //
  // Contrato de estado: TODAS as declarações deste bloco (`_adminLoaded`,
  // `_adminAuditDecisions`, `_adminAuditChart`, `_adminAnalyticsCharts`,
  // `_adminMetricsChart`, `_adminErrorChart`, `_adminFunnelTrendChart`,
  // `_auditFilterHost`, `auditCsvBtn`, `funnelCsvBtn`, `adminRefreshBtn`) foram
  // verificadas: nenhuma é referenciada fora daqui, então não há leitura em TDZ
  // por rodar mais tarde.
  //
  // Ponto de toque de fora: `fetchAdminData()` na ativação do módulo `admin`
  // (dentro de `_doActivateModule`, que roda depois da avaliação do IIFE).
  //
  // Os builders puros do audit trail (`adminAuditIsoWeekKey`,
  // `buildAdminAuditWeekly`, `adminAuditVerdictMeta`, `buildAdminAnalyticsModel`
  // …) são ESPELHADOS em `tests/test_app_js_core.js`. Pelo padrão fixado na
  // Issue 515, a conversão para `loadFragment('47-admin.js')` é follow-up.
  // ══════════════════════════════════════════════════════════════════════

  let _adminLoaded = false;  // lazy: fetch once per session (admin-gated)

  // ── Admin (CFO/CRO) — pool health + PRO funnel + LTV/CAC ─────────────
  function _setAdminText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  // ── Admin audit trail — pure builders (mirrored in JS core tests) ─────
  // ISO week key in UTC (Monday-start, deterministic — no TZ drift).
  // ts <= 0 (missing/epoch) → '' so entries without a real date never
  // bucket into a fake '1970-W01' week (symmetric with the backend's
  // "ts=0 has no place in a windowed audit" rule).
  function adminAuditIsoWeekKey(ts) {
    const n = Number(ts);
    if (!isFinite(n) || n <= 0) return '';
    const d = new Date(n * 1000);
    if (isNaN(d.getTime())) return '';
    const day = (d.getUTCDay() + 6) % 7;         // Mon=0 … Sun=6
    const thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 3 - day));
    const firstThu = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
    const week = 1 + Math.round((thursday - firstThu) / (7 * 86400 * 1000));
    return thursday.getUTCFullYear() + '-W' + String(week).padStart(2, '0');
  }
  // decisions → weekly buckets {labels: ['2026-W31', …], counts: [n, …],
  // withoutDate: n}. Entries with ts<=0/null/garbage are NEVER dropped
  // silently (Issue #205 — honest telemetry): they surface as a counter the
  // chart renders as a "sem data" note instead of vanishing.
  function buildAdminAuditWeekly(decisions) {
    const buckets = {};
    let withoutDate = 0;
    (decisions || []).forEach(function (d) {
      const k = adminAuditIsoWeekKey(d && d.ts);
      if (!k) { withoutDate += 1; return; }
      buckets[k] = (buckets[k] || 0) + 1;
    });
    const labels = Object.keys(buckets).sort();
    return { labels: labels, counts: labels.map(function (k) { return buckets[k]; }), withoutDate: withoutDate };
  }
  // feature_alert (Issue #163) → safe banner payload {feature, count,
  // sharePct, minPct, active}; no HTML, numbers guarded against NaN.
  function buildFeatureAlert(featureAlert) {
    if (!featureAlert || featureAlert.share_pct == null) {
      return { active: false, feature: '', count: 0, sharePct: 0, minPct: 50 };
    }
    return {
      active: true,
      feature: String(featureAlert.feature || 'unknown'),
      count: Number(featureAlert.count) || 0,
      sharePct: Number(featureAlert.share_pct) || 0,
      minPct: Number(featureAlert.min_pct) || 50,
    };
  }
  // paywall_by_feature (Issue #158) → top-N display rows {feature, count,
  // pct} sorted desc; safe strings, no HTML.
  function buildFeatureBreakdown(paywallByFeature) {
    const rows = (paywallByFeature || []).map(function (f) {
      return { feature: f.feature || 'unknown', count: Number(f.count) || 0 };
    }).sort(function (a, b) { return b.count - a.count; });
    const total = rows.reduce(function (s, r) { return s + r.count; }, 0) || 1;
    return rows.map(function (r) {
      return { feature: r.feature, count: r.count, pct: Math.round(r.count / total * 100) };
    });
  }
  // cohort buckets (Issue #157) → rows for the LTV-real table: safe numbers,
  // no HTML, ready for innerHTML via escapeHtml on the render side.
  function _cohortNum(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  function buildCohortRows(cohorts) {
    return (cohorts || []).map(function (c) {
      return {
        month: c.cohort_month || '',
        subs: _cohortNum(c.subscriptions),
        renewals: _cohortNum(c.renewals),
        revenue: _cohortNum(c.revenue_usd),
        ltv: _cohortNum(c.ltv_usd),
        m1: _cohortNum(c.retention_m1_pct),
        m3: _cohortNum(c.retention_m3_pct),
        m6: _cohortNum(c.retention_m6_pct),
        m12: _cohortNum(c.retention_m12_pct),
      };
    });
  }
  // weekly funnel buckets (Issue #156) → trend series for the admin chart.
  function buildFunnelTrend(weekly) {
    const labels = [], paywall = [], convRate = [];
    (weekly || []).forEach(function (b) {
      labels.push(b.week || '');
      const s = b.stages || {};
      paywall.push(Number(s.paywall_view) || 0);
      convRate.push(b.conversion_rate_pct != null ? Number(b.conversion_rate_pct) : 0);
    });
    return { labels: labels, paywall: paywall, convRate: convRate };
  }
  // decisions → filtered by tenant + verdict ('all'/'' = no filter).
  function filterAdminAuditDecisions(decisions, tenant, verdict) {
    return (decisions || []).filter(function (d) {
      if (tenant && (d.tenant_id || 'default') !== tenant) return false;
      if (verdict && (d.verdict || 'unknown') !== verdict) return false;
      return true;
    });
  }
  // Verdict → CSS badge class + label (visual severity ladder).
  function adminAuditVerdictMeta(verdict) {
    const map = {
      improved: { cls: 'admin-audit__verdict--improved', label: 'IMPROVED' },
      worse: { cls: 'admin-audit__verdict--worse', label: 'WORSE' },
      same: { cls: 'admin-audit__verdict--same', label: 'SAME' },
      avoided: { cls: 'admin-audit__verdict--avoided', label: 'AVOIDED' },
      revoked: { cls: 'admin-audit__verdict--revoked', label: 'REVOKED' },
      no_before: { cls: 'admin-audit__verdict--mute', label: 'NO BEFORE' },
    };
    return map[verdict] || { cls: 'admin-audit__verdict--mute', label: String(verdict || 'unknown').toUpperCase() };
  }

  // Convert the protected analytics report into bounded chart/table series.
  // Kept pure so zero/partial payloads can be unit-tested without Chart.js.
  function buildAdminAnalyticsModel(report) {
    report = report || {};
    function safeCount(value) {
      const n = Number(value);
      return Number.isFinite(n) && n > 0 ? n : 0;
    }
    const usage = report.module_usage || {};
    const timing = report.module_time || {};
    const names = Array.from(new Set(Object.keys(usage).concat(Object.keys(timing))));
    const modules = names.map(function(name) {
      const time = timing[name] || {};
      return {
        name: name,
        accesses: safeCount(usage[name]),
        sessions: safeCount(time.sessions),
        totalSeconds: safeCount(time.total_seconds),
        avgSeconds: safeCount(time.avg_seconds),
      };
    }).sort(function(a, b) {
      return b.accesses - a.accesses || b.totalSeconds - a.totalSeconds || a.name.localeCompare(b.name);
    });
    const boots = (Array.isArray(report.boots_by_day) ? report.boots_by_day : []).map(function(point) {
      return { day: String(point.day || ''), boots: safeCount(point.boots) };
    }).filter(function(point) { return point.day; });
    const dau = Array.isArray(report.dau) ? report.dau : [];
    const wau = Array.isArray(report.wau) ? report.wau : [];
    const dropoff = report.dropoff || {};
    const bootTotal = safeCount(dropoff.boot_total != null ? dropoff.boot_total : report.boot_count);
    const withoutSwitch = Math.min(bootTotal, safeCount(dropoff.boot_without_switch));
    return {
      totalEvents: safeCount(report.total_events),
      bootCount: safeCount(report.boot_count),
      currentDau: dau.length ? safeCount(dau[dau.length - 1].users) : 0,
      currentWau: wau.length ? safeCount(wau[wau.length - 1].users) : 0,
      modules: modules,
      boots: boots,
      topModule: modules.length ? modules[0].name : '',
      dropoff: { withoutSwitch: withoutSwitch, navigated: Math.max(0, bootTotal - withoutSwitch), total: bootTotal },
    };
  }

  let _adminAuditDecisions = [];      // last payload (for client-side filters)
  let _adminAuditChart = null;        // Chart.js instance (destroy before recreate)
  let _adminAnalyticsCharts = {};
  let _adminAnalyticsRendered = false;

  let _adminRequestGeneration = 0;
  const _adminSources = ['sessions', 'conversion', 'rentals/accepted-recos', 'pool-metrics', 'docs-feedback', 'error-rate', 'degradation-rate', 'analytics'];
  const _adminEmptyLabels = {};

  function _restoreAdminEmptyLabels() {
    Object.keys(_adminEmptyLabels).forEach(id => _setAdminText(id, _adminEmptyLabels[id]));
  }

  function _markAdminUnavailable(sources) {
    const fields = {
      sessions: ['sessions', 'polls-per-sec', 'queue', 'workers', 'uptime', 'autoex-alerts'],
      conversion: ['drop-paywall-modal', 'drop-modal-checkout', 'drop-checkout-paid', 'conv-rate', 'funnel-sessions', 'funnel-session-conv', 'ltv', 'ltv-source', 'cac', 'ltv-cac', 'payback', 'cohort-source'],
      analytics: ['analytics-boots', 'analytics-dau', 'analytics-wau', 'analytics-modules', 'analytics-top-module'],
      'error-rate': ['err-total', 'err-peak', 'err-sentry'],
      'degradation-rate': ['deg-total', 'deg-peak', 'deg-state'],
    };
    const states = {
      conversion: ['admin-cohort-empty', 'admin-funnel-trend-empty'],
      'pool-metrics': ['admin-metrics-empty'],
      'error-rate': ['admin-error-rate-empty'],
      'degradation-rate': ['admin-deg-empty'],
    };
    sources.forEach(source => {
      (fields[source] || []).forEach(id => _setAdminText('admin-' + id, '—'));
      (states[source] || []).forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          if (!(id in _adminEmptyLabels)) _adminEmptyLabels[id] = el.textContent;
          el.hidden = false;
          el.textContent = 'Source unavailable: ' + source + '. Retry with Refresh.';
        }
      });
      if (source === 'conversion') {
        ['admin-funnel-list', 'admin-feature-list'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.innerHTML = '<li class="alert-empty">conversion source unavailable</li>';
        });
      }
      if (source === 'docs-feedback') {
        const wrap = document.getElementById('admin-docs-feedback');
        if (wrap) wrap.hidden = true;
      }
      if (source === 'rentals/accepted-recos') {
        ['admin-audit', 'admin-autoex'].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.hidden = true;
        });
        _adminAuditDecisions = [];
      }
      if (source === 'sessions') {
        const stall = document.getElementById('admin-stall');
        if (stall) { stall.hidden = true; stall.textContent = ''; }
      }
      if (source === 'degradation-rate') {
        const state = document.getElementById('admin-deg-state');
        if (state) state.className = 'kpi-card__value';
      }
    });
  }

  function resetAdminEvidence() {
    _adminRequestGeneration++;
    _adminLoaded = false;
    _renderAdmin({}, {}, {}, {}, {}, {}, {}, { error: 'Analytics not loaded for this session' });
    _markAdminUnavailable(_adminSources);
    _setAdminText('admin-gate-badge', 'unknown');
    const err = document.getElementById('admin-error');
    if (err) { err.hidden = true; err.textContent = ''; }
    const refresh = document.getElementById('admin-refresh-btn');
    if (refresh) { refresh.disabled = false; refresh.setAttribute('aria-busy', 'false'); }
  }

  async function fetchAdminData() {
    if (_adminLoaded) return;
    const generation = ++_adminRequestGeneration;
    const errEl = document.getElementById('admin-error');
    const gate = document.getElementById('admin-gate-badge');
    const refresh = document.getElementById('admin-refresh-btn');
    if (gate) gate.textContent = 'loading';
    if (errEl) { errEl.hidden = true; errEl.textContent = ''; }
    if (refresh) { refresh.disabled = true; refresh.setAttribute('aria-busy', 'true'); }
    _setAdminAnalyticsLoading(true);
    try {
      const paths = ['/api/admin/sessions', '/api/admin/conversion?weeks=8', '/api/admin/rentals/accepted-recos?limit=1000', '/api/admin/pool-metrics?hours=24', '/api/admin/docs-feedback', '/api/admin/error-rate?hours=24', '/api/admin/degradation-rate?hours=24', '/api/admin/analytics?days=30'];
      const results = await Promise.all(paths.map(async path => {
        try {
          const response = await fetch(path, { headers: { 'X-Requested-With': 'fetch' } });
          if (!response.ok) return { error: 'HTTP ' + response.status, status: response.status };
          const data = await response.json();
          if (!data || typeof data !== 'object' || Array.isArray(data) || data.error) return { error: 'invalid response' };
          return { data: data };
        } catch (e) { return { error: 'request failed' }; }
      }));
      if (generation !== _adminRequestGeneration) return;
      const restricted = results.some(result => result.status === 401 || result.status === 403);
      const unavailable = restricted ? _adminSources : _adminSources.filter((_, i) => results[i].error);
      const payloads = restricted ? results.map(() => ({})) : results.map(result => result.data || {});
      if (restricted || results[7].error) payloads[7] = { error: restricted ? 'admin access required' : 'analytics source unavailable' };
      _restoreAdminEmptyLabels();
      _renderAdmin(...payloads);
      _markAdminUnavailable(unavailable);
      if (gate) gate.textContent = restricted ? 'restricted' : unavailable.length ? 'partial' : 'ok';
      if (errEl) {
        errEl.hidden = !unavailable.length;
        errEl.textContent = restricted
          ? 'Admin access required — operator access must be verified before displaying data.'
          : unavailable.map(source => source + ': ' + results[_adminSources.indexOf(source)].error).join('; ') + (unavailable.length ? '. Data unavailable; retry with Refresh.' : '');
      }
      // Partial responses remain retryable; denied access waits for an explicit
      // refresh or session change instead of repeatedly hammering the gate.
      _adminLoaded = restricted || !unavailable.length;
    } catch (e) {
      if (generation !== _adminRequestGeneration) return;
      resetAdminEvidence();
      if (gate) gate.textContent = 'error';
      if (errEl) { errEl.hidden = false; errEl.textContent = 'Admin data unavailable; retry with Refresh.'; }
    } finally {
      if (generation === _adminRequestGeneration && refresh) {
        refresh.disabled = false;
        refresh.setAttribute('aria-busy', 'false');
      }
    }
  }
  function _renderAdmin(sessions, conv, audit, metrics, docsFb, errData, degData, analytics) {
    _renderAdminMetrics(metrics || {});
    _renderAdminErrorRate(errData || {});
    _renderAdminDegradation(degData || {});
    _renderAdminAudit(audit);
    _renderAdminAutoExclusions(audit);
    _renderAdminDocsFeedback(docsFb || {});
    _renderAdminAnalytics(analytics || {});
    const pool = sessions.pool || {};
    _setAdminText('admin-sessions', pool.sessions_active != null ? pool.sessions_active : '—');
    _setAdminText('admin-polls-per-sec', pool.polls_per_sec != null ? pool.polls_per_sec : '—');
    _setAdminText('admin-queue', pool.queue_pending != null ? pool.queue_pending : '—');
    _setAdminText('admin-workers', pool.workers_alive != null ? (pool.workers_alive + '/' + (pool.pool_size || '?')) : '—');
    _setAdminText('admin-uptime', pool.uptime_secs ? Math.round(pool.uptime_secs / 60) + 'm' : '—');
    // Auto-exclude alerts by path (Issue #112) — total · s<sweep>/p<painel>.
    const axCounters = pool.auto_exclude_alerts || {};
    _setAdminText('admin-autoex-alerts',
      (axCounters.total != null ? axCounters.total : '—') +
      ' · s' + (axCounters.sweep != null ? axCounters.sweep : 0) +
      '/p' + (axCounters.panel != null ? axCounters.panel : 0));
    const stall = document.getElementById('admin-stall');
    if (stall) {
      stall.hidden = !pool.stalled;
      stall.textContent = pool.stalled ? '⚠ POOL STALLED — workers vivos mas sem polls completando. Reiniciar.' : '';
    }
    // Funnel drop-off + LTV/CAC
    const funnel = (conv.funnel || {});
    const econ = (conv.economics || {});
    const drops = {};
    (funnel.drop_off || []).forEach(function(d) { drops[d.from + '->' + d.to] = d.loss_pct; });
    _setAdminText('admin-drop-paywall-modal', _pct(drops['paywall_view->modal_open']));
    _setAdminText('admin-drop-modal-checkout', _pct(drops['modal_open->checkout_start']));
    _setAdminText('admin-drop-checkout-paid', _pct(drops['checkout_start->paid']));
    _setAdminText('admin-conv-rate', _pct(funnel.conversion_rate_pct));
    // Issue #155: per-user funnel attribution (events carrying a funnel_id).
    _setAdminText('admin-funnel-sessions', funnel.sessions_count != null ? funnel.sessions_count : '—');
    _setAdminText('admin-funnel-session-conv', funnel.session_conversion_rate_pct != null ? _pct(funnel.session_conversion_rate_pct) : '—');
    // Issue #157 (18-C): real cohort LTV (renewals) vs the price×months
    // estimate — the tag tells the CFO which number they're looking at.
    const isReal = econ.ltv_source === 'cohort_real';
    const ltvTag = document.getElementById('admin-ltv-source');
    if (ltvTag) {
      ltvTag.textContent = isReal ? 'real' : 'est';
      ltvTag.classList.toggle('kpi-card__tag--real', isReal);
    }
    _setAdminText('admin-ltv', econ.ltv_usd != null ? '$' + econ.ltv_usd : '—');
    _setAdminText('admin-cac', econ.cac_usd != null ? '$' + econ.cac_usd : 'no spend data');
    _setAdminText('admin-ltv-cac', econ.ltv_cac_ratio != null ? econ.ltv_cac_ratio : '—');
    _setAdminText('admin-payback', econ.payback_months != null ? econ.payback_months : '—');
    _renderAdminCohorts(econ);
    // Stage counts list — plus per-stage session counts when available.
    const list = document.getElementById('admin-funnel-list');
    if (list) {
      const stages = funnel.stages || {};
      const sStages = funnel.session_stages || {};
      const rows = Object.keys(stages).map(function(k) {
        const sess = sStages[k] != null ? ' · ' + String(sStages[k]) + ' sessões' : '';
        return '<li class="alert-item"><span class="alert-item__cat">' + escapeHtml(k) + '</span><span class="alert-item__msg">' + escapeHtml(String(stages[k])) + escapeHtml(sess) + '</span></li>';
      });
      list.innerHTML = rows.length ? rows.join('') : '<li class="alert-empty">sem eventos no período</li>';
    }
    // Feature breakdown (Issue #158 — 18-D): where the free tier blocks.
    _renderAdminFeatures(funnel);
    // Feature over-concentration (Issue #163): the #1 friction point.
    _renderAdminFeatureAlert(conv.feature_alert || null);
    // Weekly trend (Issue #156 — 18-B): paywall_view × conversion rate.
    _renderAdminFunnelTrend(conv.weekly || []);
  }

  function _setAdminAnalyticsLoading(isLoading) {
    const root = document.getElementById('admin-analytics');
    if (!root) return;
    root.setAttribute('aria-busy', isLoading ? 'true' : 'false');
    root.querySelectorAll('[data-analytics-skeleton]').forEach(function(el) { el.hidden = !isLoading; });
    if (isLoading) {
      root.querySelectorAll('[data-analytics-canvas], [data-analytics-empty]').forEach(function(el) { el.hidden = true; });
      const state = document.getElementById('admin-analytics-state');
      if (state) { state.textContent = 'Carregando analytics…'; state.classList.remove('admin-analytics__state--error'); }
    }
  }

  function _destroyAdminAnalyticsCharts() {
    Object.keys(_adminAnalyticsCharts).forEach(function(key) {
      const chart = _adminAnalyticsCharts[key];
      if (chart && typeof chart.destroy === 'function') chart.destroy();
    });
    _adminAnalyticsCharts = {};
  }

  function _formatAnalyticsSeconds(value) {
    const seconds = Math.max(0, Number(value) || 0);
    if (seconds < 60) return Math.round(seconds) + 's';
    if (seconds < 3600) return Math.round(seconds / 60) + 'm';
    return (seconds / 3600).toFixed(seconds < 36000 ? 1 : 0) + 'h';
  }

  function _renderAdminAnalytics(report) {
    const root = document.getElementById('admin-analytics');
    const state = document.getElementById('admin-analytics-state');
    if (!root) return;
    _setAdminAnalyticsLoading(false);
    _destroyAdminAnalyticsCharts();
    root.querySelectorAll('[data-analytics-canvas], [data-analytics-empty]').forEach(function(el) { el.hidden = true; });

    if (report && report.error) {
      _markAdminUnavailable(['analytics']);
      const tableBody = document.getElementById('admin-analytics-table-body');
      if (tableBody) tableBody.innerHTML = '';
      if (state) {
        state.textContent = 'Analytics indisponível: ' + String(report.error);
        state.classList.add('admin-analytics__state--error');
      }
      const tableWrap = document.getElementById('admin-analytics-table-wrap');
      if (tableWrap) tableWrap.hidden = true;
      return;
    }

    const model = buildAdminAnalyticsModel(report);
    _setAdminText('admin-analytics-boots', model.bootCount);
    _setAdminText('admin-analytics-dau', model.currentDau);
    _setAdminText('admin-analytics-wau', model.currentWau);
    _setAdminText('admin-analytics-modules', model.modules.length);
    _setAdminText('admin-analytics-top-module', model.topModule || '—');
    if (state) {
      state.classList.remove('admin-analytics__state--error');
      state.textContent = model.totalEvents
        ? model.totalEvents + ' eventos reais nos últimos ' + String((report && report.days) || 30) + ' dias.'
        : 'Sem eventos reais no período. O painel não preenche métricas com dados fictícios.';
    }

    const tableWrap = document.getElementById('admin-analytics-table-wrap');
    const tableBody = document.getElementById('admin-analytics-table-body');
    if (tableWrap) tableWrap.hidden = model.modules.length === 0;
    if (tableBody) {
      tableBody.innerHTML = model.modules.map(function(row) {
        return '<tr><td>' + escapeHtml(row.name) + '</td>' +
          '<td>' + escapeHtml(String(row.accesses)) + '</td>' +
          '<td>' + escapeHtml(String(row.sessions)) + '</td>' +
          '<td>' + escapeHtml(_formatAnalyticsSeconds(row.totalSeconds)) + '</td>' +
          '<td>' + escapeHtml(_formatAnalyticsSeconds(row.avgSeconds)) + '</td></tr>';
      }).join('');
    }

    const availability = {
      modules: model.modules.length > 0,
      boots: model.boots.length > 0,
      dropoff: model.dropoff.total > 0,
    };
    Object.keys(availability).forEach(function(key) {
      const empty = root.querySelector('[data-analytics-empty="' + key + '"]');
      if (empty) empty.hidden = availability[key];
    });

    if (typeof Chart === 'undefined') {
      if (state && (availability.modules || availability.boots || availability.dropoff)) {
        state.textContent = 'Os dados foram carregados, mas os gráficos estão indisponíveis (Chart.js não carregou).';
        state.classList.add('admin-analytics__state--error');
      }
      return;
    }

    const style = getComputedStyle(document.documentElement);
    const color = function(name, fallback) { return style.getPropertyValue(name).trim() || fallback; };
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animation = (reduced || _adminAnalyticsRendered) ? false : { duration: 180, easing: 'easeOutQuart' };
    const baseOptions = function() {
      return {
        responsive: true,
        maintainAspectRatio: false,
        animation: animation,
        plugins: { legend: { labels: { color: color('--text-secondary', 'rgb(144, 146, 150)'), boxWidth: 10 } } },
        scales: {
          x: { ticks: { color: color('--text-tertiary', 'rgb(94, 89, 82)'), maxRotation: 45, minRotation: 0 }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: color('--text-tertiary', 'rgb(94, 89, 82)'), precision: 0 }, grid: { color: color('--border-subtle', 'rgba(94, 89, 82, 0.2)') } },
        },
      };
    };
    function showCanvas(id) {
      const canvas = document.getElementById(id);
      const wrap = canvas && canvas.closest('[data-analytics-canvas]');
      if (wrap) wrap.hidden = false;
      return canvas;
    }

    if (availability.modules) {
      const canvas = showCanvas('admin-analytics-modules-chart');
      const options = baseOptions();
      options.scales.y1 = { beginAtZero: true, position: 'right', ticks: { color: color('--text-tertiary', 'rgb(94, 89, 82)') }, grid: { drawOnChartArea: false } };
      _adminAnalyticsCharts.modules = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: model.modules.map(function(row) { return row.name; }),
          datasets: [
            { label: 'Acessos', data: model.modules.map(function(row) { return row.accesses; }), backgroundColor: color('--brand-dim', 'rgba(247, 147, 26, 0.55)'), borderColor: color('--brand', 'rgb(247, 147, 26)'), borderWidth: 1, yAxisID: 'y' },
            { label: 'Tempo médio (min)', data: model.modules.map(function(row) { return Math.round(row.avgSeconds / 6) / 10; }), backgroundColor: color('--cyan-dim', 'rgba(247, 147, 26, 0.35)'), borderColor: color('--cyan', 'rgb(247, 147, 26)'), borderWidth: 1, yAxisID: 'y1' },
          ],
        },
        options: options,
      });
    }
    if (availability.boots) {
      const canvas = showCanvas('admin-analytics-boots-chart');
      _adminAnalyticsCharts.boots = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
          labels: model.boots.map(function(point) { return point.day; }),
          datasets: [{ label: 'Boots', data: model.boots.map(function(point) { return point.boots; }), borderColor: color('--green', 'rgb(0, 200, 83)'), backgroundColor: color('--green-bg', 'rgba(0, 200, 83, 0.12)'), fill: true, tension: 0.2, pointRadius: 2 }],
        },
        options: baseOptions(),
      });
    }
    if (availability.dropoff) {
      const canvas = showCanvas('admin-analytics-dropoff-chart');
      _adminAnalyticsCharts.dropoff = new Chart(canvas.getContext('2d'), {
        type: 'doughnut',
        data: {
          labels: ['Navegou', 'Saiu no boot'],
          datasets: [{ data: [model.dropoff.navigated, model.dropoff.withoutSwitch], backgroundColor: [color('--green', 'rgb(0, 200, 83)'), color('--amber', 'rgb(255, 176, 0)')], borderWidth: 0 }],
        },
        options: { responsive: true, maintainAspectRatio: false, animation: animation, cutout: '62%', plugins: { legend: { position: 'bottom', labels: { color: color('--text-secondary', 'rgb(144, 146, 150)'), boxWidth: 10 } } } },
      });
    }

    if (!_adminAnalyticsRendered) {
      root.classList.add('admin-analytics--first-ready');
      setTimeout(function() { root.classList.remove('admin-analytics--first-ready'); }, 260);
    }
    _adminAnalyticsRendered = true;
  }

  // ── Learning FAQ loop (Issue #19) — docs feedback summary ─────────────
  function _renderAdminDocsFeedback(fb) {
    const wrap = document.getElementById('admin-docs-feedback');
    const table = document.getElementById('admin-docs-feedback-table');
    const recurringEl = document.getElementById('admin-docs-recurring');
    const metaEl = document.getElementById('admin-docs-feedback-meta');
    if (!table && !recurringEl && !metaEl) return;
    const rows = fb.sections || [];
    const questions = fb.recurring_questions || [];
    if (metaEl) {
      metaEl.textContent = fb.total_votes
        ? (fb.total_votes + ' votos · ' + (fb.overall_helpful_pct != null ? fb.overall_helpful_pct + '% útil' : '—'))
        : 'sem votos ainda — widget no fim de cada seção do DOCS / GUIDE';
    }
    const tbody = table && table.querySelector('tbody');
    if (tbody) {
      tbody.innerHTML = rows.length ? rows.map(function(s) {
        const pct = s.helpful_pct != null ? docsFeedbackPct(s.helpful, s.total) + '%' : '—';
        return '<tr>' +
          '<td>' + escapeHtml(docsFeedbackSectionLabel(s.section_id)) + '</td>' +
          '<td>' + escapeHtml(String(s.total)) + '</td>' +
          '<td>' + escapeHtml(String(s.helpful)) + '</td>' +
          '<td>' + escapeHtml(String(s.not_helpful)) + '</td>' +
          '<td>' + escapeHtml(String(pct)) + '</td>' +
          '</tr>';
      }).join('') : '<tr><td colspan="5" class="alert-empty">sem votos ainda</td></tr>';
    }
    if (recurringEl) {
      recurringEl.innerHTML = questions.length ? questions.map(function(q) {
        return '<li class="alert-item"><span class="alert-item__cat">' + escapeHtml(docsFeedbackSectionLabel(q.section_id)) + '</span><span class="alert-item__msg">' + escapeHtml(q.comment) + ' <em class="admin-docs-feedback__tenant">— ' + escapeHtml(q.tenant) + '</em></span></li>';
      }).join('') : '<li class="alert-empty">nenhuma pergunta recorrente ainda — as perguntas do widget (👎) aparecem aqui para virar FAQ</li>';
    }
    if (wrap) wrap.hidden = false;
  }

  // ── Feature over-concentration banner (Issue #163) ────────────────────
  function _renderAdminFeatureAlert(featureAlert) {
    const el = document.getElementById('admin-feature-alert');
    if (!el) return;
    const a = buildFeatureAlert(featureAlert);
    if (!a.active) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = '⚠ FEATURE TRAVA DEMAIS — ' + a.feature + ' = ' +
      a.sharePct + '% dos paywalls (threshold ' + a.minPct + '%). ' +
      'Investigar UX/onboarding desta feature.';
  }

  // ── Feature breakdown (Issue #158 — 18-D) ─────────────────────────────
  function _renderAdminFeatures(funnel) {
    const listEl = document.getElementById('admin-feature-list');
    if (!listEl) return;
    const rows = buildFeatureBreakdown((funnel && funnel.paywall_by_feature) || []);
    if (!rows.length) {
      listEl.innerHTML = '<li class="alert-empty">sem paywalls no período</li>';
      return;
    }
    listEl.innerHTML = rows.map(function (r) {
      return '<li class="alert-item">' +
        '<span class="alert-item__cat">' + escapeHtml(r.feature) + '</span>' +
        '<span class="alert-item__msg">' + escapeHtml(String(r.count)) + ' · ' + escapeHtml(String(r.pct)) + '%</span>' +
        '</li>';
    }).join('');
  }

  // ── Funnel weekly trend chart (Issue #156 — 18-B) ──────────────────────
  let _adminFunnelTrendChart = null;

  function _renderAdminFunnelTrend(weekly) {
    const wrap = document.getElementById('admin-funnel-trend-wrap');
    const canvas = document.getElementById('admin-funnel-trend-chart');
    const empty = document.getElementById('admin-funnel-trend-empty');
    const meta = document.getElementById('admin-funnel-trend-meta');
    if (!wrap || !canvas) return;
    const trend = buildFunnelTrend(weekly);
    if (_adminFunnelTrendChart) { _adminFunnelTrendChart.destroy(); _adminFunnelTrendChart = null; }
    if (!trend.labels.length) {
      wrap.hidden = true;
      if (empty) empty.hidden = false;
      if (meta) meta.textContent = '';
      return;
    }
    wrap.hidden = false;
    if (empty) empty.hidden = true;
    if (meta) {
      meta.textContent = trend.labels.length + ' semanas · ' + trend.labels[0] + ' → ' + trend.labels[trend.labels.length - 1];
    }
    if (typeof Chart === 'undefined') return;
    _adminFunnelTrendChart = new Chart(canvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: trend.labels,
        datasets: [
          { label: 'paywall_view', data: trend.paywall, borderColor: 'rgb(6,214,240)', backgroundColor: 'rgba(6,214,240,0.06)', tension: 0.3, pointRadius: 2, fill: true, yAxisID: 'y' },
          { label: 'conversion %', data: trend.convRate, borderColor: 'rgb(0,200,83)', backgroundColor: 'transparent', tension: 0.3, pointRadius: 2, borderDash: [4, 2], yAxisID: 'y1' },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: { ticks: { color: cssVar('--text-tertiary'), font: { size: 9 }, maxRotation: 0 }, grid: { display: false } },
          y: { beginAtZero: true, position: 'left', title: { display: true, text: 'paywall', color: 'rgb(6,214,240)', font: { size: 8 } }, ticks: { color: cssVar('--text-tertiary'), font: { size: 9 }, precision: 0 }, grid: { color: 'rgba(94,89,82,0.10)' } },
          y1: { beginAtZero: true, position: 'right', title: { display: true, text: 'conv %', color: 'rgb(0,200,83)', font: { size: 8 } }, ticks: { color: cssVar('--text-tertiary'), font: { size: 9 } }, grid: { display: false } },
        },
      },
    });
  }

  // ── LTV real por coorte (Issue #157 — 18-C) ───────────────────────────
  function _renderAdminCohorts(econ) {
    const wrap = document.getElementById('admin-cohort-wrap');
    const tbody = document.getElementById('admin-cohort-tbody');
    const empty = document.getElementById('admin-cohort-empty');
    const src = document.getElementById('admin-cohort-source');
    if (!wrap || !tbody) return;
    const rows = buildCohortRows((econ && econ.cohorts) || []);
    const isReal = econ && econ.ltv_source === 'cohort_real';
    if (src) src.textContent = isReal ? 'cohort real' : 'estimativa';
    if (!rows.length) {
      wrap.hidden = true;
      if (empty) empty.hidden = false;
      return;
    }
    wrap.hidden = false;
    if (empty) empty.hidden = true;
    tbody.innerHTML = rows.map(function (r) {
      return '<tr>' +
        '<td>' + escapeHtml(r.month) + '</td>' +
        '<td>' + escapeHtml(String(r.subs)) + '</td>' +
        '<td>' + escapeHtml(String(r.renewals)) + '</td>' +
        '<td>$' + escapeHtml(String(r.revenue.toFixed(2))) + '</td>' +
        '<td>$' + escapeHtml(String(r.ltv.toFixed(2))) + '</td>' +
        '<td>' + escapeHtml(String(r.m1.toFixed(1))) + '%</td>' +
        '<td>' + escapeHtml(String(r.m3.toFixed(1))) + '%</td>' +
        '<td>' + escapeHtml(String(r.m6.toFixed(1))) + '%</td>' +
        '<td>' + escapeHtml(String(r.m12.toFixed(1))) + '%</td>' +
        '</tr>';
    }).join('');
  }

  function _pct(v) {
    if (v === undefined || v === null) return '—';
    return Number(v).toFixed(1) + '%';
  }

  // ── Pool metric trends (Issue #17) — persistent 60s sampler history ────
  let _adminMetricsChart = null;  // Chart.js instance (destroy before recreate)

  function _renderAdminMetrics(metrics) {
    const wrap = document.getElementById('admin-metrics');
    const canvas = document.getElementById('admin-metrics-chart');
    const empty = document.getElementById('admin-metrics-empty');
    if (!wrap || !canvas || typeof Chart === 'undefined') return;
    const points = (metrics && metrics.points) || [];
    if (!points.length) {
      wrap.hidden = false;
      if (empty) empty.hidden = false;
      if (_adminMetricsChart) { _adminMetricsChart.destroy(); _adminMetricsChart = null; }
      return;
    }
    if (_adminMetricsChart) { _adminMetricsChart.destroy(); _adminMetricsChart = null; }
    if (empty) empty.hidden = true;

    var labels = points.map(function (p) {
      var d = new Date(Number(p.ts) * 1000);
      if (isNaN(d.getTime())) return '—';
      return d.getHours().toString().padStart(2, '0') + ':' + d.getMinutes().toString().padStart(2, '0');
    });
    var sessions = points.map(function (p) { return p.sessions_active; });
    var pps = points.map(function (p) {
      return (p.polls_per_sec != null && p.polls_per_sec > 0) ? p.polls_per_sec : null;
    });
    var queue = points.map(function (p) {
      return (p.queue_pending != null && p.queue_pending > 0) ? p.queue_pending : null;
    });

    wrap.hidden = false;
    _adminMetricsChart = new Chart(canvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: labels,
        datasets: [
          { label: 'Sessions ativas', data: sessions, borderColor: 'rgb(6,214,240)', backgroundColor: 'rgba(6,214,240,0.06)', tension: 0.3, pointRadius: 0, fill: true, yAxisID: 'y' },
          { label: 'Polls/seg', data: pps, borderColor: 'rgb(186,133,224)', backgroundColor: 'transparent', tension: 0.3, pointRadius: 0, borderDash: [4, 2], yAxisID: 'y1' },
          { label: 'Queue pendente', data: queue, borderColor: 'rgb(255,160,0)', backgroundColor: 'transparent', tension: 0.3, pointRadius: 0, borderDash: [2, 3], yAxisID: 'y1' },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: cssVar('--text-tertiary'), font: { size: 9 }, boxWidth: 12 } } },
        scales: {
          x: { ticks: { color: cssVar('--text-tertiary'), font: { size: 9 }, maxTicksLimit: 12, maxRotation: 0 }, grid: { color: 'rgba(94,89,82,0.10)' } },
          y: { type: 'linear', position: 'left', title: { display: true, text: 'sessions', color: 'rgb(6,214,240)' }, ticks: { color: cssVar('--text-tertiary'), font: { size: 9 }, precision: 0 }, grid: { color: 'rgba(94,89,82,0.08)' } },
          y1: { type: 'linear', position: 'right', title: { display: true, text: 'pps / queue', color: 'rgb(186,133,224)' }, ticks: { color: cssVar('--text-tertiary'), font: { size: 9 } }, grid: { display: false } },
        },
      },
    });
  }

  // ── Error rate (Issue #176) — local $0 sampler + Sentry badge ─────────
  let _adminErrorChart = null;

  function _fmtErrorTs(ts, nowArg) {
    if (!ts) return '—';
    const d = new Date(Number(ts) * 1000);
    if (isNaN(d.getTime())) return '—';
    const now = nowArg != null ? nowArg : Date.now();
    const deltaMin = Math.floor((now - d.getTime()) / 60000);
    if (deltaMin < 60) return deltaMin + 'm atrás';
    const deltaH = Math.floor(deltaMin / 60);
    if (deltaH < 48) return deltaH + 'h atrás';
    return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  }

  function _renderAdminErrorRate(data) {
    const wrap = document.getElementById('admin-error-rate');
    const canvas = document.getElementById('admin-error-rate-chart');
    const empty = document.getElementById('admin-error-rate-empty');
    const tableWrap = document.getElementById('admin-error-table-wrap');
    const tbody = document.getElementById('admin-error-table-body');
    if (!wrap || !canvas || !tableWrap || !tbody) return;

    const total = data.total != null ? data.total : 0;
    _setAdminText('admin-err-total', total);
    _setAdminText('admin-err-peak', data.peak_per_hour != null ? data.peak_per_hour : '—');
    const sentryInfo = typeof data.sentry_enabled === 'boolean'
      ? (data.sentry_enabled
        ? (data.sentry_release || 'on').replace('cypher65-war-room@', '') + ' · ' + (data.sentry_environment || '?') + ' ✓'
        : 'off (self-host)')
      : '—';
    _setAdminText('admin-err-sentry', sentryInfo);

    const buckets = (data.buckets || []);
    if (_adminErrorChart) { _adminErrorChart.destroy(); _adminErrorChart = null; }
    if (empty) empty.hidden = buckets.length > 0;
    if (!buckets.length) {
      wrap.hidden = false;
      if (tableWrap) tableWrap.hidden = true;
      return;
    }

    var labels = buckets.map(function (b) {
      var d = new Date(Number(b.ts) * 1000);
      if (isNaN(d.getTime())) return '—';
      return d.getHours().toString().padStart(2, '0') + ':00';
    });
    var errors = buckets.map(function (b) { return b.errors; });
    var topMod = (data.top_modules && data.top_modules.length) ? data.top_modules[0].module : '';

    wrap.hidden = false;
    _adminErrorChart = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: 'Erros/hora', data: errors, backgroundColor: 'rgba(255,23,68,0.45)',
          borderColor: 'rgb(255,23,68)', borderWidth: 1, borderRadius: 3, maxBarThickness: 18,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: function (items) {
                const b = buckets[items[0].dataIndex];
                if (!b || !b.modules) return items[0].label;
                // Module names são log names — escapados mesmo assim (tooltip
                // do Chart.js renderiza como HTML; disciplina anti-XSS do repo).
                return items[0].label + ' — ' + b.modules.map(function (m) {
                  return escapeHtml(String(m.module || '')) + ' x' + m.count;
                }).join(', ');
              },
            },
          },
        },
        scales: {
          x: { ticks: { color: cssVar('--text-tertiary'), font: { size: 9 }, maxTicksLimit: 12, maxRotation: 0 }, grid: { color: 'rgba(94,89,82,0.06)' } },
          y: { beginAtZero: true, ticks: { color: cssVar('--text-tertiary'), font: { size: 9 }, precision: 0 }, grid: { color: 'rgba(94,89,82,0.08)' }, title: { display: true, text: 'erros' + (topMod ? ' · top: ' + topMod : ''), color: 'rgb(255,23,68)', font: { size: 9 } } },
        },
      },
    });

    // Recent errors table — every cell escaped (DOM guard).
    const recent = (data.recent || []);
    tableWrap.hidden = recent.length === 0;
    tbody.innerHTML = recent.map(function (r) {
      return '<tr>' +
        '<td>' + escapeHtml(String(r.module || '—')) + '</td>' +
        '<td title="' + escapeHtml(String(r.message || '')) + '">' + escapeHtml(String((r.message || '—').slice(0, 80))) + '</td>' +
        '<td>' + escapeHtml(String(r.count || 1)) + '</td>' +
        '<td class="admin-err__rid">' + escapeHtml(String(r.last_request_id || '—')) + '</td>' +
        '<td>' + escapeHtml(_fmtErrorTs(r.last_ts)) + '</td>' +
        '</tr>';
    }).join('');
  }

  // ── Degradation (Issue #202) — WARNING bucket ($0, self-host) ─────────
  // The converted `except: pass` sites now emit WARNINGs that land in
  // degradation_metrics. spike = pico >= 100/h; sustained = warnings em >= 2
  // horas distintas. Os badges são o 'alerta de taxa' sem depender de Sentry.
  function _renderAdminDegradation(data) {
    const tableWrap = document.getElementById('admin-deg-table-wrap');
    const tbody = document.getElementById('admin-deg-table-body');
    const empty = document.getElementById('admin-deg-empty');
    if (!tableWrap || !tbody) return;
    const total = data.total != null ? data.total : 0;
    const peak = data.peak_per_hour != null ? data.peak_per_hour : 0;
    _setAdminText('admin-deg-total', total);
    _setAdminText('admin-deg-peak', peak);
    const state = document.getElementById('admin-deg-state');
    if (state) {
      // Keep the kpi-card__value base class so the badge keeps its sizing.
      state.className = 'kpi-card__value badge badge--' + (data.sustained ? 'red' : (data.spike ? 'amber' : 'green'));
      state.textContent = data.sustained ? 'SUSTAINED ⚠' : (data.spike ? 'SPIKE ⚠' : (total > 0 ? 'normal' : 'ok'));
    }
    const recent = data.recent || [];
    if (empty) empty.hidden = (data.buckets || []).length > 0;
    if (!recent.length) { tableWrap.hidden = true; return; }
    tableWrap.hidden = false;
    tbody.innerHTML = recent.map(function (r) {
      return '<tr>' +
        '<td>' + escapeHtml(String(r.module || '—')) + '</td>' +
        '<td title="' + escapeHtml(String(r.message || '')) + '">' + escapeHtml(String((r.message || '—').slice(0, 80))) + '</td>' +
        '<td>' + escapeHtml(String(r.count || 1)) + '</td>' +
        '<td>' + escapeHtml(String(r.last_request_id || '—')) + '</td>' +
        '<td>' + escapeHtml(_fmtErrorTs(r.last_ts)) + '</td>' +
        '</tr>';
    }).join('');
  }

  // ── Admin audit trail — table + filters + weekly mini-chart ───────────
  function _fmtAdminTs(ts) {
    if (!ts) return '—';
    const d = new Date(Number(ts) * 1000);
    if (isNaN(d.getTime())) return '—';
    return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  }
  function _fmtDeliveryPct(v) {
    if (v === undefined || v === null || v === '') return '—';
    return Number(v).toFixed(1) + '%';
  }
  function _renderAdminAudit(audit) {
    const wrap = document.getElementById('admin-audit');
    const tbody = document.getElementById('admin-audit-tbody');
    if (!wrap || !tbody) return;
    const decisions = (audit && audit.decisions) || [];
    _adminAuditDecisions = decisions;
    wrap.hidden = false;
    // Tenant filter options (distinct, sorted, 'default' first).
    const tenantSel = document.getElementById('admin-audit-tenant');
    if (tenantSel) {
      const tenants = Array.from(new Set(decisions.map(function (d) { return d.tenant_id || 'default'; })));
      tenants.sort(function (a, b) { return a === 'default' ? -1 : (b === 'default' ? 1 : a.localeCompare(b)); });
      const prev = tenantSel.value;
      tenantSel.innerHTML = '<option value="">all</option>' + tenants.map(function (t) {
        return '<option value="' + escapeHtml(t) + '">' + escapeHtml(t) + '</option>';
      }).join('');
      if (prev && tenants.indexOf(prev) !== -1) tenantSel.value = prev;
    }
    // Verdict filter options (distinct, ladder order).
    const verdictSel = document.getElementById('admin-audit-verdict');
    if (verdictSel) {
      const order = ['worse', 'improved', 'same', 'avoided', 'revoked', 'no_before'];
      const seen = {};
      decisions.forEach(function (d) { seen[d.verdict || 'unknown'] = true; });
      const verdicts = order.filter(function (v) { return seen[v]; })
        .concat(Object.keys(seen).filter(function (v) { return order.indexOf(v) === -1; }).sort());
      const prev = verdictSel.value;
      verdictSel.innerHTML = '<option value="">all</option>' + verdicts.map(function (v) {
        return '<option value="' + escapeHtml(v) + '">' + escapeHtml(v) + '</option>';
      }).join('');
      if (prev && verdicts.indexOf(prev) !== -1) verdictSel.value = prev;
    }
    _renderAdminAuditTable();
    _renderAdminAuditChart(buildAdminAuditWeekly(decisions));
  }
  // Auto-exclusion history (global, WHEN + CAUSE): compact items — the pilot's
  // auto-exclusions across ALL tenants with the delivery snapshot + the rule
  // that fired. Fed by the same accepted-recos admin route (auto_exclusions).
  function _renderAdminAutoExclusions(audit) {
    const wrap = document.getElementById('admin-autoex');
    const list = document.getElementById('admin-autoex-list');
    if (!wrap || !list) return;
    const ex = ((audit || {}).auto_exclusions || {}).exclusions || [];
    if (!ex.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    const meta = document.getElementById('admin-autoex-meta');
    if (meta) meta.textContent = ex.length + ' auto-exclus' + (ex.length === 1 ? 'ão' : 'ões') + ' (global)';
    list.innerHTML = ex.map(function (x) {
      const grade = x.grade
        ? '<span class="admin-autoex__grade admin-autoex__grade--' + escapeHtml(String(x.grade)) + '">' + escapeHtml(String(x.grade)) + '</span>' : '';
      const when = x.ts ? new Date(Number(x.ts) * 1000).toLocaleDateString('pt-BR') : '—';
      const tenant = x.tenant_id && x.tenant_id !== 'default'
        ? escapeHtml(String(x.tenant_id))
        : '<span class="admin-autoex__tenant">default</span>';
      const delivery = x.delivery_pct != null ? escapeHtml(Number(x.delivery_pct).toFixed(1) + '%') : '—';
      const samples = x.samples != null ? escapeHtml(String(x.samples)) + ' amostras' : '—';
      return '<div class="admin-autoex__item">' +
        '<div class="admin-autoex__name">' + escapeHtml(String(x.name || x.rig_id)) + grade + '</div>' +
        '<div class="admin-autoex__sub">' + tenant + ' · ' + escapeHtml(when) + ' · entrega ' + delivery + ' · ' + samples + '</div>' +
        '<div class="admin-autoex__cause" title="causa da exclusão">' + escapeHtml(String(x.cause || 'sub-entrega')) + '</div>' +
        '</div>';
    }).join('');
    _renderAdminAutoExclusionAggs(audit);
  }

  // Auto-exclusion CONCENTRATION (padrão global do piloto, Issue #106):
  // grouped by tenant (who triggers the pilot most) and by régua (how
  // aggressive each tenant's floor/min is), from the SAME shared pass as the
  // history list (auto_exclusion_aggregates in the accepted-recos payload).
  function _renderAdminAutoExclusionAggs(audit) {
    const aggWrap = document.getElementById('admin-autoex-agg');
    const byTenant = document.getElementById('admin-autoex-by-tenant');
    const byRule = document.getElementById('admin-autoex-by-rule');
    if (!aggWrap || !byTenant || !byRule) return;
    const agg = ((audit || {}).auto_exclusion_aggregates) || {};
    const tenants = agg.by_tenant || [];
    const rules = agg.by_rule || [];
    if (!tenants.length && !rules.length) { aggWrap.hidden = true; return; }
    aggWrap.hidden = false;
    byTenant.innerHTML = tenants.map(function (t) {
      const tid = t.tenant_id === 'default'
        ? '<span class="admin-autoex__tenant">default</span>'
        : escapeHtml(String(t.tenant_id));
      const grade = t.top_grade
        ? '<span class="admin-autoex__grade admin-autoex__grade--' + escapeHtml(String(t.top_grade)) + '">' + escapeHtml(String(t.top_grade)) + '</span>' : '';
      const delivery = t.delivery_avg_pct != null ? escapeHtml(Number(t.delivery_avg_pct).toFixed(1) + '%') : '—';
      return '<div class="admin-autoex__agg-row">' +
        '<div class="admin-autoex__agg-bar" style="width:' + Math.max(4, Math.min(100, Number(t.pct) || 0)) + '%"></div>' +
        '<div class="admin-autoex__agg-info">' +
        '<div class="admin-autoex__name">' + tid + grade + ' · ' + escapeHtml(String(t.count)) + 'x</div>' +
        '<div class="admin-autoex__sub">' + escapeHtml(String(t.rigs)) + ' rig(s) · entrega média ' + delivery + '</div>' +
        '</div></div>';
    }).join('');
    byRule.innerHTML = rules.map(function (r) {
      const floor = '<span class="admin-autoex__grade admin-autoex__grade--' + escapeHtml(String(r.grade_floor)) + '">' + escapeHtml(String(r.grade_floor)) + '</span>';
      const delivery = r.delivery_avg_pct != null ? escapeHtml(Number(r.delivery_avg_pct).toFixed(1) + '%') : '—';
      return '<div class="admin-autoex__agg-row">' +
        '<div class="admin-autoex__agg-bar admin-autoex__agg-bar--rule" style="width:' + Math.max(4, Math.min(100, Number(r.pct) || 0)) + '%"></div>' +
        '<div class="admin-autoex__agg-info">' +
        '<div class="admin-autoex__name">floor ' + floor + ' · mín ' + escapeHtml(String(r.min_samples)) + ' · ' + escapeHtml(String(r.count)) + 'x</div>' +
        '<div class="admin-autoex__sub">' + escapeHtml(String(r.tenants)) + ' tenant(s) · entrega média ' + delivery + '</div>' +
        '</div></div>';
    }).join('');
    // Systemic-problem rigs: the SAME rig auto-excluded in 2+ tenants.
    const topCol = document.getElementById('admin-autoex-toprigs-col');
    const topRigs = document.getElementById('admin-autoex-toprigs');
    if (topCol && topRigs) {
      const trs = agg.top_rigs || [];
      if (!trs.length) { topCol.hidden = true; return; }
      topCol.hidden = false;
      topRigs.innerHTML = trs.map(function (r) {
        const tids = r.tenants.map(function (x) {
          return x === 'default'
            ? '<span class="admin-autoex__tenant">default</span>'
            : escapeHtml(String(x));
        }).join(' · ');
        const when = r.last_ts ? escapeHtml(new Date(Number(r.last_ts) * 1000).toLocaleDateString('pt-BR')) : '—';
        return '<div class="admin-autoex__agg-row">' +
          '<div class="admin-autoex__agg-info">' +
          '<div class="admin-autoex__name">' + escapeHtml(String(r.name || r.rig_id)) + ' · ' + escapeHtml(String(r.tenant_count)) + ' tenants · ' + escapeHtml(String(r.total_count)) + 'x</div>' +
          '<div class="admin-autoex__sub">' + tids + ' · último ' + when + '</div>' +
          '</div></div>';
      }).join('');
    }
  }

  function _currentAuditFilters() {
    const tenantSel = document.getElementById('admin-audit-tenant');
    const verdictSel = document.getElementById('admin-audit-verdict');
    return {
      tenant: tenantSel ? tenantSel.value : '',
      verdict: verdictSel ? verdictSel.value : '',
    };
  }
  function _renderAdminAuditTable() {
    const tbody = document.getElementById('admin-audit-tbody');
    const empty = document.getElementById('admin-audit-empty');
    if (!tbody) return;
    const f = _currentAuditFilters();
    const rows = filterAdminAuditDecisions(_adminAuditDecisions, f.tenant, f.verdict);
    if (empty) empty.hidden = rows.length > 0;
    tbody.innerHTML = rows.map(function (d) {
      const vmeta = adminAuditVerdictMeta(d.verdict);
      const grade = d.grade ? '<span class="badge badge--' + (d.grade === 'F' ? 'red' : d.grade === 'A' ? 'green' : 'mute') + '">' + escapeHtml(String(d.grade)) + '</span>' : '—';
      const flagged = d.pilot_flagged ? ' <span class="admin-audit__flag" title="pilot flagged">▲</span>' : '';
      return '<tr>' +
        '<td class="mono">' + escapeHtml(_fmtAdminTs(d.ts)) + '</td>' +
        '<td>' + escapeHtml(String(d.tenant_id || 'default')) + '</td>' +
        '<td title="' + escapeHtml(String(d.rig_id || '')) + '">' + escapeHtml(String(d.name || d.rig_id || '—')) + flagged + '</td>' +
        '<td>' + escapeHtml(String(d.source || 'unknown')) + '</td>' +
        '<td>' + grade + '</td>' +
        '<td>' + escapeHtml(_fmtDeliveryPct(d.delivery_pct)) + '</td>' +
        '<td>' + escapeHtml(_fmtDeliveryPct(d.delivery_after_pct)) + '</td>' +
        '<td><span class="admin-audit__verdict ' + escapeHtml(vmeta.cls) + '">' + escapeHtml(vmeta.label) + '</span></td>' +
        '</tr>';
    }).join('');
  }
  function _renderAdminAuditChart(weekly) {
    // Issue #205: ts<=0/null decisions must never vanish — surface them as a
    // visible undercount note under the chart (bar axis is weekly, so an
    // "unknown" bar would fake a date that doesn't exist).
    const note = document.getElementById('admin-audit-note');
    if (note) {
      const n = Number(weekly && weekly.withoutDate) || 0;
      note.hidden = n === 0;
      if (n > 0) {
        note.textContent = n + ' decis' + (n === 1 ? 'ão' : 'ões') + ' sem data (ts ausente ou inválido) fora do gráfico semanal';
      }
    }
    const canvas = document.getElementById('admin-audit-chart');
    if (!canvas || typeof Chart === 'undefined') return;
    if (_adminAuditChart) { _adminAuditChart.destroy(); _adminAuditChart = null; }
    const labels = weekly.labels || [];
    if (!labels.length) return;
    _adminAuditChart = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: 'Aceitas/semana',
          data: weekly.counts,
          backgroundColor: 'rgba(6,214,240,0.35)',
          borderColor: 'rgb(6,214,240)',
          borderWidth: 1,
          borderRadius: 3,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: cssVar('--text-tertiary'), font: { size: 9 }, maxRotation: 0 }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: cssVar('--text-tertiary'), font: { size: 9 }, precision: 0 }, grid: { color: 'rgba(94,89,82,0.10)' } },
        },
      },
    });
  }

  // Delegated: filter selects re-render the table (client-side, no refetch).
  const _auditFilterHost = document.getElementById('admin-panel');
  if (_auditFilterHost) {
    _auditFilterHost.addEventListener('change', function (e) {
      if (e.target && e.target.id === 'admin-audit-tenant') _renderAdminAuditTable();
      if (e.target && e.target.id === 'admin-audit-verdict') _renderAdminAuditTable();
    });
  }
  // CSV export — same admin-gated route, blob download (keeps X-API-Key header path).
  const auditCsvBtn = document.getElementById('admin-audit-csv');
  if (auditCsvBtn) {
    auditCsvBtn.addEventListener('click', async function () {
      const errEl = document.getElementById('admin-error');
      const fail = function (msg) {
        if (errEl) { errEl.hidden = false; errEl.textContent = msg; }
      };
      try {
        const r = await fetch('/api/admin/rentals/accepted-recos?format=csv', { headers: { 'X-Requested-With': 'fetch' } });
        if (!r.ok) {
          fail('CSV export blocked (HTTP ' + r.status + ') — a rota exige localhost ou X-API-Key do operador.');
          return;
        }
        const blob = await r.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'accepted_recos_audit_' + Math.floor(Date.now() / 1000) + '.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        if (errEl) errEl.hidden = true;  // success clears any prior error
      } catch (err) {
        fail('CSV export error: ' + err.message);
      }
    });
  }

  // Funnel weekly CSV export — same admin-gated route, blob download
  // (keeps the X-API-Key header path for remote operators).
  const funnelCsvBtn = document.getElementById('admin-funnel-csv');
  if (funnelCsvBtn) {
    funnelCsvBtn.addEventListener('click', async function () {
      const errEl = document.getElementById('admin-error');
      const fail = function (msg) {
        if (errEl) { errEl.hidden = false; errEl.textContent = msg; }
      };
      try {
        const r = await fetch('/api/admin/conversion?format=csv&weeks=8', { headers: { 'X-Requested-With': 'fetch' } });
        if (!r.ok) {
          fail('CSV semanal bloqueado (HTTP ' + r.status + ') — a rota exige localhost ou X-API-Key do operador.');
          return;
        }
        const blob = await r.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'funnel_weekly_' + Math.floor(Date.now() / 1000) + '.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        if (errEl) errEl.hidden = true;
      } catch (err) {
        fail('CSV semanal error: ' + err.message);
      }
    });
  }

  const adminRefreshBtn = document.getElementById('admin-refresh-btn');
  if (adminRefreshBtn) {
    adminRefreshBtn.addEventListener('click', function() {
      _adminLoaded = false;
      fetchAdminData();
    });
  }
  // ══════════════════════════════════════════════════════════════════════
  // Fleet Command Center — domínio extraído de `40-app-logic.js`
  // ══════════════════════════════════════════════════════════════════════
  // RFC 478 (Issue 521). Movimento MECÂNICO: nenhum nome, id de DOM, contrato
  // de fetch, formato de payload ou ordem de execução mudou — as 393 linhas
  // abaixo foram recortadas verbatim.
  //
  // DUAS REGIÕES DISJUNTAS: este cluster estava partido no app-logic, com
  // `_initLmEventLogControls` (UI do terminal de eventos do módulo LIVE MINING)
  // ENTRE as duas metades. Essa função NÃO pertence a este domínio: fica em
  // `40-app-logic.js` e vai para o PR 5 (Terminal/SSE). A metade de baixo começa
  // no comentário de seção ("FLEET-fed rendering"), que veio junto.
  //
  // LIMPEZA POSTERIOR (Issue 525): o 4b tinha deixado no `49-axe-fleet.js` 75
  // linhas de resíduo do FCC que só moravam lá por vizinhança textual — o
  // raster de hash-flow (`_lmFlow`, `_lmLastCounters`, `_LM_FLOW_MAX`,
  // `_LM_FLOW_LABELS` e os 4 helpers puros que os consomem), o
  // `fetchFleetCommandCenter()` e o `initFleetCommandCenterControls()`. O `48`
  // é o dono; voltaram verbatim e a dependência invertida (48 → 49) morreu.
  //
  // Execução no topo: 4 `const` de ESTADO do raster (`_lmFlow = {}`,
  // `_lmLastCounters = {}`, `_LM_FLOW_MAX = 24`, `_LM_FLOW_LABELS = {...}`) +
  // apenas declarações de função. Nenhuma linha executa efeito colateral: a
  // alocação dos literais é a única coisa que roda na avaliação do fragmento, e
  // ela antecede (nunca segue) o `boot()` — não há superfície de TDZ.
  //
  // Acoplamento externo (4 pontos, todos no MESMO IIFE — function declarations
  // são hoisted, então a ordem de concatenação não importa):
  //   · `renderFleetCommandCenter()` — chamado por `render()`
  //   · `initFleetCommandCenterControls()` — chamado por `boot()` (agora definido aqui)
  //   · `fetchFleetCommandCenter()`   — chamado pelo poll do AXE Fleet (`fetchAxeFleet`,
  //                                     que segue no `49`) e pela reconexão do SSE
  //   · `_numOrNull()`                — consumido por `buildCommandCenterRows()`
  //                                      (agora definido aqui, também veio do 4b)
  // O terminal de eventos (`_logMiningEvent`) é alimentado por
  // `renderFleetCommandCenter()` e escreve no widget do Live Mining; ambos
  // seguem no mesmo escopo, então a relação não muda.

  function parseBestDiff(bd) {
    if (!bd) return 0;
    if (typeof bd === 'number') return bd;
    const str = String(bd).trim(); const m = str.match(/^([\d.,]+)/);
    if (!m) return 0;
    let val = parseFloat(m[1].replace(/,/g, ''));
    const su = str.match(/[a-zA-Z]+$/);
    if (su) { const mult = { K: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18 }; val *= (mult[su[0].toUpperCase()] || 1); }
    return val;
  }

  // Pure numeric guard (tested from this canonical source): backend may send the literal
  // "NOT AVAILABLE" for missing fields, so a plain != null check would
  // crash .toFixed(). Returns null for absent / non-numeric values.
  function _numOrNull(v) {
    if (v == null || v === '' || typeof v === 'boolean') return null;
    const n = Number(v);
    return isFinite(n) ? n : null;
  }

  // ── FLEET COMMAND CENTER — source-tested pure aggregation ──────────
  // Honest nulls when there is no live data to compute a metric — never
  // invented numbers. OFFLINE devices never contribute share counters
  // (their cumulative firmware counters persist after death and would
  // freeze a historical EFFICIENCY).
  function _ccKpiAgg(fleet) {
    fleet = fleet || [];
    // Match core/models/device.py reachability: WARNING is degraded but still
    // reachable. This metric eligibility does not change the warning bucket.
    const live = fleet.filter(d => d && ['ONLINE', 'HASHING', 'WARNING'].includes(String(d.status || '').toUpperCase()));
    // Hashrate is already qualified by the summary endpoint; preserve every
    // provided current value and never reconstruct it from last-known history.
    // Other measured KPIs use reachable devices only: historical counters on
    // OFFLINE/STALE/PAUSED/unknown devices must not become live measurements.
    let totalHr = 0, hrN = 0, acc = 0, rej = 0, stale = 0;
    let tempSum = 0, tempN = 0, powerSum = 0, powerN = 0, effSum = 0, effN = 0;
    fleet.forEach(d => {
      const hr = _numOrNull(d && d._telemetry && d._telemetry.hashrate_hs);
      if (hr != null && hr >= 0) { totalHr += hr; hrN++; }
    });
    live.forEach(d => {
      const t = (d && d._telemetry) || {};
      acc += Number(t.shares_accepted) || 0;
      rej += Number(t.shares_rejected) || 0;
      stale += Number(t.shares_stale) || 0;
      const temp = _numOrNull(t.temperature);
      if (temp != null) { tempSum += temp; tempN++; }
      const pw = _numOrNull(t.power_watts);
      if (pw != null) { powerSum += pw; powerN++; }
      const eff = _numOrNull(t.efficiency_jth);
      if (eff != null) { effSum += eff; effN++; }
    });
    // The backend rounds successful TCP probes to milliseconds, including zero.
    const lats = live.map(d => _numOrNull(d && d.latency_ms)).filter(v => v != null && v >= 0);
    const shareTotal = acc + rej;
    return {
      totalHr: hrN ? totalHr : null,
      effPct: shareTotal > 0 ? (acc / shareTotal) * 100 : null,
      avgTemp: tempN ? tempSum / tempN : null,
      totalPowerW: powerN ? powerSum : null,
      avgEff: effN ? effSum / effN : null,
      avgLatency: lats.length ? Math.round(lats.reduce((a, b) => a + b, 0) / lats.length) : null,
      acc: acc, rej: rej, stale: stale,
    };
  }

  // Segmented share-quality bar (accepted / stale / rejected) — HiveOS-style
  // stacked segments. Empty when no shares have ever been recorded.
  function _ccShareBar(acc, rej, stale) {
    const a = Number(acc) || 0, r = Number(rej) || 0, s = Number(stale) || 0;
    const total = a + r + s;
    if (!total) return '<div class="cc-sharebar cc-sharebar--empty" title="sem shares registradas">no shares</div>';
    const wa = (a / total) * 100, ws = (s / total) * 100, wr = (r / total) * 100;
    return '<div class="cc-sharebar" title="' + a + ' acc · ' + s + ' stale · ' + r + ' rej">' +
      '<span class="cc-sharebar__seg cc-sharebar__seg--acc" style="width:' + wa.toFixed(1) + '%"></span>' +
      '<span class="cc-sharebar__seg cc-sharebar__seg--stale" style="width:' + ws.toFixed(1) + '%"></span>' +
      '<span class="cc-sharebar__seg cc-sharebar__seg--rej" style="width:' + wr.toFixed(1) + '%"></span>' +
      '</div>';
  }

  // Inline SVG area sparkline (no canvas, no gradient ids — collision-free).
  // Returns '' when fewer than 2 positive samples exist. Mirrored in tests.
  function _ccSvgSparkline(values, color) {
    const v = (values || []).map(Number).filter(x => isFinite(x) && x > 0);
    if (v.length < 2) return '';
    const w = 96, h = 26, pad = 2;
    const max = Math.max.apply(null, v), min = Math.min.apply(null, v);
    const span = (max - min) || 1;
    const pts = v.map((x, i) => {
      const px = pad + (i / (v.length - 1)) * (w - 2 * pad);
      const py = h - pad - ((x - min) / span) * (h - 2 * pad);
      return px.toFixed(1) + ',' + py.toFixed(1);
    }).join(' ');
    const area = pad + ',' + (h - pad) + ' ' + pts + ' ' + (w - pad) + ',' + (h - pad);
    return '<svg class="cc-spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
      '<polygon points="' + area + '" fill="' + color + '" fill-opacity="0.16"/>' +
      '<polyline points="' + pts + '" fill="none" stroke="' + color + '" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/>' +
      '</svg>';
  }

  // Temperature → thermal band: ≤60 ok · 60–70 warn · 70–80 hot · >80 crit.
  function _ccTempBand(t) {
    const n = _numOrNull(t);
    if (n == null) return 'mute';
    if (n <= 60) return 'ok';
    if (n <= 70) return 'warn';
    if (n <= 80) return 'hot';
    return 'crit';
  }

  // ── NETWORK/POOL STRIP — real network/pool telemetry from the snapshot ──
  function _ccRenderNetwork(snap) {
    if (!snap) return;
    const net = snap.network || {};
    const pool = snap.pool || {};
    if (dom.lmNetworkDiff) dom.lmNetworkDiff.textContent = fmt.diff(net.difficulty);
    if (dom.lmNetworkHr) dom.lmNetworkHr.textContent = fmt.hashrate(net.hashrate);
    if (dom.lmNetworkHeight) dom.lmNetworkHeight.textContent = net.height ? '#' + net.height : '—';
    // Est. block time: prefer the probability engine's live estimate.
    if (dom.lmNetworkBlock) {
      const prox = snap.proximity || {};
      const lc = prox.live_calc || {};
      const secs = Number(lc.expected_time_seconds) || Number(prox.time_to_block || 0);
      dom.lmNetworkBlock.textContent = secs > 0 ? fmt.secsToHuman(secs) : '—';
    }
    if (dom.lmNetworkPoolWorkers) dom.lmNetworkPoolWorkers.textContent = pool.workers != null ? pool.workers : '—';
    // lastBlockTime from the pool API is SECONDS SINCE the last block.
    if (dom.lmNetworkLastBlock) {
      const since = Number(pool.lastBlockTime);
      if (isFinite(since) && since > 0) {
        dom.lmNetworkLastBlock.textContent = fmt.secsToHuman(since) + ' ago';
        dom.lmNetworkLastBlock.title = 'segundos desde o último bloco da pool';
      } else {
        dom.lmNetworkLastBlock.textContent = '—';
      }
    }
  }

  // Best-share highlight across the FLEET (best_diff per device).
  function _updateFleetBestShare(rows) {
    if (!dom.lmBestShare) return;
    let best = 0, bestW = '';
    rows.forEach(r => { const bd = parseBestDiff(r.bestDiff); if (bd > best) { best = bd; bestW = r.name; } });
    if (best > _lmBestShareEver && best > 0) {
      _lmBestShareEver = best; _lmBestShareWorker = bestW; _lmBestShareTime = new Date().toISOString().slice(11, 19) + ' UTC';
      if (dom.lmBestShareVal) dom.lmBestShareVal.textContent = fmt.diff(best);
      if (dom.lmBestShareWorker) dom.lmBestShareWorker.textContent = 'Worker: ' + bestW;
      if (dom.lmBestShareTime) dom.lmBestShareTime.textContent = _lmBestShareTime;
      dom.lmBestShare.style.display = 'block';
      dom.lmBestShare.classList.remove('lm-best-share--flash'); void dom.lmBestShare.offsetWidth; dom.lmBestShare.classList.add('lm-best-share--flash');
      _logMiningEvent('BEST', 'novo best share ' + fmt.diff(best) + ' · ' + bestW);
    } else if (_lmBestShareEver > 0) {
      if (dom.lmBestShareVal) dom.lmBestShareVal.textContent = fmt.diff(_lmBestShareEver);
      dom.lmBestShare.style.display = 'block';
    }
  }

  // ── snapshot-fed parts of the panel: network strip, earnings KPI e
  //    eventos de share do live-calc ticker (dedupe por ts) ──
  function renderFleetCommandCenter(snap) {
    if (!snap) return;
    _ccRenderNetwork(snap);
    if (dom.fccSummaryEarnings) {
      const p = snap.profitability || {};
      const usd = Number(p.p_fiat_day);
      if (isFinite(usd) && usd > 0) {
        dom.fccSummaryEarnings.textContent = '$' + usd.toFixed(2) + '/d';
      } else {
        const btc = Number(p.p_btc_day);
        dom.fccSummaryEarnings.textContent = (isFinite(btc) && btc > 0) ? btc.toPrecision(4) + ' BTC/d' : '—';
      }
    }
    // Share events from the live-calc ticker — dedupe keeps the terminal
    // from spamming on repeated polls.
    const ticker = (snap.proximity && snap.proximity.live_calc && snap.proximity.live_calc.ticker) || [];
    if (ticker.length && !_lmLoggedActive) {
      _lmLoggedActive = true;
      _logMiningEvent('JOB', 'live share stream conectado (' + ticker.length + ' share(s) no ticker)');
    }
    if (Object.keys(_ccShareSeen).length > 2000) {
      Object.keys(_ccShareSeen).forEach(k => delete _ccShareSeen[k]);
    }
    ticker.forEach(s => {
      const key = 'sh_' + s.ts;
      if (_ccShareSeen[key]) return;
      _ccShareSeen[key] = 1;
      _logMiningEvent('SHARE', (s.share_diff_str || '—') + (s.gap ? ' · gap ' + Number(s.gap).toFixed(1) + 's' : ''));
    });
  }
  function _logMiningEvent(type, msg) {
    if (!dom.lmEventLogTerminal) return;
    const t = String(type || '').toUpperCase();
    // P0-6: paused → drop the event (recommended for speed; the ring buffer
    // stays bounded and unpause renders a clean single marker line).
    if (_lmPaused) return;
    _lmStats.total++;
    if (t === 'SHARE') _lmStats.shares++;
    else if (t === 'ERR' || t === 'ERROR') _lmStats.err++;
    _lmAppendEvent(t, msg);
  }

  // Hash Flow Raster — rolling per-worker status samples (client-side ring
  // buffer, one column per poll tick, max 24) so the feed shows worker
  // health over time without requiring a new backend series.
  const _lmFlow = {};
  const _lmLastCounters = {}; // per-device previous cumulative share counters
  const _LM_FLOW_MAX = 24;
  // Raster cell color reflects SHARE QUALITY for the tick, not just device
  // status: we diff the firmware's cumulative counters (shares_accepted /
  // rejected / stale) between consecutive polls. A reject/stale is far more
  // actionable than a plain "online" cell — it signals pool/hardware trouble.
  const _LM_FLOW_LABELS = { ok: 'share', rej: 'reject', stale: 'stale', idle: 'online', warn: 'warn', bad: 'offline', mute: '' };
  // Pure: map (device status, per-tick share delta) → raster cell color code.
  function _lmFlowSampleFromDelta(status, delta) {
    if (delta) {
      if (delta.r > 0) return 'rej';    // reject beats everything
      if (delta.s > 0) return 'stale';  // stale beats accepted
      if (delta.a > 0) return 'ok';     // accepted share
    }
    const s = String(status || '').toUpperCase();
    if (s === 'ONLINE' || s === 'HASHING') return 'idle';
    if (s === 'WARNING' || s === 'IDLE' || s === 'PAUSED') return 'warn';
    if (s === 'OFFLINE' || s === 'ERROR' || s === 'CRITICAL') return 'bad';
    return 'mute';
  }
  // Pure: diff cumulative share counters, clamping negatives (a firmware
  // reboot resets them — a drop is a reset, not negative shares).
  function _lmShareDelta(prev, cur) {
    if (!prev) return null;
    return {
      a: Math.max(0, (cur.a || 0) - (prev.a || 0)),
      r: Math.max(0, (cur.r || 0) - (prev.r || 0)),
      s: Math.max(0, (cur.s || 0) - (prev.s || 0)),
    };
  }
  // Pure: human tooltip for a tick's delta ("+3 acc · +1 rej").
  function _lmFlowDetail(delta) {
    if (!delta) return '';
    const parts = [];
    if (delta.a > 0) parts.push('+' + delta.a + ' acc');
    if (delta.r > 0) parts.push('+' + delta.r + ' rej');
    if (delta.s > 0) parts.push('+' + delta.s + ' stale');
    return parts.join(' · ');
  }
  function _pushLmFlowSample(id, sample) {
    if (!_lmFlow[id]) _lmFlow[id] = [];
    const buf = _lmFlow[id];
    buf.push(sample);
    if (buf.length > _LM_FLOW_MAX) buf.shift();
  }

  let _ccFetchGeneration = 0;
  let _ccEvidenceState = 'loading';
  let _ccHasSnapshot = false;
  let _ccEvidenceAt = null;

  function _ccSourceStatus() {
    if (!dom.lmStatusBadge) return;
    const labels = { loading: 'LOADING', error: 'ERROR', cached: 'CACHED', restricted: 'ACCESS REQUIRED', ready: _ccLastFleet.length ? 'LIVE' : 'EMPTY' };
    dom.lmStatusBadge.textContent = labels[_ccEvidenceState] || 'UNKNOWN';
    dom.lmStatusBadge.title = _ccHasSnapshot
      ? 'Fleet summary received at ' + new Date(_ccEvidenceAt).toLocaleTimeString() + (_ccEvidenceState === 'cached' ? '; refresh failed — last successful response' : '')
      : 'Fleet summary has not been received for this session';
    dom.lmStatusBadge.classList.toggle('badge--green', _ccEvidenceState === 'ready');
    dom.lmStatusBadge.classList.toggle('badge--mute', _ccEvidenceState !== 'ready');
  }

  function resetFleetSummaryEvidence() {
    _ccFetchGeneration++;
    _ccLastFleet = [];
    _ccHasSnapshot = false;
    _ccEvidenceAt = null;
    _ccEvidenceState = 'loading';
    _ccHrSeries.length = 0;
    [_ccHrHist, _lmFlow, _lmLastCounters].forEach(buffer => Object.keys(buffer).forEach(key => delete buffer[key]));
    if (typeof _ccShareSeen !== 'undefined') Object.keys(_ccShareSeen).forEach(key => delete _ccShareSeen[key]);
    if (dom.fccSummaryEarnings) dom.fccSummaryEarnings.textContent = '—';
    _ccRenderFleet();
  }

  // Plan-limit notice from /api/tenant/status. Pure: returns null when there
  // is nothing to say, else the sentence to show. Never guesses a count.
  function fleetPlanNotice(status) {
    if (!status || typeof status !== 'object') return null;
    const max = Number(status.max_workers);
    const used = Number(status.used_workers);
    if (!isFinite(max) || max <= 0 || !isFinite(used)) return null;
    const blocked = Number.isInteger(status.plan_blocked_devices) ? status.plan_blocked_devices : null;
    if (used < max && !blocked) return null;
    const plan = status.plan === 'free' ? 'grátis' : String(status.plan || 'atual');
    let text = 'Plano ' + plan + ': ' + used + ' de ' + max + ' máquinas monitoradas.';
    if (blocked) {
      text += ' ' + blocked + (blocked === 1 ? ' máquina foi recusada' : ' máquinas foram recusadas') + ' nas últimas 24 h por limite do plano e não aparecem aqui.';
    } else {
      text += ' Limite atingido: novas máquinas serão recusadas.';
    }
    text += status.tenant_id === 'default'
      ? ' Para monitorar mais, aumente SELF_HOST_MAX_WORKERS no servidor.'
      : ' Para monitorar mais, o administrador do servidor precisa aumentar o limite desta conta.';
    return text;
  }

  let _ccPlanNoticeAt = 0;
  async function _ccRefreshPlanNotice() {
    if (!dom.fccPlanNotice) return;
    // Plan usage changes slowly: refresh at most once a minute.
    if (Date.now() - _ccPlanNoticeAt < 60000) return;
    _ccPlanNoticeAt = Date.now();
    let text = null;
    try {
      const r = await authFetch('/api/tenant/status');
      if (r.ok) text = fleetPlanNotice(await r.json());
    } catch (e) { text = null; }
    dom.fccPlanNotice.textContent = text || '';
    dom.fccPlanNotice.hidden = !text;
  }

  // Source availability is separate from the registered devices' health.
  async function fetchFleetCommandCenter() {
    _ccRefreshPlanNotice();
    const generation = ++_ccFetchGeneration;
    if (!_ccHasSnapshot) { _ccEvidenceState = 'loading'; _ccRenderFleet(); }
    try {
      const r = await authFetch('/api/axe-fleet/summary');
      if (generation !== _ccFetchGeneration) return;
      if (!r.ok) {
        if (r.status === 401 || r.status === 403) {
          resetFleetSummaryEvidence();
          _ccEvidenceState = 'restricted';
          _ccRenderFleet();
          return;
        }
        throw new Error('HTTP ' + r.status);
      }
      const data = await r.json();
      if (generation !== _ccFetchGeneration) return;
      if (!data || !Array.isArray(data.devices) || data.devices.some(device => !device || typeof device !== 'object' || Array.isArray(device) || typeof device.id !== 'string' || !device.id)) throw new Error('Invalid fleet summary');
      _ccLastFleet = data.devices;
      _ccHasSnapshot = true;
      _ccEvidenceAt = Date.now();
      _ccEvidenceState = 'ready';
      _ccRenderFleet();
    } catch (e) {
      if (generation !== _ccFetchGeneration) return;
      _ccEvidenceState = _ccHasSnapshot ? 'cached' : 'error';
      if (!_ccHasSnapshot) _ccRenderFleet();
      _ccSourceStatus();
    }
  }

  // View toggle (grid cards / dense table) — persisted per browser.
  function initFleetCommandCenterControls() {
    try { _ccView = localStorage.getItem('_cc_view') || 'grid'; } catch (e) {}
    const chips = document.querySelectorAll('.chip--view');
    chips.forEach(chip => {
      chip.classList.toggle('is-active', chip.getAttribute('data-cc-view') === _ccView);
      chip.addEventListener('click', () => {
        _ccView = chip.getAttribute('data-cc-view') || 'grid';
        chips.forEach(c => c.classList.toggle('is-active', c.getAttribute('data-cc-view') === _ccView));
        try { localStorage.setItem('_cc_view', _ccView); } catch (e) {}
        _ccRenderFleet();
      });
    });
  }

  // ── FLEET-fed rendering: KPIs + worker grid + exceptions + thermal ──
  // Fed by /api/axe-fleet/summary (cached in _ccLastFleet). Runs on every
  // fleet poll; snapshot-fed parts live in renderFleetCommandCenter().
  function _ccRenderFleet() {
    const fleet = _ccLastFleet || [];
    const rows = buildCommandCenterRows(fleet);
    if (dom.lmWorkersCount) dom.lmWorkersCount.textContent = rows.length + (rows.length === 1 ? ' worker' : ' workers');
    if (dom.lmWorkersBadge) dom.lmWorkersBadge.textContent = rows.length + (rows.length === 1 ? ' worker' : ' workers');
    _ccSourceStatus();
    if (dom.lmWorkers) dom.lmWorkers.style.display = rows.length ? 'block' : 'none';
    if (dom.lmFlow) dom.lmFlow.style.display = rows.length ? 'block' : 'none';
    if (!rows.length) {
      if (dom.lmWorkersGrid) dom.lmWorkersGrid.innerHTML = '<div class="lm-workers__empty">' + (_ccHasSnapshot ? 'no fleet workers registered — add miners in AXE FLEET (⚙)' : _ccEvidenceState === 'loading' ? 'loading fleet summary…' : _ccEvidenceState === 'restricted' ? 'fleet summary requires access' : 'fleet summary unavailable — retry on the next refresh') + '</div>';
      [dom.fccSummaryHr, dom.fccSummaryOnline, dom.fccSummaryWarn, dom.fccSummaryOffline, dom.fccSummaryTemp, dom.fccSummaryPower, dom.fccSummaryEff, dom.fccSummaryPing].forEach(el => { if (el) el.textContent = _ccHasSnapshot ? '0' : '—'; });
      if (dom.fccSummaryTemp) dom.fccSummaryTemp.textContent = '—';
      if (dom.fccSummaryEff) dom.fccSummaryEff.textContent = '—';
      if (dom.fccSummaryPing) dom.fccSummaryPing.textContent = '—';
      if (dom.fccSummaryHr && _ccHasSnapshot) dom.fccSummaryHr.textContent = fmt.hashrate(0);
      if (dom.fccSummaryPower && _ccHasSnapshot) dom.fccSummaryPower.textContent = '0.00 kW';
      if (dom.fccSummaryHrSpark) dom.fccSummaryHrSpark.innerHTML = '';
      if (dom.fccExceptions) { dom.fccExceptions.style.display = 'none'; dom.fccExceptions.innerHTML = ''; }
      if (dom.fccThermalGrid) dom.fccThermalGrid.innerHTML = '';
      if (dom.lmFlowRaster) dom.lmFlowRaster.innerHTML = '';
      // Fleet emptied — drop lingering buffers/counters so a re-added device
      // with reset counters never produces a bogus first delta.
      Object.keys(_lmFlow).forEach(k => delete _lmFlow[k]);
      Object.keys(_lmLastCounters).forEach(k => delete _lmLastCounters[k]);
      return;
    }

    // KPI strip (fleet-fed).
    const k = _ccKpiAgg(fleet);
    if (dom.fccSummaryHr) dom.fccSummaryHr.textContent = k.totalHr != null ? fmt.hashrate(k.totalHr) : '—';
    if (k.totalHr != null) _ccHrSeries.push(k.totalHr);
    if (_ccHrSeries.length > 40) _ccHrSeries.shift();
    if (dom.fccSummaryHrSpark) dom.fccSummaryHrSpark.innerHTML = _ccSvgSparkline(_ccHrSeries, cssVar('--brand'));
    const onlineN = fleet.filter(d => d.status === 'ONLINE' || d.status === 'HASHING').length;
    const warnN = fleet.filter(d => d.status === 'WARNING').length;
    const offlineN = fleet.length - onlineN - warnN;
    if (dom.fccSummaryOnline) dom.fccSummaryOnline.textContent = String(onlineN);
    if (dom.fccSummaryWarn) dom.fccSummaryWarn.textContent = String(warnN);
    if (dom.fccSummaryOffline) dom.fccSummaryOffline.textContent = String(offlineN);
    if (dom.fccSummaryTemp) dom.fccSummaryTemp.textContent = k.avgTemp != null ? k.avgTemp.toFixed(1) + '°C' : '—';
    if (dom.fccSummaryPower) dom.fccSummaryPower.textContent = k.totalPowerW != null ? (k.totalPowerW / 1000).toFixed(2) + ' kW' : '—';
    if (dom.fccSummaryEff) dom.fccSummaryEff.textContent = k.avgEff != null ? k.avgEff.toFixed(1) + ' J/TH' : '—';
    if (dom.fccSummaryPing) {
      if (k.avgLatency != null) {
        dom.fccSummaryPing.textContent = k.avgLatency + 'ms';
        dom.fccSummaryPing.classList.toggle('fcc-kpi__val--good', k.avgLatency <= 50);
        dom.fccSummaryPing.classList.toggle('fcc-kpi__val--warn', k.avgLatency > 50);
      } else {
        dom.fccSummaryPing.textContent = '—';
        dom.fccSummaryPing.classList.remove('fcc-kpi__val--good', 'fcc-kpi__val--warn');
      }
    }

    // Flow samples (share-quality raster) + per-device HR history.
    rows.forEach(r => {
      const cur = { a: r.sharesA, r: r.sharesR, s: r.sharesS };
      const delta = _lmShareDelta(_lmLastCounters[r.id], cur);
      _pushLmFlowSample(r.id, { code: _lmFlowSampleFromDelta(r.status, delta), detail: _lmFlowDetail(delta) });
      _lmLastCounters[r.id] = cur;
      if (!_ccHrHist[r.id]) _ccHrHist[r.id] = [];
      const hh = _ccHrHist[r.id];
      hh.push(r.hr); if (hh.length > 40) hh.shift();
    });
    const alive = {}; rows.forEach(r => alive[r.id] = 1);
    Object.keys(_lmFlow).forEach(id => { if (!alive[id]) { delete _lmFlow[id]; delete _lmLastCounters[id]; delete _ccHrHist[id]; } });

    _updateFleetBestShare(rows);
    _ccRenderExceptions(rows);
    _ccRenderThermal(rows);

    // Worker grid (cards ou dense table) + bind dos comandos do agente.
    if (dom.lmWorkersGrid) {
      dom.lmWorkersGrid.innerHTML = (_ccView === 'table') ? _ccRenderTable(rows) : _ccRenderCards(rows);
      dom.lmWorkersGrid.querySelectorAll('.axe-cmd-btn').forEach(btn => {
        btn.addEventListener('click', (e) => { e.stopPropagation(); _handleAxeCmdClick(btn); });
      });
    }

    // Raster — rows = workers, cols = last N samples (oldest left, newest right).
    const cols = _LM_FLOW_MAX;
    if (dom.lmFlowRaster) {
      const raster = rows.map(r => {
        const buf = _lmFlow[r.id] || [];
        let cellsHtml = '';
        for (let i = 0; i < cols; i++) {
          const idx = i - (cols - buf.length);
          const s = idx < 0 ? null : (buf[idx] || null);
          const code = s ? s.code : 'mute';
          // NB: '' is a valid label (mute) — use nullish check, not `|| code`.
          const label = _LM_FLOW_LABELS[code] != null ? _LM_FLOW_LABELS[code] : code;
          const tip = s && s.detail ? label + ' — ' + s.detail : label;
          cellsHtml += '<span class="lm-flow__cell lm-flow__cell--' + code + '" title="' + escapeHtml(tip) + '"></span>';
        }
        return '<div class="lm-flow__row"><span class="lm-flow__label" title="' + escapeHtml(r.ip) + '">' + escapeHtml(r.name) + '</span><div class="lm-flow__cells">' + cellsHtml + '</div></div>';
      }).join('');
      dom.lmFlowRaster.innerHTML = raster;
    }
  }

  // Exception hierarchy — only workers that need a human surface here.
  function _ccRenderExceptions(rows) {
    const box = dom.fccExceptions;
    if (!box) return;
    const bad = rows.filter(r => r.status !== 'ONLINE' && r.status !== 'HASHING');
    if (!bad.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
    const items = bad.map(r => {
      const st = r.status === 'WARNING' ? 'warning' : 'offline';
      const reason = r.advice.length ? r.advice[0] : (r.status === 'WARNING' ? 'degradado — checar telemetria' : 'sem resposta do device');
      return '<span class="fcc-exceptions__item fcc-exceptions__item--' + st + '" title="' + escapeHtml(reason) + '"><span class="fcc-exceptions__dot"></span>' + escapeHtml(r.name) + ' · ' + escapeHtml(reason) + '</span>';
    }).join('');
    box.innerHTML = '<div class="fcc-exceptions__label">⚠ ' + bad.length + ' WORKER(S) PRECISAM DE ATENÇÃO</div><div class="fcc-exceptions__items">' + items + '</div>';
    box.style.display = 'block';
  }

  // Thermal map — hasboard temperatures com thresholds (research: control-room).
  function _ccRenderThermal(rows) {
    const grid = dom.fccThermalGrid;
    if (!grid) return;
    if (!rows.length) { grid.innerHTML = '<div class="lm-workers__empty">sem workers — adicione miners no AXE FLEET</div>'; return; }
    const cell = (label, v, band) => '<div class="fcc-temp fcc-temp--' + band + '" title="' + label + ' ' + (v != null ? Math.round(v) + '°C' : 'n/d') + '"><span class="fcc-temp__lbl">' + label + '</span><span class="fcc-temp__val">' + (v != null ? Math.round(v) + '°' : '—') + '</span></div>';
    grid.innerHTML = rows.map(r => {
      const cells = cell('T', r.temp, _ccTempBand(r.temp)) + cell('CHIP', r.chipTemp, _ccTempBand(r.chipTemp)) + cell('VR', r.vrTemp, _ccTempBand(r.vrTemp));
      return '<div class="fcc-temp-col" title="' + escapeHtml(r.name) + '"><span class="fcc-temp-col__name">' + escapeHtml(r.name) + '</span><div class="fcc-temp-col__cells">' + cells + '</div></div>';
    }).join('');
  }

  // Worker cards (grid view) — health ring, sparkline, share-quality bar.
  function _ccRenderCards(rows) {
    const esc = escapeHtml;
    return rows.map(r => {
      const stCls = (r.status === 'ONLINE' || r.status === 'HASHING') ? 'is-online'
        : (r.status === 'WARNING' || r.status === 'IDLE' || r.status === 'PAUSED') ? 'is-warning' : 'is-offline';
      const stDot = '<span class="fcc-card__dot ' + stCls.replace('is-', '') + '"></span>';
      const hs = r.healthScore != null ? r.healthScore : 0;
      const circumference = 2 * Math.PI * 13;
      const offset = circumference * (1 - Math.min(100, hs) / 100);
      const healthColor = hs >= 80 ? cssVar('--green') : hs >= 50 ? cssVar('--amber') : cssVar('--red');
      const healthSvg = '<svg class="fcc-card__ring" viewBox="0 0 32 32"><circle class="fcc-card__ring-bg" cx="16" cy="16" r="13"/><circle class="fcc-card__ring-fill" cx="16" cy="16" r="13" stroke="' + healthColor + '" stroke-dasharray="' + circumference + '" stroke-dashoffset="' + offset + '"/></svg>';
      const tempTxt = r.temp != null ? Math.round(r.temp) + '°C' : '—';
      const tempCls = r.temp != null ? 't' + _ccTempBand(r.temp) : '';
      const ping = r.latencyMs != null ? r.latencyMs + 'ms' : '—';
      const pingCls = r.latencyMs == null ? '' : (r.latencyMs <= 50 ? 'good' : r.latencyMs <= 150 ? 'warn' : 'bad');
      const lastShare = r.lastShareAgo != null ? fmt.age(Date.now() / 1000 - r.lastShareAgo) : '—';
      const eff = r.eff != null ? r.eff.toFixed(1) + ' J/TH' : '—';
      const power = r.power != null ? r.power.toFixed(0) + 'W' : '—';
      const fan = r.fan != null ? r.fan + ' rpm' : '—';
      const adviceHtml = r.advice.length ? '<div class="fcc-card__advice">' + r.advice.map(a => '<span class="fcc-card__advice-chip">' + esc(a) + '</span>').join('') + '</div>' : '';
      const restartBtn = r.caps.indexOf('restart') >= 0 ? '<button class="axe-cmd-btn axe-cmd-btn--restart" data-device-id="' + esc(r.id) + '" data-cmd="restart">↻ Restart</button>' : '';
      const identifyBtn = r.caps.indexOf('identify') >= 0 ? '<button class="axe-cmd-btn axe-cmd-btn--identify" data-device-id="' + esc(r.id) + '" data-cmd="identify">◈ Identify</button>' : '';
      const pauseBtn = r.caps.indexOf('pause') >= 0 ? '<button class="axe-cmd-btn axe-cmd-btn--pause" data-device-id="' + esc(r.id) + '" data-cmd="pause">⎔ Pause</button>' : '';
      const resumeBtn = r.caps.indexOf('resume') >= 0 ? '<button class="axe-cmd-btn axe-cmd-btn--resume" data-device-id="' + esc(r.id) + '" data-cmd="resume">▶ Resume</button>' : '';
      return '<div class="fcc-card ' + stCls + '" data-device-id="' + esc(r.id) + '">' +
        '<div class="fcc-card__head">' + healthSvg +
          '<div class="fcc-card__id">' +
            '<div class="fcc-card__name">' + esc(r.name) + stDot + '</div>' +
            '<div class="fcc-card__model">' + esc(r.manufacturer || '') + (r.model ? ' · ' + esc(r.model) : '') + (r.agentManaged ? ' · <span class="fcc-card__agent">AGENT</span>' : '') + '</div>' +
          '</div>' +
          (restartBtn || identifyBtn || pauseBtn || resumeBtn ? '<div class="fcc-card__cmds">' + restartBtn + identifyBtn + pauseBtn + resumeBtn + '</div>' : '<div class="fcc-card__cmds"><span class="axe-card__ro-badge">READ-ONLY</span></div>') +
        '</div>' +
        '<div class="fcc-card__hr"><span class="fcc-card__hr-val">' + esc(r.hrStr) + '</span>' + _ccSvgSparkline(_ccHrHist[r.id], cssVar('--brand')) + '</div>' +
        '<div class="fcc-card__stats">' +
          '<div class="fcc-card__stat"><span class="lbl">TEMP</span><span class="val ' + tempCls + '">' + tempTxt + '</span></div>' +
          '<div class="fcc-card__stat"><span class="lbl">POWER</span><span class="val">' + power + '</span></div>' +
          '<div class="fcc-card__stat"><span class="lbl">EFF</span><span class="val">' + eff + '</span></div>' +
          '<div class="fcc-card__stat"><span class="lbl">FAN</span><span class="val">' + fan + '</span></div>' +
          '<div class="fcc-card__stat"><span class="lbl">LAST SHARE</span><span class="val">' + lastShare + '</span></div>' +
          '<div class="fcc-card__stat"><span class="lbl">PING</span><span class="val ' + pingCls + '">' + ping + '</span></div>' +
        '</div>' +
        '<div class="fcc-card__shares"><span class="fcc-card__shares-lbl">SHARES A/S/R</span>' + _ccShareBar(r.sharesA, r.sharesR, r.sharesS) + '</div>' +
        adviceHtml +
      '</div>';
    }).join('');
  }

  // Dense table view (HiveOS-style worker list).
  function _ccRenderTable(rows) {
    const esc = escapeHtml;
    const cell = (v, cls) => '<span class="fcc-t__cell' + (cls ? ' ' + cls : '') + '">' + v + '</span>';
    const head = ['WORKER', 'HR', 'TEMP', 'POWER', 'EFF', 'SHARES A/S/R', 'REJ%', 'LAST SHARE', 'PING', 'HEALTH', '']
      .map(h => cell(h, 'fcc-t__cell--head')).join('');
    const body = rows.map(r => {
      const stCls = (r.status === 'ONLINE' || r.status === 'HASHING') ? 'fcc-t__st--ok'
        : (r.status === 'WARNING' || r.status === 'IDLE' || r.status === 'PAUSED') ? 'fcc-t__st--warn' : 'fcc-t__st--bad';
      const tempTxt = r.temp != null ? Math.round(r.temp) + '°C' : '—';
      const tempCls = r.temp != null ? 'fcc-t__temp t' + _ccTempBand(r.temp) : '';
      const rej = r.rejectPct != null ? Number(r.rejectPct).toFixed(1) + '%' : '—';
      const lastShare = r.lastShareAgo != null ? fmt.age(Date.now() / 1000 - r.lastShareAgo) : '—';
      const ping = r.latencyMs != null ? r.latencyMs + 'ms' : '—';
      const health = r.healthScore != null ? r.healthScore + '/100' : '—';
      const shares = r.sharesA + '/' + r.sharesS + '/' + r.sharesR;
      const restartBtn = r.caps.indexOf('restart') >= 0
        ? '<button class="axe-cmd-btn axe-cmd-btn--restart axe-cmd-btn--mini" data-device-id="' + esc(r.id) + '" data-cmd="restart" title="Restart">↻</button>' : '';
      return '<div class="fcc-t__row">' +
        cell('<span class="fcc-t__name ' + stCls + '">' + esc(r.name) + '</span>' + (r.agentManaged ? '<span class="fcc-t__agent">AGENT</span>' : '')) +
        cell(esc(r.hrStr)) + cell(tempTxt, tempCls) +
        cell(r.power != null ? r.power.toFixed(0) + 'W' : '—') +
        cell(r.eff != null ? r.eff.toFixed(1) + ' J/TH' : '—') +
        cell(shares) + cell(rej, r.rejectPct != null && r.rejectPct >= 5 ? 'fcc-t__cell--bad' : '') +
        cell(lastShare) + cell(ping) + cell(health) + cell(restartBtn, 'fcc-t__cell--cmd') +
      '</div>';
    }).join('');
    return '<div class="fcc-t"><div class="fcc-t__row fcc-t__row--head">' + head + '</div>' + body + '</div>';
  }
  // ══════════════════════════════════════════════════════════════════════
  // AXE Fleet — domínio extraído de `40-app-logic.js`
  // ══════════════════════════════════════════════════════════════════════
  // RFC 478 (Issue 523). Movimento MECÂNICO: nenhum nome, id de DOM, contrato
  // de fetch, formato de payload ou ordem de execução mudou — as 1.229 linhas
  // abaixo foram recortadas verbatim. Fecha o domínio Fleet/AXE (o 4a levou o
  // Fleet Command Center para `48-fleet-cc.js`).
  //
  // LIMPEZA POSTERIOR (Issue 525): o resíduo do Fleet Command Center que o 4b
  // deixou aqui por vizinhança textual (o raster de hash-flow + os 4 consts que
  // ele usa, o `fetchFleetCommandCenter()` e o `initFleetCommandCenterControls()`)
  // voltou para `48-fleet-cc.js`, que é o dono. Isto DESFEZ a dependência
  // invertida que existia entre os dois fragmentos: o `48` (avaliado ANTES)
  // consumia 8 nomes definidos aqui; agora todo código do FCC vive no `48`.
  //
  // DIFERENTE DO MARKET, RENTALS E DO PR 4a — mas igual ao Admin: a região tem
  // UM statement de execução no topo, o listener de `#remote-test-btn` (click
  // → `fetchTailscale()`). Verificado: nenhum listener do IIFE depende de ordem
  // e `static/app.js` é carregado com `defer` (o DOM já está parseado), então
  // registrar mais tarde dentro do MESMO IIFE síncrono não muda o resultado.
  //
  // TDZ: a região declara 3 variáveis (`_scanning`, `_axeDetailChart`,
  // `_axeWizState`) e NENHUMA delas é referenciada fora da região. O único
  // caminho que entra aqui ANTES da avaliação do fragmento é o prefixo síncrono
  // do `boot()`, que chama `initAxeFleetControls()` → `initAxeScanControls()` /
  // `initAxeAgentPanel()`: varridos os três corpos, nenhuma dessas variáveis é
  // tocada em nível síncrono — todas vivem dentro de handlers.
  //
  // Acoplamento externo (5 nomes, todos no mesmo IIFE — function declarations
  // são hoisted, então a ordem de concatenação não importa):
  //   · `fetchAxeFleet()`             — `initAuth`, `fetchSnapshot`, o SSE do `boot`
  //                                     e `_doActivateModule`
  //   · `fetchRemoteOnboarding()`     — `boot` e `_doActivateModule`
  //   · `fetchTailscale()`           — `boot`
  //   · `initAxeFleetControls()`     — `boot`
  //   · `openAxeDetail()`            — `renderAlerts`
  //
  // Dependência de SAÍDA (1 nome, agora no `48`): `fetchAxeFleet()` chama
  // `fetchFleetCommandCenter()` ao fim do poll para o FCC andar no mesmo
  // cadence — chamada a função hoisted, não a estado movido.

  // AXE FLEET — render device cards from snapshot.axe_fleet
  // ══════════════════════════════════════════════════════════════════════

  // ── REMOTE ACCESS · TAILSCALE — fetch local tailscale status ──
  function renderTailscale(d) {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    const setDot = (id, ok) => { const el = document.getElementById(id); if (el) el.style.background = ok ? 'var(--accent-green)' : 'var(--accent-red)'; };
    if (!d || !d.tailscale_installed) {
      set('remote-status-badge', 'NOT INSTALLED');
      set('remote-status-text', 'Tailscale CLI não encontrado no host — instale para acesso remoto');
      set('remote-host-ip', '—'); set('remote-hostname', '—'); set('remote-tailnet', '—');
      set('remote-online-since', '—'); set('remote-last-check', '—');
      set('health-val-host', 'local'); set('health-val-tailscale', 'absent'); set('health-val-miners', '—'); set('health-val-tuya', '—');
      setDot('health-dot-host', true); setDot('health-dot-tailscale', false);
      return;
    }
    const ok = !!d.connected;
    set('remote-status-badge', ok ? 'CONNECTED' : 'DISCONNECTED');
    set('remote-status-text', ok ? 'Tailscale conectado — acesso remoto disponível' : (d.error || 'Tailscale não conectado'));
    set('remote-host-ip', d.ip || '—');
    set('remote-hostname', d.hostname || '—');
    set('remote-tailnet', d.magic_dns_name ? d.magic_dns_name.split('.').slice(1).join('.') : '—');
    set('remote-online-since', d.online ? 'online' : (d.last_seen || '—'));
    set('remote-last-check', d.checked_at ? fmt.age(d.checked_at) : '—');
    set('health-val-host', 'local'); set('health-val-tailscale', ok ? 'connected' : 'offline');
    set('health-val-miners', '—'); set('health-val-tuya', '—');
    setDot('health-dot-host', true); setDot('health-dot-tailscale', ok);
  }
  async function fetchTailscale() {
    try {
      const r = await authFetch('/api/tailscale');
      if (!r.ok) throw new Error('http ' + r.status);
      const d = await r.json();
      renderTailscale(d);
    } catch (e) {
      const b = document.getElementById('remote-status-badge');
      if (b) b.textContent = 'ERROR';
      const t = document.getElementById('remote-status-text');
      if (t) t.textContent = 'falha ao consultar tailscale: ' + (e.message || 'unknown');
    }
  }
  document.getElementById('remote-test-btn')?.addEventListener('click', () => fetchTailscale());

  // ── REMOTE ACCESS · TAILSCALE — onboarding scope + limitations (G3) ──
  // The backend /api/axe-fleet/remote/onboarding returns the step checklist
  // PLUS an honest scope (what the user can do remotely) and limitations
  // (Tailscale constraints). Rendered here so the tutorial sets expectations
  // before the user wires everything up.
  function renderRemoteOnboarding(d) {
    if (!d) return;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    // Checklist: rebuild from the payload — the backend is the source of
    // truth (label + instructions + done per step). Mapping onto the static
    // li items was semantically wrong (dashboard_reachable → 'verificar
    // miners', li[5] never updated, install+login collapsed into one item).
    const listEl = document.getElementById('checklist-list');
    if (listEl && Array.isArray(d.steps)) {
      listEl.innerHTML = d.steps.map(s =>
        '<li class="remote-checklist__item ' + (s.done ? 'completed' : 'pending') + '" data-step="' + escapeHtml(String(s.id)) + '">' +
          '<span class="rci-icon">' + (s.done ? '●' : '○') + '</span>' +
          '<span class="rci-text">' + escapeHtml(s.label || s.id) + '</span>' +
          '<span class="rci-status">' + (s.done ? 'ok' : 'pendente') + '</span>' +
        '</li>'
      ).join('');
    }
    // Scope + limitations lists (fill the empty containers).
    const scopeEl = document.getElementById('remote-scope-list');
    if (scopeEl && Array.isArray(d.scope)) {
      scopeEl.innerHTML = d.scope.map(s => '<li>' + escapeHtml(s) + '</li>').join('') || '<li>—</li>';
    }
    const limEl = document.getElementById('remote-limits-list');
    if (limEl && Array.isArray(d.limitations)) {
      limEl.innerHTML = d.limitations.map(s => '<li>' + escapeHtml(s) + '</li>').join('') || '<li>—</li>';
    }
    set('remote-checklist-progress', d.progress || '—/—');
  }
  async function fetchRemoteOnboarding() {
    try {
      const r = await authFetch('/api/axe-fleet/remote/onboarding');
      if (!r.ok) return;
      renderRemoteOnboarding(await r.json());
    } catch (e) { /* best-effort: the static checklist stays pending */ }
  }

  let _axeFleetRequestGeneration = 0;
  let _axeAgentSessionGeneration = 0;
  var _resetAxeAgentPanel; // init runs in boot before this fragment is evaluated.

  function resetAxeFleetEvidence() {
    _axeFleetRequestGeneration++;
    _operationalFleetData = null;
    _operationalFleetReadAt = null;
    _operationalFleetError = false;
    if (dom.axeGrid) dom.axeGrid.textContent = 'Fleet source not loaded for this session';
    ['axeFleetStatusBadge', 'axeFleetCountBadge', 'axeSummaryHr', 'axeSummaryOnline', 'axeSummaryWarning', 'axeSummaryOffline', 'axeSummaryHealth', 'axeSummaryTemp', 'axeSummaryPower', 'axeSummaryEff', 'axeSummaryBest'].forEach(key => {
      if (dom[key]) countUpValue(dom[key], '—');
    });
    if (dom.axeFleetStatusBadge) dom.axeFleetStatusBadge.className = 'badge badge--mute';
    if (typeof renderOperationalOverview === 'function') renderOperationalOverview(_lastSnapshot || {}, null, false);
  }

  async function fetchAxeFleet() {
    const generation = ++_axeFleetRequestGeneration;
    try {
      const r = await authFetch('/api/axe-fleet/health');
      if (generation !== _axeFleetRequestGeneration) return;
      if (r.status === 401 || r.status === 403) {
        resetAxeFleetEvidence();
        _operationalFleetError = true;
        if (dom.axeFleetStatusBadge) dom.axeFleetStatusBadge.textContent = 'ACCESS REQUIRED';
        if (dom.axeGrid) dom.axeGrid.textContent = 'Access required to read Fleet health';
        renderOperationalOverview(_lastSnapshot || {}, null, true);
        fetchFleetCommandCenter();
        return;
      }
      if (!r.ok) throw new Error('fleet health failed (' + r.status + ')');
      const data = await r.json();
      if (generation !== _axeFleetRequestGeneration) return;
      if (!data || !data.fleet_stats || typeof data.fleet_stats !== 'object' || Array.isArray(data.fleet_stats) ||
          !Array.isArray(data.device_health) || data.device_health.some(device => !device || typeof device !== 'object' || Array.isArray(device) || typeof device.id !== 'string' || !device.id.trim())) {
        throw new Error('fleet health schema unavailable');
      }
      _operationalFleetData = data;
      _operationalFleetReadAt = Date.now() / 1000;
      _operationalFleetError = false;
      renderAxeFleet(data);
      renderOperationalOverview(_lastSnapshot || {}, data, false);
    } catch (e) {
      if (generation !== _axeFleetRequestGeneration) return;
      _operationalFleetError = true;
      if (dom.axeFleetStatusBadge) dom.axeFleetStatusBadge.textContent = _operationalFleetData ? 'CACHED · ERROR' : 'ERROR';
      renderOperationalOverview(_lastSnapshot || {}, _operationalFleetData, true);
    }
    // FLEET COMMAND CENTER rides the same poll/SSE cadence.
    fetchFleetCommandCenter();
  }

  // ── LAN SCANNER (Phase B) — auto-discover miners on the local network ─
  let _scanning = false;
  // Fleet audit (Issue #627): the auto-detect debounce timer MUST live in
  // module scope — resetAxeWizard() (same scope) does clearTimeout() on it.
  // Declared with `let` inside initAxeFleetControls() it produced
  // "ReferenceError: _axeDetectTimer is not defined" on EVERY wizard open,
  // so the manual-add form could never be shown (the agentless dead-end).
  let _axeDetectTimer = null;
  async function scanNetwork() {
    if (_scanning) return;
    _scanning = true;
    const btn = dom.axeFleetScan;
    if (btn) { btn.textContent = '⏳ SCANNING…'; btn.disabled = true; }
    try {
      const r = await authFetch('/api/network/scan', { method: 'POST' });
      const data = await r.json();
      if (data.is_cloud) {
        // A cloud deploy sits in a datacenter and can never reach the
        // operator's LAN. Explain it instead of reporting a bogus "0 found".
        showToast('info', data.message || 'LAN scan unavailable on cloud deploy — use CONNECT AGENT.');
        return;
      }
      if (!data.success) throw new Error(data.error || 'scan failed');
      const found = data.found || 0;
      const alive = data.alive || 0;
      const dur = data.duration_ms || 0;
      const devs = data.devices || [];
      const others = data.candidates || [];
      if (found === 0) {
        showToast('info', alive
          ? 'No mining protocol answered — ' + alive + ' host(s) have a port open (' + (data.scanned || 0) + ' IPs probed in ' + dur + 'ms). Use TEST CONNECTIVITY on a specific IP.'
          : 'Scan complete — no mining devices found on LAN (' + (data.scanned || 0) + ' IPs probed in ' + dur + 'ms)');
      } else {
        showToast('success', found + ' miner(s) found (' + dur + 'ms)' +
          (alive ? ' · ' + alive + ' other host(s) ignored' : '') + ' — check Fleet to add them');
      }
      // Render results as a simple list below the fleet grid
      if (found || alive) renderScanResults(devs, others);
    } catch (e) {
      logMessage('SCAN', 'Network scan failed: ' + e.message, 'WARN');
    } finally {
      _scanning = false;
      if (btn) {
        btn.innerHTML = _ic('search', 12, true) + 'SCAN NETWORK';
        btn.disabled = false;
      }
    }
  }

  function renderScanResults(devices, candidates) {
    let container = document.getElementById('scan-results');
    if (!container) {
      container = document.createElement('div');
      container.id = 'scan-results';
      container.className = 'scan-results';
      const grid = dom.axeGrid;
      if (grid && grid.parentNode) {
        grid.parentNode.insertBefore(container, grid.nextSibling);
      }
    }
    const items = devices.map(function(d) {
      var ports = (d.open_ports || []).join(', ');
      var hint = d.firmware_hint ? ' <span class="scan-results__hint">' + escapeHtml(d.firmware_hint) + '</span>' : '';
      var host = d.hostname ? ' <span class="scan-results__host">' + escapeHtml(d.hostname) + '</span>' : '';
      return '<div class="scan-results__item" data-ip="' + escapeHtml(d.ip) + '">' +
        '<span class="scan-results__ip">' + escapeHtml(d.ip) + '</span>' +
        '<span class="scan-results__ports">ports: ' + (ports || 'none') + '</span>' +
        hint + host +
        '<button class="chip scan-results__add" data-ip="' + escapeHtml(d.ip) + '">+ Add</button>' +
        '</div>';
    }).join('');
    // Hosts that opened a port but answered NO miner protocol are listed
    // separately, without "+ Add": they are routers/NAS/printers as often as
    // they are authenticated ASICs, so the operator decides — the scanner no
    // longer labels them as miners.
    const otherRows = (candidates || []).map(function(d) {
      var ports = (d.open_ports || []).join(', ');
      var host = d.hostname ? ' <span class="scan-results__host">' + escapeHtml(d.hostname) + '</span>' : '';
      return '<div class="scan-results__item scan-results__item--other" data-ip="' + escapeHtml(d.ip) + '">' +
        '<span class="scan-results__ip">' + escapeHtml(d.ip) + '</span>' +
        '<span class="scan-results__ports">ports: ' + (ports || 'none') + '</span>' +
        host +
        '</div>';
    }).join('');
    const otherHead = otherRows
      ? '<div class="scan-results__subhead">' + (candidates.length) + ' host(s) with an open port but NO miner protocol — not labelled as miners</div>'
      : '';
    container.innerHTML = '<div class="scan-results__head">' + _ic('search', 10, true) + 'SCAN RESULTS <button class="chip scan-results__dismiss">' + _ic('x', 10, true) + 'dismiss</button></div>' + items + otherHead + otherRows;
    container.style.display = 'block';
    // Wire dismiss + per-device Add buttons
    container.querySelector('.scan-results__dismiss')?.addEventListener('click', function() {
      container.style.display = 'none';
    });
    container.querySelectorAll('.scan-results__add').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var ip = btn.getAttribute('data-ip') || '';
        if (ip) openAxeAddForm(ip);
      });
    });
  }

  // ── Helper: open the AXE add wizard (module scope on purpose) ─────────
  // The runtime-rendered empty state (renderAxeFleet) re-creates its
  // "+ Add Device" button on every render, so the opener must be reachable
  // from there too — not only from initAxeFleetControls(). BUG A, Issue #627.
  function cloudWizardView(isCloud) {
    const cloud = !!isCloud;
    return {
      isCloud: cloud,
      scanEnabled: !cloud,
      preferAgent: cloud,
      scanHint: cloud
        ? 'Subnet scan unavailable on cloud deploy — install the local agent.'
        : '',
    };
  }

  function deviceAddOutcome(status, data) {
    const body = data || {};
    if (status === 202 && body.queued) {
      return {
        ok: true,
        queued: true,
        isCloud: !!body.is_cloud,
        restored: !!body.restored,
        message: body.message || 'Queued for local agent',
        tone: 'info',
      };
    }
    if (status >= 200 && status < 300) {
      return {
        ok: true,
        queued: false,
        isCloud: !!body.is_cloud,
        restored: !!body.restored,
        message: body.message || 'added',
        tone: 'success',
      };
    }
    return {
      ok: false,
      queued: false,
      isCloud: !!body.is_cloud,
      restored: false,
      message: body.message || body.error || ('failed (' + status + ')'),
      tone: 'danger',
    };
  }

  function applyCloudWizardMode(isCloud) {
    const view = cloudWizardView(isCloud);
    const form = document.getElementById('axe-add-form');
    if (form) form.dataset.cloud = view.isCloud ? '1' : '0';
    const scanCard = document.querySelector('[data-wiz-method="scan"]');
    if (scanCard) {
      scanCard.disabled = !view.scanEnabled;
      scanCard.classList.toggle('is-disabled', !view.scanEnabled);
      if (view.scanHint) scanCard.title = view.scanHint;
      const desc = scanCard.querySelector('.axe-wiz__method-desc');
      if (desc && view.scanHint) desc.textContent = view.scanHint;
    }
    const cidrInput = document.getElementById('axe-scan-cidr');
    const scanBtn = document.getElementById('axe-scan-btn');
    if (cidrInput) cidrInput.disabled = !view.scanEnabled;
    if (scanBtn) scanBtn.disabled = !view.scanEnabled;
    return view;
  }

  function openAxeWizard() {
    resetAxeWizard();
    const form = dom.axeAddForm || document.getElementById('axe-add-form');
    if (!form) return;
    form.style.display = 'block';
    gotoAxeWizStep(1);
    authFetch('/api/axe-fleet/scan/subnets')
      .then(r => r.ok ? r.json() : { is_cloud: false })
      .then(d => applyCloudWizardMode(!!d.is_cloud))
      .catch(() => applyCloudWizardMode(false));
  }

  // ── Helper: open the AXE add form pre-filled with an IP ───────────────
  function openAxeAddForm(ip) {
    var form = dom.axeAddForm || document.getElementById('axe-add-form');
    var ipInput = document.getElementById('axe-add-ip');
    if (form && ipInput) {
      ipInput.value = ip || '';
      form.style.display = 'block';
      // Trigger the same onboarding wizard reset the add button uses
      if (typeof resetAxeWizard === 'function') resetAxeWizard();
    }
  }

  // ── FLEET COMMAND CENTER · WORKER INTELLIGENCE ────────────────────────
  // Per-worker live telemetry fed by the AXE FLEET /summary endpoint
  // (shares, reject ratio, temps, power, efficiency, latency, health).
  // Honest '—' whenever a firmware doesn't expose a field. Exception
  // hierarchy: WARNING/IDLE/PAUSED first, then OFFLINE/ERROR/CRITICAL,
  // healthy ONLINE workers last. Pure builder mirrored in tests.
  // Issue codes from /api/axe-fleet/health → short pt-BR chips (pure).
  const AXE_ISSUE_LABELS = {
    high_temperature: 'temperatura alta', high_vr_temperature: 'regulador quente',
    low_hashrate: 'hashrate abaixo do esperado', zero_hashrate: 'sem hashrate',
    high_hw_error_rate: 'erros de hardware', device_warning: 'atenção',
  };
  function axeIssueChips(issues) {
    if (!Array.isArray(issues)) return '';
    const labels = issues.map(code => AXE_ISSUE_LABELS[code]).filter(Boolean);
    if (!labels.length) return '';
    return '<div class="axe-card__issues">' + labels.map(l => '<span class="axe-issue-chip">' + escapeHtml(l) + '</span>').join('') + '</div>';
  }

  function buildCommandCenterRows(devices) {
    const rows = [];
    (devices || []).forEach(function (d) {
      const tel = d._telemetry || {};
      const health = d._health || {};
      const accepted = Number(tel.shares_accepted) || 0;
      const rejected = Number(tel.shares_rejected) || 0;
      const stale = Number(tel.shares_stale) || 0;
      const total = accepted + rejected;
      let rejectPct = null;
      if (total > 0) {
        rejectPct = Number(tel.hw_error_pct != null ? tel.hw_error_pct : (rejected / total) * 100);
      }
      // Last-share age in seconds (best-effort — firmware may not expose it).
      let lastShareAgo = null;
      const lst = tel.last_share_ts;
      if (lst != null && lst !== '') {
        let t = Number(lst);
        if (!isFinite(t) || t > 1e12) t = Date.parse(String(lst)) / 1000;
        if (isFinite(t) && t > 0) lastShareAgo = Math.max(0, Math.floor(Date.now() / 1000 - t));
      }
      rows.push({
        id: d.id || '',
        name: d.name || d.ip_address || '?',
        ip: d.ip_address || '',
        model: d.model || '',
        manufacturer: d.manufacturer || '',
        status: d.status || 'OFFLINE',
        agentManaged: !!d.agent_managed,
        hr: Number(tel.hashrate_hs) || 0,
        hrStr: tel.hashrate_str || fmt.hashrate(tel.hashrate_hs),
        temp: _numOrNull(tel.temperature),
        chipTemp: _numOrNull(tel.chip_temp),
        vrTemp: _numOrNull(tel.vr_temp),
        fan: tel.fan_rpm != null ? tel.fan_rpm : tel.fan_speed,
        power: _numOrNull(tel.power_watts),
        eff: _numOrNull(tel.efficiency_jth),
        sharesA: accepted, sharesR: rejected, sharesS: stale,
        rejectPct: rejectPct,
        bestDiff: tel.best_diff,
        poolDiff: tel.pool_diff,
        lastShareAgo: lastShareAgo,
        latencyMs: d.latency_ms,
        stratum: tel.stratum_status || '',
        healthScore: health.score != null ? health.score : null,
        advice: Array.isArray(d.advice) ? d.advice : [],
        caps: Array.isArray(d.capabilities) ? d.capabilities : [],
      });
    });
    // Exception hierarchy (research: manage by exception) — problems first.
    const order = { WARNING: 0, IDLE: 0, PAUSED: 0, OFFLINE: 1, ERROR: 1, CRITICAL: 1, ONLINE: 2, HASHING: 2 };
    rows.sort(function (a, b) {
      const oa = order[a.status] != null ? order[a.status] : 3;
      const ob = order[b.status] != null ? order[b.status] : 3;
      if (oa !== ob) return oa - ob;
      return String(a.name).localeCompare(String(b.name));
    });
    return rows;
  }

  function renderAxeFleet(data) {
    if (!dom.axeGrid) return;
    if (!data || !data.fleet_stats) {
      dom.axeGrid.innerHTML = '<div class="mkt-empty" style="padding:20px;text-align:center">no AxeOS devices connected — register your hardware to enable fleet monitoring' +
        '<div class="axe-empty__hint" style="margin-top:8px">⚠ O host precisa estar na mesma rede local dos miners (ou usar Tailscale para alcançá-los remotamente).</div></div>';
      dom.axeGrid.setAttribute('data-axe-rendered', '1');
      if (dom.axeFleetStatusBadge) dom.axeFleetStatusBadge.textContent = '0 devices';
      if (dom.axeFleetCountBadge) dom.axeFleetCountBadge.textContent = '0';
      return;
    }

    const fleet = data.fleet_stats || {};
    const devices = data.device_health || [];

    const count = value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
    const total = count(fleet.total_devices);
    const online = count(fleet.online);
    const warning = count(fleet.warning);
    const offline = count(fleet.offline);
    const countsKnown = [total, online, warning, offline].every(value => value !== null);
    // Reachable machines with an active issue (heat, low hashrate, WARNING);
    // falls back to the WARNING status count for older payloads.
    const attention = count(fleet.attention) !== null ? count(fleet.attention) : warning;

    // Summary stats
    if (dom.axeSummaryHr) dom.axeSummaryHr.textContent = fleet.total_hashrate_str || '—';
    if (dom.axeSummaryOnline) countUpValue(dom.axeSummaryOnline, online === null ? '—' : String(online));
    if (dom.axeSummaryWarning) countUpValue(dom.axeSummaryWarning, attention === null ? '—' : String(attention));
    if (dom.axeSummaryOffline) countUpValue(dom.axeSummaryOffline, offline === null ? '—' : String(offline));
    if (dom.axeSummaryHealth) dom.axeSummaryHealth.textContent = fleet.avg_health_score != null ? Math.round(fleet.avg_health_score) + '/100' : '—';
    if (dom.axeSummaryTemp) dom.axeSummaryTemp.textContent = fleet.avg_temperature_c != null ? fleet.avg_temperature_c.toFixed(1) + '°C' : '—';
    if (dom.axeSummaryPower) dom.axeSummaryPower.textContent = fleet.total_power_w != null ? fleet.total_power_w.toFixed(0) + 'W' : '—';
    if (dom.axeSummaryEff) dom.axeSummaryEff.textContent = fleet.efficiency_jth != null ? fleet.efficiency_jth.toFixed(1) + ' J/TH' : '—';
    if (dom.axeSummaryBest) dom.axeSummaryBest.textContent = fleet.best_diff ? fmt.diff(fleet.best_diff) : '—';

    // Count badge
    if (dom.axeFleetCountBadge) dom.axeFleetCountBadge.textContent = total === null ? '— devices' : total + ' device' + (total === 1 ? '' : 's');

    // Status badge
    if (dom.axeFleetStatusBadge) {
      if (!countsKnown) dom.axeFleetStatusBadge.textContent = 'UNKNOWN';
      else if (total === 0) dom.axeFleetStatusBadge.textContent = 'NO DEVICES';
      else if (fleet.offline === total) dom.axeFleetStatusBadge.textContent = 'ALL OFFLINE';
      else if (attention > 0) dom.axeFleetStatusBadge.textContent = attention + ' ATENÇÃO';
      else if (fleet.online === total) dom.axeFleetStatusBadge.textContent = 'ALL ONLINE';
      else dom.axeFleetStatusBadge.textContent = fleet.online + '/' + total + ' ONLINE';
      dom.axeFleetStatusBadge.className = 'badge';
      if (!countsKnown || total === 0) dom.axeFleetStatusBadge.classList.add('badge--mute');
      else if (offline === total) dom.axeFleetStatusBadge.classList.add('badge--red');
      else if (attention > 0) dom.axeFleetStatusBadge.classList.add('badge--amber');
      else dom.axeFleetStatusBadge.classList.add('badge--green');
    }

    // Group devices by status
    const onlineDevs = devices.filter(d => d.status === 'ONLINE' || d.status === 'HASHING');
    const warningDevs = devices.filter(d => d.status === 'WARNING');
    const staleDevs = devices.filter(d => d.status === 'STALE');
    const offlineDevs = devices.filter(d => d.status !== 'ONLINE' && d.status !== 'HASHING' && d.status !== 'WARNING' && d.status !== 'STALE');

    if (!devices.length) {
      // BUG A (Issue #627): the rendered empty state ships a REAL button and
      // wires it right here — the static template one is replaced by this
      // innerHTML, and a text-only empty state is a dead end for an operator
      // whose scan found nothing.
      dom.axeGrid.innerHTML = '<div class="axe-empty">no devices registered — add your first Bitaxe/NerdAxe via the + ADD button' +
        '<div class="axe-empty__action" style="margin:8px 0"><button class="btn btn--primary btn--mini" id="axe-empty-add">+ Add Device</button></div>' +
        '<div class="axe-empty__hint">⚠ Dashboard na nuvem não alcança a sua LAN (192.168.x.x não é roteável a partir do Render). Rode o <strong>AGENTE LOCAL</strong> na sua rede — Fleet → 🤖 CONNECT AGENT — ele descobre os miners e conecta para fora. (Self-host: rode o app na mesma Wi-Fi dos miners ou use um IP Tailscale.)</div></div>';
      dom.axeGrid.querySelector('#axe-empty-add')?.addEventListener('click', openAxeWizard);
      dom.axeGrid.setAttribute('data-axe-rendered', '1');
      return;
    }

    // Compute max hashrate for proportional bars
    const maxHr = Math.max(...devices.map(d => (d.telemetry && d.telemetry.hashrate_hs) || 0), 1);

    let html = '';

    // Online group
    if (onlineDevs.length) {
      html += '<div class="axe-group-header"><strong>' + onlineDevs.length + '</strong> ONLINE</div>';
      html += onlineDevs.map(d => _renderAxeCard(d, maxHr)).join('');
    }

    // Warning group
    if (warningDevs.length) {
      html += '<div class="axe-group-header"><strong>' + warningDevs.length + '</strong> WARNING</div>';
      html += warningDevs.map(d => _renderAxeCard(d, maxHr)).join('');
    }

    if (staleDevs.length) {
      html += '<div class="axe-group-header"><strong>' + staleDevs.length + '</strong> STALE</div>';
      html += staleDevs.map(d => _renderAxeCard(d, maxHr)).join('');
    }

    // Offline group
    if (offlineDevs.length) {
      html += '<div class="axe-group-header"><strong>' + offlineDevs.length + '</strong> OFFLINE</div>';
      html += offlineDevs.map(d => _renderAxeCard(d, maxHr)).join('');
    }

    dom.axeGrid.innerHTML = html;
    // JS-render marker: e2e tests use this to know the grid was painted by
    // fetchAxeFleet() (the old probe — absence of #axe-empty-add — became
    // ambiguous once the runtime empty state legitimately carries that button).
    dom.axeGrid.setAttribute('data-axe-rendered', '1');

    // Attach click handlers for detail panel
    dom.axeGrid.querySelectorAll('.axe-card').forEach(card => {
      card.addEventListener('click', (e) => {
        // Ignore clicks on command buttons (they have their own handler)
        if (e.target.closest('.axe-cmd-btn')) return;
        const id = card.dataset.deviceId;
        if (id) openAxeDetail(id);
      });
    });

    // Attach command button handlers (shared with the FLEET COMMAND CENTER
    // cards — one implementation via _handleAxeCmdClick).
    dom.axeGrid.querySelectorAll('.axe-cmd-btn').forEach(btn => {
      btn.addEventListener('click', (e) => { e.stopPropagation(); _handleAxeCmdClick(btn); });
    });
  }

  // Native <dialog>.showModal() provides browser-managed focus trapping and
  // focus restoration that window.confirm() does not expose to DOM-based QA.
  // Keep this keyboard-first interaction instantaneous; it needs no motion.
  var _axeCommandConfirmationOpen = false;
  function confirmAxeCommand(command, returnFocus) {
    if (_axeCommandConfirmationOpen) return Promise.resolve(false);
    _axeCommandConfirmationOpen = true;
    var commandLabels = {
      restart: 'reinício',
      pause: 'pausa',
      resume: 'retomada',
      identify: 'identificação',
    };
    var actionLabel = commandLabels[command] || command;

    var dialog = document.createElement('dialog');
    dialog.className = 'axe-command-dialog';
    dialog.setAttribute('aria-labelledby', 'axe-command-dialog-title');
    dialog.setAttribute('aria-describedby', 'axe-command-dialog-description');

    var title = document.createElement('h2');
    title.id = 'axe-command-dialog-title';
    title.textContent = 'Confirmar comando no minerador';

    var description = document.createElement('p');
    description.id = 'axe-command-dialog-description';
    description.textContent = command === 'restart'
      ? 'Reiniciar este minerador? Ele ficará offline por cerca de 30 segundos.'
      : command === 'pause'
        ? 'Pausar a mineração neste dispositivo? Use Retomar para reiniciar.'
        : 'Executar ' + actionLabel + ' neste minerador?';

    var actions = document.createElement('div');
    actions.className = 'axe-command-dialog__actions';
    var cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn';
    cancel.textContent = 'Cancelar';
    cancel.autofocus = true;
    var confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'btn btn--danger';
    confirm.textContent = 'Confirmar ' + actionLabel;
    actions.append(cancel, confirm);
    dialog.append(title, description, actions);

    return new Promise(function(resolve) {
      var settled = false;
      function finish(accepted) {
        if (settled) return;
        settled = true;
        _axeCommandConfirmationOpen = false;
        if (dialog.open) dialog.close();
        dialog.remove();
        if (returnFocus && returnFocus.isConnected) returnFocus.focus();
        resolve(accepted);
      }
      cancel.addEventListener('click', function() { finish(false); });
      confirm.addEventListener('click', function() { finish(true); });
      dialog.addEventListener('cancel', function(event) {
        event.preventDefault();
        finish(false);
      });
      dialog.addEventListener('keydown', function(event) {
        if (event.key !== 'Tab') return;
        var stops = Array.from(dialog.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )).filter(function(element) {
          return element.getClientRects().length > 0;
        });
        if (!stops.length) return;
        var first = stops[0];
        var last = stops[stops.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      });
      document.body.appendChild(dialog);
      dialog.showModal();
      cancel.focus();
    });
  }

  // ── Shared axe-fleet command router ──────────────────────────────────
  // restart/identify → agent queue via authFetch (Bearer); pause/resume →
  // core route. Used by both the AXE FLEET grid and the FLEET COMMAND
  // CENTER worker cards. The routing decision is mirrored in tests.
  async function _handleAxeCmdClick(btn) {
    const deviceId = btn.dataset.deviceId;
    const command = btn.dataset.cmd;
    if (!deviceId || !command) return;

    // Explicit human confirmation for every physical state change.
    if (!(await confirmAxeCommand(command, btn))) return;

    // Captura o label original (ex.: '↻' no botão mini da tabela) para
    // restaurar exatamente o que havia — sem hardcodar o texto do botão.
    const originalLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = '...';

    // FIX (auditoria UI): os cards do AXE FLEET vivem no axe registry
    // (tenant-scoped) e devices agent-managed só podem ser controlados
    // através da fila do AGENTE LOCAL. A rota core /api/devices/<id>/command
    // consulta o core registry — para estes devices ela responde 404 e o
    // miner NUNCA reinicia (teatro). Roteamos restart/identify/pause/resume
    // para os endpoints /api/axe-fleet/devices/<id>/{restart|identify|
    // pause|resume}, que enfileiram no agente (agent-managed) ou executam
    // direto no AxeOS HTTP API, e exigem o Bearer do tenant (authFetch).
    const isAgentRouted = command === 'restart' || command === 'identify' ||
      command === 'pause' || command === 'resume';
    const url = isAgentRouted
      ? '/api/axe-fleet/devices/' + encodeURIComponent(deviceId) + '/' + command
      : '/api/devices/' + encodeURIComponent(deviceId) + '/command';
    const payload = isAgentRouted ? { dry_run: false } : { command: command, dry_run: false };
    const opts = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    };
    try {
      const send = authFetch;
      let resp = await send(url, opts);
      let data = await resp.json().catch(() => ({}));
      // The server owns the authorization to execute a physical action. The
      // browser confirmation above informs the operator; this short-lived,
      // one-time token makes the second step enforceable at the API boundary.
      if (data.confirmation_required && data.confirmation_token) {
        resp = await send(url, {
          ...opts,
          body: JSON.stringify({ ...payload, confirmation_token: data.confirmation_token }),
        });
        data = await resp.json().catch(() => ({}));
      }
      if (data.success) {
        const name = btn.closest('.axe-card, .fcc-card')?.querySelector('.axe-card__name, .fcc-card__name')?.textContent || 'device';
        showToast('success', (data.message || command + ' sent to ' + name));
      } else {
        showToast('error', data.error || ('Command failed (' + resp.status + ')'));
      }
    } catch (err) {
      showToast('error', 'Network error: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = originalLabel;
      if (btn.isConnected) btn.focus();
    }
  }
  function _renderAxeCard(d, maxHr) {
    maxHr = maxHr || 1;
    const tel = d.telemetry || {};
    const status = d.status || 'OFFLINE';
    const isOnline = status === 'ONLINE' || status === 'HASHING';
    const isWarning = status === 'WARNING';
    const isStale = status === 'STALE';
    const isOffline = !isOnline && !isWarning && !isStale;
    const statusClass = isOnline ? 'online' : isWarning ? 'warning' : isStale ? 'warning' : 'offline';
    const hrStr = tel.hashrate_str || '—';

    // Health score ring
    const hs = d.health_score || 0;
    const circumference = 2 * Math.PI * 14; // r=14
    const offset = circumference * (1 - hs / 100);
    const hasIssue = Array.isArray(d.issues) && d.issues.length > 0;
    const healthColor = hs < 50 ? 'var(--accent-red)' : (hs < 80 || hasIssue) ? 'var(--accent-amber)' : 'var(--accent-green)';
    const healthSvg = '<svg viewBox="0 0 32 32"><circle class="axe-card__health-bg" cx="16" cy="16" r="14"/><circle class="axe-card__health-fill" cx="16" cy="16" r="14" stroke="' + healthColor + '" stroke-dasharray="' + circumference + '" stroke-dashoffset="' + offset + '"/></svg>';

    // Capability badges
    const caps = d.capabilities || [];
    const capHtml = caps.slice(0, 5).map(c => '<span class="axe-cap-badge is-supported">' + escapeHtml(c) + '</span>').join('');

    // Stats — Fase 5: chip temp, VR temp, hashrate windows with NOT AVAILABLE fallback.
    // NOTE: _num() guard (shared, defined near fmt) — backend may send the
    // literal string "NOT AVAILABLE" for missing fields (core /api/devices
    // normalizes), so a plain != null check would crash .toFixed().
    const _NA = 'NOT AVAILABLE';
    const chipTemp = fmt.num(tel.chip_temp) ? tel.chip_temp.toFixed(0) + '°C' : (fmt.num(tel.temp_asic) ? tel.temp_asic.toFixed(0) + '°C' : (fmt.num(tel.temperature) ? tel.temperature.toFixed(0) + '°C' : _NA));
    const vrTemp = fmt.num(tel.vr_temp) ? tel.vr_temp.toFixed(0) + '°C' : (fmt.num(tel.temp_vreg) ? tel.temp_vreg.toFixed(0) + '°C' : _NA);
    const hr1h = fmt.num(tel.hashrate_1h) ? fmt.hashrate(tel.hashrate_1h) : _NA;
    const temp = fmt.num(tel.temperature) ? tel.temperature.toFixed(0) + '°C' : '—';
    const bestDiff = tel.best_diff ? fmt.diff(tel.best_diff) : '—';
    const shares = tel.shares_accepted != null ? Number(tel.shares_accepted).toLocaleString() : '—';
    const worker = tel.pool_user ? String(tel.pool_user) : '—';
    const uptime = tel.uptime_str || '—';
    const freq = tel.frequency_mhz ? tel.frequency_mhz + ' MHz' : '—';
    const hw = tel.hw_error_pct != null ? tel.hw_error_pct.toFixed(2) + '%' : '—';
    // FLEET audit G1: EFF + POWER were computed but never rendered on the
    // card. Fallback NOT AVAILABLE like CHIP/VR/HR 1H (honest, no zeros).
    const power = fmt.num(tel.power_watts) ? tel.power_watts.toFixed(0) + 'W' : _NA;
    const eff = fmt.num(tel.efficiency_jth) ? tel.efficiency_jth.toFixed(2) + ' J/TH' + (tel.efficiency_calc ? ' · calc' : '') : _NA;
    const issueChips = axeIssueChips(d.issues);

    // ── FLEET audit: PING + POOL + advice chips ──
    // latency_ms is probed by the backend per reachable device; the card
    // colors it by band (green ≤50ms, amber ≤150ms, red >150ms).
    const pingMs = fmt.num(d.latency_ms) ? d.latency_ms : null;
    const pingStr = pingMs != null ? pingMs + 'ms' : '—';
    const pingClass = pingMs == null ? '' : (pingMs <= 50 ? 'green' : pingMs <= 150 ? 'gold' : 'red');
    // POOL: prefer the pool host from pool_url, fall back to stratum_status.
    let poolStr = tel.stratum_status || '—';
    const poolRaw = tel.pool_url || '';
    if (poolRaw) {
      const host = String(poolRaw).replace(/^stratum\+tcp:\/\//, '').replace(/^[^@]+@/, '').split(':')[0];
      if (host) poolStr = host;
    }
    // Advice chips from the backend rule engine (healthy fleet → empty).
    const adviceList = Array.isArray(d.advice) ? d.advice : [];
    const adviceHtml = adviceList.length
      ? '<div class="axe-card__advice">' + adviceList.map(a => '<span class="axe-card__advice-chip">' + escapeHtml(a) + '</span>').join('') + '</div>'
      : '';

    // Check if any commands are supported
    var supportedCmds = d.capabilities || [];
    var hasCommands = supportedCmds.indexOf('restart') >= 0 || supportedCmds.indexOf('identify') >= 0 || supportedCmds.indexOf('pause') >= 0 || supportedCmds.indexOf('resume') >= 0;

    return '<div class="axe-card ' + (isOnline ? 'is-online' : isWarning ? 'is-warning' : 'is-offline') + '" data-device-id="' + escapeHtml(d.id) + '">' +
      '<div class="axe-card__head">' +
        '<div class="axe-card__health">' + healthSvg + '<span class="axe-card__health-label" style="color:' + healthColor + '">' + hs + '</span></div>' +
        '<div style="display:flex;flex-direction:column;gap:2px;flex:1;padding-left:10px">' +
          '<div style="display:flex;align-items:center;gap:6px">' +
            '<span class="axe-card__name">' + escapeHtml(d.name) + '</span>' +
            '<span class="axe-card__status-dot ' + statusClass + '"></span>' +
          '</div>' +
          // FLEET audit G2: manufacturer from the payload (fleet_health
          // serializes it). Fallback NOT AVAILABLE when absent.
          '<div class="axe-card__model">' + (d.manufacturer ? escapeHtml(d.manufacturer) + ' · ' : '') + escapeHtml(d.model || 'modelo não informado') + ' · ' + hrStr + '</div>' +
        '</div>' +
      '</div>' +
      issueChips +
      (caps.length ? '<div class="axe-card__caps">' + capHtml + '</div>' : '') +
      '<div class="axe-card__mh-wrap"><div class="axe-card__mh-bar" style="width:' + Math.min(100, ((tel.hashrate_hs || 0) / maxHr) * 100) + '%"></div></div>' +
      '<div class="axe-card__stats">' +
        '<div class="axe-card__stat"><div class="lbl">TEMP</div><div class="val ' + (fmt.num(tel.temperature) && tel.temperature > 70 ? 'red' : fmt.num(tel.temperature) && tel.temperature > 55 ? 'gold' : 'green') + '">' + temp + '</div></div>' +
        '<div class="axe-card__stat"><div class="lbl">CHIP</div><div class="val cyan">' + chipTemp + '</div></div>' +
        '<div class="axe-card__stat"><div class="lbl">VR</div><div class="val cyan">' + vrTemp + '</div></div>' +
        '<div class="axe-card__stat"><div class="lbl">HR 1H</div><div class="val cyan">' + hr1h + '</div></div>' +
        '<div class="axe-card__stat"><div class="lbl">EFF</div><div class="val cyan">' + eff + '</div></div>' +
        '<div class="axe-card__stat"><div class="lbl">POWER</div><div class="val cyan">' + power + '</div></div>' +
        '<div class="axe-card__stat"><div class="lbl">DIFF</div><div class="val gold">' + bestDiff + '</div></div>' +
        '<div class="axe-card__stat"><div class="lbl">SHARES</div><div class="val cyan">' + shares + '</div></div>' +
        '<div class="axe-card__stat"><div class="lbl">WORKER</div><div class="val cyan">' + escapeHtml(worker) + '</div></div>' +
        '<div class="axe-card__stat"><div class="lbl">UPTIME</div><div class="val cyan">' + uptime + '</div></div>' +
        '<div class="axe-card__stat"><div class="lbl">PING</div><div class="val ' + pingClass + '">' + pingStr + '</div></div>' +
        '<div class="axe-card__stat"><div class="lbl">POOL</div><div class="val cyan" title="' + escapeHtml(tel.pool_url || tel.stratum_status || '') + '">' + escapeHtml(poolStr) + '</div></div>' +
      '</div>' +
      adviceHtml +
      (hasCommands ? '<div class="axe-card__cmds">' +
        (supportedCmds.indexOf('restart') >= 0 ? '<button class="axe-cmd-btn axe-cmd-btn--restart" data-device-id="' + escapeHtml(d.id) + '" data-cmd="restart">↻ Restart</button>' : '') +
        (supportedCmds.indexOf('identify') >= 0 ? '<button class="axe-cmd-btn axe-cmd-btn--identify" data-device-id="' + escapeHtml(d.id) + '" data-cmd="identify">◈ Identify</button>' : '') +
        (supportedCmds.indexOf('pause') >= 0 ? '<button class="axe-cmd-btn axe-cmd-btn--pause" data-device-id="' + escapeHtml(d.id) + '" data-cmd="pause">⎔ Pause</button>' : '') +
        (supportedCmds.indexOf('resume') >= 0 ? '<button class="axe-cmd-btn axe-cmd-btn--resume" data-device-id="' + escapeHtml(d.id) + '" data-cmd="resume">▶ Resume</button>' : '') +
      '</div>' : '<div class="axe-card__cmds axe-card__cmds--ro"><span class="axe-card__ro-badge">READ-ONLY</span></div>') +
    '</div>';
  }

  let _axeDetailChart = null;
  let _axeDetailRequestGeneration = 0;
  let _axeHistoryRequestGeneration = 0;
  let _operationalEvidenceSession = null;

  function _clearAxeHistory() {
    _axeHistoryRequestGeneration++;
    if (_axeDetailChart) { _axeDetailChart.destroy(); _axeDetailChart = null; }
    const wrap = document.getElementById('axe-detail-chart-wrap');
    const canvas = document.getElementById('axe-detail-chart');
    const status = document.getElementById('axe-detail-chart-status');
    const count = document.getElementById('axe-detail-chart-count');
    if (wrap) { wrap.style.display = 'none'; wrap.setAttribute('aria-busy', 'false'); }
    if (canvas) canvas.hidden = true;
    if (status) status.textContent = '';
    if (count) count.textContent = '—';
  }

  function resetAxeDetail() {
    _axeDetailRequestGeneration++;
    _clearAxeHistory();
    if (dom.axeDetail) dom.axeDetail.style.display = 'none';
    if (dom.axeDetailTitle) dom.axeDetailTitle.textContent = '';
    if (dom.axeDetailBody) { dom.axeDetailBody.innerHTML = ''; dom.axeDetailBody.setAttribute('aria-busy', 'false'); }
  }

  function syncOperationalEvidenceSession(tenant, connected, force) {
    const key = JSON.stringify([tenant || 'default', !!connected]);
    if (_operationalEvidenceSession === key && !force) return;
    _operationalEvidenceSession = key;
    resetAxeDetail();
    resetAxeFleetEvidence();
    _axeAgentSessionGeneration++;
    if (typeof _resetAxeAgentPanel === 'function') _resetAxeAgentPanel();
    if (typeof resetFleetSummaryEvidence === 'function') resetFleetSummaryEvidence();
    if (typeof resetAdminEvidence === 'function') resetAdminEvidence();
    if (typeof resetWalletHistoryEvidence === 'function') resetWalletHistoryEvidence();
    if (typeof resetAutomationEvidence === 'function') resetAutomationEvidence();
  }

  async function openAxeDetail(deviceId) {
    if (!dom.axeDetail || !dom.axeDetailTitle || !dom.axeDetailBody) return;
    const generation = ++_axeDetailRequestGeneration;
    _clearAxeHistory();
    dom.axeDetail.style.display = 'block';
    dom.axeDetailTitle.textContent = 'Loading device...';
    dom.axeDetailBody.setAttribute('aria-busy', 'true');
    dom.axeDetailBody.innerHTML = '<div class="axe-detail__loading operational-loading" role="status">loading telemetry…</div>';
    try {
      const response = await authFetch('/api/axe-fleet/devices/' + encodeURIComponent(deviceId));
      if (generation !== _axeDetailRequestGeneration) return;
      if (!response.ok) {
        dom.axeDetailTitle.textContent = response.status === 401 || response.status === 403 ? 'Access required' : 'Device unavailable';
        dom.axeDetailBody.textContent = (response.status === 401 || response.status === 403 ? 'Access required. ' : '') + 'Device telemetry request failed (HTTP ' + response.status + '). Reopen the device to retry.';
        return;
      }
      const data = await response.json();
      if (generation !== _axeDetailRequestGeneration) return;
      if (!data || !data.device || typeof data.device !== 'object' || Array.isArray(data.device)) throw new Error('Invalid device response');
      const dev = data.device;
      const tel = data.latest_telemetry || {};
      dom.axeDetailTitle.textContent = dev.name || 'Device';
        const items = [
          { lbl: 'Model', val: dev.model || 'unknown' },
          { lbl: 'Firmware', val: (dev.firmware || '') + ' ' + (dev.firmware_version || '') },
          { lbl: 'IP Address', val: dev.ip_address || '—' },
          { lbl: 'Status', val: dev.status || 'UNKNOWN', cls: dev.status === 'ONLINE' ? 'green' : 'red' },
          { lbl: 'Hashrate', val: fmt.num(tel.hashrate_hs) ? fmt.hashrate(tel.hashrate_hs) : '—' },
          { lbl: 'Hashrate 1m', val: fmt.num(tel.hashrate_1m) ? fmt.hashrate(tel.hashrate_1m) : 'NOT AVAILABLE' },
          { lbl: 'Hashrate 10m', val: fmt.num(tel.hashrate_10m) ? fmt.hashrate(tel.hashrate_10m) : 'NOT AVAILABLE' },
          { lbl: 'Hashrate 1h', val: fmt.num(tel.hashrate_1h) ? fmt.hashrate(tel.hashrate_1h) : 'NOT AVAILABLE' },
          { lbl: 'Chip Temp', val: fmt.num(tel.chip_temp) ? tel.chip_temp + '°C' : (fmt.num(tel.temp_asic) ? tel.temp_asic + '°C' : 'NOT AVAILABLE'), cls: fmt.num(tel.chip_temp) && tel.chip_temp > 70 ? 'red' : 'green' },
          { lbl: 'VR Temp', val: fmt.num(tel.vr_temp) ? tel.vr_temp + '°C' : (fmt.num(tel.temp_vreg) ? tel.temp_vreg + '°C' : 'NOT AVAILABLE') },
          { lbl: 'Temperature', val: fmt.num(tel.temperature) ? tel.temperature + '°C' : '—', cls: fmt.num(tel.temperature) && tel.temperature > 70 ? 'red' : 'green' },
          { lbl: 'Power', val: fmt.num(tel.power_watts) ? tel.power_watts + ' W' : '—' },
          { lbl: 'Frequency', val: fmt.num(tel.frequency_mhz) ? tel.frequency_mhz + ' MHz' : '—' },
          { lbl: 'Voltage', val: fmt.num(tel.voltage_mv) ? tel.voltage_mv + ' mV' : '—' },
          { lbl: 'Best Diff', val: fmt.num(tel.best_diff) ? fmt.diff(tel.best_diff) : '—', cls: 'gold' },
          { lbl: 'Shares Accepted', val: tel.shares_accepted != null ? tel.shares_accepted.toLocaleString() : '—' },
          { lbl: 'Shares Rejected', val: tel.shares_rejected != null ? tel.shares_rejected.toLocaleString() : '—' },
          { lbl: 'HW Error %', val: fmt.num(tel.hw_error_pct) ? tel.hw_error_pct.toFixed(2) + '%' : '—', cls: fmt.num(tel.hw_error_pct) && tel.hw_error_pct > 1 ? 'red' : 'green' },
          { lbl: 'Efficiency', val: fmt.num(tel.efficiency_jth) ? tel.efficiency_jth.toFixed(1) + ' J/TH' : '—' },
          { lbl: 'Uptime', val: tel.uptime_str || '—' },
          { lbl: 'Free Heap', val: fmt.num(tel.free_heap) ? tel.free_heap.toLocaleString() + ' B' : '—' },
          { lbl: 'WiFi RSSI', val: tel.wifi_rssi != null ? tel.wifi_rssi + ' dBm' : '—' },
          { lbl: 'Last Seen', val: dev.last_seen ? fmt.age(dev.last_seen) : '—' },
        ];

        dom.axeDetailBody.innerHTML = items.map(it =>
          '<div class="axe-detail__item"><div class="lbl">' + escapeHtml(it.lbl) + '</div><div class="val' + (it.cls ? ' ' + escapeHtml(it.cls) : '') + '">' + escapeHtml(String(it.val)) + '</div></div>'
        ).join('');

      await loadDeviceHistoryChart(deviceId, generation);
    } catch (e) {
      if (generation !== _axeDetailRequestGeneration) return;
      dom.axeDetailTitle.textContent = 'Device unavailable';
      dom.axeDetailBody.textContent = 'Error loading device telemetry. Reopen the device to retry.';
    } finally {
      if (generation === _axeDetailRequestGeneration) dom.axeDetailBody.setAttribute('aria-busy', 'false');
    }
  }

  // One owner for the selected device and its asynchronous history response.
  async function loadDeviceHistoryChart(deviceId, detailGeneration = _axeDetailRequestGeneration) {
    _clearAxeHistory();
    const generation = _axeHistoryRequestGeneration;
    const current = () => generation === _axeHistoryRequestGeneration && detailGeneration === _axeDetailRequestGeneration;
    const wrap = document.getElementById('axe-detail-chart-wrap');
    const canvas = document.getElementById('axe-detail-chart');
    const countBadge = document.getElementById('axe-detail-chart-count');
    const status = document.getElementById('axe-detail-chart-status');
    if (!wrap || !canvas) return;
    const showState = (label, message) => {
      wrap.style.display = 'block';
      wrap.setAttribute('aria-busy', label === 'loading' ? 'true' : 'false');
      if (countBadge) countBadge.textContent = label;
      if (status) status.textContent = message;
      canvas.hidden = true;
    };
    showState('loading', 'Loading retained telemetry…');
    if (typeof Chart === 'undefined') { showState('unavailable', 'Chart renderer unavailable.'); return; }
    try {
      const response = await authFetch('/api/axe-fleet/devices/' + encodeURIComponent(deviceId) + '/history?limit=120');
      if (!current()) return;
      if (!response.ok) {
        showState(response.status === 401 || response.status === 403 ? 'access required' : 'error', 'Telemetry history unavailable (HTTP ' + response.status + '). Reopen the device to retry.');
        return;
      }
      const data = await response.json();
      if (!current()) return;
      if (!data || !Array.isArray(data.history)) throw new Error('Invalid telemetry history');
      const rows = data.history.filter(row => row && fmt.num(row.ts) && row.ts > 0 && Number.isFinite(new Date(row.ts * 1000).getTime()));
      if (!rows.length) {
        showState(data.history.length ? 'unknown' : 'empty', data.history.length ? 'Retained samples have no usable timestamps; observation times are unknown.' : 'No retained telemetry samples for this device.');
        return;
      }
      if (!rows.some(row => fmt.num(row.hashrate) || fmt.num(row.temperature) || fmt.num(row.efficiency_jth))) {
        showState('unknown', 'Retained samples have no numeric measurements for these series.');
        return;
      }
      const numeric = value => fmt.num(value) ? value : null;
      const radius = field => {
        const present = rows.map(row => numeric(row[field]) != null);
        if (present.filter(Boolean).length === 1) return 3;
        return present.map((value, i) => value && !present[i - 1] && !present[i + 1] ? 3 : 0);
      };
      const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const labels = rows.map(row => new Date(row.ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      wrap.style.display = 'block';
      wrap.setAttribute('aria-busy', 'false');
      canvas.hidden = false;
      if (countBadge) countBadge.textContent = rows.length + (rows.length === 1 ? ' point' : ' points');
      if (status) status.textContent = 'Source: retained device telemetry · up to 120 samples · received ' + new Date().toLocaleTimeString();
      _axeDetailChart = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
          labels: labels,
          datasets: [
            { label: 'Hashrate TH/s', data: rows.map(row => numeric(row.hashrate) == null ? null : row.hashrate / 1e12), borderColor: 'rgb(6,214,240)', backgroundColor: 'rgba(6,214,240,0.06)', tension: 0.3, pointRadius: radius('hashrate'), fill: true, yAxisID: 'y' },
            { label: 'Temp °C', data: rows.map(row => numeric(row.temperature)), borderColor: 'rgb(255,160,0)', backgroundColor: 'transparent', tension: 0.3, pointRadius: radius('temperature'), borderDash: [4, 2], yAxisID: 'y1' },
            { label: 'Eff J/TH', data: rows.map(row => numeric(row.efficiency_jth)), borderColor: 'rgb(186,133,224)', backgroundColor: 'transparent', tension: 0.3, pointRadius: radius('efficiency_jth'), borderDash: [2, 3], yAxisID: 'y2' },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: reducedMotion ? false : { duration: 180 },
          interaction: { mode: 'index', intersect: false },
          scales: {
            x: { ticks: { color: cssVar('--text-tertiary'), maxTicksLimit: 10, font: { size: 9 } }, grid: { color: 'rgba(94,89,82,0.12)' } },
            y: { type: 'linear', position: 'left', title: { display: true, text: 'TH/s', color: 'rgb(6,214,240)' }, ticks: { color: cssVar('--text-tertiary'), font: { size: 9 } }, grid: { color: 'rgba(94,89,82,0.10)' } },
            y1: { type: 'linear', position: 'right', title: { display: true, text: '°C', color: 'rgb(255,160,0)' }, ticks: { color: cssVar('--text-tertiary'), font: { size: 9 } }, grid: { display: false } },
            y2: { type: 'linear', position: 'right', title: { display: true, text: 'J/TH', color: 'rgb(186,133,224)' }, ticks: { color: cssVar('--text-tertiary'), font: { size: 9 } }, grid: { display: false } },
          },
          plugins: { legend: { labels: { color: cssVar('--text-secondary'), font: { size: 9 }, usePointStyle: true, padding: 12 } } },
        },
      });
    } catch (e) {
      if (current()) showState('error', 'Error loading telemetry history. Reopen the device to retry.');
    }
  }

  // ── AXE FLEET: LAN discovery (subnet scan) ───────────────────────────
  // Automatic miner detection so the operator never types an IP. Flow:
  //  1. POST /api/axe-fleet/scan {cidr}  → 202 {scan_id}
  //  2. Poll GET /api/axe-fleet/scan/<id> every 1.5s (progress + found)
  //  3. Render found miners as rows with a per-row ADD button that reuses
  //     the same addAxeDevice() as the manual form.
  function renderAxeScanResults(found, scan) {
    const box = dom.axeScanResults;
    if (!box) return;
    if (!found || !found.length) {
      // No miners: surface the alive-vs-miner layer (hosts whose TCP port
      // opened but no miner protocol answered) and the private-LAN topology
      // hint — a flat "no miners found" hides whether the subnet is even
      // reachable (cloud dashboard vs home LAN).
      const alive = (scan && scan.alive) || 0;
      const hint = (scan && scan.hint) || '';
      let html = '<div style="font-size:9px;color:var(--text-tertiary)">no miners found on this subnet</div>';
      if (alive > 0) {
        html += '<div style="font-size:9px;color:var(--text-secondary);margin-top:4px">' + alive + ' host(s) alive (porta TCP aberta) mas sem protocolo de miner — possíveis ASICs com API autenticada/firewall. Verifique com TEST CONNECTIVITY em um IP específico.</div>';
      }
      if (hint) {
        html += '<div style="font-size:9px;color:var(--amber);margin-top:4px">' + escapeHtml(hint) + '</div>';
      }
      box.innerHTML = html;
      return;
    }
    const rows = found.map(d => {
      const ip = escapeHtml(d.ip || '');
      const model = escapeHtml(d.model || 'unknown');
      const host = escapeHtml(d.hostname || '');
      const type = d.type === 'cgminer' ? 'CGMINER' : 'BITAXE';
      const hr = d.hashrate_hs ? fmt.hashrate(d.hashrate_hs) : '';
      const title = escapeHtml([d.firmware, d.version].filter(Boolean).join(' ') || 'miner');
      return `<div class="axe-scan__row" data-ip="${ip}" style="display:flex;gap:6px;align-items:center;padding:2px 0;border-bottom:1px dashed var(--border-subtle);font-size:10px">
        <span class="badge badge--green" style="font-size:7px;min-width:48px">${type}</span>
        <span style="color:var(--text-primary)" title="${title}">${ip}</span>
        <span style="color:var(--text-secondary)" title="${title}">${model}${host ? ' · ' + host : ''}</span>
        ${hr ? `<span style="color:var(--text-tertiary)">${escapeHtml(hr)}</span>` : ''}
        <button class="chip axe-scan-add" data-ip="${ip}" data-model="${model}" data-host="${host}" data-fw="${escapeHtml(d.firmware || '')}" data-ver="${escapeHtml(d.version || '')}" data-hr="${Number(d.hashrate_hs) || 0}" style="margin-left:auto;font-size:8px">+ ADD</button>
      </div>`;
    }).join('');
    box.innerHTML = rows;
    // Scan ADD opens the wizard's confirm step (step 3) with the detected
    // miner pre-filled — a single place to review + name before registering.
    box.querySelectorAll('.axe-scan-add').forEach(btn => {
      btn.addEventListener('click', () => {
        _axeWizState.ip = btn.getAttribute('data-ip') || '';
        _axeWizState.mode = 'scan';
        _axeWizState.device = {
          protocol: btn.getAttribute('data-model') ? 'bitaxe' : '',
          model: btn.getAttribute('data-model') || 'miner',
          hostname: btn.getAttribute('data-host') || '',
          firmware: btn.getAttribute('data-fw') || '',
          version: btn.getAttribute('data-ver') || '',
          hashrate_hs: Number(btn.getAttribute('data-hr') || 0),
        };
        if (dom.axeAddName) dom.axeAddName.value = btn.getAttribute('data-model') || '';
        if (dom.axeManualNameRow) dom.axeManualNameRow.style.display = 'block';
        renderAxeConfirm();
        gotoAxeWizStep(3);
      });
    });
  }

  async function startAxeScan(cidr) {
    const statusEl = dom.axeScanStatus;
    const btn = dom.axeScanBtn;
    const cidrInput = dom.axeScanCidr;
    if (btn) btn.disabled = true;
    if (statusEl) { statusEl.textContent = '> scanning ' + cidr + '…'; statusEl.style.color = 'var(--text-tertiary)'; }
    try {
      const r = await authFetch('/api/axe-fleet/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cidr })
      });
      const data = await r.json();
      if (data && data.is_cloud) {
        applyCloudWizardMode(true);
        if (statusEl) {
          statusEl.textContent = data.message || data.error || 'scan unavailable on cloud';
          statusEl.style.color = 'var(--cyan)';
        }
        showToast('info', data.message || data.error || 'Use CONNECT AGENT.');
        setAxeWizMode('agent');
        return;
      }
      if (!r.ok || !data.scan_id) {
        if (statusEl) { statusEl.textContent = '✗ ' + ((data && (data.message || data.error)) || 'scan failed'); statusEl.style.color = 'var(--accent-red)'; }
        return;
      }
      const scanId = data.scan_id;
      // Poll until done
      for (let i = 0; i < 240; i++) {  // ~6 min cap
        await new Promise(res => setTimeout(res, 1500));
        try {
          const p = await authFetch('/api/axe-fleet/scan/' + scanId);
          const pd = await p.json();
          const s = pd.scan || {};
          const scanned = s.scanned || 0;
          const total = s.total || 0;
          if (statusEl) statusEl.textContent = `> probing ${scanned}/${total} hosts…`;
          if (s.status === 'done' || s.status === 'error') {
            if (statusEl) {
              const foundN = (s.found || []).length;
              const aliveN = s.alive || 0;
              statusEl.textContent = s.error ? '? ' + s.error : foundN > 0 ? `✓ ${foundN} miner(s) found` : (aliveN > 0 ? `✓ 0 miners · ${aliveN} host(s) alive sem protocolo` : '✓ 0 miners — nada respondeu');
              statusEl.style.color = s.error ? 'var(--accent-red)' : 'var(--accent-green)';
            }
            renderAxeScanResults(s.found || [], s);
            return;
          }
        } catch (e) { /* transient poll failure — keep polling */ }
      }
      if (statusEl) { statusEl.textContent = '? scan timed out'; statusEl.style.color = 'var(--accent-red)'; }
    } catch (e) {
      if (statusEl) { statusEl.textContent = '? network error: ' + e.message; statusEl.style.color = 'var(--accent-red)'; }
    } finally {
      const cloud = document.getElementById('axe-add-form')?.dataset.cloud === '1';
      if (btn) btn.disabled = cloud;
      if (cidrInput) cidrInput.disabled = cloud;
    }
  }

  function initAxeScanControls() {
    const cidrInput = dom.axeScanCidr;
    const btn = dom.axeScanBtn;
    if (!cidrInput || !btn) return;
    // Prefill with a suggested local subnet (best-effort; backend derives it
    // from this host's interfaces).
    authFetch('/api/axe-fleet/scan/subnets')
      .then(r => r.ok ? r.json() : { subnets: [], is_cloud: false })
      .then(d => {
        applyCloudWizardMode(!!d.is_cloud);
        if (d.is_cloud) return;
        const s = (d.subnets || [])[0];
        if (s && !cidrInput.value.trim()) cidrInput.value = s;
      })
      .catch(() => {});
    btn.addEventListener('click', () => {
      const cidr = (cidrInput.value || '').trim() || '192.168.1.0/24';
      cidrInput.disabled = true;
      // Clear stale results BEFORE the scan starts (a null/empty call must
      // blank the box, not render the "no miners found" placeholder).
      if (dom.axeScanResults) dom.axeScanResults.innerHTML = '';
      startAxeScan(cidr);
    });
    cidrInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); btn.click(); }
    });
  }

  // ── AXE FLEET onboarding wizard ──────────────────────────────────────
  // 3 steps: 1 · method → 2 · connect (scan OR manual+test) → 3 · confirm.
  // Pure helpers are mirrored in tests/test_app_js_core.js.

  // Build the connectivity report rows from the /diagnose response. Pure —
  // returns an array of {label, ok, val, detail} for rendering + tests.
  function buildConnectivityReport(result) {
    const r = result || {};
    const rows = [];
    rows.push({ label: 'DNS', ok: !!r.dns_resolution, val: r.dns_resolution ? 'OK' : 'FAIL', detail: r.dns_resolution ? '' : (r.error_detail || 'hostname did not resolve') });
    if (r.bitaxe_http) {
      const di = r.device_info || {};
      rows.push({ label: 'AxeOS :80', ok: true, val: 'BITAXE', detail: [di.model, di.firmware].filter(Boolean).join(' · ') });
    } else {
      rows.push({ label: 'AxeOS :80', ok: false, val: 'no', detail: 'no ESP-Miner API on port 80' });
    }
    if (r.cgminer_tcp) {
      const di = r.device_info || {};
      // Show firmware label for the cgminer row — Braiins OS+ devices
      // answer on :4028 but the protocol label should reflect the detector.
      const cgLabel = (r.protocol === 'braiins') ? 'BRAIINS' : 'CGMINER';
      rows.push({ label: 'cgminer :4028', ok: true, val: cgLabel, detail: [di.model, di.version].filter(Boolean).join(' · ') });
    } else {
      rows.push({ label: 'cgminer :4028', ok: false, val: 'no', detail: 'no cgminer protocol on port 4028' });
    }
    // Protocol-presence rows (D): a modern authenticated miner (Braiins
    // OS+/Antminer login page) answers nothing on the classic probes but
    // shows TCP :443 or a non-ESP-Miner web server on :80 — surface that
    // instead of a flat "no protocol".
    if (r.https_tcp && !r.bitaxe_http && !r.cgminer_tcp) {
      rows.push({ label: 'HTTPS :443', ok: true, val: 'OPEN', detail: 'porta 443 aberta — firmware moderno (Braiins/Antminer) com API autenticada' });
    }
    if (r.http_server && !r.bitaxe_http && !r.cgminer_tcp) {
      rows.push({ label: 'HTTP :80', ok: true, val: 'server', detail: 'servidor HTTP presente mas NÃO é ESP-Miner — possível página de login de ASIC' });
    }
    rows.push({ label: 'elapsed', ok: true, val: (r.elapsed_ms != null ? r.elapsed_ms + 'ms' : '—'), detail: '' });
    return rows;
  }

  // Render the connectivity report into #axe-test-result. Pure-ish (DOM
  // writes only) so a failed test leaves clear actionable guidance.
  function renderConnectivityReport(result) {
    const box = dom.axeTestResult;
    if (!box) return;
    const rows = buildConnectivityReport(result);
    const reachable = !!(result || {}).reachable;
    const proto = (result || {}).protocol;
    const html = rows.map(row => {
      const cls = row.ok ? 'axe-wiz-check--ok' : 'axe-wiz-check--fail';
      const icon = row.ok ? '✓' : '✗';
      const detail = row.detail ? `<span style="color:var(--text-tertiary);margin-left:6px">${escapeHtml(row.detail)}</span>` : '';
      return `<div class="axe-wiz-check ${cls}"><span>${icon}</span><span class="axe-wiz-check__label">${escapeHtml(row.label)}</span><span class="axe-wiz-check__val">${escapeHtml(row.val)}</span>${detail}</div>`;
    }).join('');
    const verdict = reachable
      ? `<div class="axe-wiz-check axe-wiz-check--ok" style="margin-top:4px"><span>✓</span><span class="axe-wiz-check__label">READY</span><span class="axe-wiz-check__val">${escapeHtml(String(proto || '').toUpperCase())} miner detected</span></div>`
      : `<div class="axe-wiz-check axe-wiz-check--fail" style="margin-top:4px"><span>✗</span><span class="axe-wiz-check__label">UNREACHABLE</span><span class="axe-wiz-check__val">check power / network / firewall</span><span style="color:var(--text-tertiary);margin-left:6px">${escapeHtml((result || {}).error_detail || '')}</span></div>`;
    box.innerHTML = html + verdict;
    // Reveal the optional name field only when the miner is reachable
    if (dom.axeManualNameRow) dom.axeManualNameRow.style.display = reachable ? 'block' : 'none';
    return reachable;
  }

  // Test connectivity for the manual-IP step. Shows a spinner, calls the
  // backend /diagnose endpoint, renders the report, then advances to step 3
  // when a miner is reachable.
  async function testAxeConnectivity() {
    const ipInput = dom.axeAddIp;
    const btn = dom.axeTestConn;
    const box = dom.axeTestResult;
    if (!ipInput || !btn) return false;
    const ip = (ipInput.value || '').trim();
    if (!ip) {
      if (box) box.innerHTML = '<div class="axe-wiz-check axe-wiz-check--fail"><span>✗</span><span class="axe-wiz-check__label">INPUT</span><span class="axe-wiz-check__val">enter an IP or hostname</span></div>';
      return false;
    }
    const prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = '… testing';
    if (box) box.innerHTML = '<div class="axe-wiz-check axe-wiz-check--idle"><span class="axe-wiz__spinner"></span><span class="axe-wiz-check__label">PROBING</span><span class="axe-wiz-check__val">' + escapeHtml(ip) + '</span></div>';
    try {
      const r = await authFetch('/api/axe-fleet/diagnose/' + encodeURIComponent(ip));
      const data = await r.json();
      const reachable = renderConnectivityReport(data);
      // Store the detected firmware/model from the diagnose response so
      // the confirm screen can preview them before registration.
      _axeWizState._detectedProtocol = data && data.protocol;
      _axeWizState._detectedFirmware = data && data.detected_firmware;
      _axeWizState._detectedModel = data && data.detected_model;
      _axeWizState._detectedVersion = (data && data.device_info && data.device_info.version) || '';
      if (reachable) {
        // Advance to confirm step with the detected device. Carry the
        // protocol from the diagnose response (top-level) into device so
        // the confirm summary can display it.
        _axeWizState.device = Object.assign({}, (data && data.device_info) || {}, { protocol: data && data.protocol });
        _axeWizState.ip = ip;
        renderAxeConfirm();
        gotoAxeWizStep(3);
        return true;
      }
      return false;
    } catch (e) {
      if (box) box.innerHTML = '<div class="axe-wiz-check axe-wiz-check--fail"><span>✗</span><span class="axe-wiz-check__label">ERROR</span><span class="axe-wiz-check__val">' + escapeHtml(e.message) + '</span></div>';
      return false;
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  }

  const _axeWizState = { ip: '', name: '', device: null, mode: null };

  function gotoAxeWizStep(step) {
    const form = dom.axeAddForm;
    if (!form) return;
    step = Math.max(1, Math.min(3, step));
    // Panels: data-wiz-panel="1|2|3" — show matching, hide others
    form.querySelectorAll('[data-wiz-panel]').forEach(p => {
      p.style.display = (Number(p.getAttribute('data-wiz-panel')) === step) ? 'block' : 'none';
    });
    // Within step 2, choose scan vs manual mode
    if (step === 2) {
      form.querySelectorAll('[data-wiz-panel][data-wiz-mode]').forEach(p => {
        const on = p.getAttribute('data-wiz-mode') === (_axeWizState.mode || 'scan');
        p.style.display = on ? 'block' : 'none';
      });
    }
    // Step indicator
    if (dom.axeWizSteps) {
      dom.axeWizSteps.querySelectorAll('[data-wiz-step]').forEach(s => {
        const n = Number(s.getAttribute('data-wiz-step'));
        s.classList.toggle('is-active', n === step);
        s.classList.toggle('is-done', n < step);
      });
    }
    // Focus primary input of the active panel
    if (step === 1 && dom.axeEmptyAdd) dom.axeEmptyAdd.blur();
    if (step === 2 && _axeWizState.mode === 'manual') { setTimeout(() => dom.axeAddIp?.focus(), 60); }
    if (step === 2 && _axeWizState.mode !== 'manual') { setTimeout(() => dom.axeScanCidr?.focus(), 60); }
    if (step === 3) { setTimeout(() => dom.axeAddName?.focus(), 60); }
  }

  function setAxeWizMode(mode) {
    if (mode === 'agent') {
      const form = dom.axeAddForm || document.getElementById('axe-add-form');
      if (form) form.style.display = 'none';
      document.getElementById('axe-agent-btn')?.click();
      return;
    }
    if (mode === 'scan') {
      const form = document.getElementById('axe-add-form');
      if (form && form.dataset.cloud === '1') {
        setAxeWizMode('agent');
        return;
      }
    }
    _axeWizState.mode = mode === 'manual' ? 'manual' : 'scan';
    gotoAxeWizStep(2);
  }

  function resetAxeWizard() {
    clearTimeout(_axeDetectTimer);
    _axeDetectTimer = null;
    _axeWizState.ip = '';
    _axeWizState.name = '';
    _axeWizState.device = null;
    _axeWizState._detectedProtocol = '';
    _axeWizState._detectedFirmware = '';
    _axeWizState._detectedModel = '';
    _axeWizState._detectedVersion = '';
    if (dom.axeTestResult) dom.axeTestResult.innerHTML = '';
    if (dom.axeManualNameRow) dom.axeManualNameRow.style.display = 'none';
    if (dom.axeWizConfirm) dom.axeWizConfirm.innerHTML = '';
    if (dom.axeScanResults) dom.axeScanResults.innerHTML = '';
    if (dom.axeScanStatus) dom.axeScanStatus.textContent = '';
    if (dom.axeAddStatus) dom.axeAddStatus.textContent = '';
    const fwPreview = document.getElementById('axe-fw-preview');
    if (fwPreview) { fwPreview.innerHTML = ''; fwPreview.style.display = 'none'; }
  }

  // Render the detected device summary in the confirm step.
  function renderAxeConfirm() {
    const box = dom.axeWizConfirm;
    if (!box) return;
    const d = _axeWizState.device || {};
    const proto = d.protocol || _axeWizState._detectedProtocol || (_axeWizState.mode === 'manual' ? 'manual' : '');
    const fwLabel = _axeWizState._detectedFirmware || d.firmware || '';
    const fwVersion = d.version || _axeWizState._detectedVersion || '';
    const fwStr = [fwLabel, fwVersion].filter(Boolean).join(' ');
    const rows = [
      ['IP', _axeWizState.ip],
      ['protocol', proto ? proto.toUpperCase() : '—'],
      ['model', d.model || _axeWizState._detectedModel || '—'],
      ['hostname', d.hostname || '—'],
      ['firmware', fwStr || '—'],
      ['hashrate', d.hashrate_hs ? fmt.hashrate(d.hashrate_hs) : '—'],
    ].map(([k, v]) => `<div style="display:flex;gap:6px"><span style="color:var(--text-tertiary);min-width:64px">${k}</span><span style="color:var(--text-primary)">${escapeHtml(String(v))}</span></div>`).join('');
    box.innerHTML = `<div class="axe-wiz__confirm-title">✓ ready to add</div>${rows}`;
  }

  function initAxeFleetControls() {
    // ── Scan Network button ──────────────────────────────────────
    const scanBtn = dom.axeFleetScan || document.getElementById('axe-fleet-scan');
    if (scanBtn) {
      scanBtn.addEventListener('click', function() { scanNetwork(); });
    }

    const addBtn = dom.axeFleetAdd || document.getElementById('axe-fleet-add');
    const form = dom.axeAddForm || document.getElementById('axe-add-form');
    const cancelBtn = document.getElementById('axe-add-cancel');
    const saveBtn = document.getElementById('axe-add-save');
    const ipInput = document.getElementById('axe-add-ip');
    const nameInput = document.getElementById('axe-add-name');
    const statusEl = document.getElementById('axe-add-status');
    const emptyAdd = dom.axeEmptyAdd || document.getElementById('axe-empty-add');

    const openWizard = () => openAxeWizard();

    // BUG A (fleet agentless): the empty-state "+ Add Device" button must
    // open the wizard EVEN when the header chip (#axe-fleet-add) is absent —
    // the old `if (!addBtn || !form) return;` guard bailed BEFORE wiring it,
    // leaving the only always-visible add trigger dead (dead-end screen).
    // The wizard form is the one hard requirement; wire the empty-state and
    // cancel first so they survive variants without the chip.
    emptyAdd?.addEventListener('click', openWizard);
    if (!form) return;
    addBtn?.addEventListener('click', openWizard);
    cancelBtn?.addEventListener('click', () => {
      form.style.display = 'none';
      resetAxeWizard();
      if (statusEl) statusEl.textContent = '';
      if (ipInput) ipInput.value = '';
      if (nameInput) nameInput.value = '';
    });

    // Device detail close
    if (dom.axeDetailClose) {
      dom.axeDetailClose.addEventListener('click', () => {
        resetAxeDetail();
      });
    }

    // Step 1 method cards
    form.querySelectorAll('[data-wiz-method]').forEach(m => {
      m.addEventListener('click', () => setAxeWizMode(m.getAttribute('data-wiz-method')));
    });
    // Back buttons (data-wiz-back="1|2")
    form.querySelectorAll('[data-wiz-back]').forEach(b => {
      b.addEventListener('click', () => gotoAxeWizStep(Number(b.getAttribute('data-wiz-back'))));
    });

    // Manual: test connectivity
    dom.axeTestConn?.addEventListener('click', testAxeConnectivity);
    ipInput?.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); testAxeConnectivity(); }
    });

    // ── Auto-detect firmware on IP input (debounced preview) ─────────
    // While the operator types an IP, the diagnose endpoint is silently
    // called in the background (600ms debounce). The result is rendered
    // as a live firmware preview chip so the operator sees the detected
    // firmware/model/protocol BEFORE clicking "TEST CONNECTIVITY" or
    // registering. This turns a blind IP type-in into an informative
    // discovery flow. (The debounce timer itself lives in module scope —
    // see the declaration near the LAN-scanner section.)
    const fwPreview = document.getElementById('axe-fw-preview');

    function _axeAutoDetect(ip) {
      if (!fwPreview) return;
      if (!ip || ip.trim().length < 7) {
        fwPreview.innerHTML = '';
        fwPreview.style.display = 'none';
        return;
      }
      fwPreview.style.display = 'flex';
      fwPreview.innerHTML = '<span class="axe-fw-preview__spinner"></span><span class="axe-fw-preview__text">detecting firmware…</span>';
    }

    async function _axeRunDetect(ip) {
      if (!ip || ip.trim().length < 7) return;
      try {
        // Use the lightweight /detect endpoint — faster than /diagnose
        // since it only calls detect_firmware() (no TCP port scan).
        // Response shape: {firmware, adapter_type, version, model, capabilities, reachable}
        const r = await authFetch('/api/axe-fleet/detect/' + encodeURIComponent(ip.trim()));
        const data = await r.json();
        // Populate the wizard state so confirm step has the data.
        // The /detect response is flat (no device_info wrapper), so
        // we map fields directly to the wizard state.
        _axeWizState.ip = ip.trim();
        _axeWizState._detectedProtocol = data && data.adapter_type;
        _axeWizState._detectedFirmware = data && data.firmware;
        _axeWizState._detectedModel = data && data.model;
        _axeWizState._detectedVersion = (data && data.version) || '';
        if (data && data.reachable) {
          _axeWizState.device = {
            model: data.model || '',
            firmware: data.firmware || '',
            version: data.version || '',
            protocol: data.adapter_type || '',
            hostname: '',
            hashrate_hs: 0,
          };
        }
        _axeRenderFwPreview(data);
      } catch (e) {
        if (fwPreview) {
          fwPreview.innerHTML = '';
          fwPreview.style.display = 'none';
        }
      }
    }

    function _axeRenderFwPreview(data) {
      if (!fwPreview) return;
      // /detect response is flat: {firmware, adapter_type, model, version, capabilities, reachable, error}
      const reachable = !!(data && data.reachable);
      const proto = (data && data.adapter_type) || '';
      const fw = (data && data.firmware) || '';
      const model = (data && data.model) || '';
      if (reachable && (proto || model || fw)) {
        const protoLabel = proto.toUpperCase();
        const protoCls = proto === 'bitaxe' ? 'axe-fw-preview__chip--bitaxe'
          : proto === 'braiins' ? 'axe-fw-preview__chip--braiins'
          : proto === 'cgminer' ? 'axe-fw-preview__chip--cgminer'
          : 'axe-fw-preview__chip--other';
        const parts = []
          .concat(protoLabel ? [`<span class="axe-fw-preview__chip ${protoCls}">${escapeHtml(protoLabel)}</span>`] : [])
          .concat(fw ? [`<span class="axe-fw-preview__text">${escapeHtml(fw)}</span>`] : [])
          .concat(model ? [`<span class="axe-fw-preview__text axe-fw-preview__text--muted">${escapeHtml(model)}</span>`] : [])
          .join('');
        fwPreview.innerHTML = `<span class="axe-fw-preview__icon">✓</span>${parts}`;
        fwPreview.style.display = 'flex';
      } else {
        // Unreachable — show the error from the detector
        const err = (data && data.error) || 'no miner detected on this IP';
        fwPreview.innerHTML = `<span class="axe-fw-preview__icon" style="color:var(--orange)">✗</span><span class="axe-fw-preview__text axe-fw-preview__text--muted">${escapeHtml(String(err).substring(0, 80))}</span>`;
        fwPreview.style.display = 'flex';
      }
    }

    ipInput?.addEventListener('input', () => {
      clearTimeout(_axeDetectTimer);
      const ip = (ipInput.value || '').trim();
      _axeAutoDetect(ip);
      if (ip.length >= 7) {
        _axeDetectTimer = setTimeout(() => _axeRunDetect(ip), 600);
      }
    });

    saveBtn?.addEventListener('click', async () => {
      const ip = (_axeWizState.ip || ipInput?.value || '').trim();
      if (!ip) { if (statusEl) { statusEl.textContent = '? enter IP address'; statusEl.style.color = 'var(--accent-red)'; } gotoAxeWizStep(1); return; }
      const name = (nameInput?.value || '').trim();
      if (statusEl) { statusEl.textContent = '> connecting...'; statusEl.style.color = 'var(--text-tertiary)'; }
      const outcome = await addAxeDevice(ip, name);
      if (statusEl) {
        statusEl.textContent = outcome.ok
          ? (outcome.queued ? outcome.message : '✓ added — refreshing...')
          : ('✗ ' + (outcome.message || 'failed'));
        statusEl.style.color = outcome.ok
          ? (outcome.queued ? 'var(--cyan)' : 'var(--accent-green)')
          : 'var(--accent-red)';
      }
      if (outcome.ok) {
        setTimeout(() => {
          form.style.display = 'none';
          resetAxeWizard();
          if (ipInput) ipInput.value = '';
          if (nameInput) nameInput.value = '';
          if (statusEl) statusEl.textContent = '';
          fetchAxeFleet();
        }, 1500);
      }
    });

    initAxeScanControls();
    initAxeAgentPanel();
  }

  // ── Revogação dos tokens de agente do tenant (Issue #582) ───────────
  // Ação RARA e DESTRUTIVA: derruba TODOS os agentes do tenant até o usuário
  // gerar um token novo. Daí três decisões de interação:
  //
  //   1. Duas etapas com a consequência escrita por extenso — nada de
  //      `window.confirm()`, que pergunta sem explicar e não diz o que para de
  //      funcionar. Frequência rara autoriza um pouco de expressividade, mas
  //      não é lugar de folia: o alvo é clareza, não encanto.
  //   2. Nenhum sucesso otimista: o estado só vai para `done` com o 200 do
  //      servidor. Um 500 deixa a confirmação aberta, em vermelho, para o
  //      usuário tentar de novo — o backend recusa mentir, e a UI também.
  //   3. Em `done` a linha do token SAI da tela: o token que estava ali está
  //      morto, e deixá-lo visível (com o comando de instalação ao lado)
  //      convidaria o usuário a copiar uma credencial que não funciona mais.
  //
  // `agentRevokeView` é PURA (estado → o que renderizar) para o harness de JS
  // core exercitar o MESMO código que o navegador roda, em vez de um espelho.
  // Classifica uma recusa da rota de revogação (Issue #586) para a UI poder
  // dizer o MOTIVO em vez de "permission denied".
  //
  // O servidor é a autoridade: o cliente nunca decide o papel, só lê o que
  // veio na resposta. Duas camadas podem recusar —
  //   · `_require_caller_identity_on_cloud` (nuvem sem auth configurada) →
  //     `AGENT_TOKEN_NEEDS_IDENTITY`: falta IDENTIDADE;
  //   · `@role_required("admin")` (nomeado no `render.yaml`) →
  //     `permission denied` + `role`: falta PAPEL (ou identidade, quando o
  //     `role` devolvido é `anonymous`).
  // Recusa não reconhecida devolve '' e cai no caminho genérico — com o retry
  // habilitado, porque uma recusa que não sabemos explicar pode ser transitória.
  function classifyRevokeRefusal(status, data) {
    const d = data || {};
    if (status !== 403 && status !== 401) return '';
    if (d.code === 'AGENT_TOKEN_NEEDS_IDENTITY') return 'login';
    if (d.error === 'permission denied') {
      return (d.role && d.role !== 'anonymous') ? 'admin' : 'login';
    }
    return 'unknown';
  }

  function agentRevokeView(state) {
    const s = state || {};
    const phase = s.phase || 'idle';
    const working = phase === 'working';
    const view = {
      phase: phase,
      confirmVisible: phase !== 'idle',
      triggerVisible: phase === 'idle',
      busy: working,
      // Em `error` o mesmo botão é o "TRY AGAIN": desabilitá-lo ali deixaria o
      // usuário sem caminho de volta depois de um 500 (achado pelo SUITE 39).
      canConfirm: phase === 'confirm' || phase === 'error',
      canCancel: phase === 'confirm' || phase === 'error',
      barVisible: working,
      confirmLabel: 'REVOKE ALL TOKENS',
      confirmTitle: '',
      confirmBody: '',
      statusText: '',
      statusTone: 'info',
      // O token exibido morreu: a linha some junto.
      tokenRowVisible: phase !== 'done'
    };
    if (phase === 'confirm') {
      view.confirmTitle = 'REVOGAR TODOS OS AGENTES DESTE TENANT?';
      view.confirmBody =
        'Todo agente que já está rodando para de enviar telemetria no próximo ' +
        'poll (≤5s). Para reconectar é preciso gerar um token novo e atualizar ' +
        'CYPHER65_AGENT_TOKEN na máquina do agente.';
      view.statusText = 'ação irreversível — os tokens antigos não voltam';
      view.statusTone = 'danger';
    } else if (working) {
      view.confirmTitle = 'REVOGANDO…';
      view.confirmBody = 'Aguardando o servidor confirmar. Não feche esta aba.';
      view.confirmLabel = 'REVOKING…';
      view.statusText = '> revogando tokens do tenant…';
    } else if (phase === 'done') {
      view.confirmTitle = 'REVOGADO';
      view.confirmBody =
        'Os tokens anteriores não funcionam mais. Gere um token novo para ' +
        'reconectar o agente.';
      view.statusText =
        '✓ revogado · epoch ' + (s.from == null ? '?' : s.from) +
        ' → ' + (s.to == null ? '?' : s.to);
      view.statusTone = 'ok';
    } else if (phase === 'error' && s.denied === 'login') {
      // Recusa por identidade: repetir o clique não resolve nada, então o
      // retry SAI de cena e o texto diz o que fazer. Oferecer "TRY AGAIN"
      // aqui seria a UI mentindo sobre onde está o problema.
      view.confirmTitle = 'REVOGAÇÃO EXIGE IDENTIDADE';
      view.confirmBody =
        'Esta instância só revoga a frota com credencial. Entre com a conta ' +
        'do tenant e tente de novo. Nada foi revogado.';
      view.confirmLabel = 'ENTENDI';
      view.canConfirm = false;
      view.statusText = '✗ sem identidade — nada foi revogado';
      view.statusTone = 'danger';
    } else if (phase === 'error' && s.denied === 'admin') {
      view.confirmTitle = 'REVOGAÇÃO EXIGE ADMIN';
      view.confirmBody =
        'Revogar derruba a frota inteira do tenant, então a ação é de um ' +
        'administrador. O seu papel não pode — peça a quem administra este ' +
        'tenant. Nada foi revogado.';
      view.confirmLabel = 'ENTENDI';
      view.canConfirm = false;
      view.statusText = '✗ papel insuficiente — nada foi revogado';
      view.statusTone = 'danger';
    } else if (phase === 'error') {
      view.confirmTitle = 'NÃO REVOGADO';
      view.confirmBody =
        'O servidor não registrou a revogação — os tokens continuam valendo. ' +
        'Tente de novo.';
      view.confirmLabel = 'TRY AGAIN';
      view.statusText = '✗ ' + (s.reason || 'falha ao revogar');
      view.statusTone = 'danger';
    }
    return view;
  }

  // Shell arguments stay quoted even when a deployment URL contains spaces
  // or metacharacters. Joining with a real newline avoids literal "\\n" in
  // the command copied from the onboarding panel (Issue #636).
  function agentInstallCommands(token, serverUrl) {
    const origin = serverUrl.replace(/\/$/, '');
    const quote = value => "'" + String(value).replace(/'/g, "'\"'\"'") + "'";
    const continuation = ' \\\n';
    return {
      installer: [
        'curl -fsSL ' + quote(origin + '/agent/install.sh'),
        '  | CYPHER65_SERVER_URL=' + quote(origin) + ' CYPHER65_AGENT_TOKEN=' + quote(token) + ' bash',
      ].join(continuation),
      docker: [
        'docker run -d --restart unless-stopped --name cypher65-agent --network host',
        '  -e ' + quote('CYPHER65_SERVER_URL=' + origin),
        '  -e ' + quote('CYPHER65_AGENT_TOKEN=' + token),
        '  -e CYPHER65_POLL_INTERVAL=30',
        '  ghcr.io/0xjc65eth/cypher65-agent',
      ].join(continuation),
    };
  }

  // ── SaaS AGENT onboarding panel ─────────────────────────────────────
  // The cloud dashboard cannot reach the user's LAN (192.168.x.x is not
  // routable from Render), so a local agent connects OUT and pushes
  // telemetry. This panel mints the per-tenant JWT (POST /api/agent/token)
  // and prints the docker run one-liner for the user's home network.
  function initAxeAgentPanel() {
    const panel = document.getElementById('axe-agent-panel');
    const btn = document.getElementById('axe-agent-btn');
    if (!panel || !btn) return;

    const open = () => {
      // Close the add-wizard if open so the two modals never overlap.
      const form = dom.axeAddForm || document.getElementById('axe-add-form');
      if (form && form.style.display !== 'none') form.style.display = 'none';
      panel.style.display = 'block';
    };
    const close = () => { panel.style.display = 'none'; };
    btn.addEventListener('click', open);
    document.getElementById('axe-agent-close')?.addEventListener('click', close);

    const statusEl = document.getElementById('axe-agent-status');
    const tokenRow = document.getElementById('axe-agent-token-row');
    const tokenArea = document.getElementById('axe-agent-token');
    const dockerPre = document.getElementById('axe-agent-docker');
    const oneLinerPre = document.getElementById('axe-agent-one-liner');
    const setStatus = (msg, color) => {
      if (!statusEl) return;
      statusEl.textContent = msg;
      statusEl.style.color = color || 'var(--text-tertiary)';
    };
    // One-line installer: SERVER_URL + token ride as leading env vars so the
    // piped `bash` process sees them (query-string vars would NOT reach the
    // script through `curl | bash`). Single command — no Docker, no pip.
    const renderCommands = (token, serverUrl) => {
      const commands = agentInstallCommands(token, serverUrl || location.origin);
      if (oneLinerPre) oneLinerPre.textContent = commands.installer;
      if (dockerPre) dockerPre.textContent = commands.docker;
    };
    const copy = async (text, label) => {
      try {
        await navigator.clipboard.writeText(text);
        setStatus('✓ ' + label + ' copied', 'var(--accent-green)');
      } catch (e) {
        setStatus('! copy failed — select manually', 'var(--accent-red)');
      }
    };

    document.getElementById('axe-agent-gen')?.addEventListener('click', async () => {
      const generation = _axeAgentSessionGeneration;
      setStatus('> minting token...');
      try {
        const r = await authFetch('/api/agent/token', { method: 'POST' });
        if (generation !== _axeAgentSessionGeneration) return;
        const data = await r.json();
        if (generation !== _axeAgentSessionGeneration) return;
        if (!r.ok || !data.token) {
          setStatus('✗ ' + (data.error || 'token mint failed (HTTP ' + r.status + ')'), 'var(--accent-red)');
          return;
        }
        if (tokenArea) tokenArea.value = data.token;
        renderCommands(data.token, data.server_url || '');
        if (tokenRow) tokenRow.style.display = 'block';
        // Um token novo é o fim do ciclo de revogação: a confirmação fecha e
        // o painel volta ao repouso (senão o usuário ficaria olhando o
        // aviso de "REVOGADO" enquanto já tem credencial boa em mãos).
        setRevokePhase('idle');
        setStatus('✓ token issued · tenant ' + (data.tenant_id || ''), 'var(--accent-green)');
      } catch (e) {
        if (generation !== _axeAgentSessionGeneration) return;
        setStatus('✗ network error', 'var(--accent-red)');
      }
    });

    // ── Revogação (Issue #582) ────────────────────────────────────────
    const revokeRoot = document.getElementById('axe-revoke');
    const revokeConfirm = document.getElementById('axe-revoke-confirm');
    const revokeTitle = document.getElementById('axe-revoke-title');
    const revokeBody = document.getElementById('axe-revoke-body');
    const revokeDo = document.getElementById('axe-revoke-do');
    const revokeCancel = document.getElementById('axe-revoke-cancel');
    const revokeStatus = document.getElementById('axe-revoke-status');
    const revokeTrigger = document.getElementById('axe-revoke-open');
    let revokeState = { phase: 'idle' };

    const renderRevoke = () => {
      const v = agentRevokeView(revokeState);
      if (revokeRoot) revokeRoot.dataset.phase = v.phase;
      if (revokeConfirm) revokeConfirm.hidden = !v.confirmVisible;
      if (revokeTrigger) revokeTrigger.hidden = !v.triggerVisible;
      if (revokeTitle) revokeTitle.textContent = v.confirmTitle;
      if (revokeBody) revokeBody.textContent = v.confirmBody;
      if (revokeDo) {
        revokeDo.textContent = v.confirmLabel;
        revokeDo.disabled = !v.canConfirm;
        revokeDo.setAttribute('aria-busy', v.busy ? 'true' : 'false');
      }
      if (revokeCancel) revokeCancel.disabled = !v.canCancel;
      if (revokeStatus) {
        revokeStatus.textContent = v.statusText;
        revokeStatus.dataset.tone = v.statusTone;
      }
      // O token exibido morreu junto com a revogação — não deixe na tela o
      // comando de instalação de uma credencial inválida.
      if (tokenRow && !v.tokenRowVisible) tokenRow.style.display = 'none';
      if (tokenArea && !v.tokenRowVisible) tokenArea.value = '';
    };
    const setRevokePhase = (phase, extra) => {
      revokeState = Object.assign({ phase: phase }, extra || {});
      renderRevoke();
    };

    _resetAxeAgentPanel = () => {
      panel.style.display = 'none';
      if (tokenArea) tokenArea.value = '';
      if (tokenRow) tokenRow.style.display = 'none';
      if (dockerPre) dockerPre.textContent = '';
      if (oneLinerPre) oneLinerPre.textContent = '';
      if (revokeRoot) revokeRoot.dataset.inflight = '0';
      setRevokePhase('idle');
      setStatus('');
    };

    revokeTrigger?.addEventListener('click', () => setRevokePhase('confirm'));
    revokeCancel?.addEventListener('click', () => {
      setRevokePhase('idle');
      setStatus('');
    });
    revokeDo?.addEventListener('click', async () => {
      const generation = _axeAgentSessionGeneration;
      if (revokeState.phase === 'working') return; // nada de disparo duplo local
      // Caminho DESTRUTIVO: a guarda acima só cobre o estado deste closure. Se o
      // painel for inicializado duas vezes (já aconteceu de verdade — a linha
      // duplicada de `initAxeFleetControls()` no boot), cada init tem o PRÓPRIO
      // estado e ambos disparariam. O DOM é o único estado compartilhado entre
      // eles, então a trava vive aqui: um clique = no máximo um POST.
      if (revokeRoot && revokeRoot.dataset.inflight === '1') return;
      if (revokeRoot) revokeRoot.dataset.inflight = '1';
      setRevokePhase('working');
      try {
        const r = await authFetch('/api/agent/tokens/revoke', { method: 'POST' });
        if (generation !== _axeAgentSessionGeneration) return;
        const data = await r.json().catch(() => ({}));
        if (generation !== _axeAgentSessionGeneration) return;
        if (!r.ok || !data.success) {
          setRevokePhase('error', {
            reason: data.detail || data.error || ('HTTP ' + r.status),
            denied: classifyRevokeRefusal(r.status, data)
          });
          setStatus('✗ revogação não registrada', 'var(--accent-red)');
          return;
        }
        setRevokePhase('done', { from: data.revoked_epoch, to: data.active_epoch });
        setStatus('✓ tokens revogados — gere um token novo', 'var(--accent-green)');
      } catch (e) {
        if (generation !== _axeAgentSessionGeneration) return;
        setRevokePhase('error', { reason: 'network error' });
        setStatus('✗ network error', 'var(--accent-red)');
      } finally {
        if (generation === _axeAgentSessionGeneration && revokeRoot) revokeRoot.dataset.inflight = '0';
      }
    });
    document.getElementById('axe-agent-copy-token')?.addEventListener('click', () => {
      if (tokenArea && tokenArea.value) copy(tokenArea.value, 'token');
    });
    document.getElementById('axe-agent-copy-one')?.addEventListener('click', () => {
      if (oneLinerPre && oneLinerPre.textContent) copy(oneLinerPre.textContent, 'install command');
    });
    document.getElementById('axe-agent-copy-docker')?.addEventListener('click', () => {
      if (dockerPre && dockerPre.textContent) copy(dockerPre.textContent, 'docker command');
    });
    document.getElementById('axe-agent-hide-token')?.addEventListener('click', () => {
      if (tokenArea) tokenArea.value = '';
      if (tokenRow) tokenRow.style.display = 'none';
      setStatus('token hidden');
    });

    // Sincroniza o DOM com o estado inicial pela MESMA fonte de verdade da
    // interação: o painel nunca chega num estado que a view não preveja.
    renderRevoke();
  }

  // Shared device-add helper (used by the manual form + scan ADD buttons).
  // Returns a deviceAddOutcome so the wizard can show the API message.
  async function addAxeDevice(ip, name) {
    if (!ip) return deviceAddOutcome(400, { error: 'enter IP address' });
    try {
      const r = await authFetch('/api/axe-fleet/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip_address: ip, name: name || '' })
      });
      const data = await r.json();
      const outcome = deviceAddOutcome(r.status, data);
      if (outcome.message) {
        showToast(outcome.tone === 'danger' ? 'error' : outcome.tone, outcome.message);
      }
      return outcome;
    } catch (e) {
      return deviceAddOutcome(0, { error: e.message || 'network error' });
    }
  }
})();
