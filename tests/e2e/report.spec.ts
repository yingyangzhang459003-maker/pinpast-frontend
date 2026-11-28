import { test, expect } from '@playwright/test';
import { c, resetBackend, waitReady } from './helpers';

test.beforeEach(async ({ request }) => resetBackend(request));

const ITEM = 'fx-009';

test('five different players report the same item → it is pulled from /api/atlas/events', async ({ browser }, info) => {
  let lastPulled = null;
  for (let i = 0; i < 5; i++) {
    const ctx = await browser.newContext({ ...info.project.use });
    const page = await ctx.newPage();
    await page.goto('/italy?y=1478');
    await waitReady(page);
    const pin = page.locator(`#layer-events [data-event-id="${ITEM}"]`);
    await expect(pin).toBeAttached();
    await pin.click();
    const card = page.locator('#atlas-card .learn-card');
    await card.locator('.card-report').click();
    const resP = page.waitForResponse((r) => r.url().includes('/api/report'));
    await card.locator('[data-reason="wrong_place"]').click();
    const res = await (await resP).json();
    lastPulled = res.pulled;
    await expect(card.locator('.report-thanks')).toHaveText(c('card.report_thanks'));
    await expect(card.locator('.card-report')).toBeDisabled();
    if (i < 4) expect(res.pulled).toBe(false);
    await ctx.close();
  }
  expect(lastPulled).toBe(true);
  const ctx = await browser.newContext({ ...info.project.use });
  const page = await ctx.newPage();
  await page.goto('/italy?y=1478');
  await waitReady(page);
  const ev = await page.evaluate(async () => (await (await fetch('/api/atlas/events?pack=italy&from=1470&to=1490')).json()).events.map((e: any) => e.item_id));
  expect(ev).not.toContain(ITEM);
  expect(ev.length).toBeGreaterThan(0);
  await expect(page.locator(`#layer-events [data-event-id="${ITEM}"]`)).toHaveCount(0);
  await ctx.close();
});
