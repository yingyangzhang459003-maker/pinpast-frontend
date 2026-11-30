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
