/**
 * Minimal TopoJSON → GeoJSON decoder (quantized delta arcs, negative arc indices, Polygon / MultiPolygon).
 * GPL-3.0 (see LICENSE). New file, not derived from upstream code.
 */
(function (root) {
  'use strict';

  function decodeArcs(topology) {
    const t = topology.transform;
    return topology.arcs.map((arc) => {
      if (!t) return arc.map((p) => [p[0], p[1]]);
      const [sx, sy] = t.scale;
      const [tx, ty] = t.translate;
      let x = 0;
      let y = 0;
      return arc.map((p) => {
        x += p[0];
        y += p[1];
        return [x * sx + tx, y * sy + ty];
      });
    });
  }

  function ringFrom(arcIdxs, arcs) {
    const out = [];
    for (const idx of arcIdxs) {
      const src = idx < 0 ? arcs[~idx].slice().reverse() : arcs[idx];
      // Consecutive arcs share their joint point; drop the duplicate.
      for (let k = out.length ? 1 : 0; k < src.length; k++) out.push(src[k]);
    }
    if (out.length && (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1])) {
      out.push(out[0].slice());
    }
    return out;
  }

  function geometry(g, arcs) {
    if (!g || !g.type) return null;
    if (g.type === 'Polygon') {
      return { type: 'Polygon', coordinates: g.arcs.map((r) => ringFrom(r, arcs)) };
    }
    if (g.type === 'MultiPolygon') {
      return { type: 'MultiPolygon', coordinates: g.arcs.map((p) => p.map((r) => ringFrom(r, arcs))) };
    }
    return null;
  }

  function decode(topology, objectName) {
    if (!topology || topology.type !== 'Topology') throw new Error('topo: not a Topology');
    const obj = topology.objects && topology.objects[objectName];
    if (!obj) throw new Error(`topo: missing object ${objectName}`);
    const arcs = decodeArcs(topology);
    const list = obj.type === 'GeometryCollection' ? obj.geometries : [obj];
    const features = [];
    for (const g of list) {
      const geom = geometry(g, arcs);
      if (geom) features.push({ type: 'Feature', properties: g.properties || {}, geometry: geom });
    }
    return { type: 'FeatureCollection', features };
  }

  const PP_TOPO = { decode };
  root.PP_TOPO = PP_TOPO;
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_TOPO;
})(typeof window !== 'undefined' ? window : globalThis);
