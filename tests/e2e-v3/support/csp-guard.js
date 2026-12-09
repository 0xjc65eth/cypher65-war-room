/**
 * CYPHER65 War Room — CSP guard for the v3 E2E specs (/v3).
 *
 * Only the Flask-served /v3 sends the strict CSP (services/security_headers.py
 * V3_BASE_CSP); Vite dev/preview do not. So this guard is the gate for
 * "works under the real policy": any CSP violation during a test fails it.
 *
 * Collected (Node side, so violations survive page navigations):
 * - every `securitypolicyviolation` event, reported through an exposed binding
 *   installed by addInitScript (bindings go over CDP, unaffected by the CSP);
 * - every console error whose text mentions "Content Security Policy"
 *   (Chromium logs these even when the event is not observable, e.g. workers).
 *
 * Usage: `const test = withCspGuard(base)` — adds an auto fixture `csp`
 * (`csp.violations`, `csp.consoleErrors`, `csp.all()`) and asserts in teardown
 * that `csp.all()` is empty. Not a spec file (no .spec.js suffix).
 */
const BINDING = '__e2eCspReport';

export async function installCspGuard(page) {
  const state = { violations: [], consoleErrors: [] };
  state.all = () => [...state.violations, ...state.consoleErrors.map((text) => ({ console: text }))];

  await page.exposeBinding(BINDING, ({ frame }, v) => {
    state.violations.push({ ...v, frame: frame?.url() ?? null });
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /Content Security Policy/i.test(msg.text())) state.consoleErrors.push(msg.text());
  });
  await page.addInitScript((binding) => {
    // Mirror kept for in-page checks (shell.spec cspViolations()).
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      const v = {
        directive: e.violatedDirective,
        effective: e.effectiveDirective,
        blocked: e.blockedURI,
        source: e.sourceFile || null,
        line: e.lineNumber || null,
        sample: e.sample || null,
        disposition: e.disposition,
      };
      window.__cspViolations.push(v);
      try {
        window[binding](v);
      } catch {
        /* binding not ready in this realm: the console listener still catches it */
      }
    });
  }, BINDING);
  return state;
}

/** Extends a Playwright `test` with the auto `csp` fixture that fails on any violation. */
export function withCspGuard(test) {
  return test.extend({
    csp: [
      async ({ page }, use) => {
        const state = await installCspGuard(page);
        await use(state);
        if (state.all().length) {
          throw new Error(`violações de CSP durante o teste:\n${JSON.stringify(state.all(), null, 2)}`);
        }
      },
      { auto: true },
    ],
  });
}
