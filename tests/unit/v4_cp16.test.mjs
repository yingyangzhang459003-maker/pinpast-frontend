// V4 CP16: polity bubble -> free City Blitz / warm-up route (R6-3) + 6/6 passport ceremony (R6-4).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const A = load('js/app.js');
const P = load('js/pride.js');
const pack = json('packs/italy/pack.json');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const get = (o, k) => k.split('.').reduce((n, p) => (n == null ? n : n[p]), o);
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');
const fill = (s, v) => String(s).replace(/\{([a-z_]+)\}/g, (_, k) => (v && v[k] !== undefined ? String(v[k]) : `{${k}}`));
const tr = (lang) => (k, v) => fill(get(copy[lang], k), v);

test('polity_blitz: 21 QIDs, every target is a free quest and a passport stamp', () => {
  const m = pack.polity_blitz;
  assert.equal(Object.keys(m).length, 21);
  const free = new Set(pack.quests.filter((q) => q.free).map((q) => q.slug));
  for (const [q, slug] of Object.entries(m)) {
    assert.match(q, /^Q\d+$/, q);
    assert.ok(free.has(slug), `${q} -> ${slug} not a free quest`);
    assert.ok(P.STAMPS.includes(slug), `${q} -> ${slug} not in STAMPS`);
    assert.equal(A.polityBlitzSlug(pack, q), slug, q);
  }
  assert.equal(m.Q4948, 'city-venice');
  assert.equal(m.Q170174, 'city-rome');
  assert.equal(m.Q173065, 'city-south');
  assert.equal(m.Q48779892, 'city-south', 'both Kingdom of Naples QIDs');
  assert.equal(m.Q1232887, 'city-north', 'County of Savoy (CP17), same as its successor Duchy Q426025');
});

test('polity_blitz: every mapped QID exists in the real topo epochs (data/italy/polities)', { skip: !fs.existsSync(path.join(ROOT, 'data/italy/polities/manifest.json')) && 'no polity data' }, () => {
  const dir = path.join(ROOT, 'data/italy/polities');
  const files = fs.readdirSync(dir).filter((f) => /^e\d+-\d+\.topo\.json$/.test(f));
  assert.ok(files.length >= 100, `epochs: ${files.length}`);
  const seen = new Set();
  for (const f of files) {
    const topo = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const g of topo.objects.polities.geometries) if (g.properties && g.properties.q) seen.add(g.properties.q);
  }
  const missing = Object.keys(pack.polity_blitz).filter((q) => !seen.has(q));
  assert.deepEqual(missing, []);
  for (const q of ['Q12548', 'Q12560']) if (seen.has(q)) assert.equal(A.polityBlitzSlug(pack, q), null, `${q} unmapped`);
});

test('polityBlitzSlug: unmapped, empty, paid or malformed targets give null', () => {
  assert.equal(A.polityBlitzSlug(pack, 'Q12548'), null, 'HRE unmapped');
  assert.equal(A.polityBlitzSlug(pack, ''), null);
  assert.equal(A.polityBlitzSlug(pack, undefined), null);
  assert.equal(A.polityBlitzSlug(null, 'Q4948'), null);
  assert.equal(A.polityBlitzSlug({ quests: pack.quests }, 'Q4948'), null, 'no map');
  const bad = { quests: pack.quests, polity_blitz: { Q1: 'italy-risorgimento', Q2: 'city-atlantis', Q3: '../x', Q4: 'city-rome' } };
  assert.equal(A.polityBlitzSlug(bad, 'Q1'), null, 'paid era route');
  assert.equal(A.polityBlitzSlug(bad, 'Q2'), null, 'unknown city');
  assert.equal(A.polityBlitzSlug(bad, 'Q3'), null);
  assert.equal(A.polityBlitzSlug(bad, 'Q4'), 'city-rome');
});

