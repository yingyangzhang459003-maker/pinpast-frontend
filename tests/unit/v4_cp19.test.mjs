// V4 CP19: R8-4 /q playable routes first, R8-1 rematch card board link, R8-3b era route names in routeLabel,
// R8-3a route on line 2 of the duel share text, R8-2 inbox route line + data-beaten, R8-5a localized
// og.route_city_tpl in de/fr/it/es. 0 new copy keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';
import { makeDoc, El } from './_minidom.mjs';

const D = load('js/duel.js');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const get = (o, k) => k.split('.').reduce((n, p) => (n == null ? n : n[p]), o);
const fill = (s, v) => String(s).replace(/\{([a-z_]+)\}/g, (m, k) => (v && v[k] !== undefined ? String(v[k]) : m));
// Same plural rule as the copy loader for the inbox row (_one / _other).
const tr = (lang) => (k, v) => {
  let s = get(copy[lang], k);
  if (s === undefined && v && v.n !== undefined) s = get(copy[lang], `${k}_${Number(v.n) === 1 ? 'one' : 'other'}`);
  assert.equal(typeof s, 'string', `${lang} ${k} missing`);
  return fill(s, v);
};
const NAV = globalThis.navigator;
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const flatKeys = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flatKeys(v, `${pre}${k}.`) : [`${pre}${k}`]));

// The shared mini DOM has no insertBefore / nextSibling; renderResult uses both.
if (!El.prototype.insertBefore) {
  El.prototype.insertBefore = function insertBefore(n, ref) {
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    this._insert(i < 0 ? this.childNodes.length : i, [n]);
    return n;
  };
}
if (!Object.getOwnPropertyDescriptor(El.prototype, 'nextSibling')) {
  Object.defineProperty(El.prototype, 'nextSibling', {
    get() { const s = this.parentNode ? this.parentNode.childNodes : []; return s[s.indexOf(this) + 1] || null; },
  });
}

function setup(lang = 'en') {
  const doc = makeDoc();
  globalThis.document = doc;
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  globalThis.PP_COPY = { t: tr(lang) };
  const app = {
    h(tag, attrs, ...kids) {
      const el = doc.createElement(tag);
      for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v);
      el.append(...kids.flat());
      return el;
    },
    _id: (id) => doc.getElementById(id),
    toast() {},
    brand: {},
    isDev: () => true,
    playDate: () => '2026-12-03',
    pack: { id: 'italy' },
  };
  return { doc, app };
}
function teardown() {
  for (const k of ['document', 'localStorage', 'PP_COPY', 'PP_API']) delete globalThis[k];
}
const ids = (el) => el.children.map((x) => x.id || x.className);

// ---------- R8-4: /q order ----------
function questList(quests) {
  const src = read('js/app.js');
  const body = src.slice(src.indexOf('async viewQuestList()'), src.indexOf('    async viewQuest('));
  const { doc, app } = setup();
  const view = doc.createElement('div');
  view.setAttribute('id', 'view');
  doc.body.append(view);
  const root = { PP_API: { get: async () => ({ quests }) } };
  // eslint-disable-next-line no-new-func
  const obj = new Function('h', 't', 'root', `return ({ ${body} });`)(app.h, globalThis.PP_COPY.t, root);
  const self = Object.assign(obj, { _setMode() {}, _id: (id) => doc.getElementById(id), pack: { timer: { soft_sec: 30 } } });
  return self.viewQuestList().then(() => view.querySelectorAll('.quest-link').map((a) => a.getAttribute('href').slice(3)));
}
const Q = (slug, extra) => Object.assign({ slug, free: true, locked: false, meta: { title: slug } }, extra || {});

test('R8-4: playable routes first, locked routes after, server order kept inside each group', async () => {
  try {
    const got = await questList([
      Q('italy-renaissance-wars', { free: false, locked: true }),
      Q('italy-risorgimento', { free: false, locked: true }),
      Q('italy-warmup', { played_total: 4100 }),
      Q('city-rome'),
      Q('city-florence', { played_total: 3900 }),
      Q('city-venice'),
    ]);
    assert.deepEqual(got, ['italy-warmup', 'city-rome', 'city-florence', 'city-venice', 'italy-renaissance-wars', 'italy-risorgimento']);
  } finally { teardown(); }
});

