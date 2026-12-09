// Seções do v3 já migradas. Toda outra seção do registry mostra PendingSection.
import type { ComponentType } from 'react';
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

export function SectionView({ module, section }: { module: Module; section: Section }) {
  const View = VIEWS[`${module.id}/${section.id}`];
  return View ? <View /> : <PendingSection module={module} section={section} />;
}
