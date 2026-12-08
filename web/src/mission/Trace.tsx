import { formatNumber } from '../ui/format';
import { traceSegments } from './model';

export interface TraceProps {
  label: string;
  unit: string;
  ts: unknown[];
  values: unknown[] | undefined;
  /** Converte o valor bruto para a unidade exibida (ex.: H/s -> TH/s). */
  scale?: (v: number) => number;
  digits?: number;
}

const W = 300;
const H = 56;
/**
 * Faixa vertical mínima: ±5% do valor central. Sem ela, 17,1–18,0 W ocupam o
 * gráfico inteiro e um ruído de medição parece uma oscilação grande.
 */
const MIN_SPAN_RATIO = 0.1;

/** Traço de um canal: só pontos medidos, quebra nos buracos, sem suavização. */
export function Trace({ label, unit, ts, values, scale = (v) => v, digits = 1 }: TraceProps) {
  const segs = traceSegments(ts, values).map((seg) => seg.map((p) => ({ t: p.t, v: scale(p.v) })));
  const all = segs.flat();
  if (all.length === 0) {
    return (
      <figure className="mc-trace mc-trace--empty">
        <figcaption className="mc-trace__head">
          <span className="mc-trace__label">{label}</span>
          <span className="mc-trace__last">—</span>
        </figcaption>
        <div className="mc-trace__none">sem pontos medidos</div>
      </figure>
    );
  }
  const t0 = all[0].t;
  const t1 = all[all.length - 1].t;
  const vs = all.map((p) => p.v);
  const min = Math.min(...vs);
  const max = Math.max(...vs);
  const mid = (min + max) / 2;
  const span = Math.max(max - min, Math.abs(mid) * MIN_SPAN_RATIO);
  const lo = mid - span / 2;
  const x = (t: number) => (t1 === t0 ? W / 2 : ((t - t0) / (t1 - t0)) * W);
  // Série constante: traço no meio da faixa, não colado no chão.
  const y = (v: number) => (span === 0 ? H / 2 : H - 4 - ((v - lo) / span) * (H - 8));
  const last = all[all.length - 1];
  const fmt = (v: number) => formatNumber(v, digits);
  return (
    <figure className="mc-trace">
      <figcaption className="mc-trace__head">
        <span className="mc-trace__label">{label}</span>
        <span className="mc-trace__last">
          {fmt(last.v)} <span className="mc-unit">{unit}</span>
        </span>
      </figcaption>
      <svg
        className="mc-trace__svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${label}: ${all.length} pontos, mínimo ${fmt(min)}, máximo ${fmt(max)}, último ${fmt(last.v)} ${unit}`}
      >
        <line className="mc-trace__grid" x1="0" x2={W} y1={H / 2} y2={H / 2} />
        {segs.map((seg, i) =>
          seg.length === 1 ? (
            <circle key={i} className="mc-trace__dot" cx={x(seg[0].t)} cy={y(seg[0].v)} r="1.5" />
          ) : (
            <polyline
              key={i}
              className="mc-trace__line"
              points={seg.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')}
            />
          ),
        )}
      </svg>
      <div className="mc-trace__scale">
        <span>mín {fmt(min)}</span>
        <span>máx {fmt(max)}</span>
        <span>{all.length} pts</span>
      </div>
    </figure>
  );
}
