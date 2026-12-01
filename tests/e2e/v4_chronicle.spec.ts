import { test, expect, type Page } from '@playwright/test';
import { c, resetBackend, waitReady, answerQuestion, isMobile, tapGeo } from './helpers';

// V4 CP8: the result card keeps exactly 3 .result-actions buttons; the 5-stop chronicle is a closed <details> after
// the last .result-actions row, rows sorted by year (Rome: landmark thumbnails; Daily fixture: year badges in the
// polity colour), each row links to the map at that year. City routes also show the passport stamp banner.

test.beforeEach(async ({ request }) => resetBackend(request));

async function finishRun(page: Page, info: Parameters<typeof answerQuestion>[1], tick: () => Promise<void>, at?: { lat: number; lng: number }) {
  for (let i = 0; i < 5; i++) {
    if (i > 0) await page.locator('#btn-next').click();
    await tick();
    if (!at) {
      await answerQuestion(page, info, i);
      continue;
    }
    // City Blitz opens zoomed on the city: pin near Rome (same as v4_og_zoom).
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

async function checkLayout(page: Page) {
  const ids = await page.locator('#result .result-actions').first().locator('> *').evaluateAll((els) => els.map((e) => e.id));
  expect(ids).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);
  const chr = page.locator('#result-chronicle');
  await expect(chr).toBeVisible();
  await expect(chr).not.toHaveAttribute('open', /.*/);
  const pos = await page.evaluate(() => {
    const d = document.getElementById('result-chronicle')!;
    const rows = document.querySelectorAll('#result > .result-actions');
    const last = rows[rows.length - 1];
    return {
      parent: d.parentElement && d.parentElement.id,
      insideActions: Boolean(d.closest('.result-actions')),
      after: Boolean(last.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING),
      tag: d.tagName,
    };
  });
  expect(pos).toEqual({ parent: 'result', insideActions: false, after: true, tag: 'DETAILS' });
  await expect(chr.locator('.chr-stop').first()).toBeHidden();
}

async function openAndRead(page: Page) {
  await page.locator('#result-chronicle > summary').click();
  await expect(page.locator('#result-chronicle')).toHaveAttribute('open', '');
  const stops = page.locator('#result-chronicle .chr-stop');
  await expect(stops).toHaveCount(5);
  const years = (await stops.evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.year))));
  expect([...years]).toEqual([...years].sort((a, b) => a - b));
  return { stops, years };
}

function clock(request: any) {
  let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
  return async () => {
    clk += 10_000;
    await request.post('/api/dev/clock', { data: { now: clk } });
  };
}

test('City Blitz Rome: closed chronicle after the actions, 5 stops by year with photos, stamp banner, map jump', async ({ page, request }, info) => {
  const shotsDir = process.env.V4_SHOTS_DIR;
  await page.goto('/q/city-rome');
  await waitReady(page);
  await page.locator('#quest-start').click();
  const fin = await finishRun(page, info, clock(request), { lat: 41.9, lng: 12.48 });
  await checkLayout(page);

  const banner = page.locator('#stamp-banner');
  await expect(banner).toBeVisible();
  // V4 CP10A: first lighting on this device uses the "new stamp" line and data-fresh="1".
  await expect(banner).toHaveAttribute('data-fresh', '1');
  await expect(banner.locator('.stamp-banner-text')).toHaveText(c('ritual.stamp_new_tpl', { name: c('blitz.name.rome'), done: 1, n: 6 }));
  // Banner sits between the actions row and the chronicle. V4 CP20: a solo run with 2+ pins and the closest one
  // under 50 km (emoji tier 0/1) puts #chr-best between them.
  const kmsFin = (fin.kms as unknown[]).map(Number).filter((k) => Number.isFinite(k) && k >= 0);
  const wantBest = kmsFin.length >= 2 && Math.min(...kmsFin) < 50;
  const sib = await page.evaluate(() => {
    const a = document.getElementById('stamp-banner')!.nextElementSibling!;
    return a.id === 'chr-best' ? [a.id, a.nextElementSibling!.id] : [a.id];
  });
  expect(sib).toEqual(wantBest ? ['chr-best', 'result-chronicle'] : ['result-chronicle']);

  const { stops, years } = await openAndRead(page);
  await expect(page.locator('#result-chronicle > summary')).toHaveText(c('chronicle.summary_tpl', { from: years[0], to: years[4], n: 5 }));
  await expect.poll(() => page.locator('#result-chronicle .chr-stop[data-badge="photo"]').count()).toBeGreaterThan(0);
  const img = page.locator('#result-chronicle img.chr-photo').first();
  await expect(img).toHaveAttribute('src', /^\/img\/landmarks\/Q\d+\.webp$/);
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const box = await img.boundingBox();
  expect(Math.round(box!.width)).toBe(56);
  // Km pills match the authoritative finish kms; no coordinates in the visible text.
  const kms = await stops.evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.idx)));
  for (let i = 0; i < 5; i++) await expect(stops.nth(i).locator('.chr-km')).toHaveText(c('chronicle.km_tpl', { km: fin.kms[kms[i]] }));
  const text = await page.locator('#result-chronicle').innerText();
  expect(text).not.toMatch(/\b4[01]\.\d{3,}/);
  expect(text).not.toMatch(/\b12\.\d{3,}/);

  if (isMobile(info)) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    // Expanded rows + banner link keep 44x44 tap targets (mobile.spec checks the closed state).
    const small = await page.locator('#result-chronicle a, #result-chronicle summary, #stamp-banner a').evaluateAll((els) =>
      els.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && (r.width < 43.5 || r.height < 43.5)).length);
    expect(small).toBe(0);
  }
  if (shotsDir) {
    await page.locator('#result-chronicle').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shotsDir}/${info.project.name}-cp8-chronicle.png` });
  }

  // First stop -> atlas at that year with the answer pin.
  await stops.first().locator('a.chr-map').click();
  await expect(page).toHaveURL(new RegExp(`/italy\\?y=${years[0]}&`));
  await expect.poll(() => page.evaluate(() => (window as any).ppApp.year)).toBe(years[0]);
  await expect(page.locator('#layer-quiz .answer-pin, .answer-pin').first()).toBeAttached();
});

test('Daily 5 (out-of-order years, no photos): year badges in polity colours, ascending, no stamp banner', async ({ page, request }, info) => {
  await page.goto('/daily');
  await waitReady(page);
  await finishRun(page, info, clock(request));
  await checkLayout(page);
  await expect(page.locator('#stamp-banner')).toHaveCount(0);
  const { stops, years } = await openAndRead(page);
  expect(new Set(years).size).toBe(5);
  await expect(page.locator('#result-chronicle img')).toHaveCount(0);
  const badges = page.locator('#result-chronicle .chr-year');
  await expect(badges).toHaveCount(5);
  const bgs = await badges.evaluateAll((els) => els.map((e) => (e as HTMLElement).style.background));
  for (const b of bgs) expect(b).not.toBe('');
  await expect(badges.first()).toHaveText(String(years[0]));
  // Concise polity/year title from the reveal card ("{year} · {name}" when known, "{year}" when borders were uncertain).
  await expect(stops.first().locator('.chr-title')).toHaveText(/^\d{4}( · \S.*)?$/);
  await expect(stops.first().locator('.chr-what')).toBeVisible();
  if (isMobile(info)) expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
