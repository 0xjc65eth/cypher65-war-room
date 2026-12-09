import { useId, useState } from 'react';
import { useNowMs } from '../../shell/clock';
import { useEnergyDevices, useEnergySnapshot } from './api';
import { buildEnergy } from './energyModel';
import { Badge, LegacyAction, SourceState } from './parts';
import '../painel/Painel.css';
import './Equipamentos.css';

/** /v3/equipamentos/energy-advisor — evidência medida; cenários ficam no painel atual. */
export function EquipEnergyAdvisor() {
  const nowMs = useNowMs();
  const pickerId = useId();
  const list = useEnergyDevices();
  const devices = Array.isArray(list.data?.devices) ? list.data!.devices!.filter((d) => d && typeof d.id === 'string' && d.id) : [];
  const [picked, setPicked] = useState<string | null>(null);
  const selected = picked && devices.some((d) => d.id === picked) ? picked : (devices[0]?.id ?? null);
  const snap = useEnergySnapshot(selected);
  const m = snap.data ? buildEnergy(snap.data, nowMs) : null;
  return (
    <div className="painel equip">
      <section className="painel__band" aria-labelledby="energy-titulo">
        <div className="equip__head">
          <h2 className="painel__heading" id="energy-titulo">
            Energy Advisor · evidência medida
          </h2>
          {m ? <Badge tone={m.tone}>{m.stateText}</Badge> : null}
        </div>
        <SourceState failure={list.failure} loading={list.loading} lastKnown={list.lastKnown} label="Dispositivos" />
        {list.data && !devices.length ? (
          <p className="painel__empty" role="status">
            Nenhum dispositivo cadastrado nesta conta: sem telemetria para mostrar.
          </p>
        ) : null}
        {devices.length ? (
          <div className="equip__toolbar">
            <label htmlFor={pickerId}>Dispositivo</label>
            <select id={pickerId} value={selected ?? ''} onChange={(e) => setPicked(e.target.value)}>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name || 'Sem nome'}
                </option>
              ))}
            </select>
            {list.data?.truncated ? <span className="equip__muted">Lista limitada aos 100 primeiros dispositivos.</span> : null}
          </div>
        ) : null}
        {selected ? <SourceState failure={snap.failure} loading={snap.loading} lastKnown={snap.lastKnown} label="Evidência" /> : null}
        {m ? (
          <>
            <dl className="equip__summary-grid" aria-label="Evidência medida">
              <div data-key="power">
                <dt>Potência reportada pelo firmware</dt>
                <dd>{m.power ?? '—'}</dd>
              </div>
              <div data-key="hashrate">
                <dt>Hashrate do dispositivo</dt>
                <dd>{m.hashrate ?? '—'}</dd>
              </div>
              <div data-key="temperature">
                <dt>Temperatura</dt>
                <dd>{m.temperature ?? '—'}</dd>
              </div>
              <div data-key="age">
                <dt>Idade da amostra</dt>
                <dd>{m.ageText}</dd>
              </div>
            </dl>
            <p className="painel__note">{m.provenance}</p>
            <p className="painel__note">{m.identity}</p>
          </>
        ) : null}
      </section>

      <section className="painel__band" aria-labelledby="energy-solar">
        <h2 className="painel__heading" id="energy-solar">
          Solar / ponte local
        </h2>
        <p className="equip__lead">
          <Badge tone="neutral">{m?.solar ?? 'Não configurado'}</Badge> Sem leitura solar validada: nenhum valor solar é
          presumido.
        </p>
      </section>

      <section className="painel__band" aria-labelledby="energy-cenarios">
        <h2 className="painel__heading" id="energy-cenarios">
          Comparação de cenários
        </h2>
        <p className="painel__note">
          A comparação usa premissas que você informa (tarifa por kWh, horizonte, teto de potência e perfis). Energia
          modelada = W ÷ 1.000 × horas; custo modelado = kWh × tarifa. Potência e tarifa constantes, sem impostos, receitas,
          taxas, capex ou efeitos no hashrate. É um cenário, não previsão de custo nem de lucro, e nenhum perfil é aplicado
          ao equipamento.
        </p>
        <LegacyAction section="energy-advisor">Informar premissas e comparar cenários continua na página atual do Energy Advisor.</LegacyAction>
      </section>
    </div>
  );
}
