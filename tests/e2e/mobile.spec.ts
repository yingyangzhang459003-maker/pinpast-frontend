import { test, expect, type Page } from '@playwright/test';
import { resetBackend, waitReady, answerQuestion, isMobile, playRun, tapGeo } from './helpers';

test.beforeEach(async ({ request }, info) => {
  test.skip(!isMobile(info) && !info.title.includes('[both projects]'), 'mobile project only');
  await resetBackend(request);
});

async function assertTapTargets(page: Page, where: string) {
  const small = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll('button, a, [role=button]')) {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || st.visibility === 'hidden') continue;
      if (r.width < 44 - 0.5 || r.height < 44 - 0.5) out.push(`${el.tagName}#${el.id}.${el.getAttribute('class')} ${r.width.toFixed(1)}×${r.height.toFixed(1)} "${(el.textContent || '').trim().slice(0, 30)}"`);
    }
    return out;
  });
  expect(small, `tap targets < 44×44 on ${where}`).toEqual([]);
}

async function assertNoHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
}

async function assertNoSmallText(page: Page, where: string) {
  const tiny = await page.evaluate(() => {
    const out: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode as Text;
      const el = n.parentElement;
      if (!el || !n.textContent!.trim() || el.closest('svg')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 12) out.push(`${el.tagName}.${el.className} ${fs}px`);
    }
    return out;
  });
  expect(tiny, `text < 12px on ${where}`).toEqual([]);
}

test('390px: no horizontal scroll, ≥44×44 tap targets, text ≥12px on home, question, reveal and result', async ({ page }, info) => {
  await page.goto('/');
  await waitReady(page, { keepIntro: true });
  await expect(page.locator('#film-modal')).toBeVisible();
  await assertNoHorizontalScroll(page);
  await assertTapTargets(page, 'film-modal');
  await assertNoSmallText(page, 'film-modal');
  await page.locator('#film-modal-close').click();
  await expect(page.locator('#film-modal')).toHaveCount(0);

  await assertNoHorizontalScroll(page);
  await assertTapTargets(page, 'home');
  await assertNoSmallText(page, 'home');

  await page.goto('/daily');
  await waitReady(page);
  await expect(page.locator('#q-clue')).toBeVisible();
  await assertNoHorizontalScroll(page);
  await assertTapTargets(page, 'question');
  const mapBox = await page.locator('#map').boundingBox();
  expect(mapBox!.height / 844).toBeGreaterThanOrEqual(0.56);

  await answerQuestion(page, info, 0);
  await assertTapTargets(page, 'reveal');
  await assertNoSmallText(page, 'reveal');
  await page.locator('#btn-next').click();
  for (let i = 1; i < 5; i++) {
    await answerQuestion(page, info, i);
    await page.locator('#btn-next').click();
  }
  await expect(page.locator('#result')).toBeVisible();
  await assertNoHorizontalScroll(page);
  await assertTapTargets(page, 'result');
  await expect(page.locator('#sheet')).toHaveAttribute('data-state', 'full');
});

