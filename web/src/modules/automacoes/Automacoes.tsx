// Assistente (módulo Automações), somente leitura. O chat com a IA envia a
// pergunta ao servidor (uma escrita) e, por isso, fica no painel atual:
// aqui só a explicação, o link e o contexto que o legado mostra ao lado do
// chat, mais o estado do Auto-Pilot. Armar o Auto-Pilot e ligar a execução
// autônoma também são ações: link para o painel atual.
import { useSnapshot } from '../../api/useSnapshot';
import { findSection, legacyHref } from '../../nav/registry';
import { useNowMs } from '../../shell/clock';
import { formatAge, freshness } from '../../telemetry/freshness';
import { Reading } from '../../ui/Reading';
import { buildContexto, sourceStatus } from './model';
import './Automacoes.css';

function legacy(sectionId: string): string {
  const f = findSection('automacoes', sectionId);
  return f ? legacyHref(f.section) : '/';
}

export function Assistente() {
  const nowMs = useNowMs();
  const { data, error } = useSnapshot();
  const status = sourceStatus(data, error);
  const lastKnown = error != null;
  const fresh = data ? freshness(data.ts, nowMs) : null;
  const m = data ? buildContexto(data) : null;
  const href = legacy('assistente');
  return (
    <div className="painel automacoes" data-section="assistente">
      <section className="painel__band" aria-labelledby="automacoes-assistente">
        <h2 className="painel__heading" id="automacoes-assistente">
          Assistente de mineração
        </h2>
        <div className="automacoes__explain">
          <p>
            O assistente responde perguntas sobre frota, probabilidade, mercado e métricas. Cada pergunta é enviada ao servidor, e o v3 é somente leitura:
            por isso a conversa continua no painel atual.
          </p>
          <p>
            <a className="painel__link" href={href}>
              Conversar com o assistente no painel atual
            </a>
          </p>
        </div>
      </section>

      <section className="painel__band" aria-labelledby="automacoes-contexto" aria-busy={status === 'loading'}>
        <h2 className="painel__heading" id="automacoes-contexto">
          Contexto que o assistente usa
        </h2>
        {fresh ? (
          <p className="automacoes__source" data-state={lastKnown ? 'stale' : fresh.state}>
            fonte: /api/snapshot · {formatAge(fresh.ageSec)} ·{' '}
            {lastKnown ? 'última leitura (o último poll falhou)' : fresh.state === 'live' ? 'ao vivo' : fresh.state === 'stale' ? 'desatualizado' : 'sem horário'}
          </p>
        ) : null}
        {m && data ? (
          <div className="painel__readings" role="group" aria-label="Contexto do assistente">
            {m.items.map((i) => (
              <Reading
                key={i.key}
                label={i.label}
                value={i.value}
                unit={i.unit}
                note={i.note}
                observedAtSec={data.ts}
                nowMs={nowMs}
                forceStale={i.forceStale}
                lastKnown={lastKnown}
              />
            ))}
          </div>
        ) : status === 'auth' ? (
          <p className="painel__empty" role="status">
            SEM AUTORIZAÇÃO · entre no painel com sua conta.{' '}
            <a className="painel__link" href="/">
              Entrar no painel
            </a>
          </p>
        ) : status === 'error' ? (
          <p className="painel__empty" role="alert">
            Não foi possível ler o snapshot. Nenhum valor é mostrado até a próxima leitura.
          </p>
        ) : (
          <p className="painel__empty" role="status">
            Carregando o snapshot…
          </p>
        )}
      </section>

      <section className="painel__band" aria-labelledby="automacoes-autopilot">
        <h2 className="painel__heading" id="automacoes-autopilot">
          Auto-Pilot
        </h2>
        {m ? (
          <p className="automacoes__armed" data-armed={m.armed == null ? 'unknown' : String(m.armed)} role="status">
            {m.armed == null
              ? m.scoped
                ? 'Estado do Auto-Pilot: — (dado do operador, não vem no snapshot desta conta)'
                : 'Estado do Auto-Pilot: — (o snapshot não trouxe o bloco do Auto-Pilot)'
              : m.armed
                ? 'ARMADO · as regras de automação podem executar ações dentro do orçamento'
                : 'DESARMADO · nenhuma regra executa ações sozinha'}
          </p>
        ) : null}
        <p className="painel__legacy">
          Armar ou desarmar o Auto-Pilot e ligar a execução autônoma são ações com confirmação por digitação.{' '}
          <a className="painel__link" href={href}>
            Fazer isso no painel atual
          </a>
        </p>
      </section>
    </div>
  );
}
