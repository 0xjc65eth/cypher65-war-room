import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { StatusModel } from '../shell/status';
import { EnlaceFigure, enlaceState } from './EnlaceFigure';

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);
const nowSec = NOW / 1000;
const EMPTY = { value: null, observedAtSec: null, forceStale: false };

function model(over: Partial<StatusModel> = {}): StatusModel {
  return {
    verdict: 'Aguardando dados',
    lastKnown: false,
    machineHashrate: EMPTY,
    hashrate: EMPTY,
    workers: EMPTY,
    maxTempC: EMPTY,
    lastShareAgeSec: EMPTY,
    ...over,
  };
}

const th = (v: string) => ({ value: { value: v, unit: 'TH/s' }, observedAtSec: nowSec - 10, forceStale: false });

describe('enlaceState', () => {
  it('nothing moves without readings', () => {
    expect(enlaceState(model(), undefined, NOW)).toEqual({ rigLive: false, poolLive: false, flowing: false });
  });

  it('stale machine telemetry does not spin the fans', () => {
    const s = enlaceState(model(), { hs: 4.7e12, observedAtSec: nowSec - 3600 }, NOW);
    expect(s.rigLive).toBe(false);
  });

  it('a failed poll freezes the rig even with a fresh last reading', () => {
    const s = enlaceState(model({ lastKnown: true }), { hs: 4.7e12, observedAtSec: nowSec - 5 }, NOW);
    expect(s.rigLive).toBe(false);
  });

  it('flows only when machines hash live and the pool sees the worker', () => {
    const machines = { hs: 4.7e12, observedAtSec: nowSec - 5 };
    expect(enlaceState(model({ verdict: 'Máquinas minerando · pool sem worker' }), machines, NOW)).toEqual({
      rigLive: true,
      poolLive: false,
      flowing: false,
    });
    expect(enlaceState(model({ verdict: 'Minerando' }), machines, NOW).flowing).toBe(true);
  });
});

describe('EnlaceFigure', () => {
  it('says "sem leitura" instead of inventing values and keeps the cable still', () => {
    const { container } = render(<EnlaceFigure status={model()} machines={undefined} nowMs={NOW} />);
    expect(screen.getByText('máquinas sem leitura → pool sem leitura')).toBeInTheDocument();
    expect(screen.getByText('enlace em espera')).toBeInTheDocument();
    const cable = container.querySelector('[data-part="cable"]');
    expect(cable?.hasAttribute('data-flow')).toBe(false);
    expect(container.querySelector('[data-part="lamp"] > .iso-solid')?.hasAttribute('data-lit')).toBe(false);
  });

  it('lights the lamp and runs the cable with both sides live', () => {
    const { container } = render(
      <EnlaceFigure
        status={model({ verdict: 'Minerando', machineHashrate: th('4,69'), hashrate: th('4,52') })}
        machines={{ hs: 4.69e12, observedAtSec: nowSec - 5 }}
        nowMs={NOW}
      />,
    );
    expect(screen.getByText('máquinas 4,69 TH/s → pool 4,52 TH/s')).toBeInTheDocument();
    expect(screen.getByText('shares fluindo')).toBeInTheDocument();
    expect(container.querySelector('[data-part="cable"]')?.hasAttribute('data-flow')).toBe(true);
    expect(container.querySelector('[data-part="lamp"] > .iso-solid')?.hasAttribute('data-lit')).toBe(true);
  });

  it('marks a pool reading it cannot confirm', () => {
    render(
      <EnlaceFigure
        status={model({ verdict: 'Dados desatualizados', hashrate: th('4,52') })}
        machines={undefined}
        nowMs={NOW}
      />,
    );
    expect(screen.getByText('máquinas sem leitura → pool 4,52 TH/s · sem confirmação')).toBeInTheDocument();
  });
});
