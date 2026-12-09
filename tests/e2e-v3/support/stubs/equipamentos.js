// Stubs de API do módulo Equipamentos (E2E v3). Dados de teste apenas:
// nenhuma credencial, nenhum endereço real (100.64.0.0/10 é faixa CGNAT/Tailscale
// de documentação de teste). Horários gerados na hora do pedido, para que
// "recente"/"antigo" nunca apodreçam. Formatos copiados das rotas Flask reais.
// /api/axe-fleet/health já tem stub em support/net.js (frota vazia): o spec
// sobrepõe com page.route quando precisa de equipamentos.

const now = () => Math.floor(Date.now() / 1000);

export const E2E_DEVICE_ID = 'e2e-axe-1';

export default {
  // app.py api_tailscale -> services/tailscale_adapter.get_local_status()
  '/api/tailscale': () => ({
    status: 200,
    body: {
      tailscale_installed: true,
      connected: true,
      ip: '100.64.0.7',
      hostname: 'e2e-host',
      magic_dns_name: 'e2e-host.tail-e2e.ts.net',
      last_seen: null,
      online: true,
      error: null,
      checked_at: now() - 30,
    },
  }),

  // axe_fleet/routes.py remote_onboarding
  '/api/axe-fleet/remote/onboarding': {
    onboarding_complete: false,
    progress: '3/5',
    steps: [
      { id: 'tailscale_install', label: 'Instalar Tailscale no host', done: true, instructions: 'e2e' },
      { id: 'tailscale_login', label: 'Fazer login no Tailscale', done: true, instructions: 'e2e' },
      { id: 'tailnet_connect', label: 'Conectar dispositivos ao mesmo tailnet', done: true, instructions: 'e2e' },
      { id: 'dashboard_reachable', label: 'Dashboard acessível via tailnet', done: false, instructions: 'e2e' },
      { id: 'tuya_configured', label: 'Tomadas Tuya configuradas', done: false, instructions: 'e2e' },
    ],
    remote_ip: '100.64.0.7',
    remote_hostname: 'e2e-host',
    scope: ['Monitorar a frota (e2e)'],
    limitations: ['Acesso remoto exige o host ligado (e2e)'],
  },

  // routes/energy_advisor.py devices -> services/energy_advisor.list_advisor_devices
  '/api/energy-advisor/devices': {
    devices: [
      { id: E2E_DEVICE_ID, name: 'E2E Bitaxe', model: 'BM1366', firmware: 'AxeOS', firmware_version: '2.4.0', capabilities: ['telemetry'] },
    ],
    truncated: false,
  },

  // routes/energy_advisor.py snapshot -> services/energy_advisor.advisor_snapshot
  // A rota real responde 400 sem exatamente um device_id.
  '/api/energy-advisor/snapshot': ({ url }) => {
    if ([...url.searchParams.keys()].join() !== 'device_id') return { status: 400, body: { error: 'invalid device' } };
    if (url.searchParams.get('device_id') !== E2E_DEVICE_ID) return { status: 404, body: { error: 'device not found' } };
    const t = now();
    return {
      status: 200,
      body: {
        schema_version: 1,
        generated_at: t,
        device: { id: E2E_DEVICE_ID, name: 'E2E Bitaxe', model: 'BM1366', firmware: 'AxeOS', firmware_version: '2.4.0', capabilities: ['telemetry'] },
        telemetry: {
          state: 'current',
          source: 'axe_telemetry',
          observed_at: t - 120,
          age_seconds: 120,
          stale_after_s: 900,
          power_watts: 14.6,
          hashrate_hs: 1100000000000,
          temperature_c: 58.5,
        },
        solar: { state: 'not_configured', source: 'local_agent', observed_at: null, age_seconds: null, power_watts: null },
      },
    };
  },

  // routes/thermal_timeline.py devices -> services/thermal_timeline.list_timeline_devices
  '/api/thermal-timeline/devices': {
    devices: [{ id: E2E_DEVICE_ID, name: 'E2E Bitaxe' }],
    truncated: false,
  },

  // routes/thermal_timeline.py history -> services/thermal_timeline.build_thermal_timeline
  '/api/thermal-timeline': ({ url }) => {
    const hours = url.searchParams.get('hours');
    if (url.searchParams.get('device_id') !== E2E_DEVICE_ID || !['1', '6', '24'].includes(hours)) {
      return { status: 400, body: { error: 'invalid device or hours' } };
    }
    const t = now();
    const s = (ago, over) => ({
      ts: t - ago,
      temperature_c: 60,
      hashrate_hs: 1000000000000,
      fan_rpm: 3000,
      fan_speed: 40,
      power_watts: 15,
      voltage_mv: 1200,
      frequency_mhz: 525,
      source: 'axe_telemetry',
      window_seconds: null,
      gap_before_seconds: null,
      ...over,
    });
    const samples = [
      s(1800, { temperature_c: 59.5, fan_rpm: 0 }),
      s(1740, { temperature_c: null }),
      s(1680, { temperature_c: 60.5 }),
      s(120, { temperature_c: 62.25, fan_speed: 45, gap_before_seconds: 1560 }),
    ];
    return {
      status: 200,
      body: {
        schema_version: 1,
        generated_at: t,
        source: 'local_telemetry_history',
        hours: Number(hours),
        device: { id: E2E_DEVICE_ID, name: 'E2E Bitaxe', status: 'ONLINE' },
        samples,
        markers: [],
        maintenance_context: 'unlinked',
        maintenance_truncated: false,
        latest_sample_ts: t - 120,
        age_seconds: 120,
        state: 'current',
        stale_after_s: 900,
        coverage: { returned: 4, scanned: 4, skipped: 0, truncated: false, gaps: 1 },
      },
    };
  },
};
