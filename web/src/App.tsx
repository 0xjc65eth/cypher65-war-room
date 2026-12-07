import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Shell } from './shell/Shell';

/** Rotas relativas ao basename "/v3" (URLs no navegador: /v3/painel, /v3/alertas/eventos...). */
export function AppRoutes() {
  return (
    <Routes>
      <Route index element={<Navigate to="/painel" replace />} />
      <Route path=":moduleId/:sectionId?" element={<Shell />} />
      <Route path="*" element={<Shell />} />
    </Routes>
  );
}

export default function App() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <BrowserRouter basename="/v3">
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
