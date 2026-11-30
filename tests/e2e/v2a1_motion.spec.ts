// V2A-1: copperplate map (relief, waterlines, palette), lazy 15 s timelapse, sound toggle, zero-spoiler stage,
// reveal choreography (seal + local flakes on a close hit), reveal layout (Next always visible), reduced motion.
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { c, resetBackend, waitReady, tapGeo, isMobile, ROOT } from './helpers';

const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/api/bank.json'), 'utf8')).items as Array<{ item_id: string; answer: { lat: number; lng: number } }>;
const realBankPath = path.resolve(ROOT, '../content/bank/italy.jsonl');
const v3BankPath = path.resolve(ROOT, '../content/bank/italy_v3_culture.jsonl');
const realMap = new Map<string, { lat: number; lng: number }>([['ita-00043', { lat: 44.683333, lng: 10.1 }]]);
if (fs.existsSync(realBankPath)) {
  for (const ln of fs.readFileSync(realBankPath, 'utf8').split(/\r?\n/)) {
    if (!ln.trim()) continue;
    const row = JSON.parse(ln);
    if (row.id && row.event && Number.isFinite(row.event.lat) && Number.isFinite(row.event.lng)) {
      realMap.set(row.id, { lat: row.event.lat, lng: row.event.lng });
    }
  }
}
if (fs.existsSync(v3BankPath)) {
  for (const ln of fs.readFileSync(v3BankPath, 'utf8').split(/\r?\n/)) {
    if (!ln.trim()) continue;
    const row = JSON.parse(ln);
    if (typeof row.qid === 'string' && /^Q\d+$/.test(row.qid)) {
      const iid = `itv-${String(Number(row.qid.slice(1)) % 100000).padStart(5, '0')}`;
      const lat = Number(row.landmark?.lat ?? row.lat);
      const lng = Number(row.landmark?.lng ?? row.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) realMap.set(iid, { lat, lng });
    }
  }
}
const answerFor = (id: string) => (bank.find((b) => b.item_id === id)?.answer) ?? realMap.get(id)!;

test.beforeEach(async ({ request }) => resetBackend(request));

// Everything a pre-guess frame must NOT contain: answer-side points, lines, labels, seals, flakes.
async function spoilerCount(page: Page) {
  return page.evaluate(() => {
    const q = document.getElementById('layer-quiz')!;
    return {
      answer: q.querySelectorAll('.answer-pin, .gc-arc, .arc-label, .fx-seal, .fx-ripple.is-ink, .reveal').length,
      lines: q.querySelectorAll('line, path, polyline').length,
      events: document.getElementById('layer-events')!.children.length,
      flakes: document.querySelectorAll('canvas.fx-flakes').length,
      pulse: document.querySelectorAll('.is-answer-pulse').length,
    };
  });
}

