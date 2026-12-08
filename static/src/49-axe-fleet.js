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
