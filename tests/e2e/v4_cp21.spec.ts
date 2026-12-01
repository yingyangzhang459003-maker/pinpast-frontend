import { test, expect, type Page, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { c, resetBackend, waitReady, tapGeo, isMobile } from './helpers';

// V4 CP21: R10-2(a) /q/city-* landing opens on the route camera (reset on leave), R10-1 solo "sign this score"
// CTA right before .secondary-row, saved in place (#result-identity, poster identity, /api/c from_profile),
// R10-5 a Daily reveal whose card names no ruler pulses no polity and shows the honest hidden-polity line.
// Works on the mock (dev clock 2026-12-01) and on `wrangler dev` (E2E_BASE_URL, dev clock 2026-12-03).
const VENICE = { lat: 45.4375, lng: 12.3358 };

test.beforeEach(async ({ request }, info) => {
  test.skip(isMobile(info), 'desktop project; the 390 px checks set the viewport themselves');
  await resetBackend(request);
});

function shot(name: string) {
  const dir = process.env.V4_SHOTS_DIR;
  if (!dir) return null;
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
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

const camK = (page: Page) => page.evaluate(() => (window as any).ppApp.camera.k);

test('R10-2(a) /q/city-venice landing opens on the Venice camera; Home resets it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await waitReady(page);
  const home = await page.evaluate(() => ({ ...(window as any).ppApp.camera }));
  await page.evaluate(() => (window as any).ppApp.navigate('/q/city-venice'));
  await expect(page.locator('#quest-start')).toBeVisible();
  await expect.poll(() => camK(page)).toBeGreaterThan(home.k + 1);
  expect(await page.evaluate(() => (window as any).ppApp._landingCam)).toBe(true);
  // Nothing from the item bank on the map before Start.
  expect(await page.locator('#layer-quiz').evaluate((g) => g.childElementCount)).toBe(0);
  const p = shot('cp21-venice-landing-390.png');
  if (p) await page.screenshot({ path: p });
  await page.evaluate(() => (window as any).ppApp.navigate('/'));
  await expect(page.locator('#view .home')).toBeVisible();
  await expect.poll(() => camK(page)).toBeCloseTo(home.k, 3);
  await expect.poll(() => page.evaluate(() => (window as any).ppApp.camera.x)).toBeCloseTo(home.x, 1);
});

test('R10-1 solo City Blitz Venice: sign CTA before .secondary-row, 390 px fits, save in place -> identity line, poster, /api/c', async ({ page, request }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/q/city-venice');
  await waitReady(page);
  const fin = await playVenice(page, info, request);
  const cta = page.locator('#pride-set-cta');
  await expect(cta).toBeVisible();
  await expect(cta).toHaveText(c('pride.sign_cta'));
  await expect(cta).toHaveAttribute('data-solo', '1');
  const pos = await page.evaluate(() => {
    const b = document.getElementById('pride-set-cta')!;
    return {
      parent: b.parentElement!.id,
      next: (b.nextElementSibling as HTMLElement).className,
      inActions: Boolean(b.closest('.result-actions')),
      row1: [...document.querySelector('#result .result-actions')!.children].map((x) => x.id),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  expect(pos).toEqual({ parent: 'result', next: 'result-actions secondary-row', inActions: false, row1: ['btn-buddy', 'btn-calendar', 'btn-map'], overflow: 0 });
  await cta.scrollIntoViewIfNeeded();
  const box = (await cta.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390.5);
  let p = shot('cp21-solo-cta-390.png');
  if (p) await page.screenshot({ path: p });

  await cta.click();
  const modal = page.locator('#pride-modal');
  await expect(modal).toBeVisible();
  await page.locator('#pride-fig-02').click();
  await page.locator('#pride-camp-florence').click();
  const putP = page.waitForResponse((r) => r.url().includes('/api/me/profile') && r.request().method() === 'PUT');
  await page.locator('#pride-save').click();
  expect((await putP).ok()).toBe(true);
  await expect(modal).toHaveCount(0);
  await expect(cta).toHaveCount(0);
  const line = page.locator('#result-identity');
  await expect(line).toBeVisible();
  await expect(line.locator('.camp-florence')).toHaveCount(1);
  await expect(line.locator('.pp-id')).toHaveAttribute('data-figurine', '02');
  expect(await page.evaluate(() => (document.getElementById('result-identity')!.nextElementSibling as HTMLElement).className)).toBe('result-actions secondary-row');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await expect(page).toHaveURL(/\/q\/city-venice$/);
  p = shot('cp21-solo-signed-390.png');
  if (p) { await line.scrollIntoViewIfNeeded(); await page.screenshot({ path: p }); }

  await page.locator('#btn-poster').click();
  await expect(page.locator('#poster-modal')).toBeVisible();
  const pinfo = await page.evaluate(() => (window as any).PP_QuizPoster.lastRenderInfo);
  expect(pinfo.identity).toBeTruthy();
  expect(pinfo.identity.figurine).toBe('02');
  expect(pinfo.identity.camp).toBe(c('pride.camps.florence'));
  await page.locator('#poster-close').click();

  const code = fin.challenge_code;
  expect(code).toBeTruthy();
  // Saved on the server for this session (page cookies).
  const me = await (await page.request.get('/api/me/profile')).json();
  expect((me.profile || me).home_city).toBe('florence');
  // The real Worker LEFT JOINs player_profile into /api/c at read time; the mock has no from_profile.
  if (process.env.E2E_BASE_URL) {
    const board = await (await page.request.get(`/api/c/${code}`)).json();
    expect(board.from_profile && board.from_profile.home_city).toBe('florence');
  }
  expect(errors).toEqual([]);
});

test('R10-5 Daily reveal: a card with no named ruler pulses no polity and says the sources disagree', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // Real Worker 2026-12-03 Q1 already hides the ruler; on the mock the reveal is made to match (polity hidden).
  let card: any = null;
  await page.route('**/api/guess', async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    const rv = body.reveal ?? body.error?.detail?.reveal;
    if (rv && rv.card && !process.env.E2E_BASE_URL) { rv.card.polity = null; rv.card.polity_feature = null; }
    card = rv && rv.card;
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/daily');
  await waitReady(page);
  await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', '0');
  await tapGeo(page, info, 45.1333, 10.0333);
  await expect(page.locator('#layer-quiz .guess-pin')).toHaveCount(1);
  await page.evaluate(() => {
    (window as any).__pulses = 0;
    new MutationObserver((ms) => ms.forEach((m) => {
      if ((m.target as Element).classList && (m.target as Element).classList.contains('is-answer-pulse')) (window as any).__pulses += 1;
    })).observe(document.getElementById('layer-polities')!, { subtree: true, attributes: true, attributeFilter: ['class'] });
  });
  await page.locator('#btn-confirm').click();
  await expect(page.locator('#layer-quiz .answer-pin')).toHaveCount(1);
  await page.waitForTimeout(1_500);
  expect(card).toBeTruthy();
  if (card.polity_feature) test.skip(true, 'this backend names the ruler for Q1; R10-5 hidden-polity path not reachable');
  expect(await page.evaluate(() => (window as any).__pulses)).toBe(0);
  await expect(page.locator('.is-answer-pulse')).toHaveCount(0);
  const hidden = page.locator('.card-polity.is-hidden-polity').nth(0);
  await expect(hidden).toHaveText(c('card.polity_hidden'));
  expect(errors).toEqual([]);
});
