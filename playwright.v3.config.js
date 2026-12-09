/**
 * CYPHER65 War Room — Playwright config for the v3 React shell (/v3).
 * ====================================================================
 * Run:  npm run test:e2e:v3   (builds web/ first, then runs this config)
 *
 * The suite boots its own poller-free Flask server (scripts/e2e_v3_server.py:
 * imports `app` without `__main__`, temp DB, test SECRET_KEY) and never
 * reuses an existing one, so it cannot attach to a server running pollers.
 * Every /api/* request is intercepted in the browser (tests/e2e-v3).
 */
import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
import { isCiEnabled } from './tests/e2e/support/ci-policy.js';

const isCI = isCiEnabled();
/** V3_SHOTS=1 adds the screenshot project (tests/e2e-v3/screenshot.spec.js); off by default. */
const withShots = process.env.V3_SHOTS === '1';
const PORT = Number(process.env.V3_E2E_PORT || 8777);
const BASE_URL = `http://127.0.0.1:${PORT}`;

function pythonBin() {
  if (process.env.E2E_PYTHON) return process.env.E2E_PYTHON;
  for (const candidate of ['venv/bin/python', '.venv/bin/python']) {
    if (existsSync(candidate)) return candidate;
  }
  return 'python3';
}

/** Chromium flags for the @webgl project (see the project comment below). */
function webglArgs() {
  if (process.env.V3_WEBGL_ARGS != null) return process.env.V3_WEBGL_ARGS.split(' ').filter(Boolean);
  if (process.platform === 'darwin') return ['--use-angle=metal', '--ignore-gpu-blocklist'];
  return ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
}

export default defineConfig({
  testDir: './tests/e2e-v3',
  outputDir: 'test-results-v3',
  timeout: 30000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: 'e2e-report-v3', open: 'never' }]],

  use: {
    baseURL: BASE_URL,
    headless: true,
    viewport: { width: 1440, height: 900 },
    actionTimeout: 10000,
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },

  webServer: {
    command: `${pythonBin()} scripts/e2e_v3_server.py ${PORT}`,
    url: `${BASE_URL}/api/healthz`,
    reuseExistingServer: false,
    timeout: 60000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
    stdout: 'ignore',
    stderr: 'pipe',
  },

  projects: [
    { name: 'chromium', grep: /@desktop/, use: { browserName: 'chromium' } },
    {
      name: 'mobile-chrome',
      grep: /@mobile/,
      use: { browserName: 'chromium', viewport: { width: 375, height: 812 } },
    },
    {
      // 3D fleet view (tests/e2e-v3/telemetry-3d.spec.js), only for @webgl specs so the
      // other projects keep the default GPU flags. macOS: real GPU through ANGLE/Metal.
      // Elsewhere: SwiftShader (software). Measured 2026-12-09: SwiftShader starves
      // requestAnimationFrame with the 3D scene (<1 frame/s), so Playwright's "stable"
      // checks time out there; Metal runs at 60 fps. Override with V3_WEBGL_ARGS.
      name: 'chromium-webgl',
      grep: /@webgl/,
      use: { browserName: 'chromium', launchOptions: { args: webglArgs() } },
    },
    ...(withShots ? [{ name: 'screenshot', grep: /@screenshot/, use: { browserName: 'chromium' } }] : []),
  ],
});
