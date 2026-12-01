/**
 * V2A-1 map motion: lazy relief raster, static coastline waterlines, pin drop + ink ripple, reveal choreography
 * (arc, answer seal, avoided distance label, odometer score), wax seal + local gold flakes on close hits,
 * year-pill flip, polity bubble seal. Pure curves are exported for unit tests (tests/unit/motion_fx.test.mjs).
 * Curves follow v2a-content-pack.md §4 (MIT motion catalogue maths, re-implemented here).
 * Zero-spoiler rule: nothing in this file draws a point or a line before the server reveal; the only
 * pre-guess effects are whole-polity ones (stageFocus) and the year flip.
 * New file (not upstream code). GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const t = (k, v) => root.PP_COPY.t(k, v);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const MAJOR_CITIES = ['rome', 'florence', 'venice', 'milan', 'naples'];
  const MIN_REVEAL_KM = 120;
  const KM_PER_DEG_LAT = 110.574;
  const KM_PER_DEG_LNG_EQ = 111.32;
  const ARC_MS = 550;
  const SEAL_MS = 250;
  const FLAKES_MS = 600;
  // Stage-card polity named in the copy (tour stop index → QID). Only whole-polity highlights, never a point.
  const STAGE_FOCUS = { 1: 'Q170174', 4: 'Q2577303' };

  // ---------- pure curves (unit-tested) ----------
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const spring = (t) => 1 - Math.exp(-6.5 * t) * Math.cos(16 * t);
  const easeOutCubic = (p) => 1 - Math.pow(1 - clamp01(p), 3);
  const smoothstep = (p) => { const x = clamp01(p); return x * x * (3 - 2 * x); };
  const odometer = (target, p) => Math.round(target * (1 - Math.pow(1 - clamp01(p), 4)));
  const scorePop = (t) => 1 + 0.06 * Math.exp(-7 * t) * Math.cos(15 * t);
  const reduceMotion = () => Boolean(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const narrowScreen = () => Boolean(root.matchMedia && root.matchMedia('(max-width: 480px)').matches);
  const flakeCount = (narrow) => (narrow ? 12 : 24);

  // World units spanned by `km` around (lat, lng), using the pack projector (max of the two axes).
  function kmToWorld(project, lat, lng, km) {
    const a = project(lat, lng);
    const dLat = km / KM_PER_DEG_LAT;
    const dLng = km / (KM_PER_DEG_LNG_EQ * Math.cos((lat * Math.PI) / 180));
    const b = project(lat + dLat, lng);
    const c = project(lat, lng + dLng);
    return Math.max(Math.abs(b.y - a.y), Math.abs(c.x - a.x));
  }

  // Grow a world box around its centre so each side is at least `min` world units.
  function expandBox(x0, y0, x1, y1, min) {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const w = Math.max(x1 - x0, min) / 2;
    const hh = Math.max(y1 - y0, min) / 2;
    return [cx - w, cy - hh, cx + w, cy + hh];
  }

  // Distance label placement in screen px: try offsets perpendicular to the arc, slide along the arc when
  // obstacles (city/polity labels) are supplied, and keep the first box that clears both pins (radius r)
  // and obstacle boxes. Returns { dx, dy } relative to the arc midpoint.
  function placeArcLabel(o) {
    const { gx, gy, ax, ay, mx, my, w, h } = o;
    const r = o.r || 14;
    const obs = Array.isArray(o.obstacles) ? o.obstacles : [];
    let nx = -(ay - gy);
    let ny = ax - gx;
    const len = Math.hypot(nx, ny);
    if (len < 1e-6) { nx = 0; ny = -1; } else { nx /= len; ny /= len; }
    if (ny > 0) { nx = -nx; ny = -ny; } // prefer the upper side
    const cands = [];
    const dists = obs.length ? [0, 16, 26, 38, 52, 66] : [0, 16, 26, 38, 52];
    const anchors = obs.length ? [0.5, 0.36, 0.64, 0.24, 0.76] : [0.5];
    for (const tPos of anchors) {
      const sx = tPos === 0.5 ? 0 : (gx + (ax - gx) * tPos) - mx;
      const sy = tPos === 0.5 ? 0 : (gy + (ay - gy) * tPos) - my;
      for (const d of dists) {
        cands.push([sx + nx * d, sy + ny * d]);
        if (d > 0) cands.push([sx - nx * d, sy - ny * d]);
      }
    }
    cands.push([0, -(r + h)], [0, r + h], [r + w / 2 + 4, 0], [-(r + w / 2 + 4), 0]);
    const hit = (bx, by, cx, cy) => {
      const qx = Math.max(bx - w / 2, Math.min(cx, bx + w / 2));
      const qy = Math.max(by - h / 2, Math.min(cy, by + h / 2));
      return Math.hypot(qx - cx, qy - cy) < r;
    };
    const obsOverlap = (bx, by) => {
      if (!obs.length) return 0;
      const pad = 4;
      let area = 0;
      for (const b of obs) {
        const ox = Math.min(bx + w / 2 + pad, b.x1) - Math.max(bx - w / 2 - pad, b.x0);
        const oy = Math.min(by + h / 2 + pad, b.y1) - Math.max(by - h / 2 - pad, b.y0);
        if (ox > 0 && oy > 0) area += ox * oy;
      }
      return area;
    };
    let best = null;
    let bestArea = Infinity;
    for (const [dx, dy] of cands) {
      const bx = mx + dx;
      const by = my + dy;
      if (hit(bx, by, gx, gy) || hit(bx, by, ax, ay)) continue;
      const ov = obsOverlap(bx, by);
      if (ov === 0) return { dx, dy };
      if (ov < bestArea) { bestArea = ov; best = [dx, dy]; }
    }
    return best ? { dx: best[0], dy: best[1] } : { dx: 0, dy: -(r + h) * 2 };
  }

  // Deterministic flake burst: initial velocities (px/s) from a seed; positions under 420 px/s² gravity.
  function flakes(n, seed) {
    let s = (seed >>> 0) || 1;
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    const out = [];
    for (let i = 0; i < n; i++) {
      const ang = -Math.PI / 2 + (rnd() - 0.5) * Math.PI * 1.3;
      const sp = 70 + rnd() * 90;
      out.push({ vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, size: 1.4 + rnd() * 2, hue: rnd() });
    }
    return out;
  }
  function flakeAt(f, tSec) {
    return { x: f.vx * tSec, y: f.vy * tSec + 0.5 * 420 * tSec * tSec };
  }
  function flakeAlpha(p) {
    if (p < 0.1) return p / 0.1; // fade in over the first 0.06 s of 0.6 s
    if (p > 0.7) return Math.max(0, (1 - p) / 0.3);
    return 1;
  }

  function tween(ms, step, done) {
    if (reduceMotion() || ms <= 0) { step(1); if (done) done(); return () => {}; }
    const t0 = performance.now();
    let raf = 0;
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / ms);
      step(p, (now - t0) / 1000);
      if (p < 1) raf = requestAnimationFrame(tick);
      else if (done) done();
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }

  function sfx(kind) {
    if (root.PP_SFX) root.PP_SFX.play(kind);
  }

  // ---------- controller mixin ----------
  class MotionFxMixin {
    // Called once from _initMap: waterlines from the modern land shapes, relief raster after the first paint.
    _fxInit() {
      if (this._fxReady) return;
      this._fxReady = true;
      const once = () => {
        this.svg.removeEventListener('pp:polities', once);
        const idle = root.requestIdleCallback || ((fn) => setTimeout(fn, 200));
        requestAnimationFrame(() => idle(() => this._fxLoadRelief()));
      };
      this.svg.addEventListener('pp:polities', once);
      this.svg.addEventListener('pp:polities', () => this._fxPolitiesLanded());
      // V2A-2 offline video hook: only with ?render=1; js/render_hook.js is injected then, never otherwise.
      if (/[?&]render=1(?:&|$)/.test(root.location.search)) {
        const s = document.createElement('script');
        s.src = '/js/render_hook.js';
        s.onload = () => root.PP_RENDER && root.PP_RENDER.attach(this);
        document.head.appendChild(s);
      }
    }

    // <image id="layer-relief"> inside #world, before the waterlines and polities, aligned to pack.clip_bounds.
    _fxLoadRelief() {
      if (this._id('layer-relief')) return;
      const cb = this.pack.clip_bounds;
      if (!cb || !this.projector) return;
      const [x0, y0] = this.projector.toScreen(cb.west, cb.north);
      const [x1, y1] = this.projector.toScreen(cb.east, cb.south);
      const img = this._svgNode('image', {
        id: 'layer-relief', class: 'relief', x: x0.toFixed(2), y: y0.toFixed(2),
        width: (x1 - x0).toFixed(2), height: (y1 - y0).toFixed(2), preserveAspectRatio: 'none', 'aria-hidden': 'true',
      });
      img.addEventListener('load', () => img.classList.add('is-loaded'));
      const before = this._id('layer-waterlines') || this.grpPolities;
      before.parentNode.insertBefore(img, before);
      img.setAttribute('href', root.PP_PACK.dataUrl('/data/italy/relief.webp'));
      return img;
    }

    // Three static strokes under the polities (3 / 6 / 10 px, receding opacity). No live filters.
    _fxWaterlines(fc) {
      let g = this._id('layer-waterlines');
      if (!g) {
        g = this._svgNode('g', { id: 'layer-waterlines', 'aria-hidden': 'true' });
        this.grpPolities.parentNode.insertBefore(g, this.grpPolities);
      }
      g.textContent = '';
      const d = fc.features.map((f) => this.projector.shapeToSvgPath(f.geometry, false)).filter(Boolean).join('');
      if (!d) return g;
      for (const i of [3, 2, 1]) this._svgNode('path', { d, class: `waterline w${i}` }, g);
      return g;
    }

    _fxPolitiesLanded() {
      const g = this.grpPolities;
      if (!g || reduceMotion()) return;
      g.classList.remove('is-fading-in');
      void g.getBoundingClientRect();
      g.classList.add('is-fading-in');
    }

    // Pre-guess only: one breath on the whole polity the stage card names (if any). No points or lines.
    _fxStageFocus(stopIdx, year) {
      const q = STAGE_FOCUS[stopIdx];
      if (!q) return false;
      const apply = () => {
        if (String(this.grpPolities.dataset.year) !== String(year)) return false;
        const el = this.grpPolities.querySelector(`path[data-q="${q}"]`);
        if (!el) return false;
        el.classList.add('is-stage-focus');
        setTimeout(() => el.classList.remove('is-stage-focus'), 1800);
        return true;
      };
      if (apply()) return true;
      const on = () => { this.svg.removeEventListener('pp:polities', on); apply(); };
      this.svg.addEventListener('pp:polities', on);
      return true;
    }

    _fxMinRevealSpan(lat, lng) {
      return kmToWorld((a, b) => this.geoToWorld(a, b), lat, lng, MIN_REVEAL_KM);
    }

    // Pin drop: 24 px fall with spring settle, a small squash, then an ink ripple.
    _fxPinDrop(g, x, y) {
      sfx('pin');
      if (reduceMotion() || !g) return;
      const s = this._pxPerWorld();
      tween(300, (p) => {
        const k = spring(p); // normalised t over the 300 ms duration
        const dy = (1 - k) * -24 / s;
        const sq = p > 0.55 && p < 0.8 ? 0.9 : 1;
        g.setAttribute('transform', `translate(0 ${dy.toFixed(3)}) translate(${x} ${y}) scale(${(2 - sq).toFixed(2)} ${sq}) translate(${-x} ${-y})`);
      }, () => {
        g.removeAttribute('transform');
        this._fxRipple(x, y, 'fx-ripple');
      });
    }

    _fxRipple(x, y, cls) {
      if (reduceMotion()) return null;
      const c = this._svgNode('circle', { class: cls || 'fx-ripple', cx: x, cy: y, 'data-r': 0, r: 0 }, this.grpChallenge);
      tween(550, (p) => {
        const r = 26 * easeOutCubic(p);
        c.dataset.r = r.toFixed(2);
        c.setAttribute('r', (r / this._pxPerWorld()).toFixed(3));
        c.setAttribute('opacity', (0.45 * (1 - p)).toFixed(3));
      }, () => c.remove());
      return c;
    }

    // After the server reveal: ink ripple at the answer, label avoidance once the camera settles,
    // answer-polity pulse, and the wax seal + flakes on a close hit.
    _fxReveal(guess, ans, reveal) {
      const hitKm = (this.pack.emoji && this.pack.emoji[0] && this.pack.emoji[0].lt_km) || 15;
      const close = Number(reveal.km) < hitKm;
      const settle = reduceMotion() ? 0 : 460;
      setTimeout(() => this._fxPlaceArcLabel(guess, ans), settle);
      setTimeout(() => {
        if (!this.challenge || !this.challenge.answered) return;
        this._fxRipple(ans.x, ans.y, 'fx-ripple is-ink');
        this._fxPulseAnswerPolity(reveal.answer, reveal.card && reveal.card.polity_feature);
        if (close) this._fxSeal(ans);
      }, reduceMotion() ? 0 : ARC_MS);
      return close;
    }

    _fxPlaceArcLabel(guess, ans) {
      const label = this.grpChallenge && this.grpChallenge.querySelector('.arc-label');
      if (!label) return null;
      const s = this._pxPerWorld();
      const mx = Number(label.getAttribute('x'));
      const my = Number(label.getAttribute('y'));
      const w = label.textContent.length * 15 * 0.58;
      const obstacles = [];
      if (this.svg && this.svg.createSVGPoint && this.svg.getScreenCTM) {
        const ctm = this.svg.getScreenCTM();
        if (ctm) {
          const pt = this.svg.createSVGPoint();
          pt.x = mx * this.camera.k + this.camera.x;
          pt.y = my * this.camera.k + this.camera.y;
          const mc = pt.matrixTransform(ctm);
          const ox = mc.x - mx * s;
          const oy = mc.y - my * s;
          const layers = [this._id('layer-cities'), this._id('layer-labels')];
          for (const lay of layers) {
            if (!lay || (lay.classList && lay.classList.contains('is-hidden'))) continue;
            for (const tag of lay.id === 'layer-cities' ? ['text', 'circle'] : ['text']) {
              lay.querySelectorAll(tag).forEach((el) => {
                const br = el.getBoundingClientRect();
                if (br.width > 0 && br.height > 0) {
                  obstacles.push({ x0: br.left - ox, y0: br.top - oy, x1: br.right - ox, y1: br.bottom - oy });
                }
              });
            }
          }
        }
      }
      const off = placeArcLabel({ gx: guess.x * s, gy: guess.y * s, ax: ans.x * s, ay: ans.y * s, mx: mx * s, my: my * s, w, h: 18, r: 14, obstacles });
      label.removeAttribute('dy');
      label.setAttribute('dominant-baseline', 'middle');
      label.setAttribute('x', (mx + off.dx / s).toFixed(3));
      label.setAttribute('y', (my + off.dy / s).toFixed(3));
      label.classList.add('is-placed');
      return off;
    }

    // V4 CP21 (R10-5): no pulse when the card names no ruler (polity hidden); the ink ripple stays.
    _fxPulseAnswerPolity(answer, polityFeature) {
      if (!polityFeature || !this.grpPolities) return false;
      const q = (n) => this.grpPolities.querySelector(`path[data-n="${CSS.escape(String(n))}"]`);
      let el = q(polityFeature);
      if (!el && answer && typeof this.polityAt === 'function') {
        const p = this.polityAt({ lat: answer.lat, lng: answer.lng });
        el = p ? q(p.n) : null;
      }
      if (!el) return false;
      el.classList.add('is-answer-pulse');
      setTimeout(() => el.classList.remove('is-answer-pulse'), 1300);
      return true;
    }

    // Wax seal (spring, 250 ms) with 8 copperplate ticks, then the local flake canvas.
    _fxSeal(ans) {
      sfx('seal');
      const g = this._svgNode('g', { class: 'fx-seal', 'data-sx': ans.x, 'data-sy': ans.y, 'data-k': 0, role: 'img', 'aria-label': t('play.bullseye_stamp') }, this.grpChallenge);
      this._svgNode('circle', { class: 'seal-wax', r: 15 }, g);
      this._svgNode('circle', { class: 'seal-ring', r: 10.5 }, g);
      this._svgNode('path', { class: 'seal-mark', d: 'M-4 0L-1 3.5L5 -4' }, g);
      const ticks = this._svgNode('g', { class: 'seal-ticks' }, g);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        this._svgNode('line', { x1: Math.cos(a) * 19, y1: Math.sin(a) * 19, x2: Math.cos(a) * 25, y2: Math.sin(a) * 25 }, ticks);
      }
      const apply = (k) => { g.dataset.k = k.toFixed(3); this._rescalePins(); };
      tween(SEAL_MS, (p) => apply(spring(p)), () => apply(1));
      tween(350, (p) => ticks.setAttribute('opacity', (1 - p).toFixed(3)));
      this._fxFlakes(ans);
      return g;
    }

    // Local 160x160 canvas centred on the answer; removed from the DOM at 600 ms. Never full-screen.
    _fxFlakes(ans) {
      if (reduceMotion()) return null;
      const vf = this._id('viewport-frame');
      if (!vf) return null;
      const lat = this.worldToGeo(ans.x, ans.y);
      const c = this.geoToClient(lat.lat, lat.lng);
      const r = vf.getBoundingClientRect();
      const cv = document.createElement('canvas');
      cv.className = 'fx-flakes';
      cv.width = 160;
      cv.height = 160;
      cv.setAttribute('aria-hidden', 'true');
      cv.style.left = `${(c.x - r.left - 80).toFixed(1)}px`;
      cv.style.top = `${(c.y - r.top - 80).toFixed(1)}px`;
      vf.appendChild(cv);
      const ctx = cv.getContext && cv.getContext('2d');
      const list = flakes(flakeCount(narrowScreen()), Math.round(ans.x * 131 + ans.y * 17));
      cv.dataset.count = String(list.length);
      tween(FLAKES_MS, (p, sec) => {
        if (!ctx) return;
        ctx.clearRect(0, 0, 160, 160);
        ctx.globalAlpha = flakeAlpha(p);
        for (const f of list) {
          const q = flakeAt(f, sec);
          ctx.fillStyle = f.hue < 0.5 ? '#c6952b' : '#e2c06a';
          ctx.fillRect(80 + q.x - f.size / 2, 80 + q.y - f.size / 2, f.size, f.size * 0.6);
        }
      }, () => cv.remove());
      return cv;
    }

    // Score odometer: quartic ease over 550 ms, then a small serif pop.
    _fxCountUp(el, target, fmt) {
      if (reduceMotion()) { el.textContent = fmt(target); return; }
      tween(ARC_MS, (p) => { el.textContent = fmt(odometer(target, p)); }, () => {
        el.textContent = fmt(target);
        tween(400, (p, sec) => { el.style.transform = `scale(${scorePop(sec).toFixed(4)})`; }, () => { el.style.transform = ''; });
      });
      setTimeout(() => { el.textContent = fmt(target); }, ARC_MS + 80);
    }

    // Year pill / chips: short flip (CSS class, 260 ms) plus a paper turn when the year really changed.
    _fxFlip(el, changed) {
      if (!el || !changed) return;
      sfx('paper');
      if (reduceMotion()) return;
      el.classList.remove('is-flip');
      void el.offsetWidth;
      el.classList.add('is-flip');
    }

    // Small decorative wax seal for the polity bubble.
    _fxBubbleSeal() {
      const s = document.createElementNS(SVG_NS, 'svg');
      s.setAttribute('class', 'bubble-seal');
      s.setAttribute('viewBox', '-12 -12 24 24');
      s.setAttribute('aria-hidden', 'true');
      for (const [tag, attrs] of [['circle', { r: 11, class: 'seal-wax' }], ['circle', { r: 7.5, class: 'seal-ring' }], ['path', { d: 'M-3 0L-.8 2.6L3.6 -3', class: 'seal-mark' }]]) {
        const el = document.createElementNS(SVG_NS, tag);
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
        s.appendChild(el);
      }
      return s;
    }

    // Top-right sound toggle (state in localStorage, copy from ui-copy.json).
    _fxSoundButton() {
      const S = root.PP_SFX;
      if (!S) return null;
      const muted = S.isMuted();
      const btn = this.h('button', { type: 'button', class: 'btn chip sfx-btn', id: 'btn-sfx', 'aria-pressed': String(!muted), 'aria-label': t(muted ? 'map.sfx_unmute' : 'map.sfx_mute'), title: t(muted ? 'map.sfx_unmute' : 'map.sfx_mute') },
        this.h('span', { 'aria-hidden': 'true' }, muted ? '🔇' : '🔊'));
      btn.addEventListener('click', () => {
        S.setMuted(!S.isMuted());
        const m = S.isMuted();
        btn.setAttribute('aria-pressed', String(!m));
        btn.setAttribute('aria-label', t(m ? 'map.sfx_unmute' : 'map.sfx_mute'));
        btn.title = btn.getAttribute('aria-label');
        btn.firstChild.textContent = m ? '🔇' : '🔊';
        if (!m) S.play('paper');
      });
      return btn;
    }

    // Lazy timelapse: js/timelapse.js is injected on the first click only (never referenced by index.html).
    _fxTimelapseButton(cls) {
      const btn = this.h('button', { type: 'button', class: `btn chip timelapse-btn ${cls || ''}`.trim(), 'data-timelapse': '' }, t('map.timelapse_btn'));
      btn.addEventListener('click', () => this.openTimelapse());
      return btn;
    }

    openTimelapse() {
      if (root.PP_TIMELAPSE) return root.PP_TIMELAPSE.open(this);
      return this._loadTimelapse().then((TL) => TL.open(this), (e) => { this.toast(t('err.network')); throw e; });
    }

    // Injects js/timelapse.js once (also used by the story theater's from → to sweep).
    _loadTimelapse() {
      if (root.PP_TIMELAPSE) return Promise.resolve(root.PP_TIMELAPSE);
      if (this._tlLoading) return this._tlLoading;
      this._tlLoading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = '/js/timelapse.js';
        s.async = true;
        s.onload = () => resolve(root.PP_TIMELAPSE);
        s.onerror = () => { this._tlLoading = null; reject(new Error('timelapse')); };
        document.head.appendChild(s);
      });
      return this._tlLoading;
    }

    // V3 CP3: highlight a whole polity by English name for ms (story theater arrival). No-op under reduced motion.
    _fxPulsePolity(name, ms) {
      const g = this.grpPolities;
      if (!g || !name || reduceMotion()) return false;
      const apply = () => {
        const els = g.querySelectorAll(`path[data-n="${CSS.escape(String(name))}"]`);
        els.forEach((el) => el.classList.add('is-theater-pulse'));
        setTimeout(() => els.forEach((el) => el.classList.remove('is-theater-pulse')), ms || 1400);
        return els.length > 0;
      };
      if (apply()) return true;
      const on = () => { this.svg.removeEventListener('pp:polities', on); apply(); };
      this.svg.addEventListener('pp:polities', on);
      return true;
    }
  }

  const PP_FX = {
    MAJOR_CITIES, MIN_REVEAL_KM, STAGE_FOCUS, ARC_MS,
    spring, easeOutCubic, smoothstep, odometer, scorePop, flakeCount, kmToWorld, expandBox, placeArcLabel,
    flakes, flakeAt, flakeAlpha, MotionFxMixin,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_FX;
  if (typeof window === 'undefined') return;
  root.PP_FX = PP_FX;
  const install = (Ctrl) => Ctrl._extendPrototype(MotionFxMixin);
  if (root.HistoricalAtlasController && typeof root.HistoricalAtlasController._extendPrototype === 'function') install(root.HistoricalAtlasController);
  else (root.__ATLAS_MIXINS = root.__ATLAS_MIXINS || []).push(install);
})(typeof window !== 'undefined' ? window : globalThis);
