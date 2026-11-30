/**
 * V2A-2 + 30s Vibe-Coding Upgrade deterministic render hook for offline video pipelines (video/render_italy_30s.mjs).
 * Injected by motion_fx.js only when the URL has ?render=1; never referenced by index.html, so normal visitors
 * download and run none of it. Reuses timelapse.js's bake path (palette, relief, waterlines, feather),
 * pre-rasterises epochs at 2x, supports preloaded 3D transparent figurine sprites (__PP_RENDER_LOAD_SPRITES__),
 * exact map-anchored routes, callout badges, kinetic title cards, timeline rail, particles, and wax seal.
 * All visible text is passed in by the caller; this file holds no copy strings.
 * New file (not upstream code). GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const BAKE = 2; // bake at 2x output size so camera dollies stay razor sharp
  const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif';
  const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const st = { ctrl: null, canvas: null, frames: new Map(), sprites: new Map(), bg: null, size: '', geom: null };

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

  async function loadSprites(map) {
    const entries = Object.entries(map || {});
    for (const [key, src] of entries) {
      if (!src) continue;
      const img = new Image();
      img.src = src;
      await img.decode();
      st.sprites.set(key, img);
    }
    return { count: st.sprites.size };
  }

  // Fit pack.bounds (the peninsula) into a wxh canvas: world -> baked canvas is bx = a*wx + e, by = a*wy + f.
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

  function cameraWindow(srcW, srcH, w, h, cam) {
    const k = Math.max(1, cam.k || 1);
    const sw = srcW / k;
    const sh = srcH / k;
    const cx = cam.cx == null ? 0.5 : cam.cx;
    const cy = cam.cy == null ? 0.5 : cam.cy;
    const sx = Math.max(0, Math.min(srcW - sw, cx * srcW - sw / 2)) + (cam.shakeX || 0);
    const sy = Math.max(0, Math.min(srcH - sh, cy * srcH - sh / 2)) + (cam.shakeY || 0);
    return { sx, sy, sw, sh, scaleX: w / sw, scaleY: h / sh };
  }

  function geoToScreen(lat, lng, cw) {
    if (!st.ctrl || !st.geom) return { x: 0, y: 0 };
    const p = st.ctrl.geoToWorld(lat, lng);
    const bx = st.geom.m.a * p.x + st.geom.m.e;
    const by = st.geom.m.a * p.y + st.geom.m.f;
    return { x: (bx - cw.sx) * cw.scaleX, y: (by - cw.sy) * cw.scaleY };
  }

  function roundRect(x, rx, ry, rw, rh, rad) {
    const r = Math.min(rad, rw / 2, rh / 2);
    x.beginPath();
    x.moveTo(rx + r, ry);
    x.lineTo(rx + rw - r, ry);
    x.arcTo(rx + rw, ry, rx + rw, ry + r, r);
    x.lineTo(rx + rw, ry + rh - r);
    x.arcTo(rx + rw, ry + rh, rx + rw - r, ry + rh, r);
    x.lineTo(rx + r, ry + rh);
    x.arcTo(rx, ry + rh, rx, ry + rh - r, r);
    x.lineTo(rx, ry + r);
    x.arcTo(rx, ry, rx + r, ry, r);
    x.closePath();
  }

  function drawEpoch(x, src, w, h, cw, alpha) {
    if (!src || alpha <= 0) return;
    x.globalAlpha = alpha;
    x.drawImage(src, cw.sx, cw.sy, cw.sw, cw.sh, 0, 0, w, h);
    x.globalAlpha = 1;
  }

  function drawRoutes(x, routes, cw) {
    if (!Array.isArray(routes)) return;
    for (const rt of routes) {
      const p = Math.max(0, Math.min(1, rt.progress == null ? 1 : rt.progress));
      if (p <= 0 || !Array.isArray(rt.pts) || rt.pts.length < 2) continue;
      const scr = rt.pts.map(([la, ln]) => geoToScreen(la, ln, cw));
      const segs = [];
      let total = 0;
      for (let i = 0; i < scr.length - 1; i++) {
        const d = Math.hypot(scr[i + 1].x - scr[i].x, scr[i + 1].y - scr[i].y);
        segs.push({ a: scr[i], b: scr[i + 1], d });
        total += d;
      }
      if (total <= 1) continue;
      let rem = total * p;
      const out = [scr[0]];
      let tip = scr[0];
      let dir = 0;
      for (const s of segs) {
        if (rem >= s.d) {
          out.push(s.b);
          tip = s.b;
          dir = Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x);
          rem -= s.d;
        } else {
          const t = s.d > 0 ? rem / s.d : 0;
          tip = { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t };
          out.push(tip);
          dir = Math.atan2(s.b.y - s.a.y, s.b.x - s.a.x);
          break;
        }
      }
      x.save();
      x.globalAlpha = rt.alpha == null ? 0.92 : rt.alpha;
      x.lineCap = 'round';
      x.lineJoin = 'round';
      // Glow halo
      x.strokeStyle = rt.glow || 'rgba(243, 238, 228, 0.78)';
      x.lineWidth = (rt.width || 4.5) + 4;
      x.beginPath();
      out.forEach((pt, idx) => (idx ? x.lineTo(pt.x, pt.y) : x.moveTo(pt.x, pt.y)));
      x.stroke();
      // Main dashed animated ink line
      x.strokeStyle = rt.color || '#b5452f';
      x.lineWidth = rt.width || 4.5;
      if (rt.dashed) x.setLineDash([12, 8]);
      x.beginPath();
      out.forEach((pt, idx) => (idx ? x.lineTo(pt.x, pt.y) : x.moveTo(pt.x, pt.y)));
      x.stroke();
      x.setLineDash([]);
      // Arrowhead at advancing front tip
      x.translate(tip.x, tip.y);
      x.rotate(dir);
      x.fillStyle = rt.color || '#b5452f';
      x.strokeStyle = '#f6efe2';
      x.lineWidth = 2;
      x.beginPath();
      x.moveTo(10, 0);
      x.lineTo(-9, -7.5);
      x.lineTo(-5, 0);
      x.lineTo(-9, 7.5);
      x.closePath();
      x.fill();
      x.stroke();
      x.restore();
    }
  }

  function drawCallouts(x, callouts, cw) {
    if (!Array.isArray(callouts)) return;
    for (const c of callouts) {
      const a = Math.max(0, Math.min(1, c.alpha == null ? 1 : c.alpha));
      if (a <= 0.01) continue;
      const pt = c.lat != null ? geoToScreen(c.lat, c.lng, cw) : { x: (c.x || 0.5) * cw.scaleX, y: (c.y || 0.5) * cw.scaleY };
      const sc = c.scale == null ? 1 : c.scale;
      x.save();
      x.globalAlpha = a;
      x.fillStyle = c.dot || '#b5452f';
      x.strokeStyle = '#f6efe2';
      x.lineWidth = 2;
      x.beginPath();
      x.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
      x.fill();
      x.stroke();
      const bx = pt.x + (c.dx || 0);
      const by = pt.y + (c.dy == null ? -24 : c.dy);
      x.font = `700 13px ${SANS}`;
      const tw = x.measureText(c.text || '').width;
      const pw = tw + 16;
      const ph = 24;
      x.translate(bx, by);
      x.scale(sc, sc);
      x.shadowColor = 'rgba(28, 22, 16, 0.28)';
      x.shadowBlur = 10;
      x.shadowOffsetY = 3;
      x.fillStyle = c.bg || 'rgba(243, 238, 228, 0.96)';
      roundRect(x, -pw / 2, -ph / 2, pw, ph, 12);
      x.fill();
      x.shadowBlur = 0;
      x.strokeStyle = c.border || '#b5452f';
      x.lineWidth = 1.4;
      x.stroke();
      x.fillStyle = c.fg || '#2b2622';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(c.text || '', 0, 0.5);
      x.restore();
    }
  }

  function drawSprites(x, sprites, w, h, cw) {
    if (!Array.isArray(sprites)) return;
    for (const sp of sprites) {
      const img = st.sprites.get(sp.id);
      const a = Math.max(0, Math.min(1, sp.alpha == null ? 1 : sp.alpha));
      if (!img || a <= 0.01) continue;
      let fx = (sp.x == null ? 0.5 : sp.x) * w;
      let fy = (sp.y == null ? 0.5 : sp.y) * h;
      if (sp.lat != null && sp.lng != null) {
        const pt = geoToScreen(sp.lat, sp.lng, cw);
        fx = pt.x + (sp.ox || 0);
        fy = pt.y + (sp.oy || 0);
      }
      const targetH = (sp.size == null ? 0.34 : sp.size) * h;
      const targetW = targetH * (img.width / (img.height || 1));
      const sx = sp.scaleX == null ? 1 : sp.scaleX;
      const sy = sp.scaleY == null ? 1 : sp.scaleY;
      const jump = sp.jumpY || 0;
      // Keep full figurine + tag cleanly inside safe frame (never clip hats at top or overlap bottom rail).
      const minFy = targetH + h * 0.06;
      const maxFy = h * 0.835;
      fx = Math.max(targetW * 0.55 + w * 0.02, Math.min(w - targetW * 0.55 - w * 0.02, fx));
      fy = Math.max(minFy, Math.min(maxFy, fy));

      x.save();
      x.globalAlpha = a;
      // Grounded cast shadow & pedestal ring at base anchor
      x.fillStyle = 'rgba(28, 20, 12, 0.34)';
      x.beginPath();
      x.ellipse(fx, fy, Math.max(12, targetW * 0.38 * sx), Math.max(5, targetW * 0.11), 0, 0, Math.PI * 2);
      x.fill();
      if (sp.ring > 0) {
        x.strokeStyle = sp.ringColor || 'rgba(198, 149, 43, 0.85)';
        x.lineWidth = 2.5;
        x.beginPath();
        x.ellipse(fx, fy, targetW * (0.42 + sp.ring * 0.25), targetW * (0.14 + sp.ring * 0.08), 0, 0, Math.PI * 2);
        x.stroke();
      }

      // Draw figurine anchored at bottom center, bouncing upward cleanly
      x.save();
      x.translate(fx, fy - jump);
      if (sp.rot) x.rotate(sp.rot);
      x.scale(sx, sy);
      x.shadowColor = 'rgba(22, 16, 10, 0.42)';
      x.shadowBlur = 18;
      x.shadowOffsetY = 8;
      x.drawImage(img, -targetW / 2, -targetH, targetW, targetH);
      x.restore();

      if (sp.tag) {
        x.font = `700 ${Math.round(h * 0.019)}px ${SANS}`;
        const tw = x.measureText(sp.tag).width;
        const pw = tw + 18;
        const ph = 24;
        const ty = fy + 15;
        x.fillStyle = sp.tagBg || 'rgba(38, 30, 24, 0.92)';
        roundRect(x, fx - pw / 2, ty - ph / 2, pw, ph, 12);
        x.fill();
        x.strokeStyle = sp.tagBorder || '#c6952b';
        x.lineWidth = 1.2;
        x.stroke();
        x.fillStyle = '#f6efe2';
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText(sp.tag, fx, ty + 0.5);
      }
      x.restore();
    }
  }

  function drawParticles(x, particles, w, h) {
    if (!Array.isArray(particles)) return;
    x.save();
    for (const p of particles) {
      if ((p.alpha || 0) <= 0.01) continue;
      x.globalAlpha = p.alpha;
      x.fillStyle = p.color || '#e3b341';
      x.beginPath();
      x.arc(p.x * w, p.y * h, p.r || 2.5, 0, Math.PI * 2);
      x.fill();
    }
    x.restore();
  }

  function drawCard(x, o, w, h) {
    const ca = o.captionAlpha == null ? 1 : o.captionAlpha;
    if (o.headline && ca > 0.01) {
      const slide = o.cardSlide == null ? 0 : o.cardSlide;
      const cw = Math.round(w * 0.34);
      const pad = 18;
      x.save();
      x.globalAlpha = ca;
      x.font = `700 ${Math.round(h * 0.044)}px ${SERIF}`;
      const hLines = wrapWords(x, o.headline, cw - pad * 2 - 12);
      x.font = `500 ${Math.round(h * 0.025)}px ${SANS}`;
      const sLines = o.subline ? wrapWords(x, o.subline, cw - pad * 2 - 12) : [];
      const hStep = Math.round(h * 0.052);
      const sStep = Math.round(h * 0.034);
      const ch = pad * 2 + (o.badge ? 26 : 0) + hLines.length * hStep + (sLines.length ? 8 + sLines.length * sStep : 0);
      const cx = (o.cardX == null ? w * 0.62 : o.cardX * w) + slide;
      const cy = o.cardY == null ? h * 0.10 : o.cardY * h;

      x.shadowColor = 'rgba(20, 14, 10, 0.36)';
      x.shadowBlur = 22;
      x.shadowOffsetY = 8;
      x.fillStyle = 'rgba(34, 28, 24, 0.90)';
      roundRect(x, cx, cy, cw, ch, 14);
      x.fill();
      x.shadowBlur = 0;
      x.fillStyle = '#c6952b';
      roundRect(x, cx, cy + 12, 4.5, ch - 24, 2);
      x.fill();

      let curY = cy + pad;
      if (o.badge) {
        x.font = `700 ${Math.round(h * 0.018)}px ${SANS}`;
        x.fillStyle = '#e5a93c';
        x.textAlign = 'left';
        x.textBaseline = 'top';
        x.fillText(o.badge.toUpperCase(), cx + pad + 10, curY);
        curY += 26;
      }
      x.font = `700 ${Math.round(h * 0.044)}px ${SERIF}`;
      x.fillStyle = '#f8f2e6';
      x.textAlign = 'left';
      x.textBaseline = 'top';
      for (const ln of hLines) {
        x.fillText(ln, cx + pad + 10, curY);
        curY += hStep;
      }
      if (sLines.length) {
        curY += 6;
        x.font = `500 ${Math.round(h * 0.025)}px ${SANS}`;
        x.fillStyle = '#ded4c3';
        for (const ln of sLines) {
          x.fillText(ln, cx + pad + 10, curY);
          curY += sStep;
        }
      }
      x.restore();
      return;
    }

    // Legacy 11s card path (kept for backwards compatibility)
    if (o.caption && ca > 0) {
      x.save();
      x.globalAlpha = ca;
      const fs = Math.round(h * 0.05);
      x.font = `${fs}px ${SERIF}`;
      x.textAlign = 'left';
      const lines = wrapWords(x, o.caption, w * 0.27);
      const x0 = w * 0.69;
      const y0 = h * 0.5 - (lines.length * fs * 1.25) / 2;
      x.fillStyle = '#b5452f';
      x.fillRect(x0 - fs * 0.6, y0, 3, lines.length * fs * 1.25);
      x.fillStyle = '#2b2622';
      lines.forEach((ln, i) => x.fillText(ln, x0, y0 + fs * (1 + i * 1.25)));
      x.restore();
    }
  }

  function wrapWords(x, text, maxW) {
    const lines = [];
    for (const word of String(text).split(' ')) {
      const last = lines[lines.length - 1];
      if (last && x.measureText(`${last} ${word}`).width <= maxW) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    return lines;
  }

  function drawRail(x, rail, w, h, credits) {
    if (!rail || !Array.isArray(rail.stops)) return;
    const x0 = w * 0.06;
    const x1 = w * 0.94;
    const ry = h * 0.892;
    const p = Math.max(0, Math.min(1, rail.progress || 0));
    x.save();
    x.fillStyle = 'rgba(28, 22, 18, 0.86)';
    roundRect(x, w * 0.035, h * 0.862, w * 0.93, h * 0.122, 14);
    x.fill();
    x.strokeStyle = 'rgba(243, 238, 228, 0.22)';
    x.lineWidth = 4;
    x.lineCap = 'round';
    x.beginPath();
    x.moveTo(x0, ry);
    x.lineTo(x1, ry);
    x.stroke();
    x.strokeStyle = '#c84b31';
    x.lineWidth = 4.5;
    x.beginPath();
    x.moveTo(x0, ry);
    x.lineTo(x0 + (x1 - x0) * p, ry);
    x.stroke();

    const n = rail.stops.length;
    rail.stops.forEach((lbl, idx) => {
      const sx = x0 + ((x1 - x0) * idx) / Math.max(1, n - 1);
      const passed = p >= idx / Math.max(1, n - 1) - 0.01;
      x.fillStyle = passed ? '#e5a93c' : '#8b8176';
      x.beginPath();
      x.arc(sx, ry, passed ? 5.5 : 4, 0, Math.PI * 2);
      x.fill();
      x.font = `${passed ? 700 : 500} ${Math.round(h * 0.018)}px ${SANS}`;
      x.fillStyle = passed ? '#f8f2e6' : 'rgba(243, 238, 228, 0.62)';
      x.textAlign = 'center';
      x.textBaseline = 'top';
      x.fillText(lbl, sx, ry + 8);
    });
    if (credits) {
      x.font = `500 ${Math.round(h * 0.0155)}px ${SANS}`;
      x.fillStyle = 'rgba(243, 238, 228, 0.68)';
      x.textAlign = 'center';
      x.textBaseline = 'top';
      x.fillText(credits, w / 2, ry + 29);
    }
    x.restore();
  }

  function drawSeal(x, cx, cy, r, p) {
    if (p <= 0) return;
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
      const p = st.ctrl.geoToWorld(cam.lat, cam.lng);
      cam.cx = (st.geom.m.a * p.x + st.geom.m.e) / st.geom.w;
      cam.cy = (st.geom.m.a * p.y + st.geom.m.f) / st.geom.h;
    }
    const baseSrc = st.frames.get(o.from);
    const cw = baseSrc ? cameraWindow(baseSrc.width, baseSrc.height, w, h, cam) : { sx: 0, sy: 0, sw: w, sh: h, scaleX: 1, scaleY: 1 };

    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalCompositeOperation = 'source-over';
    x.fillStyle = '#efe8da';
    x.fillRect(0, 0, w, h);
    drawEpoch(x, baseSrc, w, h, cw, 1);
    if (o.to && o.to !== o.from) drawEpoch(x, st.frames.get(o.to), w, h, cw, Math.max(0, Math.min(1, o.mix || 0)));

    drawRoutes(x, o.routes, cw);
    drawCallouts(x, o.callouts, cw);

    // Sepia vignette + optional beat-drop warm flash
    const v = o.vignette == null ? 0.35 : o.vignette;
    const g = x.createRadialGradient(w / 2, h / 2, h * 0.34, w / 2, h / 2, h * 0.96);
    g.addColorStop(0, 'rgba(92,64,38,0)');
    g.addColorStop(1, `rgba(48,34,20,${(0.62 * v).toFixed(3)})`);
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
    if (o.flash > 0) {
      x.fillStyle = `rgba(255, 238, 200, ${Math.min(0.45, o.flash).toFixed(3)})`;
      x.fillRect(0, 0, w, h);
    }

    drawParticles(x, o.particles, w, h);
    drawSprites(x, o.sprites, w, h, cw);

    if (o.year != null) {
      const yp = o.yearPop || 1;
      x.save();
      x.translate(w * 0.045, h * 0.065);
      x.scale(yp, yp);
      x.font = `700 ${Math.round(h * 0.11)}px ${SERIF}`;
      x.textAlign = 'left';
      x.textBaseline = 'top';
      x.lineWidth = 6;
      x.strokeStyle = 'rgba(243, 238, 228, 0.92)';
      x.lineJoin = 'round';
      x.strokeText(String(o.year), 0, 0);
      x.fillStyle = o.yearColor || '#2b2622';
      x.fillText(String(o.year), 0, 0);
      x.restore();
    }

    drawCard(x, o, w, h);
    drawRail(x, o.rail, w, h, (o.creditsAlpha == null || o.creditsAlpha > 0) ? o.credits : '');
    drawSeal(x, w * (o.sealX == null ? 0.88 : o.sealX), h * (o.sealY == null ? 0.2 : o.sealY), h * 0.075, o.seal || 0);

    const cr = o.creditsAlpha == null ? 1 : o.creditsAlpha;
    if (o.credits && cr > 0 && !o.rail) {
      x.save();
      x.globalAlpha = cr;
      x.font = `500 ${Math.round(h * 0.019)}px ${SANS}`;
      x.textAlign = 'center';
      x.textBaseline = 'alphabetic';
      x.fillStyle = 'rgba(43,38,34,0.82)';
      x.fillText(o.credits, w / 2, h * 0.965);
      x.restore();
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
    root.__PP_RENDER_LOAD_SPRITES__ = (m) => loadSprites(m);
    root.__PP_RENDER_READY__ = true;
  }

  root.PP_RENDER = { attach, fitGeom };
})(typeof window !== 'undefined' ? window : globalThis);
