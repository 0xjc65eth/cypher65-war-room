import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useHref, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { useSnapshot } from '../api/useSnapshot';
import { MODULES } from '../nav/registry';
import { searchCommands } from './CommandPalette';

vi.mock('../api/useSnapshot', () => ({ POLL_MS: 15000, useSnapshot: vi.fn() }));
vi.mock('../api/fleet', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api/fleet')>();
  const idle = { data: undefined, isError: false, error: null, dataUpdatedAt: 0 };
  return { ...real, useFleetHealth: vi.fn(() => idle), useActiveAlerts: vi.fn(() => idle) };
});
vi.mock('../alerts/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../alerts/api')>();
  const idle = { data: undefined, isError: false, error: null, dataUpdatedAt: 0 };
  return { ...real, useAlertList: vi.fn(() => idle) };
});

describe('searchCommands', () => {
  it('finds modules ignoring case', () => {
    for (const q of ['alert', 'ALERT']) {
      const r = searchCommands(q);
      expect(r.some((x) => x.moduleId === 'alertas')).toBe(true);
    }
  });

  it('ignores accents in both directions', () => {
    expect(searchCommands('analise').some((x) => x.label.includes('Análise'))).toBe(true);
    expect(searchCommands('Análise').length).toBe(searchCommands('analise').length);
  });

  it('finds a section by label', () => {
    const r = searchCommands('thermal');
    expect(r.some((x) => x.label.includes('Thermal Timeline'))).toBe(true);
  });

  it('returns every section in registry order for an empty query', () => {
    const all = MODULES.flatMap((m) => m.sections.map((s) => `${m.id}/${s.id}`));
    expect(searchCommands('').map((x) => `${x.moduleId}/${x.sectionId}`)).toEqual(all);
    expect(searchCommands('   ').length).toBe(all.length);
  });

  it('a module-label match returns all of its sections', () => {
    const mod = MODULES.find((m) => m.id === 'alertas')!;
    const r = searchCommands('alertas').filter((x) => x.moduleId === 'alertas');
    expect(r.length).toBe(mod.sections.length);
  });

  it('keeps same-id sections of different modules apart and labels the module', () => {
    const r = searchCommands('eventos');
    const keys = r.map((x) => `${x.moduleId}/${x.sectionId}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(r.every((x) => x.label.includes('›'))).toBe(true);
  });

  it('returns nothing for a nonsense query', () => {
    expect(searchCommands('zzzxqj')).toEqual([]);
  });
});

function Loc() {
  const l = useLocation();
  const href = useHref(l.pathname); // inclui o basename /v3
  return <output data-testid="loc">{href}</output>;
}

function setup(path = '/v3/painel/console') {
  return render(
    <MemoryRouter basename="/v3" initialEntries={[path]}>
      <AppRoutes />
      <Loc />
    </MemoryRouter>,
  );
}

describe('CommandPalette in the shell', () => {
  beforeEach(() => {
    vi.mocked(useSnapshot).mockReturnValue({ data: undefined, lastOkAtMs: null } as never);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(useSnapshot).mockReset();
  });

  it.each([
    ['ctrlKey', { ctrlKey: true }],
    ['metaKey', { metaKey: true }],
  ])('opens with %s+K', (_n, mod) => {
    setup();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'k', ...mod });
    const dlg = screen.getByRole('dialog');
    expect(dlg).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('combobox')).toHaveFocus();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('opens from the topbar button', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /Buscar seção/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('Esc closes and returns focus to the ⌘K button', () => {
    setup();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /Buscar seção/ })).toHaveFocus();
  });

  it('clicking the backdrop closes', () => {
    setup();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    fireEvent.mouseDown(screen.getByTestId('cmd-backdrop'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /Buscar seção/ })).toHaveFocus();
  });

  it('arrows move the active option via aria-activedescendant', () => {
    setup();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    const input = screen.getByRole('combobox');
    const opts = screen.getAllByRole('option');
    expect(input.getAttribute('aria-activedescendant')).toBe(opts[0].id);
    expect(opts[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).toBe(opts[1].id);
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input.getAttribute('aria-activedescendant')).toBe(opts[0].id);
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input.getAttribute('aria-activedescendant')).toBe(opts[opts.length - 1].id);
  });

  it('Enter navigates to /v3/<modulo>/<secao> and closes', () => {
    setup();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'thermal' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByTestId('loc')).toHaveTextContent('/v3/equipamentos/thermal-timeline');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('clicking an option navigates', () => {
    setup();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'thermal' } });
    fireEvent.click(screen.getAllByRole('option')[0]);
    expect(screen.getByTestId('loc')).toHaveTextContent('/v3/equipamentos/thermal-timeline');
  });

  it('shows a text empty state when nothing matches and Enter does nothing', () => {
    setup();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'zzzxqj' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText(/Nenhuma seção encontrada/)).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByTestId('loc')).toHaveTextContent('/v3/painel/console');
  });

  it('does not open when focus is in an input or textarea elsewhere', () => {
    setup();
    for (const tag of ['input', 'textarea']) {
      const el = document.createElement(tag);
      document.body.appendChild(el);
      el.focus();
      fireEvent.keyDown(el, { key: 'k', ctrlKey: true });
      expect(screen.queryByRole('dialog')).toBeNull();
      el.remove();
    }
  });

  it('keeps query and active option across the 1 s clock re-renders', () => {
    vi.useFakeTimers();
    setup();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    const input = screen.getByRole('combobox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'eventos' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const active = input.getAttribute('aria-activedescendant');
    act(() => {
      vi.advanceTimersByTime(3500);
    });
    expect((screen.getByRole('combobox') as HTMLInputElement).value).toBe('eventos');
    expect(screen.getByRole('combobox').getAttribute('aria-activedescendant')).toBe(active);
  });

  it('resets the query when reopened', () => {
    setup();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'alert' } });
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    expect((screen.getByRole('combobox') as HTMLInputElement).value).toBe('');
  });

  it('Esc still closes and restores focus when an element other than the input has the event', () => {
    setup();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    (screen.getByRole('combobox') as HTMLInputElement).blur();
    fireEvent.keyDown(screen.getAllByRole('option')[2], { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /Buscar seção/ })).toHaveFocus();
  });

  it('Tab from outside the input is prevented and focus returns to the input', () => {
    setup();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    const input = screen.getByRole('combobox');
    input.blur();
    const notPrevented = fireEvent.keyDown(screen.getAllByRole('option')[0], { key: 'Tab' });
    expect(notPrevented).toBe(false);
    expect(input).toHaveFocus();
  });

  it('mousedown inside the dialog keeps focus in the input, except on the input itself', () => {
    setup();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    const input = screen.getByRole('combobox');
    expect(fireEvent.mouseDown(screen.getByText(/Esc fechar/))).toBe(false);
    expect(fireEvent.mouseDown(screen.getAllByRole('option')[0])).toBe(false);
    expect(fireEvent.mouseDown(input)).toBe(true);
    expect(input).toHaveFocus();
  });
});
