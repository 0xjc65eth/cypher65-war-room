import { Link } from 'react-router';
import { useNowMs } from '../../shell/clock';
import { formatAge, freshness } from '../../telemetry/freshness';
import { useFleetRead } from './api';
import { GROUP_LABEL, buildDispositivos, type DeviceCard } from './dispositivosModel';
import { Badge, LegacyAction, SourceState } from './parts';
import '../painel/Painel.css';
import './Equipamentos.css';

function Device({ d, nowMs }: { d: DeviceCard; nowMs: number }) {
  const fresh = freshness(d.telemetryAtSec, nowMs);
  return (
    <li className="equip__card" data-state={d.group} data-device={d.id}>
      <div className="equip__card-head">
        <span className="equip__dot" data-state={d.group} aria-hidden="true" />
        <strong className="equip__name">{d.name}</strong>
        <span className="equip__status" data-state={d.group}>
          {d.status}
        </span>
      </div>
      <p className="equip__muted">
        {d.subtitle}
        {d.agentManaged ? ' · via agente local' : ''}
      </p>
      <div className="equip__primary">
        <span>
          <span className="equip__k">Hashrate</span> <strong className="equip__v">{d.hashrate ?? '—'}</strong>
        </span>
        <span>
          <span className="equip__k">Saúde</span>{' '}
          <strong className="equip__v" data-tone={d.healthTone}>
            {d.healthScore == null ? '—' : `${Math.round(d.healthScore)}/100`}
          </strong>
        </span>
        <span className="equip__k">
          telemetria {d.telemetryAtSec == null ? 'sem horário' : formatAge(fresh.ageSec)}
        </span>
      </div>
      <dl className="equip__fields">
        {d.fields.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd>{f.value ?? '—'}</dd>
          </div>
        ))}
      </dl>
      {d.issues.length ? (
        <ul className="equip__chips" aria-label="Problemas">
          {d.issues.map((i) => (
            <li key={i} className="equip__chip" data-tone="warning">
              {i}
            </li>
          ))}
        </ul>
      ) : null}
      {d.advice.length ? (
        <ul className="equip__chips" aria-label="Orientações">
          {d.advice.map((a) => (
            <li key={a} className="equip__chip">
              {a}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** /v3/equipamentos/dispositivos — lista dos equipamentos cadastrados, só leitura. */
export function EquipDispositivos() {
  const nowMs = useNowMs();
  const fleet = useFleetRead();
  const m = buildDispositivos(fleet.data);
  const hasData = fleet.data !== undefined;
  return (
    <div className="painel equip">
      <section className="painel__band" aria-labelledby="disp-titulo">
        <div className="equip__head">
          <h2 className="painel__heading" id="disp-titulo">
            Dispositivos SHA-256
          </h2>
          {hasData ? (
            <span className="equip__badges">
              <Badge tone={m.tone}>{m.badge}</Badge>
              <Badge tone="neutral">{m.countText}</Badge>
            </span>
          ) : null}
        </div>
        <SourceState failure={fleet.failure} loading={fleet.loading} lastKnown={fleet.lastKnown} />
        {hasData ? (
          <>
            <dl className="equip__summary-grid" aria-label="Resumo da frota">
              {m.summary.map((s) => (
                <div key={s.key} data-key={s.key}>
                  <dt>{s.label}</dt>
                  <dd>
                    {s.value ?? '—'}
                    {s.value != null && s.unit ? <span className="equip__unit"> {s.unit}</span> : null}
                  </dd>
                </div>
              ))}
            </dl>
            {m.emptyReason ? (
              <p className="painel__empty" role="status">
                {m.emptyReason}
              </p>
            ) : (
              m.groups.map((g) => (
                <section key={g.group} className="equip__group" aria-labelledby={`disp-grupo-${g.group}`}>
                  <h3 className="equip__group-title" id={`disp-grupo-${g.group}`}>
                    <span className="equip__count">{g.devices.length}</span> {GROUP_LABEL[g.group]}
                  </h3>
                  <ul className="equip__cards">
                    {g.devices.map((d) => (
                      <Device key={d.id} d={d} nowMs={nowMs} />
                    ))}
                  </ul>
                </section>
              ))
            )}
          </>
        ) : null}
        <p className="painel__note">
          Gráficos por equipamento em{' '}
          <Link className="painel__link" to="/equipamentos/telemetria">
            Telemetria
          </Link>
          .
        </p>
        <LegacyAction section="dispositivos">
          Cadastrar, remover, descobrir na rede, reiniciar equipamentos e gerar o token do agente local continuam no painel
          atual: esta interface é somente leitura.
        </LegacyAction>
      </section>
    </div>
  );
}
