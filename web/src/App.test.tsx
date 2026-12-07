import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('App', () => {
  it('renderiza o banner CYPHER65', () => {
    render(<App />);
    expect(screen.getByRole('banner')).toHaveTextContent('CYPHER65');
  });
});
