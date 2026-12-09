// Peças de interface compartilhadas pelas seções de Equipamentos.
import type { ReactNode } from 'react';
import { findSection, legacyHref } from '../../nav/registry';
import type { Failure } from './api';
import { STATE_TEXT, failureText } from './common';

/** Link para o painel atual na âncora desta seção (ações não migradas). */
export function legacyLink(sectionId: string): string {
  const found = findSection('equipamentos', sectionId);
  return found ? legacyHref(found.section) : '/';
}

export function LegacyAction({ section, children }: { section: string; children: ReactNode }) {
  return (
    <p className="equip__legacy">
      {children}{' '}
      <a className="painel__link" href={legacyLink(section)}>
        Fazer isso no painel atual
      </a>
    </p>
  );
}

/**
 * Estado de uma fonte: carregando, sem autorização, erro ou última leitura.
 * Devolve null quando há dado atual (nada a dizer).
 */
export function SourceState({
  failure,
  loading,
  lastKnown,
  label,
}: {
  failure: Failure;
  loading: boolean;
  lastKnown: boolean;
  label?: string;
}) {
  const prefix = label ? `${label}: ` : '';
  if (failure) {
    return (
      <p className="equip__state" data-state={failure} role="status">
        {prefix}
        {failureText(failure)}
        {failure === 'auth' ? (
          <>
            {' '}
            <a className="painel__link" href="/">
              Entrar no painel
            </a>
          </>
        ) : null}
      </p>
    );
  }
  if (loading) {
    return (
      <p className="equip__state" data-state="loading" role="status">
        {prefix}
        {STATE_TEXT.loading}
      </p>
    );
  }
  if (lastKnown) {
    return (
      <p className="equip__state" data-state="last-known" role="status">
        {prefix}
        {STATE_TEXT.lastKnown}
      </p>
    );
  }
  return null;
}

export function Badge({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <span className="equip__badge" data-tone={tone}>
      {children}
    </span>
  );
}