test('R8-4: Pass holder (nothing locked) keeps the server order; played rows are not moved', async () => {
  try {
    const order = ['italy-renaissance-wars', 'italy-risorgimento', 'italy-warmup', 'city-rome', 'city-venice'];
    const got = await questList(order.map((s, i) => Q(s, { free: i > 1, locked: false, played_total: i % 2 ? 3000 : null })));
    assert.deepEqual(got, order);
    // locked missing / null / undefined all read as playable.
    const mixed = await questList([Q('a', { locked: undefined }), Q('b', { locked: true }), Q('c', { locked: null }), Q('d', { locked: 1 }), Q('e')]);
    assert.deepEqual(mixed, ['a', 'c', 'e', 'b', 'd']);
  } finally { teardown(); }
});

test('R8-4: source keeps meta < played < unlock and sorts a copy (res.quests untouched)', () => {
  const src = read('js/app.js');
  const body = src.slice(src.indexOf('async viewQuestList()'), src.indexOf('async viewQuest('));
  assert.match(body, /const quests = \[\.\.\.res\.quests\]\.sort\(\(a, b\) => Number\(Boolean\(a\.locked\)\) - Number\(Boolean\(b\.locked\)\)\);/);
  assert.match(body, /for \(const q of quests\)/);
  assert.ok(body.indexOf("'quest-meta'") < body.indexOf("'quest-played'"));
  assert.ok(body.indexOf("'quest-played'") < body.indexOf("'quest-unlock'"));
  assert.ok(!/played_total[^\n]*sort|sort[^\n]*played/.test(body), 'no played reorder');
});

// ---------- R8-1 + R8-3a: rematch card ----------
function rematch(q, res, lang = 'en') {
  const env = setup(lang);
  const result = env.app.h('section', { id: 'result' },
    env.app.h('div', { class: 'result-actions' }, env.app.h('button', { id: 'btn-buddy' }), env.app.h('button', { id: 'btn-calendar' }), env.app.h('button', { id: 'btn-map' })));
  env.doc.body.append(result);
  env.app._duelFrom = { code: q.code, from_total: 3900 };
  const card = D.renderResult(env.app, q, res);
  return { env, result, card };
}

test('R8-1: .duel-actions is [#duel-copy, #duel-board, #duel-next]; board links to /c/{code}; .result-actions untouched', () => {
  try {
    for (const lang of ['en', 'de', 'zh']) {
      const { result, card } = rematch({ kind: 'quest', slug: 'city-venice', code: 'ABCD2345' }, { total: 4200, kms: [], challenge_compare: null, challenge_code: 'WXYZ6789' }, lang);
      const actions = card.querySelector('.duel-actions');
      assert.deepEqual(ids(actions), ['duel-copy', 'duel-board', 'duel-next']);
      const board = card.querySelector('#duel-board');
      assert.equal(board.tagName, 'A');
      // The board of the run just finished, not the player's own new challenge code.
      assert.equal(board.getAttribute('href'), '/c/ABCD2345');
      assert.equal(board.getAttribute('data-route'), '');
      assert.equal(board.className, 'btn secondary');
      assert.equal(board.textContent, get(copy[lang], 'inbox.open_btn'));
      assert.equal(actions.parentNode, card);
      assert.equal(card.children[card.children.length - 1], actions, '.duel-actions stays the last child (pride CTA goes after it)');
      assert.deepEqual(ids(result.querySelector('.result-actions')), ['btn-buddy', 'btn-calendar', 'btn-map']);
      teardown();
    }
  } finally { teardown(); }
});

test('R8-1: duel.css 44 px rematch buttons, budget <= 8192 B, still lazy', () => {
  const css = read('css/duel.css');
  const rule = css.split('\n').find((l) => l.startsWith('.duel-rematch .duel-actions .btn {'));
  assert.ok(rule, 'rule exists');
  assert.ok(Number(/min-height: (\d+)px/.exec(rule)[1]) >= 44);
  assert.ok(rule.includes('flex: 1 1 auto'));
  assert.ok(Buffer.byteLength(css) <= 8192, `${Buffer.byteLength(css)} B`);
  assert.ok(!read('index.html').includes('duel.css'));
});

test('R8-3a: share text puts the route on line 2 only when given; head first, link last', () => {
  const t = tr('en');
  const base = { t, code: 'ABCD2345', base: 'https://x.test', youTotal: 4200, fromTotal: 3900, emoji: 'XX', outcome: 'win', max: 5000 };
  const plain = D.buildDuelShare(base).split('\n');
  const withRoute = D.buildDuelShare({ ...base, route: 'City Blitz: Venice · 5 stops' }).split('\n');
  assert.equal(withRoute.length, plain.length + 1);
  assert.equal(withRoute[0], plain[0]);
  assert.equal(withRoute[0], t('duel.share_win_tpl', { you: 4200, from: 3900 }));
  assert.equal(withRoute[1], 'City Blitz: Venice · 5 stops');
  assert.deepEqual(withRoute.slice(2), plain.slice(1));
  assert.equal(withRoute.at(-1), t('duel.share_link_tpl', { url: 'https://x.test/c/ABCD2345' }));
  for (const route of ['', '   ', null, undefined, 42]) assert.equal(D.buildDuelShare({ ...base, route }), D.buildDuelShare(base), String(route));
  // With rounds: head, route, emoji, rounds, link.
  const rounds = D.buildDuelShare({ ...base, route: 'R', youKms: [1, 2], fromKms: [2, 1] }).split('\n');
  assert.equal(rounds.length, 6);
  assert.equal(rounds[1], 'R');
  assert.equal(rounds[2], 'XX');
});

