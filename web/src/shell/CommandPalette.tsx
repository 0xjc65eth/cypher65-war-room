import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { MODULES } from '../nav/registry';

export interface CommandResult {
  moduleId: string;
  sectionId: string;
  label: string;
}

/** Minúsculas e sem acentos (NFD + remoção de marcas combinantes). */
function norm(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * Uma entrada por seção, na ordem do registro. Consulta que casa com o rótulo do módulo
 * devolve todas as seções dele; caso contrário casa pelo rótulo da seção.
 */
export function searchCommands(q: string): CommandResult[] {
  const query = norm(q).trim();
  const out: CommandResult[] = [];
  for (const m of MODULES) {
    const moduleHit = query === '' || norm(m.label).includes(query);
    for (const s of m.sections) {
      if (moduleHit || norm(s.label).includes(query)) {
        out.push({ moduleId: m.id, sectionId: s.id, label: `${m.label} › ${s.label}` });
      }
    }
  }
  return out;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose(): void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  if (!open) return null;
  return <PaletteDialog onClose={onClose} />;
}

function PaletteDialog({ onClose }: { onClose(): void }) {
  const navigate = useNavigate();
  const uid = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const results = useMemo(() => searchCommands(query), [query]);
  const optionId = (i: number) => `${uid}-opt-${i}`;
  const activeIndex = Math.min(active, Math.max(results.length - 1, 0));
  const activeId = results.length > 0 ? optionId(activeIndex) : undefined;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);

  function go(r: CommandResult | undefined) {
    if (!r) return;
    navigate(`/${r.moduleId}/${r.sectionId}`);
    onClose();
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const n = results.length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (n) setActive((activeIndex + 1) % n);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (n) setActive((activeIndex - 1 + n) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(results[activeIndex]);
    }
  }

  // Esc e Tab valem para qualquer elemento dentro do diálogo, não só o campo.
  function onDialogKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Tab') {
      e.preventDefault(); // foco preso no campo: a lista é navegada por setas
      inputRef.current?.focus();
    }
  }

  return (
    <div
      className="cmd__backdrop"
      data-testid="cmd-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="cmd"
        role="dialog"
        aria-modal="true"
        aria-label="Buscar seção"
        onKeyDown={onDialogKeyDown}
        onMouseDown={(e) => {
          // Mantém o foco no campo ao clicar em opção, dica ou margem.
          if (e.target !== inputRef.current) e.preventDefault();
        }}
      >
        <input
          ref={inputRef}
          className="cmd__input"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={`${uid}-list`}
          aria-activedescendant={activeId}
          aria-autocomplete="list"
          aria-label="Buscar módulo ou seção"
          placeholder="Buscar módulo ou seção"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        <ul className="cmd__list" id={`${uid}-list`} role="listbox" aria-label="Resultados">
          {results.map((r, i) => (
            <li
              key={`${r.moduleId}/${r.sectionId}`}
              id={optionId(i)}
              role="option"
              aria-selected={i === activeIndex}
              className={`cmd__opt${i === activeIndex ? ' cmd__opt--active' : ''}`}
              onMouseMove={() => setActive(i)}
              onClick={() => go(r)}
            >
              {r.label}
            </li>
          ))}
        </ul>
        {results.length === 0 ? (
          <p className="cmd__empty" role="status">
            Nenhuma seção encontrada para &ldquo;{query.trim()}&rdquo;.
          </p>
        ) : null}
        <p className="cmd__hint">↑↓ escolher · Enter abrir · Esc fechar</p>
      </div>
    </div>
  );
}
