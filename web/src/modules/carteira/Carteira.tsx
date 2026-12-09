// Seções do módulo Carteira: conta, identidade da wallet e estado do plano /
// upgrade BTC. Somente leitura: pagamento, upgrade, conectar wallet e trocar
// endereço ficam no painel atual (link "Fazer isso no painel atual").
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { apiGet } from '../../api/client';
import type { Snapshot } from '../../api/types';
import { useSnapshot } from '../../api/useSnapshot';
import { findSection, legacyHref } from '../../nav/registry';
import { useNowMs } from '../../shell/clock';
import { formatAge, freshness } from '../../telemetry/freshness';
import { Reading } from '../../ui/Reading';
import {
  buildConta,
  buildIdentidade,
  buildPlano,
  isAuthError,
  sourceStatus,
  type Item,
  type LicenseStatus,
  type SourceStatus,
} from './model';
import './Carteira.css';

export const LICENSE_POLL_MS = 60000;

function legacy(sectionId: string): string {
  const f = findSection('carteira', sectionId);
  return f ? legacyHref(f.section) : '/';
}

function LegacyLine({ section, action }: { section: string; action?: boolean }) {
  return (
    <p className="painel__legacy">
      Somente leitura.{' '}
      <a className="painel__link" href={legacy(section)}>
        {action ? 'Fazer isso no painel atual' : 'Abrir no painel atual'}
      </a>
    </p>
  );
}

function StatusNotice({ status, what }: { status: Exclude<SourceStatus, 'ok'>; what: string }) {
  if (status === 'loading')
    return (
      <p className="painel__empty" role="status">
        Carregando {what}…
      </p>
    );
  if (status === 'auth')
    return (
      <p className="painel__empty" role="status">
        SEM AUTORIZAÇÃO · entre no painel com sua conta.{' '}
        <a className="painel__link" href="/">
          Entrar no painel
        </a>
      </p>
    );
  return (
    <p className="painel__empty" role="alert">
      Não foi possível ler {what}. Nenhum valor é mostrado até a próxima leitura.
    </p>
  );
}

function Scoped({ section, what }: { section: string; what: string }) {
  return (
    <p className="painel__empty" role="status">
      {what} é dado do operador e não vem no snapshot desta conta.{' '}
      <a className="painel__link" href={legacy(section)}>
        Ver no painel atual
      </a>
    </p>
  );
}

interface SnapCtx {
  snap: Snapshot;
  nowMs: number;
  lastKnown: boolean;
}

/** Moldura das seções que leem o snapshot: título, idade da fonte e estados. */
function SnapFrame({ section, title, action, children }: { section: string; title: string; action?: boolean; children: (ctx: SnapCtx) => ReactNode }) {
  const nowMs = useNowMs();
  const { data, error } = useSnapshot();
  const status = sourceStatus(data, error);
  const headingId = `carteira-${section}`;
  const lastKnown = error != null;
  const fresh = data ? freshness(data.ts, nowMs) : null;
  return (
    <div className="painel carteira" data-section={section}>
      <section className="painel__band" aria-labelledby={headingId} aria-busy={status === 'loading'}>
        <h2 className="painel__heading" id={headingId}>
          {title}
        </h2>
        {fresh ? (
          <p className="carteira__source" data-state={lastKnown ? 'stale' : fresh.state}>
            fonte: /api/snapshot · {formatAge(fresh.ageSec)} ·{' '}
            {lastKnown ? 'última leitura (o último poll falhou)' : fresh.state === 'live' ? 'ao vivo' : fresh.state === 'stale' ? 'desatualizado' : 'sem horário'}
          </p>
        ) : null}
        {status === 'ok' && data ? children({ snap: data, nowMs, lastKnown }) : <StatusNotice status={status as Exclude<SourceStatus, 'ok'>} what="o snapshot" />}
        <LegacyLine section={section} action={action} />
      </section>
    </div>
  );
}

function Readings({ items, ctx, label }: { items: Item[]; ctx: SnapCtx; label: string }) {
  return (
    <div className="painel__readings" role="group" aria-label={label}>
      {items.map((i) => (
        <Reading key={i.key} label={i.label} value={i.value} unit={i.unit} note={i.note} observedAtSec={ctx.snap.ts} nowMs={ctx.nowMs} lastKnown={ctx.lastKnown} />
      ))}
    </div>
  );
}

export function Conta() {
  return (
    <SnapFrame section="conta" title="Conta na pool">
      {(ctx) => {
        const m = buildConta(ctx.snap);
        if (m.kind === 'scoped') return <Scoped section="conta" what="A conta da pool" />;
        if (m.kind === 'absent')
          return (
            <p className="painel__empty" role="status">
              Conta da pool ausente no snapshot: nenhum endereço configurado ou a pool ainda não respondeu.
            </p>
          );
        return (
          <>
            <p className="carteira__badge" data-key="blocks">
              {m.blocks == null ? 'blocos: — (a pool não informou)' : `${m.blocks} ${m.blocks === 1 ? 'bloco encontrado' : 'blocos encontrados'}`}
            </p>
            <Readings items={m.items} ctx={ctx} label="Conta na pool" />
          </>
        );
      }}
    </SnapFrame>
  );
}

