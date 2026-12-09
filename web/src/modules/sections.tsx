// Seções do v3 já migradas. Toda outra seção do registry mostra PendingSection.
import { Suspense, lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { AlertsView } from '../alerts/AlertsView';
import { useSnapshot } from '../api/useSnapshot';
import { EnlaceFigure } from '../figures/EnlaceFigure';
import { MissionControl } from '../mission/MissionControl';
import type { Module, Section } from '../nav/registry';
import { useNowMs } from '../shell/clock';
import { PendingSection } from '../shell/PendingSection';
import { deriveStatus } from '../shell/status';
import { useMachines } from '../shell/useMachines';
import { PainelConsole, PainelCotacoes } from './painel/PainelConsole';

/** Figura do enlace: mesmas fontes e mesmo veredito da faixa de status. */
function Enlace() {
  const nowMs = useNowMs();
  const { data, error } = useSnapshot();
  const machines = useMachines();
  const status = deriveStatus(data, nowMs, { connectionError: error != null, machines });
  return <EnlaceFigure status={status} machines={machines} nowMs={nowMs} />;
}

function Console() {
  return (
    <>
      <Enlace />
      <PainelConsole />
    </>
  );
}

function Telemetria() {
  return <MissionControl nowMs={useNowMs()} />;
}

function Alertas() {
  return <AlertsView nowMs={useNowMs()} />;
}

const VIEWS: Record<string, ComponentType> = {
  'painel/console': Console,
  'painel/cotacoes': PainelCotacoes,
  'equipamentos/telemetria': Telemetria,
  'alertas/alertas': Alertas,
};

type ViewModule = { views: Record<string, ComponentType> };

/**
 * Seções migradas fora do bundle de entrada: cada módulo é um chunk próprio,
 * baixado só quando alguém abre uma seção dele. A chave tem de existir no
 * `views` do módulo (o teste de sections confere).
 */
const LAZY: Record<string, () => Promise<ViewModule>> = {
  'painel/estado': () => import('./painel/lazy'),
};

const lazyCache = new Map<string, LazyExoticComponent<ComponentType>>();

function lazyView(key: string): LazyExoticComponent<ComponentType> | null {
  const load = LAZY[key];
  if (!load) return null;
  let view = lazyCache.get(key);
  if (!view) {
    const section = key.slice(key.indexOf('/') + 1);
    view = lazy(() => load().then((m) => ({ default: m.views[section] })));
    lazyCache.set(key, view);
  }
  return view;
}

/** Chaves `módulo/seção` já migradas (estáticas + sob demanda). */
export const MIGRATED_KEYS: readonly string[] = [...Object.keys(VIEWS), ...Object.keys(LAZY)];

export function SectionView({ module, section }: { module: Module; section: Section }) {
  const key = `${module.id}/${section.id}`;
  const View = VIEWS[key];
  if (View) return <View />;
  const Lazy = lazyView(key);
  if (Lazy)
    return (
      <Suspense fallback={<p className="section-loading" role="status">Carregando seção…</p>}>
        <Lazy />
      </Suspense>
    );
  return <PendingSection module={module} section={section} />;
}
