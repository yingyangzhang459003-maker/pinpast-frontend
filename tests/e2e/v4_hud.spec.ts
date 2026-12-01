import { test, expect, type Page } from '@playwright/test';
import { c, resetBackend, waitReady, tapGeo } from './helpers';

// V4 CP13: 390 px map HUD. Across 6 langs and {home, atlas, play, play with the hint on}, the floating chips
// (hatch legend, sound, hint, timelapse entry, year pill) never cross, stay inside #map-tools and the viewport,
// keep 44 px tap targets, do not overflow, and the sound/hint chips are solid parchment (not the 5 % .btn.chip grey).
const LANGS = ['', '/zh', '/de', '/fr', '/it', '/es'];
const IDS = ['legend-hatch', 'btn-sfx', 'btn-hint', 'tl-entry', 'year-badge'];
const TOOLS = ['legend-hatch', 'btn-sfx', 'btn-hint'];

test.beforeEach(async ({ request }) => resetBackend(request));

async function probe(page: Page, idList: string[] = IDS) {
  return page.evaluate(([ids, tools]) => {
    const vis = (id: string) => {
      const e = document.getElementById(id);
      return e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' ? e : null;
    };
    const r = (e: Element) => {
      const b = e.getBoundingClientRect();
      return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height };
    };
    const area = (a: any, c: any) => Math.max(0, Math.min(a.r, c.r) - Math.max(a.l, c.l)) * Math.max(0, Math.min(a.b, c.b) - Math.max(a.t, c.t));
    const R: Record<string, any> = {};
    for (const id of ids) { const e = vis(id); if (e) R[id] = r(e); }
    const hits: string[] = [];
    const k = Object.keys(R);
    for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) {
      const a = area(R[k[i]], R[k[j]]);
      if (a > 0.5) hits.push(`${k[i]}x${k[j]}=${a.toFixed(1)}`);
    }
    const mt = vis('map-tools');
    const M = mt ? r(mt) : null;
    const tl = vis('timelapse-btn');
    if (tl && M && area(r(tl), M) > 0) hits.push('timelapse-btn x map-tools');
    const out: string[] = [];
    const ovf: string[] = [];
    const bg: Record<string, number> = {};
    const size: Record<string, [number, number]> = {};
    for (const id of tools) {
      const e = vis(id);
      if (!e) continue;
      const b = R[id];
      if (M && (b.l < M.l - 0.5 || b.r > M.r + 0.5 || b.t < M.t - 0.5 || b.b > M.b + 0.5)) out.push(`${id} outside #map-tools`);
      if (b.l < -0.5 || b.r > innerWidth + 0.5) out.push(`${id} outside viewport`);
      if (e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2) ovf.push(id);
      if (id !== 'legend-hatch') {
        size[id] = [b.w, b.h];
        const m = getComputedStyle(e).backgroundColor.match(/rgba?\(([^)]+)\)/);
        const parts = m ? m[1].split(',').map((x) => Number(x.trim())) : [];
        bg[id] = parts.length === 4 ? parts[3] : parts.length === 3 ? 1 : 0;
      }
    }
    return { present: k, hits, out, ovf, bg, size, vw: innerWidth };
  }, [idList, TOOLS] as const);
}

function check(tag: string, p: Awaited<ReturnType<typeof probe>>, expectIds: string[]) {
  for (const id of expectIds) expect(p.present, `${tag}: #${id} visible`).toContain(id);
  expect(p.vw, tag).toBe(390);
  expect(p.hits, `${tag}: intersections`).toEqual([]);
  expect(p.out, `${tag}: containment`).toEqual([]);
  expect(p.ovf, `${tag}: overflow`).toEqual([]);
  for (const [id, [w, h]] of Object.entries(p.size)) {
    expect(w, `${tag}: #${id} width`).toBeGreaterThanOrEqual(44);
    expect(h, `${tag}: #${id} height`).toBeGreaterThanOrEqual(44);
  }
  for (const [id, a] of Object.entries(p.bg)) expect(a, `${tag}: #${id} background alpha`).toBeGreaterThanOrEqual(0.9);
}

