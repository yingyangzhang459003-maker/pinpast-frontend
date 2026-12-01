// V4 CP19b (R8-3c): era route names for /c/ OG card titles. Copy-only on the frontend side;
// the Worker reads them through worker/src/generated/og_copy.ts (npm run build:copy).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { json, ROOT } from './_load.mjs';

const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const KEYS = ['route_era_wars', 'route_era_risorgimento'];

const WANT = {
  // V4 CP20 (R9-4): en/de/fr/it/es values reworded for grammar; zh unchanged.
  en: ['the Italian Wars (1494–1559)', 'the Road to Unification (1848–1871)'],
  zh: ['意大利战争（1494–1559）', '意大利统一之路（1848–1871）'],
  de: ['den Italienischen Kriegen (1494–1559)', 'der Einigung Italiens (1848–1871)'],
  fr: ['les guerres d’Italie (1494–1559)', 'l’unité italienne (1848–1871)'],
  it: ['le Guerre d’Italia (1494–1559)', 'il Risorgimento (1848–1871)'],
  es: ['las Guerras Italianas (1494–1559)', 'la unificación italiana (1848–1871)'],
};

test('R8-3c: og.route_era_* exist in 6 languages, non-empty, en dash years, no em dash, no placeholders', () => {
  for (const l of LANGS) {
    KEYS.forEach((k, i) => {
      const v = copy[l].og[k];
      assert.equal(typeof v, 'string', `${l}.${k}`);
      assert.equal(v, WANT[l][i], `${l}.${k}`);
      assert.ok(v.trim().length > 0, `${l}.${k}`);
      assert.ok(!v.includes('\u2014'), `${l}.${k} em dash`);
      assert.ok(v.includes('–'), `${l}.${k} en dash`);
      assert.ok(!/\{\w+\}/.test(v), `${l}.${k} placeholder`);
    });
  }
});

test('R8-3c: generated og_copy.ts carries both era route names for every language', () => {
  const gen = path.join(ROOT, '..', 'worker', 'src', 'generated', 'og_copy.ts');
  if (!fs.existsSync(gen)) return; // frontend-only checkout: the Worker test (og.test.ts) covers it.
  const src = fs.readFileSync(gen, 'utf8');
  for (const l of LANGS) {
    for (const v of WANT[l]) assert.ok(src.includes(JSON.stringify(v).slice(1, -1)), `${l}: ${v}`);
  }
  assert.equal((src.match(/"route_era_wars"/g) || []).length, 6);
  assert.equal((src.match(/"route_era_risorgimento"/g) || []).length, 6);
});
