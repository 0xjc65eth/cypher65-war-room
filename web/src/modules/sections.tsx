// Seções do v3 já migradas. Toda outra seção do registry mostra PendingSection.
import type { ComponentType } from 'react';
import type { Module, Section } from '../nav/registry';
import { PendingSection } from '../shell/PendingSection';
import { PainelConsole, PainelCotacoes } from './painel/PainelConsole';

const VIEWS: Record<string, ComponentType> = {
  'painel/console': PainelConsole,
  'painel/cotacoes': PainelCotacoes,
};

export function SectionView({ module, section }: { module: Module; section: Section }) {
  const View = VIEWS[`${module.id}/${section.id}`];
  return View ? <View /> : <PendingSection module={module} section={section} />;
}
