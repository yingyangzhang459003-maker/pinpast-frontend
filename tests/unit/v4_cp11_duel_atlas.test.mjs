// V4 CP11: duel rounds in the chronicle (idx alignment, turning point), the duel.js outcome fallback on a re-viewed
// /c/ run (challenge_compare: null), the /italy event-card landmark photo (atlasPhoto), 6-language copy, budgets.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { load, json, ROOT } from './_load.mjs';

const C = load('js/chronicle.js');
const D = load('js/duel.js');
const R = load('js/reveal_fx.js');
const pack = json('packs/italy/pack.json');
const credits = json('packs/italy/landmark-credits.json');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const S = pack.score.S_km;
const MX = pack.score.max_pts;
const pts = (km) => Math.round(MX * Math.exp(-km / S));
const tEn = (k, v) => {
  const s = k.split('.').reduce((o, p) => (o ? o[p] : undefined), copy.en);
  return String(s).replace(/\{([a-z_]+)\}/g, (_, n) => (v && v[n] !== undefined ? String(v[n]) : `{${n}}`));
};

// ---------- tiny DOM (enough for app.h trees, prepend / before / insertBefore, .cls / #id / :scope > .cls) ----------
class El {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.attrs = {}; this.children = []; this.parentNode = null; this.dataset = {}; this.style = {}; this._text = ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  get id() { return this.attrs.id || ''; }
  get className() { return this.attrs.class || ''; }
  _adopt(n) { if (typeof n === 'string') { const t = new El('#text'); t._text = n; n = t; } if (n.parentNode) n.remove(); n.parentNode = this; return n; }
  append(...ns) { for (const n of ns) if (n !== null && n !== undefined) this.children.push(this._adopt(n)); }
  appendChild(n) { this.append(n); return n; }
  prepend(...ns) { const a = ns.filter((n) => n !== null && n !== undefined).map((n) => this._adopt(n)); this.children.unshift(...a); }
  insertBefore(n, ref) { const i = ref ? this.children.indexOf(ref) : -1; const x = this._adopt(n); if (i < 0) this.children.push(x); else this.children.splice(i, 0, x); return n; }
  before(n) { this.parentNode.insertBefore(n, this); }
  after(n) { const p = this.parentNode; p.insertBefore(n, p.children[p.children.indexOf(this) + 1] || null); }
  remove() { const p = this.parentNode; if (p) p.children.splice(p.children.indexOf(this), 1); this.parentNode = null; }
  replaceWith(n) { const p = this.parentNode; p.insertBefore(n, this); this.remove(); }
  get nextSibling() { const p = this.parentNode; return p ? p.children[p.children.indexOf(this) + 1] || null : null; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n.attrs.id === 'doc-root'; }
  set textContent(v) { this.children = []; this._text = String(v); }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  addEventListener() {}
  _all() { return this.children.flatMap((c) => [c, ...c._all()]); }
  _match(sel) {
    if (sel.startsWith('#')) return this.attrs.id === sel.slice(1);
    if (sel.startsWith('.')) return this.className.split(/\s+/).includes(sel.slice(1));
    return this.tagName === sel.toUpperCase();
  }
  querySelectorAll(sel) {
    const m = /^:scope > (.+)$/.exec(sel);
    return m ? this.children.filter((c) => c._match(m[1])) : this._all().filter((c) => c._match(sel));
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
function h(tag, attrs, ...kids) {
  const el = new El(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v);
  el.append(...kids.flat());
  return el;
}
function docRoot() { const r = new El('div'); r.setAttribute('id', 'doc-root'); return r; }
function mkApp(root, extra) {
  return Object.assign({
    h, pack: { id: 'italy', emoji: pack.emoji, score: pack.score },
    _id: (id) => root._all().find((e) => e.attrs.id === id) || null,
    extLink: (url, text, cls) => h('a', { href: url, class: cls, rel: 'noopener noreferrer', target: '_blank' }, text),
    _theaterCredits: () => Promise.resolve(credits),
  }, extra || {});
}
function sandboxFor(file, extra) {
  const sb = Object.assign({ PP_COPY: { t: tEn }, document: { getElementById: () => ({}), createElement: () => new El('link'), head: new El('head') } }, extra || {});
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(read(file), sb);
  return sb;
}

// ---------- duelRounds ----------
test('duelRounds: rows are indexed by the original round idx, points on the pack scale, exact deltas', () => {
  const kms = [10, 200, 0, 55.5, 30];
  const from = [40, 20, 0, 55.5, 300];
  const d = C.duelRounds(kms, from, S, MX);
  assert.equal(d.rounds.length, 5);
  d.rounds.forEach((r, i) => {
    assert.equal(r.idx, i);
    assert.equal(r.youKm, kms[i]);
    assert.equal(r.themKm, from[i]);
    assert.equal(r.youPts, pts(kms[i]));
    assert.equal(r.themPts, pts(from[i]));
    assert.equal(r.dPts, pts(kms[i]) - pts(from[i]));
  });
  assert.deepEqual(d.rounds.map((r) => r.res), ['win', 'lose', 'tie', 'tie', 'win']);
  assert.equal(d.rounds[0].dKm, 30);
  assert.equal(d.rounds[1].dKm, -180);
  // Defaults when the pack has no score block: S = 150, max = 1000.
  assert.equal(C.duelRounds([0], [150]).rounds[0].themPts, Math.round(1000 * Math.exp(-1)));
});

test('duelRounds: chronicle stops sorted by year still read their own round through stop.idx', () => {
  const items = [{ year: 1870 }, { year: 1471 }, { year: 1638 }, { year: 1321 }, { year: 1568 }];
  const reveals = items.map((it, i) => ({ item_id: `x${i}`, km: 1, card: { year: it.year, what: 'w' } }));
  const kms = [5, 400, 60, 2, 120];
  const from = [300, 10, 60, 90, 120];
  const stops = C.buildStops(items, reveals, kms);
  assert.deepEqual(stops.map((s) => s.idx), [3, 1, 4, 2, 0]);
  const d = C.duelRounds(kms, from, S, MX);
  for (const s of stops) {
    const r = d.rounds[s.idx];
    assert.equal(r.youKm, kms[s.idx]);
    assert.equal(r.themKm, from[s.idx]);
    assert.equal(r.youKm, s.km);
  }
  // The sorted position must NOT be used: position 0 is 1321 (idx 3), not round 0.
  assert.notEqual(d.rounds[0].youKm, stops[0].km);
});

test('duelRounds: missing / mismatched / non-finite challenger km -> null (no badges, no turn)', () => {
  assert.equal(C.duelRounds([1, 2, 3, 4, 5], undefined, S, MX), null);
  assert.equal(C.duelRounds([1, 2, 3, 4, 5], null, S, MX), null);
  assert.equal(C.duelRounds([1, 2, 3, 4, 5], [1, 2, 3, 4], S, MX), null);
  assert.equal(C.duelRounds([1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6], S, MX), null);
  assert.equal(C.duelRounds([1, 2, 3, 4, 5], [1, 2, null, 4, 5], S, MX), null);
  assert.equal(C.duelRounds([1, 2, 3, 4, 5], 'abc', S, MX), null);
  assert.equal(C.duelRounds([], [], S, MX), null);
  assert.equal(C.duelRounds(null, [1], S, MX), null);
});

test('duelRounds turn: win -> my largest lead, lose -> challenger largest lead; tie and < 10 pts -> none', () => {
  const win = C.duelRounds([10, 10, 10, 10, 10], [10, 80, 30, 10, 10], S, MX, 'win');
  assert.equal(win.turn.idx, 1);
  assert.ok(win.turn.dPts > 0);
  const lose = C.duelRounds([10, 90, 40, 10, 10], [10, 10, 10, 10, 10], S, MX, 'lose');
  assert.equal(lose.turn.idx, 1);
  assert.ok(lose.turn.dPts < 0);
  // Outcome derived from the summed points when the server outcome is absent.
  assert.equal(C.duelRounds([10, 90, 40, 10, 10], [10, 10, 10, 10, 10], S, MX).outcome, 'lose');
  // Lose overall, but my own biggest round lead is ignored: the turn is the challenger's.
  const mixed = C.duelRounds([0, 200, 10, 10, 10], [150, 0, 10, 10, 10], S, MX, 'lose');
  assert.equal(mixed.turn.idx, 1);
  // All equal.
  const eq = C.duelRounds([5, 6, 7, 8, 9], [5, 6, 7, 8, 9], S, MX);
  assert.equal(eq.outcome, 'tie');
  assert.equal(eq.turn, null);
  assert.ok(eq.rounds.every((r) => r.res === 'tie'));
  // Server says tie even with uneven rounds -> no turn.
  assert.equal(C.duelRounds([10, 80], [80, 10], S, MX, 'tie').turn, null);
  // Win by small margins only (every round < 10 pts) -> no turn line.
  const small = C.duelRounds([10, 10, 10], [11, 11, 11], S, MX, 'win');
  assert.ok(small.rounds.every((r) => r.dPts > 0 && r.dPts < C.TURN_MIN_PTS));
  assert.equal(small.turn, null);
  assert.equal(C.TURN_MIN_PTS, 10);
});

// ---------- chronicle render (duel rows + #chr-turn above the <details>) ----------
function chronicleRun(cmp, code) {
  const root = docRoot();
  const sb = sandboxFor('js/chronicle.js', { localStorage: { getItem: () => null, setItem() {} } });
  const result = h('section', { id: 'result' }, h('div', { class: 'result-actions' }), h('div', { class: 'result-actions secondary-row' }));
  root.append(result);
  const years = [1870, 1568, 1638, 1321, 1471];
  const q = {
    kind: 'quest', slug: 'city-rome', code,
    items: years.map((year) => ({ year })),
    reveals: years.map((year, i) => ({ item_id: `x${i}`, km: 1, answer: { lat: 41.9, lng: 12.5 }, card: { year, what: 'w', polity: `Polity ${i}` } })),
  };
  const res = { total: 4000, kms: [10, 10, 10, 10, 10], challenge_compare: cmp };
  const app = mkApp(root, { _theaterCredits: undefined });
  const details = sb.PP_CHRONICLE.render(app, q, res);
  return { root, result, details };
}

test('chronicle: duel rows carry data-duel, #chr-turn sits right above #result-chronicle (outside <details>)', () => {
  const cmp = { outcome: 'win', from_total: 3800, you_total: 4000, from_kms: [10, 90, 10, 10, 30] };
  const { result, details } = chronicleRun(cmp, 'ABCDEFGH');
  const rows = details.querySelectorAll('.chr-stop');
  assert.equal(rows.length, 5);
  assert.ok(rows.every((r) => ['win', 'lose', 'tie'].includes(r.getAttribute('data-duel'))));
  const byIdx = Object.fromEntries(rows.map((r) => [r.getAttribute('data-idx'), r.getAttribute('data-duel')]));
  assert.deepEqual(byIdx, { 0: 'tie', 1: 'win', 2: 'tie', 3: 'tie', 4: 'win' });
  assert.equal(details.querySelectorAll('.chr-duel').length, 5);
  const turn = result.querySelector('#chr-turn');
  assert.ok(turn);
  assert.equal(turn.nextSibling, details, '#chr-turn is the sibling right before the chronicle');
  assert.equal(details.querySelector('#chr-turn'), null);
  assert.equal(turn.getAttribute('data-idx'), '1');
  const d = pts(10) - pts(90);
  assert.equal(turn.textContent, tEn('chronicle.turn_win_tpl', { stop: '1568 · Polity 1', pts: d, km: '80.0' }));
});

test('chronicle: no from_kms, no code or no compare -> no duel badges, no #chr-turn', () => {
  for (const [cmp, code] of [[{ outcome: 'win', from_total: 1 }, 'ABCDEFGH'], [null, 'ABCDEFGH'], [{ outcome: 'win', from_total: 1, from_kms: [1, 1, 1, 1, 1] }, undefined]]) {
    const { result, details } = chronicleRun(cmp, code);
    assert.equal(details.querySelectorAll('.chr-stop').length, 5);
    assert.ok(details.querySelectorAll('.chr-stop').every((r) => r.getAttribute('data-duel') === null));
    assert.equal(result.querySelector('#chr-turn'), null);
  }
});

// ---------- duel.js outcome fallback ----------
test('duelOutcome: compare wins; null compare -> totals vs landing from_total; unknown -> tie', () => {
  assert.equal(D.duelOutcome({ outcome: 'lose' }, 5000, { from_total: 1 }), 'lose');
  assert.equal(D.duelOutcome(null, 4200, { from_total: 3900 }), 'win');
  assert.equal(D.duelOutcome(null, 3100, { from_total: 3900 }), 'lose');
  assert.equal(D.duelOutcome(null, 3900, { from_total: '3900' }), 'tie');
  assert.equal(D.duelOutcome(null, 3900, null), 'tie');
  assert.equal(D.duelOutcome(null, 3900, { from_total: null }), 'tie');
  assert.equal(D.duelOutcome(null, null, { from_total: 10 }), 'tie');
});

function rematch(res, duelFrom) {
  const root = docRoot();
  const sb = sandboxFor('js/duel.js');
  const result = h('section', { id: 'result' }, h('div', { class: 'result-actions' }));
  root.append(result);
  const app = mkApp(root, { _duelFrom: duelFrom, brand: {}, isDev: () => true, playDate: () => '2026-12-03', toast() {} });
  const q = { kind: 'quest', slug: 'city-rome', code: 'ABCDEFGH' };
  return sb.PP_DUEL.renderResult(app, q, res);
}

test('renderResult: re-viewed /c/ run (challenge_compare null) no longer shows a tie when totals differ', () => {
  const lose = rematch({ total: 3000, kms: [], challenge_compare: null }, { code: 'ABCDEFGH', from_total: 4100 });
  assert.equal(lose.getAttribute('data-outcome'), 'lose');
  assert.equal(lose.querySelector('#duel-taunt').textContent, tEn(D.pickTaunt('lose', 'ABCDEFGH')));
  const win = rematch({ total: 4500, kms: [], challenge_compare: null }, { code: 'ABCDEFGH', from_total: 4100 });
  assert.equal(win.getAttribute('data-outcome'), 'win');
  const tie = rematch({ total: 4100, kms: [], challenge_compare: null }, { code: 'ABCDEFGH', from_total: 4100 });
  assert.equal(tie.getAttribute('data-outcome'), 'tie');
  // Landing of another code: unknown challenger total -> tie (never a wrong win / lose).
  const other = rematch({ total: 4500, kms: [], challenge_compare: null }, { code: 'ZZZZZZZZ', from_total: 4100 });
  assert.equal(other.getAttribute('data-outcome'), 'tie');
  // A fresh finish keeps the server outcome.
  const fresh = rematch({ total: 4500, kms: [], challenge_compare: { outcome: 'lose', from_total: 4600, you_total: 4500 } }, { code: 'ABCDEFGH', from_total: 4100 });
  assert.equal(fresh.getAttribute('data-outcome'), 'lose');
});

// ---------- atlasPhoto ----------
function atlasCard(ev, creditsData) {
  const root = docRoot();
  const sb = sandboxFor('js/reveal_fx.js');
  const box = h('div', { id: 'atlas-card' });
  root.append(box);
  const card = h('article', { class: 'learn-card' }, h('h3', { class: 'card-label' }, 'What'));
  box.append(card);
  const app = mkApp(root, { _theaterCredits: () => Promise.resolve(creditsData === undefined ? credits : creditsData) });
  return sb.PP_REVEAL.atlasPhoto(app, card, ev).then((fig) => ({ fig, card }));
}

test('atlasPhoto: by card.landmark.qid -> figure first in the card, lazy img, Commons credit link kept', async () => {
  const qid = 'Q719794';
  assert.ok(credits.landmarks[qid], 'fixture landmark has credits');
  const { fig, card } = await atlasCard({ item_id: 'fx-013', card: { year: 1568, landmark: { qid, name: 'Church of the Gesù' } } });
  assert.ok(fig);
  assert.equal(card.children[0], fig);
  assert.equal(fig.getAttribute('data-lm'), qid);
  const img = fig.querySelector('.pp-lm-photo');
  assert.equal(img.getAttribute('src'), credits.landmarks[qid].local_path);
  assert.equal(img.getAttribute('loading'), 'lazy');
  assert.ok(fs.existsSync(path.join(ROOT, img.getAttribute('src').slice(1))));
  const cap = fig.querySelector('figcaption');
  assert.ok(cap.textContent.includes(credits.landmarks[qid].author));
  assert.ok(cap.textContent.includes(credits.landmarks[qid].license));
  const a = cap.querySelector('a');
  assert.equal(a.getAttribute('href'), credits.landmarks[qid].commons_page);
  assert.equal(a.getAttribute('rel'), 'noopener noreferrer');
  // No era banner on the atlas card (the card already carries the year).
  assert.equal(card.querySelector('.pp-era-banner'), null);
  // onerror removes the whole figure.
  img.onerror();
  assert.equal(card.querySelector('.pp-lm'), null);
});

test('atlasPhoto: item_id fallback, and no photo (no landmark / no credits / bad path) -> nothing inserted', async () => {
  const [itemId, q] = Object.entries(credits.items).find(([, x]) => credits.landmarks[x]);
  const via = await atlasCard({ item_id: itemId, card: { year: 1500, landmark: null } });
  assert.ok(via.fig);
  assert.equal(via.fig.getAttribute('data-lm'), q);
  const none = await atlasCard({ item_id: 'ita-00042', card: { year: 1494, landmark: null } });
  assert.equal(none.fig, null);
  assert.equal(none.card.querySelector('.pp-lm'), null);
  const noCredits = await atlasCard({ item_id: 'fx-013', card: { year: 1568, landmark: { qid: 'Q719794' } } }, null);
  assert.equal(noCredits.fig, null);
  const bad = await atlasCard({ item_id: 'z', card: { landmark: { qid: 'Q1' } } }, { landmarks: { Q1: { local_path: 'javascript:alert(1)' } }, items: {} });
  assert.equal(bad.fig, null);
  assert.equal(await (await atlasCard(null)).fig, null);
});

// ---------- wiring, copy, budgets ----------
test('wiring: _openAtlasEvent lazy-loads reveal_fx for the photo; index.html never names landmarks / credits / reveal_fx', () => {
  const app = read('js/app.js');
  const start = app.indexOf('_openAtlasEvent(id) {');
  const body = app.slice(start, app.indexOf('\n    }\n', start));
  assert.match(body, /this\._loadRevealFx\(\)\.then\(\(R\) => R\.atlasPhoto\(this, card, ev\)\)\.catch/);
  const html = read('index.html');
  for (const s of ['reveal_fx', 'landmark-credits', '/img/landmarks', 'chronicle']) assert.ok(!html.includes(s), s);
  assert.ok(!/cmp \? cmp\.outcome : 'tie'/.test(read('js/duel.js')));
});

test('copy: CP11 chronicle duel keys in all 6 languages, same placeholders, no long dash', () => {
  const keys = { turn_win_tpl: 'km,pts,stop', turn_lose_tpl: 'km,pts,stop', duel_win_tpl: 'km,pts', duel_lose_tpl: 'km,pts', duel_tie: '' };
  for (const l of LANGS) {
    for (const [k, v] of Object.entries(keys)) {
      const s = copy[l].chronicle[k];
      assert.ok(typeof s === 'string' && s.trim(), `${l} chronicle.${k}`);
      assert.equal(vars(s), v, `${l} chronicle.${k}`);
      assert.ok(!s.includes('—'), `${l} chronicle.${k} long dash`);
    }
  }
});

test('budgets: chronicle.css <= 8192 B with no text under 12px; first screen <= 409600 B', () => {
  const css = read('css/chronicle.css');
  assert.ok(Buffer.byteLength(css) <= 8192, `chronicle.css ${Buffer.byteLength(css)} B`);
  for (const m of css.matchAll(/font(?:-size)?\s*:[^;]*?(\d*\.?\d+)(px|rem)\b/g)) {
    const px = m[2] === 'rem' ? Number(m[1]) * 16 : Number(m[1]);
    assert.ok(px >= 12, `font ${m[0]}`);
  }
  const html = read('index.html');
  const refs = [...html.matchAll(/(?:src|href)="\/((?:js|css)\/[^"]+)"/g)].map((m) => m[1]);
  const first = Buffer.byteLength(html) + refs.reduce((s, r) => s + fs.statSync(path.join(ROOT, r)).size, 0);
  assert.ok(first <= 409600, `first screen ${first} B`);
});
