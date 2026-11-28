import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './_load.mjs';

const GEO = load('js/core/geo.js');

test('haversine uses R = 6371.0088 km (same as the Worker)', () => {
  assert.equal(GEO.R_KM, 6371.0088);
  const oneDeg = GEO.haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 });
  assert.ok(Math.abs(oneDeg - (6371.0088 * Math.PI) / 180) < 1e-9);
  assert.equal(GEO.haversineKm({ lat: 45, lng: 9 }, { lat: 45, lng: 9 }), 0);
});

test('Rome → Milan is about 477 km', () => {
  const d = GEO.haversineKm({ lat: 41.8933, lng: 12.4829 }, { lat: 45.4643, lng: 9.1895 });
  assert.ok(d > 470 && d < 485, String(d));
});

test('greatCircle: endpoints exact, every point on the arc, distance additive', () => {
  const a = { lat: 41.8933, lng: 12.4829 };
  const b = { lat: 45.4380, lng: 12.3358 };
  const pts = GEO.greatCircle(a, b, 64);
  assert.equal(pts.length, 65);
  assert.ok(Math.abs(pts[0].lat - a.lat) < 1e-9 && Math.abs(pts[64].lng - b.lng) < 1e-9);
  const total = GEO.haversineKm(a, b);
  const mid = pts[32];
  assert.ok(Math.abs(GEO.haversineKm(a, mid) + GEO.haversineKm(mid, b) - total) < 1e-6);
  assert.equal(GEO.greatCircle(a, a, 8).length, 9);
});

test('pointInPolygon respects holes and MultiPolygon parts', () => {
  const sq = (x0, y0, s) => [[x0, y0], [x0 + s, y0], [x0 + s, y0 + s], [x0, y0 + s], [x0, y0]];
  const poly = { type: 'Polygon', coordinates: [sq(0, 0, 10), sq(4, 4, 2)] };
  assert.equal(GEO.pointInPolygon({ lng: 1, lat: 1 }, poly), true);
  assert.equal(GEO.pointInPolygon({ lng: 5, lat: 5 }, poly), false);
  assert.equal(GEO.pointInPolygon({ lng: 11, lat: 1 }, poly), false);
  const multi = { type: 'MultiPolygon', coordinates: [[sq(0, 0, 1)], [sq(5, 5, 1)]] };
  assert.equal(GEO.pointInPolygon({ lng: 5.5, lat: 5.5 }, multi), true);
});
