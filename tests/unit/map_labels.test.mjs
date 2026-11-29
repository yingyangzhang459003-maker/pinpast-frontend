import test from 'node:test';
import assert from 'node:assert/strict';
import { load, json } from './_load.mjs';

const ML = load('js/map_labels.js');
const GEO = load('js/core/geo.js');
const TOPO = load('js/core/topo.js');

const square = (w, s, e, n) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });

test('analysePolity: a polity mostly inside the Italy mask is Italian and labels inside Italy', () => {
  const geom = square(10, 40, 14, 44);
  const inItaly = (lat, lng) => lng < 13; // three quarters of the square
  const a = ML.analysePolity(geom, inItaly, GEO.pointInPolygon);
  assert.equal(a.italian, true);
  assert.ok(a.at.lng < 13, 'label point falls in the Italian part');
  assert.ok(a.at.lat > 40 && a.at.lat < 44);
});

test('analysePolity: a polity with no Italian presence is foreign; its label still lands inside it', () => {
  const geom = square(16, 44, 20, 48);
  const a = ML.analysePolity(geom, () => false, GEO.pointInPolygon);
  assert.equal(a.italian, false);
  assert.ok(GEO.pointInPolygon(a.at, geom));
});

test('analysePolity: an empire that reaches into Italy (Austria 1848 shape) labels on its Italian part', () => {
  // Big block east (not Italy) + a strip west that is Italy.
  const geom = { type: 'MultiPolygon', coordinates: [square(9, 45, 13, 46.5).coordinates, square(13, 45, 19, 49).coordinates] };
  const a = ML.analysePolity(geom, (lat, lng) => lng < 13, GEO.pointInPolygon);
  assert.equal(a.italian, true);
  assert.ok(a.at.lng < 13);
});

test('placeLabels: higher priority wins, overlaps are moved or dropped, reserved boxes and the max are respected', () => {
  const items = [
    { id: 'a', x: 100, y: 100, w: 80, h: 14, prio: 10 },
    { id: 'b', x: 105, y: 100, w: 80, h: 14, prio: 5 },
    { id: 'c', x: 300, y: 300, w: 40, h: 14, prio: 1 },
    { id: 'fixed', x: 500, y: 50, w: 40, h: 14, prio: 100, fixed: true },
    { id: 'under-overlay', x: 20, y: 20, w: 20, h: 10, prio: 50, fixed: true },
  ];
  const keep = ML.placeLabels(items, 600, 400, 10, [{ x0: 0, x1: 60, y0: 0, y1: 40 }]);
  assert.deepEqual(keep.get('a'), { dx: 0, dy: 0 });
  assert.ok(keep.has('b'), 'b found a free offset');
  assert.notDeepEqual(keep.get('b'), { dx: 0, dy: 0 });
  assert.ok(keep.has('fixed'));
  assert.ok(!keep.has('under-overlay'), 'fixed label under the year pill is dropped');
  assert.equal(ML.placeLabels(items, 600, 400, 2).size, 2);
});

test('displayName strips the Cliopatria subordinate parentheses', () => {
  assert.equal(ML.displayName('(Holy Roman Empire)'), 'Holy Roman Empire');
  assert.equal(ML.displayName('Papal States'), 'Papal States');
});

test('every era button year has a polity epoch and both copy keys', () => {
  const copy = json('packs/italy/ui-copy.json');
  const manifest = json('data/italy/polities/manifest.json');
  for (const y of ML.ERAS) {
    assert.ok(copy.map.era[String(y)].btn && copy.map.era[String(y)].line, `copy for ${y}`);
    assert.ok(manifest.epochs.some((e) => e.from <= y && y <= e.to), `epoch for ${y}`);
  }
  assert.ok(TOPO, 'topo module loads');
});
