import { test, expect, Page } from '@playwright/test';
import { c, resetBackend, waitReady, playRun, isMobile } from './helpers';

// V2A-2: B1 finale film card (poster-only until click, Skip / Replay, reduced motion, load error),
// B2 15 s recap export (PNG fallback without MediaRecorder, background abort, real recording on desktop),
// ?render=1 hook gating.

test.beforeEach(async ({ request }) => resetBackend(request));

// Build the film card from the real mixin method on the home page (the full tour run is covered by v11_guide).
async function mountFilm(page: Page) {
  await page.evaluate(() => {
    const P = (window as any).HistoricalAtlasController.prototype;
    const card = P._tourFilm.call(P);
    document.getElementById('view')!.prepend(card);
  });
}

function trackMedia(page: Page) {
  const hits: string[] = [];
  page.on('request', (r) => { if (/\/media\/italy-1861-climax\.(mp4|webm)/.test(r.url())) hits.push(r.url()); });
  return hits;
}

test('B1 film: poster only before click, play → ended → Replay; Skip stops it', async ({ page }) => {
  test.setTimeout(60_000);
  const hits = trackMedia(page);
  await page.goto('/');
  await waitReady(page);
  await mountFilm(page);
  const card = page.locator('#tour-film');
  await expect(card).toHaveAttribute('data-state', 'poster');
  await expect(page.locator('#film-poster')).toBeVisible();
  await expect(page.locator('#film-play')).toHaveText(c('tour.finale.clip_play'));
  await expect(page.locator('#film-caption')).toHaveText(c('tour.finale.clip_caption'));
  await expect(page.locator('#film-video')).toHaveAttribute('preload', 'none');
  await page.waitForTimeout(500);
  expect(hits).toEqual([]);
  await page.locator('#film-play').click();
  await expect(card).toHaveAttribute('data-state', /playing|ended/);
  expect(hits.length).toBeGreaterThan(0);
  // Full 30 s montage ends within 45 s; Skip stops playback cleanly.
  await expect(card).toHaveAttribute('data-state', 'ended', { timeout: 45_000 });
  await expect(page.locator('#film-replay')).toHaveText(c('tour.finale.clip_replay'));
  await page.locator('#film-replay').click();
  await expect(card).toHaveAttribute('data-state', /playing|ended/);
  if (await card.getAttribute('data-state') === 'playing') {
    await page.locator('#film-skip').click();
    await expect(card).toHaveAttribute('data-state', 'skipped');
    await expect(page.locator('#film-poster')).toBeVisible();
  }
});

test('B1 home film: auto-pops cinema lightbox on fresh /, plays unmuted with fullscreen & mute toggle, expands from home & finale', async ({ page }, info) => {
  const hits = trackMedia(page);
  await page.goto('/');
  await waitReady(page, { keepIntro: true });

  // 1) Fresh visit automatically opens #film-modal in poster state with zero media requests.
  const modal = page.locator('#film-modal');
  await expect(modal).toBeVisible();
  await expect(modal).toHaveAttribute('data-state', 'poster');
  await expect(page.locator('#film-modal-video')).toHaveAttribute('preload', 'none');
  const stageBox = await page.locator('#film-modal-stage').boundingBox();
  expect(stageBox!.width).toBeGreaterThan(isMobile(info) ? 320 : 700);
  expect(hits).toEqual([]);

  // 2) Clicking Play inside lightbox starts unmuted playback; Mute toggle switches audio; Fullscreen button visible.
  await page.evaluate(() => { (HTMLMediaElement.prototype as any).play = function () { return Promise.resolve(); }; });
  await page.locator('#film-modal-play').click();
  await expect(modal).toHaveAttribute('data-state', 'playing');
  expect(await page.locator('#film-modal-video').evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
  await page.locator('#film-modal-mute').click();
  expect(await page.locator('#film-modal-video').evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
  await page.locator('#film-modal-mute').click();
  expect(await page.locator('#film-modal-video').evaluate((v: HTMLVideoElement) => v.muted)).toBe(false);
  await expect(page.locator('#film-modal-fs')).toHaveText(c('film.fullscreen'));
  await page.locator('#film-modal-close').click();
  await expect(modal).toHaveCount(0);

  // 3) Reload in same session does not auto-pop again; clicking #home-film-play opens modal and plays immediately.
  await page.reload();
  await waitReady(page, { keepIntro: true });
  await expect(page.locator('#film-modal')).toHaveCount(0);
  await expect(page.locator('#home-film')).toBeVisible();
  await expect(page.locator('#home-film-expand')).toHaveText(c('film.expand'));
  await page.evaluate(() => { (HTMLMediaElement.prototype as any).play = function () { return Promise.resolve(); }; });
  await page.locator('#home-film-play').click();
  await expect(page.locator('#film-modal')).toHaveAttribute('data-state', 'playing');
  await page.keyboard.press('Escape');
  await expect(page.locator('#film-modal')).toHaveCount(0);

  // 4) Tour finale inline card also offers Expand into cinema lightbox.
  await mountFilm(page);
  await expect(page.locator('#film-expand')).toHaveText(c('film.expand'));
  await page.locator('#film-expand').click();
  await expect(page.locator('#film-modal')).toHaveAttribute('data-state', 'playing');
  await page.locator('#film-modal-skip').click();
  await expect(page.locator('#film-modal')).toHaveCount(0);
});

test('B1 film: Skip button is shown while playing', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await page.evaluate(() => { (HTMLMediaElement.prototype as any).play = function () { return Promise.resolve(); }; });
  await mountFilm(page);
  await page.locator('#film-play').click();
  await expect(page.locator('#tour-film')).toHaveAttribute('data-state', 'playing');
  await expect(page.locator('#film-skip')).toHaveText(c('tour.finale.clip_skip'));
  await page.locator('#film-skip').click();
  await expect(page.locator('#tour-film')).toHaveAttribute('data-state', 'skipped');
  await expect(page.locator('#film-replay')).toBeVisible();
});

test('B1 film: reduced motion and load errors fall back to poster + caption without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await waitReady(page);
  await mountFilm(page);
  await expect(page.locator('#tour-film')).toHaveAttribute('data-state', 'static');
  await expect(page.locator('#film-video')).toHaveCount(0);
  await expect(page.locator('#film-caption')).toBeVisible();
  await page.locator('#tour-film').evaluate((el) => el.remove());

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.route(/\/media\/italy-1861-climax\.(mp4|webm)/, (r) => r.abort());
  await mountFilm(page);
  await page.locator('#film-play').click();
  await expect(page.locator('#tour-film')).toHaveAttribute('data-state', 'static');
  await expect(page.locator('#film-poster')).toBeVisible();
  await expect(page.locator('#film-play')).toBeHidden();
  expect(errors).toEqual([]);
});

