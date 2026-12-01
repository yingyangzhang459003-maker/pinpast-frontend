import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { c, resetBackend, waitReady, tapGeo, isMobile } from './helpers';

// V4 CP6 Pride: identity picker (figurine 02 + preset title + camp) → persisted on reload (server GET) →
// Ask a friend before the guess (no coordinates, hidden after reveal) → 3:4 poster with identity → passport stamp →
// /c/{code} board with the challenger's and the friend's identity chips → 390 px without horizontal scroll.
// Works on the mock (dev clock 2026-12-01) and on `wrangler dev` (E2E_BASE_URL, dev clock 2026-12-03).
const ROME = { lat: 41.9, lng: 12.48 };

test.beforeEach(async ({ request }) => resetBackend(request));

async function noHorizontalScroll(page: Page) {
  const r = await page.evaluate(() => {
    const el = document.scrollingElement || document.documentElement;
    return { sw: el.scrollWidth, cw: el.clientWidth, bw: document.body.scrollWidth };
  });
  expect(r.sw, 'document scrollWidth').toBeLessThanOrEqual(r.cw + 1);
  expect(r.bw, 'body scrollWidth').toBeLessThanOrEqual(r.cw + 1);
}

async function answerAt(page: Page, info: TestInfo, idx: number, clock: () => Promise<void>) {
  await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', String(idx));
  await clock();
  await tapGeo(page, info, ROME.lat, ROME.lng);
  await expect(page.locator('#layer-quiz .guess-pin')).toHaveCount(1);
  const resP = page.waitForResponse((r) => r.url().includes('/api/guess') && r.request().method() === 'POST');
  await page.locator('#btn-confirm').click();
  const body = await (await resP).json();
  const reveal = body.reveal ?? body.error?.detail?.reveal;
  await expect(page.locator('#q-pts')).toHaveText(c('play.pts_tpl', { pts: reveal.pts }));
  return reveal as { km: number; pts: number; item_id: string; answer: { lat: number; lng: number }; card?: Record<string, unknown> };
}

async function playCityRome(page: Page, info: TestInfo, tick: () => Promise<void>, onFirst?: () => Promise<void>) {
  const reveals = [];
  for (let i = 0; i < 5; i++) {
    if (i === 0 && onFirst) await onFirst();
    reveals.push(await answerAt(page, info, i, tick));
    if (i < 4) await page.locator('#btn-next').click();
  }
  await tick();
  const finP = page.waitForResponse((r) => r.url().includes('/api/finish'));
  await page.locator('#btn-next').click();
  const fin = await (await finP).json();
  await expect(page.locator('#result')).toBeVisible();
  return { reveals, fin };
}

