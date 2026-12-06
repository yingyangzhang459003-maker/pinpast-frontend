// V4 CP6 Pride: preset identity whitelist, figurine paths, lazy-load boundary, 3:4 poster with identity /
// figurine / duel ribbon (and still no QR), spoiler-free Ask-a-friend text, 6-language copy integrity.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { load, json, ROOT } from './_load.mjs';

const P = load('js/pride.js');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const get = (o, k) => k.split('.').reduce((n, p) => (n == null ? n : n[p]), o);
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');
const fill = (s, v) => String(s).replace(/\{([a-z_]+)\}/g, (_, k) => (v && v[k] !== undefined ? String(v[k]) : `{${k}}`));
const tEn = (k, v) => fill(get(copy.en, k), v);

function memStorage(init) {
  const m = new Map(Object.entries(init || {}));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m };
}

// ---------- whitelist ----------
test('figurines: exactly 01..06 mapped to the six shipped WebP files', () => {
  assert.deepEqual(Object.keys(P.FIGURINES), ['01', '02', '03', '04', '05', '06']);
  assert.equal(P.figurineSrc('02'), '/img/figurines/02_renaissance_artist.webp');
  for (const [id, src] of Object.entries(P.FIGURINES)) {
    assert.match(src, new RegExp(`^/img/figurines/${id}_[a-z_]+\\.webp$`));
    assert.ok(fs.existsSync(path.join(ROOT, src.slice(1))), src);
  }
  for (const bad of ['07', '2', 2, '../01', '01_venice_doge', null, undefined, '__proto__', 'constructor']) assert.equal(P.figurineSrc(bad), null, String(bad));
});

test('cleanProfile keeps enum ids only (alias 0..23, figurine 01..06, 5 camps)', () => {
  assert.deepEqual(P.cleanProfile({ alias_id: 23, figurine: '06', home_city: 'north', name: 'Mario', email: 'x@y' }), { alias_id: 23, figurine: '06', home_city: 'north' });
  assert.deepEqual(P.cleanProfile({ alias_id: 24, figurine: '00', home_city: 'milan' }), { alias_id: null, figurine: null, home_city: null });
  assert.deepEqual(P.cleanProfile({ alias_id: -1 }), { alias_id: null, figurine: null, home_city: null });
  assert.deepEqual(P.cleanProfile({ alias_id: 1.5 }).alias_id, null);
  assert.deepEqual(P.cleanProfile({ alias_id: '3' }).alias_id, null);
  assert.deepEqual(P.cleanProfile(null), { alias_id: null, figurine: null, home_city: null });
  assert.equal(P.hasProfile({}), false);
  assert.equal(P.hasProfile({ alias_id: 0 }), true);
  assert.deepEqual(P.CAMPS, ['rome', 'florence', 'venice', 'south', 'north']);
  assert.equal(P.aliasKey(0), 'pride.aliases.a0');
  assert.equal(P.aliasKey(24), null);
  assert.equal(P.campKey('venice'), 'pride.camps.venice');
  assert.equal(P.campKey('paris'), null);
});

test('readProfile / writeProfile round-trip through pp.profile and drop junk', () => {
  const st = memStorage();
  assert.deepEqual(P.readProfile(st), { alias_id: null, figurine: null, home_city: null });
  P.writeProfile(st, { alias_id: 4, figurine: '02', home_city: 'florence', bio: 'free text' });
  assert.deepEqual(JSON.parse(st.getItem('pp.profile')), { alias_id: 4, figurine: '02', home_city: 'florence' });
  assert.deepEqual(P.readProfile(st), { alias_id: 4, figurine: '02', home_city: 'florence' });
  assert.deepEqual(P.readProfile(memStorage({ 'pp.profile': '{bad' })), { alias_id: null, figurine: null, home_city: null });
  assert.deepEqual(P.readProfile(null), { alias_id: null, figurine: null, home_city: null });
});

