import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Reading } from './Reading';

const nowMs = 1_800_000_000_000;

describe('Reading', () => {
  it('valor nulo mostra travessão e nunca zero', () => {
    render(<Reading label="Hashrate" value={null} unit="TH/s" observedAtSec={1_800_000_000 - 4} nowMs={nowMs} />);
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });
  it('estado stale mostra texto desatualizado e a idade', () => {
    render(<Reading label="Hashrate" value="12,5" unit="TH/s" observedAtSec={1_800_000_000 - 840} nowMs={nowMs} />);
    expect(screen.getByText('desatualizado')).toBeInTheDocument();
    expect(screen.getByText('há 14 min')).toBeInTheDocument();
  });
  it('estado live mostra texto ao vivo', () => {
    render(<Reading label="Hashrate" value="12,5" unit="TH/s" observedAtSec={1_800_000_000 - 4} nowMs={nowMs} />);
    expect(screen.getByText('ao vivo')).toBeInTheDocument();
    expect(screen.getByText('há 4 s')).toBeInTheDocument();
  });
  it('sem observedAtSec mostra idade desconhecida', () => {
    render(<Reading label="Hashrate" value="12,5" unit="TH/s" nowMs={nowMs} />);
    expect(screen.getByText('idade desconhecida')).toBeInTheDocument();
  });
});
