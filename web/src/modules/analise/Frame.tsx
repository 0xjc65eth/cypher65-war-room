// Moldura comum das seções do módulo Análise: título real (h2), idade do
// snapshot, estados de carga / sem autorização / erro / escopo do tenant e o
// link para o painel atual. Dado anterior continua na tela se um refetch falhar.
import type { ReactNode } from 'react';
import type { Snapshot } from '../../api/types';
import { useSnapshot } from '../../api/useSnapshot';
import { legacyHref, MODULES } from '../../nav/registry';
import { useNowMs } from '../../shell/clock';
import { formatAge, freshness } from '../../telemetry/freshness';
import { Reading } from '../../ui/Reading';
import { snapStatus, type Item } from './snapshot';
// Painel.css (painel__*) já está no bundle de entrada (PainelConsole).
import './Analise.css';

const ANALISE = MODULES.find((m) => m.id === 'analise');

export function legacyOf(sectionId: string): string {
  const s = ANALISE?.sections.find((x) => x.id === sectionId);
  return s ? legacyHref(s) : '/';
}

export interface FrameCtx {
  snap: Snapshot;
  nowMs: number;
  nowSec: number;
  /** O último poll falhou: os valores são a última leitura recebida. */
  lastKnown: boolean;
}

export function LegacyLink({ section, text = 'Abrir no painel atual' }: { section: string; text?: string }) {
  return (
    <a className="painel__link" href={legacyOf(section)}>
      {text}
    </a>
  );
}

export function Scoped({ section, what }: { section: string; what: string }) {
  return (
    <p className="painel__empty" role="status">
      {what} é dado da conta do operador e não vem no snapshot desta conta. <LegacyLink section={section} text="Ver no painel atual" />
    </p>
  );
}

export function Readings({ items, ctx, label }: { items: Item[]; ctx: FrameCtx; label?: string }) {
  return (
    <div className="painel__readings" role="group" aria-label={label}>
      {items.map((i) => (
        <Reading
          key={i.key}
          label={i.label}
          value={i.value}
          unit={i.unit}
          note={i.note}
          observedAtSec={ctx.snap.ts}
          nowMs={ctx.nowMs}
          forceStale={i.forceStale}
          lastKnown={ctx.lastKnown}
        />
      ))}
    </div>
  );
}

interface FrameProps {
  section: string;
  title: string;
  badge?: (ctx: FrameCtx) => ReactNode;
  children: (ctx: FrameCtx) => ReactNode;
}

/** Uma seção do snapshot. Cada estado da fonte tem texto próprio. */
export function Frame({ section, title, badge, children }: FrameProps) {
  const nowMs = useNowMs();
  const { data, error } = useSnapshot();
  const status = snapStatus(data, error);
  const headingId = `analise-${section}`;
  const ctx: FrameCtx | null = data ? { snap: data, nowMs, nowSec: Math.floor(nowMs / 1000), lastKnown: error != null } : null;
  const fresh = data ? freshness(data.ts, nowMs) : null;
  return (
    <div className="painel analise" data-section={section}>
      <section className="painel__band" aria-labelledby={headingId} aria-busy={status === 'loading'}>
        <div className="analise__head">
          <h2 className="painel__heading" id={headingId}>
            {title}
          </h2>
          {ctx && badge ? badge(ctx) : null}
        </div>
        {fresh ? (
          <p className="analise__source" data-state={ctx?.lastKnown ? 'stale' : fresh.state}>
            fonte: /api/snapshot · {formatAge(fresh.ageSec)} ·{' '}
            {ctx?.lastKnown
              ? 'última leitura (o último poll falhou)'
              : fresh.state === 'live'
                ? 'ao vivo'
                : fresh.state === 'stale'
                  ? 'desatualizado'
                  : 'sem horário'}
          </p>
        ) : null}
        {status === 'loading' ? (
          <p className="painel__empty" role="status">
            Carregando o snapshot…
          </p>
        ) : status === 'auth' ? (
          <p className="painel__empty" role="status">
            SEM AUTORIZAÇÃO · entre no painel com sua conta.{' '}
            <a className="painel__link" href="/">
              Entrar no painel
            </a>
          </p>
        ) : status === 'error' ? (
          <p className="painel__empty" role="alert">
            Não foi possível ler o snapshot. Nenhum valor é mostrado até a próxima leitura (a cada 15 s).
          </p>
        ) : (
          children(ctx!)
        )}
        <p className="painel__legacy">
          Somente leitura. <LegacyLink section={section} />
        </p>
      </section>
    </div>
  );
}
