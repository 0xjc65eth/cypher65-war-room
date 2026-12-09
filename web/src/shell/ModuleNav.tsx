import { Link, NavLink } from 'react-router';
import { GROUP_LABELS, GROUP_ORDER, MODULES } from '../nav/registry';
import { ModuleIcon } from './icons';

export interface NavBadge {
  count: number;
  /** Texto visível quando difere da contagem (ex.: "200+" no teto da consulta). */
  display?: string;
  /** Texto lido pelo leitor de tela, ex.: "3 alertas ativos". */
  label: string;
  tone: 'warn' | 'down';
}

export function ModuleNav({ scopeLabel, badges = {} }: { scopeLabel?: string; badges?: Record<string, NavBadge> }) {
  return (
    <aside className="side">
      <Link className="side__brand" to="/painel">
        <span className="side__mark" aria-hidden="true">₿</span>
        <span>
          <b>CYPHER65</b>
          <small>WAR ROOM · v3</small>
        </span>
      </Link>
      <nav className="modnav" aria-label="Módulos">
        {GROUP_ORDER.map((group) => (
          <div className="modnav__group" key={group}>
            <h2 className="modnav__title" id={`modnav-${group}`}>
              {GROUP_LABELS[group]}
            </h2>
            <ul aria-labelledby={`modnav-${group}`}>
              {MODULES.filter((m) => m.group === group).map((m) => (
                <li key={m.id}>
                  <NavLink className="modnav__link" to={`/${m.id}`}>
                    <ModuleIcon id={m.id} />
                    {m.label}
                    {badges[m.id] && badges[m.id].count > 0 ? (
                      <span className={`modnav__badge modnav__badge--${badges[m.id].tone}`}>
                        <span aria-hidden="true">{badges[m.id].display ?? badges[m.id].count}</span>
                        <span className="sr-only">{badges[m.id].label}</span>
                      </span>
                    ) : null}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="side__foot">
        somente leitura
        <br />
        {scopeLabel ?? 'conta: —'}
      </div>
    </aside>
  );
}
