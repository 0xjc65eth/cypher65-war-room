// Leituras GET do módulo Equipamentos. Somente apiGet (client.ts): nenhum
// fetch cru, nenhum método além de GET. 401/403 não é repetido (sessão, não enlace).
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiGet } from '../../api/client';
import { FLEET_POLL_MS, type FleetHealth } from '../../api/fleet';
import { isAuthError, retryUnlessAuth } from '../../alerts/api';

/** Por que uma fonte não pôde ser lida. 'auth' = 401/403. */
export type Failure = 'auth' | 'error' | null;

export interface SourceView<T> {
  data: T | undefined;
  /** Só quando não há dado nenhum: com dado anterior, a tela mantém o dado. */
  failure: Failure;
  /** O último poll falhou mas há dado anterior: "última leitura". */
  lastKnown: boolean;
  loading: boolean;
}

export function failureOf(error: unknown): Failure {
  if (error == null) return null;
  return isAuthError(error) ? 'auth' : 'error';
}

export function sourceView<T>(q: { data: T | undefined; error: unknown; isPending: boolean }): SourceView<T> {
  const failure = failureOf(q.error);
  return {
    data: q.data,
    failure: q.data === undefined ? failure : null,
    lastKnown: q.data !== undefined && failure !== null,
    loading: q.data === undefined && failure === null && q.isPending,
  };
}

// ── /api/axe-fleet/health (axe_fleet/routes.py fleet_health) ────────────
// Mesma chave de useFleetHealth (api/fleet.ts): um único cache para a casca e
// para estas seções; aqui sem repetir 401/403.
export function useFleetRead() {
  return sourceView(
    useQuery<FleetHealth>({
      queryKey: ['axe-fleet', 'health'],
      queryFn: () => apiGet<FleetHealth>('/api/axe-fleet/health'),
      refetchInterval: FLEET_POLL_MS,
      placeholderData: keepPreviousData,
      retry: retryUnlessAuth,
    }),
  );
}

// ── Agente local / Tailscale ─────────────────────────────────────────────
// /api/tailscale (app.py api_tailscale -> services/tailscale_adapter.get_local_status)
export interface TailscaleStatus {
  tailscale_installed?: boolean;
  connected?: boolean;
  ip?: string | null;
  hostname?: string | null;
  magic_dns_name?: string | null;
  last_seen?: string | null;
  online?: boolean;
  error?: string | null;
  checked_at?: number | null;
}

// /api/axe-fleet/remote/onboarding (axe_fleet/routes.py remote_onboarding)
export interface OnboardingStep {
  id: string;
  label?: string;
  done?: boolean;
  instructions?: string;
}
export interface RemoteOnboarding {
  onboarding_complete?: boolean;
  progress?: string;
  steps?: OnboardingStep[];
  remote_ip?: string | null;
  remote_hostname?: string | null;
  scope?: string[];
  limitations?: string[];
}

/** O backend roda a CLI do Tailscale (e um teste de alcance de 3 s): poll lento. */
export const TAILSCALE_POLL_MS = 60_000;
export const ONBOARDING_POLL_MS = 120_000;

export function useTailscale() {
  return sourceView(
    useQuery<TailscaleStatus>({
      queryKey: ['equipamentos', 'tailscale'],
      queryFn: () => apiGet<TailscaleStatus>('/api/tailscale'),
      refetchInterval: TAILSCALE_POLL_MS,
      placeholderData: keepPreviousData,
      retry: retryUnlessAuth,
    }),
  );
}

export function useRemoteOnboarding() {
  return sourceView(
    useQuery<RemoteOnboarding>({
      queryKey: ['equipamentos', 'remote-onboarding'],
      queryFn: () => apiGet<RemoteOnboarding>('/api/axe-fleet/remote/onboarding'),
      refetchInterval: ONBOARDING_POLL_MS,
      placeholderData: keepPreviousData,
      retry: retryUnlessAuth,
    }),
  );
}

