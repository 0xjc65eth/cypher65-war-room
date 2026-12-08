import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClockProvider, useNowMs } from './clock';

const T0 = 1_800_000_000_000;

describe('ClockProvider / useNowMs', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => vi.useRealTimers());

  it('only components that call useNowMs re-render on each 1 s tick', () => {
    let staticRenders = 0;
    let clockRenders = 0;
    function Static() {
      staticRenders += 1;
      return <p>fixo</p>;
    }
    function Age() {
      clockRenders += 1;
      const now = useNowMs();
      return <p data-testid="age">{Math.floor((now - T0) / 1000)}</p>;
    }
    render(
      <ClockProvider>
        <Static />
        <Age />
      </ClockProvider>,
    );
    const staticBefore = staticRenders;
    const clockBefore = clockRenders;
    expect(screen.getByTestId('age')).toHaveTextContent('0');
    for (let i = 0; i < 3; i++) act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByTestId('age')).toHaveTextContent('3');
    expect(staticRenders).toBe(staticBefore);
    expect(clockRenders).toBe(clockBefore + 3);
  });

  it('outside a provider useNowMs falls back to Date.now()', () => {
    function Age() {
      return <p data-testid="now">{useNowMs()}</p>;
    }
    render(<Age />);
    expect(screen.getByTestId('now')).toHaveTextContent(String(T0));
  });
});
