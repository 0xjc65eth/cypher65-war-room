import { Link, NavLink } from 'react-router';
import { GROUP_LABELS, GROUP_ORDER, MODULES } from '../nav/registry';
import { ModuleIcon } from './icons';

export function ModuleNav({ scopeLabel }: { scopeLabel?: string }) {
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
