// Seções de Eventos carregadas sob demanda (chunk próprio; ver modules/sections.tsx).
import type { ComponentType } from 'react';
import { EventosGraficos } from './Graficos';
import { EventosLiveMining } from './LiveMining';
import { EventosShares, EventosStream } from './Timeline';

export const views: Record<string, ComponentType> = {
  'live-mining': EventosLiveMining,
  graficos: EventosGraficos,
  shares: EventosShares,
  'event-stream': EventosStream,
};
