import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useFleetHealth } from '../api/fleet';
import { ALERTS_LIMIT, useAlertList } from '../alerts/api';
import { useSnapshot } from '../api/useSnapshot';
import { countStates, newestTelemetryTs } from '../mission/model';
import { findSection } from '../nav/registry';
import { CommandPalette } from './CommandPalette';
import { ModuleNav, type NavBadge } from './ModuleNav';
import { MissionControl } from '../mission/MissionControl';
import { AlertsView } from '../alerts/AlertsView';
import { PendingSection } from './PendingSection';
import { SectionTabs, panelId, tabId } from './SectionTabs';
import { StatusBar } from './StatusBar';
import { StatusStrip } from './StatusStrip';
import { TopBar } from './TopBar';
import { deriveStatus } from './status';
import { sessionUsername } from './account';
import './Shell.css';

/** Relógio de 1 s: Reading só recalcula a idade ao renderizar. */
function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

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
  const nowMs = useNow();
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
  // Mesma query do MissionControl (react-query deduplica): a faixa compara máquinas com a pool.
  const fleet = useFleetHealth();
  // Sem máquinas na conta, a soma não é uma leitura: 0 H/s seria inventado.
  const machines = fleet.data?.device_health?.length
    ? {
        hs: fleet.data.fleet_stats?.total_hashrate_hs ?? null,
        observedAtSec: newestTelemetryTs(fleet.data.device_health ?? []),
      }
    : undefined;
  const status = deriveStatus(data, nowMs, { connectionError: error != null, machines });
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

  return (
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
        connectionError={error != null}
        lastOkAtMs={lastOkAtMs}
        nowMs={nowMs}
        onOpenCommand={() => setCmdOpen(true)}
        commandButtonRef={cmdButtonRef}
      />
      <StatusStrip model={status} nowMs={nowMs} />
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
                {found.module.id === 'equipamentos' && found.section.id === 'telemetria' ? (
                  <MissionControl nowMs={nowMs} />
                ) : found.module.id === 'alertas' && found.section.id === 'alertas' ? (
                  <AlertsView nowMs={nowMs} />
                ) : (
                  <PendingSection module={found.module} section={found.section} />
                )}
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
  );
}
