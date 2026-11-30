// V4 CP10B: honest free / pass badge on /italy "play this era" (checked against the Worker seed), 390 px map chrome
// split rules, first-screen budget and 6-language badge copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const { eraRouteForYear } = load('js/app.js');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// runs_def.free per quest slug, applying italy_v1.sql then italy_v3.sql (the required seed order; later rows win).
function seedFree() {
  const out = {};
  for (const f of ['italy_v1.sql', 'italy_v3.sql']) {
    const p = path.join(ROOT, '..', 'worker', 'seed', f);
    if (!fs.existsSync(p)) return null;
    const sql = fs.readFileSync(p, 'utf8');
    for (const m of sql.matchAll(/'quest:([a-z0-9-]+)',\s*'quest',\s*'italy',\s*NULL,\s*'[a-z0-9-]+',\s*'[^']*',\s*([01])\s*,/g)) out[m[1]] = m[2] === '1';
  }
  return out;
}

test('era badge: free only where the seed says free (warm-up), pass on the two era routes', (t) => {
  const seed = seedFree();
  if (!seed) return t.skip('worker/seed not next to frontend/');
  for (const y of [1300, 1478, 1493, 1494, 1527, 1559, 1560, 1847, 1848, 1861, 1871]) {
    const r = eraRouteForYear(y);
    assert.equal(typeof seed[r.slug], 'boolean', `seed has ${r.slug}`);
    assert.equal(r.free, seed[r.slug], `${y} -> ${r.slug}`);
  }
  assert.equal(seed['italy-warmup'], true);
  assert.equal(seed['italy-renaissance-wars'], false);
  assert.equal(seed['italy-risorgimento'], false);
});

test('era badge copy: quest.free_badge / quest.locked_badge in all 6 languages', () => {
  for (const l of LANGS) {
    for (const k of ['free_badge', 'locked_badge']) {
      const v = copy[l].quest[k];
      assert.ok(typeof v === 'string' && v.trim() && !v.includes('—'), `${l} quest.${k}`);
    }
  }
  const app = read('js/app.js');
  assert.ok(app.includes("class: 'atlas-era-text'") && app.includes('era-tier-badge'));
  assert.ok(app.includes("t(free ? 'quest.free_badge' : 'quest.locked_badge')"));
});

test('390 px map chrome: atlas halves, home columns, nothing below 12 px', () => {
  const motion = read('css/motion.css');
  assert.ok(motion.includes('body[data-mode="atlas"] .tl-entry { max-width: calc(50% - 12px); }'));
  assert.ok(motion.includes('body[data-mode="atlas"] .map-tools { max-width: calc(50% - 12px); }'));
  const guide = read('css/guide.css');
  assert.ok(guide.includes('body[data-mode="home"] .map-tools { max-width: calc(100% - 214px); }'));
  assert.ok(guide.includes('.era-bar { top: 56px; right: auto; width: calc(100% - 200px);'));
  // CP10B rules (era bar, map tools, timelapse chip, era badge, home drawer) never set text below 12 px.
  const mine = /era-bar|era-tl-btn|map-tools|legend-hatch|tl-entry|timelapse-btn|era-tier-badge|atlas-era-text|home-row|home-daily|home-steps|home-more|blitz-sub/;
  for (const f of ['css/motion.css', 'css/guide.css', 'css/mobile.css', 'css/parchment.css']) {
    for (const line of read(f).split('\n').filter((l) => mine.test(l))) {
      for (const m of line.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) assert.ok(Number(m[1]) >= 12, `${f}: ${line.trim()}`);
    }
  }
});

test('first screen stays inside 409,600 B and lazy CSS stays out of index.html', () => {
  const idx = read('index.html');
  const assets = [...idx.matchAll(/(?:href|src)="(\/(?:css|js)\/[^"]+)"/g)].map((m) => m[1]);
  let total = Buffer.byteLength(idx);
  for (const a of assets) total += fs.statSync(path.join(ROOT, a)).size;
  assert.ok(assets.length >= 20, 'parsed the first-screen assets');
  assert.ok(total <= 409600, `first screen ${total} B`);
  for (const lazy of ['chronicle', 'duel', 'pride']) assert.ok(!idx.includes(`/css/${lazy}.css`), lazy);
});