// ── Energy Advisor (routes/energy_advisor.py, services/energy_advisor.py) ─
export interface EnergyDevice {
  id: string;
  name?: string;
  model?: string;
  firmware?: string;
  firmware_version?: string;
  capabilities?: string[];
}
export interface EnergyDeviceList {
  devices?: EnergyDevice[];
  truncated?: boolean;
}
export interface EnergyTelemetry {
  state?: string;
  source?: string;
  observed_at?: number | null;
  age_seconds?: number | null;
  stale_after_s?: number | null;
  power_watts?: number | null;
  hashrate_hs?: number | null;
  temperature_c?: number | null;
}
export interface EnergySnapshot {
  schema_version?: number;
  generated_at?: number;
  device?: EnergyDevice;
  telemetry?: EnergyTelemetry;
  solar?: { state?: string; power_watts?: number | null; observed_at?: number | null };
}

export const ENERGY_POLL_MS = 30_000;

export function useEnergyDevices() {
  return sourceView(
    useQuery<EnergyDeviceList>({
      queryKey: ['equipamentos', 'energy', 'devices'],
      queryFn: () => apiGet<EnergyDeviceList>('/api/energy-advisor/devices'),
      refetchInterval: 60_000,
      placeholderData: keepPreviousData,
      retry: retryUnlessAuth,
    }),
  );
}

export function useEnergySnapshot(deviceId: string | null) {
  return sourceView(
    useQuery<EnergySnapshot>({
      queryKey: ['equipamentos', 'energy', 'snapshot', deviceId],
      queryFn: () => apiGet<EnergySnapshot>(`/api/energy-advisor/snapshot?device_id=${encodeURIComponent(deviceId ?? '')}`),
      enabled: deviceId != null,
      refetchInterval: ENERGY_POLL_MS,
      retry: retryUnlessAuth,
    }),
  );
}

// ── Thermal Timeline (routes/thermal_timeline.py, services/thermal_timeline.py) ─
export interface ThermalDeviceList {
  devices?: { id: string; name?: string }[];
  truncated?: boolean;
}
export interface ThermalSample {
  ts: number;
  temperature_c?: number | null;
  hashrate_hs?: number | null;
  fan_rpm?: number | null;
  fan_speed?: number | null;
  power_watts?: number | null;
  voltage_mv?: number | null;
  frequency_mhz?: number | null;
  source?: string;
  gap_before_seconds?: number | null;
}
export interface ThermalMarker {
  ts: number;
  kind: string;
  type?: string;
  changes?: { field: string; before: number | null; after: number | null }[];
}
export interface ThermalTimeline {
  generated_at?: number;
  hours?: number;
  device?: { id: string; name?: string; status?: string };
  samples?: ThermalSample[];
  markers?: ThermalMarker[];
  maintenance_context?: string;
  maintenance_truncated?: boolean;
  latest_sample_ts?: number | null;
  age_seconds?: number | null;
  state?: string;
  stale_after_s?: number;
  coverage?: { returned?: number; scanned?: number; skipped?: number; truncated?: boolean; gaps?: number };
}

export const THERMAL_HOURS = [1, 6, 24] as const;
export type ThermalHours = (typeof THERMAL_HOURS)[number];

export function useThermalDevices() {
  return sourceView(
    useQuery<ThermalDeviceList>({
      queryKey: ['equipamentos', 'thermal', 'devices'],
      queryFn: () => apiGet<ThermalDeviceList>('/api/thermal-timeline/devices'),
      refetchInterval: 60_000,
      placeholderData: keepPreviousData,
      retry: retryUnlessAuth,
    }),
  );
}

export function useThermalTimeline(deviceId: string | null, hours: ThermalHours) {
  return sourceView(
    useQuery<ThermalTimeline>({
      queryKey: ['equipamentos', 'thermal', 'timeline', deviceId, hours],
      queryFn: () =>
        apiGet<ThermalTimeline>(`/api/thermal-timeline?device_id=${encodeURIComponent(deviceId ?? '')}&hours=${hours}`),
      enabled: deviceId != null,
      refetchInterval: 60_000,
      retry: retryUnlessAuth,
    }),
  );
}