test('home: relief is lazy and aligned to clip_bounds; waterlines and fixed palette are drawn; no live noise filters', async ({ page }) => {
  const seen: string[] = [];
  page.on('request', (r) => seen.push(new URL(r.url()).pathname));
  await page.goto('/');
  await waitReady(page);
  const html = await (await page.request.get('/')).text();
  expect(html).not.toContain('relief.webp');
  expect(html).not.toContain('timelapse.js');
  await expect(page.locator('#layer-relief')).toHaveCount(1);
  const geo = await page.evaluate(() => {
    const app = (window as any).ppApp;
    const cb = app.pack.clip_bounds;
    const [x0, y0] = app.projector.toScreen(cb.west, cb.north);
    const [x1, y1] = app.projector.toScreen(cb.east, cb.south);
    const img = document.getElementById('layer-relief')!;
    const order = [...document.getElementById('world')!.children].map((e) => e.id);
    return { want: [x0, y0, x1 - x0, y1 - y0], got: ['x', 'y', 'width', 'height'].map((k) => Number(img.getAttribute(k))), par: img.getAttribute('preserveAspectRatio'), order };
  });
  geo.want.forEach((v, i) => expect(Math.abs(v - geo.got[i])).toBeLessThan(0.01));
  expect(geo.par).toBe('none');
  expect(geo.order.indexOf('layer-relief')).toBeLessThan(geo.order.indexOf('layer-polities'));
  expect(geo.order.indexOf('layer-waterlines')).toBeLessThan(geo.order.indexOf('layer-polities'));
  await expect(page.locator('#layer-waterlines path.waterline')).toHaveCount(3);
  await expect(page.locator('#layer-polities path[data-q="Q4948"]')).toHaveAttribute('fill', '#c8745d');
  await expect(page.locator('#layer-polities path[data-q="Q170174"]')).toHaveAttribute('fill', '#d7b76e');
  expect(await page.locator('feTurbulence, feDisplacementMap').count()).toBe(0);
  await expect(page.locator('#layer-cities .city.is-major')).toHaveCount(5);
  await expect(page.locator('#layer-labels .polity-label.tier-major').first()).toBeAttached();
  expect(seen.some((p) => p.endsWith('/js/timelapse.js'))).toBe(false);
  await expect(page.locator('#legal [data-attr="legal.attr_natural_earth"]')).toHaveText(c('legal.attr_natural_earth'));
});

test('sound toggle is labelled from ui-copy and persists in localStorage', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  const btn = page.locator('#btn-sfx');
  await expect(btn).toHaveAttribute('aria-label', c('map.sfx_mute'));
  await btn.click();
  await expect(btn).toHaveAttribute('aria-label', c('map.sfx_unmute'));
  expect(await page.evaluate(() => localStorage.getItem('pp.sfx_muted'))).toBe('1');
  await page.reload();
  await waitReady(page);
  await expect(page.locator('#btn-sfx')).toHaveAttribute('aria-pressed', 'false');
});

test('15 s timelapse: injected on click, loads the 38 epochs with progress, plays, pauses, scrubs, closes', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await waitReady(page);
  expect(await page.evaluate(() => Boolean((window as any).PP_TIMELAPSE))).toBe(false);
  const btn = page.locator('#era-bar [data-timelapse]');
  await expect(btn).toHaveText(c('map.timelapse_btn'));
  await btn.click();
  await expect(page.locator('#tl-canvas')).toBeAttached();
  await expect(page.locator('#tl-panel')).toHaveAttribute('aria-label', c('map.timelapse_playing'));
  await page.waitForFunction(() => (window as any).PP_TIMELAPSE?.state()?.frames > 0, null, { timeout: 30_000 });
  const st = await page.evaluate(() => (window as any).PP_TIMELAPSE.state());
  expect(st.total).toBe(38);
  expect(st.frames).toBe(38);
  expect(st.playing).toBe(true);
  await expect(page.locator('#tl-caption')).toHaveText(c('map.era.1300.line'));
  await expect(page.locator('#tl-year')).toHaveText(/^1[3-8]\d\d$/);
  // Labels are drawn above the canvas (overlay SVG), a handful per epoch.
  const nLabels = await page.locator('#tl-overlay text.tl-label:not(.is-out)').count(); // outgoing labels fade for 300 ms
  expect(nLabels).toBeGreaterThan(0);
  expect(nLabels).toBeLessThanOrEqual(7);
  await page.waitForTimeout(1200);
  await page.locator('#tl-play').click(); // pause
  await expect(page.locator('#tl-play')).toHaveText(c('map.timelapse_resume'));
  const ms1 = (await page.evaluate(() => (window as any).PP_TIMELAPSE.state())).ms;
  expect(ms1).toBeGreaterThan(300);
  await page.waitForTimeout(400);
  expect((await page.evaluate(() => (window as any).PP_TIMELAPSE.state())).ms).toBe(ms1);
  await page.locator('#tl-scrub').fill('1000');
  await expect(page.locator('#tl-caption')).toHaveText(c('map.era.1861.line'));
  await expect(page.locator('#tl-canvas')).toHaveAttribute('data-year', '1871');
  await page.locator('#tl-close').click();
  await expect(page.locator('#tl-canvas')).toHaveCount(0);
  await expect(page.locator('#tl-labels')).toHaveCount(0);
  await expect(page.locator('#tl-overlay')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.classList.contains('is-timelapse'))).toBe(false);
  // The live SVG map is untouched and clickable again.
  await expect(page.locator('#layer-polities')).toHaveAttribute('data-year', '1478');
});

