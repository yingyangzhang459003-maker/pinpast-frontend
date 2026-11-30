// V4 CP8: 5-stop chronicle (year order, landmark photo or year badge, text-only rendering, map jump), stamp banner
// state, lazy-asset contract (not in index.html, LAZY list, css <= 8 KB), result hook order and 6-language copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { load, json, ROOT } from './_load.mjs';

const C = load('js/chronicle.js');
const P = load('js/palette.js');
const pack = json('packs/italy/pack.json');
const credits = json('packs/italy/landmark-credits.json');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');

const rv = (id, year, extra) => Object.assign({
  item_id: id, km: 10, answer: { lat: 41.9, lng: 12.5 },
  card: Object.assign({ year, what: `what ${id}`, polity: null, polity_feature: null, map_link: `/italy?y=${year}&lat=41.9&lng=12.5&z=4` }, extra || {}),
}, {});

test('buildStops: sorted by year ascending, ties keep play order, kms from /api/finish win', () => {
  const items = [{ year: 1870 }, { year: 1471 }, { year: 1638 }, { year: 1471 }, { year: 1200 }];
  const reveals = [rv('a', 1870), rv('b', 1471), rv('c', 1638), rv('d', 1471), rv('e', 1200)];
  const s = C.buildStops(items, reveals, [5, 4, 3, 2, 1]);
  assert.deepEqual(s.map((x) => x.year), [1200, 1471, 1471, 1638, 1870]);
  assert.deepEqual(s.map((x) => x.idx), [4, 1, 3, 2, 0]);
  assert.deepEqual(s.map((x) => x.km), [1, 4, 2, 3, 5]);
  assert.deepEqual(C.yearSpan(s), { from: 1200, to: 1870 });
  // Missing finish kms fall back to the reveal km; unrevealed rounds are skipped.
  const s2 = C.buildStops(items, [rv('a', 1870), null, rv('c', 1638)], null);
  assert.deepEqual(s2.map((x) => [x.year, x.km]), [[1638, 10], [1870, 10]]);
  assert.deepEqual(C.buildStops([], [], []), []);
  assert.equal(C.yearSpan([]), null);
  assert.deepEqual(C.buildStops(null, undefined, undefined), []);
});

test('stopName: polity first, then landmark name, else empty (never invented)', () => {
  assert.equal(C.stopName({ reveal: rv('a', 1500, { polity: 'Papal States', landmark: { name: 'Porta Pia', qid: 'Q1338582' } }) }), 'Papal States');
  assert.equal(C.stopName({ reveal: rv('a', 1500, { landmark: { name: 'Porta Pia', qid: 'Q1338582' } }) }), 'Porta Pia');
  assert.equal(C.stopName({ reveal: rv('a', 1500) }), '');
  assert.equal(C.stopName({ reveal: rv('a', 1500, { polity: '   ' }) }), '');
});

test('badgeFor: V3 landmark with a self-hosted photo -> 56px WebP; V1 ita-* without photo -> year badge', () => {
  const lmQid = Object.keys(credits.landmarks).find((q) => /^\/img\/landmarks\/Q\d+\.webp$/.test(credits.landmarks[q].local_path || ''));
  const withPhoto = { year: 1870, reveal: rv('fx-016', 1870, { landmark: { qid: lmQid, name: 'Somewhere' } }) };
  const b = C.badgeFor(credits, withPhoto);
  assert.equal(b.kind, 'photo');
  assert.match(b.src, /^\/img\/landmarks\/Q\d+\.webp$/);
  assert.ok(fs.existsSync(path.join(ROOT, b.src.slice(1))), b.src);
  // Lookup via the item id too (reveal without card.landmark).
  const [itemId] = Object.entries(credits.items).find(([, q]) => credits.landmarks[q] && C.photoSrc(Object.assign({ qid: q }, credits.landmarks[q])));
  assert.equal(C.badgeFor(credits, { year: 1500, reveal: rv(itemId, 1500) }).kind, 'photo');
  const v1 = { year: 1494, reveal: rv('ita-00042', 1494) };
  assert.deepEqual(C.badgeFor(credits, v1), { kind: 'year', year: 1494 });
  assert.deepEqual(C.badgeFor(null, v1), { kind: 'year', year: 1494 });
  // Unsafe local_path values never become an <img src>.
  assert.equal(C.photoSrc({ local_path: 'javascript:alert(1)' }), null);
  assert.equal(C.photoSrc({ local_path: '/img/landmarks/../x.webp' }), null);
});

