// Seções do módulo Análise (/v3/analise/*). Somente leitura: nenhuma ação
// do painel atual é executada aqui; onde há ação, o link leva ao painel atual.
import { useState } from 'react';
import { Link } from 'react-router';
import { buildHalving, buildPool, buildRede, buildTaxas, buildWorker } from './models';
import { buildCenarios, buildDiagnosticos, buildMarcos, buildParticipacao, MODES, type Gauge, type Mode } from './models2';
import { Frame, LegacyLink, Readings, Scoped } from './Frame';
import { Ranking } from './Ranking';

function Badge({ children, tone = 'neutral' }: { children: string; tone?: string }) {
  return (
    <span className="analise__badge" data-tone={tone}>
      {children}
    </span>
  );
}

function Empty({ children }: { children: string }) {
  return (
    <p className="painel__empty" role="status">
      {children}
    </p>
  );
}

export function Worker() {
  return (
    <Frame
      section="worker"
      title="Worker principal"
      badge={({ snap, nowSec }) => {
        const s = buildWorker(snap, nowSec).state;
        return s ? <Badge tone={s === 'MINERANDO' ? 'healthy' : 'warning'}>{s}</Badge> : null;
      }}
    >
      {(ctx) => {
        const m = buildWorker(ctx.snap, ctx.nowSec);
        if (m.scoped) return <Scoped section="worker" what="O worker principal" />;
        return (
          <>
            {m.empty ? <p className="painel__note">{m.empty}</p> : null}
            <Readings items={m.items} ctx={ctx} label="Telemetria do worker" />
          </>
        );
      }}
    </Frame>
  );
}

const SEV_TEXT: Record<string, string> = { crit: 'crítico', warn: 'atenção', gold: 'destaque', info: 'informativo' };

export function Diagnosticos() {
  return (
    <Frame
      section="diagnosticos"
      title="Diagnósticos"
      badge={() => <Badge>SOMENTE LEITURA</Badge>}
    >
      {(ctx) => {
        const m = buildDiagnosticos(ctx.snap);
        if (m.scoped) return <Scoped section="diagnosticos" what="O diagnóstico do Command Center" />;
        if (m.cards == null) return <Empty>Diagnósticos ausentes no snapshot: o servidor não os gerou nesta leitura.</Empty>;
        if (m.cards.length === 0)
          return <Empty>Sem diagnósticos: nenhuma condição real da telemetria disponível pede revisão agora.</Empty>;
        return (
          <>
            <p className="painel__note">
              {m.cards.length} diagnóstico{m.cards.length === 1 ? '' : 's'} · os cartões só orientam a investigação; nenhum comando é executado.
            </p>
            <ul className="analise__cards">
              {m.cards.map((c) => (
                <li key={c.id} className="analise__card" data-severity={c.severity}>
                  <span className="analise__card-sev">{SEV_TEXT[c.severity]}</span>
                  <strong className="analise__card-title">{c.title}</strong>
                  {c.message ? <span className="analise__card-msg">{c.message}</span> : null}
                  {c.route ? (
                    <Link className="painel__link analise__card-go" to={c.route}>
                      {c.action} →
                    </Link>
                  ) : (
                    <span className="analise__card-go">{c.action} · sem seção equivalente</span>
                  )}
                </li>
              ))}
            </ul>
          </>
        );
      }}
    </Frame>
  );
}

export function Pool() {
  return (
    <Frame
      section="pool"
      title="Pool"
      badge={({ snap, nowSec }) => {
        const t = buildPool(snap, nowSec).staleText;
        return t ? <Badge tone="warning">{`DESATUALIZADO · ${t}`}</Badge> : null;
      }}
    >
      {(ctx) => {
        const m = buildPool(ctx.snap, ctx.nowSec);
        const d = m.detection;
        return (
          <>
            {m.empty ? <p className="painel__note">{m.empty}</p> : null}
            {d ? (
              <dl className="analise__detect" data-accent={d.accent || undefined} aria-label="Pool detectada pelo ASIC">
                <div>
                  <dt>Pool</dt>
                  <dd>{d.provider}</dd>
                  <dd className="analise__sub">{d.providerSub}</dd>
                </div>
                <div>
                  <dt>Cadeia</dt>
                  <dd>{d.chain}</dd>
                  <dd className="analise__sub">{d.chainSub}</dd>
                </div>
                <div>
                  <dt>Fonte</dt>
                  <dd>{d.sourceLabel}</dd>
                  <dd className="analise__sub">{d.sourceSub}</dd>
                </div>
              </dl>
            ) : null}
            <Readings items={m.items} ctx={ctx} label="Estatísticas da pool" />
          </>
        );
      }}
    </Frame>
  );
}

export function Rede() {
  return (
    <Frame section="rede" title="Rede Bitcoin">
      {(ctx) => <Readings items={buildRede(ctx.snap).items} ctx={ctx} label="Rede e cotações" />}
    </Frame>
  );
}

export function Halving() {
  return (
    <Frame
      section="halving"
      title="Halving"
      badge={({ snap }) => {
        const e = buildHalving(snap).epoch;
        return e ? <Badge>{`época ${e}`}</Badge> : null;
      }}
    >
      {(ctx) => {
        const m = buildHalving(ctx.snap);
        return (
          <>
            {m.empty ? <p className="painel__note">{m.empty}</p> : null}
            <Readings items={m.items} ctx={ctx} label="Halving" />
          </>
        );
      }}
    </Frame>
  );
}

