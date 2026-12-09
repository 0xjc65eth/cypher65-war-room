/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// O config roda no Node; declara só o que usa, sem depender de @types/node.
declare const process: { env: Record<string, string | undefined> };

export default defineConfig({
  base: '/v3/',
  plugins: [react()],
  // PostCSS inline vazio: evita a busca ascendente por postcss.config.js fora do repo (build independente da máquina).
  css: { postcss: { plugins: [] } },
  build: {
    // CSP /v3 e script-src 'self': sem script inline no build.
    modulePreload: { polyfill: false },
  },
  server: {
    proxy: {
      '/api': process.env.VITE_API_TARGET ?? 'http://127.0.0.1:8765',
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true,
  },
});
