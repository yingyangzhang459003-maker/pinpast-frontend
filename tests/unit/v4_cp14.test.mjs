// V4 CP14: /italy?e= deep link + #atlas-copy-link (B3), passport share + done-stamp replay links (B2).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const P = load('js/pride.js');
const S = load('js/share.js');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const get = (o, k) => k.split('.').reduce((n, p) => (n == null ? n : n[p]), o);
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');
const fill = (s, v) => String(s).replace(/\{([a-z_]+)\}/g, (_, k) => (v && v[k] !== undefined ? String(v[k]) : `{${k}}`));
const tr = (lang) => (k, v) => fill(get(copy[lang], k), v);

const KEYS = {
  'atlas_share.copy_btn': '',
  'atlas_share.text_tpl': 'title,url,year',
  'pride.passport_share_btn': '',
  'pride.passport_share_tpl': 'brand,done,n,url,who',
  'pride.stamp_replay_tpl': 'name',
};

test('CP14 copy: 5 keys in all 6 languages, same placeholders, no em dash', () => {
  for (const l of LANGS) {
    for (const [k, want] of Object.entries(KEYS)) {
      const s = get(copy[l], k);
      assert.equal(typeof s, 'string', `${l} ${k}`);
      assert.ok(s.trim().length > 0, `${l} ${k}`);
      assert.equal(vars(s), want, `${l} ${k}`);
      assert.ok(!s.includes('—'), `${l} ${k} em dash`);
    }
  }
  assert.equal(get(copy.en, 'atlas_share.copy_btn'), 'Copy link to this moment');
  assert.equal(get(copy.zh, 'atlas_share.copy_btn'), '复制这一刻的地图链接');
});

test('passportShareText: alias prefix "alias · " or empty', () => {
  const url = 'https://example.test/';
  assert.equal(P.passportShareText(tr('en'), { alias: 'The Doge', done: 2, n: 6, url }),
    'The Doge · {brand} city passport: 2/6 stamps. Start yours: https://example.test/');
  assert.equal(P.passportShareText(tr('en'), { alias: '', done: 1, n: 6, url }),
    '{brand} city passport: 1/6 stamps. Start yours: https://example.test/');
  assert.equal(P.passportShareText(tr('zh'), { alias: null, done: 1, n: 6, url }),
    '{brand} 意大利集邮护照：1/6 枚印章。来开启你的一本：https://example.test/');
});

// Minimal DOM for fillPassport (app.h builds plain objects).
function fakeEl(tag, attrs, kids) {
  const el = { tag, attrs: {}, children: [], textContent: '', onclick: null,
    append(...xs) { for (const x of xs) if (x !== null && x !== undefined && x !== '') this.children.push(x); } };
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'onclick') el.onclick = v;
    else if (v !== null && v !== undefined) el.attrs[k] = v;
  }
  el.append(...kids.flat());
  return el;
}
const walk = (el, f, out = []) => { if (el && typeof el === 'object') { if (f(el)) out.push(el); (el.children || []).forEach((c) => walk(c, f, out)); } return out; };
const byId = (el, id) => walk(el, (x) => x.attrs && x.attrs.id === id)[0];

function render(done, profile) {
  globalThis.PP_COPY = { t: tr('en') };
  const app = { h: (tag, attrs, ...kids) => fakeEl(tag, attrs, kids), baseUrl: () => 'https://example.test', _profile: profile, toast: () => {} };
  const card = fakeEl('section', {}, []);
  card.textContent = '';
  const rows = P.STAMPS.map((slug, i) => ({ slug, key: slug === 'italy-warmup' ? 'warmup' : slug.slice(5), done: i < done }));
  P.fillPassport(app, card, rows);
  return { app, card };
}

test('fillPassport: no #passport-share at 0/6', () => {
  const { card } = render(0, null);
  assert.equal(byId(card, 'passport-share'), undefined);
  delete globalThis.PP_COPY;
});

test('fillPassport: 1/6 shows #passport-share; done stamp links /q/{slug} with replay aria-label; share text', async () => {
  const { card } = render(2, { alias_id: 7, figurine: null, home_city: null });
  const btn = byId(card, 'passport-share');
  assert.ok(btn);
  assert.equal(btn.children[0], 'Share passport');
  const links = walk(card, (x) => x.tag === 'a');
  assert.equal(links.length, 6, 'done and todo stamps are links');
  const rome = byId(card, 'stamp-rome').children[0];
  assert.equal(rome.attrs.href, '/q/city-rome');
  assert.match(rome.attrs.class, /is-done/);
  assert.ok(rome.attrs['aria-label'].includes('Replay '), rome.attrs['aria-label']);
  assert.ok(rome.attrs['aria-label'].endsWith('to beat your score'));
  const todo = byId(card, 'stamp-florence').children[0];
  assert.doesNotMatch(todo.attrs['aria-label'], /Replay/);
  const copied = [];
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (s) => { copied.push(s); } } }, configurable: true });
  const prevShare = globalThis.PP_SHARE;
  globalThis.PP_SHARE = S;
  try {
    await btn.onclick();
    const alias = get(copy.en, 'pride.aliases.a7');
    assert.deepEqual(copied, [`${alias} · {brand} city passport: 2/6 stamps. Start yours: https://example.test/`]);
  } finally {
    if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
    else delete globalThis.navigator;
    if (prevShare) globalThis.PP_SHARE = prevShare;
    else delete globalThis.PP_SHARE;
    delete globalThis.PP_COPY;
  }
});

test('B3 wiring: app.js reads ?e= with a strict id regex, focuses the pin, and drops unknown ids', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const m = /const ATLAS_E_RE = (\/.+\/);/.exec(src);
  assert.ok(m);
  const re = new Function(`return ${m[1]}`)();
  for (const ok of ['ita-00001', 'itv-01234', 'fx-012']) assert.ok(re.test(ok), ok);
  for (const bad of ['bad', 'ita-1', 'ITA-00001', 'ita-00001<x', '../x', 'ita-000001', '']) assert.ok(!re.test(bad), bad);
  assert.match(src, /id: 'atlas-copy-link'/);
  assert.match(src, /classList\.toggle\('is-focus'/);
  assert.match(src, /q\.delete\('e'\)/);
  const css = fs.readFileSync(path.join(ROOT, 'css/parchment.css'), 'utf8');
  assert.match(css, /\.event-pin-g\.is-focus \.event-pin/);
  assert.match(css, /\.atlas-copy-link \{[^}]*min-height: 44px/);
});
