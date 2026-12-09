import { useEffect, useRef } from 'react';
import { machinesHashing, type MachineReading, type StatusModel } from '../shell/status';
import { ENLACE_SVG } from './enlace.svg';
import './iso.css';
import './Figures.css';

/** O que a figura pode afirmar com as leituras atuais. Nada anima sem leitura ao vivo. */
export function enlaceState(status: StatusModel, machines: MachineReading | undefined, nowMs: number) {
  const rigLive = !status.lastKnown && machinesHashing(machines, nowMs);
  const poolLive = status.verdict === 'Minerando';
  return { rigLive, poolLive, flowing: rigLive && poolLive };
}

function side(value: { value: string; unit: string } | null, live: boolean, idle: string): string {
  if (!value) return 'sem leitura';
  return live ? `${value.value} ${value.unit}` : `${value.value} ${value.unit} · ${idle}`;
}

export function EnlaceFigure({
  status,
  machines,
  nowMs,
}: {
  status: StatusModel;
  machines: MachineReading | undefined;
  nowMs: number;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const { rigLive, poolLive, flowing } = enlaceState(status, machines, nowMs);

  // O SVG é estático (gerado no build); aqui só ligamos partes por atributo.
  useEffect(() => {
    const svg = stage.current?.querySelector('svg');
    if (!svg) return;
    const cable = svg.querySelector('[data-part="cable"]');
    const lamp = svg.querySelector('[data-part="lamp"] > .iso-solid');
    if (flowing) {
      cable?.setAttribute('data-flow', '');
      cable?.setAttribute('data-tone', 'lit');
    } else {
      cable?.removeAttribute('data-flow');
      cable?.setAttribute('data-tone', 'mid');
    }
    if (poolLive) lamp?.setAttribute('data-lit', '');
    else lamp?.removeAttribute('data-lit');
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const spin = rigLive && !still;
    // As pás são SMIL; pausar o SVG congela só elas.
    if (typeof svg.pauseAnimations === 'function') {
      if (spin) svg.unpauseAnimations();
      else svg.pauseAnimations();
    }
  }, [rigLive, poolLive, flowing]);

  const rigText = side(status.machineHashrate.value, rigLive, 'parado');
  const poolText = side(status.hashrate.value, poolLive, 'sem confirmação');
  const readout = `máquinas ${rigText} → pool ${poolText}`;

  return (
    <figure className="fig iso" data-rig={rigLive ? 'live' : 'idle'} data-pool={poolLive ? 'live' : 'idle'}>
      <div className="fig__plate">
        <div className="fig__corners" aria-hidden="true">
          <span data-corner="fig">FIG 01</span>
          <span data-corner="title">Enlace máquinas → pool</span>
          <span data-corner="hint">{flowing ? 'shares fluindo' : 'enlace em espera'}</span>
          <span data-corner="readout">{readout}</span>
        </div>
        <div
          ref={stage}
          className="fig__stage"
          role="img"
          aria-label={`Enlace das máquinas com a pool. ${readout}. ${status.verdict}.`}
          // SVG gerado no build a partir do kit Anatomy; sem dado do usuário.
          dangerouslySetInnerHTML={{ __html: ENLACE_SVG }}
        />
      </div>
      <figcaption className="fig__legend">
        <span className="fig__key" data-on={rigLive || undefined}>
          Ventoinhas giram com hashrate das máquinas ao vivo
        </span>
        <span className="fig__key" data-on={poolLive || undefined}>
          Lâmpada acende quando a pool vê o worker
        </span>
        <span className="fig__key" data-on={flowing || undefined}>
          Pulsos no cabo só com os dois lados ao vivo
        </span>
      </figcaption>
    </figure>
  );
}
