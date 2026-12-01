import { test, expect, type Page, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { c, resetBackend, waitReady, tapGeo, isMobile, answerQuestion, nextQuestion } from './helpers';

// V4 CP20: R9-3 #chr-best on a solo City Blitz (between #stamp-banner and #result-chronicle, 390 px fits),
// R9-1 the recap film drawn on a real 720x1280 canvas (zh footer /zh/c/, stop name, year, figurine medal, origin-clean)
// with two frames written to V4_SHOTS_DIR, and the same-day Daily name gate.
// Works on the mock (dev clock 2026-12-01) and on `wrangler dev` (E2E_BASE_URL, dev clock 2026-12-03).
const VENICE = { lat: 45.4375, lng: 12.3358 };

test.beforeEach(async ({ request }, info) => {
  test.skip(isMobile(info), 'desktop project; the 390 px check sets the viewport itself');
  await resetBackend(request);
});

function shot(name: string) {
  const dir = process.env.V4_SHOTS_DIR;
  if (!dir) return null;
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, name);
}

async function playVenice(page: Page, info: TestInfo, request: any) {
  let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
  await page.locator('#quest-start').click();
  for (let i = 0; i < 5; i++) {
    if (i > 0) await page.locator('#btn-next').click();
    await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', String(i));
    clk += 10_000;
    await request.post('/api/dev/clock', { data: { now: clk } });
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

async function loadRecap(page: Page) {
  await page.evaluate(() => new Promise<void>((res, rej) => {
    if ((window as any).PP_RECAP) return res();
    const s = document.createElement('script');
    s.src = '/js/recap_video.js';
    s.onload = () => res();
    s.onerror = () => rej(new Error('recap_video.js'));
    document.head.append(s);
  }));
}

test('R9-3 en City Blitz Venice: #chr-best between the stamp banner and the chronicle, closest km, 390 px fits', async ({ page, request }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/q/city-venice');
  await waitReady(page);
  const fin = await playVenice(page, info, request);
  const best = page.locator('#chr-best');
  await expect(best).toBeVisible();
  const order = await page.evaluate(() => {
    const b = document.getElementById('chr-best')!;
    return { prev: b.previousElementSibling && b.previousElementSibling.id, next: b.nextElementSibling && b.nextElementSibling.id, role: b.getAttribute('role') };
  });
  expect(order).toEqual({ prev: 'stamp-banner', next: 'result-chronicle', role: 'note' });
  const kms: number[] = fin.kms.map(Number);
  const min = Math.min(...kms);
  const idx = kms.indexOf(min);
  expect(min).toBeLessThan(50);
  await expect(best).toHaveAttribute('data-idx', String(idx));
  await expect(best).toHaveAttribute('data-km', String(min));
  const text = await best.innerText();
  expect(text.startsWith('Closest pin: ')).toBeTruthy();
  expect(text.endsWith(`(${c('chronicle.km_tpl', { km: min })})`)).toBeTruthy();
  // Same stop title as that row in the chronicle.
  const rowTitle = await page.locator(`#result-chronicle .chr-stop[data-idx="${idx}"] .chr-title`).textContent();
  expect(text).toBe(c('chronicle.best_pin_tpl', { stop: String(rowTitle), km: c('chronicle.km_tpl', { km: min }) }));
  expect(await best.evaluate((el) => getComputedStyle(el).borderLeftColor)).toBe('rgb(198, 149, 43)');

  await page.setViewportSize({ width: 390, height: 844 });
  await best.scrollIntoViewIfNeeded();
  const r = await page.evaluate(() => {
    const el = document.scrollingElement || document.documentElement;
    const b = document.getElementById('chr-best')!.getBoundingClientRect();
    return { sw: el.scrollWidth, cw: el.clientWidth, right: b.right };
  });
  expect(r.sw).toBeLessThanOrEqual(r.cw + 1);
  expect(r.right).toBeLessThanOrEqual(391);
  const p = shot('cp20-best-pin-390.png');
  if (p) await page.screenshot({ path: p });
  expect(errors).toEqual([]);
});

test('R9-1 zh City Blitz Venice: recap frames on a real canvas (zh footer, stop name, year, medal), PNGs to V4_SHOTS_DIR', async ({ page, request }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/zh/');
  await waitReady(page);
  // Pride identity: figurine 02, title a7, camp Venice (the picker UI itself is covered by v4_pride).
  const put = await page.evaluate(async () => {
    const r = await fetch('/api/me/profile', { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ alias_id: 7, figurine: '02', home_city: 'venice' }) });
    localStorage.setItem('pp.profile', JSON.stringify({ alias_id: 7, figurine: '02', home_city: 'venice' }));
    return r.status;
  });
  expect(put).toBe(200);
  await page.goto('/zh/q/city-venice');
  await waitReady(page);
  await playVenice(page, info, request);
  await loadRecap(page);
  const out = await page.evaluate(async () => {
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
    const ph1 = R.drawFrame(x, sc, 2800).phase;
    const stopTexts = drawn.splice(0);
    R.drawFrame(x, sc, 3300);
    drawn.length = 0;
    const stopPng = cv.toDataURL('image/png');
    const ring = Array.from(x.getImageData(659, 26, 1, 1).data);
    const ph2 = R.drawFrame(x, sc, 14600).phase;
    const outroTexts = drawn.splice(0);
    const outroPng = cv.toDataURL('image/png');
    const s0 = sc.stops[0];
    return {
      ph1, ph2, stopTexts, outroTexts, stopPng, outroPng, ring,
      w: cv.width, h: cv.height,
      year: String(s0.year), name: s0.name,
      chronicleName: w.PP_CHRONICLE.stopName({ reveal: s0.reveal }),
      ident: sc.extras && sc.extras.ident ? { alias: sc.extras.ident.alias, camp: sc.extras.ident.camp, img: Boolean(sc.extras.ident.img) } : null,
      code: sc.data.code,
      domain: sc.data.brand.domain,
    };
  });
  expect(out.ph1).toBe('stop');
  expect(out.ph2).toBe('outro');
  expect([out.w, out.h]).toEqual([720, 1280]);
  expect(out.stopTexts).toContain(out.year);
  expect(out.name).toBeTruthy();
  expect(out.name).toBe(out.chronicleName);
  expect(out.stopTexts).toContain(out.name);
  expect(out.outroTexts.some((s: string) => s.includes(`${out.domain}/zh/c/${out.code}`))).toBeTruthy();
  expect(out.ident).toMatchObject({ img: true });
  expect(out.ident.alias).toBeTruthy();
  expect(out.outroTexts.some((s: string) => s.includes(out.ident.alias) && s.includes(out.ident.camp))).toBeTruthy();
  // Gold medal ring (#c6952b) at the top right of the frame (poster cx 674 - 15 = 659, ring at r 38..43).
  const [r, g, b] = out.ring;
  expect(r).toBeGreaterThan(150);
  expect(g).toBeGreaterThan(100);
  expect(b).toBeLessThan(110);
  for (const [name, url] of [['cp20-recap-stop.png', out.stopPng], ['cp20-recap-outro.png', out.outroPng]] as const) {
    expect(url.startsWith('data:image/png;base64,')).toBeTruthy();
    const p = shot(name);
    if (p) fs.writeFileSync(p, Buffer.from(url.split(',')[1], 'base64'));
  }
  expect(errors).toEqual([]);
});

