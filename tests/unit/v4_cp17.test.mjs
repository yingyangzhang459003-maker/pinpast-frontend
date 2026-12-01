// V4 CP17: R6-2 phase 2, honest pre-play streak line on home (profile.streak + client play date),
// fr set_cta_camp_tpl article fix. 2 copy keys x 6.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';
import { makeDoc } from './_minidom.mjs';

const P = load('js/pride.js');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const get = (o, k) => k.split('.').reduce((n, p) => (n == null ? n : n[p]), o);
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');
const fill = (s, v) => String(s).replace(/\{([a-z_]+)\}/g, (m, k) => (v && v[k] !== undefined ? String(v[k]) : m));
const tr = (lang) => (k, v) => fill(get(copy[lang], k) ?? k, v);
// Brand name assembled so check_brand_literal never sees the literal in this file.
const BRAND_RE = new RegExp(['pin', 'past'].join(''), 'i');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 0));

const TODAY = '2026-12-01';
const S = (o) => Object.assign({ cur: 0, best: 0, last_date: null, shields: 0 }, o);

// ---------- pure: dayDiff ----------
test('dayDiff: calendar days between valid YYYY-MM-DD dates, null for anything else', () => {
  assert.equal(P.dayDiff('2026-11-30', TODAY), 1);
  assert.equal(P.dayDiff(TODAY, TODAY), 0);
  assert.equal(P.dayDiff('2026-12-02', TODAY), -1);
  assert.equal(P.dayDiff('2026-12-31', '2027-01-01'), 1, 'year boundary');
  assert.equal(P.dayDiff('2028-02-28', '2028-03-01'), 2, 'leap year');
  assert.equal(P.dayDiff('2026-03-28', '2026-03-30'), 2, 'no DST drift (UTC calendar days)');
  for (const bad of [null, undefined, '', '2026-1-01', '2026/11/30', '2026-11-30T00:00:00Z', '2026-02-30', '2026-13-01', 20261130, {}]) {
    assert.equal(P.dayDiff(bad, TODAY), null, String(bad));
    assert.equal(P.dayDiff(TODAY, bad), null, String(bad));
  }
});

// ---------- pure: homeStreakState ----------
test('homeStreakState: null for no streak, an all-zero row or a non-object', () => {
  for (const s of [null, undefined, 0, 'x', S({}), S({ cur: 0, best: 0, last_date: '2026-11-30' })]) {
    assert.equal(P.homeStreakState(s, TODAY), null, JSON.stringify(s));
  }
});

test('homeStreakState: already played today (or a date ahead of today) is null, so #daily-note stays the only streak line', () => {
  assert.equal(P.homeStreakState(S({ cur: 4, best: 6, last_date: TODAY }), TODAY), null);
  assert.equal(P.homeStreakState(S({ cur: 4, best: 6, last_date: '2026-12-02' }), TODAY), null, 'timezone-ahead last_date');
});

test('homeStreakState: keep on gap 1, or gap 2 with a shield; cur must be a whole number >= 1', () => {
  assert.deepEqual(P.homeStreakState(S({ cur: 4, best: 6, last_date: '2026-11-30' }), TODAY), { kind: 'keep', cur: 4, best: 6 });
  assert.deepEqual(P.homeStreakState(S({ cur: 1, best: 1, last_date: '2026-11-30' }), TODAY), { kind: 'keep', cur: 1, best: 1 });
  assert.deepEqual(P.homeStreakState(S({ cur: 3, best: 3, last_date: '2026-11-29', shields: 1 }), TODAY), { kind: 'keep', cur: 3, best: 3 });
  assert.deepEqual(P.homeStreakState(S({ cur: 3, best: 0, last_date: '2026-11-30' }), TODAY), { kind: 'keep', cur: 3, best: 3 }, 'best falls back to cur');
  // gap 2 without a shield: the streak is gone; show the old best only when it is >= 2.
  assert.deepEqual(P.homeStreakState(S({ cur: 3, best: 5, last_date: '2026-11-29', shields: 0 }), TODAY), { kind: 'best', best: 5 });
  assert.equal(P.homeStreakState(S({ cur: 1, best: 1, last_date: '2026-11-29', shields: 0 }), TODAY), null, 'best 1 stays quiet');
  // whole-number checks
  assert.deepEqual(P.homeStreakState(S({ cur: 2.5, best: 4, last_date: '2026-11-30' }), TODAY), { kind: 'best', best: 4 });
  assert.deepEqual(P.homeStreakState(S({ cur: '3', best: 4, last_date: '2026-11-30' }), TODAY), { kind: 'best', best: 4 });
  assert.equal(P.homeStreakState(S({ cur: -1, best: 1.5, last_date: '2026-11-30' }), TODAY), null);
  assert.equal(P.homeStreakState(S({ cur: 0, best: '9', last_date: '2026-11-20' }), TODAY), null);
});

