import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { c, ROOT, resetBackend, waitReady, tapGeo } from './helpers';

// V4 CP10A: result ritual + /italy "play this era".
// D1 keeps one result per (user_id, run_id), so the same session can never replay a route: a replay on this device
// means a new anonymous session (cookie cleared) with the same localStorage (pp.blitz, pp.pb.v1). Works on the
// 4174 mock and on a real Worker (dev clock +10 s per round).

test.beforeEach(async ({ request }) => resetBackend(request));

const zh = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/italy/ui-copy.zh.json'), 'utf8'));

function clock(request: APIRequestContext) {
  let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
  return async () => {
    clk += 10_000;
    await request.post('/api/dev/clock', { data: { now: clk } });
  };
}

async function playRome(page: Page, info: any, tick: () => Promise<void>, at: { lat: number; lng: number }) {
  await page.goto('/q/city-rome');
  await waitReady(page);
  await page.locator('#quest-start').click();
  for (let i = 0; i < 5; i++) {
    if (i > 0) await page.locator('#btn-next').click();
    await tick();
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
  await expect(page.locator('#stamp-banner')).toBeVisible();
  // Frozen first row.
  const ids = await page.locator('#result .result-actions').first().locator('> *').evaluateAll((els) => els.map((e) => e.id));
  expect(ids).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);
  return fin as { total: number };
}

