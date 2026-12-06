// V4 CP9: one localized public-URL outlet (share.publicUrl / challengeUrl / pride.askUrl / poster footer), no
// /zh/zh/ in duel links, /c/ recipient language banner, quest invite text, share de-dup, #result-next relay,
// stopName abbreviation dots and the CP9 copy keys in all 6 languages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const S = load('js/share.js');
const I18N = load('js/i18n.js');
const D = load('js/duel.js');
const C = load('js/chronicle.js');
const P = load('js/pride.js');
const brand = json('packs/_shared/brand.json');
const LANGS = ['', 'zh.', 'de.', 'fr.', 'it.', 'es.'];
const packs = Object.fromEntries(LANGS.map((l) => [l || 'en.', json(`packs/italy/ui-copy.${l}json`)]));

function withoutI18n(fn) {
  const saved = globalThis.PP_I18N;
  delete globalThis.PP_I18N;
  try { return fn(); } finally { globalThis.PP_I18N = saved; }
}

test('publicUrl: English bare, other locales prefixed, asset paths untouched', () => {
  assert.equal(S.publicUrl(brand, '/c/ABCDEFGH', false, 'en'), `https://${brand.domain}/c/ABCDEFGH`);
  assert.equal(S.publicUrl(brand, '/c/ABCDEFGH', false, 'zh'), `https://${brand.domain}/zh/c/ABCDEFGH`);
  assert.equal(S.publicUrl(brand, '/italy/daily', true, 'de'), `${brand.base_url_dev}/de/italy/daily`);
  assert.equal(S.publicUrl(brand, '/img/og/rome.png', false, 'zh'), `https://${brand.domain}/img/og/rome.png`);
  assert.equal(S.publicUrl(brand, '/zh/c/ABCDEFGH', false, 'fr'), `https://${brand.domain}/fr/c/ABCDEFGH`);
});

test('publicUrl without PP_I18N (node): explicit non-en lang still prefixes, default stays bare', () => {
  withoutI18n(() => {
    assert.equal(S.challengeUrl(brand, 'K7Q2M9XD', false), `https://${brand.domain}/c/K7Q2M9XD?utm_source=share`);
    assert.equal(S.challengeUrl(brand, 'K7Q2M9XD', false, 'es'), `https://${brand.domain}/es/c/K7Q2M9XD?utm_source=share`);
    assert.equal(S.localPath('/daily', 'en'), '/daily');
  });
});

test('challengeUrl follows the active UI language (PP_I18N.lang)', () => {
  const saved = I18N.lang;
  try {
    I18N.lang = 'zh';
    assert.equal(S.challengeUrl(brand, 'K7Q2M9XD', false), `https://${brand.domain}/zh/c/K7Q2M9XD?utm_source=share`);
    I18N.lang = 'en';
    assert.equal(S.challengeUrl(brand, 'K7Q2M9XD', false), `https://${brand.domain}/c/K7Q2M9XD?utm_source=share`);
  } finally { I18N.lang = saved; }
});

