import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { resetBackend, waitReady, tapGeo, isMobile, ROOT } from './helpers';

const ZH_COPY = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/italy/ui-copy.zh.json'), 'utf8'));
const POLITY_NAMES = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/italy/polity-names.json'), 'utf8')).names as Record<string, Record<string, string>>;
const SHOT_DIR = String.raw`C:\Users\12395\.gemini\antigravity\brain\3a70be2b-3687-4ad7-b71c-06e5b93f2e39\scratch\v3-verify`;

const V3_STOPS = [
  { qid: 'Q189883', itemId: 'itv-89883', year: 1340, lm: 'Q189883', polityEn: 'Republic of Venice', tfig: '01_venice_doge.webp', fig: '01_venice_doge.webp' },
  { qid: 'Q772874', itemId: 'itv-72874', year: 1478, lm: 'Q191739', polityEn: 'Republic of Florence', tfig: '02_renaissance_artist.webp', fig: '02_renaissance_artist.webp' },
  { qid: 'Q465627', itemId: 'itv-65627', year: 1527, lm: 'Q486382', polityEn: 'Papal States', tfig: '04_alpine_knight.webp', fig: '03_papal_herald.webp' },
  { qid: 'Q43332', itemId: 'itv-43332', year: 1748, lm: 'Q43332', polityEn: 'Kingdom of Naples', tfig: null, fig: null },
  { qid: 'Q228284', itemId: 'itv-28284', year: 1860, lm: 'Q531979', polityEn: 'Kingdom of Sardinia', tfig: '05_napoleon.webp', fig: '06_garibaldi.webp' },
] as const;

const V3_COORDS = new Map<string, { lat: number; lng: number }>();
for (const ln of fs.readFileSync(path.resolve(ROOT, '../content/bank/italy_v3_culture.jsonl'), 'utf8').split(/\r?\n/)) {
  if (!ln.trim()) continue;
  const row = JSON.parse(ln);
  const lm = row.landmark || {};
  const lat = Number(lm.lat ?? row.lat);
  const lng = Number(lm.lng ?? row.lng);
  if (row.qid && Number.isFinite(lat) && Number.isFinite(lng)) V3_COORDS.set(row.qid, { lat, lng });
}

function attachGuards(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const badAssets: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('response', (r) => {
    const p = new URL(r.url()).pathname;
    if ((p.startsWith('/img/landmarks/') || p.startsWith('/img/figurines/') || p.startsWith('/media/')) && r.status() >= 400) {
      badAssets.push(`${r.status()} ${p}`);
    }
  });
  return {
    assertClean() {
      expect(pageErrors, 'pageerror').toEqual([]);
      expect(consoleErrors, 'console.error').toEqual([]);
      expect(badAssets, 'asset HTTP status').toEqual([]);
    },
  };
}

test.beforeEach(async ({ request }) => {
  await resetBackend(request);
  fs.mkdirSync(SHOT_DIR, { recursive: true });
});

test('/zh/ locale: localized map labels, switcher zh->de->en, film auto-pop once with .zh.vtt and #film-modal-tour entry', async ({ page }, info) => {
  const g = attachGuards(page);
  const prefix = isMobile(info) ? 'mobile' : 'desktop';

  // 1) First visit to /zh/ opens film modal once, sets pp.film.seen, mounts .zh.vtt track.
  await page.goto('/zh/');
  await waitReady(page, { keepIntro: true });
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('zh-Hans');
  expect(await page.evaluate(() => localStorage.getItem('pp.film.seen'))).toBe('1');

  const modal = page.locator('#film-modal');
  await expect(modal).toBeVisible();
  const track = page.locator('#film-modal-video track[kind="subtitles"]');
  await expect(track).toHaveAttribute('srclang', 'zh');
  await expect(track).toHaveAttribute('src', '/media/italy-1861-climax.zh.vtt');
  if (!isMobile(info)) await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-film-zh.png') });

  // Dismiss via close stays on /zh/ Home (does not enter the tour).
  await page.locator('#film-modal-close').click();
  await expect(modal).toHaveCount(0);
  expect(new URL(page.url()).pathname).toMatch(/^\/zh\/?$/);
  await expect(page.locator('#cta-tour')).toHaveText(ZH_COPY.home.tour_cta);
  if (isMobile(info)) await expect(page.locator('#menu-btn')).toBeVisible();
  else await expect(page.locator('#nav-tour')).toHaveText(ZH_COPY.nav.warmup);

  // Map renders Chinese polity labels from polity-names.json.
  const mapLabels = await page.locator('#layer-labels .polity-label').allTextContents();
  expect(mapLabels).toContain(POLITY_NAMES['Republic of Venice'].zh);
  expect(mapLabels).toContain(POLITY_NAMES['Papal States'].zh);
  await page.screenshot({ path: path.join(SHOT_DIR, `${prefix}-home-zh.png`) });

  // 2) Reload /zh/ in same browser storage does not auto-pop film modal.
  await page.reload();
  await waitReady(page, { keepIntro: true });
  await expect(page.locator('#film-modal')).toHaveCount(0);

  // 3) Language switcher: zh -> de (Beta badge) -> en (unprefixed /).
  await page.locator('#lang-select').selectOption('de');
  await waitReady(page, { keepIntro: true });
  expect(new URL(page.url()).pathname).toBe('/de/');
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('de');
  await expect(page.locator('#lang-switch .lang-beta')).toBeVisible();

  await page.locator('#lang-select').selectOption('en');
  await waitReady(page, { keepIntro: true });
  expect(new URL(page.url()).pathname).toBe('/');
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');

  // 4) Reset film flag on /zh/: clicking #film-modal-tour enters /zh/q/italy-warmup theater directly.
  await page.goto('/zh/');
  await waitReady(page, { keepIntro: true });
  await page.evaluate(() => localStorage.removeItem('pp.film.seen'));
  await page.reload();
  await waitReady(page, { keepIntro: true });
  await expect(page.locator('#film-modal-tour')).toBeVisible();
  await page.locator('#film-modal-tour').click();
  await expect(page.locator('#pp-theater')).toBeVisible({ timeout: 5000 });
  expect(new URL(page.url()).pathname).toBe('/zh/q/italy-warmup');
  g.assertClean();
});

