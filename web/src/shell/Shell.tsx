import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useSnapshot } from '../api/useSnapshot';
import { findSection } from '../nav/registry';
import { CommandPalette } from './CommandPalette';
import { ModuleNav } from './ModuleNav';
import { MissionControl } from '../mission/MissionControl';
import { AlertsView } from '../alerts/AlertsView';
import { PendingSection } from './PendingSection';
import { SectionTabs, panelId, tabId } from './SectionTabs';
import { StatusBar } from './StatusBar';
import { StatusStrip } from './StatusStrip';
import { TopBar } from './TopBar';
import { deriveStatus } from './status';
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
  return tenantScope ? `conta ${String(tenantScope).slice(0, 8)}` : 'conta: operador';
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
  const status = deriveStatus(data, nowMs, { connectionError: error != null });
  const scopeLabel = scopeText(data?.tenant_scope, data != null);

  return (
    <div className="shell">
      <ModuleNav scopeLabel={scopeLabel} />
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
        <main className="main">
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
