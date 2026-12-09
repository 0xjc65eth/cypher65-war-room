import type { ReactNode } from 'react';
import { freshness, formatAge } from '../../telemetry/freshness';
import type { SourceState } from './common';

/** Texto de cada estado da fonte (nunca tela vazia). */
export function SourceNote({ state, what, children }: { state: SourceState; what: string; children?: ReactNode }) {
  if (state === 'ready') return <>{children}</>;
  if (state === 'auth')
    return (
      <p className="painel__empty ev-state" data-state="auth" role="status">
        SEM AUTORIZAÇÃO · {what} exige login.{' '}
        <a className="painel__link" href="/">
          Entre no painel com sua conta
        </a>
        .
      </p>
    );
  if (state === 'error')
    return (
      <p className="painel__empty ev-state" data-state="error" role="status">
        Não foi possível ler {what}. Nova tentativa automática no próximo ciclo.
      </p>
    );
  return (
    <p className="painel__note ev-state" data-state="loading" role="status">
      Carregando {what}…
    </p>
  );
}

/** Idade do snapshot: "ao vivo · há 5 s" ou "desatualizado · há 15 min". */
export function SnapshotAge({ ts, nowMs, failed }: { ts: number | undefined; nowMs: number; failed: boolean }) {
  const f = freshness(ts ?? null, nowMs);
  const label = f.state === 'live' && !failed ? 'ao vivo' : f.state === 'unknown' ? 'idade desconhecida' : 'desatualizado';
  return (
    <span className="ev-age" data-state={failed && f.state === 'live' ? 'stale' : f.state}>
      {label}
      {f.ageSec != null ? ` · snapshot ${formatAge(f.ageSec)}` : ''}
      {failed ? ' · última leitura falhou' : ''}
    </span>
  );
}

export function LegacyLink({ anchor, children = 'Fazer isso no painel atual' }: { anchor: string; children?: ReactNode }) {
  return (
    <a className="painel__link ev-legacy" href={`/#${anchor}`}>
      {children}
    </a>
  );
}

/** Texto para chave ausente do snapshot. */
export function absenceText(absence: 'operator' | 'missing' | null, what: string): string {
  return absence === 'operator'
    ? `${what}: dado do operador do servidor, fora do snapshot desta conta.`
    : `${what}: ausente no snapshot do servidor.`;
}
