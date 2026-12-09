import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALERTS_LIMIT } from './api';
import { AlertsView } from './AlertsView';

const now = Date.now();
const nowSec = Math.floor(now / 1000);

type Route = { status: number; body?: unknown } | 'network';
let routes: Record<string, Route>;
let calls: string[];

const ok = (body: unknown): Route => ({ status: 200, body });

beforeEach(() => {
  calls = [];
  routes = {};
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      // history primeiro: '/api/alerts' é prefixo de '/api/alerts/history'.
      const key = ['/api/alerts/history', '/api/alerts'].find((k) => url.startsWith(k));
      const r = key ? routes[key] : undefined;
      if (r === 'network') throw new TypeError('Failed to fetch');
      if (!r) return new Response('x', { status: 404 });
      return new Response(JSON.stringify(r.body ?? {}), {
        status: r.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  const utils = render(
    <QueryClientProvider client={client}>
      <AlertsView nowMs={now} />
    </QueryClientProvider>,
  );
  return { client, ...utils };
}

const alerts = [
  { id: 1, ts: nowSec - 60, severity: 'CRIT', category: 'thermal', message: 'casa-2: ASIC 80.1 °C acima de 75 °C', device_id: 'casa-2' },
  { id: 2, ts: nowSec - 7200, severity: 'WARN', message: 'casa-1: hashrate 30% abaixo da média', device_id: 'casa-1' },
  { id: 3, ts: null, severity: 'INFO', message: '', device_id: null },
];

describe('AlertsView', () => {
  it('shows a loading state before the first response', () => {
    routes['/api/alerts'] = ok({ alerts: [] });
    renderView();
    expect(screen.getByText(/Carregando alertas ativos/)).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status', { name: 'Estado do feed de alertas' })).toHaveTextContent('CARREGANDO');
  });

  it('lists active alerts newest first with written severity, UTC time, age and device', async () => {
    routes['/api/alerts'] = ok({ alerts });
    renderView();
    const list = await screen.findByRole('list', { name: 'Alertas ativos' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('CRÍTICO');
    expect(items[0]).toHaveTextContent('casa-2: ASIC 80.1 °C acima de 75 °C');
    expect(items[0]).toHaveTextContent('há 1 min');
    expect(items[0]).toHaveTextContent(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/);
    expect(items[1]).toHaveTextContent('ATENÇÃO');
    expect(items[1]).toHaveTextContent('há 2 h');
    // Missing values are a dash and a written reason, never 0 or epoch.
    expect(items[2]).toHaveTextContent('sem horário');
    expect(items[2]).toHaveTextContent('idade desconhecida');
    expect(items[2]).toHaveTextContent('sem valor');
    expect(items[2]).toHaveTextContent('sem mensagem');
    expect(items[2]).not.toHaveTextContent('1970');
    expect(screen.getByRole('status', { name: 'Estado do feed de alertas' })).toHaveTextContent('FEED ATIVO');
    expect(calls[0]).toBe(`/api/alerts?limit=${ALERTS_LIMIT}`);
  });

  it('filters by severity and device, and offers to clear when nothing matches', async () => {
    routes['/api/alerts'] = ok({ alerts });
    renderView();
    await screen.findByRole('list', { name: 'Alertas ativos' });
    fireEvent.change(screen.getByLabelText('Severidade'), { target: { value: 'crit' } });
    let items = within(screen.getByRole('list', { name: 'Alertas ativos' })).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent('casa-2');
    fireEvent.change(screen.getByLabelText('Dispositivo'), { target: { value: 'casa-1' } });
    expect(screen.getByText('Nenhum alerta corresponde aos filtros.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    items = within(screen.getByRole('list', { name: 'Alertas ativos' })).getAllByRole('listitem');
    expect(items).toHaveLength(3);
  });

  it('shows an empty state when the account has no active alerts', async () => {
    routes['/api/alerts'] = ok({ alerts: [] });
    renderView();
    expect(await screen.findByText('Nenhum alerta ativo nesta conta.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('switches to history without inventing a message', async () => {
    routes['/api/alerts'] = ok({ alerts });
    routes['/api/alerts/history'] = ok({
      history: [{ id: 9, ts: nowSec - 30, alert_type: 'temp_high', device_id: 'casa-2', severity: 'CRIT', action_taken: 'notified', tenant_id: 'secret-tenant' }],
    });
    renderView();
    await screen.findByRole('list', { name: 'Alertas ativos' });
    fireEvent.click(screen.getByRole('radio', { name: 'Histórico' }));
    const list = await screen.findByRole('list', { name: 'Histórico de alertas' });
    const item = within(list).getByRole('listitem');
    expect(item).toHaveTextContent('temp_high');
    expect(item).toHaveTextContent('notified');
    expect(item).not.toHaveTextContent('secret-tenant');
    expect(calls).toContain(`/api/alerts/history?limit=${ALERTS_LIMIT}`);
  });

  it('says the session expired on 401 and shows no list', async () => {
    routes['/api/alerts'] = { status: 401, body: { error: 'unauthorized' } };
    renderView();
    expect(await screen.findByRole('alert')).toHaveTextContent('Sessão expirada ou ausente');
    expect(screen.getByRole('status', { name: 'Estado do feed de alertas' })).toHaveTextContent('SEM AUTORIZAÇÃO');
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    // 401 is not retried.
    expect(calls).toHaveLength(1);
  });

  it('treats 403 as an expired session too', async () => {
    routes['/api/alerts'] = { status: 403 };
    renderView();
    expect(await screen.findByRole('alert')).toHaveTextContent('Sessão expirada ou ausente');
  });

  it('reports a failed first query without inventing rows', async () => {
    routes['/api/alerts'] = 'network';
    renderView();
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível consultar /api/alerts');
    expect(screen.getByRole('status', { name: 'Estado do feed de alertas' })).toHaveTextContent('FALHA NA CONSULTA');
  });

  it('keeps the last rows labeled "última leitura" when a later poll fails', async () => {
    routes['/api/alerts'] = ok({ alerts });
    const { client } = renderView();
    await screen.findByRole('list', { name: 'Alertas ativos' });
    routes['/api/alerts'] = 'network';
    await act(async () => {
      await client.refetchQueries({ queryKey: ['alerts', 'list'] });
    });
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Estado do feed de alertas' })).toHaveTextContent('SEM CONEXÃO'),
    );
    expect(screen.getByRole('status', { name: 'Estado do feed de alertas' })).toHaveTextContent('última leitura');
    const items = within(screen.getByRole('list', { name: 'Alertas ativos' })).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('última leitura');
  });

  it('warns when the API limit is reached (no pagination)', async () => {
    routes['/api/alerts'] = ok({
      alerts: Array.from({ length: ALERTS_LIMIT }, (_, i) => ({ id: i + 1, ts: nowSec - i, severity: 'INFO', message: `m${i}`, device_id: 'casa-1' })),
    });
    renderView();
    expect(await screen.findByText(new RegExp(`Mostrando os ${ALERTS_LIMIT} mais recentes`))).toBeInTheDocument();
  });

  it('exposes labeled, keyboard-reachable filters and states read-only', async () => {
    routes['/api/alerts'] = ok({ alerts });
    renderView();
    const group = screen.getByRole('group', { name: 'Filtros de alertas' });
    expect(within(group).getByRole('radio', { name: 'Ativos' })).toBeChecked();
    expect(within(group).getByRole('combobox', { name: 'Severidade' })).toBeInTheDocument();
    expect(within(group).getByRole('combobox', { name: 'Dispositivo' })).toBeInTheDocument();
    expect(screen.getByText('somente leitura')).toBeInTheDocument();
    await screen.findByRole('list', { name: 'Alertas ativos' });
    // No mutation buttons: this view never acknowledges or commands anything.
    expect(screen.queryByRole('button', { name: /reconhecer|acknowledge/i })).not.toBeInTheDocument();
  });
});
