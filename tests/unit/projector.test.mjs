import test from 'node:test';
import assert from 'node:assert/strict';
import { load, json } from './_load.mjs';

const P = load('js/core/projector.js');
const pack = json('packs/italy/pack.json');
const proj = P.fitBounds(pack.view.width, pack.view.height, pack.bounds);

test('Italy bounds: the four corners project inside the 1000×700 viewBox', () => {
  const b = pack.bounds;
  for (const [lat, lng] of [[b.north, b.west], [b.north, b.east], [b.south, b.west], [b.south, b.east]]) {
    const { x, y } = proj.project(lat, lng);
    assert.ok(x >= -1e-9 && x <= pack.view.width + 1e-9, `x=${x}`);
    assert.ok(y >= -1e-9 && y <= pack.view.height + 1e-9, `y=${y}`);
  }
});

test('unproject(project(p)) round-trips within 1e-6 degrees', () => {
  const pts = [[41.8933, 12.4829], [45.4643, 9.1895], [38.1157, 13.3615], [36.5, 6.5], [47.1, 18.6]];
  for (const [lat, lng] of pts) {
    const { x, y } = proj.project(lat, lng);
    const g = proj.unproject(x, y);
    assert.ok(Math.abs(g.lat - lat) < 1e-6 && Math.abs(g.lng - lng) < 1e-6, `${lat},${lng} -> ${g.lat},${g.lng}`);
  }
});

test('the upstream class body is kept: toScreen / toGeo / shapeToSvgPath / pointInShape exist', () => {
  assert.equal(typeof proj.toScreen, 'function');
  assert.equal(typeof proj.toGeo, 'function');
  assert.equal(typeof proj.shapeToSvgPath, 'function');
  assert.equal(typeof P.pointInShape, 'function');
  const d = proj.shapeToSvgPath({ type: 'Polygon', coordinates: [[[10, 42], [11, 42], [11, 43], [10, 43], [10, 42]]] }, false);
  assert.match(d, /^M[\d.]+ [\d.]+L/);
});
