// Dados de teste apenas (Modelos, E2E v3). Formato copiado da rota Flask real:
// app.py api_chart_data (/api/chart-data, ramo das séries da sessão ao vivo
// `cum_p` e `share_dist`; share_statistics vem de
// services/block_probability_lab.py share_statistics). Este arquivo é o dono
// do caminho /api/chart-data: outros gráficos ganham ramos aqui. Gráfico
// desconhecido -> 404 {} e entra em state.unexpected (o teste falha).
const NOW_MS = () => Date.now();

export function cumP() {
  const end = NOW_MS();
  return {
    labels: [end - 120000, end - 60000, end - 30000],
    count: null,
    target_diff: null,
    target_bucket: null,
    share_statistics: null,
    datasets: [{ label: 'Cumulative P(Block) %', data: [0.0001, 0.0002, 0.0003], fill: true, tension: 0.3 }],
  };
}

export function shareDist() {
  return {
    labels: ['1.00M', '2.00M', '3.00M', '4.00M', '5.00M'],
    count: 12,
    target_diff: 120000000000000,
    target_bucket: 4,
    share_statistics: {
      session_share_count: 120,
      sample_count: 12,
      window_seconds: 3600,
      status: 'SOLVED',
      p50: 2500000,
      p75: 3500000,
      p90: 4200000,
      p95: 4600000,
      p99: 4900000,
      max: 5000000,
      share_diff_trend: 'STABLE',
      observed_window_seconds: 1800,
    },
    datasets: [{ label: 'Shares', data: [4, 3, 2, 2, 1], fill: true, tension: 0.3 }],
  };
}

export default {
  '/api/chart-data': ({ url, state }) => {
    const chart = url.searchParams.get('chart');
    if (chart === 'cum_p') return { status: 200, body: cumP() };
    if (chart === 'share_dist') return { status: 200, body: shareDist() };
    state.unexpected.push(url.href);
    return { status: 404, body: {} };
  },
};