test('Story Theater 5-stop V3 arc on /zh/q/italy-warmup: transitions, figurines, skip, ribbon, landmark photos & credits', async ({ page }, info) => {
  test.setTimeout(180_000);
  const g = attachGuards(page);
  const prefix = isMobile(info) ? 'mobile' : 'desktop';

  await page.goto('/zh/');
  await waitReady(page);
  await page.locator('#cta-tour').click();
  await expect(page.locator('#tour-landing')).toBeVisible();
  await page.locator('#tour-skip').click();

  for (let i = 0; i < V3_STOPS.length; i++) {
    const s = V3_STOPS[i];
    const polityZh = POLITY_NAMES[s.polityEn].zh;

    if (s.tfig) {
      const ov = page.locator('#pp-theater');
      await expect(ov).toBeVisible();
      const figImg = ov.locator('.pp-fig');
      await expect(figImg).toHaveAttribute('src', `/img/figurines/${s.tfig}`);
      await expect.poll(async () => figImg.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
      if (i === 2) {
        await page.screenshot({ path: path.join(SHOT_DIR, `${prefix}-theater-transition-zh.png`) });
      }
      if (i === 1) {
        await page.locator('#pp-theater-skip').click();
        await expect(ov).toHaveCount(0);
      }
    }

    const panel = page.locator('#play-panel');
    await expect(panel).toHaveAttribute('data-idx', String(i), { timeout: 10_000 });
    await expect(panel).toHaveAttribute('data-item', s.itemId);
    await expect(panel).toHaveAttribute('data-year', String(s.year));

    const rb = page.locator('#pp-ribbon');
    await expect(rb).toBeVisible();
    await expect(rb.locator('.pp-ribbon-dot')).toHaveCount(5);

    const coords = V3_COORDS.get(s.qid)!;
    expect(coords).toBeTruthy();
    await tapGeo(page, info, coords.lat + 0.03, coords.lng + 0.03);
    const resP = page.waitForResponse((r) => r.url().includes('/api/guess') && r.request().method() === 'POST');
    await page.locator('#btn-confirm').click();
    const resJson = await (await resP).json();
    const rv = resJson.reveal || resJson.error?.detail?.reveal;
    expect(rv?.card?.landmark?.qid).toBe(s.lm);

    const card = page.locator('.learn-card');
    await expect(card.locator('.pp-era-banner')).toContainText(String(s.year));
    await expect(card.locator('.pp-era-banner')).toContainText(polityZh);

    const lmPhoto = card.locator('.pp-lm-photo');
    await expect(lmPhoto).toHaveAttribute('src', `/img/landmarks/${s.lm}.webp`);
    await expect.poll(async () => lmPhoto.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    await expect(card.locator('.pp-lm-credit a')).toBeVisible();
    await expect(card.locator('.pp-today')).toContainText(ZH_COPY.theater.today_here.split('{place}')[0].trim());

    if (s.fig) {
      const badge = card.locator('.pp-fig-badge');
      await expect(badge).toHaveAttribute('src', `/img/figurines/${s.fig}`);
      await expect.poll(async () => badge.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    } else {
      await expect(card.locator('.pp-fig-badge')).toHaveCount(0);
    }

    await expect(rb.locator('.pp-ribbon-dot.is-done')).toHaveCount(i + 1);
    if (i === 0) {
      await page.screenshot({ path: path.join(SHOT_DIR, `${prefix}-reveal-zh.png`) });
    }
    await page.locator('#btn-next').click();
  }

  await expect(page.locator('#tour-finale')).toBeVisible();
  if (!isMobile(info)) await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-finale-zh.png') });
  g.assertClean();
});

test('Story Theater honors prefers-reduced-motion by jumping straight to each stop', async ({ page }) => {
  const g = attachGuards(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/zh/q/italy-warmup');
  await waitReady(page);
  await page.locator('#tour-skip').click();
  await expect(page.locator('#pp-theater')).toHaveCount(0);
  await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', '0');
  await expect(page.locator('#play-panel')).toHaveAttribute('data-year', '1340');
  await expect(page.locator('#layer-polities')).toHaveAttribute('data-year', '1340');
  g.assertClean();
});