test('bubble wiring: <button id=bubble-blitz> gated on finished/no challenge and not tour; navigates /q/{slug}', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert.match(src, /\(!this\.challenge \|\| this\.challenge\.finished\) && this\.mode !== 'tour' \? polityBlitzSlug\(this\.pack, p\.q\)/);
  assert.match(src, /h\('button', \{\s*type: 'button', id: 'bubble-blitz', class: 'btn secondary bubble-blitz'/);
  assert.match(src, /onclick: \(\) => this\.navigate\(`\/q\/\$\{slug\}`\)/);
  assert.match(src, /t\('map\.bubble_blitz_tpl', \{ name: t\(slug === 'italy-warmup' \? 'nav\.warmup' : `blitz\.name\.\$\{slug\.slice\(5\)\}`\), stops: t\('blitz\.rounds_badge'\) \}\)/);
  const css = fs.readFileSync(path.join(ROOT, 'css/parchment.css'), 'utf8');
  assert.match(css, /\.bubble-blitz \{ min-height: var\(--tap\);/);
});

const KEYS = {
  'map.bubble_blitz_tpl': 'name,stops',
  'pride.passport_complete': '',
  'pride.passport_share_full_tpl': 'brand,done,n,url,who',
};

test('CP16 copy: 3 keys x6, placeholders match, no em dash, fr space before colon', () => {
  for (const l of LANGS) {
    for (const [k, want] of Object.entries(KEYS)) {
      const s = get(copy[l], k);
      assert.equal(typeof s, 'string', `${l} ${k}`);
      assert.ok(s.trim().length > 0, `${l} ${k}`);
      assert.equal(vars(s), want, `${l} ${k}`);
      assert.ok(!s.includes('—'), `${l} ${k} em dash`);
    }
    for (const slug of ['city-rome', 'city-florence', 'city-venice', 'city-south', 'city-north']) {
      const name = get(copy[l], `blitz.name.${slug.slice(5)}`);
      const out = tr(l)('map.bubble_blitz_tpl', { name, stops: get(copy[l], 'blitz.rounds_badge') });
      assert.ok(!out.includes('{'), `${l} ${slug} ${out}`);
    }
  }
  for (const k of Object.keys(KEYS)) assert.doesNotMatch(get(copy.fr, k), /[^\s]:/, `fr ${k}`);
  assert.equal(tr('en')('map.bubble_blitz_tpl', { name: 'Venice', stops: '5 stops' }), 'Play Venice · 5 stops');
  assert.equal(tr('zh')('map.bubble_blitz_tpl', { name: '威尼斯', stops: '5 题' }), '玩「威尼斯」· 5 题');
});

// Minimal DOM for fillPassport (same shape as v4_cp14).
function fakeEl(tag, attrs, kids) {
  const cls = new Set();
  const el = { tag, attrs: {}, children: [], textContent: '', onclick: null,
    classList: { toggle(c, on) { if (on) cls.add(c); else cls.delete(c); return on; }, contains: (c) => cls.has(c) },
    append(...xs) { for (const x of xs) if (x !== null && x !== undefined && x !== '') this.children.push(x); } };
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'onclick') el.onclick = v;
    else if (v !== null && v !== undefined) el.attrs[k] = v;
  }
  el.append(...kids.flat());
  return el;
}
const walk = (el, f, out = []) => { if (el && typeof el === 'object') { if (f(el)) out.push(el); (el.children || []).forEach((c) => walk(c, f, out)); } return out; };
const byId = (el, id) => walk(el, (x) => x.attrs && x.attrs.id === id)[0];
const rowsOf = (done) => P.STAMPS.map((slug, i) => ({ slug, key: slug === 'italy-warmup' ? 'warmup' : slug.slice(5), done: i < done }));

function render(card, done, lang = 'en') {
  globalThis.PP_COPY = { t: tr(lang) };
  const app = { h: (tag, attrs, ...kids) => fakeEl(tag, attrs, kids), baseUrl: () => 'https://example.test', _profile: { alias_id: 7 }, toast: () => {} };
  card.children = [];
  P.fillPassport(app, card, rowsOf(done));
  return card;
}

