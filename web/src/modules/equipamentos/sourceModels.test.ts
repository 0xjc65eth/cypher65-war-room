import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import type { FleetHealth } from '../../api/fleet';
import { buildOnboarding, buildTailscale } from './agenteModel';
import { failureOf, sourceView } from './api';
import { buildDispositivos, groupOf, poolHost } from './dispositivosModel';
import { buildEnergy } from './energyModel';
import { buildThermal, fieldValue, laneSegments, lensOf } from './thermalModel';

const NOW = 1_800_000_000;
const NOW_MS = NOW * 1000;

describe('sourceView', () => {
  it('auth vs error, and last known keeps data', () => {
    expect(failureOf(new ApiError(401))).toBe('auth');
    expect(failureOf(new ApiError(403))).toBe('auth');
    expect(failureOf(new ApiError(500))).toBe('error');
    expect(sourceView({ data: undefined, error: new ApiError(403), isPending: false })).toMatchObject({ failure: 'auth', lastKnown: false });
    expect(sourceView({ data: { a: 1 }, error: new ApiError(500), isPending: false })).toMatchObject({ failure: null, lastKnown: true });
    expect(sourceView({ data: undefined, error: null, isPending: true }).loading).toBe(true);
  });
});

describe('buildDispositivos', () => {
  it('empty stats -> unknown counts as "—", never 0', () => {
    const m = buildDispositivos({ fleet_stats: {}, device_health: [] });
    expect(m.badge).toBe('DESCONHECIDO');
    expect(m.countsKnown).toBe(false);
    expect(m.summary.find((s) => s.key === 'online')!.value).toBeNull();
    expect(m.emptyReason).toMatch(/desconhecido/);
  });

  it('zero devices with known counts -> SEM EQUIPAMENTOS', () => {
    const m = buildDispositivos({ fleet_stats: { total_devices: 0, online: 0, warning: 0, offline: 0 }, device_health: [] });
    expect(m.badge).toBe('SEM EQUIPAMENTOS');
    expect(m.summary.find((s) => s.key === 'online')!.value).toBe('0');
    expect(m.emptyReason).toMatch(/Nenhum equipamento cadastrado/);
  });

  it('groups devices by status and formats fields honestly', () => {
    const data = {
      fleet_stats: { total_devices: 2, online: 1, warning: 1, offline: 0, attention: 1, total_hashrate_hs: 1.1e12, avg_temperature_c: 60.25, total_power_w: 30, efficiency_jth: 27.3, avg_health_score: 81.6, best_diff: '2.1G' },
      device_health: [
        { id: 'd2', name: 'Bravo', status: 'WARNING', health_score: 60, issues: ['high_temperature'], telemetry: { hashrate_hs: 5e11, temperature: 71, ts: NOW - 10 } },
        { id: 'd1', name: 'Alfa', status: 'ONLINE', health_score: 95, latency_ms: 12, telemetry: { hashrate_hs: 6e11, power_watts: 15, efficiency_jth: 25, efficiency_calc: true, pool_url: 'stratum+tcp://user@pool.example:3333', shares_accepted: 1234, fan_rpm: 0, ts: NOW - 5 } },
      ],
    } as unknown as FleetHealth;
    const m = buildDispositivos(data);
    expect(m.badge).toBe('1 EM ATENÇÃO');
    expect(m.tone).toBe('warning');
    expect(m.groups.map((g) => g.group)).toEqual(['online', 'warning']);
    const alfa = m.groups[0].devices[0];
    const field = (label: string) => alfa.fields.find((f) => f.label === label)!.value;
    expect(alfa.hashrate).toBe('600,0 GH/s');
    expect(field('Eficiência')).toBe('25,00 J/TH · calculada');
    expect(field('Pool')).toBe('pool.example');
    expect(field('Ventoinha')).toBe('0 RPM');
    expect(field('Temp. chip')).toBeNull();
    expect(m.groups[1].devices[0].issues).toEqual(['temperatura alta']);
    expect(m.summary.find((s) => s.key === 'temp')!.value).toBe('60,3');
  });

  it('groupOf and poolHost', () => {
    expect(groupOf('HASHING')).toBe('online');
    expect(groupOf('STALE')).toBe('stale');
    expect(groupOf(undefined)).toBe('offline');
    expect(poolHost({ stratum_status: 'connected' })).toBe('connected');
    expect(poolHost({})).toBeNull();
  });
});

describe('agente local', () => {
  it('not installed', () => {
    const m = buildTailscale({ tailscale_installed: false, connected: false, error: 'Tailscale CLI not found on this host', checked_at: NOW })!;
    expect(m.badge).toBe('NÃO INSTALADO');
    expect(m.details.every((d) => d.value === null)).toBe(true);
    expect(m.health.find((h) => h.label === 'Miners')!.value).toBeNull();
  });

  it('connected with tailnet from magic DNS', () => {
    const m = buildTailscale({ tailscale_installed: true, connected: true, ip: '100.64.0.1', hostname: 'host', magic_dns_name: 'host.tail-e2e.ts.net', online: true, checked_at: NOW })!;
    expect(m.badge).toBe('CONECTADO');
    expect(m.details.find((d) => d.label === 'Tailnet')!.value).toBe('tail-e2e.ts.net');
    expect(m.checkedAtSec).toBe(NOW);
  });

  it('disconnected error translated, unknown error generic', () => {
    expect(buildTailscale({ tailscale_installed: true, connected: false, error: 'tailscale is not running or not connected' })!.statusText).toMatch(/não está rodando/);
    expect(buildTailscale({ tailscale_installed: true, connected: false, error: 'boom' })!.statusText).toBe('Tailscale não conectado.');
  });

  it('onboarding steps, scope and limitations', () => {
    const o = buildOnboarding({ progress: '1/2', steps: [{ id: 'a', label: 'A', done: true }, { id: 'b', done: false }], scope: ['x'], limitations: ['y', ''] })!;
    expect(o.steps).toEqual([{ id: 'a', label: 'A', done: true }, { id: 'b', label: 'b', done: false }]);
    expect(o.limitations).toEqual(['y']);
    expect(buildOnboarding(undefined)).toBeNull();
  });
});

