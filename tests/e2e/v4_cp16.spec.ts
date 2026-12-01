import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { c, resetBackend, waitReady, tapGeo, isMobile, answerQuestion } from './helpers';

// V4 CP16: polity bubble -> free City Blitz / warm-up (R6-3) and the 6/6 passport ceremony (R6-4).
// Works on the mock and on `wrangler dev` (E2E_BASE_URL); /api/me/profile is stubbed with page.route for 6/6.
const UDINE = { lat: 46.0626, lng: 13.2348 }; // inside Republic of Venice (Q4948) in the 1475–1481 epoch
const CAGLIARI = { lat: 39.22, lng: 9.12 }; // Crown of Aragon (Q204920) in 1478: not mapped
const VENICE_BTN = () => c('map.bubble_blitz_tpl', { name: c('blitz.name.venice'), stops: c('blitz.rounds_badge') });

test.beforeEach(async ({ request }) => resetBackend(request));

async function noHorizontalScroll(page: Page) {
  const r = await page.evaluate(() => {
    const el = document.scrollingElement || document.documentElement;
    return { sw: el.scrollWidth, cw: el.clientWidth, bw: document.body.scrollWidth };
  });
  expect(r.sw, 'document scrollWidth').toBeLessThanOrEqual(r.cw + 1);
  expect(r.bw, 'body scrollWidth').toBeLessThanOrEqual(r.cw + 1);
}

// Pan the point to the map centre first (as a player would), so bottom sheets / chips at 390 px never cover it.
async function tapCentered(page: Page, info: TestInfo, lat: number, lng: number) {
  await page.evaluate(([la, ln]) => (window as any).ppApp.centerOn(la, ln, 2), [lat, lng]);
  await page.waitForTimeout(150);
  await tapGeo(page, info, lat, lng);
}

async function expectVeniceButton(page: Page, info: TestInfo) {
  await expect(page.locator('#bubble .bubble-name')).toHaveText('Republic of Venice');
  const btn = page.locator('#bubble-blitz');
  await expect(btn).toBeVisible();
  await expect(btn).toHaveText(VENICE_BTN());
  expect(await btn.evaluate((el) => el.tagName)).toBe('BUTTON');
  await expect(btn).toHaveAttribute('type', 'button');
  expect(await page.locator('#bubble a').getAttribute('rel')).toBe('noopener noreferrer'); // still exactly one <a>
  await expect(page.locator('#bubble .bubble-attr')).toHaveText(c('legal.attr_cliopatria'));
  const box = (await btn.boundingBox())!;
  const bub = (await page.locator('#bubble').boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeLessThanOrEqual(bub.x + bub.width + 0.5);
  expect(await btn.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  if (isMobile(info)) await noHorizontalScroll(page);
}

test('CP16 home: Venice bubble -> #bubble-blitz -> /q/city-venice; unmapped Crown of Aragon has none', async ({ page }, info) => {
  await page.goto('/');
  await waitReady(page);
  await expect(page.locator('#layer-polities')).toHaveAttribute('data-year', '1478');
  await tapCentered(page, info, CAGLIARI.lat, CAGLIARI.lng);
  await expect(page.locator('#bubble')).toBeVisible();
  await expect(page.locator('#bubble .bubble-name')).toHaveText('Crown of Aragon');
  await expect(page.locator('#bubble-blitz')).toHaveCount(0);
  await tapCentered(page, info, UDINE.lat, UDINE.lng);
  await expectVeniceButton(page, info);
  await page.locator('#bubble-blitz').click();
  await expect(page).toHaveURL(/\/q\/city-venice$/);
  await expect(page.locator('#bubble')).toBeHidden();
});

test('CP16 atlas /italy?y=1478 and /zh/italy: bubble button, 390 px, zh path keeps the prefix', async ({ page }, info) => {
  await page.goto('/italy?y=1478');
  await waitReady(page);
  await expect(page.locator('#layer-polities')).toHaveAttribute('data-year', '1478');
  await tapCentered(page, info, UDINE.lat, UDINE.lng);
  await expectVeniceButton(page, info);
  await page.goto('/zh/italy?y=1478');
  await waitReady(page);
  await expect(page.locator('#layer-polities')).toHaveAttribute('data-year', '1478');
  await tapCentered(page, info, UDINE.lat, UDINE.lng);
  const btn = page.locator('#bubble-blitz');
  await expect(btn).toHaveText('玩「威尼斯」· 5 题');
  if (isMobile(info)) await noHorizontalScroll(page);
  await btn.click();
  await expect(page).toHaveURL(/\/zh\/q\/city-venice$/);
});

test('CP16 no spoilers: a revealed question mid-run opens the bubble without #bubble-blitz', async ({ page }, info) => {
  await page.goto('/daily');
  await waitReady(page);
  await answerQuestion(page, info, 0);
  await expect(page.locator('#btn-next')).toBeVisible();
  // Pick a spot whose polity in the revealed year maps to a route, so the absence is due to the gate.
  const spot = await page.evaluate(() => {
    const app = (window as any).ppApp;
    const cands = [[45.44, 12.0], [42.9, 12.6], [40.85, 14.27], [43.77, 11.25], [44.4, 8.93], [45.46, 9.19], [38.12, 13.36]];
    for (const [lat, lng] of cands) {
      const p = app.polityAt({ lat, lng });
      if (p && (window as any).PP_polityBlitzSlug(app.pack, p.q)) return { lat, lng, q: p.q, finished: app.challenge.finished };
    }
    return null;
  });
  expect(spot, 'a mapped polity is on the map').not.toBeNull();
  expect(spot!.finished).toBe(false);
  await tapCentered(page, info, spot!.lat, spot!.lng);
  await expect(page.locator('#bubble')).toBeVisible();
  await expect(page.locator('#bubble-blitz')).toHaveCount(0);
});

test('CP16 guided tour: no #bubble-blitz at step 0 or after the warm-up (mode tour)', async ({ page }, info) => {
  await page.goto('/q/italy-warmup');
  await waitReady(page);
  await expect(page.locator('#tour-landing')).toHaveAttribute('data-step', '0');
  await tapGeo(page, info, UDINE.lat, UDINE.lng); // Venice = warm-up target 1
  await expect(page.locator('#tour-landing')).toHaveAttribute('data-step', '1');
  await expect(page.locator('#bubble-blitz')).toHaveCount(0);
  await tapGeo(page, info, 42.9, 12.6); // Papal States
  await expect(page.locator('#tour-landing')).toHaveAttribute('data-step', 'done');
  expect(await page.evaluate(() => (window as any).ppApp.mode)).toBe('tour');
  await tapGeo(page, info, UDINE.lat, UDINE.lng);
  await expect(page.locator('#bubble .bubble-name')).toHaveText('Republic of Venice');
  await expect(page.locator('#bubble-blitz')).toHaveCount(0);
});

const CITY = { 'city-rome': 3100, 'city-florence': 2800, 'city-venice': 4100, 'city-south': 2500, 'city-north': 3300 };

async function homeWithStamps(page: Page, serverStamps: string[]) {
  await page.addInitScript((blitz) => {
    localStorage.setItem('pp.blitz', JSON.stringify(blitz));
    (window as any).__copied = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { (window as any).__copied.push(s); } }, configurable: true });
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
  }, CITY);
  await page.route('**/api/me/profile', (r) => (r.request().method() === 'GET'
    ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ alias_id: null, figurine: null, home_city: null, stamps: serverStamps, stamp_best: {} }) })
    : r.continue()));
  await page.goto('/');
  await waitReady(page);
  await expect.poll(() => page.evaluate(() => Boolean((window as any).PP_PRIDE))).toBe(true);
  await expect(page.locator('#home-passport')).toBeVisible();
}

