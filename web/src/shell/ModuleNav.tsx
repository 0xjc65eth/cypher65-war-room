import { NavLink } from 'react-router';
import { GROUP_LABELS, GROUP_ORDER, MODULES } from '../nav/registry';

export function ModuleNav() {
  return (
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
                  {m.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
