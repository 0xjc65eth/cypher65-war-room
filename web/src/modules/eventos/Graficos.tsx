import { useState } from 'react';
import { useNowMs } from '../../shell/clock';
import { STALE_AFTER_SEC, formatAge } from '../../telemetry/freshness';
import { useChartData } from './api';
import {
  CHARTS,
  DEFAULT_RANGE,
  RANGE_TEXT,
  chartFailure,
  formatValue,
  geometry,
  parseChart,
  type ChartDef,
  type Range,
} from './chartModel';
import { clock } from './common';
import { LegacyLink } from './Shared';
import '../painel/Painel.css';
import './Eventos.css';

/** Hora com data quando o intervalo passa de um dia (o eixo continua honesto). */
function axisTime(tsSec: number, range: Range): string {
  const hm = clock(tsSec) ?? '';
  if (range === '24h' || range === '7d' || range === 'all') {
    const d = new Date(tsSec * 1000);
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${hm.slice(0, 5)}`;
  }
  return hm.slice(0, 5);
}

function Chart({ def, nowMs }: { def: ChartDef; nowMs: number }) {
  const [range, setRange] = useState<Range>(DEFAULT_RANGE);
  const q = useChartData(def.id, range);
  const failure = q.data !== undefined ? null : chartFailure(q.error, def.id);
  const data = parseChart(q.data);
  const geo = geometry(data);
  const pts = data.points;
  const last = pts.length ? pts[pts.length - 1] : null;
  const lastAge = last ? Math.max(0, Math.floor(nowMs / 1000 - last.t)) : null;
  const stale = lastAge != null && lastAge > STALE_AFTER_SEC;
  const min = pts.length ? Math.min(...pts.map((p) => p.v)) : null;
  const max = pts.length ? Math.max(...pts.map((p) => p.v)) : null;
  const titleId = `ev-chart-${def.id}`;

  let body;
  if (failure === 'pro') {
    body = (
      <p className="painel__empty" role="status">
        O histórico de {RANGE_TEXT[range]} é um recurso PRO neste servidor. <LegacyLink anchor={def.anchor}>Ver opções no painel atual</LegacyLink>
      </p>
    );
  } else if (failure === 'operator') {
    body = <p className="painel__empty" role="status">Este gráfico usa dados do operador do servidor e não é separado por conta.</p>;
  } else if (failure === 'auth') {
    body = (
      <p className="painel__empty" role="status">
        SEM AUTORIZAÇÃO · o histórico exige login.{' '}
        <a className="painel__link" href="/">
          Entre no painel com sua conta
        </a>
        .
      </p>
    );
  } else if (failure === 'error') {
    body = <p className="painel__empty" role="status">Não foi possível ler o histórico. Nova tentativa automática em 30 s.</p>;
  } else if (q.data === undefined) {
    body = (
      <p className="painel__note" role="status">
        Carregando histórico…
      </p>
    );
  } else if (!geo) {
    body = <p className="painel__empty">Sem pontos medidos em {RANGE_TEXT[range]}. Nenhum valor é inventado.</p>;
  } else {
    body = (
      <figure className="ev-chart__fig">
        <svg
          className="ev-chart__svg"
          viewBox={`0 0 ${geo.width} ${geo.height}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`${def.title}, ${pts.length} pontos em ${RANGE_TEXT[range]}, de ${formatValue(def.kind, min!)} a ${formatValue(def.kind, max!)}`}
        >
          <line className="ev-chart__grid" x1="0" y1={geo.height - 1} x2={geo.width} y2={geo.height - 1} />
          {geo.markers.map((m, i) => (
            <line key={i} className="ev-chart__marker" x1={m.x} y1="0" x2={m.x} y2={geo.height} />
          ))}
          {geo.lines.map((l, i) =>
            l.includes(' ') ? (
              <polyline key={i} className="ev-chart__line" points={l} vectorEffect="non-scaling-stroke" />
            ) : (
              <circle key={i} className="ev-chart__dot" cx={l.split(',')[0]} cy={l.split(',')[1]} r="3" />
            ),
          )}
        </svg>
        <figcaption className="ev-chart__axis">
          <span>{axisTime(geo.t0, range)}</span>
          <span>
            mín {formatValue(def.kind, min!)} · máx {formatValue(def.kind, max!)} · {pts.length} ponto{pts.length === 1 ? '' : 's'}
          </span>
          <span>{axisTime(geo.t1, range)}</span>
        </figcaption>
      </figure>
    );
  }

  return (
    <section className="painel__band ev-chart" aria-labelledby={titleId}>
      <div className="ev-head">
        <h2 className="painel__heading" id={titleId}>
          {def.title}
        </h2>
        <span className="ev-chart__now" data-stale={stale}>
          agora <strong>{last ? formatValue(def.kind, last.v) : '—'}</strong>
          {lastAge != null ? ` · ${formatAge(lastAge)}${stale ? ' · desatualizado' : ''}` : ''}
          {q.error && q.data !== undefined ? ' · última leitura falhou' : ''}
        </span>
      </div>
      <div className="ev-ranges" role="group" aria-label={`Intervalo de ${def.title}`}>
        {def.ranges.map((r) => (
          <button key={r} type="button" className="ev-range" aria-pressed={r === range} onClick={() => setRange(r)}>
            {RANGE_TEXT[r]}
          </button>
        ))}
      </div>
      {body}
      {geo && data.shares + data.bumps > 0 ? (
        <p className="painel__note">
          {data.shares} share{data.shares === 1 ? '' : 's'} e {data.bumps} recorde{data.bumps === 1 ? '' : 's'} de dificuldade no intervalo
          {data.bumps ? ' (linhas verticais)' : ''}.
        </p>
      ) : null}
    </section>
  );
}

/** /v3/eventos/graficos — hashrate do worker, hashrate da pool e melhor dificuldade (SVG, sem biblioteca). */
export function EventosGraficos() {
  const nowMs = useNowMs();
  return (
    <div className="painel ev">
      {CHARTS.map((def) => (
        <Chart key={def.id} def={def} nowMs={nowMs} />
      ))}
      <p className="painel__note">Amostras do servidor a cada ~60 s; buracos maiores que 3× o passo típico ficam em branco. Zoom e arrasto continuam no painel atual.</p>
    </div>
  );
}
