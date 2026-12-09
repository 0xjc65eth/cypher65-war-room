// Seções de Automações carregadas sob demanda (chunk próprio; ver modules/sections.tsx).
import type { ComponentType } from 'react';
import { Assistente } from './Automacoes';

export const views: Record<string, ComponentType> = {
  assistente: Assistente,
};
