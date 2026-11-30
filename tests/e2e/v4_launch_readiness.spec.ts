import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, resetBackend, waitReady } from './helpers';

// V4 CP10B: pre-launch smoke for the 6 Plan A languages on desktop (1280) and 390 px. Home and /italy (1527 -> 1478):
// no script errors, no missing-copy markers, right <html lang>, honest era badge (pass on 1527, free on 1478) and,
// at 390 px, the atlas timelapse chip and hatch legend never cross and the page never scrolls sideways.

test.beforeEach(async ({ request }) => resetBackend(request));

const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'] as const;
const HTML_LANG: Record<string, string> = { zh: 'zh-Hans' };
const copyOf = (l: string) => JSON.parse(fs.readFileSync(path.join(ROOT, `packs/italy/ui-copy${l === 'en' ? '' : `.${l}`}.json`), 'utf8'));
const prefix = (l: string) => (l === 'en' ? '' : `/${l}`);

type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };
const crosses = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  return errors;
}

async function noMissingCopy(page: Page) {
  const bad = await page.evaluate(() => ['⟦'].some((m) => document.body.innerText.includes(m) || document.title.includes(m)));
  expect(bad, 'missing-copy marker on screen').toBe(false);
}

async function noSideScroll(page: Page) {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(r.sw).toBeLessThanOrEqual(r.cw);
}

async function boxes(page: Page, sels: string[]) {
  return page.evaluate((ss) => Object.fromEntries(ss.map((s) => {
    const e = document.querySelector(s);
    if (!e) return [s, null];
    const r = e.getBoundingClientRect();
    const st = getComputedStyle(e);
    const shown = r.width > 0 && r.height > 0 && st.visibility !== 'hidden';
    return [s, shown ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } : null];
  })), sels) as Promise<Record<string, Box | null>>;
}

function noCrossing(b: Record<string, Box | null>, where: string) {
  const ks = Object.keys(b).filter((k) => b[k]);
  for (let i = 0; i < ks.length; i++) {
    for (let j = i + 1; j < ks.length; j++) {
      expect(crosses(b[ks[i]]!, b[ks[j]]!), `${where}: ${ks[i]} crosses ${ks[j]}`).toBe(false);
    }
  }
}

async function setYear(page: Page, y: number) {
  await page.evaluate((v) => {
    const inp = document.getElementById('inp-year') as HTMLInputElement;
    inp.value = String(v);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  }, y);
}

for (const lang of LANGS) {
  test(`launch ${lang}: home + /italy 1527 -> 1478`, async ({ page }, info) => {
    const mobile = info.project.name === 'mobile';
    const copy = copyOf(lang);
    const errors = watch(page);
    await page.context().addCookies([{ name: 'pp_lang_dismissed', value: '1', url: 'http://127.0.0.1' }]);

    // Home.
    await page.goto(`${prefix(lang)}/`);
    await waitReady(page);
    await expect(page.locator('html')).toHaveAttribute('lang', HTML_LANG[lang] || lang);
    await expect(page.locator('#view .home')).toBeVisible();
    await expect(page.locator('#view .btn.primary')).toHaveCount(1);
    await noMissingCopy(page);
    await noSideScroll(page);
    if (mobile) noCrossing(await boxes(page, ['#year-badge', '#legend-hatch', '#btn-sfx', '#era-bar']), `home ${lang}`);

    // /italy at 1527: pass badge on the era route.
    await page.goto(`${prefix(lang)}/italy?y=1527`);
    await waitReady(page);
    await expect(page.locator('html')).toHaveAttribute('lang', HTML_LANG[lang] || lang);
    const era = page.locator('#atlas-play-era');
    await expect(era).toHaveAttribute('href', '/q/italy-renaissance-wars');
    await expect(era).toHaveAttribute('data-tier', 'pass');
    await expect(era.locator('.atlas-era-text')).toHaveText(copy.atlas_era.wars);
    await expect(era.locator('.era-tier-badge')).toHaveText(copy.quest.locked_badge);
    await noMissingCopy(page);
    await noSideScroll(page);
    if (mobile) {
      const b = await boxes(page, ['#timelapse-btn', '#legend-hatch', '#btn-sfx', '#year-badge']);
      expect(b['#timelapse-btn'], 'atlas timelapse chip shown').not.toBeNull();
      expect(b['#legend-hatch'], 'hatch legend shown').not.toBeNull();
      expect(crosses(b['#timelapse-btn']!, b['#legend-hatch']!), `${lang}: #timelapse-btn crosses #legend-hatch`).toBe(false);
      noCrossing(b, `/italy ${lang}`);
      for (const k of ['#timelapse-btn', '#btn-sfx']) {
        expect(b[k]!.width, `${k} width`).toBeGreaterThanOrEqual(44 - 0.5);
        expect(b[k]!.height, `${k} height`).toBeGreaterThanOrEqual(44 - 0.5);
      }
      const fs = await page.evaluate(() => ['#timelapse-btn', '#legend-hatch'].map((s) => parseFloat(getComputedStyle(document.querySelector(s)!).fontSize)));
      for (const f of fs) expect(f).toBeGreaterThanOrEqual(12);
      const eb = (await era.boundingBox())!;
      expect(eb.height).toBeGreaterThanOrEqual(44);
      expect(eb.x + eb.width).toBeLessThanOrEqual(390);
      expect(await era.evaluate((a) => a.scrollWidth > a.clientWidth + 1)).toBe(false);
    }

    // Back to 1478: warm-up, free badge.
    await setYear(page, 1478);
    await expect(era).toHaveAttribute('href', '/q/italy-warmup');
    await expect(era).toHaveAttribute('data-tier', 'free');
    await expect(era.locator('.atlas-era-text')).toHaveText(copy.atlas_era.warmup);
    await expect(era.locator('.era-tier-badge')).toHaveText(copy.quest.free_badge);
    await noMissingCopy(page);
    await noSideScroll(page);
    expect(errors).toEqual([]);
  });
}