test('reduced motion: timelapse never autoplays; Next era steps through the five chapters', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await waitReady(page);
  await page.locator('#era-bar [data-timelapse]').click();
  await page.waitForFunction(() => (window as any).PP_TIMELAPSE?.state()?.frames > 0, null, { timeout: 30_000 });
  await page.waitForTimeout(600);
  const st = await page.evaluate(() => (window as any).PP_TIMELAPSE.state());
  expect(st.playing).toBe(false);
  expect(st.ms).toBe(0);
  const next = page.locator('#tl-next');
  await expect(next).toBeVisible();
  await expect(next).toHaveText(c('map.timelapse_next_era'));
  const chapters: number[] = [];
  for (let i = 0; i < 4; i++) {
    await next.click();
    chapters.push((await page.evaluate(() => (window as any).PP_TIMELAPSE.state())).chapter);
  }
  expect(chapters).toEqual([1, 2, 3, 4]);
  await expect(page.locator('#tl-caption')).toHaveText(c('map.era.1861.line'));
  await page.keyboard.press('Escape');
  await expect(page.locator('#tl-canvas')).toHaveCount(0);
});

test('tour stop: zero spoilers before the guess; close hit gets seal + local flakes; reveal layout keeps Next visible', async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.goto('/q/italy-warmup');
  await waitReady(page);
  await page.locator('#tour-skip').click();
  await expect(page.locator('#tour-stage')).toBeVisible();
  await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', '0');
  const zoom0 = Number(await page.locator('#map').getAttribute('data-zoom'));
  await page.waitForTimeout(800);
  expect(await spoilerCount(page)).toEqual({ answer: 0, lines: 0, events: 0, flakes: 0, pulse: 0 });
  expect(Number(await page.locator('#map').getAttribute('data-zoom'))).toBeLessThanOrEqual(zoom0 + 0.01);
  // Whole-polity stage focus is the only allowed map emphasis before the guess.
  const focused = await page.evaluate(() => {
    const app = (window as any).ppApp;
    const year = Number(app.grpPolities.dataset.year);
    const path = app.grpPolities.querySelector('path.polity[data-q="Q170174"]');
    if (!path) return 'no-papal-path';
    (window as any).PP_FX.STAGE_FOCUS[9] = 'Q170174';
    app._fxStageFocus(9, year);
    return document.querySelectorAll('.is-stage-focus').length === 1 && path.classList.contains('is-stage-focus') && path.tagName;
  });
  expect(focused).toBe('path');
  expect((await spoilerCount(page)).answer).toBe(0);
  // Pin drop (player's own point only), still no answer-side elements.
  const item = (await page.locator('#play-panel').getAttribute('data-item'))!;
  const ans = answerFor(item);
  await tapGeo(page, info, ans.lat + 0.02, ans.lng + 0.02);
  await expect(page.locator('#layer-quiz .guess-pin')).toHaveCount(1);
  expect((await spoilerCount(page)).answer).toBe(0);
  // The flake canvas lives for 600 ms only: record it the moment it is added.
  await page.evaluate(() => {
    const w = window as any;
    w.__flakes = [];
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n: any) => {
      if (n.tagName === 'CANVAS' && n.classList.contains('fx-flakes')) {
        const r = n.getBoundingClientRect();
        w.__flakes.push({ count: n.dataset.count, w: Math.round(r.width), h: Math.round(r.height), t: performance.now() });
      }
    }))).observe(document.getElementById('viewport-frame')!, { childList: true });
  });
  const resP = page.waitForResponse((r) => r.url().includes('/api/guess'));
  await page.locator('#btn-confirm').click();
  const reveal = (await (await resP).json()).reveal;
  expect(reveal.km).toBeLessThan(15);
  await expect(page.locator('#layer-quiz .answer-pin.is-cinnabar')).toHaveCount(1);
  await expect(page.locator('#layer-quiz .fx-seal')).toHaveCount(1, { timeout: 3000 });
  await expect(page.locator('#layer-quiz .fx-seal')).toHaveAttribute('aria-label', c('play.bullseye_stamp'));
  await page.waitForFunction(() => (window as any).__flakes.length > 0, null, { timeout: 3000 });
  const fl = await page.evaluate(() => (window as any).__flakes);
  expect(fl).toHaveLength(1);
  expect(fl[0]).toMatchObject({ count: isMobile(info) ? '12' : '24', w: 160, h: 160 });
  await expect(page.locator('canvas.fx-flakes')).toHaveCount(0, { timeout: 2000 });
  await expect(page.locator('#q-pts')).toHaveText(c('play.pts_tpl', { pts: reveal.pts }));
  await expect(page.locator('.emoji-cell[data-tier="0"]')).toHaveCount(1);
  // Reveal framing floor: even a near-exact hit keeps a wide view (k never above the 4x cap).
  expect(Number(await page.locator('#map').getAttribute('data-zoom'))).toBeLessThanOrEqual(4);
  // Layout: confirm / clear hidden, stage card and Next both visible without scrolling.
  await expect(page.locator('#btn-confirm')).toBeHidden();
  await expect(page.locator('#btn-clear')).toBeHidden();
  await expect(page.locator('#btn-next')).toBeInViewport({ ratio: 1 });
  if (!isMobile(info)) await expect(page.locator('#tour-stage')).toBeInViewport();
  await page.locator('.sheet-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await expect(page.locator('#btn-next')).toBeInViewport({ ratio: 1 });
  if (!isMobile(info)) await expect(page.locator('#tour-stage')).toBeInViewport();
});

