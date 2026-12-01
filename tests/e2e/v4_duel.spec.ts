import { test, expect } from '@playwright/test';
import { c, resetBackend, waitReady, answerQuestion, nextQuestion, tapGeo } from './helpers';

// V4 CP11: same scale as packs/italy/pack.json score (S_km 150, max 1000) and chronicle.js duelRounds.
const pts = (km: number) => Math.round(1000 * Math.exp(-km / 150));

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

  // V4 CP13: B uses the hint in round 1 (the warm-up duel is a tour run with no hint chip, so via the app),
  // so every share line must carry the 💡 marker.
  await pageB.evaluate(() => { const app = (window as any).ppApp; app.toggleHint(true); app.toggleHint(false); });
  expect(await pageB.evaluate(() => (window as any).ppApp.hintMarker())).toBe(' 💡');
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
    if (i === 2) {
      // V4 CP11: B pins round 3 far from A's spot (the other rounds repeat A's taps), so one round decides the duel.
      await expect(pageB.locator('#play-panel')).toHaveAttribute('data-idx', '2');
      await tapGeo(pageB, info, 45.1, 7.7);
      await expect(pageB.locator('#layer-quiz .guess-pin')).toHaveCount(1);
      const gP = pageB.waitForResponse((r) => r.url().includes('/api/guess') && r.request().method() === 'POST');
      await pageB.locator('#btn-confirm').click();
      await gP;
    } else {
      await answerQuestion(pageB, info, i);
    }
    await expect(pageB.locator('.ghost-pin')).toHaveCount(1);
  }
  await tickClock();
  const finP = pageB.waitForResponse((r) => r.url().includes('/api/finish'));
  await pageB.locator('#btn-next').click();
  const bFinish = await (await finP).json();
  await expect(pageB.locator('#result')).toBeVisible();

  // V4 CP11 chronicle duel: per-stop data-duel aligned by round idx, #chr-turn right above the closed <details>.
  const cmp = bFinish.challenge_compare;
  expect(Array.isArray(cmp.from_kms) && cmp.from_kms.length).toBe(5);
  const d = (bFinish.kms as number[]).map((km, i) => pts(km) - pts(cmp.from_kms[i]));
  const res = d.map((x) => (x > 0 ? 'win' : x < 0 ? 'lose' : 'tie'));
  const sign = cmp.outcome === 'win' ? 1 : cmp.outcome === 'lose' ? -1 : 0;
  let turnIdx = -1;
  d.forEach((x, i) => { if (sign && sign * x >= 10 && (turnIdx < 0 || sign * x > sign * d[turnIdx])) turnIdx = i; });
  expect(turnIdx).toBeGreaterThanOrEqual(0);
  const chr = pageB.locator('#result > #result-chronicle');
  await expect(chr).toBeAttached();
  await expect(pageB.locator('#result-chronicle .chr-stop[data-duel]')).toHaveCount(5);
  for (let i = 0; i < 5; i++) await expect(pageB.locator(`#result-chronicle .chr-stop[data-idx="${i}"]`)).toHaveAttribute('data-duel', res[i]);
  const turn = pageB.locator('#result > #chr-turn');
  await expect(turn).toBeVisible();
  await expect(turn).toHaveAttribute('data-idx', String(turnIdx));
  await expect(turn).toHaveAttribute('data-outcome', cmp.outcome);
  expect(await turn.evaluate((el) => el.nextElementSibling && el.nextElementSibling.id)).toBe('result-chronicle');
  expect(await chr.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
  await chr.locator('summary').click();
  await expect(pageB.locator('#result-chronicle .chr-duel').first()).toBeVisible();
  const overflow = await pageB.evaluate(() => {
    const doc = document.documentElement;
    const bad = [...document.querySelectorAll('#chr-turn, #result-chronicle .chr-duel, #result-chronicle .chr-stop')]
      .filter((el) => el.getBoundingClientRect().right > doc.clientWidth + 1).map((el) => el.className);
    return { sw: doc.scrollWidth, cw: doc.clientWidth, bad };
  });
  expect(overflow.bad).toEqual([]);
  expect(overflow.sw).toBeLessThanOrEqual(overflow.cw);
  await turn.scrollIntoViewIfNeeded();
  await shot(pageB, 'b-chr-turn');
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

  // V4 CP13: "Share Score" (#btn-share) sends the duel text: outcome head, 💡 (hint used), B's own /c/{code}.
  const bCode = bFinish.challenge_code as string;
  expect(bCode).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
  await pageB.evaluate(() => {
    const w = window as any;
    w.__clip = [];
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { w.__clip.push(s); } }, configurable: true });
  });
  await expect(pageB.locator('#btn-share')).toHaveAttribute('data-duel', cmp.outcome);
  await pageB.locator('#btn-share').click();
  await expect.poll(() => pageB.evaluate(() => (window as any).__clip.length)).toBe(1);
  await pageB.locator('#duel-copy').click();
  await expect.poll(() => pageB.evaluate(() => (window as any).__clip.length)).toBe(2);
  const [viaShare, viaCopy] = await pageB.evaluate(() => (window as any).__clip as string[]);
  expect(viaShare).toBe(viaCopy);
  const gap = cmp.from_total - bFinish.total;
  const close = cmp.outcome === 'lose' && gap <= Math.max(1, Math.round(bFinish.max * 0.05));
  const headKey = close ? 'duel.share_close_tpl' : `duel.share_${cmp.outcome}_tpl`;
  expect(viaShare.split('\n')[0]).toBe(c(headKey, { gap, you: bFinish.total, from: cmp.from_total }));
  expect(viaShare).toContain('💡');
  expect(viaShare).toMatch(new RegExp(`/c/${bCode}$`));
  expect(await pageB.locator('#result > .result-actions').first().evaluate((el) => [...el.children].map((x) => x.id))).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);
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
