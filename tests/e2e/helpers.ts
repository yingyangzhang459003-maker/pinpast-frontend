import { expect, type Page, type APIRequestContext, type TestInfo } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(__dirname, '../..');
export const brand = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/_shared/brand.json'), 'utf8'));
export const pack = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/italy/pack.json'), 'utf8'));
export const copy = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/italy/ui-copy.json'), 'utf8'));
export const READ_WAIT_MS = Number(process.env.E2E_READ_WAIT_MS ?? 20_000);

export function c(key: string, vars: Record<string, string | number> = {}): string {
  let node: any = copy;
  for (const p of key.split('.')) node = node?.[p];
  if (typeof node !== 'string') throw new Error(`copy key ${key}`);
  const all = { brand: brand.name, domain: brand.domain, ...vars };
  return node.replace(/\{([a-z_]+)\}/g, (m: string, k: string) => (k in all ? String((all as any)[k]) : m));
}

export async function resetBackend(request: APIRequestContext) {
  const r = await request.post('/api/dev/reset', { data: {} });
  expect(r.ok()).toBeTruthy();
  // Real Worker requires |clock - localDate| > 1d so playDate() resolves to the seeded UTC date even on 2026-11-30+.
  const devClock = process.env.E2E_BASE_URL ? '2026-12-03T08:00:00Z' : '2026-12-01T08:00:00Z';
  await request.post('/api/dev/clock', { data: { now: Date.parse(devClock) } });
}

export const isMobile = (info: TestInfo) => info.project.name === 'mobile';

export async function waitReady(page: Page, opts?: { keepIntro?: boolean }) {
  await page.waitForFunction(() => document.documentElement.classList.contains('is-ready'));
  await page.waitForFunction(() => document.body.dataset.mode !== 'home' || Boolean(document.querySelector('#view .home')));
  if (!opts?.keepIntro) {
    const close = page.locator('#film-modal-close');
    if (await close.isVisible().catch(() => false)) {
      await close.click();
      await page.locator('#film-modal').waitFor({ state: 'hidden' }).catch(() => {});
    }
  }
}

// Places a pin at lat/lng (touch on the mobile project, mouse on desktop).
export async function tapGeo(page: Page, info: TestInfo, lat: number, lng: number) {
  // V4 CP7: City Blitz opens zoomed in; a far-away target (e.g. a deliberate miss) is off-screen, so zoom out
  // first, the same as a player would.
  const pt = await page.evaluate(([la, ln]) => {
    const app = (window as any).ppApp;
    let p = app.geoToClient(la, ln);
    const r = app.svg.getBoundingClientRect();
    if (p.x < r.left + 4 || p.x > r.right - 4 || p.y < r.top + 4 || p.y > r.bottom - 4) {
      app._resetCamera(false);
      p = app.geoToClient(la, ln);
    }
    return p;
  }, [lat, lng]);
  if (isMobile(info)) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
}

export interface Answered { pts: number; km: number; emoji: string; year: number; }

// One question: optional reading wait, tap the map, confirm, wait for the reveal. Returns the API reveal.
export async function answerQuestion(page: Page, info: TestInfo, idx: number, readWaitMs = 0): Promise<Answered> {
  const panel = page.locator('#play-panel');
  await expect(panel).toHaveAttribute('data-idx', String(idx));
  const year = Number(await panel.getAttribute('data-year'));
  if (readWaitMs) await page.waitForTimeout(readWaitMs);
  await tapGeo(page, info, 42.6 + idx * 0.3, 12.2 + idx * 0.2);
  await expect(page.locator('#layer-quiz .guess-pin')).toHaveCount(1);
  const resP = page.waitForResponse((r) => r.url().includes('/api/guess') && r.request().method() === 'POST');
  await page.locator('#btn-confirm').click();
  const body = await (await resP).json();
  const reveal = body.reveal ?? body.error?.detail?.reveal;
  await expect(page.locator('path.gc-arc')).toHaveCount(1);
  await expect(page.locator('#layer-quiz .answer-pin')).toHaveCount(1);
  await expect(page.locator('#q-pts')).toHaveText(c('play.pts_tpl', { pts: reveal.pts }));
  return { pts: reveal.pts, km: reveal.km, emoji: reveal.emoji, year };
}