test('bottom sheet cycles peek → half → full, and the confirm button is never covered', async ({ page }, info) => {
  await page.goto('/daily');
  await waitReady(page);
  const sheet = page.locator('#sheet');
  await expect(sheet).toHaveAttribute('data-state', 'peek');
  const heights: number[] = [];
  for (const state of ['half', 'full', 'peek']) {
    await page.locator('#sheet-handle').click();
    await expect(sheet).toHaveAttribute('data-state', state);
    await page.waitForTimeout(300);
    heights.push((await sheet.boundingBox())!.height);
  }
  expect(heights[0]).toBeGreaterThan(heights[2]);
  expect(heights[1]).toBeGreaterThan(heights[0]);
  expect(heights[1]).toBeLessThanOrEqual(844 * 0.88 + 1);

  const pt = await page.evaluate(() => (window as any).ppApp.geoToClient(42.5, 12.5));
  await page.touchscreen.tap(pt.x, pt.y);
  const btn = page.locator('#btn-confirm');
  await expect(btn).toBeEnabled();
  const box = (await btn.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(48 - 0.5);
  expect(box.y + box.height).toBeLessThanOrEqual(844);
  const topEl = await page.evaluate(([x, y]) => {
    const el = document.elementFromPoint(x, y);
    return el ? el.closest('#btn-confirm') !== null : false;
  }, [box.x + box.width / 2, box.y + box.height / 2]);
  expect(topEl).toBeTruthy();
});

// V4 CP9: 6 languages at 390 px. Home and result buttons, the relay row, the chronicle summary and the stamp banner
// never overflow their box (scrollWidth <= clientWidth), the page never scrolls sideways, and each .result-actions
// button stays at most 2 text lines (measured, then locked: see the CP9 report for the per-language numbers).
const CP9_LANGS = (process.env.CP9_LANGS || 'en,zh,de,fr,it,es').split(',');
for (const lang of CP9_LANGS) {
  test(`390px ${lang}: no overflow on home and result buttons, relay row, chronicle, stamp banner`, async ({ page, request }, info) => {
    const prefix = lang === 'en' ? '' : `/${lang}`;
    await page.context().addCookies([{ name: 'pp_lang_dismissed', value: '1', url: 'http://127.0.0.1' }]);
    await page.goto(`${prefix}/`);
    await waitReady(page);
    await assertNoHorizontalScroll(page);
    const overflowing = (sel: string) => page.evaluate((s) => [...document.querySelectorAll(s)]
      .filter((el) => (el as HTMLElement).offsetParent !== null && el.scrollWidth > el.clientWidth + 1)
      .map((el) => `${el.id || el.className} ${el.scrollWidth}>${el.clientWidth} "${(el.textContent || '').trim().slice(0, 40)}"`), sel);
    expect(await overflowing('#view .btn'), `${lang} home .btn overflow`).toEqual([]);

    await page.goto(`${prefix}/q/city-rome`);
    await waitReady(page);
    await page.locator('#quest-start').click();
    let clk = Date.parse(process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z');
    for (let i = 0; i < 5; i++) {
      if (i > 0) await page.locator('#btn-next').click();
      clk += 10_000;
      await request.post('/api/dev/clock', { data: { now: clk } });
      await expect(page.locator('#play-panel')).toHaveAttribute('data-idx', String(i));
      await tapGeo(page, info, 41.9, 12.48);
      const resP = page.waitForResponse((r) => r.url().includes('/api/guess') && r.request().method() === 'POST');
      await page.locator('#btn-confirm').click();
      await resP;
      await expect(page.locator('#btn-next')).toBeVisible();
    }
    await page.locator('#btn-next').click();
    await expect(page.locator('#result')).toBeVisible();
    await expect(page.locator('#result-next')).toBeVisible();
    await expect(page.locator('#stamp-banner')).toBeVisible();
    await expect(page.locator('#result-chronicle')).toBeVisible();
    await assertNoHorizontalScroll(page);
    expect(await overflowing('#result .btn, #result-next a, .chr-summary, #stamp-banner, .stamp-banner-link, #result-pb'), `${lang} result overflow`).toEqual([]);
    const lines = await page.locator('#result .result-actions .btn').evaluateAll((els) => els.map((el) => {
      const st = getComputedStyle(el);
      const lh = parseFloat(st.lineHeight) || parseFloat(st.fontSize) * 1.2;
      const inner = el.clientHeight - parseFloat(st.paddingTop) - parseFloat(st.paddingBottom);
      return { id: el.id, lines: Math.round(inner / lh), h: el.clientHeight };
    }));
    console.log(`CP9 390px ${lang} result-actions lines: ${JSON.stringify(lines)}`);
    for (const l of lines) expect(l.lines, `${lang} #${l.id} wraps to ${l.lines} lines`).toBeLessThanOrEqual(2);
  });
}

// V4 CP15 A1: the sticky Next bar sits flush on the sheet scroller's bottom edge while a reveal is open, so no
// question text or figurine shows below it. Mobile (390 px, half sheet) and desktop (short window so it scrolls).
test('CP15 sticky Next bar flush with the scrollport bottom after the Q1 reveal [both projects]', async ({ page }, info) => {
  if (!isMobile(info)) await page.setViewportSize({ width: 1280, height: 560 });
  await page.goto('/q/city-rome');
  await waitReady(page);
  await page.locator('#quest-start').click();
  await answerQuestion(page, info, 0);
  await expect(page.locator('#btn-next')).toBeVisible();
  if (isMobile(info)) {
    await page.evaluate(() => (window as any).ppApp.setSheet('half'));
    await expect(page.locator('#sheet')).toHaveAttribute('data-state', 'half');
    await page.waitForTimeout(400);
  }
  const m = await page.evaluate(() => {
    const sc = document.querySelector('.sheet-scroll') as HTMLElement;
    const bar = document.querySelector('#reveal-box > .play-actions') as HTMLElement;
    const overflow = { sh: sc.scrollHeight, ch: sc.clientHeight };
    sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) / 2);
    const r = sc.getBoundingClientRect();
    const portBottom = r.top + sc.clientTop + sc.clientHeight;
    const b = bar.getBoundingClientRect();
    const hit = document.elementFromPoint(b.left + b.width / 2, b.bottom - 1);
    return { ...overflow, top: sc.scrollTop, portBottom, barBottom: b.bottom, inBar: Boolean(hit && hit.closest('.play-actions')),
      pad: getComputedStyle(sc).paddingBottom };
  });
  console.log(`CP15 A1 ${info.project.name}: ${JSON.stringify(m)}`);
  expect(m.sh, 'scroller must overflow (no vacuous pass)').toBeGreaterThan(m.ch);
  expect(m.top).toBeGreaterThan(0);
  expect(m.pad).toBe('0px');
  expect(Math.abs(m.portBottom - m.barBottom)).toBeLessThanOrEqual(0.5);
  expect(m.inBar).toBe(true);
});
