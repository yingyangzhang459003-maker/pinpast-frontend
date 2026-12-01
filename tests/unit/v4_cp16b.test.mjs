// V4 CP16b: R6-1 set identity in place (#pride-set-cta on /c/ and on the rematch card, refreshAfterSave,
// _sparkSeq stale-GET guard) + R6-2 phase 1 honest streak line on home (dailyDoneCopy). 3 copy keys x 6.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const P = load('js/pride.js');
const TOUR = load('js/tour_guide.js');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const get = (o, k) => k.split('.').reduce((n, p) => (n == null ? n : n[p]), o);
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');
const fill = (s, v) => String(s).replace(/\{([a-z_]+)\}/g, (m, k) => (v && v[k] !== undefined ? String(v[k]) : m));
const tr = (lang) => (k, v) => fill(get(copy[lang], k) ?? k, v);
// Brand name assembled so check_brand_literal never sees the literal in this file.
const BRAND_RE = new RegExp(['pin', 'past'].join(''), 'i');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// ---------- a small DOM, enough for pride.js (no jsdom in devDependencies) ----------
class Text {
  constructor(s) { this.data = String(s); this.parentNode = null; this.nodeType = 3; }
  get textContent() { return this.data; }
}
class El {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase(); this.doc = doc; this.childNodes = []; this.parentNode = null;
    this.attrs = {}; this.listeners = {}; this.nodeType = 1; this.value = '';
    const self = this;
    this.classList = {
      add: (...c) => { const s = self._cls(); c.forEach((x) => s.add(x)); self.attrs.class = [...s].join(' '); },
      remove: (...c) => { const s = self._cls(); c.forEach((x) => s.delete(x)); self.attrs.class = [...s].join(' '); },
      toggle: (c, on) => { const want = on === undefined ? !self._cls().has(c) : Boolean(on); if (want) self.classList.add(c); else self.classList.remove(c); return want; },
      contains: (c) => self._cls().has(c),
    };
    this.dataset = new Proxy({}, {
      get: (_, k) => self.attrs[`data-${String(k).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`],
      set: (_, k, v) => { self.attrs[`data-${String(k).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`] = String(v); return true; },
    });
  }
  _cls() { return new Set(String(this.attrs.class || '').split(/\s+/).filter(Boolean)); }
  get id() { return this.attrs.id || ''; }
  set id(v) { this.attrs.id = String(v); }
  get className() { return this.attrs.class || ''; }
  get children() { return this.childNodes.filter((n) => n instanceof El); }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === this.doc.documentElement; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes.forEach((n) => { n.parentNode = null; }); this.childNodes = []; if (v) this.append(String(v)); }
  get hidden() { return 'hidden' in this.attrs; }
  set hidden(v) { if (v) this.attrs.hidden = ''; else delete this.attrs.hidden; }
  get nextElementSibling() { const s = this.parentNode ? this.parentNode.children : []; return s[s.indexOf(this) + 1] || null; }
  get previousElementSibling() { const s = this.parentNode ? this.parentNode.children : []; const i = s.indexOf(this); return i > 0 ? s[i - 1] : null; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  _adopt(x) { const n = x instanceof El || x instanceof Text ? x : new Text(x); if (n.parentNode) n.remove(); n.parentNode = this; return n; }
  _insert(i, xs) { const ns = xs.filter((x) => x !== null && x !== undefined && x !== '').map((x) => this._adopt(x)); this.childNodes.splice(i, 0, ...ns); }
  append(...xs) { this._insert(this.childNodes.length, xs); }
  appendChild(x) { this.append(x); return x; }
  prepend(...xs) { this._insert(0, xs); }
  after(...xs) { const p = this.parentNode; if (p) p._insert(p.childNodes.indexOf(this) + 1, xs); }
  remove() { const p = this.parentNode; if (p) { p.childNodes.splice(p.childNodes.indexOf(this), 1); this.parentNode = null; } }
  replaceWith(x) { this.after(x); this.remove(); }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  async click() { await Promise.all((this.listeners.click || []).map((fn) => fn({ target: this }))); }
  focus() {}
  _all() { const out = []; const walk = (n) => n.children.forEach((c) => { out.push(c); walk(c); }); walk(this); return out; }
  querySelectorAll(sel) { return this._all().filter((e) => matches(e, sel, this)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
function compound(e, s) {
  if (!e || !(e instanceof El)) return false;
  const nots = [];
  s = s.replace(/:not\(([^)]*)\)/g, (_, x) => { nots.push(x); return ''; });
  for (const m of s.matchAll(/\[([a-z-]+)(?:="([^"]*)")?\]/g)) { if (!(m[1] in e.attrs) || (m[2] !== undefined && e.attrs[m[1]] !== m[2])) return false; }
  s = s.replace(/\[[^\]]*\]/g, '');
  const tag = s.match(/^[a-z0-9]+/i);
  if (tag && e.tagName !== tag[0].toUpperCase()) return false;
  for (const m of s.matchAll(/#([\w-]+)/g)) if (e.id !== m[1]) return false;
  for (const m of s.matchAll(/\.([\w-]+)/g)) if (!e.classList.contains(m[1])) return false;
  return nots.every((x) => !compound(e, x));
}
function matches(e, sel, scope) {
  const parts = sel.trim().replace(/\s*>\s*/g, ' > ').split(/\s+/);
  const test = (el, i) => {
    if (!compound(el, parts[i])) return false;
    if (i === 0) return true;
    if (parts[i - 1] === '>') return el.parentNode !== scope && test(el.parentNode, i - 2);
    for (let p = el.parentNode; p && p !== scope; p = p.parentNode) if (test(p, i - 1)) return true;
    return false;
  };
  return test(e, parts.length - 1);
}
function makeDoc() {
  const doc = {};
  doc.documentElement = new El('html', doc);
  doc.head = new El('head', doc);
  doc.body = new El('body', doc);
  doc.documentElement.append(doc.head, doc.body);
  doc.createElement = (tag) => new El(tag, doc);
  doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);
  doc.querySelector = (s) => doc.documentElement.querySelector(s);
  doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s);
  return doc;
}

// ---------- harness ----------
function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

/** Install a fresh document, copy, storage and a PP_API whose GET /api/me/profile resolves on demand. */
function setup({ lang = 'en', local = null } = {}) {
  const doc = makeDoc();
  const store = new Map();
  if (local) store.set('pp.profile', JSON.stringify(local));
  globalThis.document = doc;
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  globalThis.PP_COPY = { t: tr(lang) };
  const gets = [];
  const puts = [];
  globalThis.PP_API = {
    get: (url) => { const d = deferred(); gets.push({ url, d }); return d.promise; },
    put: async (url, body) => { puts.push({ url, body }); return Object.assign({}, body, { stamps: [] }); },
  };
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
  return { doc, app, gets, puts, store };
}

function teardown() {
  for (const k of ['document', 'localStorage', 'PP_COPY', 'PP_API']) delete globalThis[k];
}

/** /c/{code} as app.js + duel.js render it: board rows (podium attrs), then #landing-actions after the board. */
function landing(env, c) {
  const { app, doc } = env;
  const h = app.h;
  const board = h('ul', { class: 'friend-board', id: 'friend-board' },
    c.friends.map((f, i) => h('li', { class: f.is_you ? 'is-you' : '', 'data-podium': String(i + 1), 'data-medal': 'm' }, `${f.total} pts ${f.emoji}`)));
  const section = h('section', { class: 'panel challenge-landing', 'data-code': c.code }, h('h1', {}, 'Title'), h('h2', {}, 'Friends'), board);
  const view = h('div', { id: 'view' }, section);
  doc.body.append(view);
  board.after(h('section', { class: 'landing-actions', id: 'landing-actions' }, h('div', { class: 'duel-actions' })));
  return { section, board };
}

/** The rematch card as duel.js renderResult builds it (outside .result-actions). */
function rematch(env) {
  const { app, doc } = env;
  const h = app.h;
  const result = h('section', { id: 'result' },
    h('div', { class: 'result-actions' }, h('button', { id: 'btn-buddy' }), h('button', { id: 'btn-calendar' }), h('button', { id: 'btn-map' })),
    h('section', { class: 'duel-rematch', id: 'duel-rematch' }, h('h2', {}, 'Rematch'), h('p', { id: 'duel-taunt' }, 'x'),
      h('div', { class: 'duel-actions' }, h('button', { id: 'duel-copy' }), h('a', { id: 'duel-next' }))));
  doc.body.append(result);
  return result;
}

async function pickAndSave(env, fig, camp) {
  const { doc } = env;
  await doc.getElementById('pride-set-cta').click();
  assert.ok(doc.getElementById('pride-modal'), 'picker opened');
  await doc.getElementById(`pride-fig-${fig}`).click();
  await doc.getElementById(`pride-camp-${camp}`).click();
  await doc.getElementById('pride-save').click();
  await tick();
}

const ids = (el) => el.children.map((x) => x.id || x.className);
const VENICE = { alias_id: 3, figurine: '01', home_city: 'venice' };
const boardC = (extra) => Object.assign({
  code: 'ABCD2345', you_played: true, from_profile: VENICE,
  friends: [{ total: 900, emoji: 'A', alias_id: 3, figurine: '01', home_city: 'venice' }, { total: 700, emoji: 'B', is_you: true, alias_id: null, figurine: null, home_city: null }],
}, extra || {});

// ---------- R6-1: /c/ board ----------
test('/c/: played visitor, no local + no server identity -> CTA with {a} at the end; save sets chip + spark in place', async () => {
  const env = setup();
  try {
    const c = boardC();
    const { section, board } = landing(env, c);
    P.decorateBoard(env.app, c);
    assert.equal(env.app._prideBoardCtx, c);
    assert.equal(env.gets.length, 1, 'one GET /api/me/profile');
    assert.equal(env.gets[0].url, '/api/me/profile');
    assert.equal(env.doc.getElementById('pride-set-cta'), null, 'no CTA before the server answers');
    env.gets[0].d.resolve({ alias_id: null, figurine: null, home_city: null, stamps: [] });
    await tick();
    const cta = env.doc.getElementById('pride-set-cta');
    assert.ok(cta, 'CTA shown');
    assert.equal(cta.textContent, 'Team Venice is on this board. Pick your camp');
    assert.equal(cta.getAttribute('type'), 'button');
    assert.equal(cta.className, 'btn link pride-set-cta');
    assert.equal(section.children.at(-1), cta, 'CTA is the last child of the section');
    // Before the save the stand-in spark (top friend, Venice) already sits between board and actions.
    assert.deepEqual(ids(section).slice(-4), ['friend-board', 'camp-spark', 'landing-actions', 'pride-set-cta']);
    assert.equal(env.doc.getElementById('camp-spark').getAttribute('data-kind'), 'same');
    const you = board.querySelector('li.is-you');
    const before = you.textContent;

    await pickAndSave(env, '02', 'florence');
    assert.deepEqual(env.puts[0].body, { alias_id: env.puts[0].body.alias_id, figurine: '02', home_city: 'florence' });
    assert.equal(env.doc.getElementById('pride-modal'), null, 'picker closed');
    assert.equal(env.doc.getElementById('pride-set-cta'), null, 'CTA removed');
    const chip = you.querySelector('.pp-id');
    assert.ok(chip, 'own row chip');
    assert.equal(you.children[0], chip, 'chip prepended');
    assert.equal(chip.getAttribute('data-figurine'), '02');
    assert.ok(you.textContent.endsWith(before), 'row text kept');
    assert.equal(you.getAttribute('data-podium'), '2');
    assert.equal(you.getAttribute('data-medal'), 'm');
    const spark = env.doc.getElementById('camp-spark');
    assert.equal(spark.getAttribute('data-kind'), 'rival');
    assert.equal(spark.getAttribute('data-a'), 'florence');
    assert.equal(spark.getAttribute('data-b'), 'venice');
    assert.equal(spark.previousElementSibling.id, 'friend-board');
    assert.equal(spark.nextElementSibling.id, 'landing-actions');
    assert.equal(JSON.parse(env.store.get('pp.profile')).home_city, 'florence', 'local copy written');
    assert.ok(env.app._sparkSeq >= 2, 'seq bumped by the GET and by the save');
  } finally { teardown(); }
});

test('/c/: CTA variants and when it never shows', async () => {
  // Challenger without a camp -> plain CTA.
  let env = setup();
  try {
    const c = boardC({ from_profile: { alias_id: 1, figurine: null, home_city: null } });
    landing(env, c);
    P.decorateBoard(env.app, c);
    env.gets[0].d.resolve({ alias_id: null, figurine: null, home_city: null });
    await tick();
    assert.equal(env.doc.getElementById('pride-set-cta').textContent, 'Pick a figurine & city camp');
  } finally { teardown(); }
  // Not played yet: no GET, no CTA.
  env = setup();
  try {
    const c = boardC({ you_played: false, friends: [] });
    landing(env, c);
    P.decorateBoard(env.app, c);
    assert.equal(env.gets.length, 0);
    assert.equal(env.doc.getElementById('pride-set-cta'), null);
  } finally { teardown(); }
  // Local identity (even without a camp): no GET, no CTA.
  env = setup({ local: { alias_id: 5, figurine: null, home_city: null } });
  try {
    const c = boardC();
    landing(env, c);
    P.decorateBoard(env.app, c);
    assert.equal(env.gets.length, 0);
    assert.equal(env.doc.getElementById('pride-set-cta'), null);
  } finally { teardown(); }
});

test('/c/: server already has an identity (other device) -> set in place, written locally, no CTA', async () => {
  const env = setup();
  try {
    const c = boardC();
    const { board } = landing(env, c);
    P.decorateBoard(env.app, c);
    env.gets[0].d.resolve({ alias_id: 9, figurine: '04', home_city: 'venice', stamps: ['city-rome'] });
    await tick();
    assert.equal(env.doc.getElementById('pride-set-cta'), null);
    assert.equal(env.app._profile.home_city, 'venice');
    assert.equal(JSON.parse(env.store.get('pp.profile')).figurine, '04');
    assert.equal(board.querySelector('li.is-you .pp-id').getAttribute('data-figurine'), '04');
    const spark = env.doc.getElementById('camp-spark');
    assert.equal(spark.getAttribute('data-kind'), 'same');
    assert.equal(spark.nextElementSibling.id, 'landing-actions');
  } finally { teardown(); }
});

test('/c/: a stale GET resolving after the save never repaints over the new identity', async () => {
  const env = setup();
  try {
    const c = boardC();
    landing(env, c);
    P.decorateBoard(env.app, c);
    env.gets[0].d.resolve({ alias_id: null, figurine: null, home_city: null });
    await tick();
    // A second, slower GET is in flight (e.g. decorateBoard ran again) when the user saves.
    env.app._profile = null;
    const sec = env.doc.querySelector('.challenge-landing');
    env.doc.getElementById('pride-set-cta').remove();
    P.decorateBoard(env.app, c);
    assert.equal(env.gets.length, 2);
    const cta = env.app.h('button', { id: 'pride-set-cta', onclick: () => P.openPicker(env.app) });
    sec.append(cta);
    await pickAndSave(env, '03', 'florence');
    env.gets[1].d.resolve({ alias_id: null, figurine: null, home_city: null });
    await tick();
    assert.equal(env.doc.getElementById('pride-set-cta'), null, 'stale empty answer adds no CTA');
    assert.equal(env.doc.getElementById('camp-spark').getAttribute('data-a'), 'florence');
    assert.equal(env.doc.querySelector('li.is-you .pp-id').getAttribute('data-figurine'), '03');
  } finally { teardown(); }
});

// ---------- R6-1: rematch card ----------
test('rematch: both sides without identity -> plain CTA after .duel-actions; save builds #duel-vs in place', async () => {
  const env = setup();
  try {
    const result = rematch(env);
    env.app._duelFromProfile = null;
    assert.equal(P.decorateRematch(env.app), null, 'nothing to show yet');
    assert.equal(env.gets.length, 1);
    env.gets[0].d.resolve({ alias_id: null, figurine: null, home_city: null });
    await tick();
    const card = env.doc.getElementById('duel-rematch');
    const cta = env.doc.getElementById('pride-set-cta');
    assert.equal(cta.textContent, 'Pick a figurine & city camp');
    assert.equal(cta.parentNode, card);
    assert.equal(cta.previousElementSibling.className, 'duel-actions');
    assert.deepEqual(ids(result.querySelector('.result-actions')), ['btn-buddy', 'btn-calendar', 'btn-map']);
    await pickAndSave(env, '05', 'rome');
    assert.equal(env.doc.getElementById('pride-set-cta'), null);
    const vs = card.querySelector('#duel-vs');
    assert.ok(vs);
    assert.equal(vs.previousElementSibling.tagName, 'H2');
    assert.equal(vs.querySelector('.pp-vs-side.is-you .pp-id').getAttribute('data-figurine'), '05');
    assert.equal(env.doc.getElementById('camp-spark'), null, 'no camp on the other side');
    assert.equal(card.querySelectorAll('#duel-vs').length, 1);
    assert.deepEqual(ids(result.querySelector('.result-actions')), ['btn-buddy', 'btn-calendar', 'btn-map']);
  } finally { teardown(); }
});

test('rematch: opponent has a camp, I have none -> camp CTA (zh); save rebuilds #duel-vs + #camp-spark once', async () => {
  const env = setup({ lang: 'zh' });
  try {
    rematch(env);
    env.app._duelFromProfile = VENICE;
    const row = P.decorateRematch(env.app);
    assert.ok(row, 'their chip shows at once');
    env.gets[0].d.resolve({ alias_id: null, figurine: null, home_city: null });
    await tick();
    assert.equal(env.doc.getElementById('pride-set-cta').textContent, '榜上已有威尼斯阵营，选你的阵营加入');
    await pickAndSave(env, '06', 'florence');
    const card = env.doc.getElementById('duel-rematch');
    assert.equal(card.querySelectorAll('#duel-vs').length, 1);
    assert.equal(card.querySelectorAll('.pp-vs-side').length, 2);
    const spark = env.doc.getElementById('camp-spark');
    assert.equal(spark.getAttribute('data-kind'), 'rival');
    assert.equal(spark.previousElementSibling.id, 'duel-vs');
    assert.equal(env.doc.getElementById('pride-set-cta'), null);
  } finally { teardown(); }
});

test('rematch: server profile from another device -> set in place, no CTA; local identity -> no CTA', async () => {
  let env = setup();
  try {
    rematch(env);
    env.app._duelFromProfile = VENICE;
    P.decorateRematch(env.app);
    env.gets[0].d.resolve({ alias_id: 2, figurine: '02', home_city: 'rome' });
    await tick();
    assert.equal(env.doc.getElementById('pride-set-cta'), null);
    assert.equal(env.doc.getElementById('camp-spark').getAttribute('data-a'), 'rome');
    assert.equal(env.doc.querySelectorAll('#duel-vs').length, 1);
  } finally { teardown(); }
  env = setup({ local: { alias_id: 4, figurine: null, home_city: null } });
  try {
    rematch(env);
    env.app._duelFromProfile = null;
    P.decorateRematch(env.app);
    assert.equal(env.gets.length, 0, 'no camp check needed');
    await tick();
    assert.equal(env.doc.getElementById('pride-set-cta'), null);
    assert.ok(env.doc.getElementById('duel-vs'));
  } finally { teardown(); }
});

test('rematch: a stale GET resolving after the save never repaints the old state', async () => {
  const env = setup();
  try {
    rematch(env);
    env.app._duelFromProfile = VENICE;
    P.decorateRematch(env.app);
    // The user saves from the home pill (or any other entry) while the rematch GET is still pending.
    env.app._profile = null;
    const card = env.doc.getElementById('duel-rematch');
    card.append(env.app.h('button', { id: 'pride-set-cta', onclick: () => P.openPicker(env.app) }));
    await pickAndSave(env, '01', 'south');
    env.gets[0].d.resolve({ alias_id: null, figurine: null, home_city: null });
    await tick();
    assert.equal(env.doc.getElementById('pride-set-cta'), null, 'stale empty answer adds no CTA');
    const spark = env.doc.getElementById('camp-spark');
    assert.equal(spark.getAttribute('data-a'), 'south');
    assert.equal(spark.getAttribute('data-b'), 'venice');
    assert.equal(env.doc.querySelectorAll('#duel-vs').length, 1);
  } finally { teardown(); }
});

// ---------- R6-2 phase 1 ----------
test('dailyDoneCopy: streak suffix only for a whole streak >= 1', () => {
  const en = tr('en');
  assert.equal(TOUR.dailyDoneCopy(en, { total: 812, streak: { cur: 3, best: 5 } }), "Today's score: 812 · 3-day streak");
  assert.equal(TOUR.dailyDoneCopy(en, { total: 812, streak: { cur: 1 } }), "Today's score: 812 · 1-day streak");
  for (const played of [{ total: 812, streak: { cur: 0 } }, { total: 812 }, { total: 812, streak: null }, { total: 812, streak: { cur: '3' } }, { total: 812, streak: { cur: 2.5 } }, { total: 812, streak: { cur: -1 } }]) {
    assert.equal(TOUR.dailyDoneCopy(en, played), "Today's score: 812", JSON.stringify(played));
  }
  assert.equal(TOUR.dailyDoneCopy(tr('zh'), { total: 640, streak: { cur: 4 } }), '今日得分：640 · 连续 4 天');
  assert.equal(TOUR.dailyDoneCopy(tr('fr'), { total: 640, streak: { cur: 4 } }), 'Score du jour : 640 · Série de 4 jours');
  const js = read('js/tour_guide.js');
  assert.ok(js.includes('const txt = dailyDoneCopy(t, run.played);'), 'viewHome uses the helper');
  assert.ok(!js.includes("t('home.daily_done_tpl', { score: run.played.total })"), 'old inline copy gone');
});

// ---------- copy, budgets, wiring ----------
test('CP16b copy: 3 keys x 6 languages, placeholders, no em dash, no brand, fr colon spacing', () => {
  const KEYS = { 'pride.set_cta': '', 'pride.set_cta_camp_tpl': 'a', 'home.daily_done_streak_tpl': 'n,score' };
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
  assert.equal(copy.en.pride.set_cta, 'Pick a figurine & city camp');
  assert.equal(copy.en.pride.set_cta_camp_tpl, '{a} is on this board. Pick your camp');
  assert.equal(copy.zh.pride.set_cta, '选一枚公仔和城市阵营');
  assert.equal(copy.en.home.daily_done_streak_tpl, "Today's score: {score} · {n}-day streak");
  // The streak line extends the existing done line in every language.
  for (const l of LANGS) assert.ok(copy[l].home.daily_done_streak_tpl.startsWith(copy[l].home.daily_done_tpl), l);
});

test('CP16b budgets and wiring: pride.css <= 8192 B with a 44 px CTA; lazy files stay out of index.html; first screen <= 409600 B', () => {
  const css = read('css/pride.css');
  assert.ok(Buffer.byteLength(css) <= 8192, `pride.css ${Buffer.byteLength(css)} B`);
  const rule = css.split('\n').find((l) => l.startsWith('.pride-set-cta {'));
  assert.ok(rule && rule.includes('min-height: 44px') && rule.includes('overflow-wrap: anywhere'), rule);
  const idx = read('index.html');
  for (const lazy of ['/css/pride.css', '/js/pride.js']) assert.ok(!idx.includes(lazy), lazy);
  const assets = [...idx.matchAll(/(?:src|href)="(\/[^"?#]+\.(?:js|css))"/g)].map((m) => m[1]);
  const total = Buffer.byteLength(idx) + assets.reduce((s, a) => s + fs.statSync(path.join(ROOT, a.slice(1))).size, 0);
  assert.ok(total <= 409600, `first screen (index + js/css) ${total} B`);
  const js = read('js/pride.js');
  assert.ok(js.includes('placeSpark(app, campSpark(me, c.from_profile, friends), board)'), 'CP15b board spark rule kept');
  const code = js.slice(js.indexOf('function decorateRematch'), js.indexOf('// ---------- poster')).split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  assert.ok(!/result-actions/.test(code), 'rematch code never touches .result-actions');
});
