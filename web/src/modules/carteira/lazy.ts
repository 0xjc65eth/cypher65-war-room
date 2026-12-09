// Seções da Carteira carregadas sob demanda (chunk próprio; ver modules/sections.tsx).
import type { ComponentType } from 'react';
import { Conta, Identidade, UpgradeBtc } from './Carteira';

export const views: Record<string, ComponentType> = {
  conta: Conta,
  identidade: Identidade,
  'upgrade-btc': UpgradeBtc,
};