async function shareOf(card) {
  const S = load('js/share.js');
  const copied = [];
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (s) => { copied.push(s); } } }, configurable: true });
  const prevShare = globalThis.PP_SHARE;
  globalThis.PP_SHARE = S;
  try {
    await byId(card, 'passport-share').onclick();
  } finally {
    if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
    else delete globalThis.navigator;
    if (prevShare) globalThis.PP_SHARE = prevShare;
    else delete globalThis.PP_SHARE;
  }
  return copied[0];
}

test('fillPassport 5/6: no .is-complete, no #passport-complete, normal share copy', async () => {
  const card = render(fakeEl('section', { id: 'home-passport' }, []), 5);
  assert.equal(card.classList.contains('is-complete'), false);
  assert.equal(byId(card, 'passport-complete'), undefined);
  const alias = get(copy.en, 'pride.aliases.a7');
  assert.equal(await shareOf(card), `${alias} · {brand} city passport: 5/6 stamps. Start yours: https://example.test/`);
  delete globalThis.PP_COPY;
});

test('fillPassport 6/6: .is-complete, #passport-complete role=status before #passport-share, full share copy; refill to 5/6 removes it', async () => {
  const card = render(fakeEl('section', { id: 'home-passport' }, []), 6);
  assert.equal(card.classList.contains('is-complete'), true);
  const done = byId(card, 'passport-complete');
  assert.ok(done);
  assert.equal(done.tag, 'p');
  assert.equal(done.attrs.role, 'status');
  assert.equal(done.attrs.class, 'pp-pass-complete');
  assert.deepEqual(done.children, ['All 6 stamps collected. Tour complete.']);
  const order = card.children.map((c) => c.attrs.id || c.attrs.class);
  assert.ok(order.indexOf('passport-complete') === order.indexOf('passport-share') - 1, order.join(','));
  assert.ok(order.indexOf('pr-stamps') < order.indexOf('passport-complete'), order.join(','));
  const alias = get(copy.en, 'pride.aliases.a7');
  assert.equal(await shareOf(card), `${alias} · {brand} city passport complete (6/6 stamps)! Try yours: https://example.test/`);
  render(card, 5);
  assert.equal(card.classList.contains('is-complete'), false, 'refill clears');
  render(card, 6, 'zh');
  assert.deepEqual(byId(card, 'passport-complete').children, ['集齐全部 6 枚城市印章，壮游护照圆满。']);
  delete globalThis.PP_COPY;
});

test('passportShareText: full only when asked and done === n', () => {
  const url = 'https://example.test/';
  for (const l of LANGS) {
    const full = P.passportShareText(tr(l), { alias: '', done: 6, n: 6, url, full: true });
    assert.equal(full, fill(get(copy[l], 'pride.passport_share_full_tpl'), { who: '', done: 6, n: 6, url, brand: '{brand}' }), l);
    assert.equal(P.passportShareText(tr(l), { alias: '', done: 5, n: 6, url, full: true }),
      fill(get(copy[l], 'pride.passport_share_tpl'), { who: '', done: 5, n: 6, url, brand: '{brand}' }), `${l} 5/6`);
    assert.equal(P.passportShareText(tr(l), { alias: '', done: 6, n: 6, url }),
      fill(get(copy[l], 'pride.passport_share_tpl'), { who: '', done: 6, n: 6, url, brand: '{brand}' }), `${l} no flag`);
  }
});

test('budgets: pride.css <= 8192 B, ceremony rules present; lazy files stay out of index.html', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/pride.css'));
  assert.ok(css.length <= 8192, `pride.css ${css.length}`);
  assert.match(css.toString(), /\.home-passport\.is-complete \{/);
  assert.match(css.toString(), /\.pp-pass-complete \{[^}]*font: 600 14px/);
  const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const lazy of ['/css/pride.css', '/js/pride.js']) assert.ok(!idx.includes(lazy), lazy);
});
