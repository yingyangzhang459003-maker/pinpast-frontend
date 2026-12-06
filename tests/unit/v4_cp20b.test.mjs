// V4 CP20b: R9-1 C challenger ghost in the recap film (duel.js onReveal cache -> makeScene -> drawFrame), duel.css
// cold-load guard on #home-blitz / #home-inbox, budgets.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { load, json, ROOT } from './_load.mjs';
import { makeDoc } from './_minidom.mjs';

const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const pack = json('packs/italy/pack.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const get = (o, k) => k.split('.').reduce((a, p) => (a ? a[p] : undefined), o);
const tFor = (l) => (k, v) => String(get(copy[l], k)).replace(/\{([a-z_]+)\}/g, (_, n) => (v && v[n] !== undefined ? String(v[n]) : `{${n}}`));
const flatKeys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? flatKeys(v, `${p}${k}.`) : [`${p}${k}`]));
const plain = (v) => JSON.parse(JSON.stringify(v));
const C = load('js/chronicle.js');

// ---------- duel.js onReveal caches the ghost ----------
test('CP20b onReveal: q.ghosts[q.idx] cached in memory (numbers, km/pts null when missing), no localStorage write', () => {
  const D = load('js/duel.js');
  const writes = [];
  globalThis.localStorage = { getItem: () => null, setItem: (k) => writes.push(k) };
  globalThis.PP_COPY = { t: tFor('en') };
  try {
    const q = { answered: true, idx: 2 };
    const node = { firstChild: null, insertBefore() {} };
    const app = {
      challenge: q, grpChallenge: node, _id: () => null, geoToWorld: (la, ln) => ({ x: ln, y: la }), _pxPerWorld: () => 1,
      _svgNode: () => node, h: () => ({}),
    };
    D.onReveal(app, q, { lat: 45, lng: 12 }, { lat: 45.4, lng: 12.3 }, { km: 3, pts: 900, answer: { lat: 45.4, lng: 12.3 } }, { lat: '45.7', lng: 12.8, km: '41.25', pts: 712.6 });
    assert.deepEqual(plain(q.ghosts[2]), { lat: 45.7, lng: 12.8, km: 41.25, pts: 713 });
    q.idx = 3;
    D.onReveal(app, q, null, null, { km: 3, pts: 900 }, { lat: 45, lng: 12 });
    assert.deepEqual(plain(q.ghosts[3]), { lat: 45, lng: 12, km: null, pts: null });
    // Not answered / bad ghost -> nothing new.
    q.idx = 4;
    D.onReveal(app, Object.assign(q, { answered: false }), null, null, {}, { lat: 1, lng: 1 });
    D.onReveal(app, Object.assign(q, { answered: true }), null, null, {}, { lat: 'x', lng: 1 });
    assert.equal(q.ghosts[4], undefined);
    assert.deepEqual(writes, []);
    assert.ok(!/\/api\//.test(read('js/duel.js').slice(read('js/duel.js').indexOf('function onReveal'), read('js/duel.js').indexOf('drawGhost(app, guess'))));
  } finally { delete globalThis.localStorage; delete globalThis.PP_COPY; }
});

// ---------- recap film ----------
function mockCtx(log) {
  const st = { font: '10px serif', tx: 0, ty: 0, stack: [], dash: [] };
  const px = () => Number((/(\d+(?:\.\d+)?)px/.exec(st.font) || [0, 10])[1]);
  const ctx = {
    globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', textAlign: 'start', textBaseline: 'alphabetic',
    get font() { return st.font; }, set font(v) { st.font = v; },
    measureText(s) { return { width: Array.from(String(s)).length * 0.55 * px() }; },
    fillText(s, x, y) { log.push({ op: 'text', s: String(s), x: x + st.tx, y: y + st.ty, color: ctx.fillStyle }); },
    save() { st.stack.push([st.tx, st.ty]); }, restore() { [st.tx, st.ty] = st.stack.pop() || [0, 0]; },
    translate(x, y) { st.tx += x; st.ty += y; },
    setLineDash(d) { st.dash = d.slice(); log.push({ op: 'dash', d: d.slice() }); },
    rect(x, y, w, h) { log.push({ op: 'rect', x, y, w, h }); },
    clip() { log.push({ op: 'clip' }); },
    stroke() { log.push({ op: 'stroke', color: ctx.strokeStyle, width: ctx.lineWidth, dash: st.dash.slice(), alpha: ctx.globalAlpha }); },
    drawImage() {}, getImageData() { return { data: [0, 0, 0, 0] }; },
  };
  for (const m of ['scale', 'beginPath', 'arc', 'fill', 'moveTo', 'lineTo', 'closePath', 'fillRect', 'strokeRect', 'quadraticCurveTo', 'ellipse', 'rotate']) ctx[m] = () => ({ addColorStop() {} });
  ctx.createRadialGradient = ctx.createLinearGradient = () => ({ addColorStop() {} });
  return ctx;
}

function recap(lang) {
  const log = [];
  const sb = {
    PP_COPY: { t: tFor(lang) },
    PP_I18N: { lang, isLocale: (l) => LANGS.includes(l) },
    PP_SHARE: { reconcile: (e) => e },
    PP_Projector: { fitBounds: () => ({ toScreen: (lng, lat) => [(lng - 6) * 40, (47 - lat) * 50] }) },
    PP_PACK: { polities: async () => ({ fc: { features: [] } }) },
    PP_CHRONICLE: C,
    document: { createElement: () => ({ width: 0, height: 0, getContext: () => mockCtx([]) }), hidden: false, addEventListener() {}, removeEventListener() {} },
  };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(read('js/quiz_poster.js'), sb);
  vm.runInContext(read('js/recap_video.js'), sb);
  return { R: sb.PP_RECAP, K: sb.PP_QuizPoster.kit, log };
}

const YEARS = [1478, 1527, 1571, 1797, 1848];
function ctrl(o) {
  const opt = o || {};
  const reveals = YEARS.map((year, i) => ({ pts: 800, km: 5, answer: { lat: 45.43, lng: 12.33 }, card: { year, polity: `P${i}` } }));
  if (opt.holes) for (const i of opt.holes) reveals[i] = null;
  const q = {
    kind: 'quest', slug: 'city-venice', date: '2026-11-20', code: 'ABCDEFGH',
    items: YEARS.map((year, i) => ({ item_id: `x${i}`, year })), reveals,
    guesses: YEARS.map(() => ({ lat: 45.0, lng: 11.8 })),
    ghosts: opt.solo ? undefined : YEARS.map((_, i) => ({ lat: 45.7 + i * 0.01, lng: 12.8, km: 40 + i + 0.25, pts: 700 + i })),
    result: { run_id: 'r', challenge_code: 'ABCDEFGH', total: 3000, max: 5000, rank_index: 1, emoji: '🟩🟨🟧🟥🟩', kms: [5, 5, 5, 5, 5] },
  };
  return { challenge: q, brand: { name: 'B', domain: 'example.app' }, pack: { name_key: 'meta.locale', emoji: pack.emoji, bounds: pack.bounds }, today: () => '2026-11-30', playDate: () => '2026-11-30', _kindLabel: () => 'City Blitz: Venice' };
}

test('CP20b makeScene: ghost / ghostKm / ghostPts follow the original round index past a skipped round; solo -> null', () => {
  const { R } = recap('en');
  const sc = R.makeScene(ctrl({ holes: [1] }));
  assert.deepEqual(plain(sc.stops.map((s) => s.idx)), [0, 2, 3, 4]);
  assert.deepEqual(plain(sc.stops.map((s) => s.ghostKm)), [40.25, 42.25, 43.25, 44.25]);
  assert.deepEqual(plain(sc.stops.map((s) => s.ghostPts)), [700, 702, 703, 704]);
  assert.deepEqual(plain(sc.stops[1].ghost).map((v) => Math.round(v * 100) / 100), [312, 314], 'round 2 ghost (45.72, 12.8)');
  const solo = R.makeScene(ctrl({ solo: true }));
  assert.ok(solo.stops.every((s) => s.ghost === null && s.ghostKm === null && s.ghostPts === null));
});

for (const lang of ['en', 'zh']) {
  test(`CP20b drawFrame (${lang}): clip to MAP_BOX, slate dashed ghost arc before the vermilion arc, ghost line at y 1114`, () => {
    const { R, K } = recap(lang);
    const sc = R.makeScene(ctrl());
    const log = [];
    R.drawFrame(mockCtx(log), sc, 3300);
    const clipAt = log.findIndex((e) => e.op === 'rect' && e.x === 40 && e.y === 250 && e.w === 640 && e.h === 640);
    assert.ok(clipAt >= 0 && log[clipAt + 1].op === 'clip', 'map box clip');
    const ghostArc = log.findIndex((e) => e.op === 'stroke' && e.color === '#4b5684' && e.width === 3);
    const redArc = log.findIndex((e) => e.op === 'stroke' && e.color === K.VERMILION && e.width === 4);
    assert.ok(ghostArc > clipAt && redArc > ghostArc, 'ghost arc drawn before the player arc');
    assert.deepEqual(plain(log[ghostArc].dash), [8, 6]);
    assert.equal(log[ghostArc].alpha, 0.75);
    assert.deepEqual(plain(log[redArc].dash), [], 'dash reset');
    const line = log.find((e) => e.op === 'text' && e.y === 1114);
    assert.equal(line.s, tFor(lang)('duel.ghost_line_tpl', { km: 40.3, pts: 700 }));
    assert.equal(line.color, '#4b5684');
  });
}

test('CP20b drawFrame solo: no ghost arc, no ghost line (CP20 frame unchanged)', () => {
  const { R } = recap('en');
  const sc = R.makeScene(ctrl({ solo: true }));
  const log = [];
  R.drawFrame(mockCtx(log), sc, 3300);
  assert.ok(!log.some((e) => e.op === 'stroke' && e.color === '#4b5684'));
  assert.ok(!log.some((e) => e.op === 'dash' && e.d.length));
  assert.ok(!log.some((e) => e.op === 'text' && e.y === 1114));
});

// ---------- duel.css cold-load guard ----------
test('CP20b duel.css guard: #home-blitz / #home-inbox hidden until the <link> loads; visible at once when sheet is ready', async () => {
  const D = load('js/duel.js');
  const doc = makeDoc();
  globalThis.document = doc;
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  globalThis.PP_COPY = { t: tFor('en') };
  try {
    const app = {
      h(tag, attrs, ...kids) { const el = doc.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v); el.append(...kids.flat()); return el; },
      _id: (id) => doc.getElementById(id), pack: { id: 'italy' }, playDate: () => '2026-12-03',
    };
    const view = app.h('div', { id: 'view' }, app.h('section', { class: 'panel home' }));
    doc.body.append(view);
    const blitz = D.renderCityList(app);
    const inbox = D.renderInbox(app, { challenges: [{ code: 'AAAAAAAA', unseen: 1, wins: 1, losses: 0, ties: 0 }] });
    assert.equal(blitz.hidden, true);
    assert.equal(inbox.hidden, true);
    const link = doc.getElementById('duel-css');
    assert.ok(link);
    for (const fn of link.listeners.load) fn();
    assert.equal(blitz.hidden, false);
    assert.equal(inbox.hidden, false);
    // Second mount with the sheet ready: shown at once.
    link.sheet = {};
    blitz.remove();
    const again = D.renderCityList(app);
    assert.equal(again.hidden, false);
  } finally { for (const k of ['document', 'localStorage', 'PP_COPY']) delete globalThis[k]; }
});

// ---------- budgets ----------
test('CP20b budgets: initial load <= 409600 B, duel.js / recap_video.js lazy and <= 122880 B, 532 keys x 6, 0 em dash', () => {
  const idx = read('index.html');
  const assets = [...idx.matchAll(/(?:src|href)="(\/[^"?#]+\.(?:js|css))"/g)].map((m) => m[1]);
  const total = Buffer.byteLength(idx) + assets.reduce((s, a) => s + fs.statSync(path.join(ROOT, a.slice(1))).size, 0);
  assert.ok(total <= 409600, `initial load ${total}`);
  for (const f of ['js/duel.js', 'js/recap_video.js']) {
    assert.ok(fs.statSync(path.join(ROOT, f)).size <= 122880, f);
    assert.ok(!idx.includes(f), `${f} lazy`);
  }
  const en = flatKeys(copy.en).sort();
  assert.equal(en.length, 532); // pkg3: +3 result copy keys
  for (const l of LANGS) {
    assert.deepEqual(flatKeys(copy[l]).sort(), en, l);
    assert.ok(!read(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`).includes('\u2014'), l);
  }
});
