import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { DOC_SECTIONS, filterSections, normalize, sectionText } from './docs-content';
import { DocsGuide } from './DocsGuide';
import { MIGRATED } from './migrated';
import { views } from './lazy';

const IDS = [
  'docs-overview', 'docs-fleet', 'docs-health', 'docs-probability', 'docs-market', 'docs-live', 'docs-automations',
  'docs-latency', 'docs-alerts', 'docs-multiuser', 'docs-support', 'docs-faq', 'docs-feedback',
];

describe('conteúdo da documentação', () => {
  it('tem as 13 subseções do painel atual, na mesma ordem e numeração', () => {
    expect(DOC_SECTIONS.map((s) => s.id)).toEqual(IDS);
    expect(DOC_SECTIONS.map((s) => s.n)).toEqual(IDS.map((_, i) => i + 1));
  });

  it('mantém o aviso do modelo de bloco literal e não promete lucro', () => {
    const prob = sectionText(DOC_SECTIONS.find((s) => s.id === 'docs-probability')!);
    expect(prob).toContain('Valores probabilísticos não representam prazo, progresso, previsão ou garantia.');
    expect(prob).toContain('Cenários econômicos não prometem lucro.');
    const all = DOC_SECTIONS.map(sectionText).join(' ');
    expect(all).not.toMatch(/garant(e|imos)\s+(lucro|retorno)|lucro garantido/i);
  });

  it('normalize tira acento e caixa', () => {
    expect(normalize('Saúde LATÊNCIA')).toBe('saude latencia');
  });

  it('filterSections: vazia = todas; sem acento casa; termos somam; nada = lista vazia', () => {
    expect(filterSections(DOC_SECTIONS, '  ')).toEqual(IDS);
    expect(filterSections(DOC_SECTIONS, 'latencia')).toContain('docs-latency');
    expect(filterSections(DOC_SECTIONS, 'tailscale')).toEqual(['docs-faq']);
    expect(filterSections(DOC_SECTIONS, 'tenant_id isolamento')).toEqual(['docs-multiuser']);
    expect(filterSections(DOC_SECTIONS, 'xyzzy-inexistente')).toEqual([]);
  });
});

describe('DocsGuide', () => {
  const renderGuide = () =>
    render(
      <MemoryRouter>
        <DocsGuide />
      </MemoryRouter>,
    );

  it('está registrado como seção sob demanda', () => {
    expect(MIGRATED).toEqual(['documentacao']);
    expect(views.documentacao).toBe(DocsGuide);
  });

  it('índice com 13 âncoras e um h2 por subseção', () => {
    renderGuide();
    const nav = screen.getByRole('navigation', { name: 'Índice da documentação' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(IDS.map((id) => `#${id}`));
    expect(screen.getByRole('heading', { level: 2, name: '12 · Perguntas frequentes' })).toBeInTheDocument();
    for (const id of IDS) expect(document.getElementById(id)).not.toBeNull();
  });

  it('busca filtra o índice e mostra estado vazio honesto', () => {
    renderGuide();
    const input = screen.getByLabelText('Buscar na documentação');
    fireEvent.change(input, { target: { value: 'tailscale' } });
    const nav = screen.getByRole('navigation', { name: 'Índice da documentação' });
    expect(within(nav).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#docs-faq']);
    expect(screen.getByRole('status')).toHaveTextContent('1 de 13 seções contêm “tailscale”');
    fireEvent.change(input, { target: { value: 'xyzzy' } });
    expect(within(nav).queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('Nenhuma seção contém “xyzzy”');
  });

  it('somente leitura: sem form; avaliação e apoio viram links para o painel atual', () => {
    const { container } = renderGuide();
    expect(container.querySelector('form, textarea, button')).toBeNull();
    expect(screen.getByRole('link', { name: 'Apoiar pelo painel atual' })).toHaveAttribute('href', '/#docs-support');
    expect(screen.getByRole('link', { name: 'Avaliar seções no painel atual' })).toHaveAttribute('href', '/#section-docs');
    const gh = screen.getByRole('link', { name: 'github.com/0xjc65eth/cypher65-war-room' });
    expect(gh).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
