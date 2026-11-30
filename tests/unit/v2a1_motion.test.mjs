// V2A-1: palette, motion curves, timelapse plan, sound helpers, reveal tiers, lazy-loading contract.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const PAL = load('js/palette.js');
const FX = load('js/motion_fx.js');
const TL = load('js/timelapse.js');
const SFX = load('js/sfx.js');
const QUIZ = load('js/atlas_quiz.js');
const ML = load('js/map_labels.js');
const Projector = load('js/core/projector.js');
const pack = json('packs/italy/pack.json');

test('palette: fixed QIDs get their mineral pigment, regardless of the foreign flag', () => {
  assert.equal(PAL.fillFor({ q: 'Q4948', n: 'Republic of Venice' }), '#c8745d');
  assert.equal(PAL.fillFor({ q: 'Q170174' }), '#d7b76e');
  assert.equal(PAL.fillFor({ q: 'Q154849' }), '#84a98c');
  assert.equal(PAL.fillFor({ q: 'Q2577303' }, true), '#6681a1');
  assert.equal(PAL.fillFor({ q: 'Q172579' }), '#6e9975');
});

test('palette: foreign realms recede to stone; unlisted Italian states use the soft fallback band; deterministic', () => {
  for (const q of ['Q12548', 'Q29', 'Q12560']) assert.ok(PAL.STONE.includes(PAL.fillFor({ q })), q);
  assert.ok(PAL.STONE.includes(PAL.fillFor({ q: 'Q999999' }, true)), 'mask-foreign unlisted QID → stone');
  const a = PAL.fillFor({ q: 'Q252580', n: 'Duchy of Modena' });
  assert.ok(PAL.FALLBACK.includes(a));
  assert.equal(PAL.fillFor({ q: 'Q252580', n: 'Duchy of Modena' }), a);
  assert.ok(PAL.FALLBACK.includes(PAL.fillFor({ q: '', n: '(Some League)' })));
});

test('motion curves: spring settles, odometer is monotone and exact at the end, smoothstep endpoints', () => {
  assert.equal(FX.spring(0), 0);
  assert.ok(Math.abs(FX.spring(1) - 1) < 0.01);
  let prev = -1;
  for (let i = 0; i <= 20; i++) {
    const v = FX.odometer(917, i / 20);
    assert.ok(v >= prev);
    prev = v;
  }
  assert.equal(FX.odometer(917, 1), 917);
  assert.equal(FX.odometer(917, 0), 0);
  assert.equal(FX.smoothstep(0), 0);
  assert.equal(FX.smoothstep(1), 1);
  assert.equal(FX.smoothstep(0.5), 0.5);
  assert.ok(Math.abs(FX.scorePop(5) - 1) < 1e-3);
});

test('reveal span floor: 120 km in world units, and expandBox never shrinks a box', () => {
  const pj = Projector.fitBounds(pack.view.width, pack.view.height, pack.bounds);
  const w = FX.kmToWorld((lat, lng) => pj.project(lat, lng), 44.65, 10.1, FX.MIN_REVEAL_KM);
  assert.ok(w > 40 && w < 140, `120 km ≈ ${w.toFixed(1)} world units`);
  const [x0, y0, x1, y1] = FX.expandBox(100, 100, 108, 104, w);
  assert.ok(Math.abs((x1 - x0) - w) < 1e-9 && Math.abs((y1 - y0) - w) < 1e-9);
  assert.equal((x0 + x1) / 2, 104);
  const big = FX.expandBox(0, 0, 500, 400, w);
  assert.deepEqual(big, [0, 0, 500, 400]);
});

test('distance label avoids both pins even when the arc is very short (13 km case)', () => {
  const o = { gx: 400, gy: 300, ax: 420, ay: 310, mx: 410, my: 305, w: 72, h: 18, r: 14 };
  const off = FX.placeArcLabel(o);
  const bx = o.mx + off.dx;
  const by = o.my + off.dy;
  for (const [cx, cy] of [[o.gx, o.gy], [o.ax, o.ay]]) {
    const qx = Math.max(bx - o.w / 2, Math.min(cx, bx + o.w / 2));
    const qy = Math.max(by - o.h / 2, Math.min(cy, by + o.h / 2));
    assert.ok(Math.hypot(qx - cx, qy - cy) >= o.r, 'label box clears the pin');
  }
  const long = FX.placeArcLabel({ gx: 0, gy: 0, ax: 400, ay: 0, mx: 200, my: 0, w: 72, h: 18, r: 14 });
  assert.ok(long.dx === 0 && Math.abs(long.dy) === 0, 'long arcs keep the label on the midpoint');
});

