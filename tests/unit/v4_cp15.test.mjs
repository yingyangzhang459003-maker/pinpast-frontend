// V4 CP15: 390 px sticky bar + duel HUD (A1/A2), /api/c run date (Worker date + run_id fallback),
// /c/ route line (C1) and landing actions (B1/B2). B3 camp rivalry is CP15b.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const D = load('js/duel.js');
const A = load('js/app.js');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const get = (o, k) => k.split('.').reduce((n, p) => (n == null ? n : n[p]), o);
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');
const fill = (s, v) => String(s).replace(/\{([a-z_]+)\}/g, (_, k) => (v && v[k] !== undefined ? String(v[k]) : `{${k}}`));
const tr = (lang) => (k, v) => fill(get(copy[lang], k), v);
// Brand name assembled so check_brand_literal never sees the literal in this file.
const BRAND_RE = new RegExp(['pin', 'past'].join(''), 'i');
const css = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const KEYS = {
  'challenge.route_city_tpl': 'city,stops',
  'challenge.route_kind_tpl': 'kind,stops',
  'challenge.route_daily_tpl': 'date',
  'challenge.closed_note': '',
  'challenge.group_title': '',
  'challenge.group_invite_btn': '',
};

test('CP15 copy: 6 keys x 6 languages, same placeholders, no em dash, no brand literal', () => {
  for (const l of LANGS) {
    for (const [k, want] of Object.entries(KEYS)) {
      const s = get(copy[l], k);
      assert.equal(typeof s, 'string', `${l} ${k}`);
      assert.ok(s.trim().length > 0, `${l} ${k}`);
      assert.equal(vars(s), want, `${l} ${k}`);
      assert.ok(!s.includes('—'), `${l} ${k} em dash`);
      assert.ok(!BRAND_RE.test(s), `${l} ${k} brand literal`);
    }
  }
  assert.equal(get(copy.en, 'challenge.route_city_tpl'), 'City Blitz: {city} · {stops}');
  assert.equal(get(copy.zh, 'challenge.route_city_tpl'), '城市闪击：{city} · {stops}');
  assert.equal(get(copy.zh, 'challenge.closed_note'), '归档挑战：你玩的是同一套题，并和好友对比成绩。不计入今日排行榜，也不影响连胜。');
  assert.equal(get(copy.zh, 'challenge.group_title'), '邀更多旅伴上榜');
  assert.equal(get(copy.zh, 'challenge.group_invite_btn'), '再拉一位旅伴');
});

test('invite_text_tpl keeps {url} as its only placeholder in all 6 languages', () => {
  for (const l of LANGS) assert.equal(vars(get(copy[l], 'challenge.invite_text_tpl')), 'url', l);
});

test('routeLabel: city, daily (with and without date), countdown, warmup, other quest', () => {
  const en = tr('en');
  assert.equal(D.routeLabel({ kind: 'quest', slug: 'city-rome' }, en, null), 'City Blitz: Rome · 5 stops');
  assert.equal(D.routeLabel({ kind: 'quest', slug: 'city-south' }, en, null), 'City Blitz: Naples & Palermo · 5 stops');
  assert.equal(D.routeLabel({ kind: 'daily', slug: null }, en, '2026-12-01'), 'Daily 5 · 2026-12-01');
  assert.equal(D.routeLabel({ kind: 'daily', slug: null }, en, null), 'Daily 5');
  assert.equal(D.routeLabel({ kind: 'countdown', slug: null }, en, '2026-12-02'), 'Trip Countdown · 2026-12-02');
  assert.equal(D.routeLabel({ kind: 'countdown', slug: null }, en, null), 'Trip Countdown');
  assert.equal(D.routeLabel({ kind: 'quest', slug: 'italy-warmup' }, en, null), 'Italy Warmup · 5 stops');
  assert.equal(D.routeLabel({ kind: 'quest', slug: 'italy-renaissance-wars' }, en, null), 'The Italian Wars (1494–1559) · 5 stops');
  assert.equal(D.routeLabel({ kind: 'quest', slug: 'italy-risorgimento' }, en, null), 'Road to Unification (1848–1871) · 5 stops');
  assert.equal(D.routeLabel({ kind: 'quest', slug: 'italy-unknown' }, en, null), 'Italy Route · 5 stops');
  assert.equal(D.routeLabel({ kind: 'quest', slug: 'city-venice' }, tr('zh'), null), '城市闪击：威尼斯 · 5 题');
  assert.equal(D.routeLabel(null, en, null), '');
  for (const l of LANGS) assert.ok(!/\{[a-z_]+\}/.test(D.routeLabel({ kind: 'quest', slug: 'city-north' }, tr(l), null)), l);
});

