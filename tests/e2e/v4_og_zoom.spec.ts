import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { c, resetBackend, waitReady, tapGeo, pack } from './helpers';

// V4 CP7: City Blitz opens on the city (data-zoom > 1) and can still zoom out to min_zoom; the result card shows
// the 0.1 km total error while .result-actions keeps exactly 3 buttons. With a real Worker (E2E_BASE_URL not on
// the mock port) it also checks the /c/{code} and /zh/c/{code} share card: 200, og:image, no ETag.
const ROME = { lat: 41.9, lng: 12.48 };

test.beforeEach(async ({ request }) => resetBackend(request));

async function zoomOf(page: Page) {
  return Number(await page.locator('#map').getAttribute('data-zoom'));
}

async function answerAt(page: Page, info: TestInfo, idx: number, clock: () => Promise<void>) {
  await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', String(idx));
  await clock();
  await tapGeo(page, info, ROME.lat, ROME.lng);
  await expect(page.locator('#layer-quiz .guess-pin')).toHaveCount(1);
  const resP = page.waitForResponse((r) => r.url().includes('/api/guess') && r.request().method() === 'POST');
  await page.locator('#btn-confirm').click();
  const body = await (await resP).json();
  return (body.reveal ?? body.error?.detail?.reveal) as { km: number };
}

test('City Blitz Rome: zoomed opening view, free zoom-out, 0.1 km total error, 3 result actions', async ({ page, request }, info) => {
  const shotsDir = process.env.V4_SHOTS_DIR;
  const shot = (tag: string) => (shotsDir ? page.screenshot({ path: `${shotsDir}/${info.project.name}-cp7-${tag}.png` }) : Promise.resolve());
  let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
  const tick = async () => {
    clk += 10_000;
    await request.post('/api/dev/clock', { data: { now: clk } });
  };

  await page.goto('/q/city-rome');
  await waitReady(page);
  await page.locator('#quest-start').click();
  await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', '0');
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(1);
  const z0 = await zoomOf(page);
  expect(z0).toBeLessThanOrEqual(pack.view.max_zoom);
  // Rome sits inside the visible map.
  const pt = await page.evaluate(([la, ln]) => (window as any).ppApp.geoToClient(la, ln), [ROME.lat, ROME.lng]);
  const box = await page.locator('#map').boundingBox();
  expect(box && pt.x > box.x && pt.x < box.x + box.width && pt.y > box.y && pt.y < box.y + box.height).toBeTruthy();
  await shot('cityzoom');

  // Free zoom-out down to min_zoom.
  await page.evaluate(() => {
    const app = (window as any).ppApp;
    app.setCamera({ k: 0.2, x: 0, y: 0 }, false);
  });
  expect(await zoomOf(page)).toBe(pack.view.min_zoom);

  for (let i = 0; i < 5; i++) {
    if (i > 0) {
      await page.locator('#btn-next').click();
      // Each new round reopens on the route view.
      await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', String(i));
      await expect.poll(() => zoomOf(page)).toBeCloseTo(z0, 2);
    }
    await answerAt(page, info, i, tick);
  }
  const finishP = page.waitForResponse((r) => r.url().includes('/api/finish'));
  await page.locator('#btn-next').click();
  const fin = await (await finishP).json();
  const result = page.locator('#result');
  await expect(result).toBeVisible();
  const expectKm = (Math.round(fin.kms.reduce((a: number, b: number) => a + b, 0) * 10) / 10).toFixed(1);
  const err = page.locator('#result-total-err');
  await expect(err).toHaveAttribute('data-km', expectKm);
  await expect(err).toHaveText(c('result.total_err_tpl', { km: expectKm }));
  expect(expectKm).toMatch(/^\d+\.\d$/);
  const ids = await page.locator('#result .result-actions').first().locator('> *').evaluateAll((els) => els.map((e) => e.id));
  expect(ids).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);
  await err.scrollIntoViewIfNeeded();
  await shot('totalerr');

  // Real Worker only: the share card for this run's challenge code.
  const base = process.env.E2E_BASE_URL || '';
  const code = fin.challenge_code as string | null;
  if (base && !/:4174\b/.test(base) && code) {
    for (const p of [`/c/${code}`, `/zh/c/${code}`]) {
      const res = await request.get(p, { headers: { 'If-None-Match': '"stale"' } });
      expect(res.status(), p).toBe(200);
      expect(res.headers()['etag'], p).toBeUndefined();
      const html = await res.text();
      expect(html, p).toMatch(/<meta property="og:image" content="[^"]+\/img\/og\/rome\.png">/);
      expect(html, p).toContain('name="twitter:card" content="summary_large_image"');
    }
  } else {
    test.info().annotations.push({ type: 'note', description: 'mock server: /c/ OG share card is covered by worker/test/og.test.ts' });
  }
});

// V4 CP9.1: generic per-page cards for non-/c/ pages. Real Worker only; the mock server serves the bare shell
// (covered by worker/test/og.test.ts).
test('real Worker: /, /zh/ and /zh/q/city-rome carry og:image, og:locale and their own canonical', async ({ request }) => {
  const base = process.env.E2E_BASE_URL || '';
  test.skip(!base || /:4174\b/.test(base), 'mock server: generic OG cards are covered by worker/test/og.test.ts');
  const cases: Array<[string, string, string, string]> = [
    ['/', 'en', 'en_US', 'default'],
    ['/zh/', 'zh-Hans', 'zh_CN', 'default'],
    ['/zh/q/city-rome', 'zh-Hans', 'zh_CN', 'rome'],
  ];
  for (const [p, htmlLang, locale, image] of cases) {
    const res = await request.get(p, { headers: { 'If-None-Match': '"stale"' } });
    expect(res.status(), p).toBe(200);
    expect(res.headers()['etag'], p).toBeUndefined();
    const html = await res.text();
    const origin = new URL(res.url()).origin;
    expect(html, p).toContain(`<html lang="${htmlLang}"`);
    expect(html, p).toContain(`<meta property="og:locale" content="${locale}">`);
    expect(html, p).toContain(`<meta property="og:image" content="${origin}/img/og/${image}.png">`);
    expect(html, p).toContain('name="twitter:card" content="summary_large_image"');
    const canon = [...html.matchAll(/<link rel="canonical" href="([^"]*)">/g)].map((m) => m[1]);
    expect(canon, p).toEqual([`${origin}${p}`]);
  }
  // Static assets keep their own response (never rewritten by the Worker).
  const js = await request.get('/js/app.js');
  expect(js.status()).toBe(200);
  expect(js.headers()['content-type'] || '').toContain('javascript');
});
