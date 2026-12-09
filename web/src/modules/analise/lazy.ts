// Seções da Análise carregadas sob demanda (chunk próprio; ver modules/sections.tsx).
import type { ComponentType } from 'react';
import { Cenarios, Diagnosticos, Halving, Marcos, Participacao, Pool, Ranking, Rede, Taxas, Worker } from './Sections';

export const views: Record<string, ComponentType> = {
  worker: Worker,
  diagnosticos: Diagnosticos,
  pool: Pool,
  rede: Rede,
  halving: Halving,
  taxas: Taxas,
  cenarios: Cenarios,
  participacao: Participacao,
  marcos: Marcos,
  ranking: Ranking,
};