test('duel share link: localized challengeUrl base never yields /zh/zh/', () => {
  const t = (k, v) => (k === 'duel.share_link_tpl' ? v.url : k);
  for (const lang of ['en', 'zh', 'de', 'fr', 'it', 'es']) {
    // Same derivation as duel.js renderResult: strip /c/... from challengeUrl, then buildDuelShare adds /c/{code}.
    const base = S.challengeUrl(brand, 'ABCDEFGH', false, lang).replace(/\/c\/[^/]*$/, '');
    const text = D.buildDuelShare({ t, code: 'WXYZ2345', base, youTotal: 1, fromTotal: 2, outcome: 'win' });
    const prefix = lang === 'en' ? '' : `/${lang}`;
    assert.equal(text.split('\n').pop(), `https://${brand.domain}${prefix}/c/WXYZ2345`);
    assert.ok(!/\/([a-z]{2})\/\1\//.test(text), `${lang}: double prefix in ${text}`);
  }
});

test('pride.askUrl localizes every fallback and keeps en bare', () => {
  const app = { baseUrl: () => 'https://example.test' };
  assert.equal(P.askUrl(app, { code: 'ABCDEFGH' }, 'zh'), 'https://example.test/zh/c/ABCDEFGH');
  assert.equal(P.askUrl(app, { kind: 'quest', slug: 'city-rome' }, 'zh'), 'https://example.test/zh/q/city-rome');
  assert.equal(P.askUrl(app, { kind: 'countdown' }, 'zh'), 'https://example.test/zh/italy/daily');
  assert.equal(P.askUrl(app, { kind: 'daily' }, 'zh'), 'https://example.test/zh/daily');
  assert.equal(P.askUrl(app, { kind: 'daily' }, 'en'), 'https://example.test/daily');
});

test('share(): text that already holds the url is sent without a separate url field', async () => {
  let shared = null;
  const nav = { share: async (p) => { shared = p; } };
  assert.equal(await S.share({ text: 'Try this https://x.test/c/A', url: 'https://x.test/c/A' }, nav), 'shared');
  assert.deepEqual(shared, { text: 'Try this https://x.test/c/A' });
  await S.share({ text: 'no link', url: 'https://x.test/c/A' }, nav);
  assert.deepEqual(shared, { text: 'no link', url: 'https://x.test/c/A' });
});

test('suggestForChallenge: /c/ landings suggest the visitor language when it differs', () => {
  const f = I18N.suggestForChallenge;
  assert.equal(f('/zh/c/ABCDEFGH', 'pp_lang=de', ['zh-CN']), 'de');
  assert.equal(f('/zh/c/ABCDEFGH', '', ['de-DE', 'en']), 'de');
  assert.equal(f('/zh/c/ABCDEFGH', '', ['en-US']), 'en');
  assert.equal(f('/c/ABCDEFGH', '', ['zh-CN']), 'zh');
  assert.equal(f('/c/ABCDEFGH', '', ['ko-KR', 'en-US']), null);
  assert.equal(f('/zh/c/ABCDEFGH', 'pp_lang=zh', ['de-DE']), null);
  assert.equal(f('/zh/c/ABCDEFGH', '', ['de-DE'], true), null);
  assert.equal(f('/zh/daily', '', ['de-DE']), null);
  // Home contract unchanged.
  assert.equal(I18N.suggestFor('/c/ABCDEFGH', '', ['zh-CN']), null);
  // Switching keeps the /c/ route.
  assert.equal(I18N.localizePath('/zh/c/ABCDEFGH', 'en'), '/c/ABCDEFGH');
  assert.equal(I18N.localizePath('/zh/c/ABCDEFGH', 'de'), '/de/c/ABCDEFGH');
});

test('stopName: abbreviation dot kept ("St. Mark"), sentence stops still fall back', () => {
  const stop = (polity, lm) => ({ reveal: { card: { polity, landmark: lm ? { name: lm } : null } } });
  assert.equal(C.stopName(stop('St. Mark Republic', 'Basilica')), 'St. Mark Republic');
  assert.equal(C.stopName(stop('Republic of Venice', 'Basilica')), 'Republic of Venice');
  assert.equal(C.stopName(stop('Papal States.', 'Basilica')), 'Basilica');
  assert.equal(C.stopName(stop('Kingdom of Sicily. Ruled from Palermo', 'Cathedral')), 'Cathedral');
  assert.equal(C.stopName(stop('1494 Kingdom', 'Cathedral')), 'Cathedral');
  assert.equal(C.stopName({ reveal: { card: { polity: null, landmark: { name: 'Bargello' } } } }), 'Bargello');
});

test('nextRoute: next unlit city after the current one, then an era route', () => {
  assert.deepEqual(C.nextRoute(null, {}), { slug: 'city-rome', key: 'city_tpl', name: 'rome' });
  assert.equal(C.nextRoute('city-rome', {}).slug, 'city-florence');
  assert.equal(C.nextRoute('city-north', { 'city-rome': 1 }).slug, 'city-florence');
  const all = { 'city-rome': 1, 'city-florence': 1, 'city-venice': 1, 'city-south': 1, 'city-north': 1 };
  assert.deepEqual(C.nextRoute('city-north', all), { slug: 'italy-renaissance-wars', key: 'era_wars' });
  assert.deepEqual(C.nextRoute('italy-renaissance-wars', all), { slug: 'italy-risorgimento', key: 'era_risorgimento' });
  assert.equal(C.nextRoute('city-venice', { 'city-rome': 1, 'city-florence': 1, 'city-south': 1, 'city-north': 1 }).key, 'era_wars');
});

test('CP9 copy: generic invite has {url} only, result_next keys in 6 languages, polish applied', () => {
  for (const [l, d] of Object.entries(packs)) {
    const inv = d.challenge.invite_text_tpl;
    assert.deepEqual(inv.match(/\{\w+\}/g), ['{url}'], `${l} invite placeholders`);
    assert.ok(!/—|\d/.test(inv), `${l} invite has no dash or counts`);
    assert.deepEqual(Object.keys(d.result_next).sort(), ['city_tpl', 'era_risorgimento', 'era_wars', 'label']);
    assert.deepEqual(d.result_next.city_tpl.match(/\{\w+\}/g), ['{name}']);
  }
  assert.equal(packs['zh.'].chronicle.km_tpl, '{km} 公里');
  assert.match(packs['de.'].pride.ask_text_tpl, /^Hilf mir beim Raten/);
  assert.ok(!packs['fr.'].chronicle.summary_tpl.includes("'"));
  for (const l of ['de.', 'fr.', 'it.', 'es.']) assert.match(packs[l].pride.ask_text_tpl, /[“»]\.\s/, `${l} ask punctuation`);
});

test('#result-next lives in lazy chronicle.js, index.html untouched, chronicle.css <= 8 KB', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!html.includes('result-next'));
  assert.ok(fs.statSync(path.join(ROOT, 'css/chronicle.css')).size <= 8192);
  const src = fs.readFileSync(path.join(ROOT, 'js/chronicle.js'), 'utf8');
  assert.match(src, /renderNext\(app, q, result, before\);\s*renderStampBanner\(app, q, result, before\);/);
});