test('homeStreakState: broken streak (gap >= 3) or malformed last_date falls back to best >= 2', () => {
  assert.deepEqual(P.homeStreakState(S({ cur: 2, best: 5, last_date: '2026-11-20', shields: 2 }), TODAY), { kind: 'best', best: 5 });
  assert.deepEqual(P.homeStreakState(S({ cur: 2, best: 2, last_date: 'nope' }), TODAY), { kind: 'best', best: 2 });
  assert.deepEqual(P.homeStreakState(S({ cur: 2, best: 2, last_date: null }), TODAY), { kind: 'best', best: 2 });
  assert.equal(P.homeStreakState(S({ cur: 1, best: 1, last_date: '2026-11-01' }), TODAY), null);
  assert.equal(P.homeStreakState(S({ cur: 4, best: 6, last_date: '2026-11-30' }), 'bad-day').kind, 'best', 'bad today never yields keep');
});

// ---------- DOM: renderHome / placeHomeStreak ----------
function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function setup({ lang = 'en', cssReady = true, playDate = TODAY } = {}) {
  const doc = makeDoc();
  const store = new Map();
  globalThis.document = doc;
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  globalThis.PP_COPY = { t: tr(lang) };
  const gets = [];
  globalThis.PP_API = { get: (url) => { const d = deferred(); gets.push({ url, d }); return d.promise; } };
  if (cssReady) {
    const link = doc.createElement('link');
    link.id = 'pride-css';
    link.sheet = {};
    doc.head.append(link);
  }
  const app = {
    h(tag, attrs, ...kids) {
      const el = doc.createElement(tag);
      for (const [k, v] of Object.entries(attrs || {})) {
        if (k === 'onclick') el.addEventListener('click', v);
        else if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v);
      }
      el.append(...kids.flat());
      return el;
    },
    _id: (id) => doc.getElementById(id),
    toast: () => {},
    _profile: null,
  };
  if (playDate) app.playDate = () => playDate;
  const h = app.h;
  const view = h('div', { id: 'view' },
    h('section', { class: 'panel home' }, h('h1', {}, 'Home'), h('div', { id: 'row-daily' }, h('p', { class: 'daily-note', id: 'daily-note' }))));
  doc.body.append(view);
  return { doc, app, gets };
}
function teardown() {
  for (const k of ['document', 'localStorage', 'PP_COPY', 'PP_API']) delete globalThis[k];
}
const profile = (streak) => ({ alias_id: null, figurine: null, home_city: null, stamps: [], stamp_best: {}, streak });

async function home(env, streak) {
  const r = P.renderHome(env.app);
  assert.ok(r && r.idCard, 'rendered');
  assert.equal(env.gets.length, 1);
  assert.equal(env.gets[0].url, '/api/me/profile');
  env.gets[0].d.resolve(profile(streak));
  await tick();
  return r;
}

test('renderHome keep: <a id=home-streak href=/daily data-route> right after #home-identity, en text with n', async () => {
  const env = setup();
  try {
    const { idCard } = await home(env, S({ cur: 4, best: 6, last_date: '2026-11-30' }));
    const el = env.doc.getElementById('home-streak');
    assert.ok(el);
    assert.equal(el.tagName, 'A');
    assert.equal(el.getAttribute('href'), '/daily');
    assert.equal(el.getAttribute('data-route'), '');
    assert.ok(el.classList.contains('home-streak') && el.classList.contains('is-keep'));
    assert.equal(el.dataset.kind, 'keep');
    assert.equal(el.dataset.cur, '4');
    assert.equal(el.textContent, "Today's Daily 5 keeps your 4-day streak");
    assert.equal(idCard.nextElementSibling, el, 'directly after the identity pill');
    assert.equal(el.hidden, false);
  } finally { teardown(); }
});

test('renderHome best: quiet <p class="small home-streak is-best">, no link; zh text', async () => {
  const env = setup({ lang: 'zh' });
  try {
    const { idCard } = await home(env, S({ cur: 1, best: 5, last_date: '2026-11-20' }));
    const el = env.doc.getElementById('home-streak');
    assert.equal(el.tagName, 'P');
    assert.equal(el.getAttribute('href'), null);
    assert.ok(el.classList.contains('small') && el.classList.contains('is-best'));
    assert.equal(el.dataset.best, '5');
    assert.equal(el.textContent, '每日 5 题连胜纪录：5 天');
    assert.equal(idCard.nextElementSibling, el);
  } finally { teardown(); }
});

test('renderHome: null streak, already played today or no app.playDate -> no #home-streak', async () => {
  for (const [opts, streak] of [
    [{}, null],
    [{}, S({ cur: 4, best: 6, last_date: TODAY })],
    [{ playDate: null }, S({ cur: 4, best: 6, last_date: '2026-11-30' })],
  ]) {
    const env = setup(opts);
    try {
      await home(env, streak);
      assert.equal(env.doc.querySelectorAll('#home-streak').length, 0, JSON.stringify(streak));
    } finally { teardown(); }
  }
});

