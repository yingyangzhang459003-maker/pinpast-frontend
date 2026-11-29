import { test, expect } from '@playwright/test';
import { c, resetBackend, waitReady, playRun, READ_WAIT_MS } from './helpers';

test.beforeEach(async ({ request }) => resetBackend(request));

test('Warmup is free, 5 questions with 20 s reading each finish within 4 minutes, result buttons in fixed order', async ({ page }, info) => {
  test.setTimeout(320_000);
  await page.goto('/q/italy-warmup');
  await waitReady(page);
  const t0 = Date.now();
  await page.locator('#tour-skip').click(); // V1.1: tour landing; the 1478 warm-up is optional
  const { finish } = await playRun(page, info, READ_WAIT_MS);
  const elapsed = Date.now() - t0;
  test.info().annotations.push({ type: 'elapsed_ms', description: String(elapsed) });
  expect(elapsed).toBeLessThanOrEqual(4 * 60_000);
  const ids = await page.locator('#result .result-actions').first().locator('> *').evaluateAll((els) => els.map((e) => e.id));
  expect(ids).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);
  await expect(page.locator('#btn-buddy')).toHaveText(c('result.btn_buddy'));
  await expect(page.locator('#btn-calendar')).toHaveText(c('result.btn_calendar'));
  await expect(page.locator('#btn-map')).toHaveText(c('result.btn_map_tpl', { year: finish.atlas_year }));
  await expect(page.locator('#result h1')).toContainText(c('result.kind.warmup'));
});