test('result ritual: new stamp on the first Rome run, +delta record on a better replay, nothing on a lower one', async ({ page, request, context }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const tick = clock(request);
  const far = { lat: 45.46, lng: 9.19 }; // Milan: low score on the Rome route
  const near = { lat: 41.9, lng: 12.48 };

  // Run 1: first play on this device -> fresh stamp, quiet record write, no #result-pb.
  const f1 = await playRome(page, info, tick, far);
  const banner = page.locator('#stamp-banner');
  await expect(banner).toHaveAttribute('data-fresh', '1');
  await expect(banner.locator('.stamp-banner-text')).toHaveText(c('ritual.stamp_new_tpl', { name: c('blitz.name.rome'), done: 1, n: 6 }));
  await page.waitForTimeout(400); // let the /api/me/profile refresh land: it lists city-rome now and must not wash data-fresh
  await expect(banner).toHaveAttribute('data-fresh', '1');
  await expect(page.locator('#result-pb')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pp.pb.v1') || '{}')['city-rome'])).toBe(f1.total);

  // Re-opening the finished route (run.played) shows the old result without new-stamp or record marks.
  await page.goto('/q/city-rome');
  await waitReady(page);
  await page.locator('#quest-start').click();
  await expect(page.locator('#result')).toBeVisible();
  await expect(page.locator('#stamp-banner')).toHaveAttribute('data-fresh', '0');
  await expect(page.locator('#result-pb')).toHaveCount(0);

  // Run 2: new anonymous session, same device, better score -> old stamp + exact +delta.
  await context.clearCookies();
  const f2 = await playRome(page, info, tick, near);
  expect(f2.total).toBeGreaterThan(f1.total);
  await expect(banner).toHaveAttribute('data-fresh', '0');
  await expect(banner.locator('.stamp-banner-text')).toHaveText(c('stamp_banner.lit_tpl', { name: c('blitz.name.rome'), done: 1, n: 6 }));
  const pb = page.locator('#result-pb');
  await expect(pb).toBeVisible();
  await expect(pb).toHaveAttribute('data-delta', String(f2.total - f1.total));
  await expect(pb).toHaveText(c('ritual.pb_tpl', { delta: f2.total - f1.total }));
  expect(await pb.evaluate((el) => Boolean(el.closest('.result-actions')))).toBe(false);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pp.pb.v1') || '{}')['city-rome'])).toBe(f2.total);

  // Run 3: lower score -> no #result-pb, record unchanged.
  await context.clearCookies();
  const f3 = await playRome(page, info, tick, far);
  expect(f3.total).toBeLessThan(f2.total);
  await expect(banner).toHaveAttribute('data-fresh', '0');
  await expect(page.locator('#result-pb')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pp.pb.v1') || '{}')['city-rome'])).toBe(f2.total);
  expect(errors).toEqual([]);
});

async function setYear(page: Page, y: number) {
  await page.evaluate((v) => {
    const inp = document.getElementById('inp-year') as HTMLInputElement;
    inp.value = String(v);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  }, y);
}

test('/zh/italy: "play this era" follows the year and keeps the language on click', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.context().addCookies([{ name: 'pp_lang_dismissed', value: '1', url: 'http://127.0.0.1' }]);
  await page.goto('/zh/italy?y=1527');
  await waitReady(page);
  const era = page.locator('#atlas-play-era');
  await expect(era).toHaveAttribute('href', '/q/italy-renaissance-wars');
  await expect(era.locator('.atlas-era-text')).toHaveText(zh.atlas_era.wars);
  await expect(era.locator('.era-tier-badge')).toHaveText(zh.quest.locked_badge);
  await setYear(page, 1861);
  await expect(era).toHaveAttribute('href', '/q/italy-risorgimento');
  await expect(era.locator('.atlas-era-text')).toHaveText(zh.atlas_era.risorgimento);
  await expect(era.locator('.era-tier-badge')).toHaveText(zh.quest.locked_badge);
  await setYear(page, 1300);
  await expect(era).toHaveAttribute('href', '/q/italy-warmup');
  await expect(era.locator('.atlas-era-text')).toHaveText(zh.atlas_era.warmup);
  await expect(era.locator('.era-tier-badge')).toHaveText(zh.quest.free_badge);

  // Sits above #atlas-card, 44 px target, no sideways overflow.
  const geo = await page.evaluate(() => {
    const a = document.getElementById('atlas-play-era')!;
    const card = document.getElementById('atlas-card')!;
    const r = a.getBoundingClientRect();
    return {
      before: Boolean(a.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING),
      h: r.height,
      over: a.scrollWidth > a.clientWidth + 1,
      page: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
  expect(geo).toEqual({ before: true, h: geo.h, over: false, page: false });
  expect(geo.h).toBeGreaterThanOrEqual(44);

  // Free route: lands on the zh quest page with no console error.
  await era.scrollIntoViewIfNeeded();
  await era.click();
  await expect(page).toHaveURL(/\/zh\/q\/italy-warmup$/);
  await waitReady(page);
  await expect(page.locator('#view')).toHaveAttribute('data-route', '/q/italy-warmup');
  await expect(page.locator('#tour-landing, #quest-start').first()).toBeVisible();
  expect(errors).toEqual([]);

  // Era routes are paid (italy_pack): without the pack the click keeps /zh and shows the paywall. The 402 is the
  // expected LOCKED answer, logged by the browser as a failed resource, not a script error.
  await page.goto('/zh/italy?y=1527');
  await waitReady(page);
  await era.scrollIntoViewIfNeeded();
  await era.click();
  await expect(page).toHaveURL(/\/zh\/q\/italy-renaissance-wars$/);
  await expect(page.locator('#paywall')).toBeVisible();
  expect(errors.filter((e) => !/status of 402/.test(e))).toEqual([]);
});

// 390 px: the era link never overflows in any language (longest strings are de / fr / es).
for (const lang of ['en', 'de', 'fr', 'it', 'es']) {
  test(`/italy ${lang}: era link fits`, async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', '390 px only');
    await page.context().addCookies([{ name: 'pp_lang_dismissed', value: '1', url: 'http://127.0.0.1' }]);
    await page.goto(`${lang === 'en' ? '' : `/${lang}`}/italy?y=1848`);
    await waitReady(page);
    const era = page.locator('#atlas-play-era');
    await expect(era).toHaveAttribute('href', '/q/italy-risorgimento');
    const r = await page.evaluate(() => {
      const a = document.getElementById('atlas-play-era')!;
      const b = a.getBoundingClientRect();
      return { over: a.scrollWidth > a.clientWidth + 1, right: b.right, h: b.height, page: document.documentElement.scrollWidth > window.innerWidth + 1 };
    });
    expect(r.over).toBe(false);
    expect(r.page).toBe(false);
    expect(r.right).toBeLessThanOrEqual(390);
    expect(r.h).toBeGreaterThanOrEqual(44);
  });
}
