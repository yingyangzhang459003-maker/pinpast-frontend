// V3 i18n: locale resolution, URL prefixes, plural rules, English fallback, polity display names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, json } from './_load.mjs';

const I18N = load('js/i18n.js');
const COPY = load('js/core/copy.js');
const LABELS = load('js/map_labels.js');
const en = json('packs/italy/ui-copy.json');

const quiet = (fn) => {
  const e = console.error;
  const w = console.warn;
  console.error = () => {};
  console.warn = () => {};
  try { return fn(); } finally { console.error = e; console.warn = w; }
};

test('LOCALES / RESERVED shape', () => {
  assert.deepEqual(Object.keys(I18N.LOCALES), ['en', 'zh', 'de', 'fr', 'it', 'es']);
  assert.equal(I18N.LOCALES.zh.label, '简体中文');
  assert.equal(I18N.LOCALES.en.tier, 'official');
  assert.equal(I18N.LOCALES.zh.tier, 'official');
  for (const l of ['de', 'fr', 'it', 'es']) assert.equal(I18N.LOCALES[l].tier, 'beta');
  assert.deepEqual(I18N.RESERVED, ['ko', 'ja', 'pt']);
  assert.equal(I18N.htmlLang('zh'), 'zh-Hans');
  assert.equal(I18N.htmlLang('de'), 'de');
});

test('resolve: URL prefix beats cookie beats en; reserved / unknown ignored', () => {
  assert.equal(I18N.resolve('/zh/daily', 'pp_lang=de'), 'zh');
  assert.equal(I18N.resolve('/fr', ''), 'fr');
  assert.equal(I18N.resolve('/daily', 'a=1; pp_lang=de'), 'de');
  assert.equal(I18N.resolve('/daily', ''), 'en');
  assert.equal(I18N.resolve('/ja/daily', 'pp_lang=ko'), 'en');
  assert.equal(I18N.resolve('/italy', 'pp_lang=xx'), 'en');
  assert.equal(I18N.resolve('/it', ''), 'it'); // /it is the Italian prefix, not the /italy route
  assert.equal(I18N.resolve('/italy/daily', ''), 'en');
});

test('stripPrefix / localizePath round-trip, query and hash kept, assets untouched', () => {
  assert.equal(I18N.stripPrefix('/zh/daily'), '/daily');
  assert.equal(I18N.stripPrefix('/zh'), '/');
  assert.equal(I18N.stripPrefix('/zh/'), '/');
  assert.equal(I18N.stripPrefix('/zh?x=1'), '/?x=1');
  assert.equal(I18N.stripPrefix('/italy'), '/italy');
  assert.equal(I18N.stripPrefix('/it/italy'), '/italy');
  assert.equal(I18N.localizePath('/daily?c=AB12CD34#x', 'zh'), '/zh/daily?c=AB12CD34#x');
  assert.equal(I18N.localizePath('/', 'de'), '/de/');
  assert.equal(I18N.localizePath('/zh/q/italy-warmup', 'en'), '/q/italy-warmup');
  assert.equal(I18N.localizePath('/zh/q/italy-warmup', 'fr'), '/fr/q/italy-warmup');
  assert.equal(I18N.localizePath('/api/daily', 'zh'), '/api/daily');
  assert.equal(I18N.localizePath('/pages/privacy.html', 'zh'), '/pages/privacy.html');
  assert.equal(I18N.localizePath('https://example.org/x', 'zh'), 'https://example.org/x');
  assert.equal(I18N.localizePath('//evil.example/x', 'zh'), '//evil.example/x');
});

test('withLang: only /api/ and only for non-English', () => {
  assert.equal(I18N.withLang('/api/daily?date=2026-11-30', 'zh'), '/api/daily?date=2026-11-30&lang=zh');
  assert.equal(I18N.withLang('/api/session', 'de'), '/api/session?lang=de');
  assert.equal(I18N.withLang('/api/session', 'en'), '/api/session');
  assert.equal(I18N.withLang('/packs/italy/pack.json', 'zh'), '/packs/italy/pack.json');
  assert.equal(I18N.withLang('/api/x?lang=fr', 'zh'), '/api/x?lang=fr');
});

test('suggestFor: first visit to / only, no cookie, not dismissed, first supported browser language', () => {
  assert.equal(I18N.suggestFor('/', '', ['zh-CN', 'en']), 'zh');
  assert.equal(I18N.suggestFor('/', '', ['ja-JP', 'de-DE']), 'de');
  assert.equal(I18N.suggestFor('/', '', ['en-US', 'zh-CN']), null);
  assert.equal(I18N.suggestFor('/daily', '', ['zh-CN']), null);
  assert.equal(I18N.suggestFor('/', 'pp_lang=en', ['zh-CN']), null);
  assert.equal(I18N.suggestFor('/', '', ['zh-CN'], true), null);
  assert.equal(I18N.suggestFor('/', '', ['ko-KR', 'pt-BR']), null);
});

