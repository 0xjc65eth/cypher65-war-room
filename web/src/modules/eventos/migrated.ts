// Seções de Eventos migradas para chunk sob demanda (ver modules/sections.tsx).
// Ficam no painel atual: terminal (só responde a comandos digitados) e logs
// (log local do navegador, sem fonte no backend).
export const MIGRATED = ['live-mining', 'graficos', 'shares', 'event-stream'] as const;
