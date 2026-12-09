import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { Aprender } from './Aprender';
import { BOOK_CATEGORIES } from './learning-content';
import { MIGRATED } from './migrated';
import { views } from './lazy';

const renderIt = () =>
  render(
    <MemoryRouter>
      <Aprender />
    </MemoryRouter>,
  );

describe('Aprender', () => {
  it('está registrado como seção sob demanda', () => {
    expect(MIGRATED).toEqual(['aprender']);
    expect(views.aprender).toBe(Aprender);
  });

  it('mostra as três partes com índice por âncora', () => {
    renderIt();
    const nav = screen.getByRole('navigation', { name: 'Índice de Aprender' });
    expect(within(nav).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
      '#learning-whitepaper',
      '#learning-books',
      '#learning-sponsor',
    ]);
    expect(screen.getByRole('heading', { level: 2, name: 'Whitepaper do Bitcoin · o manifesto' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Biblioteca · livros essenciais sobre Bitcoin' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(
      expect.arrayContaining(BOOK_CATEGORIES.map((c) => c.title)),
    );
  });

  it('13 livros/recursos, cada um com link externo seguro', () => {
    const { container } = renderIt();
    expect(screen.getAllByRole('heading', { level: 4 })).toHaveLength(13);
    const ext = [...container.querySelectorAll('a[target="_blank"]')];
    expect(ext.length).toBe(13 + 2 + 1);
    for (const a of ext) {
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
      expect(a.getAttribute('href')).toMatch(/^https:\/\//);
    }
    expect(container.querySelector('form, input, button')).toBeNull();
  });
});