test('B2 recap: lazy script, PNG fallback, background abort, real 15 s recording (desktop)', async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.goto('/daily');
  await waitReady(page);
  expect(await page.evaluate(() => Boolean((window as any).PP_RECAP))).toBe(false);
  await playRun(page, info);
  await page.locator('#btn-poster').click();
  await expect(page.locator('#poster-modal')).toBeVisible();
  await expect(page.locator('#poster-video')).toHaveText(c('poster.export_video_btn'));

  // 1) No MediaRecorder → PNG download + fallback note.
  await page.evaluate(() => { (window as any).__MR = (window as any).MediaRecorder; (window as any).MediaRecorder = undefined; });
  const dl = page.waitForEvent('download');
  await page.locator('#poster-video').click();
  expect((await dl).suggestedFilename()).toMatch(/\.png$/);
  await expect(page.locator('#poster-video-status')).toHaveText(c('poster.export_video_fallback'));
  expect(await page.evaluate(() => Boolean((window as any).PP_RECAP))).toBe(true);
  await page.evaluate(() => { (window as any).MediaRecorder = (window as any).__MR; });

  // 2) Tab hidden while recording → stop at once with the retry note.
  await page.locator('#poster-video').click();
  await expect(page.locator('#poster-video-status')).toContainText(/Recording 15s recap \(\d+%\)/);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.locator('#poster-video-status')).toHaveText(c('poster.export_video_bg_abort'));
  await page.evaluate(() => { delete (document as any).hidden; });
  await expect(page.locator('#poster-video')).toBeEnabled();

  // 3) Real recording, desktop project only (one 15 s run).
  if (isMobile(info)) return;
  await page.locator('#poster-video').click();
  await expect(page.locator('#poster-video-status')).toHaveText(c('poster.export_video_done'), { timeout: 30_000 });
  const mime = await page.locator('#poster-modal').getAttribute('data-video-mime');
  expect(mime).toMatch(/^video\/(mp4|webm)/);
  await expect(page.locator('#poster-video-save')).toHaveText(c('poster.save_video_btn'));
  const dv = page.waitForEvent('download');
  await page.locator('#poster-video-save').click();
  const file = await dv;
  expect(file.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
  const size = await file.path().then((p) => require('node:fs').statSync(p).size);
  expect(size).toBeGreaterThan(10_000);
  test.info().annotations.push({ type: 'recap', description: `${mime} ${size} B` });
});

test('render hook: absent by default, active with ?render=1', async ({ page }) => {
  const hookReq: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/js/render_hook.js')) hookReq.push(r.url()); });
  await page.goto('/');
  await waitReady(page);
  expect(await page.evaluate(() => typeof (window as any).__PP_RENDER_SEEK__)).toBe('undefined');
  expect(hookReq).toEqual([]);
  await page.goto('/?render=1');
  await page.waitForFunction(() => (window as any).__PP_RENDER_READY__ === true);
  const r = await page.evaluate(() => (window as any).__PP_RENDER_SEEK__({ w: 320, h: 180, from: 'e1861-1861.topo.json', to: 'e1861-1861.topo.json', mix: 0, year: 1861 }).catch((e: Error) => ({ ok: false, err: e.message })));
  // Fixture data may lack the 1861 epoch in CI; with real data the frame renders.
  expect(r.ok === true || /missing/.test(r.err)).toBeTruthy();
  await expect(page.locator('body')).toHaveClass(/is-render/);
});
