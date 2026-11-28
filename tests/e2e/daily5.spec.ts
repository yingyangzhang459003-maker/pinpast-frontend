import { test, expect } from '@playwright/test';
import { c, resetBackend, waitReady, answerQuestion, nextQuestion } from './helpers';

test.beforeEach(async ({ request }) => resetBackend(request));

test('Daily 5: epoch per year, pin → confirm → vermilion arc, API points, three-part card, emoji = API', async ({ page }, info) => {
  const epochRequests: string[] = [];
  page.on('request', (r) => { if (/\/polities\/e\d+-\d+\.topo\.json$/.test(r.url())) epochRequests.push(r.url()); });
  await page.goto('/daily');
  await waitReady(page);
  for (let i = 0; i < 5; i++) {
    const year = Number(await page.locator('#play-panel').getAttribute('data-year'));
    // The polity layer shows the epoch that contains this question's year.
    await expect.poll(async () => page.locator('#layer-polities').getAttribute('data-year')).toBe(String(year));
    const epoch = await page.locator('#layer-polities').getAttribute('data-epoch');
    const [from, to] = String(epoch).split('-').map(Number);
    expect(from <= year && year <= to).toBeTruthy();
    expect(epochRequests.some((u) => u.endsWith(`/e${from}-${to}.topo.json`))).toBeTruthy();
    await expect(page.locator('#scrubber-dock')).toHaveClass(/is-challenge-locked/);

    const a = await answerQuestion(page, info, i);
    const stroke = await page.locator('path.gc-arc').evaluate((el) => getComputedStyle(el).stroke);
    expect(stroke).toBe('rgb(181, 69, 47)');
    await expect(page.locator('#q-km')).toHaveText(c('play.km_other', { km: a.km }));
    const card = page.locator('#reveal-box .learn-card');
    for (const k of ['what_label', 'polity_label', 'now_label']) await expect(card).toContainText(c(`card.${k}`));
    if (i < 4) await nextQuestion(page);
  }
  const finP = page.waitForResponse((r) => r.url().includes('/api/finish'));
  await page.locator('#btn-next').click();
  const fin = await (await finP).json();
  await expect(page.locator('#result-emoji')).toHaveText(fin.emoji);
  await expect(page.locator('#result-total')).toHaveText(c('result.total_tpl', { total: fin.total, max: fin.max }));
  await expect(page.locator('.rank-title')).toHaveText(c(`rank.ladder.${fin.rank_index}`));
  expect(await page.locator('body').innerText()).not.toContain('⟦');
});