test('stampRows: 6 stamps in fixed order, merged from server stamps and the local City Blitz record', () => {
  const rows = P.stampRows(['italy-warmup', 'italy-risorgimento'], { 'city-venice': 4210 });
  assert.deepEqual(rows.map((r) => r.slug), ['italy-warmup', 'city-rome', 'city-florence', 'city-venice', 'city-south', 'city-north']);
  assert.deepEqual(rows.map((r) => r.done), [true, false, false, true, false, false]);
  assert.deepEqual(rows.map((r) => r.key), ['warmup', 'rome', 'florence', 'venice', 'south', 'north']);
  assert.deepEqual(P.stampRows(null, null).map((r) => r.done), [false, false, false, false, false, false]);
  const pack = json('packs/italy/pack.json');
  for (const s of P.STAMPS) assert.ok(pack.quests.find((q) => q.slug === s && q.free), s);
});

// ---------- lazy boundary ----------
test('index.html never references pride.js, pride.css or figurines; app.js injects pride.js lazily', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /pride\.(js|css)/);
  assert.doesNotMatch(html, /img\/figurines/);
  const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert.match(app, /s\.src = '\/js\/pride\.js'/);
  assert.match(fs.readFileSync(path.join(ROOT, 'js/pride.js'), 'utf8'), /'\/css\/pride\.css'/);
  const sizes = fs.readFileSync(path.join(ROOT, 'scripts/check_sizes.mjs'), 'utf8');
  assert.match(sizes, /'js\/pride\.js', 'css\/pride\.css'/);
  assert.ok(fs.statSync(path.join(ROOT, 'css/pride.css')).size <= 8 * 1024);
});

// ---------- Ask a friend ----------
test('askText: year + clue + link only; no answer coordinates, landmark names or card text', () => {
  const bank = json('tests/fixtures/api/bank.json').items;
  for (const it of bank) {
    for (const lang of LANGS) {
      const tr = (k, v) => fill(get(copy[lang], k), v);
      const text = P.askText(tr, { brand: 'Brandname', year: it.year, clue: it.clue, url: 'https://example.test/q/city-rome' });
      assert.ok(text.includes(String(it.year)) && text.includes(it.clue.replace(/\s+/g, ' ').trim()), lang);
      assert.ok(!text.includes(String(it.lat)) && !text.includes(String(it.lng)), `${it.item_id} ${lang} leaks coords`);
      assert.doesNotMatch(text, /-?\d{1,2}\.\d{3,}/, 'no decimal coordinates');
      const card = it.card || {};
      for (const k of ['place', 'answer_name', 'name']) if (card[k] && String(card[k]).length > 3) assert.ok(!text.includes(card[k]), `${k} leaked`);
      if (it.landmark && it.landmark.name) assert.ok(!text.includes(it.landmark.name));
      assert.ok(!/\{[a-z_]+\}/.test(text), 'all placeholders filled');
    }
  }
});

test('askUrl: challenge link on /c/ runs, quest link on quests, daily otherwise', () => {
  const app = { baseUrl: () => 'https://example.test' };
  assert.equal(P.askUrl(app, { code: 'ABCDEFGH', kind: 'quest', slug: 'city-rome' }), 'https://example.test/c/ABCDEFGH');
  assert.equal(P.askUrl(app, { kind: 'quest', slug: 'city-rome' }), 'https://example.test/q/city-rome');
  assert.equal(P.askUrl(app, { kind: 'daily' }), 'https://example.test/daily');
});

