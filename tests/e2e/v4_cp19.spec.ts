import { test, expect, type Page, type TestInfo, type Browser, type APIRequestContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, c, resetBackend, waitReady, tapGeo, isMobile } from './helpers';

// V4 CP19: R8-4 playable routes first on /q, R8-1 rematch card "Open scoreboard" back to the run's own board,
// R8-3a route name on line 2 of the duel share text (R8-3b era names via routeLabel), R8-5a localized City Blitz
// name in de, R8-2 inbox route line + data-beaten. 390 px checks set the viewport on the desktop project.
// Venice stops are all inside the city, so tapping the city centre is always a hit.
const VENICE = { lat: 45.4375, lng: 12.3358 };
const de = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/italy/ui-copy.de.json'), 'utf8'));
const get = (o: any, k: string) => k.split('.').reduce((n, p) => (n == null ? n : n[p]), o);
const fill = (tpl: string, v: Record<string, string | number>) => tpl.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
const cde = (k: string, v: Record<string, string | number> = {}) => fill(get(de, k), v);

test.beforeEach(async ({ request }, info) => {
  test.skip(isMobile(info), 'desktop project; the 390 px checks set the viewport themselves');
  await resetBackend(request);
});

const shotFn = (page: Page) => (tag: string) => {
  const dir = process.env.V4_SHOTS_DIR;
  return dir ? page.screenshot({ path: `${dir}/cp19-${tag}.png` }) : Promise.resolve();
};

async function noHorizontalScroll(page: Page) {
  const r = await page.evaluate(() => {
    const el = document.scrollingElement || document.documentElement;
    return { sw: el.scrollWidth, cw: el.clientWidth, bw: document.body.scrollWidth };
  });
  expect(r.sw, 'document scrollWidth').toBeLessThanOrEqual(r.cw + 1);
  expect(r.bw, 'body scrollWidth').toBeLessThanOrEqual(r.cw + 1);
}

function clock() {
  let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
  return async (request: APIRequestContext) => {
    clk += 10_000;
    await request.post('/api/dev/clock', { data: { now: clk } });
  };
}

async function playVenice(page: Page, info: TestInfo, request: APIRequestContext, tick: (r: APIRequestContext) => Promise<void>) {
  for (let i = 0; i < 5; i++) {
    if (i > 0) await page.locator('#btn-next').click();
    await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', String(i));
    await tick(request);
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

const stubClip = (p: Page) => p.evaluate(() => {
  const w = window as any;
  w.__clip = [];
  Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { w.__clip.push(s); } }, configurable: true });
});

/** A friend opens /{lang}/c/{code}, accepts and plays Venice; returns the page on its result. */
async function friendPlays(browser: Browser, info: TestInfo, request: APIRequestContext, tick: (r: APIRequestContext) => Promise<void>, code: string, prefix: string) {
  const ctx = await browser.newContext({ ...info.project.use });
  const p = await ctx.newPage();
  await p.goto(`${prefix}/c/${code}`);
  await waitReady(p);
  await p.locator('#challenge-accept').click();
  const start = p.locator('#quest-start');
  if (await start.isVisible().catch(() => false)) await start.click();
  const fin = await playVenice(p, info, request, tick);
  return { ctx, p, fin };
}

async function rematchChecks(p: Page, code: string, fin: any, tr: (k: string, v?: Record<string, string | number>) => string, routeName: string) {
  const card = p.locator('#result > #duel-rematch');
  await expect(card).toBeVisible();
  const ids = await card.locator('.duel-actions').evaluate((el) => [...el.children].map((x) => x.id));
  expect(ids).toEqual(['duel-copy', 'duel-board', 'duel-next']);
  const board = p.locator('#duel-board');
  await expect(board).toHaveText(tr('inbox.open_btn'));
  await expect(board).toHaveAttribute('href', `/c/${code}`);
  expect(await p.locator('#result > .result-actions').first().evaluate((el) => [...el.children].map((x) => x.id))).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);

  await stubClip(p);
  await p.locator('#btn-share').click();
  await expect.poll(() => p.evaluate(() => (window as any).__clip.length)).toBe(1);
  await p.locator('#duel-copy').click();
  await expect.poll(() => p.evaluate(() => (window as any).__clip.length)).toBe(2);
  const [viaShare, viaCopy] = await p.evaluate(() => (window as any).__clip as string[]);
  expect(viaShare).toBe(viaCopy);
  const cmp = fin.challenge_compare;
  const lines = viaCopy.split('\n');
  const gap = cmp.from_total - fin.total;
  const close = cmp.outcome === 'lose' && gap <= Math.max(1, Math.round(fin.max * 0.05));
  expect(lines[0]).toBe(tr(close ? 'duel.share_close_tpl' : `duel.share_${cmp.outcome}_tpl`, { gap, you: fin.total, from: cmp.from_total }));
  expect(lines[1]).toBe(routeName);
  expect(lines[1]).not.toBe(tr('result.kind.quest'));
  expect(lines.at(-1)).toMatch(new RegExp(`/c/${fin.challenge_code}$`));

  await p.setViewportSize({ width: 390, height: 844 });
  await card.scrollIntoViewIfNeeded();
  for (const sel of ['#duel-copy', '#duel-board', '#duel-next']) {
    const box = (await p.locator(sel).boundingBox())!;
    expect(box.height, `${sel} height`).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width, `${sel} right edge`).toBeLessThanOrEqual(391);
  }
  await noHorizontalScroll(p);
}

