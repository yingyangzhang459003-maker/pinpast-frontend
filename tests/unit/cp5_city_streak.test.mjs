// V4 CP5: City Blitz list + "Next duel" rotation, landmark card lookup for every mode, streak flame state
// machine, the soft chime, 6-language copy, credits integrity, and the unchanged scoring contract.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const D = load('js/duel.js');
const R = load('js/reveal_fx.js');
const S = load('js/sfx.js');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const get = (o, k) => k.split('.').reduce((n, p) => (n == null ? n : n[p]), o);
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');

function memStorage(init) {
  const m = new Map(Object.entries(init || {}));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m };
}

// ---------- City Blitz ----------
test('BLITZ: five routes in fixed order, slugs match pack.json and content/quests.json', () => {
  assert.deepEqual(D.BLITZ.map((b) => b.slug), ['city-rome', 'city-florence', 'city-venice', 'city-south', 'city-north']);
  const pack = json('packs/italy/pack.json');
  for (const b of D.BLITZ) {
    assert.deepEqual(pack.quests.find((q) => q.slug === b.slug), { slug: b.slug, free: true, sku: null, rounds: 5 });
  }
  const quests = JSON.parse(fs.readFileSync(path.join(ROOT, '../content/quests.json'), 'utf8')).quests;
  for (const b of D.BLITZ) assert.ok(quests.find((q) => q.slug === b.slug), b.slug);
  // the three V1 routes are untouched
  assert.deepEqual(pack.quests.slice(0, 3).map((q) => [q.slug, q.free, q.sku]), [
    ['italy-warmup', true, null], ['italy-renaissance-wars', false, 'pass_italy'], ['italy-risorgimento', false, 'pass_italy']]);
});

test('readBlitz / saveBlitz: only known slugs, integers, junk storage reads empty', () => {
  const st = memStorage();
  assert.deepEqual(D.readBlitz(st), {});
  D.saveBlitz(st, 'city-rome', 4871.6);
  D.saveBlitz(st, 'city-nowhere', 100);
  D.saveBlitz(st, 'city-venice', 'x');
  assert.deepEqual(D.readBlitz(st), { 'city-rome': 4872 });
  assert.deepEqual(D.readBlitz(memStorage({ [D.BLITZ_KEY]: '{not json' })), {});
  assert.deepEqual(D.readBlitz(null), {});
});

test('nextCitySlug: next unplayed route after the current one, wrapping; null when all played', () => {
  assert.equal(D.nextCitySlug({}, null), 'city-rome');
  assert.equal(D.nextCitySlug({ 'city-rome': 1 }, null), 'city-florence');
  assert.equal(D.nextCitySlug({ 'city-rome': 1 }, 'city-rome'), 'city-florence');
  assert.equal(D.nextCitySlug({ 'city-venice': 1 }, 'city-venice'), 'city-south');
  assert.equal(D.nextCitySlug({ 'city-north': 1, 'city-south': 1 }, 'city-north'), 'city-rome');
  assert.equal(D.nextCitySlug({ 'city-rome': 1, 'city-florence': 1 }, 'city-florence'), 'city-venice');
  const all = Object.fromEntries(D.BLITZ.map((b) => [b.slug, 1]));
  assert.equal(D.nextCitySlug(all, 'city-rome'), null);
});

test('#duel-next path: unplayed city first, then Daily, then Warmup (old 1-arg behaviour kept)', () => {
  assert.equal(D.nextDuelPath(false), '/daily');
  assert.equal(D.nextDuelPath(true), '/q/italy-warmup');
  assert.equal(D.nextDuelPath(false, {}), '/q/city-rome');
  assert.equal(D.nextDuelPath(true, { 'city-rome': 4000 }, 'city-rome'), '/q/city-florence');
  const all = Object.fromEntries(D.BLITZ.map((b) => [b.slug, 1]));
  assert.equal(D.nextDuelPath(false, all, 'city-north'), '/daily');
  assert.equal(D.nextDuelPath(true, all, null), '/q/italy-warmup');
});

test('blitzRows: server played_total wins over the local record; unknown slugs ignored', () => {
  const rows = D.blitzRows({ 'city-rome': 10, 'city-venice': 20 }, { quests: [
    { slug: 'city-rome', played_total: 4900 }, { slug: 'city-florence', played_total: null }, { slug: 'italy-warmup', played_total: 3000 },
  ] });
  assert.deepEqual(rows.map((r) => [r.key, r.played]), [['rome', 4900], ['florence', null], ['venice', 20], ['south', null], ['north', null]]);
  assert.equal(D.blitzRows(null, null).length, 5);
});

// ---------- landmark card for every mode ----------
const credits = json('packs/italy/landmark-credits.json');

test('landmarkFor: by reveal.card.landmark.qid first, then by item id, else null (all modes share it)', () => {
  const lq = Object.keys(credits.landmarks)[0];
  assert.equal(R.landmarkFor(credits, { item_id: 'ita-00001', card: { landmark: { qid: lq } } }).qid, lq);
  const [iid, viaLq] = Object.entries(credits.items)[0];
  assert.equal(R.landmarkFor(credits, { item_id: iid, card: {} }).qid, viaLq);
  assert.equal(R.landmarkFor(credits, { item_id: 'ita-00002', card: { landmark: null } }), null); // V1 daily item without landmark
  assert.equal(R.landmarkFor(credits, { item_id: 'itv-99999', card: { landmark: { qid: 'Q1' } } }), null);
  assert.equal(R.landmarkFor(null, {}), null);
});

