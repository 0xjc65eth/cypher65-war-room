// Modelo de "Agente local / Tailscale" (somente leitura). Origem no legado:
// templates/dashboard.html#remote-panel, renderTailscale e
// renderRemoteOnboarding em static/src/49-axe-fleet.js. Fontes:
// /api/tailscale (app.py api_tailscale) e /api/axe-fleet/remote/onboarding
// (axe_fleet/routes.py remote_onboarding).
import { toUnixSeconds } from '../../ui/format';
import type { RemoteOnboarding, TailscaleStatus } from './api';

export type Tone = 'neutral' | 'healthy' | 'critical';

export interface Detail {
  label: string;
  value: string | null;
}

export interface TailscaleModel {
  badge: string;
  tone: Tone;
  statusText: string;
  details: Detail[];
  checkedAtSec: number | null;
  health: { label: string; value: string | null; tone: Tone }[];
}

/** Mensagens conhecidas do adaptador (services/tailscale_adapter.py) em pt-BR. */
const ERROR_TEXT: Record<string, string> = {
  'Tailscale CLI not found on this host': 'CLI do Tailscale não encontrada no host',
  'tailscale is not running or not connected': 'Tailscale não está rodando ou não está conectado',
};

export function buildTailscale(d: TailscaleStatus | undefined): TailscaleModel | null {
  if (!d) return null;
  const checkedAtSec = toUnixSeconds(d.checked_at);
  if (!d.tailscale_installed) {
    return {
      badge: 'NÃO INSTALADO',
      tone: 'neutral',
      statusText: 'CLI do Tailscale não encontrada no host: instale para ter acesso remoto.',
      details: [
        { label: 'IP do host', value: null },
        { label: 'Hostname', value: null },
        { label: 'Tailnet', value: null },
        { label: 'Online desde', value: null },
      ],
      checkedAtSec,
      health: [
        { label: 'Host', value: 'local', tone: 'healthy' },
        { label: 'Tailscale', value: 'ausente', tone: 'critical' },
        { label: 'Miners', value: null, tone: 'neutral' },
        { label: 'Tomadas', value: null, tone: 'neutral' },
      ],
    };
  }
  const ok = d.connected === true;
  const err = typeof d.error === 'string' && d.error ? (ERROR_TEXT[d.error] ?? 'Tailscale não conectado') : 'Tailscale não conectado';
  const dns = typeof d.magic_dns_name === 'string' && d.magic_dns_name ? d.magic_dns_name.split('.').slice(1).join('.') : '';
  return {
    badge: ok ? 'CONECTADO' : 'DESCONECTADO',
    tone: ok ? 'healthy' : 'critical',
    statusText: ok ? 'Tailscale conectado: acesso remoto disponível.' : `${err}.`,
    details: [
      { label: 'IP do host', value: d.ip || null },
      { label: 'Hostname', value: d.hostname || null },
      { label: 'Tailnet', value: dns || null },
      { label: 'Online desde', value: d.online ? 'online' : d.last_seen || null },
    ],
    checkedAtSec,
    health: [
      { label: 'Host', value: 'local', tone: 'healthy' },
      { label: 'Tailscale', value: ok ? 'conectado' : 'offline', tone: ok ? 'healthy' : 'critical' },
      // O legado também não mede miners nem tomadas neste painel.
      { label: 'Miners', value: null, tone: 'neutral' },
      { label: 'Tomadas', value: null, tone: 'neutral' },
    ],
  };
}

export interface OnboardingModel {
  progress: string | null;
  steps: { id: string; label: string; done: boolean }[];
  scope: string[];
  limitations: string[];
}

export function buildOnboarding(d: RemoteOnboarding | undefined): OnboardingModel | null {
  if (!d) return null;
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && !!s) : []);
  return {
    progress: typeof d.progress === 'string' && d.progress ? d.progress : null,
    steps: (Array.isArray(d.steps) ? d.steps : [])
      .filter((s) => s && typeof s.id === 'string')
      .map((s) => ({ id: s.id, label: s.label || s.id, done: s.done === true })),
    scope: strings(d.scope),
    limitations: strings(d.limitations),
  };
}
