import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const TH = load('js/story_theater.js');
const TL = load('js/timelapse.js');

test('five frozen stops with the fixed years, items, landmarks and polities', () => {
  assert.equal(TH.STOPS.length, 5);
  assert.ok(Object.isFrozen(TH.STOPS) && Object.isFrozen(TH.STOPS[0]));
  assert.deepEqual(TH.STOPS.map((s) => s.y), [1340, 1478, 1527, 1748, 1860]);
  assert.deepEqual(TH.STOPS.map((s) => s.item), ['Q189883', 'Q772874', 'Q465627', 'Q43332', 'Q228284']);
  assert.deepEqual(TH.STOPS.map((s) => s.lm), ['Q189883', 'Q191739', 'Q486382', 'Q43332', 'Q531979']);
  assert.deepEqual(TH.STOPS.map(TH.polityKey), ['Republic of Venice', 'Republic of Florence', 'Papal States', 'Kingdom of Naples', 'Kingdom of Sardinia']);
});

test('figurine mapping: stop vs transition, alpine knight and Napoleon on the long transitions', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => TH.figurineFor(i, 'stop')),
    ['01_venice_doge.webp', '02_renaissance_artist.webp', '03_papal_herald.webp', null, '06_garibaldi.webp']);
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => TH.figurineFor(i, 'transition')),
    ['01_venice_doge.webp', '02_renaissance_artist.webp', '04_alpine_knight.webp', null, '05_napoleon.webp']);
  assert.equal(TH.figurineFor(9, 'stop'), null);
  for (const s of TH.STOPS) for (const f of [s.fig, s.tfig].filter(Boolean)) assert.ok(fs.existsSync(path.join(ROOT, 'img/figurines', f)), f);
});

test('transitions chain from 1300 through the previous stop years, 2.0–2.8 s; reduced motion → 0 ms', () => {
  const trs = [0, 1, 2, 3, 4].map((i) => TH.transitionFor(i, false));
  assert.deepEqual(trs.map((x) => [x.from, x.to]), [[1300, 1340], [1340, 1478], [1478, 1527], [1527, 1748], [1748, 1860]]);
  for (const x of trs) assert.ok(x.ms >= 2000 && x.ms <= 2800);
  assert.deepEqual(trs.map((x) => x.captionKey), ['theater.to1', 'theater.to2', 'theater.to3', 'theater.to4', 'theater.to5']);
  for (let i = 0; i < 5; i++) assert.equal(TH.transitionFor(i, true).ms, 0);
  assert.equal(TH.transitionFor(5, false), null);
  assert.equal(TH.reducedMotion(() => ({ matches: true })), true);
  assert.equal(TH.reducedMotion(() => ({ matches: false })), false);
  assert.equal(TH.reducedMotion(() => { throw new Error('x'); }), false);
});

test('state machine: idle → transition → stop → revealed … → done; skip jumps transition to stop only', () => {
  const m = TH.machine();
  assert.deepEqual(m.state(), { phase: 'idle', idx: -1 });
  assert.deepEqual(m.skip(), { phase: 'idle', idx: -1 });
  assert.deepEqual(m.next(), { phase: 'transition', idx: 0 });
  assert.deepEqual(m.skip(), { phase: 'stop', idx: 0 });
  assert.deepEqual(m.skip(), { phase: 'stop', idx: 0 });
  assert.deepEqual(m.next(), { phase: 'revealed', idx: 0 });
  assert.deepEqual(m.next(), { phase: 'transition', idx: 1 });
  for (let i = 1; i < 5; i++) {
    if (i > 1) assert.deepEqual(m.next(), { phase: 'transition', idx: i });
    assert.deepEqual(m.next(), { phase: 'stop', idx: i });
    assert.deepEqual(m.next(), { phase: 'revealed', idx: i });
  }
  assert.deepEqual(m.next(), { phase: 'done', idx: 4 });
  assert.deepEqual(m.next(), { phase: 'done', idx: 4 });
});

