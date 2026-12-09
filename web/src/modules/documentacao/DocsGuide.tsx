import { useEffect, useId, useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import { findSection, legacyHref } from '../../nav/registry';
import { DOC_SECTIONS, filterSections, type Block, type DocSection, type Inline, type Rich } from './docs-content';
import '../painel/Painel.css';
import './Docs.css';

const LEGACY_SUPPORT = legacyHref(findSection('suporte')!.section);
const LEGACY_DOCS = legacyHref(findSection('documentacao')!.section);

function InlineView({ x }: { x: Inline }) {
  if (typeof x === 'string') return <>{x}</>;
  if ('strong' in x) return <strong>{x.strong}</strong>;
  if ('code' in x) return <code className="docs__code">{x.code}</code>;
  if ('em' in x) return <em>{x.em}</em>;
  return (
    <a className="painel__link docs__ext" href={x.href} target="_blank" rel="noopener noreferrer">
      {x.text}
    </a>
  );
}

function RichView({ r }: { r: Rich }) {
  return (
    <>
      {r.map((x, i) => (
        <InlineView key={i} x={x} />
      ))}
    </>
  );
}

const CALLOUT_LABEL = { info: 'Nota', tip: 'Dica', warn: 'Atenção' } as const;

function BlockView({ b, sectionId }: { b: Block; sectionId: string }) {
  switch (b.kind) {
    case 'p':
      return (
        <p className="docs__text">
          <RichView r={b.text} />
        </p>
      );
    case 'list':
      return (
        <ul className="docs__list">
          {b.items.map((it, i) => (
            <li key={i}>
              <RichView r={it} />
            </li>
          ))}
        </ul>
      );
    case 'sub':
      return (
        <div className="docs__sub">
          <h3 className="docs__subtitle">{b.title}</h3>
          <ul className="docs__list">
            {b.items.map((it, i) => (
              <li key={i}>
                <RichView r={it} />
              </li>
            ))}
          </ul>
        </div>
      );
    case 'callout':
      return (
        <div className="docs__callout" data-tone={b.tone}>
          <span className="docs__callout-label">{CALLOUT_LABEL[b.tone]}</span>
          <p className="docs__callout-text">
            <RichView r={b.text} />
          </p>
        </div>
      );
    case 'faq':
      return (
        <dl className="docs__faq">
          {b.items.map((f) => (
            <div className="docs__faq-item" key={f.q}>
              <dt className="docs__faq-q">{f.q}</dt>
              <dd className="docs__faq-a">{f.a}</dd>
            </div>
          ))}
        </dl>
      );
    case 'legacy':
      return (
        <p className="docs__legacy">
          {b.text}{' '}
          <a className="painel__link" href={sectionId === 'docs-support' ? LEGACY_SUPPORT : LEGACY_DOCS}>
            {b.link}
          </a>
        </p>
      );
  }
}

function SectionView({ s }: { s: DocSection }) {
  const titleId = `${s.id}-titulo`;
  return (
    <section className="docs__section" id={s.id} aria-labelledby={titleId} tabIndex={-1}>
      <h2 className="docs__title" id={titleId}>
        <span className="docs__num">{s.n} ·</span> {s.title}
      </h2>
      {s.blocks.map((b, i) => (
        <BlockView key={i} b={b} sectionId={s.id} />
      ))}
    </section>
  );
}

/** Rola até a âncora da URL depois que o chunk monta (deep link /v3/documentacao#docs-faq). */
function useScrollToHash() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const el = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (el?.classList.contains('docs__section')) el.scrollIntoView({ block: 'start' });
  }, [hash]);
}

/** /v3/documentacao — guia estático; a busca só filtra o índice, no navegador. */
export function DocsGuide() {
  const [query, setQuery] = useState('');
  const searchId = useId();
  const listId = useId();
  const visible = useMemo(() => new Set(filterSections(DOC_SECTIONS, query)), [query]);
  useScrollToHash();
  const shown = DOC_SECTIONS.filter((s) => visible.has(s.id));
  const q = query.trim();

  return (
    <div className="painel docs">
      <section className="painel__band docs__intro" aria-labelledby="docs-guia-titulo">
        <h2 className="painel__heading" id="docs-guia-titulo">
          Axe Fleet · Guia
        </h2>
        <nav className="docs__index" aria-label="Índice da documentação">
          <label className="docs__search-label" htmlFor={searchId}>
            Buscar na documentação
          </label>
          <input
            id={searchId}
            className="docs__search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ex.: latência, alertas, tailscale"
            autoComplete="off"
            spellCheck={false}
            aria-controls={listId}
          />
          <p className="docs__count" role="status">
            {q === ''
              ? `${DOC_SECTIONS.length} seções`
              : shown.length
                ? `${shown.length} de ${DOC_SECTIONS.length} seções contêm “${q}”`
                : `Nenhuma seção contém “${q}”. Tente outro termo.`}
          </p>
          <ol className="docs__links" id={listId}>
            {shown.map((s) => (
              <li key={s.id}>
                <a className="docs__link" href={`#${s.id}`}>
                  <span className="docs__num">{s.n}.</span> {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </section>
      <div className="docs__content">
        {DOC_SECTIONS.map((s) => (
          <SectionView key={s.id} s={s} />
        ))}
      </div>
    </div>
  );
}
