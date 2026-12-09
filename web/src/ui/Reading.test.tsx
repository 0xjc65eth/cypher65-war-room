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
  it('valor nulo com horário recente diz "sem valor", nunca "ao vivo"', () => {
    const { container } = render(
      <Reading label="Temperatura" value={null} unit="°C" observedAtSec={1_800_000_000 - 4} nowMs={nowMs} />,
    );
    expect(screen.getByText('sem valor')).toBeInTheDocument();
    expect(screen.queryByText('ao vivo')).toBeNull();
    expect(container.firstElementChild).toHaveClass('reading--none');
  });
  it('forceStale com horário recente diz "desatualizado", nunca "ao vivo"', () => {
    const { container } = render(
      <Reading label="Hashrate" value="1.20" unit="TH/s" observedAtSec={1_800_000_000 - 4} nowMs={nowMs} forceStale />,
    );
    expect(screen.getByText('desatualizado')).toBeInTheDocument();
    expect(screen.getByText('há 4 s')).toBeInTheDocument();
    expect(screen.queryByText('ao vivo')).toBeNull();
    expect(container.firstElementChild).toHaveClass('reading--stale');
  });
  it('lastKnown (poll falhou) diz "última leitura" com a idade, nunca "ao vivo"', () => {
    const { container } = render(
      <Reading label="Hashrate" value="1.20" unit="TH/s" observedAtSec={1_800_000_000 - 4} nowMs={nowMs} lastKnown />,
    );
    expect(screen.getByText('última leitura')).toBeInTheDocument();
    expect(screen.getByText('há 4 s')).toBeInTheDocument();
    expect(screen.queryByText('ao vivo')).toBeNull();
    expect(container.firstElementChild).toHaveClass('reading--stale');
  });
  it('valor nulo vence lastKnown e forceStale', () => {
    render(<Reading label="Hashrate" value={null} observedAtSec={1_800_000_000 - 4} nowMs={nowMs} lastKnown forceStale />);
    expect(screen.getByText('sem valor')).toBeInTheDocument();
    expect(screen.queryByText('última leitura')).toBeNull();
  });
});
