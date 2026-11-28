import { test, expect } from '@playwright/test';
import { c, resetBackend, waitReady, sessionUid, sendCheckoutWebhook } from './helpers';

test.beforeEach(async ({ request }) => resetBackend(request));

test('paid quest → 402 paywall; webhook grants pass_italy; reload → playable', async ({ page }) => {
  await page.goto('/q/italy-risorgimento');
  await waitReady(page);
  await expect(page.locator('#paywall')).toBeVisible();
  await expect(page.locator('#paywall')).toContainText(c('paywall.pass_price_tpl', { price: '$4.99' }));
  await expect(page.locator('#paywall')).toContainText(c('paywall.pro_monthly_tpl', { price: '$3.99' }));
  await expect(page.locator('#paywall')).toContainText(c('paywall.pro_annual_tpl', { price: '$29.99' }));
  await expect(page.locator('#paywall')).toContainText(c('paywall.tax_note'));
  await expect(page.locator('.preview-clue')).toBeVisible();
  await expect(page.locator('#quest-start')).toHaveCount(0);

  const uid = await sessionUid(page);
  await sendCheckoutWebhook(page.request, uid, 'pass_italy');
  await page.reload();
  await waitReady(page);
  await expect(page.locator('#paywall')).toHaveCount(0);
  await expect(page.locator('#quest-start')).toBeVisible();
  await page.locator('#quest-start').click();
  await expect(page.locator('#q-clue')).toBeVisible();

  await page.goto('/account');
  await expect(page.locator('.ent-list [data-sku="pass_italy"]')).toHaveText(c('account.ent.pass_italy'));
  await expect(page.locator('.refund-btn')).toHaveText(c('account.refund_btn'));
});
