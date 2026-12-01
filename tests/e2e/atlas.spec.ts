import { test, expect } from '@playwright/test';
import { c, resetBackend, waitReady, isMobile, playRun, findAtlasWindowWithEvents } from './helpers';

test.beforeEach(async ({ request }) => resetBackend(request));

const H2 = ['Republic of Venice', 'Duchy of Milan', 'Republic of Florence', 'Papal States', 'Kingdom of Naples'];

test('D7: /italy?y=1478 shows the five H2 polities; clicking one names it; screenshot', async ({ page }, info) => {
  await page.goto('/italy?y=1478');
  await waitReady(page);
  await expect(page.locator('#year-label')).toHaveText('1478');
  for (const n of H2) await expect(page.locator(`#layer-polities path[data-n="${n}"]`)).toHaveCount(1);
  await expect(page.locator('#layer-modern path.region').first()).toBeAttached();
  await page.screenshot({ path: info.outputPath(`atlas-1478-${info.project.name}.png`), fullPage: false });
  // Udine (Friuli) lies inside the Cliopatria "Republic of Venice" polygon for 1475–1481 and away from event pins.
  const pt = await page.evaluate(() => (window as any).ppApp.geoToClient(46.0626, 13.2348));
  if (isMobile(info)) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
  await expect(page.locator('#bubble .bubble-name')).toHaveText('Republic of Venice');
  await expect(page.locator('#bubble .bubble-attr')).toHaveText(c('legal.attr_cliopatria'));
  expect(await page.locator('#bubble a').getAttribute('rel')).toBe('noopener noreferrer');
});

test('atlas event card → "Open the map at {year}" keeps the year and drops a pin', async ({ page }, info) => {
  await page.goto('/italy?y=1478');
  await waitReady(page);
  const { picked } = await findAtlasWindowWithEvents(page, 1);
  if (picked.year !== 1478) {
    await page.goto(`/italy?y=${picked.year}`);
    await waitReady(page);
  }
  const pin = page.locator(`#layer-events [data-event-id="${picked.item_id}"]`);
  await expect(pin).toBeAttached();
  // At 390px or dense neighborhoods, overlapping 44px hit areas require zooming in first.
  if (isMobile(info)) {
    await page.evaluate(([la, ln]) => (window as any).ppApp.centerOn(la, ln, 6), [picked.lat, picked.lng]);
  }
  await pin.click();
  const card = page.locator('#atlas-card .learn-card');
  await expect(card).toBeVisible();
  await card.locator('.card-map').click();
  const esc = (n: number) => String(n).replace('.', '\\.');
  await expect(page).toHaveURL(new RegExp(`/italy\\?y=${picked.year}&lat=${esc(picked.lat)}&lng=${esc(picked.lng)}&z=4$`));
  await expect(page.locator('#layer-quiz .answer-pin')).toHaveCount(1);
});

test('result page "Open the map at {atlas_year}" lands on /italy?y={atlas_year}', async ({ page }, info) => {
  await page.goto('/daily');
  await waitReady(page);
  const { finish } = await playRun(page, info);
  await page.locator('#btn-map').click();
  await expect(page).toHaveURL(new RegExp(`/italy\\?y=${finish.atlas_year}$`));
  await expect(page.locator('#year-label')).toHaveText(String(finish.atlas_year));
  await expect(page.locator('#layer-polities path').first()).toBeAttached();
});

