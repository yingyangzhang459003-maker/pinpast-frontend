/**
 * V1.1 map teaching layer: 12 city dots + names, polity name labels (collision-avoided, foreign powers greyed),
 * feathered edge on the clip rectangle, "Map shown: {year}" pill, era jump bar, hatch legend and the
 * client-only city-name hint for scored runs. Attaches to the controller prototype like atlas_quiz.js.
 * New file (not upstream code). GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const t = (k, v) => root.PP_COPY.t(k, v);
  // Era jump years; each must have ui-copy keys map.era.<year>.btn / .line (sourced in v1.1-copy-fact-verified.md).
  const ERAS = [1300, 1478, 1559, 1797, 1861];
  const MASK_STEP = 0.1; // degrees, Italy land mask resolution
  // V2A-1: three label tiers (major Italian powers by area, other Italian states, foreign periphery).
  const LABEL_FS_MAJOR = 15;
  const LABEL_FS = 12.5;
  const LABEL_FS_FOREIGN = 11;
  const MAJOR_TIER_N = 4;
  const CITY_FS = 12;

  // ---------- pure helpers (unit-tested in tests/unit/map_labels.test.mjs) ----------

  function bboxOf(geom) {
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    const b = { w: Infinity, e: -Infinity, s: Infinity, n: -Infinity };
    for (const poly of polys) for (const [lng, lat] of poly[0] || []) {
      if (lng < b.w) b.w = lng;
      if (lng > b.e) b.e = lng;
      if (lat < b.s) b.s = lat;
      if (lat > b.n) b.n = lat;
    }
    return b;
  }

  // Grid-samples a polity: how much of it lies inside modern Italy, and a deep interior point for its label
  // (inside Italy when the polity has a real presence there, so "Austrian Empire" 1848 lands on Lombardy–Venetia).
  function analysePolity(geom, inItaly, pip, opts) {
    const o = opts || {};
    const b = bboxOf(geom);
    if (!Number.isFinite(b.w)) return null;
    const area = Math.max(1e-6, (b.e - b.w) * (b.n - b.s));
    const step = Math.max(o.minStep || 0.08, Math.sqrt(area / (o.samples || 900)));
    const cols = Math.max(1, Math.ceil((b.e - b.w) / step));
    const rows = Math.max(1, Math.ceil((b.n - b.s) / step));
    const grid = new Uint8Array(cols * rows); // 0 outside, 1 inside, 2 inside and in Italy
    let inside = 0;
    let italy = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const lng = b.w + (c + 0.5) * step;
        const lat = b.s + (r + 0.5) * step;
        if (!pip({ lat, lng }, geom)) continue;
        inside++;
        if (inItaly(lat, lng)) { grid[r * cols + c] = 2; italy++; } else grid[r * cols + c] = 1;
      }
    }
    if (!inside) return null;
    const italian = italy >= Math.max(3, inside * 0.12);
    const want = italian ? 2 : 1;
    let best = null;
    let bestDepth = -1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = grid[r * cols + c];
        if (!v || (want === 2 && v !== 2)) continue;
        // Depth: steps to the nearest outside cell along the 4 axes (cheap pole-of-inaccessibility proxy).
        let d = 0;
        for (let k = 1; k < 60; k++) {
          const ok = c - k >= 0 && c + k < cols && r - k >= 0 && r + k < rows
            && grid[r * cols + c - k] && grid[r * cols + c + k] && grid[(r - k) * cols + c] && grid[(r + k) * cols + c];
          if (!ok) break;
          d = k;
        }
        if (d > bestDepth) { bestDepth = d; best = { lat: b.s + (r + 0.5) * step, lng: b.w + (c + 0.5) * step }; }
      }
    }
    return { italian, inside, italy, weight: (italian ? italy : inside) * step * step, at: best, depth: bestDepth };
  }

  // Greedy screen-space placement. items: [{ id, x, y, w, h, prio, fixed? }] in px.
  // Movable items try a few offsets around their anchor. Returns Map id → { dx, dy } for the items that fit.
  function placeLabels(items, viewW, viewH, max, reserved) {
    const placed = (reserved || []).map((r) => Object.assign({}, r));
    const keep = new Map();
    const sorted = items.slice().sort((a, b) => b.prio - a.prio);
    for (const it of sorted) {
      if (keep.size >= max) break;
      const offs = it.fixed ? [[0, 0]] : [[0, 0], [0, -it.h * 1.1], [0, it.h * 1.1], [it.w * 0.35, 0], [-it.w * 0.35, 0], [0, -it.h * 2.1], [0, it.h * 2.1]];
      for (const [dx, dy] of offs) {
        const x = it.x + dx;
        const y = it.y + dy;
        const box = { x0: x - it.w / 2 - 3, x1: x + it.w / 2 + 3, y0: y - it.h / 2 - 2, y1: y + it.h / 2 + 2 };
        if (box.x0 < 0 || box.y0 < 0 || box.x1 > viewW || box.y1 > viewH) continue;
        if (placed.some((p) => !(box.x1 < p.x0 || box.x0 > p.x1 || box.y1 < p.y0 || box.y0 > p.y1))) continue;
        placed.push(box);
        keep.set(it.id, { dx, dy });
        break;
      }
    }
    return keep;
  }

  // Tier per label: 'major' for the MAJOR_TIER_N largest Italian polities, 'mid' for other Italian ones, 'foreign'.
  function labelTiers(list, n) {
    const top = list.filter((x) => !x.foreign).sort((a, b) => b.weight - a.weight).slice(0, n || MAJOR_TIER_N).map((x) => x.id);
    return list.map((x) => (x.foreign ? 'foreign' : top.includes(x.id) ? 'major' : 'mid'));
  }

  // V3: localized via packs/<id>/polity-names.json (PP_I18N.polityName); falls back to the Cliopatria name.
  function displayName(n) {
    const raw = String(n || '');
    const I = root.PP_I18N;
    const name = I && I.polityNames ? I.polityName(raw) : raw;
    return name.replace(/^\((.*)\)$/, '$1');
  }

  // ---------- controller mixin ----------

  class MapLabelsMixin {
    _initMapLabels() {
      if (this._labelsReady) return;
      this._labelsReady = true;
      this.grpCities = this._id('layer-cities');
      this.grpLabels = this._id('layer-labels');
      this._hintOn = false;
      this._hintUsed = false;
      this._renderFade();
      this._renderCities();
      this._renderEraBar();
      const badge = this._id('year-badge');
      if (badge) {
        badge.addEventListener('click', () => {
          const bar = this._id('era-bar');
          const btn = bar && (bar.querySelector('.era-btn.is-on') || bar.querySelector('.era-btn'));
          if (btn && getComputedStyle(bar).display !== 'none') btn.focus();
        });
      }
      this.svg.addEventListener('pp:polities', () => this._renderPolityLabels());
      this._renderPolityLabels();
      root.PP_PACK.regions().then((fc) => {
        this._buildItalyMask(fc);
        this._renderPolityLabels();
      }).catch(() => {});
    }

    _buildItalyMask(fc) {
      const cb = this.pack.clip_bounds || this.pack.bounds;
      const cols = Math.ceil((cb.east - cb.west) / MASK_STEP);
      const rows = Math.ceil((cb.north - cb.south) / MASK_STEP);
      const mask = new Uint8Array(cols * rows);
      const feats = fc.features.map((f) => ({ g: f.geometry, b: bboxOf(f.geometry) }));
      for (let r = 0; r < rows; r++) {
        const lat = cb.south + (r + 0.5) * MASK_STEP;
        for (let c = 0; c < cols; c++) {
          const lng = cb.west + (c + 0.5) * MASK_STEP;
          for (const f of feats) {
            if (lng < f.b.w || lng > f.b.e || lat < f.b.s || lat > f.b.n) continue;
            if (root.PP_GEO.pointInPolygon({ lat, lng }, f.g)) { mask[r * cols + c] = 1; break; }
          }
        }
      }
      this._italyMask = (lat, lng) => {
        const c = Math.floor((lng - cb.west) / MASK_STEP);
        const r = Math.floor((lat - cb.south) / MASK_STEP);
        return c >= 0 && r >= 0 && c < cols && r < rows && mask[r * cols + c] === 1;
      };
    }

    // Soft edge: four gradient bands just inside the clip rectangle fade the cut polities into the sea colour.
    _renderFade() {
      const cb = this.pack.clip_bounds;
      if (!cb) return;
      const defs = this.svg.querySelector('defs');
      const dirs = { n: [0, 0, 0, 1], s: [0, 1, 0, 0], w: [0, 0, 1, 0], e: [1, 0, 0, 0] };
      for (const [k, [x1, y1, x2, y2]] of Object.entries(dirs)) {
        const lg = this._svgNode('linearGradient', { id: `fade-${k}`, x1, y1, x2, y2 }, defs);
        this._svgNode('stop', { offset: 0, class: 'fade-stop-solid' }, lg);
        this._svgNode('stop', { offset: 1, class: 'fade-stop-clear' }, lg);
      }
      const nw = this.geoToWorld(cb.north, cb.west);
      const se = this.geoToWorld(cb.south, cb.east);
      const g = this._svgNode('g', { id: 'layer-fade', 'aria-hidden': 'true' });
      this.grpPolities.after(g);
      const W = se.x - nw.x;
      const H = se.y - nw.y;
      const band = Math.min(W, H) * 0.09;
      const pad = 2;
      this._svgNode('rect', { x: nw.x - pad, y: nw.y - pad, width: W + 2 * pad, height: band, fill: 'url(#fade-n)' }, g);
      this._svgNode('rect', { x: nw.x - pad, y: se.y - band + pad, width: W + 2 * pad, height: band, fill: 'url(#fade-s)' }, g);
      this._svgNode('rect', { x: nw.x - pad, y: nw.y - pad, width: band, height: H + 2 * pad, fill: 'url(#fade-w)' }, g);
      this._svgNode('rect', { x: se.x - band + pad, y: nw.y - pad, width: band, height: H + 2 * pad, fill: 'url(#fade-e)' }, g);
    }

    _renderCities() {
      const g = this.grpCities;
      if (!g) return;
      g.textContent = '';
      const major = (root.PP_FX && root.PP_FX.MAJOR_CITIES) || [];
      for (const c of this.pack.cities || []) {
        const p = this.geoToWorld(c.lat, c.lng);
        const big = major.includes(c.id);
        const cg = this._svgNode('g', { class: big ? 'city is-major' : 'city', 'data-city': c.id }, g);
        // V2A-1: the five main cities get a double-ring mark; the rest stay inked dots.
        if (big) this._svgNode('circle', { class: 'city-ring', cx: p.x, cy: p.y, 'data-r': 6.5, r: 6.5 }, cg);
        this._svgNode('circle', { class: 'city-dot', cx: p.x, cy: p.y, 'data-r': big ? 3 : 3.5, r: 3.5 }, cg);
        const tx = this._svgNode('text', { class: 'city-name', x: p.x, y: p.y, dx: '0.55em', dy: '0.35em', 'data-fs': CITY_FS, 'font-size': CITY_FS }, cg);
        tx.textContent = t(c.name_key);
      }
      this._rescalePins();
    }

    _renderPolityLabels() {
      const g = this.grpLabels;
      if (!g || !this._features) return;
      g.textContent = '';
      this._labelItems = [];
      const inItaly = this._italyMask || (() => false);
      const paths = new Map();
      this.grpPolities.querySelectorAll('path.polity').forEach((el) => paths.set(el.dataset.n, el));
      const pending = [];
      for (const f of this._features) {
        const p = f.properties;
        if (Number(p.sub) === 1) continue;
        const a = analysePolity(f.geometry, inItaly, root.PP_GEO.pointInPolygon);
        if (!a || !a.at) continue;
        const foreign = Boolean(this._italyMask) && !a.italian;
        const el = paths.get(p.n);
        if (el) {
          el.classList.toggle('is-foreign', foreign);
          if (root.PP_PALETTE) el.setAttribute('fill', root.PP_PALETTE.fillFor(p, foreign));
        }
        pending.push({ id: pending.length, p, a, foreign, weight: a.weight });
      }
      const tiers = labelTiers(pending);
      for (const it of pending) {
        const { p, a, foreign } = it;
        const tier = tiers[it.id];
        const w = this.geoToWorld(a.at.lat, a.at.lng);
        const fs = tier === 'major' ? LABEL_FS_MAJOR : tier === 'foreign' ? LABEL_FS_FOREIGN : LABEL_FS;
        const tx = this._svgNode('text', {
          class: `polity-label tier-${tier}${foreign ? ' is-foreign' : ''}`, x: w.x, y: w.y, 'text-anchor': 'middle', dy: '0.35em',
          'data-fs': fs, 'font-size': fs, 'data-n': p.n,
        }, g);
        tx.textContent = displayName(p.n);
        this._labelItems.push({ el: tx, wx: w.x, wy: w.y, fs, chars: tx.textContent.length, prio: (foreign ? 0 : tier === 'major' ? 2e6 : 1e6) + a.weight * 1000 + a.depth });
      }
      this._rescalePins();
      this._layoutLabels();
    }

    _onCameraChange() {
      if (!this._labelItems) return;
      cancelAnimationFrame(this._labelRaf);
      this._labelRaf = requestAnimationFrame(() => this._layoutLabels());
    }

    _layoutLabels() {
      const items = this._labelItems || [];
      const rect = this.svg.getBoundingClientRect();
      const ctm = this.svg.getScreenCTM();
      if (!ctm || !rect.width) return;
      const toPx = (wx, wy) => ({ x: (wx * this.camera.k + this.camera.x) * ctm.a + ctm.e - rect.left, y: (wy * this.camera.k + this.camera.y) * ctm.d + ctm.f - rect.top });
      const narrow = rect.width < 520;
      const max = narrow ? 5 : 16;
      const boxes = items.map((it, i) => {
        const p = toPx(it.wx, it.wy);
        return { id: i, x: p.x, y: p.y, w: it.chars * it.fs * 0.56, h: it.fs * 1.25, prio: it.prio };
      });
      // City dots and names are fixed obstacles when visible; overlays on the map (pill, legend, era bar) are reserved.
      const reserved = [];
      let nCities = 0;
      if (this._citiesVisible()) {
        for (const c of this.pack.cities || []) {
          const w = this.geoToWorld(c.lat, c.lng);
          const p = toPx(w.x, w.y);
          const len = t(c.name_key).length * CITY_FS * 0.56;
          // Bigger cities first (pack order), so Rome / Florence / Venice / Milan / Naples win collisions.
          boxes.push({ id: `c-${c.id}`, x: p.x + len / 2 + 2, y: p.y, w: len + 12, h: CITY_FS * 1.3, prio: 2e9 - nCities, fixed: true });
          nCities++;
        }
      }
      for (const id of ['year-badge', 'map-tools', 'era-bar', 'tl-entry']) {
        const el = this._id(id);
        if (!el || el.hidden || !el.offsetParent) continue;
        const r = el.getBoundingClientRect();
        if (r.width && r.height) reserved.push({ x0: r.left - rect.left, x1: r.right - rect.left, y0: r.top - rect.top, y1: r.bottom - rect.top });
      }
      const keep = placeLabels(boxes, rect.width, rect.height, max + nCities, reserved);
      if (this.grpCities) {
        this.grpCities.querySelectorAll('.city').forEach((g) => {
          const name = g.querySelector('.city-name');
          if (name) name.classList.toggle('is-hidden', nCities > 0 && !keep.has(`c-${g.dataset.city}`));
        });
      }
      const s = ctm.a * this.camera.k;
      items.forEach((it, i) => {
        const pos = keep.get(i);
        it.el.classList.toggle('is-hidden', !pos);
        if (pos) {
          it.el.setAttribute('x', (it.wx + pos.dx / s).toFixed(2));
          it.el.setAttribute('y', (it.wy + pos.dy / s).toFixed(2));
        }
      });
    }

    _citiesVisible() {
      const m = this.mode;
      if (m === 'home' || m === 'atlas' || m === 'tour') return true;
      if (m === 'play') return Boolean(this._hintOn) || Boolean(this._isTourRun && this._isTourRun());
      return false;
    }

    // Called from _setMode and whenever the hint toggles: which map chrome shows in which mode.
    _syncMapChrome() {
      this._initMapLabels();
      const showCities = this._citiesVisible();
      if (this.grpCities) this.grpCities.classList.toggle('is-hidden', !showCities);
      this._syncYearLabels();
      this._renderMapTools();
      const bar = this._id('era-bar');
      if (bar) bar.hidden = this.mode !== 'home';
      this._layoutLabels();
    }

    // Year pill: "Map shown: 1478" (the atlas keeps its own scrubber label).
    _syncYearLabels() {
      const lbl = this._id('year-label');
      if (lbl) lbl.textContent = t('play.year_tpl', { year: this.year });
      const badge = this._id('year-badge');
      if (badge) {
        const txt = t('map.shown_tpl', { year: this.year });
        const changed = badge.textContent !== '' && badge.textContent !== txt;
        let inner = badge.querySelector('.year-badge-in');
        if (!inner) {
          inner = this.h('span', { class: 'year-badge-in' });
          badge.textContent = '';
          badge.appendChild(inner);
        }
        inner.textContent = txt;
        if (typeof this._fxFlip === 'function') this._fxFlip(badge, changed);
      }
      const bar = this._id('era-bar');
      if (bar) bar.querySelectorAll('.era-btn').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.year) === this.year));
      // V4 CP10B: the 390 px era bar is narrow; keep the lit chip in view (horizontal scroll only, never the page).
      const row = bar && bar.querySelector('.era-row');
      const on = row && row.querySelector('.era-btn.is-on');
      if (on && row.scrollWidth > row.clientWidth) row.scrollLeft = Math.max(0, on.offsetLeft - row.offsetLeft - 4);
      const line = this._id('era-line');
      if (line) {
        const era = ERAS.includes(this.year) ? this.year : null;
        line.textContent = era ? t(`map.era.${era}.line`) : '';
      }
    }

    _renderEraBar() {
      const bar = this._id('era-bar');
      if (!bar) return;
      bar.textContent = '';
      const row = this.h('div', { class: 'era-row' }, ERAS.map((y) => this.h('button', {
        type: 'button', class: 'era-btn', 'data-year': y,
        onclick: () => this.setYear(y, { immediate: true }),
      }, t(`map.era.${y}.btn`))));
      // V2A-1: the timelapse entry sits in the era bar's footer, next to the era line (never over the bar).
      const line = this.h('p', { class: 'era-line', id: 'era-line', 'aria-live': 'polite' });
      const tl = typeof this._fxTimelapseButton === 'function' ? this._fxTimelapseButton('era-tl-btn') : null;
      bar.append(row, tl ? this.h('div', { class: 'era-foot' }, line, tl) : line);
    }

    // Top-right tools: hatch legend everywhere on the map; hint toggle only in scored, non-tour runs.
    _renderMapTools() {
      const box = this._id('map-tools');
      if (!box) return;
      box.textContent = '';
      const h = this.h;
      const showLegend = ['home', 'atlas', 'tour', 'play'].includes(this.mode);
      if (showLegend) {
        box.append(h('p', { class: 'legend-hatch', id: 'legend-hatch' }, h('span', { class: 'legend-swatch', 'aria-hidden': 'true' }), t('map.legend_hatch')));
      }
      if (typeof this._fxSoundButton === 'function' && this.mode !== 'page') {
        const sb = this._fxSoundButton();
        if (sb) box.append(sb);
      }
      this._syncTimelapseEntry();
      const scored = this.mode === 'play' && this.challenge && !(this._isTourRun && this._isTourRun());
      if (scored) {
        const btn = h('button', { type: 'button', class: 'btn chip hint-btn', id: 'btn-hint', 'aria-pressed': String(Boolean(this._hintOn)) },
          t(this._hintOn ? 'play.hint_hide' : 'play.hint_show'));
        btn.addEventListener('click', () => this.toggleHint());
        box.append(btn);
      }
    }

    // V2A-1: "15s Timelapse" entry for the atlas map (top-left, where the hidden year pill sits);
    // the home map carries it in the era row (_renderEraBar).
    _syncTimelapseEntry() {
      const vf = this._id('viewport-frame');
      if (!vf || typeof this._fxTimelapseButton !== 'function') return;
      let box = this._id('tl-entry');
      const show = this.mode === 'atlas';
      if (!show) {
        if (box) box.hidden = true;
        return;
      }
      if (!box) {
        const btn = this._fxTimelapseButton();
        btn.id = 'timelapse-btn';
        box = this.h('div', { class: 'tl-entry', id: 'tl-entry' }, btn);
        vf.appendChild(box);
      }
      box.hidden = false;
    }

    toggleHint(on) {
      this._hintOn = on === undefined ? !this._hintOn : Boolean(on);
      if (this._hintOn && this.challenge) this.challenge.hintUsed = true;
      this._syncMapChrome();
    }

    // Share text marker: the hint is client-only and unscored; the share line just says it was used.
    hintMarker() {
      return this.challenge && this.challenge.hintUsed ? ' 💡' : '';
    }
  }

  const PP_MAP_LABELS = { ERAS, bboxOf, analysePolity, placeLabels, labelTiers, displayName, MapLabelsMixin };
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_MAP_LABELS;
  if (typeof window === 'undefined') return;
  root.PP_MAP_LABELS = PP_MAP_LABELS;
  const install = (Ctrl) => Ctrl._extendPrototype(MapLabelsMixin);
  if (root.HistoricalAtlasController && typeof root.HistoricalAtlasController._extendPrototype === 'function') install(root.HistoricalAtlasController);
  else (root.__ATLAS_MIXINS = root.__ATLAS_MIXINS || []).push(install);
})(typeof window !== 'undefined' ? window : globalThis);
