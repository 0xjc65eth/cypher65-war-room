/**
 * CYPHER65 War Room — screenshots of the v3 Painel console (@screenshot).
 *
 * Not part of the default run: the "screenshot" project exists only when
 * V3_SHOTS=1 (playwright.v3.config.js), and the other projects grep their own
 * tags. Run:
 *   npm --prefix web run build
 *   V3_SHOTS=1 npx playwright test -c playwright.v3.config.js --project=screenshot
 * Output: $SHOT_DIR (default test-results/shots)/painel-console.png and
 * painel-console-375.png. Google Fonts is aborted by the net guard, so the
 * images use the fallback fonts. Fixture values are test data only.
 */
import { join } from 'node:path';
import { expect, test } from './support/net.js';

const SHOT_DIR = process.env.SHOT_DIR || 'test-results/shots';

const SIZES = [
  { file: 'painel-console.png', width: 1440, height: 900 },
  { file: 'painel-console-375.png', width: 375, height: 812 },
];

test.describe('screenshots', { tag: '@screenshot' }, () => {
  for (const { file, width, height } of SIZES) {
    test(`/v3/painel/console ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/v3/painel/console');
      await expect(page.getByRole('table', { name: /Workers da pool/ })).toBeVisible();
      await expect(page.getByRole('banner').getByText('ao vivo')).toBeVisible();
      await page.screenshot({ path: join(SHOT_DIR, file), fullPage: true });
    });
  }
});