test('R9-1 same-day Daily: recap stops carry years only; a City Blitz stop keeps its name', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/daily');
  await waitReady(page);
  for (let i = 0; i < 5; i++) {
    await answerQuestion(page, info, i);
    if (i < 4) await nextQuestion(page);
  }
  const finP = page.waitForResponse((r) => r.url().includes('/api/finish'));
  await page.locator('#btn-next').click();
  await finP;
  await expect(page.locator('#result')).toBeVisible();
  await loadRecap(page);
  const out = await page.evaluate(async () => {
    const w = window as any;
    const R = w.PP_RECAP;
    const app = w.ppApp;
    const q = app.challenge;
    const hasName = (r: any) => Boolean(r && w.PP_CHRONICLE && w.PP_CHRONICLE.stopName({ reveal: r }));
    const namedIdx = q.reveals.findIndex(hasName);
    const probeIdx = namedIdx >= 0 ? namedIdx : q.reveals.findIndex(Boolean);
    const origReveal = q.reveals[probeIdx];
    const probeReveal = namedIdx >= 0
      ? origReveal
      : { ...origReveal, card: { ...(origReveal && origReveal.card), polity: 'Republic of Venice' } };
    let sc: any;
    if (namedIdx < 0) q.reveals[probeIdx] = probeReveal;
    try {
      sc = R.makeScene(app);
    } finally {
      if (namedIdx < 0) q.reveals[probeIdx] = origReveal;
    }
    const cv = document.createElement('canvas');
    cv.width = R.W;
    cv.height = R.H;
    const x = cv.getContext('2d')!;
    const drawn: string[] = [];
    const orig = x.fillText.bind(x);
    x.fillText = (s: string, a: number, b: number) => { drawn.push(String(s)); return orig(s, a, b); };
    const stopPos = Math.max(0, sc.stops.findIndex((s: any) => s.idx === probeIdx));
    const stopSlot = 10000 / Math.max(1, sc.stops.length);
    R.drawFrame(x, sc, Math.round(1500 + stopPos * stopSlot + Math.min(1800, stopSlot * 0.9)));
    const stop = { reveal: probeReveal };
    return {
      kind: q.kind, date: q.date, today: app.today(), playDate: app.playDate(),
      names: sc.stops.map((s: any) => s.name), years: sc.stops.map((s: any) => s.year),
      probeYear: sc.stops[stopPos] && sc.stops[stopPos].year,
      drawn,
      chronicleName: w.PP_CHRONICLE ? w.PP_CHRONICLE.stopName(stop) : null,
      sameDayGate: R.stopLabel(stop, q, [app.today(), app.playDate()]),
      pastDaily: R.stopLabel(stop, { kind: 'daily', date: '2026-01-01' }, [app.today(), app.playDate()]),
      blitz: R.stopLabel(stop, { kind: 'quest', slug: 'city-venice', date: q.date }, [app.today(), app.playDate()]),
    };
  });
  expect(out.kind).toBe('daily');
  expect([out.today, out.playDate]).toContain(out.date);
  expect(out.names.every((n: string) => n === '')).toBeTruthy();
  expect(out.years.every((y: number) => Number.isInteger(y))).toBeTruthy();
  expect(out.drawn).toContain(String(out.probeYear));
  expect(out.chronicleName).toBeTruthy();
  expect(out.sameDayGate).toBe('');
  expect(out.drawn).not.toContain(out.chronicleName);
  expect(out.pastDaily).toBe(out.chronicleName);
  expect(out.blitz).toBe(out.chronicleName);
  expect(errors).toEqual([]);
});