test('V4 CP11: an atlas event with a landmark shows the self-hosted photo + Commons credit on its card', async ({ page }, info) => {
  await page.goto('/italy?y=1478');
  await waitReady(page);
  // Pick a visible event (mock: atlas flag; real Worker: already-scheduled items only) whose landmark has a photo.
  const picked = await page.evaluate(async () => {
    const credits = await (await fetch('/packs/italy/landmark-credits.json')).json();
    const has = (ev: any) => {
      const q = (ev.card && ev.card.landmark && ev.card.landmark.qid) || credits.items[ev.item_id];
      return q && credits.landmarks[q] && /^\/img\/landmarks\/Q\d+\.webp$/.test(credits.landmarks[q].local_path || '') ? { q, c: credits.landmarks[q] } : null;
    };
    for (let from = 1300; from <= 1871; from += 50) {
      const r = await fetch(`/api/atlas/events?pack=italy&from=${from}&to=${Math.min(from + 49, 1871)}`);
      if (!r.ok) continue;
      for (const ev of (await r.json()).events || []) {
        const hit = has(ev);
        if (hit) return { item_id: ev.item_id, year: ev.year, lat: ev.lat, lng: ev.lng, qid: hit.q, src: hit.c.local_path, page: hit.c.commons_page };
      }
    }
    return null;
  });
  expect(picked, 'an atlas-visible event with a landmark photo').toBeTruthy();
  await page.goto(`/italy?y=${picked!.year}`);
  await waitReady(page);
  const pin = page.locator(`#layer-events [data-event-id="${picked!.item_id}"]`);
  await expect(pin).toBeAttached();
  await page.evaluate(([la, ln]) => (window as any).ppApp.centerOn(la, ln, 7), [picked!.lat, picked!.lng]);
  await pin.click();
  const card = page.locator('#atlas-card .learn-card');
  await expect(card).toBeVisible();
  const fig = card.locator('figure.pp-lm');
  await expect(fig).toHaveAttribute('data-lm', picked!.qid);
  const img = fig.locator('img.pp-lm-photo');
  await expect(img).toHaveAttribute('src', picked!.src);
  await expect(img).toHaveAttribute('loading', 'lazy');
  await img.scrollIntoViewIfNeeded();
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(fig.locator('figcaption a')).toHaveAttribute('href', picked!.page);
  await expect(card.locator('.pp-era-banner')).toHaveCount(0);
  const sw = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sw).toBeLessThanOrEqual(0);
  await expect(page.locator('#atlas-card figure.pp-lm')).toHaveCount(1);
  if (process.env.V4_SHOTS_DIR) await page.screenshot({ path: `${process.env.V4_SHOTS_DIR}/${info.project.name}-atlas-photo.png` });
});

