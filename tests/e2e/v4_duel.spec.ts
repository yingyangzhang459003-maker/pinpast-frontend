import { test, expect } from '@playwright/test';
import { c, resetBackend, waitReady, answerQuestion, nextQuestion } from './helpers';

// V4 CP4 friend duels: ghost pin + verdict on a /c/{code} run, rematch card, challenger inbox on Home.
test.beforeEach(async ({ request }) => resetBackend(request));

test('A challenges B: ghost after the guess only, verdict, rematch card, inbox for A until dismissed', async ({ browser, page, request }, info) => {
  const shotsDir = process.env.V4_SHOTS_DIR;
  const shot = (target: any, tag: string) =>
    shotsDir ? target.screenshot({ path: `${shotsDir}/${info.project.name}-${tag}.png` }) : Promise.resolve();
  let clk = Date.parse('2026-12-03T08:00:00Z');
  const tickClock = async (ms = 10_000) => {
    clk += ms;
    await request.post('/api/dev/clock', { data: { now: clk } });
  };
  await page.goto('/q/italy-warmup');
  await waitReady(page);
  await page.locator('#tour-skip').click();
  for (let i = 0; i < 5; i++) {
    await tickClock();
    await answerQuestion(page, info, i);
    if (i < 4) await nextQuestion(page);
  }
  await tickClock();
  const finAP = page.waitForResponse((r) => r.url().includes('/api/finish'));
  await page.locator('#btn-next').click();
  const aFinish = await (await finAP).json();
  const a = { finish: aFinish };
  await expect(page.locator('#result')).toBeVisible();
  expect(a.finish.ranked).toBe(true);
  const code = await page.locator('#result').getAttribute('data-challenge-code');
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
  // A's own run is not a duel: no rematch card.
  await expect(page.locator('#duel-rematch')).toHaveCount(0);

  const ctxB = await browser.newContext({ ...info.project.use });
  const pageB = await ctxB.newPage();
  await pageB.goto(`/c/${code}`);
  await waitReady(pageB);
  await expect(pageB.locator('#duel-proof')).toHaveText(c('duel.proof_opens_tpl', { opens: 1 }));
  await pageB.locator('#challenge-accept').click();

  // Target score pill (score only, never coordinates) and no ghost before the first guess.
  await expect(pageB.locator('#duel-hud')).toHaveText(c('duel.hud_tpl', { score: a.finish.total }));
  await expect(pageB.locator('#play-panel')).toHaveAttribute('data-idx', '0');
  await expect(pageB.locator('.ghost-pin')).toHaveCount(0);
  await expect(pageB.locator('.ghost-arc')).toHaveCount(0);

  const guessP = pageB.waitForResponse((r) => r.url().includes('/api/guess') && r.request().method() === 'POST');
  await tickClock();
  const first = answerQuestion(pageB, info, 0);
  const body = await (await guessP).json();
  const r0 = await first;
  const ghost = body.ghost ?? body.error?.detail?.ghost;
  expect(ghost).toBeTruthy();
  await expect(pageB.locator('#layer-quiz circle.ghost-pin')).toBeVisible();
  await expect(pageB.locator('#layer-quiz path.ghost-arc')).toHaveCount(1);
  const verdict = pageB.locator('#reveal-box #duel-verdict');
  await expect(verdict).toBeVisible();
  const state = await verdict.getAttribute('data-state');
  expect(['ahead', 'behind', 'tie']).toContain(state);
  if (state === 'tie') await expect(verdict).toHaveText(c('duel.verdict_tie'));
  else await expect(verdict).toContainText(c(`duel.verdict_${state}_tpl`).split('{')[0].trim());
  await expect(pageB.locator('#reveal-box #duel-near')).toHaveCount(r0.km < 35 ? 1 : 0);
  await shot(pageB, 'b-reveal');

  for (let i = 1; i < 5; i++) {
    await nextQuestion(pageB);
    await expect(pageB.locator('.ghost-pin')).toHaveCount(0);
    await tickClock();
    await answerQuestion(pageB, info, i);
    await expect(pageB.locator('.ghost-pin')).toHaveCount(1);
  }
  await tickClock();
  const finP = pageB.waitForResponse((r) => r.url().includes('/api/finish'));
  await pageB.locator('#btn-next').click();
  await (await finP).json();
  await expect(pageB.locator('#result')).toBeVisible();
  await expect(pageB.locator('#duel-hud')).toHaveCount(0);

  const rematch = pageB.locator('#result > #duel-rematch');
  await expect(rematch).toBeVisible();
  await expect(pageB.locator('.result-actions #duel-rematch')).toHaveCount(0);
  const ids = await pageB.locator('#result > .result-actions').first().evaluate((el) => [...el.children].map((x) => x.id));
  expect(ids).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);
  const after = await pageB.evaluate(() => {
    const row = document.querySelector('#result > .result-actions');
    const card = document.getElementById('duel-rematch');
    return Boolean(row && card && row.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(after).toBe(true);
  await expect(pageB.locator('#duel-copy')).toHaveText(c('duel.copy_btn'));
  await expect(pageB.locator('#duel-next')).toHaveText(c('duel.next_btn'));
  await rematch.scrollIntoViewIfNeeded();
  await shot(pageB, 'b-rematch');
  await ctxB.close();

  // Challenger inbox: A sees B's finish on Home; Dismiss removes it and it stays gone.
  await page.goto('/');
  await waitReady(page);
  const inbox = page.locator('#home-inbox');
  await expect(inbox).toBeVisible();
  await shot(page, 'a-inbox');
  await expect(inbox.locator(`.inbox-row[data-code="${code}"]`)).toBeVisible();
  const seenP = page.waitForResponse((r) => r.url().includes('/api/me/challenges/seen'));
  await inbox.locator('.inbox-dismiss').first().click();
  await seenP;
  await expect(page.locator('#home-inbox')).toHaveCount(0);
  const listP = page.waitForResponse((r) => r.url().includes('/api/me/challenges'));
  await page.reload();
  await waitReady(page);
  expect((await (await listP).json()).total_unseen).toBe(0);
  await expect(page.locator('#home-inbox')).toHaveCount(0);

  // Podium + social proof on the landing for the challenger.
  await page.goto(`/c/${code}`);
  await waitReady(page);
  await expect(page.locator('#friend-board > li').first()).toHaveAttribute('data-podium', '1');
  await expect(page.locator('#duel-proof')).toHaveAttribute('data-finishes', '1');
});
