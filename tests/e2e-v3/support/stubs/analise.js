// Dados de teste apenas (E2E v3, módulo Análise). Formato copiado de
// routes/dashboard_routes.py api_leaderboard: { entries, offset, limit, count,
// total, has_more, stale_after_s }. As demais seções da Análise leem só
// /api/snapshot (fixture em support/net.js + net.mutate no spec).
// Endereços são rótulos falsos, nada parecido com uma carteira real.
const TOTAL = 35;

export default {
  '/api/leaderboard': ({ url }) => {
    const offset = Number(url.searchParams.get('offset') || 0);
    const limit = Number(url.searchParams.get('limit') || 30);
    const end = Math.min(TOTAL, offset + limit);
    const entries = [];
    for (let i = offset; i < end; i++) {
      entries.push({ address: `e2e-endereco-${i + 1}`, diff_rank: i + 1, loyalty_rank: i + 2, combined_score: 100 - i, total_blocks: 0, is_me: false });
    }
    return {
      status: 200,
      body: { entries, offset, limit, count: entries.length, total: TOTAL, has_more: end < TOTAL, stale_after_s: 60 },
    };
  },
};