test('gold flakes: 24 desktop / 12 narrow, deterministic, gravity pulls down, alpha fades to 0 at 600 ms', () => {
  assert.equal(FX.flakeCount(false), 24);
  assert.equal(FX.flakeCount(true), 12);
  const a = FX.flakes(24, 7);
  assert.equal(a.length, 24);
  assert.deepEqual(a, FX.flakes(24, 7));
  const f = { vx: 0, vy: 0 };
  assert.ok(Math.abs(FX.flakeAt(f, 0.6).y - 0.5 * 420 * 0.36) < 1e-9);
  assert.equal(FX.flakeAlpha(1), 0);
  assert.equal(FX.flakeAlpha(0.5), 1);
  assert.ok(FX.flakeAlpha(0.03) < 1);
});

test('emoji tier: bands follow pack.emoji (15 / 50 / 150 km)', () => {
  assert.equal(QUIZ.emojiTier(13, pack.emoji), 0);
  assert.equal(QUIZ.emojiTier(15, pack.emoji), 1);
  assert.equal(QUIZ.emojiTier(49.9, pack.emoji), 1);
  assert.equal(QUIZ.emojiTier(120, pack.emoji), 2);
  assert.equal(QUIZ.emojiTier(900, pack.emoji), 3);
});

test('label tiers: the four largest Italian polities are major; foreign stays foreign', () => {
  const list = [
    { id: 0, weight: 9, foreign: false }, { id: 1, weight: 1, foreign: false }, { id: 2, weight: 50, foreign: true },
    { id: 3, weight: 7, foreign: false }, { id: 4, weight: 5, foreign: false }, { id: 5, weight: 6, foreign: false },
  ];
  assert.deepEqual(ML.labelTiers(list), ['major', 'mid', 'foreign', 'major', 'major', 'major']);
});

test('timelapse plan: the 38 content-pack epochs, all present in the real manifest order, milestones included', () => {
  assert.equal(TL.FILES.length, 38);
  assert.equal(new Set(TL.FILES).size, 38);
  const years = TL.FILES.map((f) => Number(/^e(\d{4})/.exec(f)[1]));
  assert.deepEqual(years, years.slice().sort((a, b) => a - b));
  for (const y of [1300, 1453, 1475, 1492, 1526, 1556, 1713, 1797, 1815, 1848, 1859, 1860, 1861, 1866, 1870, 1871]) {
    assert.ok(years.includes(y), `milestone epoch from ${y}`);
  }
  const manifestPath = path.join(ROOT, 'data/italy/polities/manifest.json');
  if (fs.existsSync(manifestPath)) {
    const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const files = m.epochs.map((e) => e.file);
    for (const f of TL.FILES) assert.ok(files.includes(f), `${f} in manifest`);
    const bytes = TL.FILES.reduce((s, f) => s + fs.statSync(path.join(ROOT, 'data/italy/polities', f)).size, 0);
    assert.equal(bytes, 530111, 'payload matches the content pack');
  }
});

