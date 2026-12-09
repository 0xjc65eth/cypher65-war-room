import { FLEET_POLL_MS } from '../api/fleet';
import { POLL_MS } from '../api/useSnapshot';

export interface StatusBarProps {
  connected: boolean;
  hasData: boolean;
  scopeLabel: string;
}

/** Rodapé fixo do protótipo D: de onde vêm os dados e a cada quanto tempo. */
export function StatusBar({ connected, hasData, scopeLabel }: StatusBarProps) {
  const state = !connected ? 'sem conexão' : hasData ? 'conectado' : 'conectando';
  const tone = !connected ? 'down' : hasData ? 'ok' : 'wait';
  return (
    <footer className="statusbar" aria-label="Fontes de dados">
      <span className={`statusbar__state statusbar__state--${tone}`}>{state}</span>
      <span>
        fonte <b>/api/snapshot</b> a cada <b>{POLL_MS / 1000} s</b>
      </span>
      <span>
        máquinas a cada <b>{FLEET_POLL_MS / 1000} s</b>
      </span>
      <span>{scopeLabel}</span>
      <span className="statusbar__right">v3 · somente leitura</span>
    </footer>
  );
}
