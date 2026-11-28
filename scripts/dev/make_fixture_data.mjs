// Dev-only: builds the minimal test fixtures under tests/fixtures/data/italy/.
// The real 140-epoch slices are produced by pipeline/00 (workstation ②B) into data/italy/,
// which this repo ignores. This script only exists so F1 tests and ?mock=1 have real geometry.
//
// usage: node scripts/dev/make_fixture_data.mjs <cliopatria.geojson> <Reg01012026_g_WGS84.shp>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'tests/fixtures/data/italy');
const pack = JSON.parse(fs.readFileSync(path.join(ROOT, 'packs/italy/pack.json'), 'utf8'));
const CLIP = pack.clip_bounds;
const EPOCH = { from: 1475, to: 1481 }; // the Cliopatria epoch that contains 1478 (change years 1475 / 1482)
const [clioPath, regShp] = process.argv.slice(2);
if (!clioPath || !regShp) {
  console.error('usage: make_fixture_data.mjs <cliopatria.geojson> <Reg...shp>');
  process.exit(2);
}

// ---------- geometry helpers ----------
function ringArea(r) {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return s / 2;
}
function polysOf(geom) {
  return geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
}
function geomArea(geom) {
  let a = 0;
  for (const p of polysOf(geom)) p.forEach((r, k) => (a += (k ? -1 : 1) * Math.abs(ringArea(r))));
  return a;
}
// Sutherland–Hodgman against an axis-aligned rectangle.
function clipRing(ring, b) {
  const edges = [
    (p) => p[0] >= b.west, (p) => p[0] <= b.east, (p) => p[1] >= b.south, (p) => p[1] <= b.north,
  ];
  const cut = [
    (a, c) => [b.west, a[1] + ((c[1] - a[1]) * (b.west - a[0])) / (c[0] - a[0])],
    (a, c) => [b.east, a[1] + ((c[1] - a[1]) * (b.east - a[0])) / (c[0] - a[0])],
    (a, c) => [a[0] + ((c[0] - a[0]) * (b.south - a[1])) / (c[1] - a[1]), b.south],
    (a, c) => [a[0] + ((c[0] - a[0]) * (b.north - a[1])) / (c[1] - a[1]), b.north],
  ];
  let pts = ring.slice(0, -1);
  for (let e = 0; e < 4 && pts.length; e++) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const prev = pts[(i + pts.length - 1) % pts.length];
      const ci = edges[e](cur);
      const pi = edges[e](prev);
      if (ci) {
        if (!pi) out.push(cut[e](prev, cur));
        out.push(cur);
      } else if (pi) out.push(cut[e](prev, cur));
    }
    pts = out;
  }
  if (pts.length < 3) return null;
  pts.push(pts[0].slice());
  return pts;
}
function clipGeom(geom, b) {
  const polys = [];
  for (const p of polysOf(geom)) {
    const outer = clipRing(p[0], b);
    if (!outer || Math.abs(ringArea(outer)) < 1e-6) continue;
    const holes = p.slice(1).map((r) => clipRing(r, b)).filter((r) => r && Math.abs(ringArea(r)) > 1e-6);
    polys.push([outer, ...holes]);
  }
  return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
}
function dp(ring, tol) {
  if (ring.length <= 4) return ring;
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[ring.length - 1] = 1;
  // Closed ring: first == last, so seed the split with the vertex farthest from the start.
  let far = 1;
  for (let i = 1; i < ring.length - 1; i++) {
    if (Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1])
      > Math.hypot(ring[far][0] - ring[0][0], ring[far][1] - ring[0][1])) far = i;
  }
  keep[far] = 1;
  const stack = [[0, far], [far, ring.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let best = -1;
    let idx = -1;
    const [ax, ay] = ring[s];
    const [bx, by] = ring[e];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1e-12;
    for (let i = s + 1; i < e; i++) {
      const d = Math.abs(dy * ring[i][0] - dx * ring[i][1] + bx * ay - by * ax) / len;
      if (d > best) { best = d; idx = i; }
    }
    if (best > tol) { keep[idx] = 1; stack.push([s, idx], [idx, e]); }
  }
  const out = ring.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : ring;
}
function simplifyGeom(geom, tol) {
  const polys = geom.coordinates
    .map((p) => p.map((r) => dp(r, tol)).filter((r) => Math.abs(ringArea(r)) > tol * tol))
    .filter((p) => p.length);
  return { type: 'MultiPolygon', coordinates: polys };
}

