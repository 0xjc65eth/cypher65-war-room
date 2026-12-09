// Seções do Hash Market carregadas sob demanda (chunk próprio; ver modules/sections.tsx).
import type { ComponentType } from 'react';
import { Matriz, Mercado } from './HashMarket';

export const views: Record<string, ComponentType> = {
  mercado: Mercado,
  matriz: Matriz,
};