test('CP16 passport 6/6: .is-complete, #passport-complete, full share text; 390 px', async ({ page }, info) => {
  await homeWithStamps(page, ['italy-warmup']);
  const pass = page.locator('#home-passport');
  await expect(pass.locator('li[data-done="1"]')).toHaveCount(6);
  await expect(pass).toHaveClass(/\bis-complete\b/);
  await expect(pass.locator('#passport-count')).toHaveText(c('pride.passport_count_tpl', { done: 6, n: 6 }));
  const done = pass.locator('#passport-complete');
  await expect(done).toBeVisible();
  await expect(done).toHaveText(c('pride.passport_complete'));
  await expect(done).toHaveAttribute('role', 'status');
  // Order: stamps list, ceremony line, share button.
  expect(await pass.evaluate((el) => [...el.children].map((x) => x.id || x.className))).toEqual(
    expect.arrayContaining(['passport-complete', 'passport-share']));
  expect(await pass.evaluate((el) => {
    const ids = [...el.children].map((x) => x.id || x.className);
    return ids.indexOf('pr-stamps') < ids.indexOf('passport-complete') && ids.indexOf('passport-complete') + 1 === ids.indexOf('passport-share');
  })).toBe(true);
  expect(await done.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12);
  expect(await done.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await pass.locator('#passport-share').click();
  await expect.poll(() => page.evaluate(() => (window as any).__copied.length)).toBe(1);
  const origin = new URL(page.url()).origin;
  const text = await page.evaluate(() => (window as any).__copied[0] as string);
  expect(text).toBe(c('pride.passport_share_full_tpl', { who: '', done: 6, n: 6, url: `${origin}/` }));
  expect(text).not.toContain('{');
  if (isMobile(info)) await noHorizontalScroll(page);
  if (process.env.V4_SHOTS_DIR) {
    await pass.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.V4_SHOTS_DIR}/${info.project.name}-cp16-passport-full.png` });
  }
});

test('CP16 passport 5/6: no ceremony, normal share text', async ({ page }) => {
  await homeWithStamps(page, []);
  const pass = page.locator('#home-passport');
  await expect(pass.locator('li[data-done="1"]')).toHaveCount(5);
  await expect(pass).not.toHaveClass(/\bis-complete\b/);
  await expect(pass.locator('#passport-complete')).toHaveCount(0);
  await pass.locator('#passport-share').click();
  await expect.poll(() => page.evaluate(() => (window as any).__copied.length)).toBe(1);
  const origin = new URL(page.url()).origin;
  expect(await page.evaluate(() => (window as any).__copied[0])).toBe(c('pride.passport_share_tpl', { who: '', done: 5, n: 6, url: `${origin}/` }));
});