test('far miss: no seal, no flakes; distance label is moved off both pins', async ({ page }, info) => {
  await page.goto('/q/italy-warmup');
  await waitReady(page);
  await page.locator('#tour-skip').click();
  const item = (await page.locator('#play-panel').getAttribute('data-item'))!;
  const ans = answerFor(item);
  await tapGeo(page, info, ans.lat - 0.9, ans.lng + 0.9);
  await page.locator('#btn-confirm').click();
  await expect(page.locator('path.gc-arc')).toHaveCount(1);
  await page.waitForTimeout(900);
  expect(await page.locator('.fx-seal, canvas.fx-flakes').count()).toBe(0);
  await expect(page.locator('.arc-label.is-placed')).toHaveCount(1);
  const check = await page.evaluate(() => {
    const arc = document.querySelector('path.gc-arc')!;
    const acs = getComputedStyle(arc);
    const lab = document.querySelector('.arc-label')!.getBoundingClientRect();
    const pinClear = [...document.querySelectorAll('#layer-quiz .pin')].every((p) => {
      const r = p.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const qx = Math.max(lab.left, Math.min(cx, lab.right));
      const qy = Math.max(lab.top, Math.min(cy, lab.bottom));
      return Math.hypot(qx - cx, qy - cy) >= r.width / 2 - 1;
    });
    const cityClear = [...document.querySelectorAll('#layer-cities text')].every((el) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return true;
      return lab.right < r.left || lab.left > r.right || lab.bottom < r.top || lab.top > r.bottom;
    });
    return { vectorEffect: acs.vectorEffect, dasharray: acs.strokeDasharray, pinClear, cityClear };
  });
  expect(check.vectorEffect).toBe('none');
  expect(check.dasharray).toBe('none');
  expect(check.pinClear).toBe(true);
  expect(check.cityClear).toBe(true);
});
