// Seções da Administração carregadas sob demanda (chunk próprio; ver modules/sections.tsx).
import type { ComponentType } from 'react';
import { Administracao, Analytics, Auditoria } from './Admin';

export const views: Record<string, ComponentType> = {
  administracao: Administracao,
  analytics: Analytics,
  auditoria: Auditoria,
};