test('PluralRules: en one/other, zh other, fr 0 and 1 → one', () => {
  const dict = { meta: { schema: 'copy/1', locale: 'x' }, d: { n_one: 'ONE {n}', n_other: 'OTHER {n}' } };
  COPY.load(dict, {}, { lang: 'en' });
  assert.equal(COPY.t('d.n', { n: 1 }), 'ONE 1');
  assert.equal(COPY.t('d.n', { n: 0 }), 'OTHER 0');
  assert.equal(COPY.t('d.n', { n: 2 }), 'OTHER 2');
  COPY.load(dict, {}, { lang: 'zh' });
  assert.equal(COPY.t('d.n', { n: 1 }), 'OTHER 1');
  COPY.load(dict, {}, { lang: 'fr' });
  assert.equal(COPY.t('d.n', { n: 0 }), 'ONE 0');
  assert.equal(COPY.t('d.n', { n: 1 }), 'ONE 1');
  assert.equal(COPY.t('d.n', { n: 2 }), 'OTHER 2');
  // A category the dict lacks (e.g. fr "many") falls to _other.
  assert.equal(COPY.t('d.n', { n: 1000000 }), 'OTHER 1000000');
  assert.equal(COPY.pluralCategory('fr', 0), 'one');
});

test('missing key in current language falls back to English and is recorded; absent everywhere → ⟦key⟧', () => {
  const zh = { meta: { schema: 'copy/1', locale: 'zh' }, nav: { home: '首页' } };
  quiet(() => {
    COPY.load(zh, { brand: 'B' }, { fallback: en, lang: 'zh' });
    assert.equal(COPY.t('nav.home'), '首页');
    assert.equal(COPY.t('nav.back'), en.nav.back);
    assert.equal(COPY.t('countdown.days_left', { n: 1 }), '1 day until departure');
    assert.equal(COPY.t('nope.key'), '⟦nope.key⟧');
  });
  assert.deepEqual(COPY.fallbacks, ['nav.back', 'countdown.days_left']);
  assert.deepEqual(COPY.missing, ['nope.key']);
  assert.equal(COPY.has('nav.back'), true);
  // Positional form load(dict, fallbackDict, lang).
  quiet(() => COPY.load(zh, en, 'zh'));
  assert.equal(COPY.lang, 'zh');
  assert.equal(quiet(() => COPY.t('nav.back')), en.nav.back);
  // V1 form still works.
  COPY.load(en, { brand: 'B' });
  assert.equal(COPY.lang, 'en');
  assert.equal(COPY.fallback, null);
});

test('fork(): independent dictionary for the suggestion banner', () => {
  COPY.load(en, {});
  const C = COPY.fork();
  C.load({ meta: { schema: 'copy/1', locale: 'de' }, i18n: { banner_dismiss: 'Nein danke' } }, {}, { fallback: en, lang: 'de' });
  assert.equal(C.t('i18n.banner_dismiss'), 'Nein danke');
  assert.equal(COPY.t('i18n.banner_dismiss'), en.i18n.banner_dismiss);
});

test('polityName: localized from polity-names.json, falls back to the Cliopatria name', () => {
  const fixture = {
    meta: { schema: 'polity-names/1', langs: ['en', 'zh', 'de', 'fr', 'it', 'es'] },
    names: {
      'Republic of Venice': { qid: 'Q4948', en: 'Republic of Venice', zh: '威尼斯共和国', de: 'Republik Venedig', fr: '', it: 'Repubblica di Venezia', es: 'República de Venecia' },
      '(Papal States)': { qid: 'Q170174', en: 'Papal States', zh: '教宗国' },
    },
  };
  const prev = I18N.polityNames;
  I18N.polityNames = fixture;
  try {
    assert.equal(I18N.polityName('Republic of Venice', 'zh'), '威尼斯共和国');
    assert.equal(I18N.polityName('Republic of Venice', 'fr'), 'Republic of Venice'); // empty → English
    assert.equal(I18N.polityName('Duchy of Nowhere', 'zh'), 'Duchy of Nowhere');
    I18N.lang = 'zh';
    globalThis.PP_I18N = I18N;
    assert.equal(LABELS.displayName('(Papal States)'), '教宗国');
    assert.equal(LABELS.displayName('(Unknown Land)'), 'Unknown Land');
  } finally {
    I18N.polityNames = prev;
    I18N.lang = 'en';
  }
  assert.equal(LABELS.displayName('(Papal States)'), 'Papal States');
});

test('real polity-names.json (when present) follows the schema', () => {
  let pn;
  try { pn = json('packs/italy/polity-names.json'); } catch (_) { return; }
  assert.equal(pn.meta.schema, 'polity-names/1');
  const [k, rec] = Object.entries(pn.names)[0];
  assert.equal(typeof k, 'string');
  for (const l of ['en', 'zh', 'de', 'fr', 'it', 'es']) assert.equal(typeof rec[l], 'string');
});