test('progress and ribbon math over 1300–1871', () => {
  assert.equal(TH.progress(1300), 0);
  assert.equal(TH.progress(1871), 1);
  assert.equal(TH.progress(1200), 0);
  assert.equal(TH.progress(1900), 1);
  assert.ok(Math.abs(TH.progress(1585.5) - 0.5) < 1e-9);
  const r = TH.ribbonModel(2, new Set([0, 1]));
  assert.equal(r.value, 1527);
  assert.equal(r.pct, Math.round(((1527 - 1300) / 571) * 1000) / 10);
  assert.deepEqual(r.dots.map((d) => d.state), ['done', 'done', 'current', 'todo', 'todo']);
  assert.deepEqual(r.dots.map((d) => d.pct), [7, 31.2, 39.8, 78.5, 98.1]);
  assert.ok(r.dots.every((d, i, a) => i === 0 || d.pct > a[i - 1].pct));
  assert.deepEqual(TH.ribbonModel(-1).dots.map((d) => d.state), ['todo', 'todo', 'todo', 'todo', 'todo']);
});

test('pp.film.seen: autoplay only once, survives a throwing storage', () => {
  const mem = new Map();
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  assert.equal(TH.FILM_KEY, 'pp.film.seen');
  assert.equal(TH.shouldAutoplayFilm(storage), true);
  TH.markFilmSeen(storage);
  assert.equal(mem.get('pp.film.seen'), '1');
  assert.equal(TH.shouldAutoplayFilm(storage), false);
  const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
  assert.equal(TH.shouldAutoplayFilm(broken), false);
  assert.doesNotThrow(() => TH.markFilmSeen(broken));
});

test('landmark credits accept map, wrapped map or array shapes; missing → null', () => {
  const rec = { author: 'A', license: 'CC BY-SA 4.0' };
  assert.equal(TH.creditFor({ Q1: rec }, 'Q1'), rec);
  assert.equal(TH.creditFor({ credits: { Q1: rec } }, 'Q1'), rec);
  assert.equal(TH.creditFor([{ qid: 'Q1', ...rec }], 'Q1').author, 'A');
  assert.equal(TH.creditFor(null, 'Q1'), null);
  assert.equal(TH.creditFor({}, 'Q1'), null);
});

test('timelapse sweep years run through the epoch starts in order', () => {
  assert.deepEqual(TL.sweepYears(1300, 1340), [1300, 1326, 1340]);
  const ys = TL.sweepYears(1748, 1860);
  assert.equal(ys[0], 1748);
  assert.equal(ys[ys.length - 1], 1860);
  assert.ok(ys.every((y, i) => i === 0 || y > ys[i - 1]));
  const calls = [];
  let done = 0;
  TL.sweep({ setYear: (y) => calls.push(y) }, 1300, 1340, 0, () => { done++; });
  assert.deepEqual(calls, [1340]);
  assert.equal(done, 1);
});

test('every theater.* key exists, non-empty, in all six ui-copy files with matching placeholders', () => {
  const en = json('packs/italy/ui-copy.json').theater;
  const keys = ['skip', 'ribbon_label', 'ribbon_value_tpl', 'stop_done', 'photo_credit_label', 'today_here', 'figurine_alt', 'banner_tpl', 'to1', 'to2', 'to3', 'to4', 'to5'];
  assert.deepEqual(Object.keys(en).sort(), [...keys].sort());
  const vars = (s) => [...s.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join();
  for (const l of ['en', 'zh', 'de', 'fr', 'it', 'es']) {
    const th = json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`).theater;
    for (const k of keys) {
      assert.equal(typeof th[k], 'string', `${l} theater.${k}`);
      assert.ok(th[k].trim(), `${l} theater.${k} empty`);
      assert.equal(vars(th[k]), vars(en[k]), `${l} theater.${k} placeholders`);
    }
  }
});

test('index.html loads the theater but never references landmark or figurine images', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('/js/story_theater.js') && html.includes('/css/theater.css'));
  assert.ok(!html.includes('img/landmarks/') && !html.includes('img/figurines/'));
});

test('theater only runs when the round item is the stop (V3 seed years)', () => {
  const T = TH;
  [1340, 1478, 1527, 1748, 1860].forEach((y, i) => assert.equal(T.stopMatches(i, { year: y }), true));
  assert.equal(T.stopMatches(0, { year: 1495 }), false);
  assert.equal(T.stopMatches(2, null), false);
  assert.equal(T.stopMatches(5, { year: 1871 }), false);
});