describe('buildEnergy', () => {
  const base = {
    generated_at: NOW,
    device: { id: 'd1', name: 'A', model: 'BM1366', firmware: 'AxeOS', firmware_version: '2.1', capabilities: ['telemetry'] },
    solar: { state: 'not_configured' },
  };
  it('current sample within 900 s stays current (not 150 s)', () => {
    const m = buildEnergy({ ...base, telemetry: { state: 'current', observed_at: NOW - 300, stale_after_s: 900, power_watts: 15.2, hashrate_hs: 1.1e12 } }, NOW_MS);
    expect(m.state).toBe('current');
    expect(m.power).toBe('15,2 W');
    expect(m.hashrate).toBe('1,100 TH/s');
    expect(m.ageText).toBe('há 5 min');
    expect(m.solar).toBe('Não configurado');
    expect(m.identityComplete).toBe(true);
  });
  it('current that expired since the query becomes stale', () => {
    expect(buildEnergy({ ...base, telemetry: { state: 'current', observed_at: NOW - 1000, stale_after_s: 900, power_watts: 1, hashrate_hs: 1 } }, NOW_MS).state).toBe('stale');
  });
  it('empty: nulls, no invented power', () => {
    const m = buildEnergy({ ...base, telemetry: { state: 'empty', observed_at: null, power_watts: null, hashrate_hs: null } }, NOW_MS);
    expect(m.power).toBeNull();
    expect(m.provenance).toMatch(/Nenhum valor foi presumido/);
  });
});

describe('thermal', () => {
  const samples = [
    { ts: NOW - 600, temperature_c: 60, hashrate_hs: 1e12, fan_rpm: 0, fan_speed: 40, power_watts: 15, gap_before_seconds: null },
    { ts: NOW - 540, temperature_c: null, hashrate_hs: 1e12, fan_rpm: 3000, fan_speed: 40, power_watts: 15, gap_before_seconds: null },
    { ts: NOW - 480, temperature_c: 61, hashrate_hs: 1e12, fan_rpm: 3100, fan_speed: 45, power_watts: 15, gap_before_seconds: null },
    { ts: NOW - 60, temperature_c: 62, hashrate_hs: 1e12, fan_rpm: 3200, fan_speed: 45, power_watts: 16, gap_before_seconds: 420, frequency_mhz: 525, voltage_mv: 1200 },
  ];
  it('segments break on null and on gap_before_seconds; real zero kept', () => {
    expect(laneSegments(samples, 'temperature_c').map((s) => s.length)).toEqual([1, 1, 1]);
    expect(laneSegments(samples, 'hashrate_hs').map((s) => s.length)).toEqual([3, 1]);
    expect(laneSegments(samples, 'fan_rpm')[0][0].value).toBe(0);
    expect(fieldValue(0, 'fan_rpm')).toBe('0 RPM');
    expect(fieldValue(null, 'fan_rpm')).toBe('—');
    expect(fieldValue(2e12, 'hashrate_hs')).toBe('2 TH/s');
  });
  it('model: state, gaps, PWM separate from RPM, markers and coverage', () => {
    const m = buildThermal(
      {
        generated_at: NOW,
        hours: 6,
        samples,
        state: 'current',
        latest_sample_ts: NOW - 60,
        stale_after_s: 900,
        maintenance_context: 'unlinked',
        markers: [{ ts: NOW - 60, kind: 'observed_configuration_change', changes: [{ field: 'fan_speed', before: 40, after: 45 }] }],
        coverage: { returned: 4, skipped: 1, gaps: 1, truncated: false },
      },
      NOW_MS,
    );
    expect(m.state).toBe('current');
    expect(m.gaps).toEqual([[NOW - 480, NOW - 60]]);
    expect(m.latest.find((v) => v.label === 'PWM observado')!.value).toBe('45 %');
    expect(m.latest.find((v) => v.label === 'Ventilação medida')!.value).toBe('3.200 RPM');
    expect(m.markers[0].text).toMatch(/Mudança observada: PWM observado 40 % → 45 %/);
    expect(m.coverage).toMatch(/^4 observações · 1 lacunas de observação · 1 registros ignorados/);
    expect(m.maintenance).toMatch(/Sem associação inequívoca/);
    expect(m.config).toMatch(/525 MHz · 1.200 mV/);
    expect(m.domain).toEqual([NOW - 600, NOW - 60]);
    expect(m.fullDomain).toEqual([NOW - 6 * 3600, NOW]);
    // Lente de uma amostra antiga: temperatura ausente é "—", RPM zero é "0 RPM".
    const lens = lensOf(m.samples[1]);
    expect(lens.values.find((v) => v.label === 'Temperatura')!.value).toBe('—');
    expect(lensOf(m.samples[0]).values.find((v) => v.label === 'Ventilação medida')!.value).toBe('0 RPM');
  });
  it('empty window: no domain, no invented points', () => {
    const m = buildThermal({ generated_at: NOW, hours: 1, samples: [], state: 'empty', latest_sample_ts: null, markers: [], coverage: {} }, NOW_MS);
    expect(m.domain).toBeNull();
    expect(m.latest).toEqual([]);
    expect(m.stateText).toBe('Sem observações nesta janela');
  });
});
