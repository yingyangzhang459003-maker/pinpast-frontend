/**
 * V2A-1 15-second border timelapse (1300 to 1871), injected on demand by motion_fx.js openTimelapse()
 * (never referenced by index.html). On open it fetches the 38 epoch files of v2a-content-pack.md §3 in
 * parallel, pre-rasterises each epoch once to an off-screen canvas, then plays a 60 fps cross dissolve on one
 * canvas over the map (incoming frame alpha = smoothstep(p)); no SVG rebuilds while playing. Labels are a
 * small SVG group that swaps per epoch with a CSS fade. Captions reuse the five verified era lines only.
 * Reduced motion: no autoplay; "Next era" steps chapter by chapter.
 * New file (not upstream code). GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const t = (k, v) => root.PP_COPY.t(k, v);
  const DURATION_MS = 15000;
  const FILES = [
    'e1300-1304', 'e1326-1332', 'e1352-1362', 'e1385-1394', 'e1422-1428', 'e1453-1458', 'e1459-1462', 'e1475-1481',
    'e1482-1486', 'e1492-1496', 'e1516-1518', 'e1526-1528', 'e1540-1546', 'e1556-1563', 'e1582-1587', 'e1636-1639',
    'e1673-1676', 'e1702-1705', 'e1713-1717', 'e1734-1737', 'e1757-1761', 'e1792-1793', 'e1797-1798', 'e1800-1802',
    'e1803-1804', 'e1806-1806', 'e1811-1811', 'e1815-1819', 'e1824-1824', 'e1830-1833', 'e1840-1841', 'e1848-1848',
    'e1859-1859', 'e1860-1860', 'e1861-1861', 'e1866-1867', 'e1870-1870', 'e1871-1871',
  ].map((s) => `${s}.topo.json`);
  // Chapter → existing verified caption key (content pack §3). `from` is the first epoch year of the chapter.
  const CHAPTERS = [
    { from: 1300, key: 'map.era.1300.line' },
    { from: 1459, key: 'map.era.1478.line' },
    { from: 1556, key: 'map.era.1559.line' },
    { from: 1792, key: 'map.era.1797.line' },
    { from: 1815, key: 'map.era.1861.line' },
  ];
  const LABELS_PER_FRAME = 7;

  // ---------- pure helpers (unit-tested) ----------
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const smoothstep = (p) => { const x = clamp01(p); return x * x * (3 - 2 * x); };

  // Playback position (ms) → { i, j, a }: draw frame i at alpha 1, then frame j at alpha a.
  function frameAt(ms, n, duration) {
    if (n <= 1) return { i: 0, j: 0, a: 0, pos: 0 };
    const pos = clamp01(ms / (duration || DURATION_MS)) * (n - 1);
    const i = Math.min(n - 2, Math.floor(pos));
    return { i, j: i + 1, a: smoothstep(pos - i), pos };
  }

  // Year shown in the rolling badge: interpolated between epoch start years, rounded down.
  function yearAt(years, f) {
    if (!years.length) return null;
    const a = years[f.i];
    const b = years[f.j] === undefined ? a : years[f.j];
    return Math.floor(a + (b - a) * (f.pos - f.i));
  }

  function chapterFor(year) {
    let c = 0;
    for (let k = 0; k < CHAPTERS.length; k++) if (year >= CHAPTERS[k].from) c = k;
    return c;
  }

  // First frame index of each chapter (for the progress ticks and "Next era").
  function chapterStarts(years) {
    return CHAPTERS.map((c) => {
      const i = years.findIndex((y) => y >= c.from);
      return i < 0 ? years.length - 1 : i;
    });
  }

  function msForFrame(i, n, duration) {
    return n <= 1 ? 0 : (i / (n - 1)) * (duration || DURATION_MS);
  }

  // ---------- player ----------
  let cur = null;

  function reduceMotion() {
    return Boolean(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  async function fetchFrame(ctrl, epoch) {
    const P = root.PP_PACK;
    const base = P.pack.polities.manifest.replace(/[^/]+$/, '');
    const res = await fetch(P.dataUrl(base + epoch.file), { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`timelapse ${res.status}`);
    const fc = root.PP_TOPO.decode(await res.json(), P.manifest.object || 'polities');
    return { epoch, fc };
  }

  // Top labels of one epoch, collision-checked in screen px with the same greedy placer as the live map.
  // V4 CP20: label box width at 13px; CJK glyphs are about 1 em wide, Latin about 0.65 em.
  function labelWidth(s) {
    let em = 0;
    for (const ch of String(s || '')) em += /[\u3000-\u9fff\uf900-\uffef]/.test(ch) ? 1 : 0.65;
    return Math.round((em * 13 + 8) * 10) / 10;
  }

  function labelsFor(ctrl, fc, geom) {
    const L = root.PP_MAP_LABELS;
    const out = [];
    for (const f of fc.features) {
      const p = f.properties;
      if (Number(p.sub) === 1) continue;
      const a = L.analysePolity(f.geometry, ctrl._italyMask || (() => true), root.PP_GEO.pointInPolygon, { samples: 260 });
      if (!a || !a.at || !a.italian) continue;
      const w = ctrl.geoToWorld(a.at.lat, a.at.lng);
      out.push({ n: L.displayName(p.n), x: w.x, y: w.y, weight: a.weight });
    }
    const s = geom.m.a / geom.scale;
    const items = out.map((l, i) => ({ id: i, x: l.x * s + geom.m.e / geom.scale, y: l.y * s + geom.m.f / geom.scale, w: labelWidth(l.n), h: 20, prio: l.weight }));
    const keep = L.placeLabels(items, geom.cssW, geom.cssH, LABELS_PER_FRAME, []);
    return out.filter((_, i) => keep.has(i));
  }

  // Feather the clip rectangle like the live map's #layer-fade (the SVG fade sits under this canvas).
  function feather(x, ctrl, geom) {
    const cb = ctrl.pack.clip_bounds;
    if (!cb) return;
    const nw = ctrl.geoToWorld(cb.north, cb.west);
    const se = ctrl.geoToWorld(cb.south, cb.east);
    const W = se.x - nw.x;
    const H = se.y - nw.y;
    const band = Math.min(W, H) * 0.09;
    x.save();
    x.globalCompositeOperation = 'destination-out';
    const bands = [[nw.x, nw.y, nw.x, nw.y + band], [nw.x, se.y, nw.x, se.y - band], [nw.x, nw.y, nw.x + band, nw.y], [se.x, nw.y, se.x - band, nw.y]];
    for (const [x0, y0, x1, y1] of bands) {
      const g = x.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g;
      x.fillRect(nw.x - 2, nw.y - 2, W + 4, H + 4);
    }
    x.restore();
  }

  // Shared backdrop baked into every frame (sea tone, coastline waterlines, relief raster, multiplied in-canvas),
  // so the player canvas needs no CSS blend mode: that blend was the per-frame cost on CPU compositing.
  function bakeBackdrop(x, ctrl, a, bg) {
    const cb = ctrl.pack.clip_bounds;
    if (!cb) return;
    const nw = ctrl.geoToWorld(cb.north, cb.west);
    const se = ctrl.geoToWorld(cb.south, cb.east);
    x.fillStyle = '#d3dcd8';
    x.fillRect(nw.x, nw.y, se.x - nw.x, se.y - nw.y);
    if (bg.coast) {
      x.strokeStyle = '#48697a';
      x.lineJoin = 'round';
      for (const [px, op] of [[10, 0.04], [6, 0.08], [3, 0.14]]) {
        x.globalAlpha = op;
        x.lineWidth = px / a;
        x.stroke(bg.coast);
      }
      x.globalAlpha = 1;
    }
    if (bg.relief) {
      x.globalCompositeOperation = 'multiply';
      x.globalAlpha = 0.62;
      x.drawImage(bg.relief, nw.x, nw.y, se.x - nw.x, se.y - nw.y);
      x.globalAlpha = 1;
    }
  }

  async function loadBackdrop(ctrl) {
    const bg = { relief: null, coast: null };
    try {
      const fc = await root.PP_PACK.regions();
      bg.coast = new Path2D(fc.features.map((f) => ctrl.projector.shapeToSvgPath(f.geometry, false)).filter(Boolean).join(''));
    } catch (_) {}
    try {
      const img = new Image();
      img.src = root.PP_PACK.dataUrl('/data/italy/relief.webp');
      await img.decode();
      bg.relief = img;
    } catch (_) {}
    return bg;
  }

  // One off-screen canvas per epoch, same framing as the live SVG (camera + screen CTM), drawn once.
  function rasterise(ctrl, frame, geom, bg) {
    const cv = document.createElement('canvas');
    cv.width = geom.w;
    cv.height = geom.h;
    const x = cv.getContext('2d');
    if (!x) return cv;
    const { a, e, f } = geom.m;
    x.setTransform(a, 0, 0, a, e, f);
    bakeBackdrop(x, ctrl, a, bg);
    x.globalCompositeOperation = 'multiply';
    const feats = frame.fc.features.slice().sort((p, q) => (Number(p.properties.sub) - Number(q.properties.sub)));
    for (const ft of feats) {
      const d = ctrl.projector.shapeToSvgPath(ft.geometry, false);
      if (!d) continue;
      const path = new Path2D(d);
      const sub = Number(ft.properties.sub) === 1;
      x.globalAlpha = sub ? 0.24 : 0.72;
      x.fillStyle = sub ? '#efe8da' : root.PP_PALETTE.fillFor(ft.properties, root.PP_PALETTE.isForeignQid(ft.properties.q));
      x.fill(path, 'evenodd');
      x.globalAlpha = 1;
      x.globalCompositeOperation = 'source-over';
      x.strokeStyle = 'rgba(43, 38, 34, 0.48)';
      x.lineWidth = 0.7 / a;
      x.stroke(path);
      x.globalCompositeOperation = 'multiply';
    }
    x.globalCompositeOperation = 'source-over';
    feather(x, ctrl, geom);
    return cv;
  }

  function frameGeometry(ctrl, vf, scale) {
    const r = vf.getBoundingClientRect();
    const ctm = ctrl.svg.getScreenCTM();
    const cam = ctrl.camera;
    const s = scale;
    // world → client: ((wx * k + cx) * ctm.a + ctm.e), same for y with ctm.d / ctm.f.
    return {
      scale: s,
      w: Math.max(1, Math.round(r.width * s)),
      h: Math.max(1, Math.round(r.height * s)),
      cssW: r.width,
      cssH: r.height,
      m: { a: cam.k * ctm.a * s, e: (cam.x * ctm.a + ctm.e - r.left) * s, f: (cam.y * ctm.d + ctm.f - r.top) * s },
    };
  }

  function open(ctrl) {
    if (cur) return cur.ready;
    const vf = ctrl._id('viewport-frame');
    if (!vf) return Promise.resolve(null);
    const h = ctrl.h;
    const epochs = (root.PP_PACK.manifest.epochs || []).filter((e) => FILES.includes(e.file));
    const total = epochs.length;
    const reduce = reduceMotion();
    const scale = Math.min(root.devicePixelRatio || 1, 1.25);
    const geom = frameGeometry(ctrl, vf, scale);
    const canvas = h('canvas', { class: 'tl-canvas', id: 'tl-canvas', 'aria-hidden': 'true', width: geom.w, height: geom.h });
    const yearEl = h('p', { class: 'tl-year', id: 'tl-year', 'aria-live': 'off' });
    const caption = h('p', { class: 'tl-caption', id: 'tl-caption', 'aria-live': 'polite' });
    const status = h('p', { class: 'tl-status', id: 'tl-status', role: 'status' }, t('map.timelapse_loading', { n: 0, total }));
    const ticks = h('div', { class: 'tl-ticks', 'aria-hidden': 'true' });
    const scrub = h('input', { type: 'range', id: 'tl-scrub', min: 0, max: 1000, step: 1, value: 0, disabled: true, 'aria-label': t('map.timelapse_scrub_label') });
    const playBtn = h('button', { type: 'button', class: 'btn chip', id: 'tl-play', disabled: true }, t('map.timelapse_pause'));
    const nextBtn = h('button', { type: 'button', class: 'btn chip', id: 'tl-next', disabled: true, hidden: !reduce }, t('map.timelapse_next_era'));
    const closeBtn = h('button', { type: 'button', class: 'btn chip', id: 'tl-close' }, t('map.timelapse_close'));
    const panel = h('div', { class: 'tl-panel', id: 'tl-panel', role: 'region', 'aria-label': t('map.timelapse_playing') },
      caption, status, h('div', { class: 'tl-row' }, playBtn, nextBtn, h('div', { class: 'tl-track' }, ticks, scrub), closeBtn));
    // Labels live in a small overlay SVG above the canvas (same viewBox and world transform as the live map).
    const overlay = ctrl._svgNode('svg', { class: 'tl-overlay', id: 'tl-overlay', 'aria-hidden': 'true', viewBox: ctrl.svg.getAttribute('viewBox'), preserveAspectRatio: ctrl.svg.getAttribute('preserveAspectRatio') });
    const labels = ctrl._svgNode('g', { id: 'tl-labels', class: 'tl-labels', transform: ctrl.grpWorld.getAttribute('transform') || '' }, overlay);
    const fontSize = (13 / ctrl._pxPerWorld()).toFixed(3);
    vf.append(canvas, overlay, yearEl, panel);
    document.body.classList.add('is-timelapse');
    const bubble = ctrl._id('bubble');
    if (bubble) bubble.hidden = true;
    // Mobile: lower the sheet so the player controls at the bottom of the map stay reachable.
    const sheetEl = ctrl._id('sheet');
    const sheetBefore = sheetEl ? sheetEl.dataset.state : null;
    if (sheetEl && root.matchMedia && root.matchMedia('(max-width: 900px)').matches) ctrl.setSheet('peek');

    const st = { ctrl, frames: [], years: [], labelSets: [], loaded: 0, total, playing: false, ms: 0, raf: 0, last: 0, shownLabels: -1, chapter: -1, reduce, done: false };
    cur = st;
    const ctx = canvas.getContext('2d');

    const drawAt = (ms) => {
      st.ms = Math.max(0, Math.min(DURATION_MS, ms));
      const n = st.frames.length;
      if (!n) return;
      const f = frameAt(st.ms, n, DURATION_MS);
      if (ctx) {
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(st.frames[f.i], 0, 0);
        if (f.a > 0 && f.j !== f.i) {
          ctx.globalAlpha = f.a;
          ctx.drawImage(st.frames[f.j], 0, 0);
          ctx.globalAlpha = 1;
        }
      }
      const y = yearAt(st.years, f);
      yearEl.textContent = t('play.year_tpl', { year: y });
      canvas.dataset.year = String(y);
      scrub.value = String(Math.round((st.ms / DURATION_MS) * 1000));
      const nearest = f.a < 0.5 ? f.i : f.j;
      if (nearest !== st.shownLabels) showLabels(nearest);
      const ch = chapterFor(y);
      if (ch !== st.chapter) {
        st.chapter = ch;
        caption.textContent = t(CHAPTERS[ch].key);
        caption.dataset.chapter = String(ch);
      }
    };

    // Labels that persist across epochs stay (and move); the others fade out / in.
    const showLabels = (i) => {
      st.shownLabels = i;
      const next = new Map((st.labelSets[i] || []).map((l) => [l.n, l]));
      labels.querySelectorAll('text:not(.is-out)').forEach((el) => {
        const l = next.get(el.textContent);
        if (l) {
          el.setAttribute('x', l.x);
          el.setAttribute('y', l.y);
          next.delete(el.textContent);
        } else {
          el.classList.add('is-out');
          setTimeout(() => el.remove(), 320);
        }
      });
      for (const l of next.values()) {
        const tx = ctrl._svgNode('text', { class: 'polity-label tl-label is-in', x: l.x, y: l.y, 'text-anchor': 'middle', dy: '0.35em', 'font-size': fontSize }, labels);
        tx.textContent = l.n;
      }
    };

    const tick = (now) => {
      if (!st.playing) return;
      const dt = st.last ? now - st.last : 16;
      st.last = now;
      drawAt(st.ms + dt);
      if (st.ms >= DURATION_MS) { finish(); return; }
      st.raf = requestAnimationFrame(tick);
    };

    const play = () => {
      if (!st.frames.length || st.reduce) return;
      if (st.ms >= DURATION_MS) st.ms = 0;
      st.playing = true;
      st.done = false;
      st.last = 0;
      playBtn.textContent = t('map.timelapse_pause');
      if (root.PP_SFX) root.PP_SFX.startReel();
      cancelAnimationFrame(st.raf);
      st.raf = requestAnimationFrame(tick);
    };
    const pause = () => {
      st.playing = false;
      cancelAnimationFrame(st.raf);
      playBtn.textContent = t(st.done ? 'map.timelapse_replay' : 'map.timelapse_resume');
      if (root.PP_SFX) root.PP_SFX.stopReel();
    };
    const finish = () => {
      st.done = true;
      pause();
    };
    const nextEra = () => {
      const starts = chapterStarts(st.years);
      const curIdx = Math.round(frameAt(st.ms, st.frames.length, DURATION_MS).pos);
      const nxt = starts.find((i) => i > curIdx);
      const target = nxt === undefined ? st.frames.length - 1 : nxt;
      drawAt(msForFrame(target, st.frames.length, DURATION_MS));
      if (root.PP_SFX) root.PP_SFX.play('paper');
      if (nxt === undefined) nextBtn.disabled = true;
    };

    playBtn.addEventListener('click', () => {
      if (st.reduce) { drawAt(0); nextBtn.disabled = false; return; }
      if (st.playing) pause();
      else play();
    });
    nextBtn.addEventListener('click', nextEra);
    scrub.addEventListener('input', () => {
      if (st.playing) pause();
      st.done = false;
      drawAt((Number(scrub.value) / 1000) * DURATION_MS);
      playBtn.textContent = t('map.timelapse_resume');
    });
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const onHide = () => { if (document.hidden && st.playing) pause(); };
    closeBtn.addEventListener('click', () => close());
    document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onHide);
    st.cleanup = () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onHide);
      cancelAnimationFrame(st.raf);
      if (root.PP_SFX) root.PP_SFX.stopReel();
      canvas.remove();
      yearEl.remove();
      panel.remove();
      overlay.remove();
      document.body.classList.remove('is-timelapse');
      if (sheetBefore && sheetEl && sheetEl.dataset.state !== sheetBefore) ctrl.setSheet(sheetBefore);
    };
    closeBtn.focus({ preventScroll: true });

    // Parallel fetch with live progress, then rasterise in epoch order.
    const backdrop = loadBackdrop(ctrl);
    st.ready = Promise.all(epochs.map((e) => fetchFrame(ctrl, e).then((fr) => {
      if (cur !== st) return null;
      st.loaded += 1;
      status.textContent = t('map.timelapse_loading', { n: st.loaded, total });
      return fr;
    }).catch(() => null))).then(async (list) => {
      const bg = await backdrop;
      if (cur !== st) return null;
      const ok = list.filter(Boolean);
      const t0 = performance.now();
      for (const fr of ok) {
        st.frames.push(rasterise(ctrl, fr, geom, bg));
        st.years.push(fr.epoch.from);
        st.labelSets.push(labelsFor(ctrl, fr.fc, geom));
      }
      st.rasterMs = Math.round(performance.now() - t0);
      canvas.dataset.frames = String(st.frames.length);
      canvas.dataset.rasterMs = String(st.rasterMs);
      const starts = chapterStarts(st.years);
      for (const i of [...new Set(starts)]) {
        ticks.append(h('span', { style: `left:${((i / Math.max(1, st.frames.length - 1)) * 100).toFixed(2)}%` }));
      }
      if (!st.frames.length) {
        status.textContent = t('err.network');
        return st;
      }
      status.textContent = '';
      scrub.disabled = false;
      playBtn.disabled = false;
      nextBtn.disabled = st.frames.length < 2;
      drawAt(0);
      if (st.reduce) playBtn.textContent = t('map.timelapse_replay');
      else play();
      return st;
    });
    return st.ready;
  }

  function close() {
    if (!cur) return;
    const st = cur;
    cur = null;
    st.cleanup();
    const btn = document.querySelector('[data-timelapse]');
    if (btn && btn.offsetParent) btn.focus({ preventScroll: true });
  }

  function state() {
    if (!cur) return { open: false };
    return { open: true, frames: cur.frames.length, loaded: cur.loaded, total: cur.total, playing: cur.playing, ms: Math.round(cur.ms), done: cur.done, chapter: cur.chapter, rasterMs: cur.rasterMs };
  }

  // V2A-2: the ?render=1 hook (js/render_hook.js) reuses the same bake path for offline video frames.
  // V3 CP3 story theater: epoch start years, and a programmatic from → to sweep of the live polity layer
  // (ctrl.setYear per epoch, spread over ms). Returns a cancel function; ms <= 0 or reduced motion jumps to `to`.
  const epochYears = () => FILES.map((f) => Number(f.slice(1, 5)));
  function sweepYears(from, to) {
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    const mid = epochYears().filter((y) => y > lo && y < hi);
    return [from, ...(from <= to ? mid : mid.reverse()), to];
  }
  function sweep(ctrl, from, to, ms, done) {
    const ys = sweepYears(from, to);
    if (!(ms > 0) || reduceMotion()) { ctrl.setYear(to, { immediate: true }); if (done) done(); return () => {}; }
    let i = 0;
    ctrl.setYear(from, { immediate: true });
    const id = setInterval(() => {
      i += 1;
      ctrl.setYear(ys[i], { immediate: true });
      if (i >= ys.length - 1) { clearInterval(id); if (done) done(); }
    }, ms / (ys.length - 1));
    return () => clearInterval(id);
  }

  const PP_TIMELAPSE = { epochYears, sweepYears, sweep, FILES, CHAPTERS, DURATION_MS, frameAt, yearAt, chapterFor, chapterStarts, msForFrame, smoothstep, labelWidth, open, close, state, bake: { fetchFrame, loadBackdrop, rasterise } };
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_TIMELAPSE;
  if (typeof window !== 'undefined') root.PP_TIMELAPSE = PP_TIMELAPSE;
})(typeof window !== 'undefined' ? window : globalThis);
