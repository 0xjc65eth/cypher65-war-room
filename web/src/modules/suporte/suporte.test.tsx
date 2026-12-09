import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import * as content from './support-content';
import { MIGRATED } from './migrated';
import { views } from './lazy';
import { Suporte } from './Suporte';

// Endereço BTC (base58/bech32), invoice/endereço Lightning, LNURL.
const ADDRESS = /\b(bc1[a-z0-9]{8,}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|ln(bc|tb)[a-z0-9]{10,}|lnurl[a-z0-9]+)\b|[\w.+-]+@[\w-]+\.[\w.]+/i;

describe('Suporte', () => {
  it('está registrado como seção sob demanda', () => {
    expect(MIGRATED).toEqual(['suporte']);
    expect(views.suporte).toBe(Suporte);
  });

  it('nenhum endereço, invoice ou LNURL no conteúdo nem na tela', () => {
    const text = JSON.stringify(content);
    expect(text).not.toMatch(ADDRESS);
    const { container } = render(<Suporte />);
    expect(container.textContent).not.toMatch(ADDRESS);
  });

  it('a ação vira link para o painel atual; nada de form, botão ou campo', () => {
    const { container } = render(<Suporte />);
    expect(screen.getByRole('link', { name: 'Apoiar pelo painel atual' })).toHaveAttribute('href', '/#docs-support');
    expect(container.querySelector('form, input, button, textarea')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Apoie o projeto' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Cypherpunks apoiam cypherpunks.' })).toBeInTheDocument();
  });
});
