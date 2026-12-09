// Seções do Painel carregadas sob demanda (chunk próprio; ver modules/sections.tsx).
import type { ComponentType } from 'react';
import { PainelEstado } from './Estado';

export const views: Record<string, ComponentType> = {
  estado: PainelEstado,
};
