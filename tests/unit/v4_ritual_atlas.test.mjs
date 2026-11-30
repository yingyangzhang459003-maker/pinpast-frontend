// V4 CP10A: new-stamp state (pre-run snapshot, not washed by a later /api/me/profile), personal record table
// (pp.pb.v1), /italy "play this era" routing, 6-language copy, size budgets and the frozen first result row.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const C = load('js/chronicle.js');
const { eraRouteForYear } = load('js/app.js');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('stampFresh: lit for the first time only when neither pre-run record has the slug', () => {
  const q = (pre) => Object.assign({ kind: 'quest', slug: 'city-rome' }, pre);
  assert.equal(C.stampFresh(q({ _preBlitz: {}, _prePb: {} })), true);
  assert.equal(C.stampFresh(q({ _preBlitz: { 'city-rome': 300 }, _prePb: {} })), false);
  assert.equal(C.stampFresh(q({ _preBlitz: { 'city-rome': 0 }, _prePb: {} })), false, 'a 0-point run still lit the stamp');
  assert.equal(C.stampFresh(q({ _preBlitz: {}, _prePb: { 'city-rome': 120 } })), false);
  assert.equal(C.stampFresh(q({ _preBlitz: { 'city-florence': 200 }, _prePb: { daily: 900 } })), true, 'other routes do not count');
  assert.equal(C.stampFresh(q({ _preBlitz: { 'city-rome': null }, _prePb: {} })), true);
  // Re-viewed old result (run.played): no snapshot -> never fresh.
  assert.equal(C.stampFresh(q({})), false);
  assert.equal(C.stampFresh({ kind: 'quest', slug: 'italy-warmup', _preBlitz: {}, _prePb: {} }), true);
  assert.equal(C.stampFresh({ kind: 'quest', slug: 'italy-risorgimento', _preBlitz: {}, _prePb: {} }), false, 'no stamp on era routes');
  assert.equal(C.stampFresh({ kind: 'daily', _preBlitz: {}, _prePb: {} }), false);
  assert.equal(C.stampFresh(null), false);
});

test('stampFresh is decided from the snapshot: a later profile listing the slug does not change it', () => {
  const q = { kind: 'quest', slug: 'city-rome', _preBlitz: {}, _prePb: {} };
  const before = C.stampFresh(q);
  // After /api/finish the server profile contains city-rome and saveBlitzRun wrote pp.blitz; the snapshot did not move.
  const st = C.stampState('city-rome', ['city-rome', 'italy-warmup'], { 'city-rome': 420 });
  assert.equal(st.done, 2);
  assert.equal(C.stampFresh(q), before);
  assert.equal(before, true);
});

test('pbUpdate: no delta on the first score, lower never overwrites, higher gives the exact integer delta', () => {
  assert.deepEqual(C.pbUpdate({}, 'city-rome', 100), { prev: null, next: 100, delta: null });
  assert.deepEqual(C.pbUpdate({ 'city-rome': 500 }, 'city-rome', 380), { prev: 500, next: 500, delta: null });
  assert.deepEqual(C.pbUpdate({ 'city-rome': 500 }, 'city-rome', 500), { prev: 500, next: 500, delta: null });
  assert.deepEqual(C.pbUpdate({ 'city-rome': 500 }, 'city-rome', 640), { prev: 500, next: 640, delta: 140 });
  assert.deepEqual(C.pbUpdate({ 'city-rome': 0 }, 'city-rome', 7), { prev: 0, next: 7, delta: 7 });
  assert.deepEqual(C.pbUpdate({ 'city-rome': 'x' }, 'city-rome', 7), { prev: null, next: 7, delta: null });
  assert.deepEqual(C.pbUpdate({ 'city-rome': 9 }, 'city-rome', undefined), { prev: 9, next: 9, delta: null });
  assert.deepEqual(C.pbUpdate(null, 'daily', 42), { prev: null, next: 42, delta: null });
  assert.equal(C.pbKey({ kind: 'quest', slug: 'city-rome' }), 'city-rome');
  assert.equal(C.pbKey({ kind: 'daily', slug: null }), 'daily');
  assert.equal(C.pbKey({ kind: 'countdown' }), 'countdown');
  assert.equal(C.pbKey(null), null);
});

test('eraRouteForYear: every boundary', () => {
  const cases = {
    1300: 'italy-warmup', 1493: 'italy-warmup', 1494: 'italy-renaissance-wars', 1527: 'italy-renaissance-wars',
    1559: 'italy-renaissance-wars', 1560: 'italy-warmup', 1847: 'italy-warmup', 1848: 'italy-risorgimento',
    1861: 'italy-risorgimento', 1871: 'italy-risorgimento',
  };
  for (const [y, slug] of Object.entries(cases)) assert.equal(eraRouteForYear(Number(y)).slug, slug, String(y));
  assert.equal(eraRouteForYear(1527).key, 'wars');
  assert.equal(eraRouteForYear(1861).key, 'risorgimento');
  assert.equal(eraRouteForYear(1300).key, 'warmup');
});

test('copy: ritual + atlas_era keys in all 6 languages, same placeholders, no long dash', () => {
  const want = { ritual: ['pb_tpl', 'stamp_new_tpl'], atlas_era: ['label', 'risorgimento', 'warmup', 'wars'] };
  for (const l of LANGS) {
    for (const [sec, keys] of Object.entries(want)) {
      assert.deepEqual(Object.keys(copy[l][sec]).sort(), keys, `${l}.${sec}`);
      for (const k of keys) {
        const v = copy[l][sec][k];
        assert.ok(typeof v === 'string' && v.trim(), `${l}.${sec}.${k}`);
        assert.equal(vars(v), vars(copy.en[sec][k]), `${l}.${sec}.${k} placeholders`);
        assert.ok(!v.includes('—'), `${l}.${sec}.${k} long dash`);
      }
    }
  }
  assert.equal(vars(copy.en.ritual.pb_tpl), 'delta');
  assert.equal(vars(copy.en.ritual.stamp_new_tpl), 'done,n,name');
});

test('wiring: snapshot in startChallenge before the result, lazy files stay out of index.html, budgets', () => {
  const quiz = read('js/atlas_quiz.js');
  const start = quiz.indexOf('async startChallenge');
  const snap = quiz.indexOf('_preBlitz', start);
  const played = quiz.indexOf('this._renderResult(run.played)', start);
  assert.ok(start > 0 && snap > start && snap < played, 'snapshot sits before the played early return');
  assert.ok(quiz.indexOf("'pp.pb.v1'", start) < played);
  const idx = read('index.html');
  assert.ok(!idx.includes('chronicle.js') && !idx.includes('chronicle.css'));
  assert.ok(fs.statSync(path.join(ROOT, 'css/chronicle.css')).size <= 8192);
  // Frozen first row of the result actions is untouched.
  assert.ok(quiz.includes("h('div', { class: 'result-actions' }, buddy, cal, mapBtn)"));
  const chr = read('js/chronicle.js');
  assert.ok(!/result-actions[^\n]*result-pb/.test(chr));
  const app = read('js/app.js');
  assert.ok(app.includes("id: 'atlas-play-era'") && app.includes("'data-route': ''"));
});
