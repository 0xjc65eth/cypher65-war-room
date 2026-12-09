import { useFleetHealth } from '../api/fleet';
import { newestTelemetryTs } from '../mission/model';
import type { MachineReading } from './status';

/** Soma da frota local. Sem máquinas na conta não há leitura: 0 H/s seria inventado. */
export function useMachines(): MachineReading | undefined {
  const fleet = useFleetHealth();
  const devices = fleet.data?.device_health;
  if (!devices?.length) return undefined;
  return { hs: fleet.data?.fleet_stats?.total_hashrate_hs ?? null, observedAtSec: newestTelemetryTs(devices) };
}
