import type { ReactNode } from 'react';
import { useSnapshot } from '../../api/useSnapshot';
import { findSection, legacyHref } from '../../nav/registry';
import { useNowMs } from '../../shell/clock';
import { formatAge, freshness } from '../../telemetry/freshness';
import { assumptionsOf, snapshotGate, type Card, type Gate } from './model';
import './Modelos.css';

export function legacyLink(sectionId: string): string {
  const found = findSection('modelos', sectionId);
  return found ? legacyHref(found.section) : '/';
}

export function GateNotice({ gate }: { gate: Gate }) {
  return (
    <div className="modelos__gate" data-gate={gate.kind} role="status">
      <p className="painel__empty">{gate.text}</p>
      {gate.kind === 'auth' ? (
        <a className="painel__link" href="/">
          entrar no painel
        </a>
      ) : null}
    </div>
  );
}

/** Idade da fonte. Falha no último poll com dado na tela = "última leitura", nunca "ao vivo". */
export function SourceAge({ source, observedAtSec, failed, staleAfterSec }: { source: string; observedAtSec: number | null | undefined; failed: boolean; staleAfterSec?: number }) {
  const nowMs = useNowMs();
  const f = freshness(observedAtSec, nowMs, staleAfterSec);
  const state = failed ? 'última leitura' : f.state === 'live' ? 'ao vivo' : f.state === 'stale' ? 'desatualizado' : 'sem horário';
  return (
    <p className="modelos__source" data-state={failed ? 'stale' : f.state}>
      Fonte: {source} · {formatAge(f.ageSec)} · <span className="modelos__state">{state}</span>
    </p>
  );
}

export function Cards({ cards, label }: { cards: Card[]; label?: string }) {
  return (
    <div className="modelos__grid" aria-label={label}>
      {cards.map((c) => (
        <div key={c.key} className="modelos__card" data-key={c.key}>
          <div className="modelos__label">{c.label}</div>
          <div className="modelos__value">{c.value ?? '—'}</div>
          <div className="modelos__detail">{c.detail}</div>
        </div>
      ))}
    </div>
  );
}

/** Aviso fixo de toda seção de probabilidade (texto do legado, com as premissas). */
export function Assumptions() {
  const { data } = useSnapshot();
  const a = assumptionsOf(data);
  return (
    <div className="modelos__note" role="note">
      <strong>Modelo estatístico, não prazo, progresso ou garantia.</strong> Premissas: {a.list.join(', ')}. Hashrate
      usado: {a.hashrate ?? '— (sem hashrate do worker)'} · dificuldade: {a.difficulty ?? '— (ausente)'} · janela:{' '}
      {a.window}. Trabalho passado, inclusive o melhor share, não aumenta a chance do próximo hash. Os resultados
      variam com as condições da rede.
    </div>
  );
}

/**
 * Esqueleto comum das seções que vivem do snapshot: título, estado de
 * escopo/carregamento/erro, idade da fonte e premissas.
 */
export function SnapshotSection({
  id,
  title,
  badge,
  snapshotKey,
  children,
}: {
  id: string;
  title: string;
  badge?: (snap: NonNullable<ReturnType<typeof useSnapshot>['data']>) => ReactNode;
  snapshotKey: string;
  children: (snap: NonNullable<ReturnType<typeof useSnapshot>['data']>) => ReactNode;
}) {
  const snap = useSnapshot();
  const gate: Gate = snapshotGate(snap.data, snap.error, snapshotKey);
  return (
    <div className="painel modelos">
      <section className="painel__band" aria-labelledby={`${id}-titulo`}>
        <div className="modelos__head">
          <h2 className="painel__heading" id={`${id}-titulo`}>
            {title}
          </h2>
          {gate.kind === 'ok' && snap.data && badge ? badge(snap.data) : null}
        </div>
        {gate.kind === 'ok' && snap.data ? (
          <>
            {children(snap.data)}
            <SourceAge source="snapshot do servidor" observedAtSec={snap.data.ts} failed={snap.error != null} />
          </>
        ) : (
          <GateNotice gate={gate} />
        )}
        <Assumptions />
      </section>
    </div>
  );
}
