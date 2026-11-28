import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { c, resetBackend, waitReady, parseIcs, brand } from './helpers';

test.beforeEach(async ({ request }) => resetBackend(request));

const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

test('countdown: departure = today + 10 → .ics with floating DTSTART, RRULE UNTIL, VALARM, CRLF', async ({ page }) => {
  await page.goto('/italy/daily');
  await waitReady(page);
  const today = await page.evaluate(() => (window as any).ppApp.today());
  await expect(page.locator('#countdown-form h1')).toHaveText(c('countdown.setup_title'));

  await page.locator('#depart-date').fill(plusDays(today, 200));
  await page.locator('#countdown-save').click();
  await expect(page.locator('#countdown-form .form-error')).toHaveText(c('countdown.date_too_far'));

  const depart = plusDays(today, 10);
  await page.locator('#depart-date').fill(depart);
  const dl = page.waitForEvent('download');
  await page.locator('#countdown-save').click();
  const download = await dl;
  expect(download.suggestedFilename()).toBe(`${brand.name}-italy-countdown.ics`);
  const raw = fs.readFileSync(await download.path(), 'utf8');
  expect(raw.endsWith('\r\n')).toBeTruthy();
  expect(raw.replace(/\r\n/g, '').includes('\n')).toBeFalsy();
  const lines = parseIcs(raw);
  const compact = (d: string) => d.replace(/-/g, '');
  expect(lines).toContain(`DTSTART:${compact(plusDays(today, 1))}T090000`);
  expect(lines).toContain(`RRULE:FREQ=DAILY;UNTIL=${compact(depart)}T235959`);
  expect(lines).toContain('DURATION:PT10M');
  expect(lines.some((l) => /^DTSTAMP:\d{8}T\d{6}Z$/.test(l))).toBeTruthy();
  const a = lines.indexOf('BEGIN:VALARM');
  expect(a).toBeGreaterThan(0);
  expect(lines.slice(a)).toContain('ACTION:DISPLAY');
  expect(lines.slice(a)).toContain('TRIGGER:PT0M');
  expect(lines.at(-1)).toBe('END:VCALENDAR');

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('pp.trip.italy') || 'null'));
  expect(stored.depart).toBe(depart);
  await expect(page.locator('#countdown-left')).toContainText(c('countdown.days_left_other', { n: 10 }));
  await expect(page.locator('#q-clue')).toBeVisible();
});
