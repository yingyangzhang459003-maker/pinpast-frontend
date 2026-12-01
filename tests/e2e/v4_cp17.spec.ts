import { test, expect, type Page, type TestInfo, type Route } from '@playwright/test';
import { c, resetBackend, waitReady, isMobile } from './helpers';

// V4 CP17: R6-2 phase 2, honest pre-play streak line on home from GET /api/me/profile `streak`
// (existing D1 `streaks` row) and the client play date. Never a second line when #daily-note already shows it.
// Works on the mock (E2E_BASE_URL=http://127.0.0.1:4174) and on `wrangler dev` (E2E_BASE_URL):
// the profile response is fetched from the real backend and only `streak` is rewritten.

test.beforeEach(async ({ request }) => resetBackend(request));

function shooter(info: TestInfo) {
  const dir = process.env.V4_SHOTS_DIR;
  return (page: Page, tag: string) => (dir ? page.screenshot({ path: `${dir}/${info.project.name}-cp17-${tag}.png` }) : Promise.resolve());
}

async function noHorizontalScroll(page: Page) {
  const r = await page.evaluate(() => {
    const el = document.scrollingElement || document.documentElement;
    const s = document.getElementById('home-streak');
    return { sw: el.scrollWidth, cw: el.clientWidth, bw: document.body.scrollWidth, right: s ? s.getBoundingClientRect().right : 0 };
  });
  expect(r.sw, 'document scrollWidth').toBeLessThanOrEqual(r.cw + 1);
  expect(r.bw, 'body scrollWidth').toBeLessThanOrEqual(r.cw + 1);
  expect(r.right, '#home-streak inside the viewport').toBeLessThanOrEqual(r.cw + 1);
}

/** YYYY-MM-DD plus n calendar days (UTC arithmetic on a date-only string). */
function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Load home once as a returning player and read the date the app plays the Daily under. */
async function openHome(page: Page): Promise<string> {
  await page.addInitScript(() => localStorage.setItem('pp.tour_done.italy', '1'));
  await page.goto('/');
  await waitReady(page);
  return page.evaluate(() => (window as unknown as { ppApp: { playDate(): string } }).ppApp.playDate());
}

/** Rewrite only `streak` on the real GET /api/me/profile, then reload and wait for that response. */
async function reloadWithStreak(page: Page, streak: unknown) {
  await page.route('**/api/me/profile', async (r: Route) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const res = await r.fetch();
    const j = await res.json();
    j.streak = streak;
    await r.fulfill({ response: res, json: j });
  });
  const got = page.waitForResponse((r) => r.url().includes('/api/me/profile') && r.request().method() === 'GET');
  await page.reload();
  await waitReady(page);
  await got;
}

async function stubDailyPlayed(page: Page, streak: unknown) {
  await page.route('**/api/daily?*', async (r: Route) => {
    const res = await r.fetch();
    const j = await res.json();
    j.played = Object.assign({}, j.played || {}, { total: 812, streak });
    await r.fulfill({ response: res, json: j });
  });
}

test('keep: played yesterday -> pill link right after #home-identity, 44 px, >= 12 px, 390 px, opens /daily', async ({ page }, info) => {
  const shot = shooter(info);
  const today = await openHome(page);
  await reloadWithStreak(page, { cur: 4, best: 6, last_date: addDays(today, -1), shields: 0 });
  const el = page.locator('#home-streak');
  await expect(el).toHaveCount(1);
  await expect(el).toBeVisible();
  await expect(el).toHaveClass(/is-keep/);
  await expect(el).toHaveAttribute('href', '/daily');
  await expect(el).toHaveAttribute('data-cur', '4');
  await expect(el).toHaveText(c('pride.streak_keep_tpl', { n: 4 }));
  expect(await page.evaluate(() => document.getElementById('home-identity')!.nextElementSibling!.id)).toBe('home-streak');
  const m = await el.evaluate((n) => ({ h: n.getBoundingClientRect().height, fs: parseFloat(getComputedStyle(n).fontSize) }));
  expect(m.h).toBeGreaterThanOrEqual(44);
  expect(m.fs).toBeGreaterThanOrEqual(12);
  if (isMobile(info)) await noHorizontalScroll(page);
  await shot(page, 'home-keep');
  await el.click();
  await expect(page).toHaveURL(/\/daily$/);
});

test('keep with a shield: last played two days ago and shields 1 still shows keep', async ({ page }) => {
  const today = await openHome(page);
  await reloadWithStreak(page, { cur: 2, best: 2, last_date: addDays(today, -2), shields: 1 });
  await expect(page.locator('#home-streak.is-keep')).toHaveText(c('pride.streak_keep_tpl', { n: 2 }));
});

test('already played today: #daily-note carries the streak, #home-streak never appears', async ({ page }, info) => {
  const today = await openHome(page);
  await stubDailyPlayed(page, { cur: 4, best: 6, shield_used: false });
  await reloadWithStreak(page, { cur: 4, best: 6, last_date: today, shields: 0 });
  await expect(page.locator('#daily-note')).toHaveText(c('home.daily_done_streak_tpl', { score: 812, n: 4 }));
  await expect(page.locator('#home-identity')).toBeVisible();
  await page.waitForTimeout(300); // the profile callback runs right after the response; give it a beat before asserting absence
  await expect(page.locator('#home-streak')).toHaveCount(0);
  if (isMobile(info)) await noHorizontalScroll(page);
});

test('broken streak: gap >= 3 with best 5 -> quiet best line, no link, 390 px', async ({ page }, info) => {
  const shot = shooter(info);
  const today = await openHome(page);
  await reloadWithStreak(page, { cur: 2, best: 5, last_date: addDays(today, -4), shields: 0 });
  const el = page.locator('#home-streak');
  await expect(el).toHaveCount(1);
  await expect(el).toHaveClass(/is-best/);
  await expect(el).toHaveText(c('pride.streak_best_tpl', { n: 5 }));
  expect(await el.evaluate((n) => n.tagName)).toBe('P');
  await expect(el).not.toHaveAttribute('href', /./);
  if (isMobile(info)) await noHorizontalScroll(page);
  await shot(page, 'home-best');
});

test('no streak: streak null -> no #home-streak', async ({ page }) => {
  await openHome(page);
  await reloadWithStreak(page, null);
  await expect(page.locator('#home-identity')).toBeVisible();
  await page.waitForTimeout(300); // the profile callback runs right after the response; give it a beat before asserting absence
  await expect(page.locator('#home-streak')).toHaveCount(0);
});
