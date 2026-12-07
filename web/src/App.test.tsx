import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';

vi.mock('./api/useSnapshot', () => ({
  POLL_MS: 15000,
  useSnapshot: () => ({ lastOkAtMs: null }),
}));

describe('App', () => {
  afterEach(() => window.history.pushState({}, '', '/'));

  it('renderiza o banner CYPHER65 em /v3/painel', () => {
    window.history.pushState({}, '', '/v3/painel');
    render(<App />);
    expect(screen.getByRole('banner')).toHaveTextContent('CYPHER65');
    expect(screen.getByRole('heading', { level: 1, name: 'Painel' })).toBeInTheDocument();
  });
});
