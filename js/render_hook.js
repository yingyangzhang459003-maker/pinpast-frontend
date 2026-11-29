/**
 * V2A-2 deterministic render hook for the offline video pipeline (../video/render_climax.mjs).
 * Injected by motion_fx.js only when the URL has ?render=1; never referenced by index.html, so normal visitors
 * download and run none of it. It reuses timelapse.js's bake path (same palette, relief, waterlines, feather),
 * pre-rasterises the requested epochs once at 2x, and exposes:
 *   await window.__PP_RENDER_SEEK__({ w, h, files, from, to, mix, cam: { cx, cy, k }, year, caption, captionAlpha,
 *                                     seal, credits, creditsAlpha, vignette })  → { ok, frames }
 * Every call draws one complete frame from its arguments only (no clocks, no randomness), so frame N is the same
 * on every run. All visible text is passed in by the caller; this file holds no copy strings.
 * New file (not upstream code). GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const BAKE = 2; // bake at 2x the output size so a 1.3x dolly stays sharp
  const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif';
  const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const st = { ctrl: null, canvas: null, frames: new Map(), bg: null, size: '', geom: null };

  function loadTimelapse() {
    if (root.PP_TIMELAPSE) return Promise.resolve(root.PP_TIMELAPSE);
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/js/timelapse.js';
      s.onload = () => resolve(root.PP_TIMELAPSE);
      s.onerror = () => reject(new Error('timelapse.js'));
      document.head.appendChild(s);
    });
  }

  // Fit pack.bounds (the peninsula) into a w×h canvas: world → canvas is x' = a·wx + e, y' = a·wy + f.
  function fitGeom(ctrl, w, h) {
    const b = ctrl.pack.bounds || ctrl.pack.clip_bounds;
    const nw = ctrl.geoToWorld(b.north, b.west);
    const se = ctrl.geoToWorld(b.south, b.east);
    const pad = 0.04;
    const a = Math.min(w / ((se.x - nw.x) * (1 + 2 * pad)), h / ((se.y - nw.y) * (1 + 2 * pad)));
    const e = w / 2 - a * (nw.x + se.x) / 2;
    const f = h / 2 - a * (nw.y + se.y) / 2;
    return { scale: 1, w, h, cssW: w, cssH: h, m: { a, e, f } };
  }

  async function prepare(w, h, files) {
    const key = `${w}x${h}`;
    if (st.size !== key) { st.frames.clear(); st.size = key; }
    const TL = await loadTimelapse();
    if (!st.bg) st.bg = await TL.bake.loadBackdrop(st.ctrl);
    const geom = fitGeom(st.ctrl, w * BAKE, h * BAKE);
    st.geom = geom;
    const epochs = root.PP_PACK.manifest.epochs || [];
    for (const file of files) {
      if (st.frames.has(file)) continue;
      const ep = epochs.find((e) => e.file === file);
      if (!ep) throw new Error(`epoch ${file} missing`);
      const fr = await TL.bake.fetchFrame(st.ctrl, ep);
      st.frames.set(file, TL.bake.rasterise(st.ctrl, fr, geom, st.bg));
    }
    if (!st.canvas) {
      st.canvas = document.createElement('canvas');
      st.canvas.id = 'pp-render';
      document.body.appendChild(st.canvas);
    }
    st.canvas.width = w;
    st.canvas.height = h;
    st.canvas.style.width = `${w}px`;
    st.canvas.style.height = `${h}px`;
  }

  function drawEpoch(x, src, w, h, cam, alpha) {
    if (!src || alpha <= 0) return;
    const k = Math.max(1, cam.k || 1);
    const sw = src.width / k;
    const sh = src.height / k;
    const sx = Math.max(0, Math.min(src.width - sw, (cam.cx == null ? 0.5 : cam.cx) * src.width - sw / 2));
    const sy = Math.max(0, Math.min(src.height - sh, (cam.cy == null ? 0.5 : cam.cy) * src.height - sh / 2));
    x.globalAlpha = alpha;
    x.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
    x.globalAlpha = 1;
  }

  function drawSeal(x, cx, cy, r, p) {
    if (p <= 0) return;
    // Stamp: drops from 1.6x to 1x with a small overshoot, alpha follows.
    const s = p < 1 ? 1.6 - 0.6 * (1 - Math.pow(1 - p, 3)) - 0.06 * Math.sin(p * Math.PI) : 1;
    x.save();
    x.translate(cx, cy);
    x.rotate(-0.08);
    x.scale(s, s);
    x.globalAlpha = Math.min(1, p * 1.6);
    x.fillStyle = '#b5452f';
    x.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const rr = r * (1 + 0.05 * Math.sin(i * 2.7));
      if (i) x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else x.moveTo(rr, 0);
    }
    x.fill();
    x.strokeStyle = 'rgba(255,240,225,0.75)';
    x.lineWidth = r * 0.07;
    x.beginPath();
    x.arc(0, 0, r * 0.7, 0, Math.PI * 2);
    x.stroke();
    x.lineWidth = r * 0.12;
    x.lineCap = 'round';
    x.lineJoin = 'round';
    x.beginPath();
    x.moveTo(-r * 0.3, 0);
    x.lineTo(-r * 0.08, r * 0.26);
    x.lineTo(r * 0.34, -r * 0.28);
    x.stroke();
    x.restore();
  }

  function draw(o) {
    const w = st.canvas.width;
    const h = st.canvas.height;
    const x = st.canvas.getContext('2d');
    const cam = Object.assign({}, o.cam || {});
    if (cam.lat != null && st.geom) {
      // Geo camera centre → fraction of the baked canvas.
      const p = st.ctrl.geoToWorld(cam.lat, cam.lng);
      cam.cx = (st.geom.m.a * p.x + st.geom.m.e) / st.geom.w;
      cam.cy = (st.geom.m.a * p.y + st.geom.m.f) / st.geom.h;
    }
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalCompositeOperation = 'source-over';
    x.fillStyle = '#efe8da';
    x.fillRect(0, 0, w, h);
    drawEpoch(x, st.frames.get(o.from), w, h, cam, 1);
    if (o.to && o.to !== o.from) drawEpoch(x, st.frames.get(o.to), w, h, cam, Math.max(0, Math.min(1, o.mix || 0)));
    // Sepia vignette (strength 0..1).
    const v = o.vignette == null ? 0.35 : o.vignette;
    const g = x.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, h * 0.95);
    g.addColorStop(0, 'rgba(92,64,38,0)');
    g.addColorStop(1, `rgba(92,64,38,${(0.55 * v).toFixed(3)})`);
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
    x.textBaseline = 'alphabetic';
    if (o.year != null) {
      x.fillStyle = 'rgba(43,38,34,0.88)';
      x.font = `600 ${Math.round(h * 0.1)}px ${SERIF}`;
      x.textAlign = 'left';
      x.fillText(String(o.year), w * 0.05, h * 0.16);
    }
    const ca = o.captionAlpha == null ? 1 : o.captionAlpha;
    if (o.caption && ca > 0) {
      // Caption in the empty paper column right of the peninsula, wrapped, so it never covers the map.
      x.globalAlpha = ca;
      const fs = Math.round(h * 0.05);
      x.font = `${fs}px ${SERIF}`;
      x.textAlign = 'left';
      const maxW = w * 0.27;
      const lines = [];
      for (const word of o.caption.split(' ')) {
        const last = lines[lines.length - 1];
        if (last && x.measureText(`${last} ${word}`).width <= maxW) lines[lines.length - 1] = `${last} ${word}`;
        else lines.push(word);
      }
      const x0 = w * 0.69;
      const y0 = h * 0.5 - (lines.length * fs * 1.25) / 2;
      x.fillStyle = '#b5452f';
      x.fillRect(x0 - fs * 0.6, y0, 3, lines.length * fs * 1.25);
      x.fillStyle = '#2b2622';
      lines.forEach((ln, i) => x.fillText(ln, x0, y0 + fs * (1 + i * 1.25)));
      x.globalAlpha = 1;
    }
    drawSeal(x, w * 0.88, h * 0.2, h * 0.075, o.seal || 0);
    const cr = o.creditsAlpha == null ? 1 : o.creditsAlpha;
    if (o.credits && cr > 0) {
      x.globalAlpha = cr;
      x.font = `${Math.round(h * 0.024)}px ${SANS}`;
      x.textAlign = 'center';
      x.fillStyle = 'rgba(43,38,34,0.8)';
      x.fillText(o.credits, w / 2, h * 0.965);
      x.globalAlpha = 1;
    }
  }

  async function seek(o) {
    if (!st.ctrl) throw new Error('render hook not attached');
    const w = o.w || 1280;
    const h = o.h || 720;
    const files = o.files || [o.from, o.to].filter(Boolean);
    await prepare(w, h, files);
    draw(o);
    return { ok: true, frames: st.frames.size, w, h };
  }

  function attach(ctrl) {
    st.ctrl = ctrl;
    document.body.classList.add('is-render');
    const ready = new Promise((resolve) => {
      if (ctrl.pack && root.PP_PACK && root.PP_PACK.manifest) return resolve();
      const on = () => { ctrl.svg.removeEventListener('pp:polities', on); resolve(); };
      ctrl.svg.addEventListener('pp:polities', on);
    });
    root.__PP_RENDER_SEEK__ = (o) => ready.then(() => seek(o || {}));
    root.__PP_RENDER_READY__ = true;
  }

  root.PP_RENDER = { attach, fitGeom };
})(typeof window !== 'undefined' ? window : globalThis);
