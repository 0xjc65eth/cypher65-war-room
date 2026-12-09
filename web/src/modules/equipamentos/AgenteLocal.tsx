import { useNowMs } from '../../shell/clock';
import { formatAge, freshness } from '../../telemetry/freshness';
import { useRemoteOnboarding, useTailscale } from './api';
import { buildOnboarding, buildTailscale } from './agenteModel';
import { Badge, LegacyAction, SourceState } from './parts';
import '../painel/Painel.css';
import './Equipamentos.css';

/** /v3/equipamentos/agente-local — acesso remoto (Tailscale) e checklist, só leitura. */
export function EquipAgenteLocal() {
  const nowMs = useNowMs();
  const ts = useTailscale();
  const ob = useRemoteOnboarding();
  const t = buildTailscale(ts.data);
  const o = buildOnboarding(ob.data);
  const checkedAge = t ? freshness(t.checkedAtSec, nowMs).ageSec : null;
  return (
    <div className="painel equip">
      <section className="painel__band" aria-labelledby="agente-titulo">
        <div className="equip__head">
          <h2 className="painel__heading" id="agente-titulo">
            Agente local / Tailscale
          </h2>
          {t ? <Badge tone={t.tone}>{t.badge}</Badge> : null}
        </div>
        <SourceState failure={ts.failure} loading={ts.loading} lastKnown={ts.lastKnown} label="Status do Tailscale" />
        {t ? (
          <>
            <p className="equip__lead" role="status">
              {t.statusText}
            </p>
            <dl className="equip__summary-grid" aria-label="Conexão remota">
              {t.details.map((d) => (
                <div key={d.label}>
                  <dt>{d.label}</dt>
                  <dd>{d.value ?? '—'}</dd>
                </div>
              ))}
              <div>
                <dt>Última verificação</dt>
                <dd>{t.checkedAtSec == null ? '—' : formatAge(checkedAge)}</dd>
              </div>
            </dl>
            <ul className="equip__health" aria-label="Saúde do acesso remoto">
              {t.health.map((h) => (
                <li key={h.label} data-tone={h.tone}>
                  <span className="equip__dot" data-tone={h.tone} aria-hidden="true" />
                  <span className="equip__k">{h.label}</span> <strong className="equip__v">{h.value ?? '—'}</strong>
                </li>
              ))}
            </ul>
            <p className="painel__note">Miners e tomadas não são medidos por este painel (o painel atual também mostra "—").</p>
          </>
        ) : null}
      </section>

      <section className="painel__band" aria-labelledby="agente-checklist">
        <div className="equip__head">
          <h2 className="painel__heading" id="agente-checklist">
            Checklist de acesso remoto
          </h2>
          {o?.progress ? <Badge tone="neutral">{o.progress}</Badge> : null}
        </div>
        <SourceState failure={ob.failure} loading={ob.loading} lastKnown={ob.lastKnown} label="Checklist" />
        {o ? (
          <>
            {o.steps.length ? (
              <ol className="equip__steps">
                {o.steps.map((s) => (
                  <li key={s.id} data-done={s.done}>
                    <span className="equip__step-mark" aria-hidden="true">
                      {s.done ? '●' : '○'}
                    </span>
                    <span className="equip__step-label">{s.label}</span>
                    <span className="equip__step-state">{s.done ? 'ok' : 'pendente'}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="painel__empty">O servidor não informou etapas.</p>
            )}
            <h3 className="equip__group-title">O que você poderá fazer</h3>
            <ul className="equip__list">
              {o.scope.length ? o.scope.map((s) => <li key={s}>{s}</li>) : <li>—</li>}
            </ul>
            <h3 className="equip__group-title">Limitações do Tailscale</h3>
            <ul className="equip__list">
              {o.limitations.length ? o.limitations.map((s) => <li key={s}>{s}</li>) : <li>—</li>}
            </ul>
          </>
        ) : null}
        <LegacyAction section="agente-local">
          Testar a conexão sob demanda, copiar o IP e gerar ou revogar o token do agente continuam no painel atual.
        </LegacyAction>
      </section>
    </div>
  );
}
