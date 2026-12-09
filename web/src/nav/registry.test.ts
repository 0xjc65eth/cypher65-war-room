import { describe, expect, it } from 'vitest';
import { GROUP_LABELS, MODULES, findSection } from './registry';

const IDS = [
  'painel',
  'carteira',
  'equipamentos',
  'eventos',
  'analise',
  'modelos',
  'hash-market',
  'alugueis',
  'alertas',
  'automacoes',
  'administracao',
  'documentacao',
  'aprender',
  'suporte',
];

describe('registry', () => {
  it('has the 14 modules in spec order', () => {
    expect(MODULES.map((m) => m.id)).toEqual(IDS);
  });

  it('every module has at least one section with unique ids', () => {
    for (const m of MODULES) {
      expect(m.sections.length).toBeGreaterThanOrEqual(1);
      const ids = m.sections.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('section ids are URL-safe slugs', () => {
    for (const m of MODULES) for (const s of m.sections) expect(s.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('Equipamentos includes Energy Advisor and Thermal Timeline pages', () => {
    const eq = MODULES.find((m) => m.id === 'equipamentos')!;
    const labels = eq.sections.map((s) => s.label);
    expect(labels).toContain('Energy Advisor');
    expect(labels).toContain('Thermal Timeline');
    expect(eq.sections.find((s) => s.label === 'Energy Advisor')!.legacyAnchor).toBe('/energy-advisor');
    expect(eq.sections.find((s) => s.label === 'Thermal Timeline')!.legacyAnchor).toBe('/thermal-timeline');
    expect(eq.sections[0].id).toBe('frota');
  });

  it('groups map to the four pt-BR labels', () => {
    expect(GROUP_LABELS).toEqual({
      operacao: 'Operação',
      analise: 'Análise e mercado',
      gestao: 'Gestão',
      referencia: 'Referência',
    });
  });

  it('findSection resolves the first section, a named one, or null', () => {
    expect(findSection('alertas')?.section.legacyAnchor).toBe('alerts-panel');
    expect(findSection('equipamentos', 'frota')?.section.legacyAnchor).toBe('section-fleet');
    expect(findSection('nao-existe')).toBeNull();
    expect(findSection('alertas', 'nao-existe')).toBeNull();
  });
});