test('askFriend: copies the spoiler-free text, toasts, and is a no-op after the guess is scored', async () => {
  const copied = [];
  const toasts = [];
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (s) => { copied.push(s); } } }, configurable: true });
  globalThis.PP_COPY = { t: tEn };
  try {
    const q = { kind: 'quest', slug: 'city-rome', idx: 0, answered: false, finished: false, items: [{ year: 1568, clue: 'A new mother church rises for a young order.' }] };
    const app = { challenge: q, brand: { name: 'Brandname' }, baseUrl: () => 'https://example.test', toast: (s) => toasts.push(s) };
    const text = await P.askFriend(app);
    assert.equal(copied[0], text);
    assert.match(text, /1568/);
    assert.match(text, /\/q\/city-rome\?utm_source=share$/);
    assert.deepEqual(toasts, [tEn('pride.ask_copied')]);
    q.answered = true;
    assert.equal(await P.askFriend(app), null);
    assert.equal(copied.length, 1);
  } finally {
    if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
    else delete globalThis.navigator;
    delete globalThis.PP_COPY;
  }
});

test('atlas_quiz: Ask a friend sits in the play row and is hidden on reveal', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/atlas_quiz.js'), 'utf8');
  assert.match(src, /id: 'btn-ask-friend'/);
  assert.match(src, /'play-actions' \}, confirm, clear, ask\)/);
  assert.match(src, /ask\.hidden = true/);
});

// ---------- duel ribbon ----------
test('duelRibbon: win / tie / "X pts short" from challenge_compare, null otherwise', () => {
  assert.deepEqual(P.duelRibbon(tEn, null), null);
  assert.deepEqual(P.duelRibbon(tEn, { outcome: 'win', from_total: 3000, you_total: 3500 }), { outcome: 'win', text: tEn('pride.vs_win') });
  assert.deepEqual(P.duelRibbon(tEn, { outcome: 'tie', from_total: 3000, you_total: 3000 }), { outcome: 'tie', text: tEn('pride.vs_tie') });
  assert.deepEqual(P.duelRibbon(tEn, { outcome: 'lose', from_total: 3120, you_total: 3000 }), { outcome: 'lose', text: tEn('pride.vs_lose_tpl', { pts: 120 }) });
});

// ---------- poster ----------
function fakeCanvas() {
  const calls = [];
  const ctx = new Proxy({ measureText: (s) => ({ width: String(s).length * 10 }), createLinearGradient: () => ({ addColorStop() {} }) }, {
    get(target, k) {
      if (k in target) return target[k];
      return (...a) => { calls.push([k, ...a]); };
    },
    set(target, k, v) { target[k] = v; return true; },
  });
  return { width: 0, height: 0, getContext: () => ctx, calls };
}

