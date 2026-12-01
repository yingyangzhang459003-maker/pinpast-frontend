// V2A-2: recap video timeline + MIME probe order, lazy-loading contract, film card copy keys, render hook gating.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const R = load('js/recap_video.js');
const copy = json('packs/italy/ui-copy.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('recap: 720×1280, 30 fps, 15 s', () => {
  assert.equal(R.W, 720);
  assert.equal(R.H, 1280);
  assert.equal(R.FPS, 30);
  assert.equal(R.DURATION_MS, 15000);
});

test('recap: phase boundaries follow the storyboard (intro 1.5 s, 5 × 2 s, unify 2 s, outro 1.5 s)', () => {
  assert.deepEqual(R.phaseAt(0, 5), { phase: 'intro', stop: -1, p: 0 });
  assert.equal(R.phaseAt(1499, 5).phase, 'intro');
  const s0 = R.phaseAt(1500, 5);
  assert.equal(s0.phase, 'stop');
  assert.equal(s0.stop, 0);
  assert.equal(R.phaseAt(3499, 5).stop, 0);
  assert.equal(R.phaseAt(3500, 5).stop, 1);
  assert.equal(R.phaseAt(11499, 5).stop, 4);
  assert.equal(R.phaseAt(11500, 5).phase, 'unify');
  assert.equal(R.phaseAt(13500, 5).phase, 'outro');
  assert.equal(R.phaseAt(99999, 5).p, 1);
  assert.equal(R.phaseAt(-5, 5).phase, 'intro');
});

test('recap: fewer stops share the same 10 s window', () => {
  assert.equal(R.phaseAt(1500 + 4999, 2).stop, 0);
  assert.equal(R.phaseAt(1500 + 5000, 2).stop, 1);
  assert.equal(R.phaseAt(5000, 0).phase, 'stop');
});

test('recap: stop beats run in order (flip → map → arc → chip/score) and end at 1', () => {
  const a = R.stopBeats(0.1);
  assert.ok(a.flip > 0 && a.arc === 0 && a.chip === 0);
  const b = R.stopBeats(0.5);
  assert.equal(b.flip, 1);
  assert.ok(b.arc > 0 && b.arc < 1 && b.chip === 0);
  assert.deepEqual(R.stopBeats(1), { flip: 1, map: 1, arc: 1, chip: 1, score: 1 });
});

test('recap: progress percent follows the real clock and clamps', () => {
  assert.equal(R.pct(0), 0);
  assert.equal(R.pct(7500), 50);
  assert.equal(R.pct(14999), 99);
  assert.equal(R.pct(20000), 100);
  assert.equal(R.pct(-1), 0);
});

test('recap: MIME probe order is mp4/avc1 → webm/vp9 → webm, else null', () => {
  assert.deepEqual(R.MIME_ORDER.map((m) => m.mime), ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm']);
  const asked = [];
  const stub = (ok) => ({ isTypeSupported: (m) => { asked.push(m); return ok.includes(m); } });
  assert.equal(R.pickMime(stub(['video/mp4;codecs=avc1', 'video/webm'])).ext, '.mp4');
  asked.length = 0;
  assert.equal(R.pickMime(stub(['video/webm'])).mime, 'video/webm');
  assert.deepEqual(asked, ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm']);
  assert.equal(R.pickMime(stub([])), null);
  assert.equal(R.pickMime(undefined), null);
  assert.equal(R.pickMime({ isTypeSupported: () => { throw new Error('x'); } }), null);
});

test('lazy contract: recap_video.js and render_hook.js exist, ≤ 120 KB, never in index.html', () => {
  const html = read('index.html');
  for (const rel of ['js/recap_video.js', 'js/render_hook.js']) {
    assert.ok(fs.statSync(path.join(ROOT, rel)).size <= 120 * 1024, rel);
    assert.ok(!html.includes(rel), rel);
  }
  assert.ok(!html.includes('/media/'), 'no film bytes from the first screen');
  assert.match(read('js/quiz_poster.js'), /\/js\/recap_video\.js/);
  // Render hook only behind ?render=1.
  assert.match(read('js/motion_fx.js'), /render=1[\s\S]{0,200}\/js\/render_hook\.js/);
});

test('film card: preload="none", poster first, all copy from the §5 keys', () => {
  const src = read('js/tour_guide.js');
  assert.match(src, /preload: 'none'/);
  assert.match(src, /'\/media\/italy-1861-climax'/);
  assert.match(src, /-poster\.webp/);
  for (const k of ['clip_title', 'clip_play', 'clip_skip', 'clip_replay', 'clip_caption']) {
    assert.ok(copy.tour.finale[k], k);
    assert.ok(src.includes(`tour.finale.${k}`), k);
  }
  for (const k of ['export_video_btn', 'export_video_busy', 'export_video_done', 'export_video_bg_abort', 'export_video_fallback', 'save_video_btn']) {
    assert.ok(copy.poster[k], k);
  }
  assert.match(copy.poster.export_video_busy, /\{pct\}/);
});

test('new 2A-2 copy avoids banned words and em dash', () => {
  const vals = [...Object.entries(copy.tour.finale).filter(([k]) => k.startsWith('clip_')), ...Object.entries(copy.poster).filter(([k]) => /video/.test(k))].map(([, v]) => v);
  assert.equal(vals.length, 12);
  for (const v of vals) {
    assert.ok(!/\b(first|most|best|only|largest|oldest|iconic|vibrant)\b/i.test(v), v);
    assert.ok(!v.includes('—'), v);
  }
});
