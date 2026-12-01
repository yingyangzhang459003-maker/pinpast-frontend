import { test, expect, type Page, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, brand, c, resetBackend, waitReady, tapGeo, isMobile } from './helpers';

// V4 CP18: R7-1 the result title, share text and poster subtitle name the real route (City Blitz: Venice),
// R7-4 the /q list shows the played score pill on routes already played, and 390 px has no horizontal scroll.
// Works on the mock (dev clock 2026-12-01) and on `wrangler dev` (E2E_BASE_URL, dev clock 2026-12-03).
// Venice stops are all inside the city, so tapping the city centre is always a hit.
const VENICE = { lat: 45.4375, lng: 12.3358 };
const zh = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/italy/ui-copy.zh.json'), 'utf8'));
const fill = (tpl: string, v: Record<string, string | number>) => tpl.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));

test.beforeEach(async ({ request }, info) => {
  test.skip(isMobile(info), 'desktop project; the 390 px checks set the viewport themselves');
  await resetBackend(request);
});

async function captureInit(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    (window as any).__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (s: string) => { (window as any).__copied.push(s); } },
      configurable: true,
    });
    (window as any).__drawn = [];
    const orig = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (s: string, ...rest: any[]) {
      (window as any).__drawn.push(String(s));
      return (orig as any).call(this, s, ...rest);
    };
  });
}

async function noHorizontalScroll(page: Page) {
  const r = await page.evaluate(() => {
    const el = document.scrollingElement || document.documentElement;
    return { sw: el.scrollWidth, cw: el.clientWidth, bw: document.body.scrollWidth };
  });
  expect(r.sw, 'document scrollWidth').toBeLessThanOrEqual(r.cw + 1);
  expect(r.bw, 'body scrollWidth').toBeLessThanOrEqual(r.cw + 1);
}

async function playVenice(page: Page, info: TestInfo, request: any) {
  let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
  await page.locator('#quest-start').click();
  for (let i = 0; i < 5; i++) {
    if (i > 0) await page.locator('#btn-next').click();
    await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', String(i));
    clk += 10_000;
    await request.post('/api/dev/clock', { data: { now: clk } });
    await tapGeo(page, info, VENICE.lat, VENICE.lng);
    await expect(page.locator('#layer-quiz .guess-pin')).toHaveCount(1);
    const resP = page.waitForResponse((r) => r.url().includes('/api/guess') && r.request().method() === 'POST');
    await page.locator('#btn-confirm').click();
    await resP;
    await expect(page.locator('#btn-next')).toBeVisible();
  }
  const finP = page.waitForResponse((r) => r.url().includes('/api/finish'));
  await page.locator('#btn-next').click();
  const fin = await (await finP).json();
  await expect(page.locator('#result')).toBeVisible();
  return fin;
}

test('en City Blitz Venice: real route name in h1, share text and poster; /q shows the played pill; 390 px fits', async ({ page, request }, info) => {
  const shotsDir = process.env.V4_SHOTS_DIR;
  const shot = (tag: string) => (shotsDir ? page.screenshot({ path: `${shotsDir}/${info.project.name}-cp18-${tag}.png` }) : Promise.resolve());
  await captureInit(page);
  await page.goto('/q/city-venice');
  await waitReady(page);
  const fin = await playVenice(page, info, request);
  const route = c('og.route_city_tpl', { city: c('blitz.name.venice') });
  expect(route).toBe('City Blitz: Venice');

  const h1 = page.locator('#result h1');
  await expect(h1).toContainText(route);
  await expect(h1).not.toContainText(c('result.kind.quest'));
  const firstRow = await page.locator('#result .result-actions').first().locator('> *').evaluateAll((els) => els.map((e) => e.id));
  expect(firstRow).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);
  await shot('result');

  await page.locator('#btn-share').click();
  await expect(page.locator('#toast')).toHaveText(c('result.copied'));
  const shared = await page.evaluate(() => (window as any).__copied.at(-1));
  expect(shared).toContain(route);
  expect(shared).toContain(`${brand.base_url_dev}/c/${fin.challenge_code}`);

  await page.locator('#btn-poster').click();
  await expect(page.locator('#poster-modal')).toBeVisible();
  const pinfo = await page.evaluate(() => (window as any).PP_QuizPoster.lastRenderInfo);
  expect(pinfo.width).toBe(750);
  expect(pinfo.height).toBe(1000);
  expect(pinfo.layers.some((l: string) => /qr/i.test(l))).toBeFalsy();
  const dims = await page.locator('#poster-canvas').evaluate((cv: HTMLCanvasElement) => [cv.width, cv.height]);
  expect(dims).toEqual([750, 1000]);
  await expect.poll(() => page.evaluate(() => (window as any).__drawn.join('\n'))).toContain(route);
  await shot('poster');
  await page.keyboard.press('Escape');
  await expect(page.locator('#poster-modal')).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/q');
  await waitReady(page);
  const venice = page.locator('a.quest-link[href="/q/city-venice"]');
  await expect(venice).toBeVisible();
  const pill = venice.locator('.quest-played');
  await expect(pill).toHaveText(c('blitz.played_tpl', { score: fin.total }));
  await expect(pill).toHaveAttribute('data-score', String(fin.total));
  for (const slug of ['italy-warmup', 'city-rome']) await expect(page.locator(`a.quest-link[href="/q/${slug}"] .quest-played`)).toHaveCount(0);
  const fs12 = await pill.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(fs12).toBeGreaterThanOrEqual(12);
  const box = await pill.boundingBox();
  expect(box && box.x + box.width).toBeLessThanOrEqual(391);
  await noHorizontalScroll(page);
  await shot('q-390');
});

test('zh City Blitz Venice: 城市闪击：威尼斯 on the result; /zh/q shows the zh played pill at 390 px', async ({ page, request }, info) => {
  await captureInit(page);
  await page.goto('/zh/q/city-venice');
  await waitReady(page);
  const fin = await playVenice(page, info, request);
  const route = fill(zh.og.route_city_tpl, { city: zh.blitz.name.venice });
  expect(route).toBe('城市闪击：威尼斯');
  await expect(page.locator('#result h1')).toContainText(route);
  await expect(page.locator('#result h1')).not.toContainText(zh.result.kind.quest);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/zh/q');
  await waitReady(page);
  const pill = page.locator('a.quest-link[href$="/q/city-venice"] .quest-played');
  await expect(pill).toHaveText(fill(zh.blitz.played_tpl, { score: fin.total }));
  await expect(page.locator('a.quest-link[href$="/q/city-rome"] .quest-played')).toHaveCount(0);
  await noHorizontalScroll(page);
});
