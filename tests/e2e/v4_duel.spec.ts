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
  // V4 CP19b: unstubbed /api/me/challenges carries kind/slug/date, so the row names the real route.
  const aRow = inbox.locator(`.inbox-row[data-code="${code}"]`);
  const aRoute = aRow.locator('.inbox-route');
  await expect(aRoute).toBeVisible();
  await expect(aRoute).toHaveText(c('challenge.route_kind_tpl', { kind: c('result.kind.warmup'), stops: c('blitz.rounds_badge') }));
  expect((await aRoute.innerText()).trim()).not.toBe('');
  expect(await aRow.innerText()).not.toContain('::');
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

// V4 CP15 B1/B2/C1/C2: the /c/ landing. Everyone sees the route line; a City Blitz code opens on the public city
// view (no pins, no quiz layer). Only players already on the board see #landing-actions: invite one more friend to
// THIS board (generic invite text, {url} only) and the next duel. Leaving for Home resets the camera.
test('CP15 /c/ landing: route line, city camera, group actions only after playing, inbox path', async ({ browser, page, request }, info) => {
  let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
  const playCity = async (p: typeof page) => {
    for (let i = 0; i < 5; i++) {
      if (i > 0) await p.locator('#btn-next').click();
      clk += 10_000;
      await request.post('/api/dev/clock', { data: { now: clk } });
      await expect(p.locator('#play-panel')).toHaveAttribute('data-idx', String(i));
      await tapGeo(p, info, 41.9, 12.48);
      const resP = p.waitForResponse((r) => r.url().includes('/api/guess') && r.request().method() === 'POST');
      await p.locator('#btn-confirm').click();
      await resP;
      await expect(p.locator('#btn-next')).toBeVisible();
    }
    const finP = p.waitForResponse((r) => r.url().includes('/api/finish'));
    await p.locator('#btn-next').click();
    const fin = await (await finP).json();
    await expect(p.locator('#result')).toBeVisible();
    return fin;
  };
  const stubClip = (p: typeof page) => p.evaluate(() => {
    const w = window as any;
    w.__clip = [];
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { w.__clip.push(s); } }, configurable: true });
  });
  const NEXT_RE = /^\/(q\/city-(rome|florence|venice|south|north)|daily|q\/italy-warmup)$/;
  const route = c('challenge.route_city_tpl', { city: c('blitz.name.rome'), stops: c('blitz.rounds_badge') });

  await page.goto('/q/city-rome');
  await waitReady(page);
  await page.locator('#quest-start').click();
  await playCity(page);
  const code = await page.locator('#result').getAttribute('data-challenge-code');
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);

  // B, not yet played: route line + Accept only, city camera, nothing from the item bank on the map.
  const ctxB = await browser.newContext({ ...info.project.use });
  const pageB = await ctxB.newPage();
  await pageB.goto('/');
  await waitReady(pageB);
  const homeCam = await pageB.evaluate(() => ({ ...(window as any).ppApp.camera }));
  await pageB.goto(`/c/${code}`);
  await waitReady(pageB);
  await expect(pageB.locator('#challenge-route')).toHaveText(route);
  expect(await pageB.locator('.challenge-landing h1 + #challenge-route').count()).toBe(1);
  await expect(pageB.locator('#challenge-accept')).toBeVisible();
  await expect(pageB.locator('#landing-actions')).toHaveCount(0);
  await expect(pageB.locator('#challenge-closed')).toHaveCount(0);
  await expect.poll(() => pageB.evaluate(() => (window as any).ppApp.camera.k)).toBeGreaterThan(homeCam.k + 1);
  await expect(pageB.locator('.event-pin')).toHaveCount(0);
  expect(await pageB.locator('#layer-quiz').evaluate((g) => g.childElementCount)).toBe(0);

  // Home from the landing (in-app navigation): the camera returns to the full map.
  await pageB.evaluate(() => (window as any).ppApp.navigate('/'));
  await expect(pageB.locator('#view .home')).toBeVisible();
  await expect.poll(() => pageB.evaluate(() => (window as any).ppApp.camera.k)).toBeCloseTo(homeCam.k, 3);
  await expect.poll(() => pageB.evaluate(() => (window as any).ppApp.camera.x)).toBeCloseTo(homeCam.x, 1);

  // B plays the duel, then comes back to the board: group actions appear.
  await pageB.goto(`/c/${code}`);
  await waitReady(pageB);
  await pageB.locator('#challenge-accept').click();
  const start = pageB.locator('#quest-start');
  if (await start.isVisible().catch(() => false)) await start.click();
  await playCity(pageB);
  await pageB.goto(`/c/${code}`);
  await waitReady(pageB);
  const actions = pageB.locator('.challenge-landing > #landing-actions');
  await expect(actions).toBeVisible();
  await expect(pageB.locator('#challenge-accept')).toHaveCount(0);
  await expect(actions.locator('h2')).toHaveText(c('challenge.group_title'));
  const invite = pageB.locator('#landing-invite');
  await expect(invite).toHaveText(c('challenge.group_invite_btn'));
  for (const sel of ['#landing-invite', '#landing-next']) {
    const box = (await pageB.locator(sel).boundingBox())!;
    expect(box.height, `${sel} height`).toBeGreaterThanOrEqual(44);
  }
  expect(await actions.evaluate((el) => el.previousElementSibling && el.previousElementSibling.id)).toBe('friend-board');
  expect(await pageB.locator('#friend-board > li').evaluateAll((els) => els.every((li) => li.tagName === 'LI'))).toBe(true);
  await stubClip(pageB);
  await invite.click();
  await expect.poll(() => pageB.evaluate(() => (window as any).__clip.length)).toBe(1);
  const origin = new URL(pageB.url()).origin;
  expect(await pageB.evaluate(() => (window as any).__clip[0])).toBe(c('challenge.invite_text_tpl', { url: `${origin}/c/${code}` }));
  await expect(pageB.locator('#landing-next')).toHaveText(c('duel.next_btn'));
  const nextB = await pageB.locator('#landing-next').getAttribute('href');
  expect(nextB).toMatch(NEXT_RE);
  expect(nextB).toBe('/q/city-florence');
  await ctxB.close();

  // A (the challenger) opens the board from the inbox: same actions.
  await page.goto('/');
  await waitReady(page);
  // V4 CP19b: the unstubbed inbox row shows the City Blitz route name above the row text.
  const cityRow = page.locator(`#home-inbox .inbox-row[data-code="${code}"]`);
  await expect(cityRow.locator('.inbox-route')).toBeVisible();
  await expect(cityRow.locator('.inbox-route')).toHaveText(route);
  expect(await cityRow.innerText()).not.toContain('::');
  await page.locator(`#home-inbox .inbox-row[data-code="${code}"] .inbox-open`).click();
  await expect(page.locator('#landing-actions')).toBeVisible();
  await expect(page.locator('#challenge-route')).toHaveText(route);
  expect(await page.locator('#landing-next').getAttribute('href')).toMatch(NEXT_RE);
});