export function Taxas() {
  return (
    <Frame section="taxas" title="Taxas (sat/vB)">
      {(ctx) => {
        const m = buildTaxas(ctx.snap);
        return (
          <>
            {m.empty ? <p className="painel__note">{m.empty}</p> : null}
            <Readings items={m.items} ctx={ctx} label="Taxas do mempool" />
          </>
        );
      }}
    </Frame>
  );
}

export function Cenarios() {
  const [mode, setMode] = useState<Mode>('pool');
  return (
    <Frame section="cenarios" title="Cenários / estimativas" badge={() => <Badge tone="warning">MODELO</Badge>}>
      {(ctx) => {
        const m = buildCenarios(ctx.snap, mode);
        if (m.status === 'scoped') return <Scoped section="cenarios" what="O cenário econômico" />;
        return (
          <>
            <p className="painel__note">
              Cenários de entradas constantes, não promessa de ganho nem pagamento da pool. Os resultados reais variam com a sorte da
              mineração, taxas, preço, tempo online e dificuldade.
            </p>
            <p className="analise__cost" data-configured={m.cost.configured}>
              Custo lido da configuração: <strong>{m.cost.text}</strong>
              {m.share ? <> · participação do worker na rede: {m.share} %</> : null}
              {m.feeInfo ? <> · {m.feeInfo}</> : null} · <LegacyLink section="cenarios" text="Fazer isso no painel atual (configurar custo)" />
            </p>
            {m.status !== 'ok' ? (
              <Empty>{`Sem cenário: ${m.reason}.`}</Empty>
            ) : (
              <>
                <div className="analise__modes" role="group" aria-label="Modo do cenário">
                  {MODES.map((x) => (
                    <button key={x.id} type="button" className="analise__mode" aria-pressed={mode === x.id} onClick={() => setMode(x.id)}>
                      {x.label}
                    </button>
                  ))}
                </div>
                <Readings items={m.items} ctx={ctx} label="Cenário do modo selecionado" />
                {m.extra.length ? <Readings items={m.extra} ctx={ctx} label="Detalhes do modo" /> : null}
                <h3 className="analise__sub-heading">Por moeda (por dia)</h3>
                <Readings items={m.fiatRow} ctx={ctx} label="Cenário diário por moeda" />
                <p className="painel__note">
                  Premissas do modelo: hashrate constante, dificuldade constante, preço constante, custos e taxas configurados constantes.
                </p>
              </>
            )}
          </>
        );
      }}
    </Frame>
  );
}

const R = 50;
/** Arco semicircular (SVG por atributos, sem style) para 0–100 %. */
function arcPath(pct: number): string | null {
  const p = Math.min(100, Math.max(0, pct));
  if (p <= 0) return null;
  const a = Math.PI * (1 - p / 100);
  const x = 60 + R * Math.cos(a);
  const y = 60 - R * Math.sin(a);
  return `M 10 60 A ${R} ${R} 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`;
}

function GaugeView({ g }: { g: Gauge }) {
  const d = g.pct == null ? null : arcPath(g.pct);
  return (
    <figure className="analise__gauge" data-key={g.key}>
      <svg viewBox="0 0 120 68" className="analise__gauge-svg" aria-hidden="true" focusable="false">
        <path className="analise__gauge-track" d="M 10 60 A 50 50 0 0 1 110 60" />
        {d ? <path className="analise__gauge-fill" d={d} /> : null}
      </svg>
      <figcaption>
        <span className="analise__gauge-label">{g.label}</span>
        <span className="analise__gauge-value">
          {g.text ?? '—'}
          {g.text != null ? <span className="analise__gauge-unit"> %</span> : null}
        </span>
        <span className="analise__sub">{g.text == null ? 'sem valor no snapshot' : g.note}</span>
      </figcaption>
    </figure>
  );
}

export function Participacao() {
  return (
    <Frame section="participacao" title="Participação na rede">
      {(ctx) => {
        const m = buildParticipacao(ctx.snap);
        if (m.scoped) return <Scoped section="participacao" what="A participação do worker" />;
        return (
          <>
            {m.empty ? <p className="painel__note">{m.empty}</p> : null}
            <div className="analise__gauges">
              {m.gauges.map((g) => (
                <GaugeView key={g.key} g={g} />
              ))}
            </div>
            <p className="painel__note">Arcos em escala linear de 0 a 100 %: frações minúsculas ficam quase vazias, como são.</p>
          </>
        );
      }}
    </Frame>
  );
}

export function Marcos() {
  return (
    <Frame
      section="marcos"
      title="Marcos"
      badge={({ snap }) => {
        const l = buildMarcos(snap).marcos;
        return l ? <Badge>{`${l.length} atingido${l.length === 1 ? '' : 's'}`}</Badge> : null;
      }}
    >
      {(ctx) => {
        const m = buildMarcos(ctx.snap);
        if (m.scoped) return <Scoped section="marcos" what="A lista de marcos" />;
        if (m.marcos == null) return <Empty>Marcos ausentes no snapshot.</Empty>;
        if (m.marcos.length === 0)
          return <Empty>Nenhum marco atingido ainda: eles aparecem com shares, melhor share e tempo online reais.</Empty>;
        return (
          <ul className="analise__marcos">
            {m.marcos.map((x, i) => (
              <li key={`${x.label}-${i}`} className="analise__marco" data-tone={x.tone}>
                <span className="analise__marco-tier">{x.tier}</span>
                <span>{x.label}</span>
              </li>
            ))}
          </ul>
        );
      }}
    </Frame>
  );
}

export { Ranking };
