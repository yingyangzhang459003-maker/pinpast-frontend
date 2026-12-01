import { test, expect, type Page, type TestInfo, type Route } from '@playwright/test';
import { c, resetBackend, waitReady, answerQuestion, nextQuestion, isMobile } from './helpers';

// V4 CP16b: R6-1 set identity in place (#pride-set-cta on /c/ and on the rematch card; no reload, no navigation;
// a late GET /api/me/profile never repaints over a save) + R6-2 phase 1 honest streak line on home.
// Works on the mock (E2E_BASE_URL=http://127.0.0.1:4174) and on `wrangler dev` (E2E_BASE_URL).

test.beforeEach(async ({ request }) => resetBackend(request));

const EMPTY = { alias_id: null, figurine: null, home_city: null, stamps: [], stamp_best: {} };
const VENICE = { alias_id: 3, figurine: '04', home_city: 'venice' };

function shooter(info: TestInfo) {
  const dir = process.env.V4_SHOTS_DIR;
  return (page: Page, tag: string) => (dir ? page.screenshot({ path: `${dir}/${info.project.name}-cp16b-${tag}.png` }) : Promise.resolve());
}

async function noHorizontalScroll(page: Page) {
  const r = await page.evaluate(() => {
    const el = document.scrollingElement || document.documentElement;
    const cta = document.getElementById('pride-set-cta');
    return { sw: el.scrollWidth, cw: el.clientWidth, bw: document.body.scrollWidth, ctaRight: cta ? cta.getBoundingClientRect().right : 0 };
  });
  expect(r.sw, 'document scrollWidth').toBeLessThanOrEqual(r.cw + 1);
  expect(r.bw, 'body scrollWidth').toBeLessThanOrEqual(r.cw + 1);
  expect(r.ctaRight, 'CTA inside the viewport').toBeLessThanOrEqual(r.cw + 1);
}

/** /c/ stub: a quest board where the visitor already played (own row, no identity) and the challenger is Venice. */
async function stubBoard(page: Page, code: string) {
  const body = {
    code, run_id: 'q-city-rome', kind: 'quest', slug: 'city-rome', date: null, from_total: 3100, from_emoji: '',
    from_profile: VENICE,
    friends: [
      { total: 3000, emoji: '', is_you: false, alias_id: 7, figurine: '02', home_city: 'venice' },
      { total: 2500, emoji: '', is_you: true, alias_id: null, figurine: null, home_city: null },
    ],
    you_played: true, opens: 3, finishes: 2,
  };
  await page.route(`**/api/c/${code}`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }));
}

async function pickFlorence(page: Page) {
  const modal = page.locator('#pride-modal');
  await expect(modal).toBeVisible();
  await page.locator('#pride-fig-02').click();
  await page.locator('#pride-camp-florence').click();
  const putP = page.waitForResponse((r) => r.url().includes('/api/me/profile') && r.request().method() === 'PUT');
  await page.locator('#pride-save').click();
  expect((await putP).ok()).toBe(true);
  await expect(modal).toHaveCount(0);
}

const order = (page: Page) => page.evaluate(() => {
  const s = document.getElementById('camp-spark');
  return `${s?.previousElementSibling?.id}|${s?.id}|${s?.nextElementSibling?.id}`;
});