test('challengeRunDate: Worker date first, run_id fallback, junk rejected', () => {
  const f = A.challengeRunDate;
  assert.equal(f({ date: '2026-12-01', run_id: 'daily:italy:2026-11-30' }), '2026-12-01');
  assert.equal(f({ run_id: 'daily:italy:2026-11-30' }), '2026-11-30');
  assert.equal(f({ date: null, run_id: 'countdown:italy:2026-12-03' }), '2026-12-03');
  assert.equal(f({ date: '2026-13-01', run_id: 'daily:italy:2026-11-30' }), '2026-11-30');
  assert.equal(f({ run_id: 'daily:italy:2026-02-30' }), null);
  assert.equal(f({ run_id: 'quest:city-rome' }), null);
  assert.equal(f({ run_id: 'daily:italy:2026-11-30x' }), null);
  assert.equal(f({ run_id: 'daily:Italy:2026-11-30' }), null);
  assert.equal(f(null), null);
});

test('challengePlayDate: +-1 day keeps the challenge day, older or later days are closed', () => {
  const f = A.challengePlayDate;
  assert.deepEqual(f({ date: '2026-12-01' }, '2026-12-01', '2026-12-01'), { date: '2026-12-01', closed: false });
  assert.deepEqual(f({ date: '2026-11-30' }, '2026-12-01', '2026-12-01'), { date: '2026-11-30', closed: false });
  assert.deepEqual(f({ date: '2026-12-02' }, '2026-12-01', '2026-12-01'), { date: '2026-12-02', closed: false });
  assert.deepEqual(f({ date: '2026-11-29' }, '2026-12-01', '2026-12-01'), { date: '2026-12-01', closed: true });
  assert.deepEqual(f({ run_id: 'daily:italy:2026-11-20' }, '2026-12-01', '2026-12-01'), { date: '2026-12-01', closed: true });
  assert.deepEqual(f({ run_id: 'quest:x' }, '2026-12-01', '2026-11-30'), { date: '2026-11-30', closed: false });
});

test('nextDuelPath stays the landing-next target set (/q/city-*, /daily, /q/italy-warmup)', () => {
  assert.equal(D.nextDuelPath(false, {}, 'city-rome'), '/q/city-florence');
  const all = Object.fromEntries(D.BLITZ.map((b) => [b.slug, 1]));
  assert.equal(D.nextDuelPath(false, all, null), '/daily');
  assert.equal(D.nextDuelPath(true, all, null), '/q/italy-warmup');
  assert.equal(typeof D.nextLink, 'function');
});

test('CSS wiring: A1 flush sticky bar, A2 HUD below the year pill and narrowed', () => {
  const m = css('css/motion.css');
  assert.match(m, /\.sheet-scroll:has\(\.play\.is-answered\)\s*\{\s*padding-bottom:\s*0;/);
  const bar = /#reveal-box > \.play-actions \{([^}]*)\}/.exec(m);
  assert.ok(bar, 'sticky bar rule');
  assert.match(bar[1], /bottom:\s*0;/);
  assert.doesNotMatch(bar[1], /bottom:\s*-/);
  const d = css('css/duel.css');
  const mq = /@media \(max-width: 900px\) \{ \.duel-hud \{([^}]*)\} \}/.exec(d);
  assert.ok(mq, 'duel-hud mobile rule');
  const top = Number(/top:\s*(\d+)px/.exec(mq[1])[1]);
  assert.ok(top >= 60, `top ${top}`);
  assert.match(mq[1], /max-width:\s*calc\(45% - 20px\)/);
  assert.match(mq[1], /white-space:\s*normal/);
  assert.ok(Buffer.byteLength(d) <= 8192, 'duel.css budget');
  assert.match(d, /\.landing-actions \.btn \{ min-height: 44px; \}/);
});
