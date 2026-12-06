// Pkg 3 (2.2-B): Wordle-style one-tap "copy result text" on the result page. The copied text is the existing
// result.share_text_tpl (title, emoji grid, score, challenge link) with the runtime-origin challenge URL carrying
// utm_source=share; copyText tries the async Clipboard API, then a hidden textarea + execCommand('copy').
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const S = load('js/share.js');
const brand = json('packs/_shared/brand.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PREVIEW = 'game-preview.example.workers.dev';
const LOCALES = { en: 'ui-copy.json', zh: 'ui-copy.zh.json', de: 'ui-copy.de.json', fr: 'ui-copy.fr.json', it: 'ui-copy.it.json', es: 'ui-copy.es.json' };
const copy = Object.fromEntries(Object.entries(LOCALES).map(([l, f]) => [l, json(`packs/italy/${f}`)]));
const get = (obj, key) => key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const NEW_KEYS = ['result.btn_copy_text', 'result.copied_short', 'result.copy_failed'];

function tFor(locale) {
  return (key, vars = {}) => {
    const tpl = get(copy[locale], key);
    assert.equal(typeof tpl, 'string', `${locale} ${key}`);
    return tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : k === 'brand' ? brand.name : m));
  };
}

function withLocation(href, fn) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'location');
  const saved = globalThis.location;
  globalThis.location = new URL(href);
  try { return fn(); } finally {
    if (had) globalThis.location = saved; else delete globalThis.location;
  }
}

function fakeDoc(execOk) {
  const doc = {
    selected: null,
    copied: null,
    body: {
      children: [],
      appendChild(el) { this.children.push(el); el.parentNode = this; },
      removeChild(el) { this.children = this.children.filter((c) => c !== el); el.parentNode = null; },
    },
    createElement(tag) {
      return {
        tag, value: '', attrs: {}, style: {}, parentNode: null,
        setAttribute(k, v) { this.attrs[k] = v; },
        focus() {},
        select() { doc.selected = this.value; },
        setSelectionRange() {},
      };
    },
    execCommand(cmd) {
      if (cmd !== 'copy' || !execOk) return false;
      doc.copied = doc.selected;
      return true;
    },
  };
  return doc;
}

test('copied text: score, emoji grid and a clickable preview-host challenge link with utm_source=share', () => {
  withLocation(`https://${PREVIEW}/daily`, () => {
    const url = S.challengeUrl(brand, 'AB12CD34', false, 'en');
    assert.equal(url, `https://${PREVIEW}/c/AB12CD34?utm_source=share`);
    const text = S.shareText(tFor('en'), { kindLabel: 'Daily 5', date: '2026-12-03', emoji: '🎯🟢🟡🟠🔴', total: 18432, max: 25000, url });
    const lines = text.split('\n');
    assert.ok(lines.includes('🎯🟢🟡🟠🔴'), text);
    assert.ok(lines.includes('18432/25000'), text);
    assert.equal(lines[lines.length - 1], url);
    assert.ok(!text.includes('{'), `unfilled placeholder: ${text}`);
  });
});

test('copyText: async Clipboard API first', async () => {
  const seen = [];
  const nav = { clipboard: { writeText: async (s) => { seen.push(s); } } };
  const doc = fakeDoc(true);
  assert.equal(await S.copyText('a\nb', nav, doc), 'copied');
  assert.deepEqual(seen, ['a\nb']);
  assert.equal(doc.copied, null, 'fallback not used');
});

test('copyText: writeText rejected or missing -> hidden textarea + execCommand(copy), removed afterwards', async () => {
  const nav = { clipboard: { writeText: async () => { throw new Error('NotAllowedError'); } } };
  const doc = fakeDoc(true);
  assert.equal(await S.copyText('score 1/2', nav, doc), 'copied');
  assert.equal(doc.copied, 'score 1/2');
  assert.equal(doc.body.children.length, 0);
  const doc2 = fakeDoc(true);
  assert.equal(await S.copyText('x', {}, doc2), 'copied');
  assert.equal(doc2.copied, 'x');
});

test('copyText: every path failing (or empty text) reports failed', async () => {
  const nav = { clipboard: { writeText: async () => { throw new Error('denied'); } } };
  const doc = fakeDoc(false);
  assert.equal(await S.copyText('x', nav, doc), 'failed');
  assert.equal(doc.body.children.length, 0);
  assert.equal(await S.copyText('', nav, fakeDoc(true)), 'failed');
  assert.equal(await S.copyText('x', {}, {}), 'failed');
});

test('new copy keys exist, non-empty and brand-free in all 6 languages; closed_note describes the archived replay', () => {
  for (const l of Object.keys(LOCALES)) {
    for (const k of NEW_KEYS) {
      const v = get(copy[l], k);
      assert.equal(typeof v, 'string', `${l} ${k}`);
      assert.ok(v.trim().length > 0, `${l} ${k} empty`);
      assert.ok(!v.toLowerCase().includes(String(brand.name).toLowerCase()), `${l} ${k} brand literal`);
    }
    assert.notEqual(get(copy[l], 'result.copied_short'), get(copy[l], 'result.btn_copy_text'), l);
    assert.ok(get(copy[l], 'challenge.closed_note').length > 0, l);
  }
  assert.match(get(copy.en, 'challenge.closed_note'), /^Archived challenge:/);
  assert.ok(!/new questions/i.test(get(copy.en, 'challenge.closed_note')));
});

test('result page wires the copy button first in the secondary row, with Copied! feedback and visible fallback', () => {
  const src = read('js/atlas_quiz.js');
  assert.match(src, /id: 'btn-copy-text', 'aria-live': 'polite'/);
  assert.match(src, /h\('div', \{ class: 'result-actions secondary-row' \}, copyBtn, share, poster\)/);
  assert.match(src, /await S\.copyText\(text\)/);
  assert.match(src, /t\(r === 'copied' \? 'result\.copied_short' : 'result\.copy_failed'\)/);
  assert.match(src, /id: 'result-copy-text', readonly: true/);
  assert.equal(typeof S.copyText, 'function');
});
