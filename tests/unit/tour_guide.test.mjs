import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const TOUR = load('js/tour_guide.js');
const COPY = load('js/core/copy.js');
const copy = json('packs/italy/ui-copy.json');

test('home state: new → tour, done → daily, valid departure date → countdown (beats tour-done)', () => {
  assert.equal(TOUR.homeState({ tourDone: false, trip: null, daysLeft: 0, tripInvalid: true }), 'new');
  assert.equal(TOUR.homeState({ tourDone: true, trip: null, daysLeft: 0, tripInvalid: true }), 'returning');
  assert.equal(TOUR.homeState({ tourDone: false, trip: { depart: '2026-12-20' }, daysLeft: 19, tripInvalid: false }), 'countdown');
  assert.equal(TOUR.homeState({ tourDone: true, trip: { depart: '2026-11-20' }, daysLeft: -11, tripInvalid: true }), 'returning');
});

test('tour-done flag round-trips through storage and survives a throwing storage', () => {
  const mem = new Map();
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  assert.equal(TOUR.readFlag(storage, 'italy'), false);
  TOUR.writeFlag(storage, 'italy');
  assert.equal(TOUR.readFlag(storage, 'italy'), true);
  const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
  assert.equal(TOUR.readFlag(broken, 'italy'), false);
  assert.doesNotThrow(() => TOUR.writeFlag(broken, 'italy'));
});

test('warm-up: wrong polity stays on the step, Venice then Papal States finishes', () => {
  const [venice, papal] = TOUR.WARMUP_TARGETS;
  assert.deepEqual(TOUR.warmupStep(0, 'Q-other', TOUR.WARMUP_TARGETS), { hit: false, next: 0, done: false });
  assert.deepEqual(TOUR.warmupStep(0, null, TOUR.WARMUP_TARGETS), { hit: false, next: 0, done: false });
  assert.deepEqual(TOUR.warmupStep(0, venice, TOUR.WARMUP_TARGETS), { hit: true, next: 1, done: false });
  assert.deepEqual(TOUR.warmupStep(1, venice, TOUR.WARMUP_TARGETS), { hit: false, next: 1, done: false });
  assert.deepEqual(TOUR.warmupStep(1, papal, TOUR.WARMUP_TARGETS), { hit: true, next: 2, done: true });
});

test('warm-up target QIDs are the Republic of Venice and Papal States in the 1478 epoch', () => {
  const topo = json('data/italy/polities/e1475-1481.topo.json');
  const props = Object.values(topo.objects)[0].geometries.map((g) => g.properties);
  const byQ = (q) => props.find((p) => p.q === q);
  assert.equal(byQ(TOUR.WARMUP_TARGETS[0]).n, 'Republic of Venice');
  assert.equal(byQ(TOUR.WARMUP_TARGETS[1]).n, 'Papal States');
});

test('stage copy only attaches to the five seeded warmup items, in order', () => {
  assert.deepEqual(TOUR.TOUR_ITEMS, ['ita-00043', 'ita-00012', 'ita-00058', 'ita-00099', 'ita-00163']);
  TOUR.TOUR_ITEMS.forEach((id, i) => assert.equal(TOUR.stageFor(i, id), i));
  assert.equal(TOUR.stageFor(0, 'ita-00012'), null);
  assert.equal(TOUR.stageFor(2, 'fx-003'), null);
});

test('zero-spoiler: stage / bridge / badge copy never names a stop answer (seed forbidden tokens)', () => {
  // fact_pack.forbidden_answers of each item in content/bank/italy.jsonl (W6), plus stricter extras (Parma, Mantua, Vatican, Medici).
  const forbidden = [
    ['Fornovo di Taro', 'Fornovo', 'Parma'],
    ['Rome', 'Roma', 'Eternal City', 'City of Seven Hills', 'City of Marble', 'Capital of the World', 'Urbe', 'Caput Mundi', 'Vatican'],
    ['Florence', 'Firenze', 'Fiorenza', 'Florentia', 'Medici'],
    ['Porto Mantovano', 'La favorite', 'La favorita', 'Mantua', 'Mantova'],
    ['Milan', 'Milano', 'Mailand'],
  ];
  forbidden.forEach((words, i) => {
    const s = copy.tour.stop[String(i)];
    const own = [s.title, s.stage].join(' ');
    const prevBridge = i ? copy.tour.stop[String(i - 1)].bridge : copy.tour.warmup.done_body;
    for (const w of words) {
      assert.ok(!new RegExp(`\\b${w}\\b`, 'i').test(own), `stop ${i + 1} stage names ${w}`);
      assert.ok(!new RegExp(`\\b${w}\\b`, 'i').test(prevBridge), `bridge before stop ${i + 1} names ${w}`);
    }
  });
});

test('countdown CTA pluralises; stop badge template fills all vars', () => {
  COPY.load(copy, {});
  assert.match(COPY.t('home.countdown_cta_pin', { n: 1 }), /1 day left/);
  assert.match(COPY.t('home.countdown_cta_pin', { n: 12 }), /12 days left/);
  const b = COPY.t('tour.stop_badge_tpl', { i: 2, n: 5, year: 1527, title: 'X' });
  assert.equal(b.includes('{'), false);
});

test('V1.1 scripts are loaded by index.html after app.js and are outside js/core', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const app = html.indexOf('/js/app.js');
  for (const f of ['/js/map_labels.js', '/js/tour_guide.js']) {
    assert.ok(html.indexOf(f) > app, `${f} after app.js`);
    assert.ok(!f.includes('/core/'));
  }
  assert.match(html, /id="brand-mark"[^>]*translate="no"/);
  assert.match(html, /id="layer-labels" translate="no"/);
  assert.match(html, /id="layer-cities" translate="no"/);
});
