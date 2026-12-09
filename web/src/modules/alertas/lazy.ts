// Seções de Alertas carregadas sob demanda (chunk próprio; ver modules/sections.tsx).
import type { ComponentType } from 'react';
import { AlertasEventos } from './Eventos';

export const views: Record<string, ComponentType> = {
  eventos: AlertasEventos,
};