export async function nextQuestion(page: Page) {
  await page.locator('#btn-next').click();
}

// Full 5-question run from the first question to the result page. Returns the /api/finish body.
export async function playRun(page: Page, info: TestInfo, readWaitMs = 0) {
  const answers: Answered[] = [];
  for (let i = 0; i < 5; i++) {
    answers.push(await answerQuestion(page, info, i, readWaitMs));
    if (i < 4) await nextQuestion(page);
  }
  const finP = page.waitForResponse((r) => r.url().includes('/api/finish'));
  await page.locator('#btn-next').click();
  const finish = await (await finP).json();
  await expect(page.locator('#result')).toBeVisible();
  return { answers, finish };
}

export async function sessionUid(page: Page): Promise<string> {
  return page.evaluate(async () => (await (await fetch('/api/session', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{}' })).json()).uid);
}

// Creem-shaped webhook (00 §3.5). Signed with CREEM_WEBHOOK_SECRET when testing a real Worker; the mock ignores it.
export async function sendCheckoutWebhook(request: APIRequestContext, uid: string, sku: string) {
  const txn = `tran_e2e_${Date.now()}`;
  const body = JSON.stringify({
    id: `evt_e2e_${Date.now()}`,
    eventType: 'checkout.completed',
    object: {
      request_id: `${uid}:${sku}:e2e`,
      order: { transaction: txn, amount: pack.skus[sku].price_cents, tax_amount: 0 },
      customer: { id: 'cust_e2e', email: 'buyer@example.test' },
      metadata: { uid, sku },
    },
  });
  const secret = process.env.CREEM_WEBHOOK_SECRET || 'dev-webhook-secret';
  const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
  const r = await request.post('/api/webhook/creem', { data: body, headers: { 'content-type': 'application/json', 'creem-signature': sig } });
  expect(r.ok()).toBeTruthy();
  return txn;
}

export function parseIcs(text: string) {
  const unfolded = text.replace(/\r\n[ \t]/g, '');
  return unfolded.split('\r\n').filter(Boolean);
}

export interface AtlasEventItem {
  item_id: string;
  year: number;
  lat: number;
  lng: number;
  title: string;
  card: { year: number; map_link: string };
}

export async function findAtlasWindowWithEvents(
  page: Page,
  minCount = 1
): Promise<{ from: number; to: number; events: AtlasEventItem[]; picked: AtlasEventItem }> {
  const windows: Array<[number, number]> = [
    [1470, 1490],
    [1490, 1540],
    [1540, 1590],
    [1780, 1830],
    [1830, 1871],
    [1300, 1350],
    [1350, 1400],
    [1400, 1450],
  ];
  for (const [from, to] of windows) {
    const events = await page.evaluate(async ([f, t]) => {
      const r = await fetch(`/api/atlas/events?pack=italy&from=${f}&to=${t}`);
      if (!r.ok) return [];
      const body = await r.json();
      return body.events || [];
    }, [from, to]);
    if (events.length >= minCount) {
      let picked = events[0] as AtlasEventItem;
      let bestDist2 = -1;
      for (const ev of events as AtlasEventItem[]) {
        const nearby = (events as AtlasEventItem[]).filter(
          (other) => other.item_id !== ev.item_id && Math.abs(other.year - ev.year) <= 10
        );
        if (nearby.length === 0) {
          picked = ev;
          break;
        }
        const minD2 = Math.min(
          ...nearby.map((other) => (ev.lat - other.lat) ** 2 + (ev.lng - other.lng) ** 2)
        );
        if (minD2 > bestDist2) {
          bestDist2 = minD2;
          picked = ev;
        }
      }
      return { from, to, events: events as AtlasEventItem[], picked };
    }
  }
  throw new Error(`No atlas window with >= ${minCount} live events found`);
}
