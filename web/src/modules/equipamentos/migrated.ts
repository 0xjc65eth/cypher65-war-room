// Seções de Equipamentos migradas (chunk sob demanda; ver modules/sections.tsx).
// 'telemetria' é estática (MissionControl) e fica fora desta lista.
export const MIGRATED = [
  'frota',
  'raio-x',
  'dispositivos',
  'agente-local',
  'reportado-vs-pool',
  'energy-advisor',
  'thermal-timeline',
] as const;