test('timelapse playback maths: cross dissolve, rolling year, chapters, ticks', () => {
  assert.deepEqual(TL.frameAt(0, 38), { i: 0, j: 1, a: 0, pos: 0 });
  const end = TL.frameAt(TL.DURATION_MS, 38);
  assert.equal(end.i, 36);
  assert.equal(end.j, 37);
  assert.equal(end.a, 1);
  const mid = TL.frameAt(TL.DURATION_MS / 37 * 2.5, 38);
  assert.equal(mid.i, 2);
  assert.ok(Math.abs(mid.a - 0.5) < 1e-9);
  assert.deepEqual(TL.frameAt(5000, 1), { i: 0, j: 0, a: 0, pos: 0 });
  const years = [1300, 1326, 1352];
  assert.equal(TL.yearAt(years, { i: 0, j: 1, pos: 0.5 }), 1313);
  assert.equal(TL.chapterFor(1300), 0);
  assert.equal(TL.chapterFor(1458), 0);
  assert.equal(TL.chapterFor(1459), 1);
  assert.equal(TL.chapterFor(1761), 2);
  assert.equal(TL.chapterFor(1792), 3);
  assert.equal(TL.chapterFor(1871), 4);
  const all = TL.FILES.map((f) => Number(/^e(\d{4})/.exec(f)[1]));
  assert.deepEqual(TL.chapterStarts(all).map((i) => all[i]), [1300, 1459, 1556, 1792, 1815]);
  assert.equal(TL.msForFrame(37, 38), TL.DURATION_MS);
});

test('timelapse captions reuse only the five verified era lines', () => {
  const copy = json('packs/italy/ui-copy.json');
  assert.deepEqual(TL.CHAPTERS.map((c) => c.key), ['map.era.1300.line', 'map.era.1478.line', 'map.era.1559.line', 'map.era.1797.line', 'map.era.1861.line']);
  for (const c of TL.CHAPTERS) {
    const [, , y] = c.key.split('.');
    assert.ok(copy.map.era[y].line.length > 20);
  }
});

test('sound: -18 dB master gain, envelope shape', () => {
  assert.ok(Math.abs(SFX.dbToGain(-18) - 0.1259) < 1e-3);
  assert.equal(SFX.MASTER_DB, -18);
  assert.equal(SFX.envelope(-1, 0.01, 0.1), 0);
  assert.equal(SFX.envelope(0.005, 0.01, 0.1), 0.5);
  assert.ok(SFX.envelope(0.11, 0.01, 0.1) < 0.01);
});

test('lazy contract: index.html loads palette / sfx / motion_fx but never timelapse.js or the relief raster', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const f of ['/js/palette.js', '/js/sfx.js', '/js/motion_fx.js', '/css/motion.css']) assert.ok(html.includes(f), f);
  assert.ok(!html.includes('timelapse.js'));
  assert.ok(!html.includes('relief.webp'));
  assert.ok(!/feTurbulence|feDisplacementMap/.test(html + fs.readFileSync(path.join(ROOT, 'css/motion.css'), 'utf8')), 'no live SVG noise filters');
});

test('zero-spoiler source rule: stage focus targets are whole polities only (QIDs), never coordinates', () => {
  for (const [k, q] of Object.entries(FX.STAGE_FOCUS)) {
    assert.match(k, /^[0-4]$/);
    assert.match(q, /^Q\d+$/);
  }
});

test('red arc stroke scaling and distance-label city obstacle avoidance', () => {
  const parchment = fs.readFileSync(path.join(ROOT, 'css/parchment.css'), 'utf8');
  const arcBlock = /\.gc-arc\s*\{[\s\S]*?\}/.exec(parchment);
  assert.ok(arcBlock && !/non-scaling-stroke/.test(arcBlock[0]), '.gc-arc must not combine non-scaling-stroke with dasharray');
  const appSrc = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert.match(appSrc, /querySelectorAll\('\[data-sw\]'\)/, '_rescalePins updates data-sw stroke widths');

  const off = FX.placeArcLabel({
    gx: 100, gy: 100, ax: 300, ay: 300, mx: 200, my: 200, w: 96, h: 18, r: 14,
    obstacles: [{ x0: 170, y0: 186, x1: 230, y1: 214 }],
  });
  assert.ok(Math.hypot(off.dx, off.dy) > 10, 'label shifts away from obstacle box covering midpoint');
  const bx = 200 + off.dx;
  const by = 200 + off.dy;
  const ox = Math.min(bx + 48, 230) - Math.max(bx - 48, 170);
  const oy = Math.min(by + 9, 214) - Math.max(by - 9, 186);
  assert.ok(!(ox > 0 && oy > 0), 'chosen box clears Florence obstacle');
});