test('placeHomeStreak repaint replaces, never duplicates; a detached pill removes the line', async () => {
  const env = setup();
  try {
    const { idCard } = await home(env, S({ cur: 2, best: 2, last_date: '2026-11-30' }));
    P.placeHomeStreak(env.app, idCard, S({ cur: 2, best: 7, last_date: '2026-11-01' }));
    P.placeHomeStreak(env.app, idCard, S({ cur: 2, best: 7, last_date: '2026-11-01' }));
    const all = env.doc.querySelectorAll('#home-streak');
    assert.equal(all.length, 1);
    assert.equal(all[0].dataset.kind, 'best');
    assert.equal(idCard.nextElementSibling, all[0]);
    P.placeHomeStreak(env.app, idCard, null);
    assert.equal(env.doc.querySelectorAll('#home-streak').length, 0, 'null clears the old line');
    P.placeHomeStreak(env.app, idCard, S({ cur: 2, best: 2, last_date: '2026-11-30' }));
    idCard.remove();
    assert.equal(P.placeHomeStreak(env.app, idCard, S({ cur: 2, best: 2, last_date: '2026-11-30' })), null);
    assert.equal(env.doc.querySelectorAll('#home-streak').length, 0);
  } finally { teardown(); }
});

test('renderHome before pride.css loads: the streak line inherits hidden and the css load shows it', async () => {
  const env = setup({ cssReady: false });
  try {
    const { idCard } = await home(env, S({ cur: 3, best: 3, last_date: '2026-11-30' }));
    const el = env.doc.getElementById('home-streak');
    assert.equal(idCard.hidden, true);
    assert.equal(el.hidden, true, 'no flash before css');
    const link = env.doc.getElementById('pride-css');
    for (const fn of link.listeners.load || []) fn();
    assert.equal(idCard.hidden, false);
    assert.equal(el.hidden, false);
  } finally { teardown(); }
});

// ---------- copy ----------
test('CP17 copy: 2 keys x 6 languages, placeholders, no em dash, no brand, fr colon spacing; fr camp CTA leads with Sur ce classement', () => {
  const KEYS = { 'pride.streak_keep_tpl': 'n', 'pride.streak_best_tpl': 'n', 'pride.set_cta_camp_tpl': 'a' };
  for (const l of LANGS) {
    for (const [k, want] of Object.entries(KEYS)) {
      const s = get(copy[l], k);
      assert.equal(typeof s, 'string', `${l} ${k}`);
      assert.equal(vars(s), want, `${l} ${k}`);
      assert.ok(!s.includes('—'), `${l} ${k} em dash`);
      assert.ok(!BRAND_RE.test(s), `${l} ${k} brand literal`);
      if (l === 'fr') assert.ok(!/[^ ]:/.test(s), `fr ${k} space before colon`);
    }
  }
  assert.equal(copy.en.pride.streak_keep_tpl, "Today's Daily 5 keeps your {n}-day streak");
  assert.equal(copy.en.pride.streak_best_tpl, 'Daily 5 streak record: {n} days', 'check_copy_lint bans the word best');
  assert.equal(copy.zh.pride.streak_keep_tpl, '今日每日挑战可续上 {n} 天连胜');
  assert.equal(copy.zh.pride.streak_best_tpl, '每日 5 题连胜纪录：{n} 天');
  assert.equal(copy.fr.pride.streak_best_tpl, 'Record de série au 5 du jour : {n} jours');
  assert.equal(copy.fr.pride.set_cta_camp_tpl, 'Sur ce classement : {a}. Choisis ton camp');
  globalThis.PP_COPY = { t: tr('fr') };
  try {
    assert.equal(P.ctaText({ home_city: 'venice' }), `Sur ce classement : ${copy.fr.pride.camps.venice}. Choisis ton camp`);
  } finally { delete globalThis.PP_COPY; }
  // no guilt / fake countdown words in the new en lines
  for (const k of ['streak_keep_tpl', 'streak_best_tpl']) assert.ok(!/(lose|hurry|only|left|don't|before it)/i.test(copy.en.pride[k]), k);
});

// ---------- budgets ----------
test('CP17 budgets: pride.css <= 8192 B with a 44 px keep pill; lazy files stay out of index.html; first screen <= 409600 B', () => {
  const css = read('css/pride.css');
  assert.ok(Buffer.byteLength(css) <= 8192, `pride.css ${Buffer.byteLength(css)} B`);
  const rule = css.split('\n').find((l) => l.startsWith('.home-streak.is-keep {'));
  assert.ok(rule && rule.includes('min-height: 44px'), rule);
  assert.ok(css.split('\n').find((l) => l.startsWith('.home-streak {')).includes('overflow-wrap: anywhere'));
  const idx = read('index.html');
  for (const lazy of ['/css/pride.css', '/js/pride.js']) assert.ok(!idx.includes(lazy), lazy);
  const assets = [...idx.matchAll(/(?:src|href)="(\/[^"?#]+\.(?:js|css))"/g)].map((m) => m[1]);
  const total = Buffer.byteLength(idx) + assets.reduce((s, a) => s + fs.statSync(path.join(ROOT, a.slice(1))).size, 0);
  assert.ok(total <= 409600, `first screen (index + js/css) ${total} B`);
  assert.ok(!assets.includes('/js/pride.js'));
});
