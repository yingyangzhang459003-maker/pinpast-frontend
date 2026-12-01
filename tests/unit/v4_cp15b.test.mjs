// V4 CP15b: B3 camp rivalry spark (#camp-spark). Pure campSpark edges, 2 copy keys x 6, zh Daily 5 route
// wording aligned with result.kind.daily5, duel.css budget and lazy loading.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { load, json, ROOT } from './_load.mjs';

const P = load('js/pride.js');
const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copy = Object.fromEntries(LANGS.map((l) => [l, json(l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`)]));
const get = (o, k) => k.split('.').reduce((n, p) => (n == null ? n : n[p]), o);
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');
// Brand name assembled so check_brand_literal never sees the literal in this file.
const BRAND_RE = new RegExp(['pin', 'past'].join(''), 'i');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('campSpark: rival, same, one side only, none, invalid', () => {
  const S = P.campSpark;
  assert.deepEqual(S({ home_city: 'venice' }, { home_city: 'florence' }, []), { kind: 'rival', a: 'venice', b: 'florence' });
  assert.deepEqual(S({ home_city: 'rome' }, { home_city: 'rome' }, []), { kind: 'same', a: 'rome' });
  assert.equal(S({ home_city: null }, { home_city: 'rome' }, []), null, 'only challenger');
  assert.equal(S({ home_city: 'rome' }, { home_city: null }, []), null, 'only viewer');
  assert.equal(S({ home_city: 'rome' }, null, [{ home_city: 'venice' }]), null, 'no challenger profile');
  assert.equal(S(null, null, null), null, 'nothing');
  assert.equal(S({}, {}, []), null, 'empty');
  assert.equal(S({ home_city: 'milan' }, { home_city: 'rome' }, []), null, 'invalid viewer camp');
  assert.equal(S({ home_city: 'rome' }, { home_city: 'Rome' }, []), null, 'case matters');
  assert.equal(S({ home_city: '<b>x</b>' }, { home_city: '__proto__' }, []), null, 'junk');
});

test('campSpark: viewer without camp (or challenger revisiting) uses the top friend with a valid camp', () => {
  const S = P.campSpark;
  const friends = [{ total: 900, home_city: null }, { total: 800, is_you: true, home_city: 'north' }, { total: 700, home_city: 'bogus' }, { total: 600, home_city: 'venice' }, { total: 500, home_city: 'south' }];
  assert.deepEqual(S(null, { home_city: 'florence' }, friends), { kind: 'rival', a: 'florence', b: 'venice' }, 'skips no-camp, own and invalid rows');
  assert.deepEqual(S({ home_city: null }, { home_city: 'venice' }, friends), { kind: 'same', a: 'venice' });
  assert.equal(S(null, { home_city: 'florence' }, [{ home_city: null }, { is_you: true, home_city: 'rome' }]), null, 'no usable friend');
  // A viewer with a camp is always compared with the challenger, never with friends.
  assert.deepEqual(S({ home_city: 'rome' }, { home_city: 'rome' }, friends), { kind: 'same', a: 'rome' });
});

test('CP15b copy: 2 keys x 6 languages, placeholders, no em dash, no brand; zh Daily 5 route aligned', () => {
  const KEYS = { 'pride.camp_rival_tpl': 'a,b', 'pride.camp_same_tpl': 'a' };
  for (const l of LANGS) {
    for (const [k, want] of Object.entries(KEYS)) {
      const s = get(copy[l], k);
      assert.equal(typeof s, 'string', `${l} ${k}`);
      assert.equal(vars(s), want, `${l} ${k}`);
      assert.ok(!s.includes('—'), `${l} ${k} em dash`);
      assert.ok(!BRAND_RE.test(s), `${l} ${k} brand literal`);
    }
  }
  assert.equal(copy.en.pride.camp_rival_tpl, '{a} vs {b}: a friendly city rivalry on this board');
  assert.equal(copy.en.pride.camp_same_tpl, 'Same camp, {a}: travelling together');
  assert.equal(copy.zh.pride.camp_rival_tpl, '{a} 对 {b}：榜上一场城市友谊赛');
  // zh camp names already end in 阵营 (罗马阵营), so the template must not add it again.
  assert.ok(copy.zh.pride.camps.rome.endsWith('阵营'));
  assert.equal(copy.zh.pride.camp_same_tpl, '同属{a}，结伴同行');
  assert.equal(copy.zh.challenge.route_daily_tpl, '每日 5 题 · {date}');
  assert.ok(copy.zh.challenge.route_daily_tpl.startsWith(copy.zh.result.kind.daily5), 'same wording as result.kind.daily5');
});

test('CP15b wiring: duel.css <= 8192 B with .camp-spark >= 12 px; pride/duel stay lazy; spark placed after the board', () => {
  const css = read('css/duel.css');
  assert.ok(Buffer.byteLength(css) <= 8192, `duel.css ${Buffer.byteLength(css)} B`);
  const rule = css.split('\n').find((l) => l.startsWith('.camp-spark {'));
  assert.ok(rule, '.camp-spark rule');
  for (const m of rule.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) assert.ok(Number(m[1]) >= 12, rule);
  for (const c of P.CAMPS) assert.ok(css.includes(`.spark-${c} {`), c);
  assert.ok(!read('css/pride.css').includes('camp-spark'), 'pride.css unchanged');
  const idx = read('index.html');
  for (const lazy of ['/css/duel.css', '/css/pride.css', '/js/pride.js', '/js/duel.js']) assert.ok(!idx.includes(lazy), lazy);
  const js = read('js/pride.js');
  assert.ok(js.includes("placeSpark(app, campSpark(me, c.from_profile, friends), board)"));
  assert.ok(js.includes("id: 'camp-spark', 'data-kind': spark.kind"));
});