test('R8-3a: renderResult passes the real route name; #duel-copy text = routeLabel on line 2', async () => {
  try {
    const clip = [];
    Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (s) => { clip.push(s); } } }, configurable: true, writable: true });
    const { card } = rematch({ kind: 'quest', slug: 'italy-renaissance-wars', code: 'ABCD2345' }, { total: 4200, kms: [], challenge_compare: null, emoji: 'E' });
    await card.querySelector('#duel-copy').click();
    const lines = clip[0].split('\n');
    assert.equal(lines[0], tr('en')('duel.share_win_tpl', { you: 4200, from: 3900 }));
    assert.equal(lines[1], 'The Italian Wars (1494–1559) · 5 stops');
    assert.ok(lines.at(-1).endsWith('/c/ABCD2345?utm_source=share'));
    const src = read('js/duel.js');
    assert.match(src, /route: routeLabel\(q, t, q\.date \|\| null\)/);
  } finally { Object.defineProperty(globalThis, 'navigator', { value: NAV, configurable: true, writable: true }); teardown(); }
});

// ---------- R8-3b ----------
test('R8-3b: routeLabel names both era routes in 6 languages via og.page_era_* + route_kind_tpl', () => {
  for (const l of LANGS) {
    const t = tr(l);
    for (const [slug, key] of [['italy-renaissance-wars', 'og.page_era_wars'], ['italy-risorgimento', 'og.page_era_risorgimento']]) {
      const got = D.routeLabel({ kind: 'quest', slug }, t, null);
      assert.equal(got, t('challenge.route_kind_tpl', { kind: t(key), stops: t('blitz.rounds_badge') }), `${l} ${slug}`);
      assert.notEqual(got.indexOf(t(key)), -1);
      assert.ok(!got.includes(t('result.kind.quest')), `${l} ${slug}`);
      assert.ok(!/\{[a-z_]+\}/.test(got));
    }
  }
  assert.equal(D.routeLabel({ kind: 'quest', slug: 'italy-renaissance-wars' }, tr('en'), null), 'The Italian Wars (1494–1559) · 5 stops');
  // Only quests: a daily whose slug is odd still reads as Daily.
  assert.equal(D.routeLabel({ kind: 'daily', slug: 'italy-risorgimento' }, tr('en'), null), 'Daily 5');
  assert.ok(!read('js/duel.js').includes('PP_kindLabel'));
});

// ---------- R8-2 ----------
test('R8-2: inboxSummary keeps the 5-key rows without kind; adds kind/slug/date when kind is sent', () => {
  const s = D.inboxSummary({ challenges: [
    { code: 'AAAAAAAA', unseen: 2, wins: 1, losses: 0, ties: 0 },
    { code: 'BBBBBBBB', unseen: 1, wins: 0, losses: 1, ties: 0, kind: 'quest', slug: 'city-venice', date: null },
    { code: 'CCCCCCCC', unseen: 1, wins: 0, losses: 0, ties: 1, kind: 'daily', date: '2026-12-01' },
  ] });
  assert.deepEqual(s.rows[0], { code: 'AAAAAAAA', n: 2, wins: 1, losses: 0, ties: 0 });
  assert.deepEqual(s.rows[1], { code: 'BBBBBBBB', n: 1, wins: 0, losses: 1, ties: 0, kind: 'quest', slug: 'city-venice', date: null });
  assert.deepEqual(s.rows[2], { code: 'CCCCCCCC', n: 1, wins: 0, losses: 0, ties: 1, kind: 'daily', slug: null, date: '2026-12-01' });
});

function inbox(list, lang = 'en') {
  const env = setup(lang);
  const view = env.app.h('div', { id: 'view' }, env.app.h('section', { class: 'panel home' }));
  env.doc.body.append(view);
  return D.renderInbox(env.app, list);
}

