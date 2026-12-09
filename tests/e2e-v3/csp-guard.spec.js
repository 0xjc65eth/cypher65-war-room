/**
 * CYPHER65 War Room — self-test of tests/e2e-v3/support/csp-guard.js.
 *
 * Proves the guard sees real violations under the Flask /v3 CSP (event and
 * console paths, across a navigation), so a green suite means "no violation",
 * not "guard blind". Each test empties the collected list at the end so the
 * guard's own teardown assertion passes. All /api/* answered locally; no
 * external request leaves the browser (the CSP blocks it before the network).
 */
import { test as base, expect } from '@playwright/test';
import { withCspGuard } from './support/csp-guard.js';

const test = withCspGuard(base).extend({
  isolatedNet: [
    async ({ page, baseURL }, use) => {
      const origin = new URL(baseURL).origin;
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith('/api/')) {
          return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"e2e"}' });
        }
        return route.continue();
      });
      await use();
    },
    { auto: true },
  ],
});

test.describe('csp-guard', { tag: '@desktop' }, () => {
  test('a página /v3 limpa não gera violação', async ({ page, csp }) => {
    const response = await page.goto('/v3/painel');
    expect(response.headers()['content-security-policy']).toContain("connect-src 'self'");
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(csp.all()).toEqual([]);
  });

  test('detecta connect-src, script-src e worker blob: — e sobrevive à navegação', async ({ page, csp }) => {
    await page.goto('/v3/painel');
    await page.evaluate(() => fetch('https://csp-guard.invalid/x').catch(() => null));
    await expect.poll(() => csp.violations.map((v) => v.effective)).toContain('connect-src');

    await page.goto('/v3/alertas'); // a lista vive no lado Node: não zera na navegação
    await page.evaluate(() => {
      const s = document.createElement('script');
      s.textContent = 'window.__inline = 1';
      document.head.appendChild(s);
      try {
        new Worker(URL.createObjectURL(new Blob(['1'], { type: 'text/javascript' })));
      } catch {
        /* bloqueado de forma síncrona em algumas versões */
      }
    });
    await expect
      .poll(() => csp.violations.map((v) => v.effective))
      .toEqual(expect.arrayContaining(['connect-src', 'script-src-elem', 'worker-src']));
    expect(csp.consoleErrors.length).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.__inline)).toBeUndefined();

    csp.violations.length = 0;
    csp.consoleErrors.length = 0;
  });
});
