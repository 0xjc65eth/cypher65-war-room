// Ranking da pool: top 30 do snapshot (leaderboard_table_top_30) e, sob
// pedido, páginas seguintes de GET /api/leaderboard?offset=&limit=50
// (routes/dashboard_routes.py api_leaderboard, @_operator_only: 403 para
// tenants nomeados). Mesmo fluxo de loadMoreLeaderboard em
// static/src/41-automations.js, só que somente leitura e sem fetch cru.
import { useInfiniteQuery } from '@tanstack/react-query';
import { apiGet } from '../../api/client';
import { Frame, Scoped } from './Frame';
import { buildRanking, rankRows, type RankRow } from './models2';
import { isAuthFailure, num } from './snapshot';

export const PAGE = 50;

interface LeaderboardPage {
  entries?: unknown[];
  offset?: number;
  total?: number;
  has_more?: boolean;
}

const retry = (count: number, error: unknown) => !isAuthFailure(error) && count < 1;

function useMore(start: number, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['analise', 'leaderboard', start],
    queryFn: ({ pageParam, signal }) => apiGet<LeaderboardPage>(`/api/leaderboard?offset=${pageParam}&limit=${PAGE}`, { signal }),
    initialPageParam: start,
    getNextPageParam: (last, _all, param) => (last.has_more ? param + (Array.isArray(last.entries) ? last.entries.length : 0) : undefined),
    enabled,
    retry,
    staleTime: Infinity,
  });
}

function Table({ rows, total }: { rows: RankRow[]; total: number }) {
  return (
    <div className="analise__table-wrap">
      <table className="wtable analise__rank">
        <caption className="wtable__caption">
          Ranking da pool · <span className="wtable__count">{rows.length}</span>
          {total > rows.length ? ` de ${total}` : ''} mineradores
        </caption>
        <thead>
          <tr>
            <th scope="col" className="wtable__num">#</th>
            <th scope="col">Endereço</th>
            <th scope="col">Rank dif.</th>
            <th scope="col">Fidelidade</th>
            <th scope="col">Pontos</th>
            <th scope="col" className="wtable__num">Blocos</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.pos}-${r.fullAddress}`}>
              <td className="wtable__num">{r.pos}</td>
              <th scope="row" className="wtable__name analise__addr" title={r.fullAddress || undefined}>
                {r.address}
              </th>
              <td>{r.diffRank ?? '—'}</td>
              <td>{r.loyalty ?? '—'}</td>
              <td>{r.score ?? '—'}</td>
              <td className="wtable__num">{r.blocks ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RankingBody({ base, total }: { base: RankRow[]; total: number }) {
  const more = useMore(base.length, false);
  const pages = more.data?.pages ?? [];
  const extra = rankRows(
    pages.flatMap((p) => (Array.isArray(p.entries) ? p.entries : [])),
    base.length + 1,
  );
  const rows = [...base, ...extra];
  const lastTotal = num(pages[pages.length - 1]?.total, 0);
  const shownTotal = Math.max(total, lastTotal ?? 0, rows.length);
  const hasMore = pages.length ? Boolean(more.hasNextPage) : rows.length < shownTotal;
  const auth = more.error != null && isAuthFailure(more.error);
  const load = () => {
    if (!pages.length) void more.refetch();
    else void more.fetchNextPage();
  };
  return (
    <>
      <Table rows={rows} total={shownTotal} />
      {more.error ? (
        <p className="painel__empty" role="alert">
          {auth
            ? 'SEM AUTORIZAÇÃO para as próximas páginas · o ranking completo é dado do operador. '
            : 'Não foi possível carregar mais linhas do ranking. '}
          {auth ? (
            <a className="painel__link" href="/">
              Entrar no painel
            </a>
          ) : null}
        </p>
      ) : null}
      {hasMore && !auth ? (
        <button type="button" className="analise__more" onClick={load} disabled={more.isFetching} aria-busy={more.isFetching}>
          {more.isFetching ? 'Carregando…' : more.error ? 'Tentar carregar mais de novo' : `Carregar mais ${PAGE}`}
        </button>
      ) : null}
    </>
  );
}

export function Ranking() {
  return (
    <Frame section="ranking" title="Ranking da pool">
      {(ctx) => {
        const m = buildRanking(ctx.snap);
        if (m.scoped) return <Scoped section="ranking" what="O ranking da pool" />;
        if (m.rows == null || m.rows.length === 0)
          return (
            <p className="painel__empty" role="status">
              {m.rows == null ? 'Ranking ausente no snapshot.' : 'Ranking vazio: a pool ainda não publicou o leaderboard.'}
            </p>
          );
        return <RankingBody base={m.rows} total={m.total ?? m.rows.length} />;
      }}
    </Frame>
  );
}
