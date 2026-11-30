import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { c, resetBackend, waitReady, tapGeo, isMobile } from './helpers';

// V4 CP5: City Blitz entry on Home, landmark photo card on a city-route reveal, the display-only streak flame,
// and no horizontal scroll at 390 px. Works on the mock (dev clock 2026-12-01) and on `wrangler dev`
// (E2E_BASE_URL, dev clock 2026-12-03 set by resetBackend). City stops are all inside the city, so tapping the
// city centre is always a hit (< 50 km) and tapping Milan from Rome (~480 km) is always a miss.
const ROME = { lat: 41.9, lng: 12.48 };
const MILAN = { lat: 45.46, lng: 9.19 };

test.beforeEach(async ({ request }) => resetBackend(request));

async function noHorizontalScroll(page: Page) {
  const r = await page.evaluate(() => {
    const el = document.scrollingElement || document.documentElement;
    return { sw: el.scrollWidth, cw: el.clientWidth, bw: document.body.scrollWidth };
  });
  expect(r.sw, 'document scrollWidth').toBeLessThanOrEqual(r.cw + 1);
  expect(r.bw, 'body scrollWidth').toBeLessThanOrEqual(r.cw + 1);
}

async function answerAt(page: Page, info: TestInfo, idx: number, at: { lat: number; lng: number }, clock: () => Promise<void>) {
  await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', String(idx));
  await clock();
  await tapGeo(page, info, at.lat, at.lng);
  await expect(page.locator('#layer-quiz .guess-pin')).toHaveCount(1);
  const resP = page.waitForResponse((r) => r.url().includes('/api/guess') && r.request().method() === 'POST');
  await page.locator('#btn-confirm').click();
  const body = await (await resP).json();
  const reveal = body.reveal ?? body.error?.detail?.reveal;
  await expect(page.locator('#q-pts')).toHaveText(c('play.pts_tpl', { pts: reveal.pts }));
  return reveal as { km: number; pts: number; item_id: string };
}

