// V4 CP7: City Blitz opening view (quest:city-* only, inside min/max zoom), 0.1 km total error and friend delta,
// 7 static 1200×630 OG images outside the first screen, 6-language copy for og.* and result.*_err keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { load, json, ROOT } from './_load.mjs';

const Q = load('js/atlas_quiz.js');
const Projector = load('js/core/projector.js');
const pack = json('packs/italy/pack.json');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');

const v = pack.view;
const proj = Projector.fitBounds(v.width, v.height, pack.bounds);
const project = (lat, lng) => proj.project(lat, lng);

test('routeView: the 5 city routes zoom in (k > 1, <= max_zoom), other runs keep the default view', () => {
  for (const slug of ['city-rome', 'city-florence', 'city-venice', 'city-south', 'city-north']) {
    const cam = Q.routeView(slug, v, project, false);
    assert.ok(cam, slug);
    assert.ok(cam.k > 1 && cam.k <= v.max_zoom, `${slug} k=${cam.k}`);
    assert.ok(cam.k >= v.min_zoom);
  }
  for (const slug of ['italy-warmup', 'italy-renaissance-wars', null, undefined, 'city-atlantis']) {
    assert.equal(Q.routeView(slug, v, project, false), null);
  }
  assert.equal(Q.routeView('city-rome', null, project, false), null);
  assert.equal(Q.routeView('city-rome', v, null, false), null);
});

test('routeView: single cities zoom closer than regional routes, the focus lands on the city', () => {
  const rome = Q.routeView('city-rome', v, project, false);
  const south = Q.routeView('city-south', v, project, false);
  const north = Q.routeView('city-north', v, project, false);
  assert.ok(rome.k > south.k && rome.k > north.k);
  const c = project(41.893, 12.483);
  assert.ok(Math.abs(c.x * rome.k + rome.x - v.width / 2) < 1e-6);
  assert.ok(Math.abs(c.y * rome.k + rome.y - v.height / 2) < 1e-6);
  // Mobile: the city sits at 40 % height so the bottom sheet does not cover it.
  const m = Q.routeView('city-rome', v, project, true);
  assert.ok(Math.abs(c.y * m.k + m.y - v.height * 0.4) < 1e-6);
  // Every city on a regional route stays inside the frame.
  for (const [lat, lng] of [[45.467, 9.19], [43.319, 11.331], [45.079, 7.676], [44.407, 8.934], [44.494, 11.343]]) {
    const p = project(lat, lng);
    const sx = p.x * north.k + north.x;
    const sy = p.y * north.k + north.y;
    assert.ok(sx > 0 && sx < v.width && sy > 0 && sy < v.height, `north ${lat},${lng}`);
  }
  for (const [lat, lng] of [[40.836, 14.249], [38.111, 13.352]]) {
    const p = project(lat, lng);
    const sy = p.y * south.k + south.y;
    assert.ok(sy > 0 && sy < v.height, `south ${lat},${lng}`);
  }
});

test('sumKm / errDelta: 0.1 km precision, sign = you closer, null without a full friend snapshot', () => {
  assert.equal(Q.sumKm([1.04, 2.02, 0.0, 3.33, 0.26]), 6.7);
  assert.equal(Q.sumKm([0.04]), 0);
  assert.equal(Q.sumKm([]), null);
  assert.equal(Q.sumKm(undefined), null);
  assert.equal(Q.sumKm(['2.5', null, 1]), 3.5);
  assert.equal(Q.errDelta([1, 1, 1, 1, 1], [2, 2, 1, 1, 1.2]), 2.2);
  assert.equal(Q.errDelta([3, 3, 3, 3, 3], [1, 1, 1, 1, 1]), -10);
  assert.equal(Q.errDelta([1, 2, 3, 4, 5], [5, 4, 3, 2, 1]), 0);
  assert.equal(Q.errDelta([1, 2], [1]), null);
  assert.equal(Q.errDelta([1, 2], undefined), null);
});

test('scoring untouched: scoreLocateKm keeps the frozen curve', () => {
  assert.equal(Q.scoreLocateKm(0, 150), 1000);
  assert.equal(Q.scoreLocateKm(150, 150), Math.round(1000 * Math.exp(-1)));
});

test('OG images: 7 PNG files, 1200×630, each < 180 KB, never referenced by index.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!html.includes('/img/og/'));
  for (const name of ['rome', 'florence', 'venice', 'south', 'north', 'italy', 'default']) {
    const buf = fs.readFileSync(path.join(ROOT, 'img/og', `${name}.png`));
    assert.equal(buf.subarray(1, 4).toString('latin1'), 'PNG');
    assert.equal(buf.readUInt32BE(16), 1200, name);
    assert.equal(buf.readUInt32BE(20), 630, name);
    assert.ok(buf.length < 180 * 1024, `${name} ${buf.length}`);
  }
});

test('first screen stays <= 409,600 B (check_sizes)', () => {
  const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts/check_sizes.mjs')], { cwd: ROOT, encoding: 'utf8' });
  const m = /first screen: .* = (\d+) B/.exec(out);
  assert.ok(m, out);
  assert.ok(Number(m[1]) <= 409600, m[1]);
});

test('copy: og.* and result total-error keys in 6 languages, same placeholders, no em dash', () => {
  const keys = Object.keys(copy.en.og);
  assert.equal(keys.length, 30); // CP7: 10 challenge-card keys; V4 CP9.1: +16 page_* generic-card keys (Worker only); V4 CP12: +2 page_pricing*; V4 CP19b: +2 route_era_*
  for (const l of LANGS) {
    assert.deepEqual(Object.keys(copy[l].og).sort(), [...keys].sort(), l);
    for (const k of keys) {
      assert.equal(vars(copy[l].og[k]), vars(copy.en.og[k]), `${l}.og.${k}`);
      assert.ok(!copy[l].og[k].includes('—'), `${l}.og.${k}`);
    }
    for (const k of ['total_err_tpl', 'err_ahead_tpl', 'err_behind_tpl', 'err_tie']) {
      assert.equal(typeof copy[l].result[k], 'string', `${l}.result.${k}`);
      assert.equal(vars(copy[l].result[k]), vars(copy.en.result[k]), `${l}.result.${k}`);
      assert.ok(!copy[l].result[k].includes('—'));
    }
  }
  assert.ok(!/\b(only|first|best|most)\b/i.test(JSON.stringify([copy.en.og, copy.en.result.total_err_tpl])));
  // V4 CP9.1: zh result distances use 公里 like play.km_* and chronicle.km_tpl.
  for (const k of ['total_err_tpl', 'err_ahead_tpl', 'err_behind_tpl']) {
    assert.ok(copy.zh.result[k].endsWith('{km} 公里'), `zh.result.${k}`);
    assert.ok(!/\bkm\b/.test(copy.zh.result[k].replace('{km}', '')), `zh.result.${k}`);
  }
});
