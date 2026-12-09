// Seções de Aprender carregadas sob demanda (chunk próprio; ver modules/sections.tsx).
import type { ComponentType } from 'react';
import { Aprender } from './Aprender';

export const views: Record<string, ComponentType> = {
  aprender: Aprender,
};
