// V4 CP21: R10-1 solo "sign this score" CTA + in-place identity line, R10-5 polity pulse gated on
// card.polity_feature + honest card.polity_hidden copy, R10-3 system share for the recap video,
// R10-2(a) /q/city-* landing camera. 2 new copy keys x 6 (529).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { load, json, ROOT } from './_load.mjs';
import { makeDoc } from './_minidom.mjs';

const P = load('js/pride.js');
const FX = load('js/motion_fx.js');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copyFile = (l) => (l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`);
const copy = Object.fromEntries(LANGS.map((l) => [l, json(copyFile(l))]));
const get = (o, k) => k.split('.').reduce((n, p) => (n == null ? n : n[p]), o);
const fill = (s, v) => String(s).replace(/\{([a-z_]+)\}/g, (m, k) => (v && v[k] !== undefined ? String(v[k]) : m));
const tr = (lang) => (k, v) => fill(get(copy[lang], k) ?? k, v);
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const flatKeys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? flatKeys(v, `${p}${k}.`) : [`${p}${k}`]));
const tick = () => new Promise((r) => setTimeout(r, 0));
// Word list assembled at runtime so the copy lint does not flag this file.
const BANNED = new RegExp(`\\b(${['fi'+'rst', 'la'+'rgest', 'bi'+'ggest', 'gr'+'eatest', 'on'+'ly', 'ol'+'dest', 'ea'+'rliest', 'ne'+'west', 'be'+'st', 'mo'+'st', 'ic'+'onic', 'vi'+'brant'].join('|')})\\b`, 'i');

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function mkH(doc) {
  return function h(tag, attrs, ...kids) {
    const el = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'onclick') el.addEventListener('click', v);
      else if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat());
    return el;
  };
}

// ---------- R10-1: solo CTA ----------
function setup({ local = null } = {}) {
  const doc = makeDoc();
  const store = new Map();
  if (local) store.set('pp.profile', JSON.stringify(local));
  globalThis.document = doc;
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  globalThis.PP_COPY = { t: tr('en') };
  const gets = [];
  const puts = [];
  globalThis.PP_API = {
    get: (url) => { const d = deferred(); gets.push({ url, d }); return d.promise; },
    put: async (url, body) => { puts.push({ url, body }); return Object.assign({}, body, { stamps: [] }); },
  };
  const app = { h: mkH(doc), _id: (id) => doc.getElementById(id), toast: () => {}, _profile: null };
  return { doc, app, gets, puts };
}
function teardown() {
  for (const k of ['document', 'localStorage', 'PP_COPY', 'PP_API']) delete globalThis[k];
}

/** Solo #result as atlas_quiz.js _renderResult + chronicle.js leave it. */
function soloResult(env, { rematch = false } = {}) {
  const h = env.app.h;
  const result = h('section', { class: 'panel result', id: 'result' },
    h('h1', {}, 'Result'),
    h('div', { class: 'result-actions' }, h('button', { id: 'btn-buddy' }), h('button', { id: 'btn-calendar' }), h('button', { id: 'btn-map' })),
    rematch ? h('section', { class: 'duel-rematch', id: 'duel-rematch' }, h('h2', {}, 'R'), h('div', { class: 'duel-actions' })) : null,
    h('p', { class: 'rank-title' }, 'Rank'),
    h('div', { class: 'result-actions secondary-row' }, h('button', { id: 'btn-share' }), h('button', { id: 'btn-poster' })),
    h('nav', { id: 'result-next' }),
    h('div', { id: 'stamp-banner' }),
    h('details', { id: 'result-chronicle' }));
  env.doc.body.append(h('div', { id: 'view' }, result));
  return result;
}
const ids = (el) => el.children.map((x) => x.id || x.className);
const SOLO = { kind: 'quest', slug: 'city-venice' };

test('R10-1: solo run, no local + no server identity -> CTA right before .secondary-row (outside .result-actions); save swaps it for #result-identity', async () => {
  const env = setup();
  try {
    const result = soloResult(env);
    const pending = P.soloCta(env.app, SOLO);
    assert.equal(env.gets.length, 1);
    assert.equal(env.gets[0].url, '/api/me/profile');
    assert.equal(env.doc.getElementById('pride-set-cta'), null, 'no CTA before the server answers');
    env.gets[0].d.resolve({ alias_id: null, figurine: null, home_city: null, stamps: [] });
    await pending;
    const cta = env.doc.getElementById('pride-set-cta');
    assert.ok(cta);
    assert.equal(cta.textContent, 'Sign this score: pick a figurine & camp');
    assert.equal(cta.className, 'btn link pride-set-cta');
    assert.equal(cta.getAttribute('data-solo'), '1');
    assert.equal(cta.parentNode, result, 'direct child of #result, never inside .result-actions');
    assert.deepEqual(ids(result).slice(-6), ['rank-title', 'pride-set-cta', 'result-actions secondary-row', 'result-next', 'stamp-banner', 'result-chronicle']);
    assert.deepEqual(ids(result.querySelector('.result-actions')), ['btn-buddy', 'btn-calendar', 'btn-map']);

    await cta.click();
    await env.doc.getElementById('pride-fig-02').click();
    await env.doc.getElementById('pride-camp-florence').click();
    await env.doc.getElementById('pride-save').click();
    await tick();
    assert.equal(env.puts.length, 1);
    assert.equal(env.puts[0].body.home_city, 'florence');
    assert.equal(env.doc.getElementById('pride-set-cta'), null, 'CTA removed in place');
    const line = env.doc.getElementById('result-identity');
    assert.ok(line);
    assert.equal(line.tagName, 'P');
    assert.equal(line.className, 'result-identity');
    assert.ok(line.querySelector('.pp-id[data-figurine="02"]'));
    assert.ok(line.querySelector('.camp-florence'));
    assert.deepEqual(ids(result).slice(-5), ['result-identity', 'result-actions secondary-row', 'result-next', 'stamp-banner', 'result-chronicle']);
    // A second save replaces the line instead of stacking it.
    P.refreshAfterSave(env.app, { alias_id: 2, figurine: '03', home_city: 'rome' });
    assert.equal(result.querySelectorAll('#result-identity').length, 1);
    assert.ok(result.querySelector('#result-identity .camp-rome'));
  } finally { teardown(); }
});

test('R10-1: local identity -> no GET, no CTA; duel runs (q.code) -> nothing; server identity -> set in place, no CTA', async () => {
  let env = setup({ local: { alias_id: 1, figurine: '01', home_city: 'venice' } });
  try {
    soloResult(env);
    assert.equal(P.soloCta(env.app, SOLO), null);
    assert.equal(env.gets.length, 0);
    assert.equal(env.doc.getElementById('pride-set-cta'), null);
  } finally { teardown(); }
  env = setup();
  try {
    soloResult(env);
    assert.equal(P.soloCta(env.app, Object.assign({ code: 'ABCD2345' }, SOLO)), null);
    assert.equal(P.soloCta(env.app, null), null);
    assert.equal(env.gets.length, 0);
  } finally { teardown(); }
  env = setup();
  try {
    const result = soloResult(env);
    const pending = P.soloCta(env.app, SOLO);
    env.gets[0].d.resolve({ alias_id: 4, figurine: '05', home_city: 'south' });
    await pending;
    assert.equal(env.doc.getElementById('pride-set-cta'), null);
    assert.ok(result.querySelector('#result-identity .camp-south'));
    assert.equal(env.app._profile.figurine, '05');
  } finally { teardown(); }
});

test('R10-1: stale or detached answers add nothing; refreshAfterSave leaves a duel #result alone', async () => {
  const env = setup();
  try {
    const result = soloResult(env);
    const pending = P.soloCta(env.app, SOLO);
    result.remove();
    env.gets[0].d.resolve({ alias_id: null, figurine: null, home_city: null });
    await pending;
    assert.equal(env.doc.querySelectorAll('#pride-set-cta').length, 0);
  } finally { teardown(); }
  const env2 = setup();
  try {
    const result = soloResult(env2, { rematch: true });
    P.refreshAfterSave(env2.app, { alias_id: 1, figurine: '01', home_city: 'venice' });
    assert.equal(result.querySelector('#result-identity'), null, 'duel result: rematch card owns the identity');
  } finally { teardown(); }
});

test('R10-1: atlas_quiz hooks soloCta for solo runs (no code); pride.css carries .result-identity (no font below 12px)', () => {
  const src = read('js/atlas_quiz.js');
  assert.match(src, /if \(!q\.code && typeof this\._pride === 'function'\) this\._pride\('soloCta', q\);/);
  const css = read('css/pride.css');
  assert.match(css, /\.result-identity \{[^}]*flex-wrap: wrap/);
  for (const m of css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) assert.ok(Number(m[1]) >= 12, m[0]);
  assert.equal(typeof P.soloCta, 'function');
});

// ---------- R10-5: polity pulse ----------
function pulseCtx(polityAtName) {
  const doc = makeDoc();
  const h = mkH(doc);
  const grp = h('g', { id: 'layer-polities' },
    h('path', { 'data-n': 'Venezia' }), h('path', { 'data-n': 'Milano' }));
  doc.body.append(grp);
  return { grpPolities: grp, polityAt: () => (polityAtName ? { n: polityAtName } : null) };
}

test('R10-5: no pulse when card.polity_feature is null / undefined / empty; named polity pulses its own path', () => {
  globalThis.CSS = globalThis.CSS || { escape: (s) => String(s).replace(/"/g, '\\"') };
  const pulse = FX.MotionFxMixin.prototype._fxPulseAnswerPolity;
  const ans = { lat: 45.13, lng: 10.02 };
  for (const f of [null, undefined, '']) {
    const ctx = pulseCtx('Milano');
    assert.equal(pulse.call(ctx, ans, f), false, String(f));
    assert.equal(ctx.grpPolities.querySelectorAll('.is-answer-pulse').length, 0);
  }
  let ctx = pulseCtx('Milano');
  assert.equal(pulse.call(ctx, ans, 'Venezia'), true);
  assert.deepEqual(ctx.grpPolities.querySelectorAll('.is-answer-pulse').map((e) => e.getAttribute('data-n')), ['Venezia']);
  // A named polity without its own path falls back to the polity under the answer.
  ctx = pulseCtx('Milano');
  assert.equal(pulse.call(ctx, ans, 'Elsewhere'), true);
  assert.deepEqual(ctx.grpPolities.querySelectorAll('.is-answer-pulse').map((e) => e.getAttribute('data-n')), ['Milano']);
  assert.match(read('js/motion_fx.js'), /this\._fxPulseAnswerPolity\(reveal\.answer, reveal\.card && reveal\.card\.polity_feature\)/);
});

test('R10-5: card.polity_hidden says the sources disagree, in 6 languages, without em dash or banned words', () => {
  const want = {
    en: 'Sources disagree on who ruled this spot, so no ruler is named. Map borders are approximate.',
    zh: '关于此地当时的统治者，资料说法不一，因此不予标注；地图疆界仅为近似。',
  };
  for (const l of LANGS) {
    const v = copy[l].card.polity_hidden;
    if (want[l]) assert.equal(v, want[l], l);
    assert.ok(!v.includes('\u2014'), l);
    assert.ok(!BANNED.test(v), l);
  }
});

// ---------- R10-3: recap video share ----------
function posterEnv({ share, canShare }) {
  const doc = makeDoc();
  doc.addEventListener = () => {};
  const mk = doc.createElement;
  doc.createElement = (tag) => {
    const el = mk(tag);
    if (tag === 'canvas') {
      el.width = 0; el.height = 0;
      el.getContext = () => new Proxy({ measureText: (s) => ({ width: String(s).length * 10 }), createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) }, { get: (t, k) => (k in t ? t[k] : () => {}), set: () => true });
      el.toBlob = (cb) => cb({ size: 1, type: 'image/png' });
    }
    return el;
  };
  const shared = [];
  const downloads = [];
  class File { constructor(parts, name, o) { this.parts = parts; this.name = name; this.type = o && o.type; } }
  const nav = {};
  if (share) nav.share = (data) => { shared.push(data); return Promise.resolve(); };
  if (canShare !== undefined) nav.canShare = (d) => canShare(d.files[0]);
  const sb = {
    console, Promise, setTimeout, clearTimeout, Math, JSON, Number, String, Array, Object, Map, Set, RegExp, Error,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    PP_COPY: { t: tr('en') },
    PP_SHARE: { reconcile: (e) => e },
    PP_PACK: { polities: async () => ({ fc: { features: [] } }) },
    PP_Projector: { fitBounds: () => ({ toScreen: () => [10, 10] }) },
    PP_RECAP: { record: async () => ({ blob: { size: 9 }, ext: '.mp4', mime: 'video/mp4;codecs=avc1' }), abort() {} },
    document: doc, navigator: nav, File,
    URL: { createObjectURL: (b) => { downloads.push(b); return 'blob:x'; }, revokeObjectURL() {} },
  };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(read('js/quiz_poster.js'), sb);
  const challenge = {
    kind: 'quest', slug: 'city-venice', date: '2026-12-01', finished: true, items: [], reveals: [],
    result: { run_id: 'quest:city-venice', challenge_code: 'ABCDEFGH', total: 4000, max: 5000, rank_index: 3, emoji: '', kms: [], atlas_year: 1500 },
  };
  const ctrl = { h: mkH(doc), brand: { name: 'Brandname', domain: 'example.test' }, pack: { id: 'italy', name_key: 'pack.italy.name', emoji: [], bounds: [6, 36, 19, 47] }, challenge };
  return { sb, doc, ctrl, shared, downloads, P: sb.PP_QuizPoster };
}

test('R10-3: canShare true -> #poster-video-share shown after recording and shares a typed File; save stays a plain download', async () => {
  const env = posterEnv({ share: true, canShare: () => true });
  await env.P.open(env.ctrl);
  const save = env.doc.getElementById('poster-video-save');
  const vshare = env.doc.getElementById('poster-video-share');
  assert.ok(vshare);
  const acts = env.doc.querySelector('.poster-actions');
  assert.deepEqual(ids(acts), ['poster-save', 'poster-share', 'poster-video', 'poster-video-save', 'poster-video-share', 'poster-close']);
  assert.equal(vshare.textContent, 'Share video');
  assert.equal(vshare.hidden, true, 'hidden before a recording');
  await env.P.exportVideo(env.ctrl);
  assert.equal(save.hidden, false);
  assert.equal(vshare.hidden, false);
  save.onclick();
  assert.equal(env.shared.length, 0, 'save never calls share');
  assert.equal(env.downloads.length, 1);
  await vshare.onclick();
  assert.equal(env.shared.length, 1);
  const f = env.shared[0].files[0];
  assert.equal(f.type, 'video/mp4');
  assert.match(f.name, /\.mp4$/);
  assert.equal(env.downloads.length, 1, 'share does not download');
  // Reopening for another run clears the previous video buttons.
  await env.P.open(env.ctrl);
  assert.equal(save.hidden, true);
  assert.equal(vshare.hidden, true);
});

test('R10-3: canShare false or missing -> #poster-video-share stays hidden; save still downloads', async () => {
  for (const opts of [{ share: true, canShare: () => false }, { share: true }, { share: false }]) {
    const env = posterEnv(opts);
    await env.P.open(env.ctrl);
    await env.P.exportVideo(env.ctrl);
    const vshare = env.doc.getElementById('poster-video-share');
    assert.equal(vshare.hidden, true, JSON.stringify(Object.keys(opts)));
    assert.equal(vshare.onclick, null);
    env.doc.getElementById('poster-video-save').onclick();
    assert.equal(env.downloads.length, 1);
    assert.equal(env.shared.length, 0);
  }
});

// ---------- R10-2(a): /q/city-* landing camera ----------
test('R10-2(a): viewQuest sets _landingCam from _routeCamera on the plain landing branch', () => {
  const src = read('js/app.js');
  const body = src.slice(src.indexOf('async viewQuest(slug, challengeCode)'), src.indexOf('// Atlas: /italy?y='));
  const iTour = body.indexOf('this._renderTourLanding(view, run, start)');
  const iChal = body.indexOf('if (challengeCode) return start();');
  const iCam = body.indexOf("this._landingCam = this._routeCamera({ kind: 'quest', slug });");
  assert.ok(iChal > 0 && iTour > iChal && iCam > iTour, 'after the challenge and tour early returns');
  assert.ok(body.indexOf("class: 'panel quest-landing'") < iCam, 'after the landing is rendered');
  assert.match(src, /if \(this\._landingCam\) \{\s*this\._landingCam = false;\s*this\._resetCamera\(true\);/);
});

// ---------- budgets + copy ----------
test('CP21 budgets: initial load <= 409600 B, pride.css <= 8192 B lazy, pride.js <= 122880 B lazy, 532 keys x 6, 0 em dash', () => {
  const idx = read('index.html');
  const assets = [...idx.matchAll(/(?:src|href)="(\/[^"?#]+\.(?:js|css))"/g)].map((m) => m[1]);
  const total = Buffer.byteLength(idx) + assets.reduce((s, a) => s + fs.statSync(path.join(ROOT, a.slice(1))).size, 0);
  assert.ok(total <= 409600, `initial load ${total}`);
  assert.ok(fs.statSync(path.join(ROOT, 'css/pride.css')).size <= 8192);
  assert.ok(fs.statSync(path.join(ROOT, 'js/pride.js')).size <= 122880);
  assert.ok(!idx.includes('pride.css') && !idx.includes('pride.js'));
  const en = flatKeys(copy.en).sort();
  assert.equal(en.length, 532); // pkg3: +3 result copy keys
  for (const l of LANGS) {
    assert.deepEqual(flatKeys(copy[l]).sort(), en, l);
    assert.ok(!read(copyFile(l)).includes('\u2014'), l);
    for (const k of ['pride.sign_cta', 'poster.share_video_btn']) {
      const v = get(copy[l], k);
      assert.ok(typeof v === 'string' && v.length > 0, `${l} ${k}`);
      assert.ok(!BANNED.test(v), `${l} ${k}`);
    }
  }
  assert.equal(copy.zh.pride.sign_cta, '为这份成绩署名：选公仔与阵营');
  assert.equal(copy.de.poster.share_video_btn, 'Video teilen');
  for (const f of ['js/pride.js', 'js/motion_fx.js', 'css/pride.css']) assert.ok(!read(f).includes('\u2014'), f);
  // Pre-CP21 em dashes in code comments (upstream attribution / old notes) stay as they were; CP21 adds none.
  for (const [f, n] of [['js/quiz_poster.js', 1], ['js/app.js', 2], ['js/atlas_quiz.js', 1]]) assert.equal(read(f).split('\u2014').length - 1, n, f);
});
