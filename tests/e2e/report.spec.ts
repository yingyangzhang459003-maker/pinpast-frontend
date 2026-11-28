import { test, expect } from '@playwright/test';
import { c, resetBackend, waitReady, isMobile, findAtlasWindowWithEvents } from './helpers';

test.beforeEach(async ({ request }) => resetBackend(request));

test('five different players report the same item → it is pulled from /api/atlas/events', async ({ browser, page }, info) => {
  await page.goto('/italy?y=1478');
  await waitReady(page);
  const win = await findAtlasWindowWithEvents(page, 2);
  const target = win.picked;

  let lastPulled = null;
  for (let i = 0; i < 5; i++) {
    const ctx = await browser.newContext({ ...info.project.use });
    const p = await ctx.newPage();
    await p.goto(`/italy?y=${target.year}`);
    await waitReady(p);
    const pin = p.locator(`#layer-events [data-event-id="${target.item_id}"]`);
    await expect(pin).toBeAttached();
    if (isMobile(info)) {
      await p.evaluate(([la, ln]) => (window as any).ppApp.centerOn(la, ln, 6), [target.lat, target.lng]);
    }
    await pin.click();
    const card = p.locator('#atlas-card .learn-card');
    await card.locator('.card-report').click();
    const resP = p.waitForResponse((r) => r.url().includes('/api/report'));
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
  const verifyPage = await ctx.newPage();
  await verifyPage.goto(`/italy?y=${target.year}`);
  await waitReady(verifyPage);
  const ev = await verifyPage.evaluate(async ([from, to]) => (await (await fetch(`/api/atlas/events?pack=italy&from=${from}&to=${to}`)).json()).events.map((e: any) => e.item_id), [win.from, win.to]);
  expect(ev).not.toContain(target.item_id);
  expect(ev.length).toBeGreaterThan(0);
  await expect(verifyPage.locator(`#layer-events [data-event-id="${target.item_id}"]`)).toHaveCount(0);
  await ctx.close();
});
