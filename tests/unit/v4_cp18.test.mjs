// V4 CP18: R7-1 real route names (result h1 / share text / poster subtitle with shrink-to-fit),
// R7-3 non-en streak record wording, R7-4 played score on the /q list. 0 new copy keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { load, json, ROOT } from './_load.mjs';

const A = load('js/atlas_quiz.js');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const get = (o, k) => k.split('.').reduce((n, p) => (n == null ? n : n[p]), o);
const fill = (s, v) => String(s).replace(/\{([a-z_]+)\}/g, (m, k) => (v && v[k] !== undefined ? String(v[k]) : m));
const tr = (lang) => (k, v) => {
  const s = get(copy[lang], k);
  assert.equal(typeof s, 'string', `${lang} ${k} missing`);
  return fill(s, v);
};
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const SUPERLATIVE_RE = /\b(first|largest|biggest|greatest|only|oldest|earliest|newest|tallest|longest|finest|best|worst|most|least)\b/i;

// ---------- R7-1: kindLabel ----------
test('kindLabel: daily / countdown / warmup unchanged, unknown quest falls back to result.kind.quest', () => {
  for (const lang of ['en', 'zh']) {
    const t = tr(lang);
    assert.equal(A.kindLabel({ kind: 'daily', slug: null }, t), t('result.kind.daily5'));
    assert.equal(A.kindLabel({ kind: 'countdown', slug: null }, t), t('result.kind.countdown'));
    assert.equal(A.kindLabel({ kind: 'quest', slug: 'italy-warmup' }, t), t('result.kind.warmup'));
    assert.equal(A.kindLabel({ kind: 'quest', slug: 'italy-unknown' }, t), t('result.kind.quest'));
    assert.equal(A.kindLabel({ kind: 'quest', slug: 'city-atlantis' }, t), t('result.kind.quest'));
    assert.equal(A.kindLabel({ kind: 'quest', slug: null }, t), t('result.kind.quest'));
  }
  assert.equal(A.kindLabel({ kind: 'daily' }, tr('en')), 'Daily 5');
  assert.equal(A.kindLabel({ kind: 'quest', slug: 'italy-warmup' }, tr('zh')), get(copy.zh, 'result.kind.warmup'));
});

test('kindLabel: 5 City Blitz routes + 2 era routes name the real route (en + zh)', () => {
  const en = tr('en');
  const zh = tr('zh');
  assert.equal(A.kindLabel({ kind: 'quest', slug: 'city-venice' }, en), 'City Blitz: Venice');
  assert.equal(A.kindLabel({ kind: 'quest', slug: 'city-venice' }, zh), '城市闪击：威尼斯');
  for (const city of ['rome', 'florence', 'venice', 'south', 'north']) {
    for (const [lang, t] of [['en', en], ['zh', zh]]) {
      const got = A.kindLabel({ kind: 'quest', slug: `city-${city}` }, t);
      assert.equal(got, t('og.route_city_tpl', { city: t(`blitz.name.${city}`) }));
      assert.ok(!got.includes('{'), `${lang} ${city}: ${got}`);
      assert.notEqual(got, t('result.kind.quest'));
    }
  }
  assert.equal(A.kindLabel({ kind: 'quest', slug: 'italy-renaissance-wars' }, en), 'The Italian Wars (1494–1559)');
  assert.equal(A.kindLabel({ kind: 'quest', slug: 'italy-risorgimento' }, en), en('og.page_era_risorgimento'));
  assert.equal(A.kindLabel({ kind: 'quest', slug: 'italy-renaissance-wars' }, zh), '意大利战争（1494–1559）');
  assert.equal(A.kindLabel({ kind: 'quest', slug: 'italy-risorgimento' }, zh), zh('og.page_era_risorgimento'));
});

test('kindLabel: the mixin delegates to the pure function; exported to module and window', () => {
  const src = read('js/atlas_quiz.js');
  assert.match(src, /_kindLabel\(\) \{\s*return kindLabel\(this\.challenge, t\);\s*\}/);
  assert.match(src, /window\.PP_kindLabel = kindLabel;/);
  assert.equal(typeof A.kindLabel, 'function');
  // duel.js keeps its own era map (CP19 R8-3b) and never calls PP_kindLabel (lazy-load order).
  assert.ok(!read('js/duel.js').includes('PP_kindLabel'));
});

