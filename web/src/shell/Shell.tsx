import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useSnapshot } from '../api/useSnapshot';
import { findSection } from '../nav/registry';
import { CommandPalette } from './CommandPalette';
import { ModuleNav } from './ModuleNav';
import { PendingSection } from './PendingSection';
import { SectionTabs, panelId, tabId } from './SectionTabs';
import { StatusStrip } from './StatusStrip';
import { TopBar } from './TopBar';
import { ClockProvider } from './clock';
import './Shell.css';

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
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

  // O relógio de 1 s fica no ClockProvider: só TopBar, StatusStrip e leituras
  // com idade (useNowMs) redesenham a cada tick, não o Shell inteiro.
  return (
    <ClockProvider>
      <div className="shell">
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
        <StatusStrip snapshot={data} connectionError={connectionError} />
        <div className="shell__body">
          <ModuleNav />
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
                  <PendingSection module={found.module} section={found.section} />
                </div>
              </>
            ) : (
              <NotFound />
            )}
          </main>
        </div>
        <CommandPalette open={cmdOpen} onClose={closeCommand} />
      </div>
    </ClockProvider>
  );
}
