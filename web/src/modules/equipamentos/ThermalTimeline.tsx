import { useId, useState } from 'react';
import { useNowMs } from '../../shell/clock';
import { THERMAL_HOURS, useThermalDevices, useThermalTimeline, type ThermalHours } from './api';
import { buildThermal, lensOf, type Lane } from './thermalModel';
import { Badge, SourceState } from './parts';
import '../painel/Painel.css';
import './Equipamentos.css';

const W = 300;
const H = 56;

const HOURS_LABEL: Record<ThermalHours, string> = { 1: 'Última hora', 6: 'Últimas 6 horas', 24: 'Últimas 24 horas' };

/** Faixa de um canal: só pontos medidos, quebra em null e lacunas, sem suavização. */
function LaneChart({
  lane,
  domain,
  gaps,
  cursorTs,
}: {
  lane: Lane;
  domain: [number, number];
  gaps: [number, number][];
  cursorTs: number | null;
}) {
  const [t0, t1] = domain;
  const x = (t: number) => ((t - t0) / (t1 - t0)) * W;
  const values = lane.segments.flat().map((p) => p.value);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;
  const y = (v: number) => (max === min ? H / 2 : H - 4 - ((v - min) / (max - min)) * (H - 8));
  return (
    <figure className="equip__lane" data-key={lane.key}>
      <figcaption className="equip__lane-head">
        <span className="equip__k">{lane.label}</span>
        <span className="equip__v">{lane.range}</span>
      </figcaption>
      <svg
        className="equip__lane-svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${lane.label}: ${lane.points} pontos medidos, ${lane.range}`}
      >
        {gaps.map(([a, b]) => (
          <rect key={`${a}-${b}`} className="equip__gap" x={x(a)} y="0" width={Math.max(0, x(b) - x(a))} height={H} />
        ))}
        {lane.segments.map((seg) =>
          seg.length === 1 ? (
            <circle key={seg[0].ts} className="equip__lane-dot" cx={x(seg[0].ts)} cy={y(seg[0].value)} r="1.5" />
          ) : (
            <polyline
              key={seg[0].ts}
              className="equip__lane-line"
              points={seg.map((p) => `${x(p.ts).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')}
            />
          ),
        )}
        {cursorTs != null ? <line className="equip__cursor" x1={x(cursorTs)} x2={x(cursorTs)} y1="0" y2={H} /> : null}
      </svg>
    </figure>
  );
}

/** /v3/equipamentos/thermal-timeline — histórico local correlacionado, só leitura. */
export function EquipThermalTimeline() {
  const nowMs = useNowMs();
  const deviceId = useId();
  const hoursId = useId();
  const cursorId = useId();
  const [focused, setFocused] = useState(true);
  const [cursor, setCursor] = useState<number | null>(null);
  const list = useThermalDevices();
  const devices = Array.isArray(list.data?.devices) ? list.data!.devices!.filter((d) => d && typeof d.id === 'string' && d.id) : [];
  const [picked, setPicked] = useState<string | null>(null);
  const [hours, setHours] = useState<ThermalHours>(6);
  const selected = picked && devices.some((d) => d.id === picked) ? picked : (devices[0]?.id ?? null);
  const tl = useThermalTimeline(selected, hours);
  const m = tl.data ? buildThermal(tl.data, nowMs) : null;
  const count = m?.samples.length ?? 0;
  // Sem escolha do operador (ou índice fora do novo conjunto): a observação mais recente.
  const index = count ? (cursor != null && cursor < count ? cursor : count - 1) : null;
  const selectedSample = m && index != null ? m.samples[index] : null;
  const lens = selectedSample ? lensOf(selectedSample) : null;
  const domain = m ? (focused ? m.domain : (m.fullDomain ?? m.domain)) : null;
  return (
    <div className="painel equip">
      <section className="painel__band" aria-labelledby="thermal-titulo">
        <div className="equip__head">
          <h2 className="painel__heading" id="thermal-titulo">
            Thermal Timeline
          </h2>
          {m ? (
            <Badge tone={m.tone}>
              {m.stateText} · {m.ageText}
            </Badge>
          ) : null}
        </div>
        <SourceState failure={list.failure} loading={list.loading} lastKnown={list.lastKnown} label="Dispositivos" />
        {list.data && !devices.length ? (
          <p className="painel__empty" role="status">
            Nenhum dispositivo cadastrado nesta conta: sem histórico para mostrar.
          </p>
        ) : null}
        {devices.length ? (
          <div className="equip__toolbar">
            <label htmlFor={deviceId}>Dispositivo</label>
            <select
              id={deviceId}
              value={selected ?? ''}
              onChange={(e) => {
                setPicked(e.target.value);
                setCursor(null);
              }}
            >
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name || 'Dispositivo sem nome'}
                </option>
              ))}
            </select>
            <label htmlFor={hoursId}>Janela</label>
            <select id={hoursId} value={hours} onChange={(e) => {
                setHours(Number(e.target.value) as ThermalHours);
                setCursor(null);
              }}
            >
              {THERMAL_HOURS.map((h) => (
                <option key={h} value={h}>
                  {HOURS_LABEL[h]}
                </option>
              ))}
            </select>
            {list.data?.truncated ? <span className="equip__muted">Lista limitada aos 100 primeiros dispositivos.</span> : null}
          </div>
        ) : null}
        {selected ? <SourceState failure={tl.failure} loading={tl.loading} lastKnown={tl.lastKnown} label="Histórico" /> : null}
        {m ? (
          <>
            <p className="painel__note" data-key="coverage">
              {m.coverage}
            </p>
            {domain ? (
              <>
                <button
                  type="button"
                  className="equip__toggle"
                  aria-pressed={!focused}
                  onClick={() => setFocused((f) => !f)}
                >
                  {focused ? 'Ver janela inteira' : 'Focar recorte observado'}
                </button>
                <div className="equip__lanes">
                  {m.lanes.map((lane) => (
                    <LaneChart key={lane.key} lane={lane} domain={domain} gaps={m.gaps} cursorTs={selectedSample?.ts ?? null} />
                  ))}
                </div>
                <div className="equip__scrub">
                  <label htmlFor={cursorId}>
                    Inspecionar uma observação <span className="equip__v">{lens?.at ?? '—'}</span>
                  </label>
                  <input
                    id={cursorId}
                    type="range"
                    min={0}
                    max={Math.max(0, count - 1)}
                    value={index ?? 0}
                    disabled={!count}
                    aria-valuetext={lens ? `${lens.at}, ${lens.values[0].label.toLowerCase()} ${lens.values[0].value}` : undefined}
                    onChange={(e) => setCursor(Number(e.target.value))}
                  />
                </div>
              </>
            ) : null}
            <p className="painel__note">{focused || !m.fullDomain ? m.domainText : m.fullDomainText}</p>
          </>
        ) : null}
      </section>

      {m ? (
        <section className="painel__band" aria-labelledby="thermal-lente">
          <h2 className="painel__heading" id="thermal-lente">
            Lente de evidência {lens ? `· ${lens.at}` : ''}
          </h2>
          <p className="painel__note">Uma amostra histórica, valores alinhados, sem interpolar lacunas.</p>
          {lens ? (
            <dl className="equip__summary-grid" aria-label="Valores da observação selecionada">
              {lens.values.map((v) => (
                <div key={v.label}>
                  <dt>{v.label}</dt>
                  <dd>{v.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="painel__empty">Nenhuma observação válida nesta janela.</p>
          )}
          <p className="painel__note">{lens ? lens.config : m.config}</p>
        </section>
      ) : null}

      {m ? (
        <section className="painel__band" aria-labelledby="thermal-contexto">
          <h2 className="painel__heading" id="thermal-contexto">
            O que mudou por perto?
          </h2>
          <p className="painel__note">Marcos registram contexto, não provam a causa de uma variação. {m.maintenance}</p>
          <ol className="equip__list">
            {m.markers.length ? (
              m.markers.map((mk, i) => <li key={`${mk.ts}-${i}`}>{mk.text}</li>)
            ) : (
              <li>Nenhum marco comprovado disponível neste recorte.</li>
            )}
          </ol>
        </section>
      ) : null}

      <p className="painel__note">
        Sem previsão de falha, vida útil ou execução de comandos. RPM medido e PWM (%) são grandezas distintas.
      </p>
    </div>
  );
}
