// Seções de Equipamentos carregadas sob demanda (chunk próprio; ver modules/sections.tsx).
import type { ComponentType } from 'react';
import { EquipAgenteLocal } from './AgenteLocal';
import { EquipDispositivos } from './Dispositivos';
import { EquipEnergyAdvisor } from './EnergyAdvisor';
import { EquipFrota } from './Frota';
import { EquipRaioX } from './RaioX';
import { EquipReportadoVsPool } from './ReportadoVsPool';
import { EquipThermalTimeline } from './ThermalTimeline';

export const views: Record<string, ComponentType> = {
  frota: EquipFrota,
  'raio-x': EquipRaioX,
  dispositivos: EquipDispositivos,
  'agente-local': EquipAgenteLocal,
  'reportado-vs-pool': EquipReportadoVsPool,
  'energy-advisor': EquipEnergyAdvisor,
  'thermal-timeline': EquipThermalTimeline,
};
