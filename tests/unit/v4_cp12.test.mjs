// V4 CP12: /italy window count + prev/next visible-year buttons (#atlas-nav), the mock's prev_year / next_year,
// 6-language atlas_nav / og.page_pricing copy, btn_calendar wording, budgets.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { load, json, ROOT } from './_load.mjs';

load('js/app.js');
// app.js binds to `window` when another test file in the same process defined one first; set PP_COPY on both.
const ROOTS = [globalThis, globalThis.window].filter(Boolean);
const AC = (ROOTS.find((r) => r.AtlasController) || globalThis).AtlasController;
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const get = (o, k) => k.split('.').reduce((x, p) => (x ? x[p] : undefined), o);
const tEn = (k, v) => {
  const s = get(copy.en, k) ?? get(copy.en, `${k}_${v && v.n === 1 ? 'one' : 'other'}`);
  return String(s).replace(/\{([a-z_]+)\}/g, (_, n) => (v && v[n] !== undefined ? String(v[n]) : `{${n}}`));
};
const useEn = () => { for (const r of ROOTS) r.PP_COPY = { t: tEn }; };
useEn();

class Btn {
  constructor() { this.attrs = {}; this.disabled = false; this.textContent = ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
}
function fakeApp() {
  useEn();
  const els = { 'atlas-count': { textContent: 'stale' }, 'atlas-prev-year': new Btn(), 'atlas-next-year': new Btn() };
  const calls = [];
  return {
    els,
    calls,
    _id: (id) => els[id] || null,
    setYear: (y, o) => calls.push(['setYear', y, o]),
    _syncAtlasUrl: () => calls.push(['sync']),
  };
}
const ev = (n) => Array.from({ length: n }, (_, i) => ({ item_id: `x${i}` }));

test('_renderAtlasNav: count text, enabled buttons with the target year, aria-label', () => {
  const a = fakeApp();
  AC.prototype._renderAtlasNav.call(a, { events: ev(3), prev_year: 1454, next_year: 1525 }, 1468, 1488);
  assert.equal(a.els['atlas-count'].textContent, '3 moments in 1468–1488');
  const p = a.els['atlas-prev-year'];
  const n = a.els['atlas-next-year'];
  assert.equal(p.disabled, false);
  assert.equal(n.disabled, false);
  assert.equal(p.textContent, '← 1454');
  assert.equal(n.textContent, '1525 →');
  assert.equal(p.attrs['aria-label'], 'Previous moment: 1454');
  assert.equal(n.attrs['aria-label'], 'Next moment: 1525');
  assert.deepEqual(a._atlasNav, { prev: 1454, next: 1525 });

  AC.prototype._renderAtlasNav.call(a, { events: ev(1), prev_year: null, next_year: 1525 }, 1300, 1310);
  assert.equal(a.els['atlas-count'].textContent, '1 moment in 1300–1310');
});

test('_renderAtlasNav: empty window, null ends and an old Worker without the fields -> disabled, no year', () => {
  const a = fakeApp();
  AC.prototype._renderAtlasNav.call(a, { events: [], prev_year: null, next_year: null }, 1550, 1570);
  assert.equal(a.els['atlas-count'].textContent, 'No moments open in 1550–1570 yet');
  for (const [d, none] of [['prev', 'No earlier moment'], ['next', 'No later moment']]) {
    const b = a.els[`atlas-${d}-year`];
    assert.equal(b.disabled, true, d);
    assert.equal(b.textContent, none, d);
    assert.equal(b.attrs['aria-label'], none, d);
  }
  const old = fakeApp();
  AC.prototype._renderAtlasNav.call(old, { events: ev(2) }, 1468, 1488);
  assert.equal(old.els['atlas-prev-year'].disabled, true);
  assert.equal(old.els['atlas-next-year'].disabled, true);
  const bad = fakeApp();
  AC.prototype._renderAtlasNav.call(bad, { events: [], prev_year: '1454', next_year: 1525.5 }, 1468, 1488);
  assert.deepEqual(bad._atlasNav, { prev: null, next: null });
  const init = fakeApp();
  AC.prototype._renderAtlasNav.call(init, null);
  assert.equal(init.els['atlas-count'].textContent, '');
  assert.equal(init.els['atlas-prev-year'].disabled, true);
});

test('_atlasStep: jumps straight to the stored year (immediate) and syncs the URL; null -> no-op', () => {
  const a = fakeApp();
  a._atlasNav = { prev: 1454, next: null };
  AC.prototype._atlasStep.call(a, 'prev');
  assert.deepEqual(a.calls, [['setYear', 1454, { immediate: true }], ['sync']]);
  AC.prototype._atlasStep.call(a, 'next');
  assert.equal(a.calls.length, 2);
  const none = fakeApp();
  AC.prototype._atlasStep.call(none, 'prev');
  assert.equal(none.calls.length, 0);
});

test('wiring: #atlas-nav sits inside .atlas-intro between #atlas-play-era and #atlas-card; nav refreshed after each load', () => {
  const app = read('js/app.js');
  const start = app.indexOf('viewAtlas(q) {');
  const body = app.slice(start, app.indexOf('\n    }\n', start));
  const era = body.indexOf("id: 'atlas-play-era'");
  const nav = body.indexOf("id: 'atlas-nav'");
  const card = body.indexOf("id: 'atlas-card'");
  assert.ok(era > 0 && nav > era && card > nav, 'order era -> nav -> card');
  assert.match(body, /class: 'panel atlas-intro'/);
  assert.match(body, /id: `atlas-\$\{d\}-year`/);
  const load = app.slice(app.indexOf('async _loadAtlasEvents(year) {'));
  assert.match(load.slice(0, load.indexOf('\n    }\n')), /this\._renderAtlasNav\(res, from, to\);/);
  // Never on the map chrome: the map overlay markup in index.html has no atlas-nav.
  assert.ok(!read('index.html').includes('atlas-nav'));
});

test('css: .atlas-nav 2-column grid, buttons shrink (min-width 0) and wrap, text >= 12px', () => {
  const css = read('css/parchment.css');
  const block = css.slice(css.indexOf('.atlas-nav {'), css.indexOf('.atlas-step {') + 200);
  assert.match(block, /grid-template-columns: 1fr 1fr/);
  assert.match(block, /\.atlas-step \{[^}]*min-width: 0/);
  assert.match(block, /\.atlas-step \{[^}]*overflow-wrap: anywhere/);
  for (const m of block.matchAll(/font-size: (\d+)px/g)) assert.ok(Number(m[1]) >= 12, m[0]);
  // .btn keeps min-height: var(--tap) (44px), so the buttons stay >= 44px.
  assert.match(css, /--tap: 44px/);
});

test('mock /api/atlas/events: prev_year / next_year from the same liveEvent filter, null at both ends', async () => {
  const src = read('tests/mock/mock_core.js');
  const h = src.slice(src.indexOf("['GET', /^\\/api\\/atlas\\/events$/"));
  const body = h.slice(0, h.indexOf('}],'));
  assert.match(body, /const allVisible = fx\.bank\.items\.filter\(liveEvent\);/);
  assert.match(body, /prev_year = before\.length \? Math\.max\(\.\.\.before\) : null/);
  assert.match(body, /next_year = after\.length \? Math\.min\(\.\.\.after\) : null/);
  assert.match(body, /return ok\(\{ events, prev_year, next_year \}\);/);
});

test('copy: atlas_nav.* and og.page_pricing* in all 6 languages, same placeholders, no long dash or banned words', () => {
  const keys = {
    count_one: 'from,n,to', count_other: 'from,n,to', count_none: 'from,to', prev_tpl: 'year', next_tpl: 'year',
    prev_label: 'year', next_label: 'year', prev_none: '', next_none: '',
  };
  for (const l of LANGS) {
    for (const [k, v] of Object.entries(keys)) {
      const s = copy[l].atlas_nav[k];
      assert.ok(typeof s === 'string' && s.trim(), `${l} atlas_nav.${k}`);
      assert.equal(vars(s), v, `${l} atlas_nav.${k}`);
      assert.ok(!s.includes('—'), `${l} atlas_nav.${k}`);
    }
    assert.ok(copy[l].atlas_nav.prev_tpl.startsWith('←'), l);
    assert.ok(copy[l].atlas_nav.next_tpl.endsWith('→'), l);
    for (const k of ['page_pricing', 'page_pricing_desc']) {
      assert.ok(typeof copy[l].og[k] === 'string' && copy[l].og[k].trim(), `${l} og.${k}`);
      assert.ok(!copy[l].og[k].includes('—'), `${l} og.${k}`);
      assert.ok(!/\d/.test(copy[l].og[k]), `${l} og.${k}: no prices in the share card`);
    }
  }
  assert.ok(!/\b(only|first|best|most|least)\b/i.test(JSON.stringify([copy.en.atlas_nav, copy.en.og.page_pricing_desc])));
});

test('copy: btn_calendar de/fr/it shortened for one line at 390px; en/zh/es unchanged', () => {
  assert.equal(copy.de.result.btn_calendar, 'Countdown in den Kalender');
  assert.equal(copy.fr.result.btn_calendar, 'Compte à rebours dans l’agenda');
  assert.equal(copy.it.result.btn_calendar, 'Conto alla rovescia in agenda');
  assert.equal(copy.en.result.btn_calendar, 'Add trip countdown to calendar');
});

test('budgets: first screen <= 409,600 B (check_sizes)', () => {
  const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts/check_sizes.mjs')], { cwd: ROOT, encoding: 'utf8' });
  const m = /first screen: .* = (\d+) B/.exec(out);
  assert.ok(m, out);
  assert.ok(Number(m[1]) <= 409600, m[1]);
});
