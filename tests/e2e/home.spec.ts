import { test, expect } from '@playwright/test';
import { c, resetBackend, waitReady, brand } from './helpers';

test.beforeEach(async ({ request }) => resetBackend(request));

test('home (V1.1 first visit): one primary CTA to the tour, steps, More ways to play; no missing copy', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await expect(page.locator('#cta-tour')).toHaveText(c('home.tour_cta'));
  await expect(page.locator('#cta-tour')).toHaveAttribute('href', '/q/italy-warmup');
  await expect(page.locator('#view .btn.primary')).toHaveCount(1);
  await expect(page.locator('.hero-title')).toHaveText(c('home.hero_title'));
  await expect(page.locator('#row-daily')).toContainText(c('home.daily_line'));
  await expect(page.locator('#row-countdown')).toContainText(c('home.countdown_line'));
  await expect(page.locator('#row-atlas')).toContainText(c('home.atlas_line'));
  expect(await page.locator('#view').innerText()).not.toMatch(/\$\s?\d/);
  await expect(page).toHaveTitle(c('brand.og_title'));
  await expect(page.locator('#brand-mark')).toHaveText(brand.name);
  expect(await page.locator('body').innerText()).not.toContain('⟦');
});

test('D17: footer and /attribution carry the five attributions', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  for (const k of ['attr_cliopatria', 'attr_istat', 'attr_wikidata', 'attr_wikipedia', 'attr_upstream']) {
    await expect(page.locator(`#legal [data-attr="legal.${k}"]`)).toHaveText(c(`legal.${k}`));
  }
  await page.locator('#legal a[href="/attribution"]').click();
  const doc = page.locator('[data-page="attribution"]');
  await expect(doc).toBeVisible();
  for (const s of ['Cliopatria', 'ISTAT', 'Wikidata', 'Wikipedia', 'GPL-3.0']) await expect(doc).toContainText(s);
  await expect(doc).toContainText(brand.name);
  for (const a of await doc.locator('a[href^="http"]').all()) {
    expect(await a.getAttribute('rel')).toBe('noopener noreferrer');
  }
  for (const p of ['/privacy', '/refund']) {
    await page.goto(p);
    await expect(page.locator(`[data-page="${p.slice(1)}"] h1`).first()).toBeVisible();
    expect(await page.locator('body').innerText()).not.toContain('{support_email}');
  }
});