// ---------- R7-1: poster ----------
function fakeCanvas(fonts) {
  const state = { font: '' };
  const ctx = new Proxy({
    measureText: (s) => {
      const px = Number((/(\d+)px/.exec(state.font) || [0, 22])[1]);
      return { width: String(s).length * px * 0.55 };
    },
    createLinearGradient: () => ({ addColorStop() {} }),
    fillText: (s) => { fonts.push([String(s), state.font]); },
  }, {
    get(target, k) {
      if (k in target) return target[k];
      if (k === 'font') return state.font;
      return () => {};
    },
    set(target, k, v) { if (k === 'font') state.font = v; else target[k] = v; return true; },
  });
  return { width: 0, height: 0, getContext: () => ctx, ctx };
}

function posterSandbox(lang) {
  const sandbox = {
    console, Promise, setTimeout, clearTimeout, Math, JSON, Number, String, Array, Object, Map, Set, RegExp,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    PP_COPY: { t: tr(lang) },
    PP_SHARE: { reconcile: (e) => e },
    PP_PACK: { polities: async () => ({ fc: { features: [] } }) },
    PP_Projector: { fitBounds: () => ({ toScreen: () => [10, 10] }) },
    document: { createElement: () => fakeCanvas([]) },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('js/quiz_poster.js'), sandbox);
  return sandbox;
}

const ctrlFor = (lang, kind, slug, withLabel) => {
  const challenge = {
    kind, slug, date: '2026-12-01', finished: true, items: [], reveals: [],
    result: { run_id: `quest:${slug}`, challenge_code: 'ABCDEFGH', total: 4000, max: 5000, rank_index: 3, emoji: '🟩🟩🟨🟩🟩', kms: [], atlas_year: 1500 },
  };
  const ctrl = { brand: { name: 'Brandname', domain: 'example.test' }, pack: { id: 'italy', name_key: 'pack.italy.name', emoji: [], bounds: [6, 36, 19, 47] }, challenge };
  if (withLabel) ctrl._kindLabel = () => A.kindLabel(challenge, tr(lang));
  return ctrl;
};

test('poster buildPosterData: quest + _kindLabel → real route; daily or a stub without _kindLabel → pack name', () => {
  const sb = posterSandbox('en');
  const P = sb.PP_QuizPoster;
  assert.equal(P.buildPosterData(ctrlFor('en', 'quest', 'city-venice', true)).packName, 'City Blitz: Venice');
  assert.equal(P.buildPosterData(ctrlFor('en', 'quest', 'italy-renaissance-wars', true)).packName, 'The Italian Wars (1494–1559)');
  const pack = tr('en')('pack.italy.name');
  assert.equal(P.buildPosterData(ctrlFor('en', 'quest', 'city-venice', false)).packName, pack);
  assert.equal(P.buildPosterData(ctrlFor('en', 'daily', null, true)).packName, pack);
  assert.equal(P.buildPosterData(ctrlFor('en', 'countdown', null, true)).packName, pack);
});

test('poster drawHeader: subtitle 22px when it fits, shrinks 1px at a time to fit POSTER_W - 96, never below 14px', () => {
  const cases = [['en', 'city-venice'], ['de', 'italy-renaissance-wars'], ['fr', 'italy-risorgimento'], ['es', 'italy-risorgimento'], ['de', 'city-south']];
  for (const [lang, slug] of cases) {
    const sb = posterSandbox(lang);
    const P = sb.PP_QuizPoster;
    const data = P.buildPosterData(ctrlFor(lang, 'quest', slug, true));
    const fonts = [];
    const c = fakeCanvas(fonts);
    P.drawHeader(c.ctx, data);
    const sub = tr(lang)('poster.subtitle_tpl', { pack: data.packName, date: data.date });
    const row = fonts.find(([s]) => s === sub);
    assert.ok(row, `${lang} subtitle drawn`);
    const px = Number(/(\d+)px/.exec(row[1])[1]);
    assert.ok(px >= 14 && px <= 22, `${lang} ${px}px`);
    const fits = (size) => sub.length * size * 0.55 <= P.POSTER_W - 96;
    if (fits(22)) assert.equal(px, 22, `${lang} ${slug}`);
    else assert.ok(px === 14 || (fits(px) && !fits(px + 1)), `${lang} ${slug} ${px}px`);
  }
  // A long de-style route label (too wide at 22px under the test metric) shrinks but stays >= 14px.
  {
    const P = posterSandbox('de').PP_QuizPoster;
    const fonts = [];
    const packName = 'Die Italienischen Kriege zwischen Frankreich und Habsburg (1494–1559)';
    P.drawHeader(fakeCanvas(fonts).ctx, { brand: { name: 'B' }, packName, date: '2026-12-01' });
    const px = Number(/(\d+)px/.exec(fonts.find(([s]) => s.startsWith('Die Italienischen'))[1])[1]);
    assert.ok(px < 22 && px >= 14, `${px}px`);
    assert.ok((packName.length + 13) * px * 0.55 <= P.POSTER_W - 96);
  }
  // A pathological label stops at the 14px floor.
  const P = posterSandbox('en').PP_QuizPoster;
  const fonts = [];
  P.drawHeader(fakeCanvas(fonts).ctx, { brand: { name: 'B' }, packName: 'x'.repeat(200), date: '2026-12-01' });
  assert.match(fonts.find(([s]) => s.startsWith('xxx'))[1], /^14px /);
});