test('/c/ board: CTA with the rival camp, picker, saved in place (chip + rival spark), no navigation, 390 px', async ({ page }, info) => {
  const shot = shooter(info);
  const CODE = 'CP16BAAA';
  await stubBoard(page, CODE);
  // Visitor: no local identity; the server (fresh session) is empty too.
  await page.route('**/api/me/profile', (r: Route) => (r.request().method() === 'GET'
    ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(EMPTY) }) : r.continue()));
  await page.goto(`/c/${CODE}`);
  await waitReady(page);
  const cta = page.locator('#pride-set-cta');
  await expect(cta).toBeVisible();
  await expect(cta).toHaveText(c('pride.set_cta_camp_tpl', { a: c('pride.camps.venice') }));
  // CTA is the last element of the section: board, spark, actions keep their CP15b order.
  expect(await page.evaluate(() => document.querySelector('.challenge-landing')!.lastElementChild!.id)).toBe('pride-set-cta');
  await expect(page.locator('#landing-actions')).toBeVisible();
  expect(await order(page)).toBe('friend-board|camp-spark|landing-actions');
  const box = await cta.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  if (isMobile(info)) await noHorizontalScroll(page);
  await shot(page, 'board-cta');

  await page.evaluate(() => { (window as any).__stay = 1; });
  const url = page.url();
  await cta.click();
  await pickFlorence(page);
  expect(await page.evaluate(() => (window as any).__stay)).toBe(1);
  expect(page.url()).toBe(url);
  await expect(cta).toHaveCount(0);
  const you = page.locator('#friend-board > li.is-you');
  await expect(you.locator('.pp-id')).toBeVisible();
  await expect(you.locator('img.pp-avatar')).toHaveAttribute('src', '/img/figurines/02_renaissance_artist.webp');
  await expect(you.locator('.pp-camp')).toHaveText(c('pride.camps.florence'));
  await expect(you).toContainText(c('challenge.friend_row_tpl', { score: 2500, emoji: '' }).trim());
  const spark = page.locator('#camp-spark');
  await expect(spark).toHaveCount(1);
  await expect(spark).toHaveAttribute('data-kind', 'rival');
  await expect(spark).toHaveText(c('pride.camp_rival_tpl', { a: c('pride.camps.florence'), b: c('pride.camps.venice') }));
  expect(await order(page)).toBe('friend-board|camp-spark|landing-actions');
  if (isMobile(info)) await noHorizontalScroll(page);
  await shot(page, 'board-saved');
});

test('/c/ board: a GET /api/me/profile that answers after the save does not repaint the old state', async ({ page }) => {
  const CODE = 'CP16BBBB';
  await stubBoard(page, CODE);
  let release: () => void = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await page.route('**/api/me/profile', async (r: Route) => {
    if (r.request().method() !== 'GET') return r.continue();
    await held;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(EMPTY) });
  });
  const getP = page.waitForRequest((r) => r.url().includes('/api/me/profile') && r.method() === 'GET');
  await page.goto(`/c/${CODE}`);
  await waitReady(page);
  await getP;
  await expect(page.locator('#pride-set-cta')).toHaveCount(0);
  // Save through the picker while that GET is still pending.
  await page.evaluate(() => (window as any).PP_PRIDE.openPicker((window as any).ppApp));
  await pickFlorence(page);
  await expect(page.locator('#camp-spark')).toHaveAttribute('data-a', 'florence');
  release();
  const resP = page.waitForResponse((r) => r.url().includes('/api/me/profile') && r.request().method() === 'GET');
  await resP;
  await page.waitForTimeout(300);
  await expect(page.locator('#pride-set-cta')).toHaveCount(0);
  await expect(page.locator('#camp-spark')).toHaveAttribute('data-a', 'florence');
  await expect(page.locator('#friend-board > li.is-you .pp-camp')).toHaveText(c('pride.camps.florence'));
});