test('Pride: pick identity → persists → Ask a friend → 3:4 poster → passport stamp → /c/ board chips → 390 px', async ({ browser, page, request }, info) => {
  const shotsDir = process.env.V4_SHOTS_DIR;
  const shot = (target: Page, tag: string) => (shotsDir ? target.screenshot({ path: `${shotsDir}/${info.project.name}-cp6-${tag}.png` }) : Promise.resolve());
  let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
  const tick = async () => {
    clk += 10_000;
    await request.post('/api/dev/clock', { data: { now: clk } });
  };
  await page.addInitScript(() => {
    (window as any).__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (s: string) => { (window as any).__copied.push(s); } },
      configurable: true,
    });
  });

  // 1. Home: empty identity pill + passport with 6 empty stamps; pride assets are lazy.
  await page.goto('/');
  await waitReady(page);
  const pill = page.locator('#home-identity');
  await expect(pill).toBeVisible();
  await expect(pill).toHaveAttribute('data-state', 'empty');
  await expect(pill).toContainText(c('pride.badge_cta'));
  const html = await (await request.get('/')).text();
  expect(html).not.toMatch(/pride\.(js|css)|img\/figurines/);
  await expect.poll(() => page.evaluate(() => Boolean((window as any).PP_PRIDE))).toBe(true); // injected lazily
  const pass = page.locator('#home-passport');
  await expect(pass).toBeVisible();
  await expect(pass.locator('li')).toHaveCount(6);
  await expect(pass.locator('li[data-done="1"]')).toHaveCount(0);
  await expect(pass.locator('#stamp-rome a')).toHaveAttribute('href', '/q/city-rome');
  await expect(pass.locator('#passport-count')).toHaveText(c('pride.passport_count_tpl', { done: 0, n: 6 }));
  await expect(pass.locator('#passport-share')).toHaveCount(0); // V4 CP14: no "0 stamps" share
  if (isMobile(info)) await noHorizontalScroll(page);

  // 2. Picker: figurine 02, title a7, camp Florence, save (PUT).
  await page.locator('#home-identity-btn').click();
  const modal = page.locator('#pride-modal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('.pr-fig')).toHaveCount(6);
  await expect(modal.locator('#pride-alias option')).toHaveCount(24);
  await page.locator('#pride-fig-02').click();
  await expect(page.locator('#pride-fig-02')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#pride-alias').selectOption('7');
  await page.locator('#pride-camp-florence').click();
  if (isMobile(info)) {
    await noHorizontalScroll(page);
    const box = await modal.locator('.pride-inner').boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 391).toBeTruthy();
  }
  await shot(page, 'picker');
  const putP = page.waitForResponse((r) => r.url().includes('/api/me/profile') && r.request().method() === 'PUT');
  await page.locator('#pride-save').click();
  const put = await putP;
  expect(put.status()).toBe(200);
  expect(await put.json()).toMatchObject({ alias_id: 7, figurine: '02', home_city: 'florence' });
  await expect(modal).toHaveCount(0);
  await expect(page.locator('#toast')).toHaveText(c('pride.saved'));
  await expect(pill).toHaveAttribute('data-state', 'set');
  await expect(pill).toContainText(c('pride.aliases.a7'));
  await expect(pill.locator('img.pp-avatar')).toHaveAttribute('src', '/img/figurines/02_renaissance_artist.webp');

  // 3. Reload without the local copy: the server profile comes back.
  await page.evaluate(() => localStorage.removeItem('pp.profile'));
  await page.reload();
  await waitReady(page);
  await expect(pill).toHaveAttribute('data-state', 'set');
  await expect(pill).toContainText(c('pride.aliases.a7'));
  await expect(pill.locator('.pp-camp')).toHaveText(c('pride.camps.florence'));
  await expect(pill.locator('img.pp-avatar')).toHaveAttribute('src', '/img/figurines/02_renaissance_artist.webp');
  await shot(page, 'home');

  // 4. City route: Ask a friend before the guess, hidden after the reveal, never leaks the answer.
  await page.goto('/q/city-rome');
  await waitReady(page);
  await page.locator('#quest-start').click();
  const ask = page.locator('#btn-ask-friend');
  let askText = '';
  const { reveals, fin } = await playCityRome(page, info, tick, async () => {
    await expect(ask).toBeVisible();
    await expect(ask).toHaveText(c('pride.ask_btn'));
    if (isMobile(info)) {
      const a = await ask.boundingBox();
      const b = await page.locator('#btn-confirm').boundingBox();
      expect(a && b).toBeTruthy();
      const overlap = a!.x < b!.x + b!.width && b!.x < a!.x + a!.width && a!.y < b!.y + b!.height && b!.y < a!.y + a!.height;
      expect(overlap, 'ask button overlaps confirm').toBe(false);
      expect(b!.y + b!.height).toBeLessThanOrEqual(845);
      await noHorizontalScroll(page);
    }
    await ask.click();
    await expect(page.locator('#toast')).toHaveText(c('pride.ask_copied'));
    if (isMobile(info)) {
      await page.waitForTimeout(300); // toast slide-in
      const tb = await page.locator('#toast').boundingBox();
      const cb = await page.locator('#btn-confirm').boundingBox();
      expect(tb!.y + tb!.height, 'toast stays above the confirm row').toBeLessThan(cb!.y);
    }
    askText = await page.evaluate(() => (window as any).__copied.at(-1));
    const year = await page.locator('#play-panel').getAttribute('data-year');
    expect(askText).toContain(String(year));
    expect(askText).toContain(await page.locator('#q-clue').innerText());
    expect(askText).toMatch(/\/q\/city-rome$/);
    await shot(page, 'ask');
  });
  expect(askText).not.toContain(String(reveals[0].answer.lat));
  expect(askText).not.toContain(String(reveals[0].answer.lng));
  expect(askText).not.toMatch(/-?\d{1,2}\.\d{3,}/);
  const card = reveals[0].card || {};
  for (const v of Object.values(card)) if (typeof v === 'string' && v.length > 12) expect(askText).not.toContain(v);
  await expect(ask).toHaveCount(0); // the play panel is gone on the result page
  const ids = await page.locator('#result .result-actions').first().evaluate((el) => [...el.children].map((x) => x.id));
  expect(ids).toEqual(['btn-buddy', 'btn-calendar', 'btn-map']);

  // 5. 3:4 poster with title + figurine, no QR.
  await page.locator('#btn-poster').click();
  await expect(page.locator('#poster-modal')).toBeVisible();
  const pinfo = await page.evaluate(() => (window as any).PP_QuizPoster.lastRenderInfo);
  expect([pinfo.width, pinfo.height]).toEqual([750, 1000]);
  expect(pinfo.layers).toContain('footer-link');
  expect(pinfo.layers).toContain('identity');
  expect(pinfo.layers).toContain('figurine');
  expect(pinfo.layers).toContain('camp-seal');
  expect(pinfo.layers.some((l: string) => /qr/i.test(l))).toBeFalsy();
  expect(pinfo.identity).toEqual({ alias: c('pride.aliases.a7'), camp: c('pride.camps.florence'), figurine: '02' });
  const dims = await page.locator('#poster-canvas').evaluate((cv: HTMLCanvasElement) => [cv.width, cv.height]);
  expect(dims).toEqual([750, 1000]);
  await shot(page, 'poster');
  await page.locator('#poster-close').click();

  // 6. Passport: Rome stamped.
  await page.goto('/');
  await waitReady(page);
  await expect(page.locator('#stamp-rome')).toHaveAttribute('data-done', '1');
  await expect(page.locator('#stamp-florence')).toHaveAttribute('data-done', '0');
  await expect(page.locator('#passport-count')).toHaveText(c('pride.passport_count_tpl', { done: 1, n: 6 }));
  if (isMobile(info)) await noHorizontalScroll(page);
  // V4 CP14: the done stamp is a replay link; the passport share appears at 1/6 and sends alias · 1/6 + home URL.
  const romeLink = page.locator('#stamp-rome a');
  await expect(romeLink).toHaveAttribute('href', '/q/city-rome');
  expect(await romeLink.getAttribute('aria-label')).toContain(c('pride.stamp_replay_tpl', { name: await page.locator('#stamp-rome .pr-stamp-name').innerText() }));
  const pshare = page.locator('#passport-share');
  await expect(pshare).toBeVisible();
  await expect(pshare).toHaveText(c('pride.passport_share_btn'));
  const box = await pshare.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await page.evaluate(() => { (window as any).__copied = []; Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); });
  await pshare.click();
  await expect.poll(() => page.evaluate(() => (window as any).__copied.length)).toBe(1);
  const origin = new URL(page.url()).origin;
  const ptext = await page.evaluate(() => (window as any).__copied[0] as string);
  expect(ptext).toBe(c('pride.passport_share_tpl', { who: `${c('pride.aliases.a7')} · `, done: 1, n: 6, url: `${origin}/` }));
  if (isMobile(info)) await noHorizontalScroll(page);
  await page.locator('#home-passport').scrollIntoViewIfNeeded();
  await shot(page, 'passport');

  // 7. Friend B (own preset identity) takes the challenge; both identities show on the board.
  const code = fin.challenge_code as string;
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
  const ctxB = await browser.newContext({ ...info.project.use });
  const pageB = await ctxB.newPage();
  await pageB.goto(`/c/${code}`);
  await waitReady(pageB);
  const fromId = pageB.locator('#challenge-from-id');
  await expect(fromId).toBeVisible();
  await expect(fromId).toContainText(c('pride.aliases.a7'));
  await expect(fromId.locator('img.pp-avatar')).toHaveAttribute('src', '/img/figurines/02_renaissance_artist.webp');
  const putB = await pageB.evaluate(async () => (await fetch('/api/me/profile', { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ alias_id: 3, figurine: '04', home_city: 'venice' }) })).status);
  expect(putB).toBe(200);
  const badB = await pageB.evaluate(async () => (await fetch('/api/me/profile', { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nickname: 'Mario' }) })).status);
  expect(badB).toBe(400);
  await pageB.locator('#challenge-accept').click();
  await playCityRome(pageB, info, tick);
  await expect(pageB.locator('#duel-rematch')).toBeVisible();
  await expect(pageB.locator('#duel-vs')).toBeVisible();
  await expect(pageB.locator('#duel-vs')).toContainText(c('pride.aliases.a7'));
  // CP15b: B (Venice, saved on the server only) vs A (Florence) on the rematch card, self side first.
  const sparkB = pageB.locator('#duel-rematch #camp-spark');
  await expect(sparkB).toBeVisible();
  await expect(sparkB).toHaveAttribute('data-kind', 'rival');
  await expect(sparkB).toHaveText(c('pride.camp_rival_tpl', { a: c('pride.camps.venice'), b: c('pride.camps.florence') }));
  await expect(pageB.locator('#camp-spark')).toHaveCount(1);
  if (isMobile(info)) await noHorizontalScroll(pageB);

  await page.goto(`/c/${code}`);
  await waitReady(page);
  const board = page.locator('#friend-board');
  await expect(board.locator('li')).toHaveCount(1);
  const rowB = board.locator('li').first();
  await expect(rowB.locator('.pp-id')).toBeVisible();
  await expect(rowB.locator('.pp-alias')).toHaveText(c('pride.aliases.a3'));
  await expect(rowB.locator('img.pp-avatar')).toHaveAttribute('src', '/img/figurines/04_alpine_knight.webp');
  await expect(rowB.locator('.pp-camp')).toHaveText(c('pride.camps.venice'));
  const avatarBox = await rowB.locator('img.pp-avatar').boundingBox();
  expect(Math.round(avatarBox!.width)).toBe(28);
  await expect(page.locator('#challenge-from-id')).toContainText(c('pride.aliases.a7'));
  // CP15b: A revisits own board, so A (Florence) is set against the top friend with a camp (B, Venice).
  const sparkA = page.locator('#camp-spark');
  await expect(sparkA).toHaveCount(1);
  await expect(sparkA).toHaveAttribute('data-kind', 'rival');
  await expect(sparkA).toHaveText(c('pride.camp_rival_tpl', { a: c('pride.camps.florence'), b: c('pride.camps.venice') }));
  expect(await page.evaluate(() => {
    const s = document.getElementById('camp-spark');
    const actions = document.getElementById('landing-actions');
    return s!.previousElementSibling!.id + '|' + (actions ? s!.nextElementSibling!.id : 'none');
  })).toBe('friend-board|landing-actions');
  await expect(rowB.locator('.camp-spark')).toHaveCount(0);
  if (isMobile(info)) await noHorizontalScroll(page);
  await shot(page, 'board');
  await ctxB.close();
});