test('poster render: lastRenderInfo shape unchanged (750×1000, no QR layer)', async () => {
  const sb = posterSandbox('en');
  const ctrl = ctrlFor('en', 'quest', 'city-venice', true);
  await sb.PP_QuizPoster.render(ctrl, { canvas: fakeCanvas([]) });
  const info = JSON.parse(JSON.stringify(sb.PP_QuizPoster.lastRenderInfo));
  assert.equal(info.width, 750);
  assert.equal(info.height, 1000);
  assert.deepEqual(info.layers, ['parchment', 'header', 'map', 'rank', 'emoji', 'seal', 'footer-link']);
  assert.equal(info.variant, 'readiness');
  assert.ok(!info.layers.some((l) => /qr/i.test(l)));
});

// ---------- R7-3 ----------
test('R7-3: pride.streak_best_tpl in 6 languages: {n} only, record wording, no em dash, fr space before colon, lint-clean', () => {
  const want = {
    en: 'Daily 5 streak record: {n} days',
    zh: '每日 5 题连胜纪录：{n} 天',
    de: 'Serien-Rekord beim Tages-5er: {n} Tage',
    fr: 'Record de série au 5 du jour : {n} jours',
    it: 'Record di serie nella Sfida da 5: {n} giorni',
    es: 'Récord de racha en el Reto de 5: {n} días',
  };
  for (const l of LANGS) {
    const s = copy[l].pride.streak_best_tpl;
    assert.equal(s, want[l], l);
    assert.deepEqual([...s.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]), ['n'], l);
    assert.ok(!s.includes('—'), l);
    assert.ok(!SUPERLATIVE_RE.test(s), l);
    assert.ok(!/最佳|Meilleure|Miglior|Mejor|Beste/.test(s), l);
  }
  assert.match(copy.fr.pride.streak_best_tpl, / : /);
  // ritual.pb_tpl is out of scope and stays as it was.
  assert.ok(copy.zh.ritual.pb_tpl.startsWith('刷新个人最佳'));
});

// ---------- R7-4 ----------
test('R7-4: /q rows show blitz.played_tpl only for integer played_total; parchment.css pill >= 12px', () => {
  const src = read('js/app.js');
  const body = src.slice(src.indexOf('async viewQuestList()'), src.indexOf('async viewQuest('));
  assert.match(body, /Number\.isInteger\(q\.played_total\) \? h\('span', \{ class: 'quest-played', 'data-score': String\(q\.played_total\) \}, t\('blitz\.played_tpl', \{ score: q\.played_total \}\)\) : null/);
  assert.ok(body.indexOf("'quest-meta'") < body.indexOf("'quest-played'"));
  assert.ok(body.indexOf("'quest-played'") < body.indexOf("'quest-unlock'"));
  const rule = read('css/parchment.css').split('\n').find((l) => l.startsWith('.quest-played {'));
  assert.ok(rule, 'rule exists');
  const px = Number(/font-size: (\d+)px/.exec(rule)[1]);
  assert.ok(px >= 12, `${px}px`);
  for (const d of ['justify-self: end', 'white-space: nowrap', 'border-radius: 999px']) assert.ok(rule.includes(d), d);
  for (const l of LANGS) assert.ok(get(copy[l], 'blitz.played_tpl').includes('{score}'), l);
});

// ---------- budgets ----------
test('CP18 budgets: first screen <= 409600 B; quiz_poster.js stays lazy-free of new files', () => {
  const idx = read('index.html');
  const assets = [...idx.matchAll(/(?:src|href)="(\/[^"?#]+\.(?:js|css))"/g)].map((m) => m[1]);
  const total = Buffer.byteLength(idx) + assets.reduce((s, a) => s + fs.statSync(path.join(ROOT, a.slice(1))).size, 0);
  assert.ok(total <= 409600, `first screen ${total} B`);
  for (const lazy of ['/css/pride.css', '/js/pride.js', '/css/duel.css']) assert.ok(!idx.includes(lazy), lazy);
});
