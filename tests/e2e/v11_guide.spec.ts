import { test, expect } from '@playwright/test';
import { c, resetBackend, waitReady, playRun, tapGeo, isMobile, pack } from './helpers';

// V1.1 guidance: nav, home states, map teaching layer, 1478 warm-up, hint, tour finale.
test.beforeEach(async ({ request }) => resetBackend(request));

test('nav: three primary entries + More (Countdown / Pass / Account / Support); Esc closes; translate=no on brand', async ({ page }, info) => {
  await page.goto('/');
  await waitReady(page);
  await expect(page.locator('#brand-mark')).toHaveAttribute('translate', 'no');
  if (isMobile(info)) {
    await page.locator('#menu-btn').click();
    await expect(page.locator('#nav-links')).toBeVisible();
  }
  await expect(page.locator('#nav-tour')).toHaveText(c('nav.warmup'));
  await expect(page.locator('#nav-daily')).toHaveText(c('nav.daily5'));
  await expect(page.locator('#nav-map')).toHaveText(c('nav.atlas'));
  const more = page.locator('#nav-more-menu');
  if (!isMobile(info)) {
    await expect(more).toBeHidden();
    await page.locator('#nav-more-btn').click();
    await expect(page.locator('#nav-more-btn')).toHaveAttribute('aria-expanded', 'true');
  }
  await expect(more).toBeVisible();
  for (const k of ['nav.countdown', 'nav.pricing', 'nav.account', 'nav.support']) await expect(more).toContainText(c(k));
  await page.keyboard.press('Escape');
  if (!isMobile(info)) await expect(more).toBeHidden();
  else await expect(page.locator('#nav-links')).toBeHidden();
});

test('home map teaches: city names, polity labels (translate=no), year pill, era bar, legend; tapping land opens the bubble', async ({ page }, info) => {
  await page.goto('/');
  await waitReady(page);
  await expect(page.locator('#layer-cities')).toHaveAttribute('translate', 'no');
  await expect(page.locator('#layer-labels')).toHaveAttribute('translate', 'no');
  await expect(page.locator('#layer-cities .city')).toHaveCount(pack.cities.length);
  await expect(page.locator('#layer-labels .polity-label:not(.is-hidden)').first()).toBeVisible();
  await expect(page.locator('#year-badge')).toHaveText(c('map.shown_tpl', { year: pack.years.atlas_default }));
  await expect(page.locator('#legend-hatch')).toContainText(c('map.legend_hatch'));
  await expect(page.locator('#era-bar .era-btn')).toHaveCount(5);
  await page.locator('#era-bar .era-btn[data-year="1861"]').click();
  await expect(page.locator('#year-badge')).toHaveText(c('map.shown_tpl', { year: 1861 }));
  await expect(page.locator('#layer-polities')).toHaveAttribute('data-year', '1861');
  if (!isMobile(info)) await expect(page.locator('#era-line')).toHaveText(c('map.era.1861.line'));
  await tapGeo(page, info, 43.0, 12.5);
  await expect(page.locator('#bubble')).toBeVisible();
  await expect(page.locator('#bubble .bubble-name')).toHaveAttribute('translate', 'no');
});

test('home state machine: tour done → Daily Challenge CTA; departure date set → countdown pin CTA', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await page.evaluate(() => localStorage.setItem('pp.tour_done.italy', '1'));
  await page.reload();
  await waitReady(page);
  await expect(page.locator('#cta-daily')).toHaveText(c('home.daily_cta_v11'));
  await expect(page.locator('#cta-tour')).toHaveCount(0);
  await expect(page.locator('#row-tour')).toBeVisible();
  // Set a departure 10 days after the dev clock (2026-12-01) through the real countdown form.
  await page.goto('/italy/daily');
  await waitReady(page);
  await page.locator('#depart-date').fill('2026-12-11');
  const dl = page.waitForEvent('download').catch(() => null);
  await page.locator('#countdown-save').click();
  await dl;
  await page.goto('/');
  await waitReady(page);
  await expect(page.locator('#cta-countdown')).toHaveAttribute('href', '/italy/daily');
  await expect(page.locator('#cta-countdown')).toContainText(/days? left/);
});

