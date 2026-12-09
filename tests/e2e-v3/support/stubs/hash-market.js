// Dados de teste apenas (Hash Market, E2E v3). Formato copiado da rota Flask
// real: app.py api_market_trend (/api/market/trend → {success, providers:
// {provider: [{ts, price_btc_per_th_day, price_btc_per_ph_day, score}]},
// updated_at}). market_data/profitability vêm do snapshot (net.mutate no spec).
export function trendBody() {
  const now = Math.floor(Date.now() / 1000);
  const pts = (base) =>
    [3, 2, 1, 0].map((h, i) => ({
      ts: now - h * 3600,
      price_btc_per_th_day: base + i * 1e-8,
      price_btc_per_ph_day: (base + i * 1e-8) * 1000,
      score: null,
    }));
  return { success: true, providers: { braiins: pts(4.5e-7), nicehash: pts(5.2e-7) }, updated_at: now };
}

export default {
  '/api/market/trend': () => ({ status: 200, body: trendBody() }),
};
