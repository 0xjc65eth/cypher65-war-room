// Ícones de traço do protótipo D. Decorativos: o nome do módulo está sempre escrito ao lado.
const PATHS: Record<string, string> = {
  painel: 'M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z',
  carteira: 'M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 7l12-4v4M16 13h2',
  equipamentos: 'M3 4h18v6H3zM3 14h18v6H3zM7 7h.01M7 17h.01',
  eventos: 'M3 12h4l3-8 4 16 3-8h4',
  analise: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  modelos: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 3',
  'hash-market': 'M3 17l6-6 4 4 8-8M15 7h6v6',
  alugueis: 'M15 7a4 4 0 11-3.5 6L4 20.5V17h3v-3h3l1.5-1.5',
  alertas: 'M6 8a6 6 0 1112 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4',
  automacoes: 'M13 2L4 14h7l-1 8 9-12h-7z',
  administracao: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12a7 7 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14 3h-4l-.5 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 005 12a7 7 0 00.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2L10 21h4l.5-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6A7 7 0 0019 12z',
  documentacao: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
  aprender: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M8 7h7',
  suporte: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9a2.5 2.5 0 114 2c-.9.6-1.5 1.2-1.5 2.5M12 17h.01',
};

export function ModuleIcon({ id }: { id: string }) {
  const d = PATHS[id] ?? 'M4 4h16v16H4z';
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}
