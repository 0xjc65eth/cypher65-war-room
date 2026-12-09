import { findSection, legacyHref } from '../../nav/registry';
import {
  HERO_DESC,
  HERO_SUBTITLE,
  LEGACY_ACTIONS,
  MANIFESTO,
  MANIFESTO_SIGN,
  SUPPORT_INTRO,
  SUPPORT_METHODS,
  SUPPORT_OUTRO,
} from './support-content';
import '../painel/Painel.css';
import './Suporte.css';

const LEGACY = legacyHref(findSection('suporte')!.section);

/**
 * /v3/suporte — só texto. Endereços, invoice Lightning e doações recentes são
 * do modal do painel atual (/api/support-config, /api/donations): aqui nada é
 * buscado nem pago, e nenhum endereço aparece.
 */
export function Suporte() {
  return (
    <div className="painel suporte">
      <section className="painel__band suporte__part" aria-labelledby="suporte-apoio-titulo">
        <h2 className="suporte__title" id="suporte-apoio-titulo">
          Apoie o projeto
        </h2>
        <p className="suporte__text">{SUPPORT_INTRO}</p>
        <p className="suporte__text">Você pode apoiar por:</p>
        <ul className="suporte__list">
          {SUPPORT_METHODS.map((m) => (
            <li key={m.label}>
              <strong>{m.label}</strong> — {m.text}
            </li>
          ))}
        </ul>
        <p className="suporte__text">{SUPPORT_OUTRO}</p>
      </section>

      <section className="painel__band suporte__part" aria-labelledby="suporte-acao-titulo">
        <h2 className="suporte__title" id="suporte-acao-titulo">
          Como apoiar
        </h2>
        <p className="suporte__text">
          Esta tela é somente leitura e não mostra endereços nem faz pagamentos. O painel de apoio do painel atual:
        </p>
        <ul className="suporte__list">
          {LEGACY_ACTIONS.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
        <p className="suporte__cta">
          <a className="suporte__button" href={LEGACY}>
            Apoiar pelo painel atual
          </a>
        </p>
      </section>

      <section className="painel__band suporte__part" aria-labelledby="suporte-manifesto-titulo">
        <h2 className="suporte__title" id="suporte-manifesto-titulo">
          {HERO_SUBTITLE}
        </h2>
        <p className="suporte__text">{HERO_DESC}</p>
        <blockquote className="suporte__manifesto">
          {MANIFESTO.map((p) => (
            <p key={p}>{p}</p>
          ))}
          <footer className="suporte__sign">{MANIFESTO_SIGN}</footer>
        </blockquote>
      </section>
    </div>
  );
}