// ---------- minimal TopoJSON encoder (one arc per ring, quantized + delta) ----------
function encodeTopo(objectName, features, q = 1e5) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const f of features) for (const p of f.geometry.coordinates) for (const r of p) for (const [x, y] of r) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const kx = (x1 - x0) / (q - 1) || 1;
  const ky = (y1 - y0) / (q - 1) || 1;
  const arcs = [];
  const geometries = features.map((f) => {
    const polys = f.geometry.coordinates.map((p) => p.map((r) => {
      const arc = [];
      let px = 0, py = 0;
      for (const [x, y] of r) {
        const qx = Math.round((x - x0) / kx);
        const qy = Math.round((y - y0) / ky);
        if (arc.length && qx === px && qy === py) continue;
        arc.push(arc.length ? [qx - px, qy - py] : [qx, qy]);
        px = qx; py = qy;
      }
      arcs.push(arc);
      return [arcs.length - 1];
    }));
    return { type: 'MultiPolygon', arcs: polys, properties: f.properties };
  });
  return {
    type: 'Topology',
    transform: { scale: [kx, ky], translate: [x0, y0] },
    objects: { [objectName]: { type: 'GeometryCollection', geometries } },
    arcs,
  };
}

// ---------- polities (Cliopatria v0.2.2, CC BY 4.0) ----------
const clio = JSON.parse(fs.readFileSync(clioPath, 'utf8'));
const rows = clio.features.filter((f) => {
  const p = f.properties;
  return p.Type === 'POLITY' && f.geometry && p.FromYear <= EPOCH.from && p.ToYear >= EPOCH.to;
});
const feats = [];
const exactAreas = {};
for (const f of rows) {
  const clipped = clipGeom(f.geometry, CLIP);
  if (!clipped) continue;
  const p = f.properties;
  const props = {
    n: p.Name, f: p.FromYear, t: p.ToYear, q: p.Wikidata || '', w: p.Wikipedia || '',
    sub: p.Name.startsWith('(') ? 1 : 0, a: p.Area,
  };
  exactAreas[p.Name] = geomArea(clipped);
  feats.push({ properties: props, geometry: simplifyGeom(clipped, 0.004) });
}
const topo = encodeTopo('polities', feats);
const file = `e${EPOCH.from}-${EPOCH.to}.topo.json`;
const body = JSON.stringify(topo);
fs.writeFileSync(path.join(OUT, 'polities', file), body);
fs.writeFileSync(path.join(OUT, 'polities', 'exact_areas.json'), JSON.stringify(exactAreas, null, 1));
const manifest = {
  schema: 'polities-manifest/1',
  pack: 'italy',
  source: {
    name: 'Cliopatria (Seshat Global History Databank)', version: 'v0.2.2',
    sha256: '20d8e38baf8ea958d149883bc9b8e10f72c703bfdc79cb655b4fe16534c2f003',
    license: 'CC BY 4.0', license_url: 'https://creativecommons.org/licenses/by/4.0/',
    url: 'https://github.com/Seshat-Global-History-Databank/cliopatria',
    modified: 'TEST FIXTURE: one epoch only, clipped to clip_bounds, Douglas-Peucker 0.004 deg, attributes reduced',
  },
  object: 'polities',
  epochs: [{ from: EPOCH.from, to: EPOCH.to, file, bytes: Buffer.byteLength(body), features: feats.length }],
  built_at: new Date().toISOString(),
  builder: 'frontend/scripts/dev/make_fixture_data.mjs (fixture, not pipeline/00)',
};
fs.writeFileSync(path.join(OUT, 'polities', 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`polities: ${feats.length} features, ${Buffer.byteLength(body)} B -> ${file}`);

// ---------- modern regions (ISTAT 2026, CC BY 4.0; UTM 32N -> WGS84) ----------
function utm32nToWgs84(E, N) {
  // Inverse transverse Mercator (Snyder 1987, eq. 8-18..8-25), WGS84, zone 32N.
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const lon0 = (9 * Math.PI) / 180;
  const x = E - 500000, M = N / k0;
  const mu = M / (a * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const phi1 = mu + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu)
    + ((21 * e1 * e1) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu)
    + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const C1 = ep2 * Math.cos(phi1) ** 2, T1 = Math.tan(phi1) ** 2;
  const N1 = a / Math.sqrt(1 - e2 * Math.sin(phi1) ** 2);
  const R1 = (a * (1 - e2)) / (1 - e2 * Math.sin(phi1) ** 2) ** 1.5;
  const D = x / (N1 * k0);
  const lat = phi1 - ((N1 * Math.tan(phi1)) / R1) * (D * D / 2
    - ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4) / 24
    + ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6) / 720);
  const lon = lon0 + (D - ((1 + 2 * T1 + C1) * D ** 3) / 6
    + ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5) / 120) / Math.cos(phi1);
  return [(lon * 180) / Math.PI, (lat * 180) / Math.PI];
}
function readShp(shpPath) {
  const buf = fs.readFileSync(shpPath);
  const shapes = [];
  let off = 100;
  while (off < buf.length) {
    const len = buf.readInt32BE(off + 4) * 2;
    const rec = off + 8;
    const type = buf.readInt32LE(rec);
    if (type === 5) {
      const nParts = buf.readInt32LE(rec + 36), nPts = buf.readInt32LE(rec + 40);
      const parts = [];
      for (let i = 0; i < nParts; i++) parts.push(buf.readInt32LE(rec + 44 + i * 4));
      const p0 = rec + 44 + nParts * 4;
      const rings = parts.map((s, i) => {
        const e = i + 1 < nParts ? parts[i + 1] : nPts;
        const r = [];
        for (let k = s; k < e; k++) r.push(utm32nToWgs84(buf.readDoubleLE(p0 + k * 16), buf.readDoubleLE(p0 + k * 16 + 8)));
        return r;
      });
      shapes.push(rings);
    }
    off = rec + len;
  }
  return shapes;
}
function readDbfField(dbfPath, field) {
  const buf = fs.readFileSync(dbfPath);
  const nRec = buf.readUInt32LE(4), hLen = buf.readUInt16LE(8), rLen = buf.readUInt16LE(10);
  const fields = [];
  for (let o = 32; buf[o] !== 0x0d; o += 32) {
    fields.push({ name: buf.toString('latin1', o, o + 11).replace(/\0.*$/, ''), len: buf[o + 16] });
  }
  let start = 1;
  let target = null;
  for (const f of fields) { if (f.name === field) target = { start, len: f.len }; start += f.len; }
  const out = [];
  for (let i = 0; i < nRec; i++) {
    const o = hLen + i * rLen + target.start;
    out.push(buf.toString('latin1', o, o + target.len).trim());
  }
  return out;
}
const regRings = readShp(regShp);
const regCodes = readDbfField(regShp.replace(/\.shp$/, '.dbf'), 'COD_REG');
const regFeats = regRings.map((rings, i) => {
  // Shapefile: outer rings clockwise, holes counter-clockwise. ringArea() is positive for clockwise rings
  // (trapezoid sum over edges (i-1 → i)). Group holes under the preceding outer.
  const polys = [];
  for (const r of rings) {
    if (ringArea(r) > 0 || !polys.length) polys.push([r]);
    else polys[polys.length - 1].push(r);
  }
  const geom = simplifyGeom({ type: 'MultiPolygon', coordinates: polys }, 0.01);
  return { properties: { r: Number(regCodes[i]) }, geometry: geom };
});
const regTopo = JSON.stringify(encodeTopo('regions', regFeats, 1e4));
fs.writeFileSync(path.join(OUT, 'modern', 'regions.topo.json'), regTopo);
console.log(`regions: ${regFeats.length} features, ${Buffer.byteLength(regTopo)} B`);