test('every V3 item (dailies, City Blitz, warmup) resolves to a self-hosted photo with credit', () => {
  const bank = fs.readFileSync(path.join(ROOT, '../content/bank/italy_v3_culture.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(bank.length, 74);
  for (const row of bank) {
    const iid = `itv-${String(Number(row.qid.slice(1)) % 100000).padStart(5, '0')}`;
    const c = R.landmarkFor(credits, { item_id: iid, card: {} });
    assert.ok(c, iid);
    const src = R.photoSrc(c);
    assert.ok(src && fs.existsSync(path.join(ROOT, src)), `${iid} ${src}`);
    assert.ok(c.author && c.license && c.commons_page, iid);
  }
});

test('photoSrc only accepts /img/landmarks/Q<n>.webp', () => {
  assert.equal(R.photoSrc({ local_path: '/img/landmarks/Q43332.webp' }), '/img/landmarks/Q43332.webp');
  assert.equal(R.photoSrc({ qid: 'Q12' }), '/img/landmarks/Q12.webp');
  assert.equal(R.photoSrc({ local_path: 'javascript:alert(1)' }), null);
  assert.equal(R.photoSrc({ local_path: '/img/landmarks/../x.webp' }), null);
  assert.equal(R.photoSrc(null), null);
});

test('index.html never references landmark photos, figurines, credits or reveal_fx.js', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const s of ['img/landmarks', 'img/figurines', 'landmark-credits.json', 'reveal_fx.js']) assert.ok(!html.includes(s), s);
});

// ---------- streak flame ----------
test('isHit: strictly under 50 km (green + yellow tiers)', () => {
  assert.equal(R.STREAK_KM, 50);
  const pack = json('packs/italy/pack.json');
  assert.equal(pack.emoji[1].lt_km, R.STREAK_KM);
  assert.equal(R.isHit(0), true);
  assert.equal(R.isHit(49.9), true);
  assert.equal(R.isHit(50), false);
  assert.equal(R.isHit(null), false);
  assert.equal(R.isHit('abc'), false);
});

test('streak state machine: lights from the 2nd hit, 2x..5x, goes out on a miss', () => {
  let st = { n: 0 };
  const seen = [];
  for (const km of [12, 30, 49, 3, 120, 8, 9]) {
    st = R.streakStep(st, km);
    seen.push(R.flameBadge(st.n) ? R.flameBadge(st.n).n : 0);
  }
  assert.deepEqual(seen, [0, 2, 3, 4, 0, 0, 2]);
  assert.equal(R.flameBadge(7).n, 5);
  assert.equal(R.flameBadge(1), null);
  assert.deepEqual(R.streakAt([10, 20, 60, 5, 6], 4), 2);
  assert.deepEqual(R.streakAt([10, 20, 30], 2), 3);
  assert.deepEqual(R.streakAt([, 20, 30], 2), 2); // a resumed run: unknown earlier rounds stop the count
  assert.deepEqual(R.streakAt([10, 70], 1), 0);
});

test('chime: rising pentatonic steps, silent when muted (play returns false)', () => {
  assert.deepEqual([2, 3, 4, 5].map(S.chimeHz), S.CHIME_HZ.slice(0, 4));
  assert.ok(S.chimeHz(2) < S.chimeHz(3) && S.chimeHz(3) < S.chimeHz(4) && S.chimeHz(4) < S.chimeHz(5));
  assert.equal(S.chimeHz(9), S.CHIME_HZ[S.CHIME_HZ.length - 1]);
  assert.equal(S.play('chime', 3), false); // never unlocked / no AudioContext in node
});

test('flame is display only: the scoring code and score_cases.json are unchanged', () => {
  const sha = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');
  assert.ok(sha('tests/fixtures/score_cases.json').startsWith('0b4855ef'));
  const src = fs.readFileSync(path.join(ROOT, 'js/reveal_fx.js'), 'utf8');
  assert.ok(!/\bpts\b|score|total/.test(src.replace(/\/\*[\s\S]*?\*\//, '')), 'reveal_fx.js must not touch points');
  const { scoreLocateKm } = load('js/atlas_quiz.js');
  assert.equal(scoreLocateKm(0, 150), 1000);
  assert.equal(scoreLocateKm(150, 150), Math.round(1000 * Math.exp(-1)));
});

// ---------- copy ----------
test('CP5 copy exists in all 6 languages with the same placeholders, no em dash', () => {
  const keys = ['blitz.title', 'blitz.sub', 'blitz.rounds_badge', 'blitz.played_tpl', 'blitz.new_badge', 'blitz.list_label',
    ...D.BLITZ.flatMap((b) => [`blitz.name.${b.key}`, `blitz.theme.${b.key}`]),
    'streak.flame_tpl', 'streak.aria_tpl', 'reveal.era_tpl', 'reveal.photo_alt_tpl'];
  for (const l of LANGS) {
    for (const k of keys) {
      const v = get(copy[l], k);
      assert.equal(typeof v, 'string', `${l} ${k}`);
      assert.ok(v.trim().length, `${l} ${k}`);
      assert.equal(vars(v), vars(get(copy.en, k)), `${l} ${k} placeholders`);
      assert.ok(!v.includes('—'), `${l} ${k} em dash`);
    }
  }
});