test('City Blitz: Home list → Rome route, landmark card on reveal, streak flame 2x/3x, out on a miss, 390 px fits', async ({ page, request }, info) => {
  const shotsDir = process.env.V4_SHOTS_DIR;
  const shot = (tag: string) => (shotsDir ? page.screenshot({ path: `${shotsDir}/${info.project.name}-cp5-${tag}.png` }) : Promise.resolve());
  let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
  const tick = async () => {
    clk += 10_000;
    await request.post('/api/dev/clock', { data: { now: clk } });
  };

  await page.goto('/');
  await waitReady(page);
  const list = page.locator('#home-blitz');
  await expect(list).toBeVisible();
  await expect(list.locator('h2')).toHaveText(c('blitz.title'));
  const links = list.locator('a.blitz-city');
  await expect(links).toHaveCount(5);
  await expect(links.nth(0)).toHaveAttribute('href', '/q/city-rome');
  await expect(links.nth(4)).toHaveAttribute('href', '/q/city-north');
  await expect(list.locator('#blitz-rome .blitz-name')).toHaveText(c('blitz.name.rome'));
  await expect(list.locator('#blitz-rome .blitz-rounds')).toHaveText(c('blitz.rounds_badge'));
  // Under the main CTA panel, never above it.
  const order = await page.evaluate(() => {
    const home = document.querySelector('#view .panel.home');
    const blitz = document.getElementById('home-blitz');
    return Boolean(home && blitz && (home.compareDocumentPosition(blitz) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  expect(order).toBe(true);
  for (let i = 0; i < 5; i++) {
    const box = await links.nth(i).boundingBox();
    expect(box && box.height >= 44 && box.width >= 44, `blitz link ${i} touch target`).toBeTruthy();
  }
  if (isMobile(info)) await noHorizontalScroll(page);
  await shot('home');

  await links.nth(0).click();
  await expect(page).toHaveURL(/\/q\/city-rome$/);
  await page.locator('#quest-start').click();

  // Round 1: hit, landmark card, no flame yet.
  const r0 = await answerAt(page, info, 0, ROME, tick);
  expect(r0.km).toBeLessThan(50);
  const card = page.locator('#reveal-box .learn-card');
  const photo = card.locator('.pp-lm .pp-lm-photo');
  await expect(photo).toBeVisible();
  await expect(photo).toHaveAttribute('src', /^\/img\/landmarks\/Q\d+\.webp$/);
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(card.locator('.pp-era-banner')).toBeVisible();
  await expect(card.locator('.pp-lm-credit')).toContainText(c('theater.photo_credit_label'));
  await expect(card.locator('.pp-lm-credit a')).toHaveAttribute('href', /^https:\/\/commons\.wikimedia\.org\//);
  await expect(page.locator('#streak-flame')).toHaveCount(0);
  await page.locator('#btn-next').click();

  // Round 2: second hit in a row → 2x.
  await answerAt(page, info, 1, ROME, tick);
  const flame = page.locator('#reveal-box #streak-flame');
  await expect(flame).toBeVisible();
  await expect(flame).toHaveAttribute('data-n', '2');
  await expect(flame).toContainText(c('streak.flame_tpl', { n: 2 }));
  await expect(flame).toHaveAttribute('aria-label', c('streak.aria_tpl', { n: 2 }));
  await expect(page.locator('#reveal-box .pp-lm-photo')).toBeVisible();
  if (isMobile(info)) await noHorizontalScroll(page);
  await shot('flame-2x');
  await page.locator('#btn-next').click();

  // Round 3: hit → 3x.
  await answerAt(page, info, 2, ROME, tick);
  await expect(page.locator('#streak-flame')).toHaveAttribute('data-n', '3');
  await page.locator('#btn-next').click();

  // Round 4: a miss (Milan) puts the flame out; the score is the plain formula.
  const r3 = await answerAt(page, info, 3, MILAN, tick);
  expect(r3.km).toBeGreaterThanOrEqual(50);
  expect(r3.pts).toBe(Math.round(1000 * Math.exp(-r3.km / 150)));
  await expect(page.locator('#streak-flame')).toHaveCount(0);
  await page.locator('#btn-next').click();

  // Round 5: one hit after the miss is not a streak yet.
  await answerAt(page, info, 4, ROME, tick);
  await expect(page.locator('#streak-flame')).toHaveCount(0);
  await tick();
  const finP = page.waitForResponse((r) => r.url().includes('/api/finish'));
  await page.locator('#btn-next').click();
  const fin = await (await finP).json();
  await expect(page.locator('#result')).toBeVisible();
  // result-actions children unchanged
  const ids = await page.locator('#result .result-actions').first().evaluate((el) => [...el.children].map((x) => x.id));
  expect(ids).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);

  // Back on Home the Rome row shows the played score.
  await page.goto('/');
  await waitReady(page);
  await expect(page.locator('#blitz-rome')).toHaveAttribute('data-played', '1');
  await expect(page.locator('#blitz-rome .blitz-badge')).toHaveText(c('blitz.played_tpl', { score: fin.total }));
  await expect(page.locator('#blitz-florence')).toHaveAttribute('data-played', '0');
  if (isMobile(info)) await noHorizontalScroll(page);
});

test('every City Blitz route opens and starts (free, 5 stops)', async ({ page }) => {
  for (const key of ['rome', 'florence', 'venice', 'south', 'north']) {
    await page.goto(`/q/city-${key}`);
    await waitReady(page);
    await expect(page.locator('#quest-start')).toBeVisible();
    await expect(page.locator('.quest-landing .quest-meta')).toBeVisible();
    await page.locator('#quest-start').click();
    await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', '0');
    await expect(page.locator('#q-progress')).toHaveText(c('play.progress_tpl', { i: 1, n: 5 }));
  }
});
