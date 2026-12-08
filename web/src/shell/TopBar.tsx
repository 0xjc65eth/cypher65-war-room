import type { Ref } from 'react';
import { formatAge, freshness, type FreshState } from '../telemetry/freshness';
import { GROUP_LABELS, type Module, type Section } from '../nav/registry';
import { useNowMs } from './clock';

export interface TopBarProps {
  module?: Module;
  section?: Section;
  snapshotTs?: number;
  hasData: boolean;
  connectionError: boolean;
  lastOkAtMs: number | null;
  /** Abre a barra de comando (Task 6). Sem handler o botão fica desabilitado. */
  onOpenCommand?: () => void;
  commandButtonRef?: Ref<HTMLButtonElement>;
}

const FRESH_TEXT: Record<FreshState, string> = {
  live: 'ao vivo',
  stale: 'desatualizado',
  unknown: 'sem horário',
};

/** Relógio UTC: assina o tick de 1 s sozinho. */
function UtcClock() {
  const nowMs = useNowMs();
  return (
    <span className="topbar__clock">
      <span className="topbar__k">UTC</span> {new Date(nowMs).toISOString().slice(11, 19)}
    </span>
  );
}

/** Único trecho da barra que mostra idade: só ele assina o relógio de 1 s. */
function Connection({ snapshotTs, hasData, connectionError, lastOkAtMs }: TopBarProps) {
  const nowMs = useNowMs();
  if (connectionError) {
    const okAge = lastOkAtMs == null ? null : Math.max(0, Math.floor((nowMs - lastOkAtMs) / 1000));
    return (
      <div className="conn conn--down">
        <span className="conn__state">sem conexão</span>
        <span className="conn__meta">
          {okAge == null ? 'nenhuma resposta recebida' : `última resposta ${formatAge(okAge)}`}
        </span>
      </div>
    );
  }
  if (!hasData) {
    return (
      <div className="conn conn--unknown">
        <span className="conn__state">conectando</span>
        <span className="conn__meta">aguardando snapshot</span>
      </div>
    );
  }
  const { state, ageSec } = freshness(snapshotTs, nowMs);
  return (
    <div className={`conn conn--${state}`}>
      {/* key no ts: o anel pulsa uma vez a cada snapshot novo, em vez de girar sem parar. */}
      {state === 'live' ? <span className="conn__dot" key={String(snapshotTs)} aria-hidden="true" /> : null}
      <span className="conn__state">{FRESH_TEXT[state]}</span>
      <span className="conn__meta">snapshot {formatAge(ageSec)}</span>
    </div>
  );
}

export function TopBar(props: TopBarProps) {
  const { module, section, onOpenCommand, commandButtonRef } = props;
  return (
    <header className="topbar">
      <nav className="topbar__crumbs" aria-label="Localização">
        {module ? (
          <ol>
            <li>{GROUP_LABELS[module.group]}</li>
            <li>{module.label}</li>
            {section && section.label !== module.label ? <li aria-current="location">{section.label}</li> : null}
          </ol>
        ) : null}
      </nav>
      <div className="topbar__tools">
        <button
          ref={commandButtonRef}
          type="button"
          className="topbar__cmd"
          onClick={onOpenCommand}
          disabled={!onOpenCommand}
          aria-keyshortcuts="Control+K Meta+K"
        >
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-4-4" />
          </svg>
          Buscar seção <kbd>⌘K</kbd>
        </button>
        <UtcClock />
        <Connection {...props} />
      </div>
    </header>
  );
}
