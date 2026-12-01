import { test, expect, type Page, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, resetBackend, waitReady, tapGeo, isMobile } from './helpers';

// V4 CP20b (R9-1 C): on a /c/{code} City Blitz duel the recap film draws the challenger's pin and dashed slate arc
// under the player's vermilion arc, a localized duel.ghost_line_tpl row at y 1114, and the outro keeps the Pride
// title line + duel ribbon. Frames go to V4_SHOTS_DIR. Works on the mock (4174) and on `wrangler dev` (E2E_BASE_URL).
// A pins about 50 km NE of Venice (a pin on the answer would hide the ghost under the answer pin); B misses SW.
const A_PIN = { lat: 45.7, lng: 12.8 };
const MISS = { lat: 45.0, lng: 11.8 };
const zh = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/italy/ui-copy.zh.json'), 'utf8'));

test.beforeEach(async ({ request }, info) => {
  test.skip(isMobile(info), 'desktop project');
  await resetBackend(request);
});

function shot(name: string) {
  const dir = process.env.V4_SHOTS_DIR;
  if (!dir) return null;
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

async function playFive(page: Page, info: TestInfo, request: any, at: { lat: number; lng: number }, clk: { t: number }) {
  for (let i = 0; i < 5; i++) {
    if (i > 0) await page.locator('#btn-next').click();
    await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', String(i));
    clk.t += 10_000;
    await request.post('/api/dev/clock', { data: { now: clk.t } });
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

test('R9-1 C zh City Blitz duel: ghost pins + dashed slate arcs + ghost line in the recap, ribbon + title in the outro', async ({ browser, page, request }, info) => {
  const clk = { t: Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z') };
  await page.goto('/zh/q/city-venice');
  await waitReady(page);
  await page.locator('#quest-start').click();
  await playFive(page, info, request, A_PIN, clk);
  const code = await page.locator('#result').getAttribute('data-challenge-code');
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);

  const ctxB = await browser.newContext({ ...info.project.use });
  const pageB = await ctxB.newPage();
  const errors: string[] = [];
  pageB.on('pageerror', (e) => errors.push(String(e)));
  await pageB.goto('/zh/');
  await waitReady(pageB);
  const put = await pageB.evaluate(async () => {
    const body = { alias_id: 7, figurine: '02', home_city: 'venice' };
    const r = await fetch('/api/me/profile', { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    localStorage.setItem('pp.profile', JSON.stringify(body));
    return r.status;
  });
  expect(put).toBe(200);
  await pageB.goto(`/zh/c/${code}`);
  await waitReady(pageB);
  await pageB.locator('#challenge-accept').click();
  const start = pageB.locator('#quest-start');
  if (await start.isVisible().catch(() => false)) await start.click();
  const fin = await playFive(pageB, info, request, MISS, clk);
  expect(fin.challenge_compare).toBeTruthy();

  await pageB.evaluate(() => new Promise<void>((res, rej) => {
    if ((window as any).PP_RECAP) return res();
    const s = document.createElement('script');
    s.src = '/js/recap_video.js';
    s.onload = () => res();
    s.onerror = () => rej(new Error('recap_video.js'));
    document.head.append(s);
  }));
  const out = await pageB.evaluate(async () => {
    const w = window as any;
    const R = w.PP_RECAP;
    const app = w.ppApp;
    const sc = R.makeScene(app);
    await Promise.all([R.loadMaps(sc), R.loadExtras(sc, app)]);
    const cv = document.createElement('canvas');
    cv.width = R.W;
    cv.height = R.H;
    const x = cv.getContext('2d')!;
    const drawn: string[] = [];
    const orig = x.fillText.bind(x);
    x.fillText = (s: string, a: number, b: number, m?: number) => { drawn.push(String(s)); return m === undefined ? orig(s, a, b) : orig(s, a, b, m); };
    let taint = '';
    R.drawFrame(x, sc, 3300);
    const stopTexts = drawn.splice(0);
    let slate = 0;
    let stopPng = '';
    try {
      const b = R.MAP_BOX;
      const d = x.getImageData(b.x, b.y, b.w, b.h).data;
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 0x4b) < 14 && Math.abs(d[i + 1] - 0x56) < 14 && Math.abs(d[i + 2] - 0x84) < 14) slate++;
      stopPng = cv.toDataURL('image/png');
    } catch (e) { taint = String(e); }
    R.drawFrame(x, sc, 14600);
    const outroTexts = drawn.splice(0);
    let outroPng = '';
    try { outroPng = cv.toDataURL('image/png'); } catch (e) { taint = String(e); }
    const s0 = sc.stops[0];
    return {
      n: sc.stops.length,
      allGhosts: sc.stops.every((s: any) => s.ghost !== null),
      ghostKm: s0.ghostKm, ghostPts: s0.ghostPts,
      stopTexts, outroTexts, slate, taint, stopPng, outroPng,
      ident: sc.extras && sc.extras.ident ? { alias: sc.extras.ident.alias, camp: sc.extras.ident.camp } : null,
      ribbon: sc.extras && sc.extras.ribbon ? sc.extras.ribbon.text : '',
    };
  });
  expect(out.n).toBe(5);
  expect(out.allGhosts).toBeTruthy();
  expect(Number.isFinite(out.ghostKm) && Number.isFinite(out.ghostPts)).toBeTruthy();
  const line = String(zh.duel.ghost_line_tpl).replace('{km}', String(Math.round(out.ghostKm * 10) / 10)).replace('{pts}', String(out.ghostPts));
  expect(out.stopTexts).toContain(line);
  expect(out.slate).toBeGreaterThan(20);
  expect(out.taint).toBe('');
  expect(out.ribbon).toBeTruthy();
  expect(out.outroTexts).toContain(out.ribbon);
  expect(out.ident && out.ident.alias).toBeTruthy();
  expect(out.outroTexts.some((s: string) => s.includes(out.ident!.alias))).toBeTruthy();
  for (const [name, url] of [['cp20b-duel-stop.png', out.stopPng], ['cp20b-duel-outro.png', out.outroPng]] as const) {
    expect(url.startsWith('data:image/png;base64,')).toBeTruthy();
    const p = shot(name);
    if (p) fs.writeFileSync(p, Buffer.from(url.split(',')[1], 'base64'));
  }
  expect(errors).toEqual([]);
  await ctxB.close();
});
