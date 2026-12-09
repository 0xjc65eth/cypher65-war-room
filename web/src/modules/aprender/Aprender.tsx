import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { BOOK_CATEGORIES, CHAPTERS, SPONSOR, WHITEPAPER_EXCERPT, WHITEPAPER_LINKS, WHITEPAPER_SUMMARY, type Book } from './learning-content';
import '../painel/Painel.css';
import './Aprender.css';

const PARTS = [
  { id: 'learning-whitepaper', title: 'Whitepaper do Bitcoin' },
  { id: 'learning-books', title: 'Biblioteca' },
  { id: 'learning-sponsor', title: 'Patrocinador' },
] as const;

function Ext({ href, children, className = 'painel__link' }: { href: string; children: string; className?: string }) {
  return (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <span aria-hidden="true"> ↗</span>
    </a>
  );
}

function BookItem({ b }: { b: Book }) {
  return (
    <li className="aprender__book">
      <h4 className="aprender__book-title">{b.title}</h4>
      <p className="aprender__book-author">{b.author}</p>
      <p className="aprender__book-desc">{b.desc}</p>
      <Ext href={b.href} className="painel__link aprender__book-link">
        {b.linkText}
      </Ext>
    </li>
  );
}

/** /v3/aprender — conteúdo estático, só links externos; nada é enviado. */
export function Aprender() {
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const el = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (el?.classList.contains('aprender__part')) el.scrollIntoView({ block: 'start' });
  }, [hash]);

  return (
    <div className="painel aprender">
      <nav className="aprender__index" aria-label="Índice de Aprender">
        <span className="aprender__badge">Gratuito</span>
        <ol className="aprender__links">
          {PARTS.map((p) => (
            <li key={p.id}>
              <a className="aprender__link" href={`#${p.id}`}>
                {p.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <section className="aprender__part" id="learning-whitepaper" aria-labelledby="learning-whitepaper-titulo" tabIndex={-1}>
        <h2 className="aprender__title" id="learning-whitepaper-titulo">
          Whitepaper do Bitcoin · o manifesto
        </h2>
        <p className="aprender__text">
          <strong>“Bitcoin: A Peer-to-Peer Electronic Cash System”</strong> — Satoshi Nakamoto, 31 de outubro de 2008. O
          documento fundacional que deu origem à primeira moeda digital descentralizada da história.
        </p>
        <div className="aprender__callout">
          <span className="aprender__callout-label">Resumo do manifesto</span>
          <p className="aprender__callout-text">{WHITEPAPER_SUMMARY}</p>
        </div>
        <ul className="aprender__list">
          {CHAPTERS.map((c) => (
            <li key={c.title}>
              <strong>{c.title}</strong> — {c.text}
            </li>
          ))}
        </ul>
        <details className="aprender__excerpt" open>
          <summary className="aprender__excerpt-summary">Trecho do whitepaper · tradução livre (Satoshi Nakamoto)</summary>
          <div className="aprender__excerpt-body">
            {WHITEPAPER_EXCERPT.map((part) => (
              <div key={part.heading}>
                <h3 className="aprender__excerpt-h">{part.heading}</h3>
                {part.paragraphs.map((p, i) => (
                  <p className="aprender__text" key={i}>
                    {p}
                  </p>
                ))}
              </div>
            ))}
            <p className="aprender__note">O texto original, em inglês, está no PDF abaixo.</p>
          </div>
        </details>
        <p className="aprender__actions">
          {WHITEPAPER_LINKS.map((l) => (
            <Ext key={l.href} href={l.href}>
              {l.text}
            </Ext>
          ))}
        </p>
      </section>

      <section className="aprender__part" id="learning-books" aria-labelledby="learning-books-titulo" tabIndex={-1}>
        <h2 className="aprender__title" id="learning-books-titulo">
          Biblioteca · livros essenciais sobre Bitcoin
        </h2>
        <p className="aprender__text">
          Curadoria para aprender Bitcoin de verdade — economia, história, programação e o protocolo Ordinal.
        </p>
        {BOOK_CATEGORIES.map((cat) => (
          <section className="aprender__category" key={cat.id} aria-labelledby={`aprender-cat-${cat.id}`}>
            <h3 className="aprender__category-title" id={`aprender-cat-${cat.id}`}>
              {cat.title}
            </h3>
            <ul className="aprender__books">
              {cat.books.map((b) => (
                <BookItem key={b.title} b={b} />
              ))}
            </ul>
          </section>
        ))}
      </section>

      <section className="aprender__part" id="learning-sponsor" aria-labelledby="learning-sponsor-titulo" tabIndex={-1}>
        <h2 className="aprender__title" id="learning-sponsor-titulo">
          Patrocinador · {SPONSOR.name}
        </h2>
        <p className="aprender__text">{SPONSOR.desc}</p>
        <p className="aprender__actions">
          <Ext href={SPONSOR.href}>{SPONSOR.linkText}</Ext>
        </p>
      </section>
    </div>
  );
}
