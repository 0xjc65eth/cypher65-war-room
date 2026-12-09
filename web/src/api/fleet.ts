import { useQuery } from '@tanstack/react-query';
import { ApiError, apiGet } from './client';

/** 401/403 é sessão (sem login ou sem papel): repetir não muda nada. Outros erros: uma nova tentativa. */
function retryUnlessAuth(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return false;
  return failureCount < 1;
}

// Formas de /api/axe-fleet/health, /devices/<id>/chart-data e /api/alerts.
// Tudo opcional/nullable: o backend omite o que não mediu.

export interface DeviceTelemetry {
  ts?: number | null;
  hashrate_hs?: number | null;
  temperature?: number | null;
  temp_vreg?: number | null;
  vr_temp?: number | null;
  power_watts?: number | null;
  efficiency_jth?: number | null;
  efficiency_calc?: boolean;
  fan_rpm?: number | null;
  uptime_str?: string | null;
  shares_accepted?: number | null;
  shares_rejected?: number | null;
}

export interface DeviceHealth {
  id: string;
  name?: string | null;
  hostname?: string | null;
  model?: string | null;
  status?: string | null;
  issues?: string[];
  health_score?: number | null;
  last_seen?: number | null;
  telemetry?: DeviceTelemetry | null;
}

export interface FleetStats {
  total_devices?: number | null;
  online?: number | null;
  offline?: number | null;
  warning?: number | null;
  attention?: number | null;
  total_hashrate_hs?: number | null;
  total_power_w?: number | null;
  efficiency_jth?: number | null;
  avg_temperature_c?: number | null;
}

export interface FleetHealth {
  fleet_stats?: FleetStats;
  device_health?: DeviceHealth[];
}

export interface ChartSeries {
  ts: number[];
  hashrate_hs?: (number | null)[];
  temperature?: (number | null)[];
  power_watts?: (number | null)[];
}

export interface DeviceChart {
  device_id: string;
  device_name?: string;
  series: ChartSeries;
  count: number;
}

export interface FleetAlert {
  id: number;
  ts?: number | null;
  severity?: string | null;
  message?: string | null;
  device_id?: string | null;
}

export const FLEET_POLL_MS = 15000;
export const CHART_POLL_MS = 30000;

export function useFleetHealth() {
  return useQuery({
    queryKey: ['axe-fleet', 'health'],
    queryFn: () => apiGet<FleetHealth>('/api/axe-fleet/health'),
    refetchInterval: FLEET_POLL_MS,
    retry: retryUnlessAuth,
  });
}

export function useDeviceChart(deviceId: string | null) {
  return useQuery({
    queryKey: ['axe-fleet', 'chart', deviceId],
    queryFn: () =>
      apiGet<DeviceChart>(`/api/axe-fleet/devices/${encodeURIComponent(deviceId ?? '')}/chart-data?limit=120`),
    enabled: deviceId != null,
    refetchInterval: CHART_POLL_MS,
    retry: retryUnlessAuth,
  });
}

export function useActiveAlerts() {
  return useQuery({
    queryKey: ['alerts', 'active'],
    queryFn: () => apiGet<{ alerts?: FleetAlert[] }>('/api/alerts?limit=20'),
    refetchInterval: FLEET_POLL_MS,
    retry: retryUnlessAuth,
  });
}
