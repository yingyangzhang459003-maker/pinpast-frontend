import { test, expect } from '@playwright/test';
import { c, resetBackend, waitReady, playRun, brand } from './helpers';

test.beforeEach(async ({ request }) => resetBackend(request));

test('without Web Share the clipboard text follows result.share_text_tpl; poster is 750×1000 with no QR', async ({ page }, info) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
    (window as any).__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (s: string) => { (window as any).__copied.push(s); } },
      configurable: true,
    });
  });
  await page.goto('/daily');
  await waitReady(page);
  const { finish } = await playRun(page, info);
  const date = await page.evaluate(() => (window as any).ppApp.challenge.date);

  await page.locator('#btn-share').click();
  await expect(page.locator('#toast')).toHaveText(c('result.copied'));
  const url = `${brand.base_url_dev}/c/${finish.challenge_code}`;
  const expected = c('result.share_text_tpl', {
    kind_label: c('result.kind.daily5'), date, emoji: finish.emoji, total: finish.total, max: finish.max, url,
  });
  expect(await page.evaluate(() => (window as any).__copied.at(-1))).toBe(expected);

  await page.locator('#btn-buddy').click();
  expect(await page.evaluate(() => (window as any).__copied.at(-1))).toBe(c('challenge.invite_text_tpl', { url }));

  await page.locator('#btn-poster').click();
  await expect(page.locator('#poster-modal')).toBeVisible();
  const info2 = await page.evaluate(() => (window as any).PP_QuizPoster.lastRenderInfo);
  expect(info2.width).toBe(750);
  expect(info2.height).toBe(1000);
  expect(info2.layers).toContain('footer-link');
  expect(info2.layers.some((l: string) => /qr/i.test(l))).toBeFalsy();
  const dims = await page.locator('#poster-canvas').evaluate((cv: HTMLCanvasElement) => [cv.width, cv.height]);
  expect(dims).toEqual([750, 1000]);
  await expect(page.locator('#poster-save')).toHaveText(c('poster.save_btn'));
  const dl = page.waitForEvent('download');
  await page.locator('#poster-save').click();
  const file = await dl;
  expect(file.suggestedFilename()).toBe(`${brand.name}-${finish.run_id.replace(/:/g, '')}.png`);
  const png = await file.path().then((p) => require('node:fs').readFileSync(p));
  expect(png.readUInt32BE(16)).toBe(750);
  expect(png.readUInt32BE(20)).toBe(1000);
});
