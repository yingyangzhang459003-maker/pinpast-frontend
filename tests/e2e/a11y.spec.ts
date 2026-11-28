import { test, expect } from '@playwright/test';
import { c, resetBackend, waitReady } from './helpers';

test.beforeEach(async ({ request }) => resetBackend(request));

test('map is labelled; a question can be answered by keyboard only; focus is visible', async ({ page }) => {
  await page.goto('/daily');
  await waitReady(page);
  await expect(page.locator('#map')).toHaveAttribute('aria-label', c('a11y.map_label'));
  await expect(page.locator('#inp-year')).toHaveAttribute('aria-label', c('a11y.year_slider'));
  await expect(page.locator('#q-clue')).toBeVisible();

  let onMap = false;
  for (let i = 0; i < 40 && !onMap; i++) {
    await page.keyboard.press('Tab');
    onMap = await page.evaluate(() => document.activeElement?.id === 'map');
  }
  expect(onMap).toBeTruthy();
  const outline = await page.locator('#map').evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#layer-quiz .guess-pin')).toHaveCount(1);
  const before = await page.locator('#layer-quiz .quiz-mark').getAttribute('data-x');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  const after = await page.locator('#layer-quiz .quiz-mark').getAttribute('data-x');
  expect(Number(after)).toBeGreaterThan(Number(before));
  await expect(page.locator('#layer-quiz .guess-pin')).toHaveAttribute('aria-label', c('a11y.pin_label'));

  const resP = page.waitForResponse((r) => r.url().includes('/api/guess'));
  await page.keyboard.press('Enter');
  expect((await resP).ok()).toBeTruthy();
  await expect(page.locator('path.gc-arc')).toHaveCount(1);
  await expect(page.locator('#btn-next')).toBeFocused();
  const btnOutline = await page.locator('#btn-next').evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(btnOutline).not.toBe('none');
});
