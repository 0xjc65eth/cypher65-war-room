import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useFleetHealth } from '../api/fleet';
import { ALERTS_LIMIT, useAlertList } from '../alerts/api';
import { useSnapshot } from '../api/useSnapshot';
import { countStates } from '../mission/model';
import { SectionView } from '../modules/sections';
import { findSection } from '../nav/registry';
import { CommandPalette } from './CommandPalette';
import { ModuleNav, type NavBadge } from './ModuleNav';
import { SectionTabs, panelId, tabId } from './SectionTabs';
import { StatusBar } from './StatusBar';
import { StatusStrip } from './StatusStrip';
import { TopBar } from './TopBar';
import { sessionUsername } from './account';
import { ClockProvider } from './clock';
import { useMachines } from './useMachines';
import './Shell.css';

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

function scopeText(tenantScope: string | null | undefined, hasData: boolean): string {
  if (!hasData) return 'conta: —';
  if (!tenantScope) return 'conta: operador';
  // Servidor com contas e visitante sem login: nada desta conta é exibido.
  if (tenantScope === 'anonymous') return 'sem login · entre no painel';
  // O nome vem do token da sessão; sem ele, o id curto da conta.
  return `conta ${sessionUsername() ?? String(tenantScope).slice(0, 8)}`;
}

function NotFound() {
  return (
    <div className="notfound">
      <h1 className="main__title">Seção não encontrada</h1>
      <p>O endereço não corresponde a nenhum módulo desta interface.</p>
      <Link className="pending__link" to="/painel">
        Voltar ao painel
      </Link>
    </div>
  );
}

export function Shell() {
  const { moduleId = '', sectionId } = useParams();
  const { data, error, lastOkAtMs } = useSnapshot();
  const [cmdOpen, setCmdOpen] = useState(false);
  const cmdButtonRef = useRef<HTMLButtonElement>(null);
  const closeCommand = useCallback(() => {
    setCmdOpen(false);
    cmdButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key.toLowerCase() !== 'k' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (isEditable(e.target)) return;
      e.preventDefault();
      setCmdOpen(true);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const found = findSection(moduleId, sectionId);
  const connectionError = error != null;
  // Mesma query do MissionControl (react-query deduplica): a faixa compara máquinas com a pool.
  const fleet = useFleetHealth();
  const machines = useMachines();
  // Mesma consulta da página Alertas (limit=ALERTS_LIMIT, cache compartilhado).
  // No teto, a contagem é um piso: "200+", nunca um total inventado.
  const alerts = useAlertList();
  const badges: Record<string, NavBadge> = {};
  const alertCount = alerts.data?.alerts?.length ?? 0;
  if (alertCount > 0) {
    const atCap = alertCount >= ALERTS_LIMIT;
    badges.alertas = {
      count: alertCount,
      display: atCap ? `${ALERTS_LIMIT}+` : undefined,
      label: atCap ? `${ALERTS_LIMIT} ou mais alertas ativos` : `${alertCount} alertas ativos`,
      tone: 'down',
    };
  }
  if (fleet.data) {
    const c = countStates(fleet.data.device_health ?? []);
    const attention = c.warn + c.down;
    if (attention > 0)
      badges.equipamentos = { count: attention, label: `${attention} máquinas em atenção ou offline`, tone: 'warn' };
  }
  const scopeLabel = scopeText(data?.tenant_scope, data != null);

  // O relógio de 1 s fica no ClockProvider: só quem mostra idade redesenha a cada tick.
  return (
    <ClockProvider>
    <div className="shell">
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>
      <ModuleNav scopeLabel={scopeLabel} badges={badges} />
      <div className="shell__content">
      <TopBar
        module={found?.module}
        section={found?.section}
        snapshotTs={data?.ts}
        hasData={data != null}
        connectionError={connectionError}
        lastOkAtMs={lastOkAtMs}
        onOpenCommand={() => setCmdOpen(true)}
        commandButtonRef={cmdButtonRef}
      />
      <StatusStrip snapshot={data} connectionError={connectionError} machines={machines} />
        <main className="main" id="conteudo" tabIndex={-1}>
          {found ? (
            <>
              <h1 className="main__title">{found.module.label}</h1>
              <SectionTabs module={found.module} activeId={found.section.id} />
              <div
                className="main__panel"
                role="tabpanel"
                id={panelId(found.module.id, found.section.id)}
                aria-labelledby={tabId(found.module.id, found.section.id)}
                tabIndex={0}
              >
                <SectionView module={found.module} section={found.section} />
              </div>
            </>
          ) : (
            <NotFound />
          )}
        </main>
      </div>
      <StatusBar connected={error == null} hasData={data != null} scopeLabel={scopeLabel} />
      <CommandPalette open={cmdOpen} onClose={closeCommand} />
    </div>
    </ClockProvider>
  );
}