test('390 px HUD: 6 langs x home / atlas / play / play+hint, no crossing, solid chips', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'mobile 390x844 only');
  for (const L of LANGS) {
    const tag = L || '/en';
    await page.goto(`${L}/`);
    await waitReady(page);
    check(`${tag} home`, await probe(page), ['legend-hatch', 'btn-sfx']);

    await page.goto(`${L}/italy?y=1478`);
    await waitReady(page);
    await expect(page.locator('#timelapse-btn')).toBeVisible();
    check(`${tag} atlas`, await probe(page), ['legend-hatch', 'btn-sfx', 'tl-entry']);

    await page.goto(`${L}/q/city-rome`);
    await waitReady(page);
    await page.locator('#quest-start').click();
    await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', '0');
    await expect(page.locator('#btn-hint')).toBeVisible();
    check(`${tag} play`, await probe(page), ['legend-hatch', 'btn-sfx', 'btn-hint']);

    await page.locator('#btn-hint').click();
    await expect(page.locator('#btn-hint')).toHaveAttribute('aria-pressed', 'true');
    check(`${tag} play+hint`, await probe(page), ['legend-hatch', 'btn-sfx', 'btn-hint']);
  }
});

// V4 CP15 A2: B accepts A's /c/ duel at 390 px. The "Score to beat" pill (#duel-hud) clears the year pill and the
// map tools in all 6 languages, with the hint off and on, and wraps instead of running under #map-tools.
test('CP15 390 px duel HUD: 6 langs x hint off/on, #duel-hud crosses nothing', async ({ browser, page, request }, info) => {
  test.skip(info.project.name !== 'mobile', 'mobile 390x844 only');
  const ctxA = await browser.newContext({ ...info.project.use });
  const pageA = await ctxA.newPage();
  await pageA.goto('/q/city-rome');
  await waitReady(pageA);
  await pageA.locator('#quest-start').click();
  let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
  for (let i = 0; i < 5; i++) {
    if (i > 0) await pageA.locator('#btn-next').click();
    clk += 10_000;
    await request.post('/api/dev/clock', { data: { now: clk } });
    await expect(pageA.locator('#play-panel')).toHaveAttribute('data-idx', String(i));
    await tapGeo(pageA, info, 41.9, 12.48);
    const resP = pageA.waitForResponse((r) => r.url().includes('/api/guess') && r.request().method() === 'POST');
    await pageA.locator('#btn-confirm').click();
    await resP;
    await expect(pageA.locator('#btn-next')).toBeVisible();
  }
  const finP = pageA.waitForResponse((r) => r.url().includes('/api/finish'));
  await pageA.locator('#btn-next').click();
  const finish = await (await finP).json();
  await expect(pageA.locator('#result')).toBeVisible();
  const code = await pageA.locator('#result').getAttribute('data-challenge-code');
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
  await ctxA.close();
  const HUD_IDS = [...IDS, 'duel-hud'];
  for (const L of LANGS) {
    const tag = L || '/en';
    await page.goto(`${L}/c/${code}`);
    await waitReady(page);
    await page.locator('#challenge-accept').click();
    const start = page.locator('#quest-start');
    if (await start.isVisible().catch(() => false)) await start.click();
    await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', '0');
    await expect(page.locator('#duel-hud')).toBeVisible();
    if (!L) await expect(page.locator('#duel-hud')).toHaveText(c('duel.hud_tpl', { score: finish.total }));
    await expect(page.locator('#btn-hint')).toBeVisible();
    const gap = await page.evaluate(() => {
      const y = document.getElementById('year-badge')!.getBoundingClientRect();
      const d = document.getElementById('duel-hud')!.getBoundingClientRect();
      const t = document.getElementById('map-tools')!.getBoundingClientRect();
      return { below: d.top - y.bottom, right: d.right, toolsLeft: t.left, h: d.height };
    });
    console.log(`CP15 A2 ${tag}: ${JSON.stringify(gap)}`);
    expect(gap.below, `${tag}: HUD below the year pill`).toBeGreaterThanOrEqual(7.5);
    check(`${tag} duel`, await probe(page, HUD_IDS), ['legend-hatch', 'btn-sfx', 'btn-hint', 'year-badge', 'duel-hud']);
    await page.locator('#btn-hint').click();
    await expect(page.locator('#btn-hint')).toHaveAttribute('aria-pressed', 'true');
    check(`${tag} duel+hint`, await probe(page, HUD_IDS), ['legend-hatch', 'btn-sfx', 'btn-hint', 'year-badge', 'duel-hud']);
  }
});