export function Identidade() {
  return (
    <SnapFrame section="identidade" title="Identidade da wallet" action>
      {(ctx) => {
        const m = buildIdentidade(ctx.snap, Math.floor(ctx.nowMs / 1000));
        if (m.kind === 'scoped') return <Scoped section="identidade" what="O endereço da wallet" />;
        if (m.kind === 'none')
          return (
            <p className="painel__empty" role="status">
              Nenhuma wallet conectada. Conectar ou trocar o endereço é feito no painel atual.
            </p>
          );
        return (
          <>
            <dl className="carteira__id">
              <div>
                <dt>Endereço</dt>
                <dd className="carteira__addr" data-type={m.address.type}>
                  <span className="carteira__addr-pfx">{m.address.prefix}</span>
                  <span>{m.address.body}</span>
                  <span className="carteira__addr-ck" title="dígitos de verificação: compare com a sua wallet">
                    {m.address.checksum}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Worker</dt>
                <dd>{m.worker ?? '— (o snapshot não traz o nome)'}</dd>
              </div>
            </dl>
            <p className="carteira__note">Os 6 últimos caracteres (destacados) são os dígitos de verificação: confira com a sua wallet antes de usar o endereço.</p>
            <p className="carteira__health" data-status={m.status} role="status">
              Saúde: {m.status} · {m.score}% ({m.passed}/{m.checks.length} verificações)
            </p>
            <ul className="carteira__checks" aria-label="Verificações da wallet">
              {m.checks.map((c) => (
                <li key={c.key} data-ok={c.ok}>
                  <span className="carteira__check-mark" aria-hidden="true">
                    {c.ok ? '✓' : '✗'}
                  </span>
                  {c.label}
                  <span className="sr-only">{c.ok ? ': ok' : ': falhou'}</span>
                </li>
              ))}
            </ul>
          </>
        );
      }}
    </SnapFrame>
  );
}

export function UpgradeBtc() {
  const nowMs = useNowMs();
  const q = useQuery({
    queryKey: ['carteira', 'license-status'],
    queryFn: ({ signal }) => apiGet<LicenseStatus>('/api/license-status', { signal }),
    refetchInterval: LICENSE_POLL_MS,
    placeholderData: keepPreviousData,
    retry: (count, error) => !isAuthError(error) && count < 1,
  });
  const status = sourceStatus(q.data, q.error);
  const lastKnown = q.data != null && q.error != null;
  const fetchedSec = q.dataUpdatedAt ? q.dataUpdatedAt / 1000 : null;
  const fresh = q.data ? freshness(fetchedSec, nowMs, LICENSE_POLL_MS / 1000 + 30) : null;
  const m = q.data ? buildPlano(q.data) : null;
  return (
    <div className="painel carteira" data-section="upgrade-btc">
      <section className="painel__band" aria-labelledby="carteira-upgrade-btc" aria-busy={status === 'loading'}>
        <h2 className="painel__heading" id="carteira-upgrade-btc">
          Plano e upgrade BTC
        </h2>
        {fresh ? (
          <p className="carteira__source" data-state={lastKnown ? 'stale' : fresh.state}>
            fonte: /api/license-status · lido {formatAge(fresh.ageSec)} · {lastKnown ? 'última leitura (a última consulta falhou)' : fresh.state === 'live' ? 'atual' : 'desatualizado'}
          </p>
        ) : null}
        {m ? (
          <>
            <dl className="carteira__id">
              <div>
                <dt>Modo da instalação</dt>
                <dd data-key="mode">{m.mode}</dd>
              </div>
              <div>
                <dt>Plano sem chave de licença</dt>
                <dd data-key="tier">{m.tierNoKey ?? '— (não informado)'}</dd>
              </div>
              <div>
                <dt>Próximo plano</dt>
                <dd data-key="upgrade">{m.upgrade ? `${m.upgrade.plan}${m.upgrade.price ? ` · ${m.upgrade.price}` : ''}` : '— (nenhum upgrade oferecido)'}</dd>
              </div>
              <div>
                <dt>Checkout</dt>
                <dd data-key="checkout" data-available={String(m.checkout.available)}>
                  {m.checkout.text}
                </dd>
              </div>
            </dl>
            <p className="carteira__note">
              O v3 não envia a chave de licença guardada no painel atual. Se você ativou uma chave lá, o seu plano aparece no painel atual; aqui vale o plano de um pedido sem chave.
            </p>
            <h3 className="carteira__sub">Meios de pagamento</h3>
            <div className="painel__readings" role="group" aria-label="Meios de pagamento">
              {m.providers.map((i) => (
                <Reading key={i.key} label={i.label} value={i.value} note={i.note} observedAtSec={fetchedSec} nowMs={nowMs} lastKnown={lastKnown} />
              ))}
            </div>
            {m.aiConfigured != null ? (
              <p className="carteira__note">Assistente de IA real (PREMIUM): {m.aiConfigured ? 'configurado nesta instalação' : 'não configurado nesta instalação'}.</p>
            ) : null}
            <p className="carteira__note">Pagar, gerar fatura BTC ou ativar uma chave são ações: o v3 só mostra o estado.</p>
          </>
        ) : (
          <StatusNotice status={status as Exclude<SourceStatus, 'ok'>} what="o estado do plano" />
        )}
        <LegacyLine section="upgrade-btc" action />
      </section>
    </div>
  );
}
