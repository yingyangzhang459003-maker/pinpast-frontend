import test from 'node:test';
import assert from 'node:assert/strict';
import { load, json } from './_load.mjs';

const TOPO = load('js/core/topo.js');
const GEO = load('js/core/geo.js');
const manifest = json('tests/fixtures/data/italy/polities/manifest.json');
const topo = json(`tests/fixtures/data/italy/polities/${manifest.epochs[0].file}`);
const exact = json('tests/fixtures/data/italy/polities/exact_areas.json');

test('decode: fixture epoch → FeatureCollection with the manifest feature count and attribute keys', () => {
  const fc = TOPO.decode(topo, 'polities');
  assert.equal(fc.type, 'FeatureCollection');
  assert.equal(fc.features.length, manifest.epochs[0].features);
  for (const f of fc.features) {
    assert.deepEqual(Object.keys(f.properties).sort(), ['a', 'f', 'n', 'q', 'sub', 't', 'w']);
    assert.ok(['Polygon', 'MultiPolygon'].includes(f.geometry.type));
  }
});

test('1478 epoch contains the five H2 polities', () => {
  const names = TOPO.decode(topo, 'polities').features.map((f) => f.properties.n);
  for (const n of ['Republic of Venice', 'Duchy of Milan', 'Republic of Florence', 'Papal States', 'Kingdom of Naples']) {
    assert.ok(names.includes(n), n);
  }
  assert.ok(manifest.epochs[0].from <= 1478 && manifest.epochs[0].to >= 1478);
});

test('decoded area vs exact (clipped, unsimplified) area: total within 3%, every polity > 0.5 deg² within 3%', () => {
  const fc = TOPO.decode(topo, 'polities');
  let a = 0;
  let b = 0;
  for (const f of fc.features) {
    const got = GEO.areaDeg2(f.geometry);
    const want = exact[f.properties.n];
    a += got;
    b += want;
    if (want > 0.5) assert.ok(Math.abs(got - want) / want < 0.03, `${f.properties.n}: ${got} vs ${want}`);
  }
  assert.ok(Math.abs(a - b) / b < 0.03, `total ${a} vs ${b}`);
});

test('decode handles negative arc indices (reversed arcs) and untransformed topologies', () => {
  const t = {
    type: 'Topology',
    arcs: [[[0, 0], [1, 0], [1, 1]], [[1, 1], [0, 1], [0, 0]]],
    objects: { o: { type: 'GeometryCollection', geometries: [
      { type: 'Polygon', arcs: [[0, 1]], properties: { id: 'a' } },
      { type: 'Polygon', arcs: [[~1, ~0]], properties: { id: 'b' } },
    ] } },
  };
  const fc = TOPO.decode(t, 'o');
  assert.deepEqual(fc.features[0].geometry.coordinates[0], [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]);
  assert.deepEqual(fc.features[1].geometry.coordinates[0], [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]);
  assert.equal(GEO.areaDeg2(fc.features[0].geometry), 1);
});

test('decode applies the quantization transform with delta-encoded arcs', () => {
  const t = {
    type: 'Topology',
    transform: { scale: [0.5, 0.25], translate: [10, 40] },
    arcs: [[[0, 0], [2, 0], [0, 4], [-2, 0], [0, -4]]],
    objects: { o: { type: 'GeometryCollection', geometries: [{ type: 'MultiPolygon', arcs: [[[0]]] }] } },
  };
  const ring = TOPO.decode(t, 'o').features[0].geometry.coordinates[0][0];
  assert.deepEqual(ring, [[10, 40], [11, 40], [11, 41], [10, 41], [10, 40]]);
});

test('regions fixture decodes to 20 ISTAT regions with WGS84 degrees around Italy (not UTM metres)', () => {
  const pack = json('packs/italy/pack.json');
  const r = json('tests/fixtures/data/italy/modern/regions.topo.json');
  const fc = TOPO.decode(r, Object.keys(r.objects)[0]);
  assert.equal(fc.features.length, 20);
  // Italy's extent incl. Lampedusa (~35.49°N, just south of clip_bounds.south 35.5) and the Alps (~47.09°N).
  const box = { west: 6.5, east: 18.6, south: 35.4, north: 47.2 };
  for (const f of fc.features) {
    for (const poly of f.geometry.coordinates) for (const [x, y] of poly[0]) {
      assert.ok(x > box.west && x < box.east && y > box.south && y < box.north, `${x},${y}`);
    }
  }
  assert.ok(pack.bounds.north >= 47.09, 'pack bounds include the northern border');
  // Reprojection sanity (UTM 32N → WGS84): Rome's coordinate falls in Lazio (COD_REG 12).
  const rome = { lat: 41.8933, lng: 12.4829 };
  const hit = fc.features.find((f) => GEO.pointInPolygon(rome, f.geometry));
  assert.equal(hit && hit.properties.r, 12);
});