async function renderPoster({ profile, compare, imageOk }) {
  const st = memStorage(profile ? { 'pp.profile': JSON.stringify(profile) } : {});
  const sandbox = {
    console, Promise, setTimeout, clearTimeout, Math, JSON, Number, String, Array, Object, Map, Set, RegExp,
    localStorage: st,
    PP_COPY: { t: tEn },
    PP_SHARE: { reconcile: (e) => e },
    PP_PACK: { polities: async () => ({ fc: { features: [] } }) },
    PP_Projector: { fitBounds: () => ({ toScreen: () => [10, 10] }) },
    document: { createElement: () => fakeCanvas() },
    Image: class { set src(v) { this._src = v; setTimeout(() => { if (imageOk) { this.complete = true; this.naturalWidth = 300; this.naturalHeight = 300; this.onload(); } else this.onerror(); }, 1); } get src() { return this._src; } },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/pride.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/quiz_poster.js'), 'utf8'), sandbox);
  const ctrl = {
    brand: { name: 'Brandname', domain: 'example.test' },
    pack: { id: 'italy', name_key: 'pack.italy.name', emoji: [], bounds: [6, 36, 19, 47] },
    _loadPride: () => Promise.resolve(sandbox.PP_PRIDE),
    challenge: {
      date: '2026-12-01', finished: true, items: [], reveals: [{ answer: { lat: 41.9, lng: 12.5 } }],
      result: { run_id: 'quest:city-rome', challenge_code: 'ABCDEFGH', total: 4000, max: 5000, rank_index: 3, emoji: '🟩🟩🟨🟩🟩', kms: [], atlas_year: 1568, challenge_compare: compare || null },
    },
  };
  const canvas = fakeCanvas();
  await sandbox.PP_QuizPoster.render(ctrl, { canvas });
  return { info: JSON.parse(JSON.stringify(sandbox.PP_QuizPoster.lastRenderInfo)), canvas };
}

test('poster: 750×1000, footer-link kept, no QR layer, unchanged layers without a profile', async () => {
  const { info } = await renderPoster({});
  assert.equal(info.width, 750);
  assert.equal(info.height, 1000);
  assert.deepEqual(info.layers, ['parchment', 'header', 'map', 'rank', 'emoji', 'seal', 'footer-link']);
  assert.equal(info.identity, null);
  assert.equal(info.ribbon, null);
});

test('poster: identity line, figurine medal, camp seal and duel ribbon; still no QR', async () => {
  const { info, canvas } = await renderPoster({ profile: { alias_id: 2, figurine: '02', home_city: 'florence' }, compare: { outcome: 'lose', from_total: 4100, you_total: 4000 }, imageOk: true });
  assert.equal(info.width, 750);
  assert.equal(info.height, 1000);
  for (const l of ['identity', 'duel-ribbon', 'figurine', 'camp-seal', 'footer-link']) assert.ok(info.layers.includes(l), l);
  assert.ok(!info.layers.some((l) => /qr/i.test(l)));
  assert.deepEqual(info.identity, { alias: tEn('pride.aliases.a2'), camp: tEn('pride.camps.florence'), figurine: '02' });
  assert.equal(info.ribbon, 'lose');
  const texts = canvas.calls.filter((c) => c[0] === 'fillText').map((c) => c[1]);
  assert.ok(texts.includes(`${tEn('pride.aliases.a2')} · ${tEn('pride.camps.florence')}`));
  assert.ok(texts.includes(tEn('pride.vs_lose_tpl', { pts: 100 })));
  assert.ok(canvas.calls.some((c) => c[0] === 'drawImage'));
});

test('poster: a failing figurine image still renders (medal fallback, no throw)', async () => {
  const { info, canvas } = await renderPoster({ profile: { figurine: '05' }, imageOk: false });
  assert.ok(info.layers.includes('medal'));
  assert.ok(!info.layers.includes('figurine'));
  assert.ok(info.layers.includes('footer-link'));
  assert.ok(!canvas.calls.some((c) => c[0] === 'drawImage'));
});

// ---------- copy ----------
test('6 languages: 24 distinct aliases, 5 camps, 6 figurine names, identical keys and placeholders', () => {
  const keysOf = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keysOf(v, `${pre}${k}.`) : [`${pre}${k}`]));
  const enKeys = keysOf(copy.en.pride).sort();
  for (const lang of LANGS) {
    const pr = copy[lang].pride;
    assert.ok(pr, lang);
    assert.deepEqual(keysOf(pr).sort(), enKeys, lang);
    const aliases = Array.from({ length: 24 }, (_, i) => pr.aliases[`a${i}`]);
    assert.equal(new Set(aliases).size, 24, `${lang} aliases distinct`);
    assert.equal(Object.keys(pr.aliases).length, 24);
    assert.deepEqual(Object.keys(pr.camps), ['rome', 'florence', 'venice', 'south', 'north']);
    assert.deepEqual(Object.keys(pr.figurines), ['f01', 'f02', 'f03', 'f04', 'f05', 'f06']);
    for (const k of enKeys) {
      const v = get(pr, k);
      assert.equal(typeof v, 'string', `${lang} pride.${k}`);
      assert.ok(v.trim().length > 0);
      assert.equal(vars(v), vars(get(copy.en.pride, k)), `${lang} pride.${k} placeholders`);
      assert.ok(!v.includes('—'), `${lang} pride.${k} em dash`);
      assert.doesNotMatch(v, /seven deadly sins|sette peccati|七宗罪|todsünden|péchés capitaux|pecados capitales/i);
    }
  }
  assert.equal(vars(copy.en.pride.ask_text_tpl), 'brand,clue,url,year');
});
