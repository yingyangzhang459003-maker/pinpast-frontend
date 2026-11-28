import test from 'node:test';
import assert from 'node:assert/strict';
import { load, json } from './_load.mjs';

const PACK = load('js/pack_loader.js');
const pack = json('packs/italy/pack.json');
const brand = json('packs/_shared/brand.json');

// Synthetic manifest covering 1300–1871 without gaps (shape of 00 §3.3).
const manifest = { epochs: [
  { from: 1300, to: 1302, file: 'e1300-1302.topo.json' },
  { from: 1303, to: 1474, file: 'e1303-1474.topo.json' },
  { from: 1475, to: 1481, file: 'e1475-1481.topo.json' },
  { from: 1482, to: 1870, file: 'e1482-1870.topo.json' },
  { from: 1871, to: 1871, file: 'e1871-1871.topo.json' },
] };

test('epochFor: boundary years 1300 and 1871', () => {
  assert.equal(PACK._epochFor(manifest, 1300).file, 'e1300-1302.topo.json');
  assert.equal(PACK._epochFor(manifest, 1871).file, 'e1871-1871.topo.json');
});

test('epochFor: both sides of each epoch junction', () => {
  for (let k = 0; k < manifest.epochs.length - 1; k++) {
    const a = manifest.epochs[k];
    const b = manifest.epochs[k + 1];
    assert.equal(PACK._epochFor(manifest, a.to).file, a.file);
    assert.equal(PACK._epochFor(manifest, b.from).file, b.file);
  }
  assert.equal(PACK._epochFor(manifest, 1478).file, 'e1475-1481.topo.json');
});

test('epochFor: outside coverage → null; empty manifest → null', () => {
  assert.equal(PACK._epochFor(manifest, 1299), null);
  assert.equal(PACK._epochFor(manifest, 1872), null);
  assert.equal(PACK._epochFor({ epochs: [] }, 1478), null);
  assert.equal(PACK._epochFor(null, 1478), null);
});

test('committed fixture manifest is contiguous and its epoch covers 1478', () => {
  const m = json('tests/fixtures/data/italy/polities/manifest.json');
  assert.equal(m.schema, 'polities-manifest/1');
  assert.equal(m.object, 'polities');
  assert.equal(PACK._epochFor(m, 1478).file, 'e1475-1481.topo.json');
  for (const e of m.epochs) assert.ok(e.bytes <= 300 * 1024, `${e.file} ${e.bytes} B`);
});

test('frozen contracts: brand.json and pack.json match 00 §1.2 / §3.1 shapes', () => {
  assert.equal(brand.schema, 'brand/1');
  for (const k of ['name', 'domain', 'base_url_dev', 'base_url_prod', 'support_email', 'source_code_url']) assert.equal(typeof brand[k], 'string', k);
  assert.equal(brand.upstream.commit, 'b51504d9d5cf8f955b0711f00fd4bb677e13fe55');
  assert.equal(pack.schema, 'pack/1');
  assert.deepEqual(pack.bounds, { west: 6.5, east: 18.6, south: 36.5, north: 47.1 });
  assert.deepEqual(pack.years, { min: 1300, max: 1871, atlas_default: 1478 });
  assert.deepEqual(pack.score, { S_km: 150, max_pts: 1000 });
  assert.equal(pack.polities.manifest, '/data/italy/polities/manifest.json');
  assert.equal(json('packs/italy/ui-copy.json').meta.content_version, pack.content_version);
});

test('dataUrl: mock mode reads fixtures, normal mode reads /data/', () => {
  globalThis.PP_API = { mock: false };
  assert.equal(PACK.dataUrl('/data/italy/polities/manifest.json'), '/data/italy/polities/manifest.json');
  globalThis.PP_API = { mock: true };
  assert.equal(PACK.dataUrl('/data/italy/polities/manifest.json'), '/tests/fixtures/data/italy/polities/manifest.json');
  delete globalThis.PP_API;
});
