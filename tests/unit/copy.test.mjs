import test from 'node:test';
import assert from 'node:assert/strict';
import { load, json } from './_load.mjs';

const COPY = load('js/core/copy.js');
const dict = json('packs/italy/ui-copy.json');
const brand = json('packs/_shared/brand.json');

test('interpolation fills {name} vars and the brand global', () => {
  COPY.load(dict, { brand: brand.name, domain: brand.domain });
  assert.equal(COPY.t('result.total_tpl', { total: 3412, max: 5000 }), '3412 / 5000');
  assert.equal(COPY.t('paywall.pro_name'), `${brand.name} Pro`);
  assert.equal(COPY.t('poster.footer_tpl', { code: 'K7Q2M9XD' }), `${brand.domain}/c/K7Q2M9XD`);
});

test('plurals pick _one / _other from n', () => {
  COPY.load(dict, {});
  assert.equal(COPY.t('countdown.days_left', { n: 1 }), '1 day until departure');
  assert.equal(COPY.t('countdown.days_left', { n: 12 }), '12 days until departure');
  assert.equal(COPY.t('play.km', { n: 37.4, km: 37.4 }), '37.4 km away');
});

test('missing keys render ⟦key⟧ and are reported', () => {
  COPY.load(dict, {});
  const orig = console.error;
  let logged = null;
  console.error = (...a) => { logged = a; };
  try {
    assert.equal(COPY.t('nope.missing'), '⟦nope.missing⟧');
  } finally {
    console.error = orig;
  }
  assert.deepEqual(COPY.missing, ['nope.missing']);
  assert.ok(logged);
});

test('unknown placeholders are left intact; nested keys resolve; non-string nodes are missing', () => {
  COPY.load({ a: { b: 'x {y} {z}' } }, {});
  assert.equal(COPY.t('a.b', { y: 1 }), 'x 1 {z}');
  const orig = console.error;
  console.error = () => {};
  try {
    assert.equal(COPY.t('a'), '⟦a⟧');
  } finally {
    console.error = orig;
  }
});
