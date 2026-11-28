/**
 * Display-only geodesy. Scores always come from the API; haversineKm here is for drawing and E2E self-checks.
 * GPL-3.0 (see LICENSE). New file, not derived from upstream code.
 */
(function (root) {
  'use strict';

  const R_KM = 6371.0088; // same value as the Worker
  const D2R = Math.PI / 180;

  function haversineKm(a, b) {
    const dLat = (b.lat - a.lat) * D2R;
    const dLng = (b.lng - a.lng) * D2R;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLng / 2) ** 2;
    return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function toVec(p) {
    const la = p.lat * D2R;
    const lo = p.lng * D2R;
    return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  }

  // Spherical linear interpolation; returns steps + 1 points from a to b inclusive.
  function greatCircle(a, b, steps) {
    const n = Math.max(1, steps || 64);
    const va = toVec(a);
    const vb = toVec(b);
    const dot = Math.max(-1, Math.min(1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2]));
    const omega = Math.acos(dot);
    const out = [];
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      let v;
      if (omega < 1e-12) v = va;
      else {
        const s = Math.sin(omega);
        const ka = Math.sin((1 - f) * omega) / s;
        const kb = Math.sin(f * omega) / s;
        v = [ka * va[0] + kb * vb[0], ka * va[1] + kb * vb[1], ka * va[2] + kb * vb[2]];
      }
      out.push({ lat: Math.atan2(v[2], Math.hypot(v[0], v[1])) / D2R, lng: Math.atan2(v[1], v[0]) / D2R });
    }
    return out;
  }

  function inRing(lng, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  // Ray casting; used only for atlas click highlighting. geom is GeoJSON Polygon / MultiPolygon.
  function pointInPolygon(pt, geom) {
    if (!geom) return false;
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    for (const poly of polys) {
      if (!poly.length || !inRing(pt.lng, pt.lat, poly[0])) continue;
      let hole = false;
      for (let k = 1; k < poly.length; k++) if (inRing(pt.lng, pt.lat, poly[k])) hole = true;
      if (!hole) return true;
    }
    return false;
  }

  function ringAreaDeg2(ring) {
    let s = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    return Math.abs(s / 2);
  }

  // Planar area in square degrees (holes subtracted) — for size ordering and tests, not for display.
  function areaDeg2(geom) {
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    let a = 0;
    for (const poly of polys) poly.forEach((r, k) => (a += (k ? -1 : 1) * ringAreaDeg2(r)));
    return a;
  }

  const PP_GEO = { R_KM, haversineKm, greatCircle, pointInPolygon, areaDeg2 };
  root.PP_GEO = PP_GEO;
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_GEO;
})(typeof window !== 'undefined' ? window : globalThis);