// V4 CP15: a Daily code opened two days later. The landing names the challenge day, says that round has closed,
// and Accept plays today's Daily without the code (no HUD, no 400 from a stale ?d=).
test('CP15 Daily code opened 2 days later: closed note, today run without the code', async ({ browser, page, request }, info) => {
  test.skip(info.project.name !== 'desktop', 'one project is enough for the date path');
  let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
  await page.goto('/daily');
  await waitReady(page);
  for (let i = 0; i < 5; i++) {
    clk += 10_000;
    await request.post('/api/dev/clock', { data: { now: clk } });
    await answerQuestion(page, info, i);
    await nextQuestion(page);
  }
  await expect(page.locator('#result')).toBeVisible();
  const code = await page.locator('#result').getAttribute('data-challenge-code');
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
  const day = new Date(clk).toISOString().slice(0, 10);
  clk += 2 * 86_400_000;
  await request.post('/api/dev/clock', { data: { now: clk } });
  const today = new Date(clk).toISOString().slice(0, 10);

  const ctxB = await browser.newContext({ ...info.project.use });
  const pageB = await ctxB.newPage();
  const cP = pageB.waitForResponse((r) => r.url().includes(`/api/c/${code}`));
  await pageB.goto(`/c/${code}`);
  await waitReady(pageB);
  expect((await (await cP).json()).date).toBe(day);
  await expect(pageB.locator('#challenge-route')).toHaveText(c('challenge.route_daily_tpl', { date: day }));
  await expect(pageB.locator('#challenge-closed')).toHaveText(c('challenge.closed_note'));
  const dP = pageB.waitForRequest((r) => r.url().includes('/api/daily'));
  await pageB.locator('#challenge-accept').click();
  const u = new URL((await dP).url());
  expect(u.searchParams.get('d')).toBe(today);
  expect(u.searchParams.get('challenge')).toBeNull();
  await expect(pageB.locator('#play-panel')).toHaveAttribute('data-idx', '0');
  await expect(pageB.locator('#duel-hud')).toHaveCount(0);
  await ctxB.close();
});