test('chipColor: PP_PALETTE mineral colour from the atlas polity, stable fallback from the card', () => {
  const venice = C.chipColor(P, { q: 'Q4948', n: 'Venice' }, {});
  assert.equal(venice, '#c8745d');
  const fb = C.chipColor(P, null, { polity_feature: 'Republic of Lucca' });
  assert.ok([...P.FALLBACK].includes(fb));
  assert.equal(C.chipColor(P, null, { polity_feature: 'Republic of Lucca' }), fb);
  assert.match(C.chipColor(null, null, {}), /^#[0-9a-f]{6}$/);
  const inPoly = (pt, g) => g.hit;
  const props = C.polityProps({ features: [{ geometry: { hit: true }, properties: { n: 'big', sub: 1 } }, { geometry: { hit: true }, properties: { n: 'main', sub: 0 } }, { geometry: { hit: false }, properties: { n: 'no' } }] }, { lat: 0, lng: 0 }, inPoly);
  assert.equal(props.n, 'main');
  assert.equal(C.polityProps(null, {}, inPoly), null);
});

test('mapHref: card map_link (year + answer point for the map pin only), safe fallback otherwise', () => {
  const s = { year: 1638, reveal: rv('c', 1638) };
  assert.equal(C.mapHref(s, 'italy'), '/italy?y=1638&lat=41.9&lng=12.5&z=4');
  for (const bad of ['javascript:alert(1)', '//evil.example/x', '/italy?y=1638&x="><script>', 'https://x.test/italy?y=1']) {
    assert.equal(C.mapHref({ year: 1638, reveal: rv('c', 1638, { map_link: bad }) }, 'italy'), '/italy?y=1638');
  }
  assert.equal(C.mapHref({ year: 1500, reveal: rv('c', 1500, { map_link: null }) }, '../x'), '/italy?y=1500');
});

test('chronicle.js renders text with textContent only and keeps coordinates out of visible text', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/chronicle.js'), 'utf8');
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
  // Coordinates appear only inside mapHref (href) and polity lookup, never in a t(...) or text node argument.
  assert.doesNotMatch(src, /t\([^)]*\b(lat|lng)\b/);
  assert.match(src, /'details', \{ class: 'result-chronicle', id: 'result-chronicle'/);
  assert.doesNotMatch(src, /open: true|\.open = true|setAttribute\('open'/); // closed by default
  assert.match(src, /anchor\.after\(details\)/); // sibling after the last .result-actions row, never a child
});

test('stampState: warmup + city routes only, the run just finished counts, server + local merge', () => {
  assert.equal(C.stampState('italy-renaissance-wars', [], {}), null);
  assert.equal(C.stampState(undefined, [], {}), null);
  assert.deepEqual(C.stampState('city-rome', [], {}), { slug: 'city-rome', key: 'rome', done: 1, n: 6 });
  assert.equal(C.stampState('city-rome', ['italy-warmup', 'italy-renaissance-wars'], { 'city-venice': 4100 }).done, 3);
  assert.equal(C.stampState('italy-warmup', [], {}).key, 'warmup');
  assert.equal(C.stampState('city-north', C.STAMPS, {}).done, 6);
  assert.equal(C.stampState('city-south', [], { 'city-rome': null, 'city-florence': 'x' }).done, 1);
});

test('lazy contract: chronicle assets not in index.html, listed in LAZY, css <= 8 KB, first screen <= 409600 B', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!html.includes('chronicle'));
  const sizes = fs.readFileSync(path.join(ROOT, 'scripts/check_sizes.mjs'), 'utf8');
  assert.match(sizes, /'js\/chronicle\.js', 'css\/chronicle\.css'/);
  assert.ok(fs.statSync(path.join(ROOT, 'css/chronicle.css')).size <= 8 * 1024);
  const out = execFileSync(process.execPath, ['scripts/check_sizes.mjs'], { cwd: ROOT, encoding: 'utf8' });
  const first = Number(/first screen: .* = (\d+) B/.exec(out)[1]);
  assert.ok(first <= 409600, String(first));
  // The result hook runs after the result card exists, from atlas_quiz.js; app.js injects the script.
  const quiz = fs.readFileSync(path.join(ROOT, 'js/atlas_quiz.js'), 'utf8');
  assert.match(quiz, /this\._chronicle\(q, res\)/);
  assert.match(fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8'), /s\.src = '\/js\/chronicle\.js'/);
  // Scoring stays frozen.
  const Q = load('js/atlas_quiz.js');
  assert.equal(Q.scoreLocateKm(0, 150), 1000);
  assert.equal(Q.scoreLocateKm(150, 150), Math.round(1000 * Math.exp(-1)));
});

test('copy: chronicle.* and stamp_banner.* in all 6 languages, same placeholders, no em dash or banned words', () => {
  const groups = ['chronicle', 'stamp_banner'];
  const banned = /\b(only|first|best|most)\b/i;
  for (const g of groups) {
    const keys = Object.keys(copy.en[g]).sort();
    assert.ok(keys.length >= 3, g);
    for (const l of LANGS) {
      assert.deepEqual(Object.keys(copy[l][g] || {}).sort(), keys, `${l} ${g}`);
      for (const k of keys) {
        const s = copy[l][g][k];
        assert.equal(typeof s, 'string');
        assert.ok(s.trim().length > 0, `${l} ${g}.${k}`);
        assert.equal(vars(s), vars(copy.en[g][k]), `${l} ${g}.${k}`);
        assert.ok(!s.includes('—'), `${l} ${g}.${k} em dash`);
        assert.ok(!banned.test(s), `${l} ${g}.${k} banned word`);
      }
    }
  }
  // Reused keys exist in every language.
  for (const l of LANGS) {
    assert.ok(copy[l].pride.stamp_warmup);
    for (const k of ['rome', 'florence', 'venice', 'south', 'north']) assert.ok(copy[l].blitz.name[k]);
  }
  assert.ok(Array.isArray(pack.emoji) && pack.emoji.length === 4);
  assert.equal(C.emojiTier(5, pack.emoji), 0);
  assert.equal(C.emojiTier(99999, pack.emoji), 3);
});
