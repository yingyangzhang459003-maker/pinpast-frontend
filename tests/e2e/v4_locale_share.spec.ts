import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, brand, resetBackend, waitReady, answerQuestion, isMobile, tapGeo } from './helpers';

// V4 CP9: every public link follows the UI language (/zh/c/CODE in the invite, the poster footer and the relay row),
// a /c/ landing in another language offers the visitor's own language and keeps the route, quest runs share the
// route's own invite line, and the generic invite stays challenge.invite_text_tpl with {url} only.

const zh = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/italy/ui-copy.zh.json'), 'utf8'));
const de = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/italy/ui-copy.de.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/italy/ui-copy.json'), 'utf8'));
const fill = (tpl: string, v: Record<string, string | number>) => tpl.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));

test.beforeEach(async ({ request }, info) => {
  test.skip(isMobile(info), 'desktop project only (390 px layout is covered by mobile.spec.ts)');
  await resetBackend(request);
});

function clock(request: any) {
  let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
  return async () => {
    clk += 10_000;
    await request.post('/api/dev/clock', { data: { now: clk } });
  };
}

async function finishRun(page: Page, info: any, tick: () => Promise<void>, at?: { lat: number; lng: number }) {
  for (let i = 0; i < 5; i++) {
    if (i > 0) await page.locator('#btn-next').click();
    await tick();
    if (!at) {
      await answerQuestion(page, info, i);
      continue;
    }
    await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', String(i));
    await tapGeo(page, info, at.lat, at.lng);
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

test('zh Daily: invite, poster footer and relay row use /zh/ links; /zh/c/ landing offers de and keeps the route', async ({ page, request }, info) => {
  await captureInit(page);
  await page.goto('/zh/daily');
  await waitReady(page);
  const fin = await finishRun(page, info, clock(request), { lat: 42.5, lng: 12.5 });
  const url = `${brand.base_url_dev}/zh/c/${fin.challenge_code}`;

  await page.locator('#btn-buddy').click();
  const invite = await page.evaluate(() => (window as any).__copied.at(-1));
  expect(invite).toBe(fill(zh.challenge.invite_text_tpl, { url }));
  expect(invite).not.toMatch(/\/zh\/zh\//);

  const next = page.locator('#result-next');
  await expect(next).toBeVisible();
  await expect(next).toHaveAttribute('data-slug', 'city-rome');
  await expect(next.locator('a')).toHaveText(fill(zh.result_next.city_tpl, { name: zh.blitz.name.rome }));
  const order = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('#result > *')].map((e) => e.id || e.className);
    return { next: ids.indexOf('result-next'), chr: ids.indexOf('result-chronicle'), actions: ids.lastIndexOf('result-actions secondary-row') };
  });
  expect(order.next).toBeGreaterThan(order.actions);
  expect(order.next).toBeLessThan(order.chr);
  const firstRow = await page.locator('#result .result-actions').first().locator('> *').evaluateAll((els) => els.map((e) => e.id));
  expect(firstRow).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);

  await page.locator('#btn-poster').click();
  await expect(page.locator('#poster-modal')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__drawn.join('\n'))).toContain(`${brand.domain}/zh/c/${fin.challenge_code}`);
  await page.keyboard.press('Escape');
  await expect(page.locator('#poster-modal')).toBeHidden();

  await next.locator('a').click();
  await expect(page).toHaveURL(/\/zh\/q\/city-rome$/);

  // A German visitor opens the Chinese link: banner in German, switching keeps /c/{code}.
  await page.context().addCookies([{ name: 'pp_lang', value: 'de', url: `${new URL(page.url()).origin}/` }]);
  await page.goto(`/zh/c/${fin.challenge_code}`);
  await waitReady(page);
  const banner = page.locator('#lang-banner[data-context="challenge"]');
  await expect(banner).toBeVisible();
  await expect(banner.locator('button.primary')).toHaveText(fill(de.i18n.banner_switch_tpl, { language: 'Deutsch' }));
  await banner.locator('button.primary').click();
  await expect(page).toHaveURL(new RegExp(`/de/c/${fin.challenge_code}$`));

  // Same language as the visitor: no banner. Dismissed: stays hidden for the session.
  await page.goto(`/de/c/${fin.challenge_code}`);
  await waitReady(page);
  await page.waitForTimeout(500);
  await expect(page.locator('#lang-banner')).toHaveCount(0);
  await page.goto(`/zh/c/${fin.challenge_code}`);
  await waitReady(page);
  await expect(banner).toBeVisible();
  await banner.locator('button.link').click();
  await expect(page.locator('#lang-banner')).toHaveCount(0);
  await page.reload();
  await waitReady(page);
  await page.waitForTimeout(500);
  await expect(page.locator('#lang-banner')).toHaveCount(0);
});

test('Quest run: #btn-buddy shares meta.invite_text with {score} / {url}; relay row points to the next unlit city', async ({ page, request }, info) => {
  await captureInit(page);
  const own = 'I scored {score} on the Florence City Blitz. Can you pin the same 5 stops closer? {url}';
  await page.route('**/api/quest/city-florence*', async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.meta = { ...(body.meta || {}), invite_text: own };
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/q/city-florence');
  await waitReady(page);
  await page.locator('#quest-start').click();
  const fin = await finishRun(page, info, clock(request), { lat: 43.77, lng: 11.25 });
  const url = `${brand.base_url_dev}/c/${fin.challenge_code}`;
  await page.locator('#btn-buddy').click();
  expect(await page.evaluate(() => (window as any).__copied.at(-1))).toBe(fill(own, { score: fin.total, url }));
  const next = page.locator('#result-next');
  await expect(next).toHaveAttribute('data-slug', 'city-venice');
  await expect(next.locator('a')).toHaveText(fill(en.result_next.city_tpl, { name: en.blitz.name.venice }));
  await expect(page.locator('#stamp-banner')).toBeVisible();
  const nextBeforeBanner = await page.evaluate(() => {
    const n = document.getElementById('result-next')!;
    const b = document.getElementById('stamp-banner')!;
    return Boolean(n.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(nextBeforeBanner).toBe(true);
});
