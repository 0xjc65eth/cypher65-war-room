// Seções de Documentação carregadas sob demanda (chunk próprio; ver modules/sections.tsx).
import type { ComponentType } from 'react';
import { DocsGuide } from './DocsGuide';

export const views: Record<string, ComponentType> = {
  documentacao: DocsGuide,
};
