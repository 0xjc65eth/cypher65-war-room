// Seções de Modelos carregadas sob demanda (chunk próprio; ver modules/sections.tsx).
import type { ComponentType } from 'react';
import { BestShare, Distribuicao, Evidencia, ModeloDeBloco, Probabilidade, Solo } from './Modelos';

export const views: Record<string, ComponentType> = {
  'modelo-de-bloco': ModeloDeBloco,
  'best-share': BestShare,
  probabilidade: Probabilidade,
  distribuicao: Distribuicao,
  evidencia: Evidencia,
  solo: Solo,
};
