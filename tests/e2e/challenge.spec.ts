import { test, expect } from '@playwright/test';
import { c, resetBackend, waitReady, playRun } from './helpers';

test.beforeEach(async ({ request }) => resetBackend(request));

test('A finishes warmup → B plays /c/{code} → compare text; A sees B on the board', async ({ browser, page }, info) => {
  await page.goto('/q/italy-warmup');
  await waitReady(page);
  await page.locator('#tour-skip').click(); // V1.1: tour landing; the 1478 warm-up is optional
  const a = await playRun(page, info);
  const code = await page.locator('#result').getAttribute('data-challenge-code');
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);

  const ctxB = await browser.newContext({ ...info.project.use });
  const pageB = await ctxB.newPage();
  await pageB.goto(`/c/${code}`);
  await waitReady(pageB);
  await expect(pageB.locator('.challenge-landing h1')).toHaveText(c('challenge.landing_title'));
  await expect(pageB.locator('.challenge-landing')).toContainText(c('challenge.landing_sub_tpl', { score: a.finish.total }));
  await pageB.locator('#challenge-accept').click();
  const b = await playRun(pageB, info);
  const compare = b.finish.challenge_compare;
  expect(compare.from_total).toBe(a.finish.total);
  await expect(pageB.locator('#compare')).toHaveAttribute('data-outcome', compare.outcome);
  await expect(pageB.locator('#compare')).toContainText(c(`challenge.compare_${compare.outcome}`));

  await page.goto(`/c/${code}`);
  await waitReady(page);
  await expect(page.locator('#friend-board')).toContainText(c('challenge.friend_row_tpl', { score: b.finish.total, emoji: b.finish.emoji }));
  await ctxB.close();
});
