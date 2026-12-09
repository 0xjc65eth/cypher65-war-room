// Seções de Suporte carregadas sob demanda (chunk próprio; ver modules/sections.tsx).
import type { ComponentType } from 'react';
import { Suporte } from './Suporte';

export const views: Record<string, ComponentType> = {
  suporte: Suporte,
};