test('tour: 1478 warm-up (wrong tap explained → Venice → Papal States) then 5 stops, coach tip, finale + timeline card', async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.goto('/q/italy-warmup');
  await waitReady(page);
  await expect(page.locator('#tour-landing')).toBeVisible();
  await expect(page.locator('#quest-start')).toBeHidden();
  await expect(page.locator('#layer-polities')).toHaveAttribute('data-year', '1478');
  // Fixture 1478 epoch: the warm-up targets exist and are highlighted one at a time.
  await expect(page.locator('#layer-polities path.is-tour-target')).toHaveCount(1);
  await tapGeo(page, info, 45.07, 7.69); // Turin area: not Venice
  await expect(page.locator('#tour-feedback')).not.toBeEmpty();
  await expect(page.locator('#tour-landing')).toHaveAttribute('data-step', '0');
  await tapGeo(page, info, 45.44, 12.0); // Venetian mainland
  await expect(page.locator('#tour-landing')).toHaveAttribute('data-step', '1');
  await expect(page.locator('#tour-prompt')).toHaveText(c('tour.warmup.prompt_2'));
  await tapGeo(page, info, 42.9, 12.6); // Umbria / Papal States
  await expect(page.locator('#tour-landing')).toHaveAttribute('data-step', 'done');
  await expect(page.locator('#quest-start')).toHaveText(c('tour.warmup.start_cta'));
  await page.locator('#quest-start').click();
  await expect(page.locator('#tour-stage')).toBeVisible();
  await expect(page.locator('#tour-coach')).toHaveText(c('tour.coach'));
  // Tour runs show city names by default and offer no hint toggle.
  await expect(page.locator('#layer-cities')).not.toHaveClass(/is-hidden/);
  await expect(page.locator('#btn-hint')).toHaveCount(0);
  await playRun(page, info);
  await expect(page.locator('#tour-finale')).toBeVisible();
  await expect(page.locator('#tour-finale')).toContainText(c('tour.finale.body'));
  await expect(page.locator('#layer-polities')).toHaveAttribute('data-year', '1861');
  expect(await page.evaluate(() => localStorage.getItem('pp.tour_done.italy'))).toBe('1');
  await page.locator('#btn-timeline').click();
  await expect(page.locator('#poster-modal')).toBeVisible();
  expect(await page.evaluate(() => (window as any).PP_QuizPoster.lastRenderInfo.variant)).toBe('timeline');
  await page.keyboard.press('Escape');
  await expect(page.locator('#tour-next-deeper')).toHaveAttribute('href', '/q');
  // The fixed result order is unchanged under the finale.
  const ids = await page.locator('#result .result-actions').first().locator('> *').evaluateAll((els) => els.map((e) => e.id));
  expect(ids).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);
});

test('daily: city names hidden until the hint; hint is client-only and marks the share line with 💡; bubble only after reveal', async ({ page, context }, info) => {
  test.setTimeout(150_000);
  if (!isMobile(info)) await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/daily');
  await waitReady(page);
  await expect(page.locator('#play-panel')).toBeVisible();
  await expect(page.locator('#layer-cities')).toHaveClass(/is-hidden/);
  await expect(page.locator('#btn-hint')).toHaveText(c('play.hint_show'));
  await page.locator('#btn-hint').click();
  await expect(page.locator('#btn-hint')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#layer-cities')).not.toHaveClass(/is-hidden/);
  // Before confirming, a tap places the pin and never opens the polity bubble.
  await tapGeo(page, info, 43.0, 12.5);
  await expect(page.locator('#bubble')).toBeHidden();
  await expect(page.locator('#layer-quiz .guess-pin')).toHaveCount(1);
  const { finish } = await playRun(page, info);
  expect(finish.total).toBeGreaterThanOrEqual(0);
  expect(await page.evaluate(() => (window as any).ppApp.hintMarker())).toBe(' 💡');
  if (!isMobile(info)) {
    await page.evaluate(() => { (navigator as any).share = undefined; });
    await page.locator('#btn-share').click();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain('💡');
  }
});