test('rematch card: B without identity duels Venice A, sets identity in place (#duel-vs + rival spark), 390 px', async ({ browser, page, request }, info) => {
  const shot = shooter(info);
  let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
  const tick = async () => { clk += 10_000; await request.post('/api/dev/clock', { data: { now: clk } }); };
  // A: Venice identity on the server, then the warm-up run (its /c/ code).
  await page.goto('/q/italy-warmup');
  await waitReady(page);
  const put = await page.evaluate(async (body) => (await fetch('/api/me/profile', { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status, VENICE);
  expect(put).toBe(200);
  await page.locator('#tour-skip').click();
  for (let i = 0; i < 5; i++) {
    await tick();
    await answerQuestion(page, info, i);
    if (i < 4) await nextQuestion(page);
  }
  await tick();
  await page.locator('#btn-next').click();
  await expect(page.locator('#result')).toBeVisible();
  const code = await page.locator('#result').getAttribute('data-challenge-code');
  expect(code).toBeTruthy();

  // B: fresh context, no identity anywhere.
  const ctxB = await browser.newContext({ ...info.project.use });
  const pageB = await ctxB.newPage();
  await pageB.goto(`/c/${code}`);
  await waitReady(pageB);
  await pageB.locator('#challenge-accept').click();
  for (let i = 0; i < 5; i++) {
    await tick();
    await answerQuestion(pageB, info, i);
    if (i < 4) await nextQuestion(pageB);
  }
  await tick();
  await pageB.locator('#btn-next').click();
  const card = pageB.locator('#result > #duel-rematch');
  await expect(card).toBeVisible();
  const cta = card.locator('#pride-set-cta');
  await expect(cta).toBeVisible();
  await expect(cta).toHaveText(c('pride.set_cta_camp_tpl', { a: c('pride.camps.venice') }));
  expect(await pageB.evaluate(() => document.getElementById('pride-set-cta')!.previousElementSibling!.className)).toBe('duel-actions');
  const ids = await pageB.locator('#result > .result-actions').first().evaluate((el) => [...el.children].map((x) => x.id));
  expect(ids).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);
  if (isMobile(info)) await noHorizontalScroll(pageB);
  await cta.scrollIntoViewIfNeeded();
  await shot(pageB, 'rematch-cta');

  await pageB.evaluate(() => { (window as any).__stay = 1; });
  await cta.click();
  await pickFlorence(pageB);
  expect(await pageB.evaluate(() => (window as any).__stay)).toBe(1);
  await expect(card.locator('#pride-set-cta')).toHaveCount(0);
  const vs = card.locator('#duel-vs');
  await expect(vs).toHaveCount(1);
  await expect(vs.locator('.pp-vs-side')).toHaveCount(2);
  await expect(vs.locator('.pp-vs-side.is-you .pp-camp')).toHaveText(c('pride.camps.florence'));
  const spark = card.locator('#camp-spark');
  await expect(spark).toHaveAttribute('data-kind', 'rival');
  await expect(spark).toHaveText(c('pride.camp_rival_tpl', { a: c('pride.camps.florence'), b: c('pride.camps.venice') }));
  expect(await pageB.evaluate(() => document.getElementById('camp-spark')!.previousElementSibling!.id)).toBe('duel-vs');
  expect(await pageB.locator('#result > .result-actions').first().evaluate((el) => [...el.children].map((x) => x.id))).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);
  if (isMobile(info)) await noHorizontalScroll(pageB);
  await vs.scrollIntoViewIfNeeded();
  await shot(pageB, 'rematch-saved');
  await ctxB.close();
});

async function stubDaily(page: Page, streak: unknown) {
  await page.route('**/api/daily?*', async (r: Route) => {
    const res = await r.fetch();
    const j = await res.json();
    j.played = Object.assign({}, j.played || {}, { total: 812, streak });
    await r.fulfill({ response: res, json: j });
  });
}

test('home: honest streak line from /api/daily played.streak.cur; plain line at 0', async ({ page }, info) => {
  const shot = shooter(info);
  await page.addInitScript(() => localStorage.setItem('pp.tour_done.italy', '1'));
  await stubDaily(page, { cur: 3, best: 5, shield_used: false });
  await page.goto('/');
  await waitReady(page);
  const note = page.locator('#daily-note');
  await expect(note).toHaveText(c('home.daily_done_streak_tpl', { score: 812, n: 3 }));
  await expect(note).toContainText('3');
  if (isMobile(info)) await noHorizontalScroll(page);
  await shot(page, 'home-streak');

  await page.unrouteAll({ behavior: 'wait' });
  await stubDaily(page, { cur: 0, best: 5, shield_used: false });
  await page.reload();
  await waitReady(page);
  await expect(note).toHaveText(c('home.daily_done_tpl', { score: 812 }));
});

test('home (new visitor): streak line goes into .daily-done above the Daily row', async ({ page }, info) => {
  await stubDaily(page, { cur: 2, best: 2, shield_used: false });
  await page.goto('/');
  await waitReady(page);
  const done = page.locator('#row-daily .daily-done');
  await expect(done).toHaveText(c('home.daily_done_streak_tpl', { score: 812, n: 2 }));
  if (isMobile(info)) await noHorizontalScroll(page);
});