test('R8-2: renderInbox adds .inbox-route before the unchanged {code} row; data-beaten only when losses > 0', () => {
  try {
    for (const lang of LANGS) {
      const t = tr(lang);
      const card = inbox({ challenges: [
        { code: 'BBBBBBBB', unseen: 2, wins: 0, losses: 1, ties: 0, kind: 'quest', slug: 'city-venice' },
        { code: 'AAAAAAAA', unseen: 1, wins: 1, losses: 0, ties: 0 },
      ] }, lang);
      const [beaten, plain] = card.querySelectorAll('.inbox-row');
      const route = beaten.querySelector('.inbox-route');
      assert.ok(route, lang);
      assert.equal(route.tagName, 'P');
      assert.ok(route.classList.contains('small'));
      assert.equal(route.textContent, D.routeLabel({ kind: 'quest', slug: 'city-venice' }, t, null));
      assert.equal(beaten.children[0], route, 'route line first');
      const rowText = beaten.children[1].textContent;
      assert.equal(rowText, t('inbox.row_tpl', { code: 'BBBBBBBB', n: 2, wins: 0, losses: 1 }));
      assert.ok(rowText.includes('BBBBBBBB'), `${lang}: {code} kept`);
      assert.ok(!/::|：：| : :/.test(route.textContent + rowText), lang);
      assert.equal(beaten.getAttribute('data-beaten'), '1');
      assert.equal(plain.getAttribute('data-beaten'), null);
      assert.equal(plain.querySelector('.inbox-route'), null, 'no kind -> no route line');
      assert.deepEqual(ids(beaten.querySelector('.inbox-actions')).length, 2);
      teardown();
    }
  } finally { teardown(); }
});

test('R8-2: duel.css route line >= 12px and a quiet left rule for data-beaten', () => {
  const css = read('css/duel.css');
  const route = css.split('\n').find((l) => l.startsWith('.home-inbox .inbox-route {'));
  assert.ok(Number(/font-size: (\d+)px/.exec(route)[1]) >= 12);
  assert.match(css, /\.inbox-row\[data-beaten="1"\] \{ border-left: 3px solid var\(--accent, #b5452f\); padding-left: 10px; \}/);
  assert.ok(!css.includes('content:') || !/data-beaten[^}]*content:/.test(css), 'no copy in CSS');
});

// ---------- R8-5a ----------
test('R8-5a: og.route_city_tpl localized in de/fr/it/es, {city} only, matches blitz.title, no em dash', () => {
  const want = { en: 'City Blitz: {city}', zh: '城市闪击：{city}', de: 'Stadt-Blitz: {city}', fr: 'Blitz urbain : {city}', it: 'Blitz in città: {city}', es: 'Blitz urbano: {city}' };
  for (const l of LANGS) {
    const s = get(copy[l], 'og.route_city_tpl');
    assert.equal(s, want[l], l);
    assert.deepEqual([...s.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]), ['city'], l);
    assert.ok(!s.includes('\u2014'), l);
    assert.ok(s.startsWith(get(copy[l], 'blitz.title')), `${l} same name as blitz.title`);
    if (l !== 'en') assert.ok(!s.includes('City Blitz'), l);
  }
  assert.match(get(copy.fr, 'og.route_city_tpl'), / : \{city\}$/);
});

test('R8-5a: 6 languages share the en key set (532 keys since pkg3); generated og_copy.ts carries the new values', () => {
  const en = flatKeys(copy.en).sort();
  assert.equal(en.length, 532); // pkg3: +3 result copy keys
  for (const l of LANGS) assert.deepEqual(flatKeys(copy[l]).sort(), en, l);
  const gen = path.join(ROOT, '..', 'worker', 'src', 'generated', 'og_copy.ts');
  if (fs.existsSync(gen)) {
    const src = fs.readFileSync(gen, 'utf8');
    for (const s of ['Stadt-Blitz: {city}', 'Blitz urbain : {city}', 'Blitz in città: {city}', 'Blitz urbano: {city}']) assert.ok(src.includes(s), s);
  }
});

test('CP19 budgets: first screen <= 409600 B; duel.css / duel.js stay out of index.html', () => {
  const idx = read('index.html');
  const assets = [...idx.matchAll(/(?:src|href)="(\/[^"?#]+\.(?:js|css))"/g)].map((m) => m[1]);
  const total = Buffer.byteLength(idx) + assets.reduce((s, a) => s + fs.statSync(path.join(ROOT, a.slice(1))).size, 0);
  assert.ok(total <= 409600, `first screen ${total} B`);
  for (const lazy of ['/css/duel.css', '/js/duel.js']) assert.ok(!idx.includes(lazy), lazy);
});
