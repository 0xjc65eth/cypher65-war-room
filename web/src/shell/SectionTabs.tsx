import { useRef, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import type { Module } from '../nav/registry';

export const tabId = (moduleId: string, sectionId: string) => `tab-${moduleId}-${sectionId}`;
export const panelId = (moduleId: string, sectionId: string) => `panel-${moduleId}-${sectionId}`;

export function SectionTabs({ module, activeId }: { module: Module; activeId: string }) {
  const navigate = useNavigate();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const count = module.sections.length;

  const select = (index: number, focus: boolean) => {
    const target = module.sections[index];
    navigate(`/${module.id}/${target.id}`);
    if (focus) refs.current[index]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = (index + 1) % count;
    else if (event.key === 'ArrowLeft') next = (index - 1 + count) % count;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    if (next === null) return;
    event.preventDefault();
    select(next, true);
  };

  return (
    <div className="tabs" role="tablist" aria-label={`Seções de ${module.label}`}>
      {module.sections.map((section, index) => {
        const selected = section.id === activeId;
        return (
          <button
            key={section.id}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="tab"
            id={tabId(module.id, section.id)}
            aria-selected={selected}
            aria-controls={panelId(module.id, section.id)}
            tabIndex={selected ? 0 : -1}
            className="tabs__tab"
            onClick={() => select(index, false)}
            onKeyDown={(e) => onKeyDown(e, index)}
          >
            {section.label}
          </button>
        );
      })}
    </div>
  );
}