// CP15b: same camp and no camp on a stubbed /c/ board (visitor profile in localStorage, no play needed).
test('CP15b camp spark: same camp line, nothing without a visitor camp', async ({ page }, info) => {
  const CODE = 'ABCDEFGH';
  const body = {
    code: CODE, run_id: 'q-city-rome', kind: 'quest', slug: 'city-rome', date: null, from_total: 3100, from_emoji: '',
    from_profile: { alias_id: 7, figurine: '02', home_city: 'rome' },
    friends: [{ total: 2900, emoji: '', is_you: false, alias_id: 3, figurine: '04', home_city: null }],
    you_played: false, opens: 2, finishes: 1,
  };
  await page.route(`**/api/c/${CODE}`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }));
  await page.addInitScript(() => localStorage.setItem('pp.profile', JSON.stringify({ alias_id: 1, figurine: '01', home_city: 'rome' })));
  await page.goto(`/c/${CODE}`);
  await waitReady(page);
  const spark = page.locator('#camp-spark');
  await expect(spark).toHaveAttribute('data-kind', 'same');
  await expect(spark).toHaveText(c('pride.camp_same_tpl', { a: c('pride.camps.rome') }));
  expect(await page.evaluate(() => document.getElementById('camp-spark')!.previousElementSibling!.id)).toBe('friend-board');
  const fs = await spark.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(fs).toBeGreaterThanOrEqual(12);
  if (isMobile(info)) await noHorizontalScroll(page);

  // No visitor camp and no friend with a camp: no spark at all.
  await page.evaluate(() => localStorage.setItem('pp.profile', JSON.stringify({ alias_id: 1, figurine: '01', home_city: null })));
  await page.addInitScript(() => localStorage.setItem('pp.profile', JSON.stringify({ alias_id: 1, figurine: '01', home_city: null })));
  await page.reload();
  await waitReady(page);
  await expect(page.locator('#friend-board')).toBeVisible();
  await expect(page.locator('#camp-spark')).toHaveCount(0);
});