test('R8-4 /q at 390 px: every playable route comes before the locked era routes, no horizontal scroll', async ({ page }) => {
  const shot = shotFn(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/q');
  await waitReady(page);
  const rows = page.locator('.quest-list > li.quest-row');
  await expect(rows.first()).toBeVisible();
  const locked = await rows.evaluateAll((els) => els.map((li) => Boolean(li.querySelector('.quest-unlock'))));
  expect(locked.length).toBeGreaterThan(2);
  expect(locked.filter(Boolean).length, 'anonymous visitor has locked Pass routes').toBeGreaterThan(0);
  const firstLocked = locked.indexOf(true);
  expect(locked.slice(firstLocked).every(Boolean), `order ${JSON.stringify(locked)}`).toBe(true);
  expect(locked[0]).toBe(false);
  await expect(rows.first().locator('.badge.locked')).toHaveCount(0);
  await noHorizontalScroll(page);
  await shot('q-390');
});

test('R8-1 + R8-3a + R8-5a: en/de rematch card board link, route on share line 2, back to the board; 390 px', async ({ browser, page, request }, info) => {
  test.setTimeout(180_000);
  const tick = clock();
  await page.goto('/q/city-venice');
  await waitReady(page);
  await page.locator('#quest-start').click();
  await playVenice(page, info, request, tick);
  const code = (await page.locator('#result').getAttribute('data-challenge-code'))!;
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
  await expect(page.locator('#duel-rematch')).toHaveCount(0);

  // en friend
  const en = await friendPlays(browser, info, request, tick, code, '');
  const enRoute = c('challenge.route_city_tpl', { city: c('blitz.name.venice'), stops: c('blitz.rounds_badge') });
  expect(enRoute).toBe('City Blitz: Venice · 5 stops');
  await rematchChecks(en.p, code, en.fin, c, enRoute);
  await shotFn(en.p)('duel-rematch-390');
  await en.p.locator('#duel-board').click();
  await expect(en.p).toHaveURL(new RegExp(`/c/${code}$`));
  await expect(en.p.locator('#friend-board > li.is-you')).toHaveCount(1);
  await expect(en.p.locator('#landing-actions')).toBeVisible();
  await expect(en.p.locator('#challenge-accept')).toHaveCount(0);
  await en.ctx.close();

  // de friend: localized City Blitz name everywhere (R8-5a) and the 3 buttons still fit at 390 px.
  const deP = await friendPlays(browser, info, request, tick, code, '/de');
  const deRoute = cde('challenge.route_city_tpl', { city: cde('blitz.name.venice'), stops: cde('blitz.rounds_badge') });
  expect(deRoute).toBe('Stadt-Blitz: Venedig · 5 Stationen');
  const deH1 = cde('og.route_city_tpl', { city: cde('blitz.name.venice') });
  expect(deH1).toBe('Stadt-Blitz: Venedig');
  await expect(deP.p.locator('#result h1')).toContainText(deH1);
  await expect(deP.p.locator('#result h1')).not.toContainText('City Blitz');
  await rematchChecks(deP.p, code, deP.fin, cde, deRoute);
  await shotFn(deP.p)('duel-rematch-de-390');
  await deP.p.locator('#duel-board').click();
  await expect(deP.p).toHaveURL(new RegExp(`/de/c/${code}$`));
  await expect(deP.p.locator('#friend-board > li.is-you')).toHaveCount(1);
  await expect(deP.p.locator('#landing-actions')).toBeVisible();
  await deP.ctx.close();
});

test('R8-2 #home-inbox at 390 px: route line above the unchanged {code} row, data-beaten rule, no double colon', async ({ page }) => {
  const code = 'ABCD2345';
  await page.route(/\/api\/me\/challenges(\?.*)?$/, (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    return route.fulfill({ json: { total_unseen: 3, challenges: [
      { code, unseen: 2, wins: 0, losses: 1, ties: 0, kind: 'quest', slug: 'city-venice', date: null },
      { code: 'WXYZ6789', unseen: 1, wins: 1, losses: 0, ties: 0, kind: 'quest', slug: 'italy-risorgimento', date: null },
    ] } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await waitReady(page);
  const inbox = page.locator('#home-inbox');
  await expect(inbox).toBeVisible();
  const row = inbox.locator(`.inbox-row[data-code="${code}"]`);
  const route = row.locator('.inbox-route');
  await expect(route).toHaveText(c('challenge.route_city_tpl', { city: c('blitz.name.venice'), stops: c('blitz.rounds_badge') }));
  const rowText = c('inbox.row_tpl_other', { code, n: 2, wins: 0, losses: 1 });
  await expect(row.locator('p:not(.inbox-route)')).toHaveText(rowText);
  expect(rowText).toContain(code);
  expect(await row.innerText()).not.toContain('::');
  await expect(row).toHaveAttribute('data-beaten', '1');
  const rule = await row.evaluate((el) => { const s = getComputedStyle(el); return { w: s.borderLeftWidth, style: s.borderLeftStyle, pl: s.paddingLeft }; });
  expect(rule).toEqual({ w: '3px', style: 'solid', pl: '10px' });
  const other = inbox.locator('.inbox-row[data-code="WXYZ6789"]');
  await expect(other.locator('.inbox-route')).toHaveText(c('challenge.route_kind_tpl', { kind: c('og.page_era_risorgimento'), stops: c('blitz.rounds_badge') }));
  expect(await other.getAttribute('data-beaten')).toBeNull();
  expect(await route.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12);
  await noHorizontalScroll(page);
  await inbox.scrollIntoViewIfNeeded();
  await shotFn(page)('inbox-390');
});