test('V4 CP12: #atlas-nav counts the window and jumps to the nearest visible year (no spoilers, 390px safe)', async ({ page }, info) => {
  const isEvents = (r: { url(): string }) => r.url().includes('/api/atlas/events');
  type Nav = { events: Array<{ year: number }>; prev_year: number | null; next_year: number | null };
  const first = page.waitForResponse(isEvents);
  await page.goto('/italy?y=1478');
  await waitReady(page);
  const a = (await (await first).json()) as Nav;
  // Old-field compatibility plus the new fields.
  expect(Array.isArray(a.events)).toBe(true);
  expect(a.prev_year === null || Number.isInteger(a.prev_year)).toBe(true);
  expect(a.next_year === null || Number.isInteger(a.next_year)).toBe(true);
  if (isMobile(info)) await page.evaluate(() => (window as any).ppApp.setSheet('half'));

  const nav = page.locator('.atlas-intro #atlas-nav');
  await expect(nav).toBeVisible();
  const count = page.locator('#atlas-count');
  await expect(count).not.toHaveText('');
  if (a.events.length) await expect(count).toContainText(String(a.events.length));
  const prev = page.locator('#atlas-prev-year');
  const next = page.locator('#atlas-next-year');
  if (a.prev_year === null) await expect(prev).toBeDisabled();
  else await expect(prev).toContainText(String(a.prev_year));

  // 390px: tap targets >= 44px, text >= 12px, nothing overflows sideways, nav is not on the map chrome.
  for (const b of [prev, next]) {
    const m = await b.evaluate((el) => ({ h: el.getBoundingClientRect().height, fs: parseFloat(getComputedStyle(el).fontSize), ow: el.scrollWidth - el.clientWidth }));
    expect(m.h).toBeGreaterThanOrEqual(44);
    expect(m.fs).toBeGreaterThanOrEqual(12);
    expect(m.ow).toBeLessThanOrEqual(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.locator('#atlas-card #atlas-nav').count()).toBe(0);

  test.skip(a.next_year === null, 'no later visible year in this backend');
  await expect(next).toBeEnabled();
  await expect(next).toContainText(String(a.next_year));
  const second = page.waitForResponse(isEvents);
  await next.click();
  const b = (await (await second).json()) as Nav;
  await expect(page.locator('#year-label')).toHaveText(String(a.next_year));
  await expect(page).toHaveURL(new RegExp(`/italy\\?y=${a.next_year}$`));
  // The jump lands on a window that really holds that visible year.
  expect(b.events.some((e) => e.year === a.next_year)).toBe(true);
  expect(b.prev_year).not.toBeNull();
  expect(b.prev_year as number).toBeLessThan(a.next_year as number);
  await expect(prev).toBeEnabled();
  await expect(prev).toContainText(String(b.prev_year));
  if (b.next_year === null) await expect(next).toBeDisabled();
  if (process.env.V4_SHOTS_DIR) await page.screenshot({ path: `${process.env.V4_SHOTS_DIR}/${info.project.name}-atlas-nav.png` });

  const third = page.waitForResponse(isEvents);
  await prev.click();
  const c3 = (await (await third).json()) as Nav;
  await expect(page.locator('#year-label')).toHaveText(String(b.prev_year));
  expect(c3.events.some((e) => e.year === b.prev_year)).toBe(true);
});

test('V4 CP14: open event writes ?e=, deep link reopens it with is-focus, copy link sends text + URL', async ({ page }, info) => {
  await page.addInitScript(() => {
    const w = window as any;
    w.__clip = [];
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { w.__clip.push(s); } }, configurable: true });
  });
  await page.goto('/italy?y=1478');
  await waitReady(page);
  const { picked } = await findAtlasWindowWithEvents(page, 1);
  await page.goto(`/italy?y=${picked.year}`);
  await waitReady(page);
  const pin = page.locator(`#layer-events [data-event-id="${picked.item_id}"]`);
  await expect(pin).toBeAttached();
  if (isMobile(info)) await page.evaluate(([la, ln]) => (window as any).ppApp.centerOn(la, ln, 6), [picked.lat, picked.lng]);
  await pin.click();
  await expect(page.locator('#atlas-card .learn-card')).toHaveAttribute('data-item', picked.item_id);
  await expect(page).toHaveURL(new RegExp(`/italy\\?y=${picked.year}&e=${picked.item_id}$`));
  await expect(pin).toHaveClass(/is-focus/);

  // Fresh load of the shared link.
  await page.goto(`/italy?y=${picked.year}&e=${picked.item_id}`);
  await waitReady(page);
  await expect(page.locator('#atlas-card .learn-card')).toHaveAttribute('data-item', picked.item_id);
  await expect(page.locator(`#layer-events [data-event-id="${picked.item_id}"]`)).toHaveClass(/is-focus/);
  await expect(page.locator('#layer-events .is-focus')).toHaveCount(1);
  const btn = page.locator('#atlas-copy-link');
  await expect(btn).toHaveText(c('atlas_share.copy_btn'));
  await btn.scrollIntoViewIfNeeded();
  const box = await btn.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  if (isMobile(info)) expect(box!.x + box!.width).toBeLessThanOrEqual(390.5);
  await btn.click();
  await expect.poll(() => page.evaluate(() => (window as any).__clip.length)).toBe(1);
  const text = await page.evaluate(() => (window as any).__clip[0] as string);
  const origin = new URL(page.url()).origin;
  const url = `${origin}/italy?y=${picked.year}&e=${picked.item_id}`;
  const ev = await page.evaluate((id) => { const e = (window as any).ppApp._atlasEvents.get(id); return { title: e.title, year: e.year }; }, picked.item_id);
  expect(text).toBe(c('atlas_share.text_tpl', { year: ev.year, title: ev.title, url }));
  await expect(page).toHaveURL(new RegExp(`&e=${picked.item_id}$`));
});

test('V4 CP14: bad, missing or not-yet-visible ?e= opens nothing and is dropped from the URL', async ({ page }) => {
  // fx-012 (1471) is in the mock bank but not atlas-visible: same as an unscheduled future item on the Worker.
  await page.goto('/italy?y=1471');
  await waitReady(page);
  const ids = await page.evaluate(async () => ((await (await fetch('/api/atlas/events?pack=italy&from=1461&to=1481')).json()).events || []).map((e: any) => e.item_id));
  expect(ids).not.toContain('fx-012');
  for (const e of ['bad', 'ita-99999', 'fx-012', 'ita-0001%3Cx']) {
    await page.goto(`/italy?y=1471&e=${e}`);
    await waitReady(page);
    await expect(page).toHaveURL(/\/italy\?y=1471$/);
    await expect(page.locator('#atlas-card .learn-card')).toHaveCount(0);
    await expect(page.locator('#atlas-copy-link')).toHaveCount(0);
    await expect(page.locator('#layer-events .is-focus')).toHaveCount(0);
  }
});
