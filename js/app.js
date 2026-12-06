/**
 * Router + AtlasController (map, time scrubber, pan/zoom, polity layer, atlas events, shared card / paywall views).
 * Rewritten for country packs; keeps the upstream controller's naming style (_id, _svgNode, _render*, _sync*)
 * and its mixin install hook (_extendPrototype / window.__ATLAS_MIXINS) so the adapted atlas_quiz.js and
 * quiz_poster.js attach the same way they did upstream.
 * Derived from DeanChensj/jiangshan-map@b51504d (js/app.js structure and mixin protocol; no code copied besides projector.js)
 * Modified by the brand contributors (name in packs/_shared/brand.json), 2026. GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SCRUB_DEBOUNCE_MS = 120;
  // V4 CP14: /italy?e= event id. Real ids are ita-/itv- + 5 digits; the mock fixture bank uses fx-NNN.
  // The value is only looked up in the loaded window (never sent to the API), so a strict charset is enough.
  const ATLAS_E_RE = /^[a-z]{2,8}-\d{3,5}$/;
  // V4 CP15: run day of a Daily / Countdown challenge. /api/c `date` when it is a real YYYY-MM-DD, else parsed from run_id.
  const RUN_DATE_RE = /^(daily|countdown):[a-z0-9-]+:(\d{4}-\d{2}-\d{2})$/;
  const isIsoDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
    && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
  function challengeRunDate(c) {
    if (!c) return null;
    if (isIsoDay(c.date)) return c.date;
    const m = RUN_DATE_RE.exec(String(c.run_id || ''));
    return m && isIsoDay(m[2]) ? m[2] : null;
  }
  // The Worker serves a dated run only within ±1 day of its UTC today (deck.ts). Outside that window the
  // challenge day is closed: play today's run (`fallback`) without the code instead of a silently dropped duel.
  function challengePlayDate(c, today, fallback) {
    const d = challengeRunDate(c);
    if (!d || !isIsoDay(today)) return { date: d || fallback, closed: false };
    const gap = Math.abs(Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000;
    return gap <= 1 ? { date: d, closed: false } : { date: fallback, closed: true };
  }
  // pkg3: accepting a challenge. A closed Daily / Countdown day is no longer swapped for today's run: the
  // Worker serves the original run as an archived replay when the code is attached (same items, challenger
  // compare, not ranked, no streak). Quest challenges and open days are unchanged.
  function challengeStartOpts(c, code, today, fallback) {
    if (!c || c.kind === 'quest') return null;
    const kind = c.kind === 'countdown' ? 'countdown' : 'daily';
    const dated = challengePlayDate(c, today, fallback);
    const runDay = challengeRunDate(c);
    if (dated.closed && runDay) return { kind, date: runDay, challengeCode: code, archived: true };
    return { kind, date: dated.date, challengeCode: code, archived: false };
  }
  const t = (k, v) => root.PP_COPY.t(k, v);
  // V3 i18n (js/i18n.js): routes are matched without the /zh/… prefix; links are re-prefixed on navigate.
  const I18N = () => root.PP_I18N;

  // V2A-1: fixed mineral pigments by QID (js/palette.js) replace the hashed pastel palette.
  function hashColor(key, foreign) {
    return root.PP_PALETTE.fillFor({ q: key }, foreign);
  }

  // DOM builder. Strings become text nodes (never parsed as HTML).
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    }
    return el;
  }

  // Pkg 4: true inside a game portal (js/portal.js). Portal mode is guest-only with no outbound links.
  function inPortal() {
    return Boolean(root.PP_PORTAL && root.PP_PORTAL.active);
  }

  function extLink(href, label, cls) {
    if (inPortal()) return h('span', { class: cls || 'ext-link' }, label);
    return h('a', { href, class: cls || 'ext-link', target: '_blank', rel: 'noopener noreferrer' }, label);
  }

  // V4 CP10A: /italy "play this era" route for an atlas year.
  function eraRouteForYear(y) {
    const k = y >= 1494 && y <= 1559 ? 'wars' : y >= 1848 && y <= 1871 ? 'risorgimento' : 'warmup';
    // free mirrors runs_def.free in worker/seed (warm-up 1; the two era routes 0, sku pass_italy).
    return { key: k, slug: { wars: 'italy-renaissance-wars', risorgimento: 'italy-risorgimento', warmup: 'italy-warmup' }[k], free: k === 'warmup' };
  }

  // V4 CP16: polity QID -> free City Blitz / warm-up slug from pack.polity_blitz; null when unmapped or not a free quest.
  function polityBlitzSlug(pack, q) {
    const s = q && pack && pack.polity_blitz ? pack.polity_blitz[q] : null;
    const ok = s && (s === 'italy-warmup' || /^city-[a-z]+$/.test(s)) && (pack.quests || []).some((x) => x.slug === s && x.free);
    return ok ? s : null;
  }

  function localDate() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  class AtlasController {
    constructor() {
      this.svg = null;
      this.projector = null;
      this.year = null;
      this.mode = 'home';
      this.camera = { k: 1, x: 0, y: 0 };
      this.session = null;
      this.challenge = null;
      this._features = [];
      this._scrubTimer = null;
      this._renderSeq = 0;
      this._eventsSeq = 0;
      this._pointers = new Map();
      this._routeSeq = 0;
    }

    static _extendPrototype(mixin) {
      const src = mixin.prototype || mixin;
      for (const name of Object.getOwnPropertyNames(src)) {
        if (name === 'constructor') continue;
        Object.defineProperty(AtlasController.prototype, name, Object.getOwnPropertyDescriptor(src, name));
      }
    }

    // Kept for mixins written against the upstream API; prefer textContent everywhere.
    static _escHtml(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    _id(id) {
      return document.getElementById(id);
    }

    _svgNode(tag, attrs, parent) {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== null) el.setAttribute(k, String(v));
      if (parent) parent.appendChild(el);
      return el;
    }

    h(...args) {
      return h(...args);
    }

    // V4 CP4: js/duel.js (+ css/duel.css) is injected on demand only; every duel hook fails silently.
    _loadDuel() {
      if (root.PP_DUEL) return Promise.resolve(root.PP_DUEL);
      if (!this._duelLoading) {
        this._duelLoading = new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = '/js/duel.js';
          s.async = true;
          s.onload = () => resolve(root.PP_DUEL);
          s.onerror = () => { this._duelLoading = null; reject(new Error('duel')); };
          document.head.appendChild(s);
        });
      }
      return this._duelLoading;
    }

    _duel(fn, ...args) {
      return this._loadDuel().then((D) => D[fn](this, ...args)).catch(() => null);
    }

    // V4 CP5: reveal extras for every mode (landmark photo card + display-only streak flame), lazy like duel.js.
    _loadRevealFx() {
      if (root.PP_REVEAL) return Promise.resolve(root.PP_REVEAL);
      if (!this._revealLoading) {
        this._revealLoading = new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = '/js/reveal_fx.js';
          s.async = true;
          s.onload = () => resolve(root.PP_REVEAL);
          s.onerror = () => { this._revealLoading = null; reject(new Error('reveal_fx')); };
          document.head.appendChild(s);
        });
      }
      return this._revealLoading;
    }

    _revealFx(q, reveal) {
      return this._loadRevealFx().then((R) => R.onReveal(this, q, reveal)).catch(() => null);
    }

    // V4 CP6: js/pride.js (+ css/pride.css, figurines) is injected on demand only; every hook fails silently.
    _loadPride() {
      if (root.PP_PRIDE) return Promise.resolve(root.PP_PRIDE);
      if (!this._prideLoading) {
        this._prideLoading = new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = '/js/pride.js';
          s.async = true;
          s.onload = () => resolve(root.PP_PRIDE);
          s.onerror = () => { this._prideLoading = null; reject(new Error('pride')); };
          document.head.appendChild(s);
        });
      }
      return this._prideLoading;
    }

    _pride(fn, ...args) {
      return this._loadPride().then((P) => P[fn](this, ...args)).catch(() => null);
    }

    // V4 CP8: js/chronicle.js (+ css/chronicle.css) is injected after a finished run only; fails silently.
    _chronicle(q, res) {
      if (!this._chronLoading) {
        this._chronLoading = root.PP_CHRONICLE ? Promise.resolve(root.PP_CHRONICLE) : new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = '/js/chronicle.js';
          s.async = true;
          s.onload = () => resolve(root.PP_CHRONICLE);
          s.onerror = () => { this._chronLoading = null; reject(new Error('chronicle')); };
          document.head.appendChild(s);
        });
      }
      return this._chronLoading.then((C) => (this.challenge === q ? C.render(this, q, res) : null)).catch(() => null);
    }

    _duelInbox(seq) {
      root.PP_API.get('/api/me/challenges').then((r) => {
        if (r && r.total_unseen > 0 && seq === this._routeSeq) return this._duel('renderInbox', r);
        return null;
      }).catch(() => {});
    }

    extLink(...args) {
      return extLink(...args);
    }

    // ---------- boot ----------
    async boot() {
      root.PP_API.init(location, root.sessionStorage);
      document.documentElement.classList.toggle('is-mock', root.PP_API.mock);
      const lang = I18N() ? I18N().init(document, location) : 'en';
      let loaded;
      try {
        loaded = await root.PP_PACK.load('italy', lang);
      } catch (e) {
        this._fatal();
        return;
      }
      this.brand = loaded.brand;
      this.pack = loaded.pack;
      root.PP_COPY.load(loaded.copy, { brand: this.brand.name, domain: this.brand.domain }, { fallback: loaded.copyEn, lang: loaded.lang || 'en' });
      root.PP_COPY.applyDom(document);
      this._renderChrome();
      this._initMap();
      try {
        this.session = await root.PP_API.session();
      } catch (e) {
        this.toast(t(e.messageKey || 'err.network'));
      }
      window.addEventListener('popstate', () => this.route());
      document.addEventListener('click', (e) => this._interceptLink(e));
      document.documentElement.classList.add('is-ready');
      await this.route();
      if (I18N() && !inPortal()) I18N().maybeBanner(document.body, (l) => root.PP_PACK.copyUrl(l)).catch(() => null);
    }

    // Language switcher: native names, "Beta" marker on beta locales, full reload on change (js/i18n.js).
    _renderLangSwitch() {
      const I = I18N();
      const bar = this._id('topbar');
      if (!I || !bar) return;
      const prev = this._id('lang-switch');
      if (prev) prev.remove();
      const beta = t('i18n.beta_badge');
      const sel = h('select', { id: 'lang-select', class: 'lang-select', 'aria-label': t('i18n.switcher_label') },
        Object.entries(I.LOCALES).map(([code, L]) => h('option', {
          value: code, lang: I.htmlLang(code), selected: code === I.lang,
        }, L.tier === 'beta' ? `${L.label} · ${beta}` : L.label)));
      sel.addEventListener('change', () => I.setLang(sel.value));
      const cur = I.LOCALES[I.lang];
      const badge = cur && cur.tier === 'beta'
        ? h('span', { class: 'lang-beta', title: t('i18n.beta_note') }, beta)
        : null;
      const wrap = h('div', { class: 'lang-switch', id: 'lang-switch' },
        h('label', { class: 'lang-switch-label', for: 'lang-select' }, t('i18n.switcher_label')), sel, badge);
      const menu = this._id('menu-btn');
      if (menu) bar.insertBefore(wrap, menu);
      else bar.appendChild(wrap);
    }

    _fatal() {
      // Copy failed to load, so there is no text to show; keep a retry affordance that needs no words.
      const v = this._id('view');
      if (v) {
        v.textContent = '';
        v.appendChild(h('button', { class: 'btn primary', type: 'button', 'aria-label': '⟳', onclick: () => location.reload() }, '⟳'));
      }
    }

    today() {
      return (this.session && this.session.today_utc) || localDate();
    }

    // The Worker accepts the player's local date within ±1 day of its UTC date.
    playDate() {
      const local = localDate();
      const diff = Math.abs(Date.parse(local) - Date.parse(this.today())) / 86400000;
      return diff <= 1 ? local : this.today();
    }

    isDev() {
      return root.PP_API.isLocalHost(location.hostname);
    }

    baseUrl() {
      if (this.isDev()) return location.origin;
      // Pkg 1: on a deployed host other than brand.domain (preview), share from the host the player is on.
      const S = root.PP_SHARE;
      const here = S && typeof S.runtimeOrigin === 'function' ? S.runtimeOrigin(this.brand) : null;
      return here || this.brand.base_url_prod;
    }

    hasEntitlement(sku) {
      const ents = (this.session && this.session.entitlements) || [];
      return ents.some((e) => e.sku === sku || e.sku === 'pro');
    }

    // ---------- chrome: header / footer / title ----------
    _renderChrome() {
      document.title = t('brand.og_title');
      const desc = document.querySelector('meta[name="description"]');
      if (desc) desc.setAttribute('content', t('brand.pitch_short'));
      const ogT = document.querySelector('meta[property="og:title"]');
      if (ogT) ogT.setAttribute('content', t('brand.og_title'));
      const ogD = document.querySelector('meta[property="og:description"]');
      if (ogD) ogD.setAttribute('content', t('brand.og_description'));
      const mark = this._id('brand-mark');
      if (mark) mark.textContent = this.brand.name;
      const nav = this._id('nav-links');
      if (nav) {
        nav.textContent = '';
        // V1.1: three primary entries + one More menu (Countdown / Pass / Account / Support). Routes unchanged.
        const primary = [['/q/italy-warmup', 'nav.warmup', 'nav-tour'], ['/daily', 'nav.daily5', 'nav-daily'], ['/italy', 'nav.atlas', 'nav-map']];
        for (const [href, key, id] of primary) nav.appendChild(h('a', { href, 'data-route': '', class: 'nav-link', id }, t(key)));
        // Pkg 4: a portal build keeps only game routes (no pricing, account or support mail).
        const moreItems = inPortal() ? [['/italy/daily', 'nav.countdown']] : [['/italy/daily', 'nav.countdown'], ['/pricing', 'nav.pricing'], ['/account', 'nav.account']];
        const moreMenu = h('div', { class: 'nav-more-menu', id: 'nav-more-menu', role: 'menu' },
          moreItems.map(([href, key]) => h('a', { href, 'data-route': '', class: 'nav-link', role: 'menuitem' }, t(key))),
          inPortal() ? null : h('a', { href: `mailto:${this.brand.support_email}`, class: 'nav-link nav-support', role: 'menuitem' }, t('nav.support')));
        const moreBtn = h('button', {
          type: 'button', class: 'nav-link nav-more-btn', id: 'nav-more-btn', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': 'nav-more-menu',
        }, t('nav.more'));
        moreBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this._setMoreOpen(!moreMenu.classList.contains('is-open'));
        });
        nav.appendChild(h('div', { class: 'nav-more' }, moreBtn, moreMenu));
        document.addEventListener('click', (e) => {
          if (!e.target.closest || !e.target.closest('.nav-more')) this._setMoreOpen(false);
        });
        document.addEventListener('keydown', (e) => {
          if (e.key !== 'Escape') return;
          if (moreMenu.classList.contains('is-open')) {
            this._setMoreOpen(false);
            moreBtn.focus();
          }
          if (document.body.classList.contains('nav-open')) this._setNavOpen(false);
        });
      }
      const menu = this._id('menu-btn');
      if (menu) menu.addEventListener('click', () => this._setNavOpen(!document.body.classList.contains('nav-open')));
      this._renderLangSwitch();
      this._renderFooter();
      this._initSheet();
    }

    _setMoreOpen(open) {
      const m = this._id('nav-more-menu');
      const b = this._id('nav-more-btn');
      if (m) m.classList.toggle('is-open', Boolean(open));
      if (b) b.setAttribute('aria-expanded', String(Boolean(open)));
    }

    _setNavOpen(open) {
      document.body.classList.toggle('nav-open', Boolean(open));
      const menu = this._id('menu-btn');
      if (menu) menu.setAttribute('aria-expanded', String(Boolean(open)));
    }

    _renderFooter() {
      const f = this._id('legal');
      if (!f) return;
      f.textContent = '';
      const links = h('nav', { class: 'footer-links' },
        h('a', { href: '/privacy', 'data-route': '' }, t('legal.footer.privacy')),
        h('a', { href: '/refund', 'data-route': '' }, t('legal.footer.refund')),
        h('a', { href: '/attribution', 'data-route': '' }, t('legal.footer.attribution')),
        extLink(this.brand.source_code_url, t('legal.footer.source'), 'footer-ext'),
        inPortal() ? null : h('a', { href: `mailto:${this.brand.support_email}` }, t('legal.footer.support')));
      const attr = h('ul', { class: 'attr-lines' },
        ['legal.attr_cliopatria', 'legal.attr_istat', 'legal.attr_natural_earth', 'legal.attr_wikidata', 'legal.attr_wikipedia', 'legal.attr_upstream']
          .map((k) => h('li', { 'data-attr': k }, t(k))));
      f.append(links, attr, h('p', { class: 'disclaimer' }, t('legal.borders_disclaimer')));
    }

    // ---------- bottom sheet (mobile three-state drawer; desktop right column) ----------
    _initSheet() {
      const sheet = this._id('sheet');
      const handle = this._id('sheet-handle');
      if (!sheet || !handle) return;
      handle.setAttribute('aria-label', t('a11y.sheet_toggle'));
      const order = ['peek', 'half', 'full'];
      handle.addEventListener('click', () => {
        const cur = order.indexOf(sheet.dataset.state);
        this.setSheet(order[(cur + 1) % order.length]);
      });
      let startY = null;
      handle.addEventListener('pointerdown', (e) => { startY = e.clientY; });
      handle.addEventListener('pointerup', (e) => {
        if (startY === null) return;
        const dy = e.clientY - startY;
        startY = null;
        if (Math.abs(dy) < 24) return;
        const cur = order.indexOf(sheet.dataset.state);
        this.setSheet(order[Math.max(0, Math.min(2, cur + (dy < 0 ? 1 : -1)))]);
        e.preventDefault();
      });
    }

    setSheet(state) {
      const sheet = this._id('sheet');
      if (!sheet) return;
      sheet.dataset.state = state;
      const handle = this._id('sheet-handle');
      if (handle) handle.setAttribute('aria-expanded', String(state !== 'peek'));
    }

    toast(text) {
      const el = this._id('toast');
      if (!el) return;
      el.textContent = text;
      el.classList.add('is-on');
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => el.classList.remove('is-on'), 2600);
    }

    // ---------- map ----------
    _initMap() {
      this.svg = this._id('map');
      const v = this.pack.view;
      this.svg.setAttribute('viewBox', `0 0 ${v.width} ${v.height}`);
      // Pack bounds replace the upstream hard-coded projection frame (app.js L377).
      this.projector = root.PP_Projector.fitBounds(v.width, v.height, this.pack.bounds);
      this.grpWorld = this._id('world');
      this.grpPolities = this._id('layer-polities');
      this.grpModern = this._id('layer-modern');
      this.grpEvents = this._id('layer-events');
      this.grpChallenge = this._id('layer-quiz');
      this._resetCamera(false);
      this._bindMapInput();
      window.addEventListener('resize', () => this._rescalePins());
      this._initScrubber();
      if (typeof this._fxInit === 'function') this._fxInit();
      root.PP_PACK.regions().then((fc) => {
        this._renderModern(fc);
        if (typeof this._fxWaterlines === 'function') this._fxWaterlines(fc);
      }).catch((e) => console.warn('map: regions unavailable', e && e.code));
      this.setYear(this.pack.years.atlas_default, { immediate: true });
    }

    _initialZoom() {
      return window.matchMedia && window.matchMedia('(max-width: 480px)').matches ? this.pack.view.mobile_initial_zoom : 1;
    }

    _resetCamera(animate) {
      const k = this._initialZoom();
      const v = this.pack.view;
      this.setCamera({ k, x: (v.width - v.width * k) / 2, y: (v.height - v.height * k) / 2 }, animate);
    }

    setCamera(cam, animate) {
      const v = this.pack.view;
      const k = Math.max(v.min_zoom, Math.min(v.max_zoom, cam.k));
      // Keep the map covering the viewport; at k = 1 this pins the frame in place.
      const minX = v.width - v.width * Math.max(k, 1);
      const minY = v.height - v.height * Math.max(k, 1);
      const x = Math.min(Math.max(cam.x, minX), Math.max(0, (v.width - v.width * k) / 2));
      const y = Math.min(Math.max(cam.y, minY), Math.max(0, (v.height - v.height * k) / 2));
      this.camera = { k, x, y };
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.grpWorld.classList.toggle('is-flying', Boolean(animate) && !reduce);
      this.grpWorld.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${k.toFixed(4)})`);
      this.svg.dataset.zoom = k.toFixed(2);
      this.svg.classList.toggle('is-deep', k >= 3); // V2A-1: softer fills and hatch when zoomed in
      this._rescalePins();
      if (typeof this._onCameraChange === 'function') this._onCameraChange();
    }

    // data-r / data-fs are screen pixels: pins and labels keep their on-screen size at any zoom and viewport width.
    _pxPerWorld() {
      const ctm = this.svg.getScreenCTM && this.svg.getScreenCTM();
      return (ctm && ctm.a ? ctm.a : 1) * this.camera.k;
    }

    _rescalePins() {
      const s = this._pxPerWorld();
      this.svg.querySelectorAll('[data-r]').forEach((el) => el.setAttribute('r', (Number(el.dataset.r) / s).toFixed(3)));
      this.svg.querySelectorAll('[data-fs]').forEach((el) => el.setAttribute('font-size', (Number(el.dataset.fs) / s).toFixed(3)));
      this.svg.querySelectorAll('[data-sw]').forEach((el) => el.setAttribute('stroke-width', (Number(el.dataset.sw) / s).toFixed(3)));
      // V2A-1: screen-sized groups (wax seal): data-sx / data-sy anchor in world units, data-k animation scale.
      this.svg.querySelectorAll('[data-sx]').forEach((el) => el.setAttribute('transform',
        `translate(${el.dataset.sx} ${el.dataset.sy}) scale(${(Number(el.dataset.k || 1) / s).toFixed(5)})`));
    }

    // lat/lng → client pixels (used by E2E and keyboard helpers).
    geoToClient(lat, lng) {
      const p = this.geoToWorld(lat, lng);
      const pt = this.svg.createSVGPoint();
      pt.x = p.x * this.camera.k + this.camera.x;
      pt.y = p.y * this.camera.k + this.camera.y;
      const c = pt.matrixTransform(this.svg.getScreenCTM());
      return { x: c.x, y: c.y };
    }

    // Client pixel → viewBox units → world (pre-transform) units.
    _clientToWorld(clientX, clientY) {
      const pt = this.svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const vb = pt.matrixTransform(this.svg.getScreenCTM().inverse());
      return { vx: vb.x, vy: vb.y, x: (vb.x - this.camera.x) / this.camera.k, y: (vb.y - this.camera.y) / this.camera.k };
    }

    worldToGeo(x, y) {
      return this.projector.unproject(x, y);
    }

    geoToWorld(lat, lng) {
      return this.projector.project(lat, lng);
    }

    centerOn(lat, lng, k, animate) {
      const p = this.geoToWorld(lat, lng);
      const v = this.pack.view;
      const kk = k || this.camera.k;
      this.setCamera({ k: kk, x: v.width / 2 - p.x * kk, y: v.height / 2 - p.y * kk }, animate);
    }

    // Fit a world-space box (with 20% padding) — used by the reveal framing.
    // V2A-1: minSpan (world units) is a floor on the framed box, so a near-exact hit never zooms to 1–2 polygons.
    frameBox(x0, y0, x1, y1, animate, minSpan) {
      const v = this.pack.view;
      const floor = Math.max(30, Number(minSpan) || 0);
      const w = Math.max(floor, (x1 - x0) * 1.4);
      const hgt = Math.max(floor, (y1 - y0) * 1.4);
      const k = Math.min(v.width / w, v.height / hgt, 4);
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      this.setCamera({ k, x: v.width / 2 - cx * k, y: v.height / 2 - cy * k }, animate);
    }

    _bindMapInput() {
      const svg = this.svg;
      let drag = null;
      let pinch = null;
      let lastTap = null;
      svg.addEventListener('wheel', (e) => {
        e.preventDefault();
        const p = this._clientToWorld(e.clientX, e.clientY);
        const k = this.camera.k * Math.exp(-e.deltaY * 0.0015);
        const kk = Math.max(this.pack.view.min_zoom, Math.min(this.pack.view.max_zoom, k));
        this.setCamera({ k: kk, x: p.vx - p.x * kk, y: p.vy - p.y * kk });
      }, { passive: false });
      svg.addEventListener('pointerdown', (e) => {
        this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this._pointers.size === 2) {
          const [a, b] = [...this._pointers.values()];
          pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: this.camera.k, cam: Object.assign({}, this.camera), mid: this._clientToWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
          drag = null;
        } else {
          drag = { x: e.clientX, y: e.clientY, cam: Object.assign({}, this.camera), moved: false };
        }
      });
      svg.addEventListener('pointermove', (e) => {
        if (!this._pointers.has(e.pointerId)) return;
        this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch && this._pointers.size === 2) {
          const [a, b] = [...this._pointers.values()];
          const k = pinch.k * (Math.hypot(a.x - b.x, a.y - b.y) / (pinch.d || 1));
          this.setCamera({ k, x: pinch.mid.vx - pinch.mid.x * k, y: pinch.mid.vy - pinch.mid.y * k });
          return;
        }
        if (!drag) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 6) return;
        drag.moved = true;
        const ctm = svg.getScreenCTM();
        this.setCamera({ k: drag.cam.k, x: drag.cam.x + dx / ctm.a, y: drag.cam.y + dy / ctm.d });
      });
      const end = (e) => {
        const wasDrag = drag && drag.moved;
        const wasPinch = Boolean(pinch);
        this._pointers.delete(e.pointerId);
        if (this._pointers.size < 2) pinch = null;
        if (e.type === 'pointerup' && drag && !wasDrag && !wasPinch) {
          // Every tap counts (a pin is never swallowed); a second touch tap close in time and space also resets the view.
          const now = Date.now();
          const near = lastTap && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30;
          if (e.pointerType === 'touch' && near && now - lastTap.t < 300) {
            lastTap = null;
            this._resetCamera(true);
          } else {
            lastTap = { t: now, x: e.clientX, y: e.clientY };
          }
          this._onMapTap(this._clientToWorld(e.clientX, e.clientY), e);
        }
        drag = null;
      };
      svg.addEventListener('pointerup', end);
      svg.addEventListener('pointercancel', end);
      svg.addEventListener('dblclick', (e) => {
        e.preventDefault();
        this._resetCamera(true);
      });
      svg.addEventListener('keydown', (e) => this._onMapKey(e));
    }

    _onMapTap(p, e) {
      if (this.challenge && typeof this._onChallengeTap === 'function') {
        const q = this.challenge;
        if ((q.answered || q.finished) && !q.busy) this._showPolityBubble(this.worldToGeo(p.x, p.y));
        else this._onChallengeTap(p);
        return;
      }
      if (typeof this._onTourTap === 'function' && this._onTourTap(p)) return;
      const target = e && e.target && e.target.closest ? e.target.closest('[data-event-id]') : null;
      if (target) {
        this._openAtlasEvent(target.dataset.eventId);
        return;
      }
      // V1.1: the home map is clickable too; during a run the bubble only opens once the pin is revealed.
      if (this.mode === 'atlas' || this.mode === 'home' || this.mode === 'tour') this._showPolityBubble(this.worldToGeo(p.x, p.y));
    }

    // Keyboard: arrows move the cursor pin, Enter places / confirms (quiz) — see a11y.spec.
    _onMapKey(e) {
      if (!this.challenge || typeof this._onChallengeKey !== 'function') return;
      if (this._onChallengeKey(e)) e.preventDefault();
    }

    // ---------- polity + modern layers ----------
    setYear(year, opts) {
      const y = Math.max(this.pack.years.min, Math.min(this.pack.years.max, Math.round(Number(year) || this.pack.years.atlas_default)));
      this.year = y;
      const inp = this._id('inp-year');
      if (inp && Number(inp.value) !== y) inp.value = String(y);
      this._syncYearLabels();
      const era = this._id('atlas-play-era');
      if (era && this.mode === 'atlas') {
        const r = eraRouteForYear(y);
        era.setAttribute('href', `/q/${r.slug}`);
        era.dataset.era = r.key;
        const free = r.free;
        era.dataset.tier = free ? 'free' : 'pass';
        era.replaceChildren(h('span', { class: 'atlas-era-text' }, t(`atlas_era.${r.key}`)),
          h('span', { class: `badge era-tier-badge ${free ? 'free' : 'locked'}` }, t(free ? 'quest.free_badge' : 'quest.locked_badge')));
      }
      clearTimeout(this._scrubTimer);
      const run = () => {
        this._renderPolities(y);
        if (this.mode === 'atlas') this._loadAtlasEvents(y);
      };
      if (opts && opts.immediate) return run();
      this._scrubTimer = setTimeout(run, SCRUB_DEBOUNCE_MS);
      return null;
    }

    _syncYearLabels() {
      const lbl = this._id('year-label');
      if (lbl) lbl.textContent = t('play.year_tpl', { year: this.year });
      const badge = this._id('year-badge');
      if (badge) badge.textContent = t('play.year_tpl', { year: this.year });
    }

    async _renderPolities(year) {
      const seq = ++this._renderSeq;
      const busy = this._id('map-loading');
      if (busy) busy.hidden = false;
      let res;
      try {
        res = await root.PP_PACK.polities(year);
      } catch (e) {
        if (busy) busy.hidden = true;
        this.toast(t('err.network'));
        return;
      }
      if (seq !== this._renderSeq) return;
      if (busy) busy.hidden = true;
      const g = this.grpPolities;
      g.textContent = '';
      g.dataset.epoch = res.epoch ? `${res.epoch.from}-${res.epoch.to}` : '';
      g.dataset.year = String(year);
      const feats = res.fc.features.map((f) => Object.assign(f, { _area: root.PP_GEO.areaDeg2(f.geometry) }));
      feats.sort((a, b) => (a.properties.sub - b.properties.sub) || (b._area - a._area));
      this._features = feats;
      for (const f of feats) {
        const p = f.properties;
        const d = this.projector.shapeToSvgPath(f.geometry, false);
        if (!d) continue;
        const sub = Number(p.sub) === 1;
        this._svgNode('path', {
          d,
          class: sub ? 'polity is-sub' : 'polity',
          fill: sub ? 'url(#hatch)' : root.PP_PALETTE.fillFor(p, false),
          'data-n': p.n,
          'data-q': p.q || '',
          'fill-rule': 'evenodd',
        }, g);
      }
      this.svg.dispatchEvent(new CustomEvent('pp:polities', { detail: { year, epoch: res.epoch } }));
    }

    _renderModern(fc) {
      const g = this.grpModern;
      g.textContent = '';
      for (const f of fc.features) {
        const d = this.projector.shapeToSvgPath(f.geometry, false);
        if (d) this._svgNode('path', { d, class: 'region' }, g);
      }
    }

    polityAt(geo) {
      const hits = this._features.filter((f) => root.PP_GEO.pointInPolygon(geo, f.geometry));
      if (!hits.length) return null;
      hits.sort((a, b) => (a.properties.sub - b.properties.sub) || (a._area - b._area));
      return hits[0].properties;
    }

    _showPolityBubble(geo) {
      const bubble = this._id('bubble');
      if (!bubble) return;
      const p = this.polityAt(geo);
      bubble.textContent = '';
      if (!p) {
        bubble.hidden = true;
        return;
      }
      const name = root.PP_MAP_LABELS ? root.PP_MAP_LABELS.displayName(p.n) : String(p.n).replace(/^\((.*)\)$/, '$1');
      // V4 CP16: play-this-place button, never mid-run (no spoilers) or during the guided tour.
      const slug = (!this.challenge || this.challenge.finished) && this.mode !== 'tour' ? polityBlitzSlug(this.pack, p.q) : null;
      const play = slug ? h('button', {
        type: 'button', id: 'bubble-blitz', class: 'btn secondary bubble-blitz', 'data-slug': slug,
        onclick: () => this.navigate(`/q/${slug}`),
      }, t('map.bubble_blitz_tpl', { name: t(slug === 'italy-warmup' ? 'nav.warmup' : `blitz.name.${slug.slice(5)}`), stops: t('blitz.rounds_badge') })) : null;
      bubble.append(
        typeof this._fxBubbleSeal === 'function' ? this._fxBubbleSeal() : null,
        h('strong', { class: 'bubble-name', translate: 'no' }, name),
        h('span', { class: 'bubble-years' }, `${p.f}–${p.t}`),
        p.w ? extLink(`https://en.wikipedia.org/wiki/${encodeURIComponent(String(p.w).replace(/ /g, '_'))}`, 'Wikipedia', 'bubble-link') : null,
        play,
        h('small', { class: 'bubble-attr' }, t(this.pack.polities.attribution_key)),
        h('button', { type: 'button', class: 'bubble-close', 'aria-label': t('a11y.close'), onclick: () => { bubble.hidden = true; } }, '×'));
      bubble.hidden = false;
    }

    // ---------- scrubber ----------
    _initScrubber() {
      const inp = this._id('inp-year');
      const y = this.pack.years;
      inp.min = String(y.min);
      inp.max = String(y.max);
      inp.value = String(y.atlas_default);
      inp.addEventListener('input', () => {
        this.setYear(Number(inp.value));
        if (this.mode === 'atlas') this._syncAtlasUrl();
      });
      const ticks = this._id('scrubber-ticks');
      if (ticks) {
        ticks.textContent = '';
        for (const e of root.PP_PACK.manifest.epochs || []) {
          const pct = ((e.from - y.min) / (y.max - y.min)) * 100;
          ticks.appendChild(h('span', { class: 'tick', style: `left:${pct.toFixed(2)}%` }));
        }
      }
    }

    // Upstream semantics (atlas_quiz.js L208): the time axis is locked during a run.
    _syncChallengeScrubberState(locked) {
      const dock = this._id('scrubber-dock');
      if (dock) dock.classList.toggle('is-challenge-locked', Boolean(locked));
      const inp = this._id('inp-year');
      if (inp) inp.disabled = Boolean(locked);
    }

    // ---------- router ----------
    _interceptLink(e) {
      const a = e.target.closest && e.target.closest('a[data-route]');
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      document.body.classList.remove('nav-open');
      this.navigate(a.getAttribute('href'));
    }

    navigate(url, replace) {
      if (I18N()) url = I18N().localizePath(url);
      if (replace) history.replaceState(null, '', url);
      else history.pushState(null, '', url);
      return this.route();
    }

    async route() {
      const seq = ++this._routeSeq;
      const path = (I18N() ? I18N().stripPrefix(location.pathname) : location.pathname).replace(/\/+$/, '') || '/';
      if (I18N()) I18N().syncAlternates(document, location);
      const q = new URLSearchParams(location.search);
      if (this.challenge && typeof this.stopChallenge === 'function') this.stopChallenge();
      const bubble = this._id('bubble');
      if (bubble) bubble.hidden = true;
      if (typeof this._stopTourPractice === 'function') this._stopTourPractice();
      this.grpEvents.textContent = '';
      this._setNavOpen(false);
      this._setMoreOpen(false);
      const view = this._id('view');
      const ssr = this._ssrTaken ? null : this._takeSsr(view);
      view.textContent = '';
      view.dataset.route = path;
      this._syncChallengeScrubberState(false);
      // V4 CP15: leaving a /c/ landing that moved the camera to a City Blitz view returns to the full map.
      if (this._landingCam) {
        this._landingCam = false;
        this._resetCamera(true);
      }
      const ch = q.get('c');
      const playRoute = path === '/daily' || path === '/italy/daily' || /^\/q\/[a-z0-9-]+$/.test(path);
      let m;
      try {
        if (ch && playRoute) return await this.viewChallenge(ch.toUpperCase());
        // Pkg 4: a portal landing goes straight into the Daily 5; account and pricing do not exist there.
        if (inPortal() && (path === '/' || path === '/account' || path === '/pricing')) return await this.viewDaily();
        if (path === '/') {
          this._duelInbox(seq);
          return await this.viewHome(seq);
        }
        if (path === '/daily') return await this.viewDaily();
        if (path === '/q') return await this.viewQuestList();
        if ((m = /^\/q\/([a-z0-9-]+)$/.exec(path))) return await this.viewQuest(m[1]);
        if (path === '/italy') return this.viewAtlas(q);
        if (path === '/italy/daily') return this.viewCountdown();
        if ((m = /^\/c\/([0-9A-Za-z]{8})$/.exec(path))) return await this.viewChallenge(m[1].toUpperCase());
        if (path === '/account') return await this.viewAccount(q);
        if (path === '/pricing') return this.viewPricing();
        if (path === '/attribution' || path === '/privacy' || path === '/refund') return await this.viewPage(path.slice(1));
        return this.viewError('err.not_found');
      } catch (e) {
        console.error('route failed', e);
        return this.viewError((e && e.messageKey) || 'err.server');
      } finally {
        if (ssr && seq === this._routeSeq) this._placeSsr(view, ssr);
      }
    }

    // P1 SSR-lite: the Worker puts one <section data-ssr data-route> in #view. The first route() detaches it and,
    // once the view has rendered, re-appends it as the "about this page" block (same text for crawlers and people).
    // A block for another path is dropped; later routes never re-add it.
    _takeSsr(view) {
      this._ssrTaken = true;
      const el = Array.from(view.children).find((c) => c.hasAttribute('data-ssr'));
      if (!el) return null;
      el.remove();
      return el.getAttribute('data-route') === (location.pathname.replace(/\/+$/, '') || '/') ? el : null;
    }

    _placeSsr(view, el) {
      const h1 = el.querySelector('h1');
      if (h1 && view.querySelector('h1')) {
        const h2 = document.createElement('h2');
        for (const a of Array.from(h1.attributes)) h2.setAttribute(a.name, a.value);
        h2.append(...h1.childNodes);
        h1.replaceWith(h2);
      }
      view.append(el);
    }

    _setMode(mode, sheetState) {
      this.mode = mode;
      document.body.dataset.mode = mode;
      this.setSheet(sheetState || 'half');
      if (typeof this._syncMapChrome === 'function') this._syncMapChrome();
    }

    viewError(key) {
      this._setMode('page', 'half');
      const view = this._id('view');
      view.textContent = '';
      view.append(h('div', { class: 'panel error-panel', role: 'alert' },
        h('p', { class: 'err-text' }, t(key)),
        h('a', { href: '/', 'data-route': '', class: 'btn secondary' }, t('nav.home'))));
    }

    // ---------- views ----------
    // viewHome() lives in js/tour_guide.js (V1.1 first-visit / returning / countdown states).

    async viewDaily(challengeCode) {
      this._setMode('play', 'peek');
      return this.startChallenge({ kind: 'daily', date: this.playDate(), challengeCode });
    }

    async viewQuestList() {
      this._setMode('page', 'half');
      const view = this._id('view');
      const list = h('ul', { class: 'quest-list' });
      view.append(h('section', { class: 'panel' }, h('h1', {}, t('quest.list_title')), list));
      const res = await root.PP_API.get('/api/quests', { pack: this.pack.id });
      if (!res.quests.length) list.append(h('li', { class: 'muted' }, t('empty.no_quests')));
      // V4 CP19 (R8-4): playable routes first, locked Pass routes after; stable sort keeps the server order inside
      // each group (a Pass holder sees the server order unchanged). Played vs unplayed is never reordered.
      const quests = [...res.quests].sort((a, b) => Number(Boolean(a.locked)) - Number(Boolean(b.locked)));
      for (const q of quests) {
        list.append(h('li', { class: 'quest-row' },
          h('a', { href: `/q/${q.slug}`, 'data-route': '', class: 'quest-link' },
            h('span', { class: 'quest-title' }, q.meta.title),
            h('span', { class: `badge ${q.free ? 'free' : 'locked'}` }, t(q.free ? 'quest.free_badge' : 'quest.locked_badge')),
            h('span', { class: 'quest-meta' }, t('quest.meta_tpl', { n: 5, min: Math.ceil((5 * this.pack.timer.soft_sec) / 60) })),
            // V4 CP18 (R7-4): routes already played show their score (null / missing → nothing).
            Number.isInteger(q.played_total) ? h('span', { class: 'quest-played', 'data-score': String(q.played_total) }, t('blitz.played_tpl', { score: q.played_total })) : null,
            q.locked ? h('span', { class: 'quest-unlock' }, t('quest.locked_cta')) : null)));
      }
    }

    async viewQuest(slug, challengeCode) {
      this._setMode('play', 'half');
      const view = this._id('view');
      let run;
      try {
        run = await root.PP_API.get(`/api/quest/${slug}`, { challenge: challengeCode || undefined });
      } catch (e) {
        if (e.code === 'LOCKED') return this.renderPaywall(view, Object.assign({ returnPath: `/q/${slug}` }, e.detail || {}));
        throw e;
      }
      const meta = run.meta || {};
      const start = () => this.startChallenge({ kind: 'quest', slug, challengeCode, preloaded: run });
      if (challengeCode) return start();
      if (typeof this._isTourSlug === 'function' && this._isTourSlug(slug) && !run.played) return this._renderTourLanding(view, run, start);
      view.append(h('section', { class: 'panel quest-landing' },
        h('h1', {}, meta.title || ''),
        meta.subtitle ? h('p', { class: 'hero-sub' }, meta.subtitle) : null,
        meta.intro ? h('p', {}, meta.intro) : null,
        h('p', { class: 'quest-meta' }, t('quest.meta_tpl', { n: run.n, min: Math.ceil((run.n * this.pack.timer.soft_sec) / 60) })),
        h('button', { type: 'button', class: 'btn primary', id: 'quest-start', onclick: start }, t(run.played ? 'quest.resume_cta' : 'quest.start_cta'))));
      // V4 CP21: the landing opens on the route's own view (same as Q1); route() resets it on leave.
      this._landingCam = this._routeCamera({ kind: 'quest', slug });
      return null;
    }

    // Atlas: /italy?y=1478&lat=..&lng=..&z=4
    viewAtlas(q) {
      this._setMode('atlas', 'peek');
      // V4 CP14: one-shot deep link; an open event from a previous /italy view does not carry over.
      clearTimeout(this._urlTimer);
      this._atlasActiveId = null;
      const pe = q.get('e');
      this._atlasPendingE = pe !== null && ATLAS_E_RE.test(pe) ? pe : null;
      const yr = q.get('y');
      const y = yr === null ? this.pack.years.atlas_default : Number(yr);
      const view = this._id('view');
      view.append(h('section', { class: 'panel atlas-intro' },
        h('h1', {}, t('pack.italy.atlas_title')),
        h('p', { class: 'hero-sub' }, t('pack.italy.atlas_sub')),
        h('a', { href: '/q/italy-warmup', 'data-route': '', id: 'atlas-play-era', class: 'atlas-play-era', title: t('atlas_era.label') }),
        // V4 CP12: window count + jump to the nearest visible year outside the window (Worker prev_year / next_year).
        h('div', { id: 'atlas-nav', class: 'atlas-nav' }, h('p', { id: 'atlas-count', class: 'atlas-count', 'aria-live': 'polite' }),
          ...['prev', 'next'].map((d) => h('button', { type: 'button', id: `atlas-${d}-year`, class: 'btn secondary atlas-step', onclick: () => this._atlasStep(d) }))),
        h('div', { id: 'atlas-card' })));
      this._renderAtlasNav(null);
      this.setYear(Number.isFinite(y) ? y : this.pack.years.atlas_default, { immediate: true });
      const lat = Number(q.get('lat'));
      const lng = Number(q.get('lng'));
      const z = q.get('z') === null ? null : Math.max(this.pack.view.min_zoom, Math.min(this.pack.view.max_zoom, Number(q.get('z')) || 1));
      this.grpChallenge.textContent = '';
      if (q.get('lat') !== null && Number.isFinite(lat) && Number.isFinite(lng)) {
        const p = this.geoToWorld(lat, lng);
        this._svgNode('circle', { class: 'pin answer-pin', cx: p.x, cy: p.y, 'data-r': 8, r: 8 }, this.grpChallenge);
        this.centerOn(lat, lng, z || 4, true);
      } else if (z) {
        this.setCamera(Object.assign({}, this.camera, { k: z }));
      } else this._resetCamera(false);
      if (pe !== null && !this._atlasPendingE) this._syncAtlasUrl();
    }

    _syncAtlasUrl() {
      clearTimeout(this._urlTimer);
      this._urlTimer = setTimeout(() => {
        if (this.mode !== 'atlas') return;
        const q = new URLSearchParams(location.search);
        q.set('y', String(this.year));
        // V4 CP14: keep e only while that event is open and inside the loaded window (and a deep link is not pending).
        const id = this._atlasActiveId;
        if (id && this._atlasEvents && this._atlasEvents.has(id)) q.set('e', id);
        else if (!this._atlasPendingE) q.delete('e');
        const atlasUrl = `/italy?${q.toString()}`;
        history.replaceState(null, '', I18N() ? I18N().localizePath(atlasUrl) : atlasUrl);
      }, 300);
    }

    async _loadAtlasEvents(year) {
      const seq = ++this._eventsSeq;
      const y = this.pack.years;
      const from = Math.max(y.min, year - 10);
      const to = Math.min(y.max, year + 10);
      let res;
      try {
        res = await root.PP_API.get('/api/atlas/events', { pack: this.pack.id, from, to });
      } catch (e) {
        return;
      }
      if (seq !== this._eventsSeq || this.mode !== 'atlas') return;
      this._renderAtlasNav(res, from, to);
      this._atlasEvents = new Map(res.events.map((ev) => [ev.item_id, ev]));
      const g = this.grpEvents;
      g.textContent = '';
      for (const ev of res.events) {
        const p = this.geoToWorld(ev.lat, ev.lng);
        // 44×44 px hit area (transparent) around an 8 px visible dot.
        const pin = this._svgNode('g', {
          class: 'event-pin-g', 'data-event-id': ev.item_id, tabindex: 0, role: 'button', 'aria-label': `${ev.year} · ${ev.title}`,
        }, g);
        this._svgNode('circle', { class: 'pin-hit', cx: p.x, cy: p.y, 'data-r': 22, r: 22 }, pin);
        this._svgNode('circle', { class: 'pin event-pin', cx: p.x, cy: p.y, 'data-r': 8, r: 8 }, pin);
        pin.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            this._openAtlasEvent(ev.item_id);
          }
        });
      }
      this._rescalePins();
      // V4 CP14: a pending ?e= opens its card only if the Worker returned it in this window. A missing, pulled or
      // not-yet-scheduled id looks the same here, so it is dropped from the URL silently (no toast, no extra request).
      const pe = this._atlasPendingE;
      this._atlasPendingE = null;
      if (pe && this._atlasEvents.has(pe)) return this._openAtlasEvent(pe);
      if (this._atlasActiveId && this._atlasEvents.has(this._atlasActiveId)) this._focusAtlasPin(this._atlasActiveId);
      else if (pe || this._atlasActiveId) {
        this._atlasActiveId = null;
        this._syncAtlasUrl();
      }
      return null;
    }

    _focusAtlasPin(id) {
      for (const el of this.grpEvents.querySelectorAll('.event-pin-g')) el.classList.toggle('is-focus', el.dataset.eventId === id);
    }

    async _shareAtlasEvent(ev) {
      const S = root.PP_SHARE;
      const raw = `${this.baseUrl()}${S.localPath(`${this.pack.route}?y=${ev.year}&e=${encodeURIComponent(ev.item_id)}`)}`;
      const url = typeof S.withShareRef === 'function' ? S.withShareRef(raw) : raw;
      const title = ev.title || (ev.card && ev.card.what) || '';
      const r = await S.share({ text: t('atlas_share.text_tpl', { year: ev.year, title, url }), url });
      if (r === 'copied') this.toast(t('result.copied'));
      return r;
    }

    _renderAtlasNav(res, from, to) {
      const nav = this._atlasNav = {};
      const n = res ? res.events.length : -1;
      const c = this._id('atlas-count');
      if (c) c.textContent = n < 0 ? '' : t(n ? 'atlas_nav.count' : 'atlas_nav.count_none', { n, from, to });
      for (const d of ['prev', 'next']) {
        const y = res && Number.isInteger(res[`${d}_year`]) ? res[`${d}_year`] : null;
        nav[d] = y;
        const b = this._id(`atlas-${d}-year`);
        if (!b) continue;
        b.disabled = y === null;
        b.textContent = y === null ? t(`atlas_nav.${d}_none`) : t(`atlas_nav.${d}_tpl`, { year: y });
        b.setAttribute('aria-label', y === null ? b.textContent : t(`atlas_nav.${d}_label`, { year: y }));
      }
    }

    _atlasStep(d) {
      const y = this._atlasNav && this._atlasNav[d];
      if (!Number.isInteger(y)) return;
      this.setYear(y, { immediate: true });
      this._syncAtlasUrl();
    }

    _openAtlasEvent(id) {
      const ev = this._atlasEvents && this._atlasEvents.get(id);
      const box = this._id('atlas-card');
      if (!ev || !box) return;
      box.textContent = '';
      const card = box.appendChild(this.renderCard(ev.card, { itemId: ev.item_id, allowMap: true }));
      box.append(h('button', {
        type: 'button', id: 'atlas-copy-link', class: 'btn secondary atlas-copy-link', onclick: () => this._shareAtlasEvent(ev),
      }, t('atlas_share.copy_btn')));
      this._loadRevealFx().then((R) => R.atlasPhoto(this, card, ev)).catch(() => {});
      this._atlasActiveId = id;
      this._focusAtlasPin(id);
      this._syncAtlasUrl();
      this.setSheet('half');
    }

    // ---------- shared three-part learning card (quiz + atlas) ----------
    renderCard(card, opts) {
      const o = opts || {};
      const reported = this._reported || (this._reported = new Set(JSON.parse(sessionStorage.getItem('pp.reported') || '[]')));
      const sources = h('ul', { class: 'card-sources' }, (card.sources || []).map((s) => h('li', {},
        extLink(s.url, s.title ? t('card.source_link_tpl', { title: s.title }) : (s.kind === 'wikidata' ? 'Wikidata' : 'Wikipedia'), 'source-link'))));
      const mapBtn = h('button', {
        type: 'button', class: 'btn secondary card-map', disabled: o.allowMap === false ? true : null,
        'data-href': card.map_link,
        onclick: () => this.navigate(card.map_link),
      }, t('card.open_map_tpl', { year: card.year }));
      const reportBtn = h('button', { type: 'button', class: 'btn secondary card-report', disabled: reported.has(o.itemId) || null }, t('card.report_btn'));
      const reportBox = h('div', { class: 'report-box', hidden: true, role: 'group', 'aria-label': t('card.report_title') },
        h('p', { class: 'label' }, t('card.report_title')),
        ['wrong_place', 'wrong_year', 'wrong_polity', 'wording', 'other'].map((r) => h('button', {
          type: 'button', class: 'btn chip', 'data-reason': r,
          onclick: async () => {
            reportBox.querySelectorAll('button').forEach((b) => { b.disabled = true; });
            try {
              await root.PP_API.post('/api/report', { item_id: o.itemId, reason: r });
              reported.add(o.itemId);
              sessionStorage.setItem('pp.reported', JSON.stringify([...reported]));
              reportBox.textContent = '';
              reportBox.append(h('p', { class: 'report-thanks', role: 'status' }, t('card.report_thanks')));
              reportBtn.disabled = true;
            } catch (e) {
              this.toast(t(e.messageKey || 'err.server'));
              reportBox.querySelectorAll('button').forEach((b) => { b.disabled = false; });
            }
          },
        }, t(`card.report_reason.${r}`))));
      reportBtn.addEventListener('click', () => { reportBox.hidden = !reportBox.hidden; });
      return h('article', { class: 'learn-card', 'data-item': o.itemId || '' },
        h('h3', { class: 'card-label' }, t('card.what_label')),
        h('p', { class: 'card-what' }, card.what),
        h('h3', { class: 'card-label' }, t('card.polity_label')),
        card.polity === null || card.polity === undefined
          ? h('p', { class: 'card-polity is-hidden-polity' }, t('card.polity_hidden'))
          : h('p', { class: 'card-polity' }, card.polity),
        h('h3', { class: 'card-label' }, t('card.now_label')),
        h('p', { class: 'card-now' }, card.now),
        h('h4', { class: 'card-label small' }, t('card.source_label')),
        sources,
        h('div', { class: 'card-actions' }, mapBtn, reportBtn),
        reportBox);
    }

    // ---------- payments ----------
    fmtPrice(cents, currency) {
      return new Intl.NumberFormat('en', { style: 'currency', currency: currency || 'USD' }).format(cents / 100);
    }

    renderPaywall(container, opts) {
      if (inPortal()) {
        container.appendChild(h('a', { href: '/daily', 'data-route': '', class: 'btn primary' }, t('nav.daily5')));
        return;
      }
      const s = this.pack.skus;
      const o = opts || {};
      const buy = async (sku, btn) => {
        btn.disabled = true;
        try {
          const res = await root.PP_API.post('/api/checkout', { sku, return_path: o.returnPath || location.pathname });
          location.assign(res.checkout_url);
        } catch (e) {
          btn.disabled = false;
          this.toast(t(e.messageKey || 'err.payment_unavailable'));
        }
      };
      const cta = (sku, key, cls) => {
        const b = h('button', { type: 'button', class: `btn ${cls}`, 'data-sku': sku }, t(key));
        b.addEventListener('click', () => buy(sku, b));
        return b;
      };
      const credit = s.upgrade_credit;
      container.append(h('section', { class: 'panel paywall', id: 'paywall', 'aria-labelledby': 'paywall-title' },
        h('h1', { id: 'paywall-title' }, t('paywall.title')),
        h('p', { class: 'hero-sub' }, t('paywall.sub')),
        o.preview ? h('blockquote', { class: 'preview-clue' }, h('span', { class: 'year-chip' }, t('play.year_tpl', { year: o.preview.year })), ' ', o.preview.clue) : null,
        h('div', { class: 'plan' },
          h('h2', {}, t('paywall.pass_name')),
          h('p', { class: 'price' }, t('paywall.pass_price_tpl', { price: this.fmtPrice(s.pass_italy.price_cents, s.pass_italy.currency) })),
          h('ul', {}, h('li', {}, t('paywall.pass_b1')), h('li', {}, t('paywall.pass_b2')), h('li', {}, t('paywall.pass_b3'))),
          cta('pass_italy', 'paywall.cta_pass', 'primary')),
        h('div', { class: 'plan' },
          h('h2', {}, t('paywall.pro_name')),
          h('p', { class: 'price' }, t('paywall.pro_monthly_tpl', { price: this.fmtPrice(s.pro_monthly.price_cents, s.pro_monthly.currency) })),
          h('p', { class: 'price' }, t('paywall.pro_annual_tpl', { price: this.fmtPrice(s.pro_annual.price_cents, s.pro_annual.currency) })),
          h('ul', {}, h('li', {}, t('paywall.pro_b1')), h('li', {}, t('paywall.pro_b2')), h('li', {}, t('paywall.pro_b3'))),
          h('div', { class: 'cta-row' }, cta('pro_monthly', 'paywall.cta_pro_monthly', 'secondary'), cta('pro_annual', 'paywall.cta_pro_annual', 'secondary'))),
        h('p', { class: 'small' }, t('paywall.upgrade_credit_tpl', { amount: this.fmtPrice(credit.amount_cents, 'USD'), days: credit.window_days })),
        h('p', { class: 'small' }, t('paywall.tax_note')),
        h('p', { class: 'small' }, t('paywall.refund_note')),
        h('div', { class: 'cta-row' },
          h('a', { href: '/account#restore', 'data-route': '', class: 'btn link' }, t('paywall.restore_link')),
          h('a', { href: '/', 'data-route': '', class: 'btn link' }, t('paywall.close')))));
    }

    viewPricing() {
      this._setMode('page', 'full');
      this.renderPaywall(this._id('view'), { returnPath: '/pricing' });
    }

    async viewAccount(q) {
      this._setMode('page', 'full');
      const view = this._id('view');
      this.session = await root.PP_API.session(true);
      const acct = await root.PP_API.get('/api/account');
      const ents = h('ul', { class: 'ent-list' }, acct.entitlements.map((e) => h('li', { 'data-sku': e.sku }, t(`account.ent.${e.sku === 'pass_italy' ? 'pass_italy' : 'pro'}`))));
      const purchases = h('ul', { class: 'purchase-list' }, acct.purchases.map((p) => this._purchaseRow(p)));
      const ret = q.get('r');
      const email = h('input', { type: 'email', id: 'restore-email', autocomplete: 'email', required: true });
      const restoreMsg = h('p', { class: 'small', role: 'status' });
      const restoreBtn = h('button', { type: 'submit', class: 'btn secondary' }, t('account.restore_btn'));
      const form = h('form', { class: 'restore-form', id: 'restore' },
        h('h2', {}, t('account.restore_title')),
        h('label', { for: 'restore-email' }, t('account.restore_email_label')), email, restoreBtn, restoreMsg);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        restoreBtn.disabled = true;
        try {
          await root.PP_API.post('/api/restore', { email: email.value.trim() });
          restoreMsg.textContent = t('account.restore_sent');
        } catch (err) {
          restoreMsg.textContent = t(err.messageKey || 'err.server');
        } finally {
          restoreBtn.disabled = false;
        }
      });
      let offer = null;
      if (acct.upgrade_offer) {
        const credit = this.pack.skus.upgrade_credit;
        const until = new Date(acct.upgrade_offer.expires_at).toISOString().slice(0, 10);
        const b = h('button', { type: 'button', class: 'btn primary', 'data-sku': 'pro_annual' }, t('paywall.cta_pro_annual'));
        b.addEventListener('click', async () => {
          b.disabled = true;
          try {
            await root.PP_API.post('/api/upgrade-offer', {});
            const res = await root.PP_API.post('/api/checkout', { sku: 'pro_annual', return_path: '/account' });
            location.assign(res.checkout_url);
          } catch (e) {
            b.disabled = false;
            this.toast(t(e.messageKey || 'err.payment_unavailable'));
          }
        });
        offer = h('div', { class: 'upgrade-offer' }, h('p', {}, t('account.upgrade_offer_tpl', { amount: this.fmtPrice(credit.amount_cents, 'USD'), date: until })), b);
      }
      let portal = null;
      if (acct.portal_available) {
        portal = h('button', { type: 'button', class: 'btn secondary', id: 'portal-btn' }, t('account.manage_sub_btn'));
        portal.addEventListener('click', async () => {
          try {
            const res = await root.PP_API.post('/api/portal', {});
            location.assign(res.url);
          } catch (e) {
            this.toast(t(e.messageKey || 'err.payment_unavailable'));
          }
        });
      }
      view.append(h('section', { class: 'panel account' },
        h('h1', {}, t('account.title')),
        h('h2', {}, t('account.entitlements_title')), ents,
        purchases, offer, portal,
        ret && q.get('paid') === '1' && ret.startsWith('/') && !ret.startsWith('//') && !ret.includes('\\') ? h('a', { href: ret, 'data-route': '', class: 'btn primary', id: 'paid-return' }, t('nav.back')) : null,
        form));
      if (location.hash === '#restore') email.focus();
    }

    _purchaseRow(p) {
      const label = t(`account.ent.${p.sku === 'pass_italy' ? 'pass_italy' : 'pro'}`);
      const status = h('span', { class: 'small', role: 'status' });
      if (p.status === 'refunded') status.textContent = t('account.refund_done');
      const row = h('li', { class: 'purchase', 'data-txn': p.txn_id }, h('span', {}, `${label} · ${new Date(p.created_at).toISOString().slice(0, 10)}`), status);
      if (p.status === 'paid' && p.refundable) {
        const btn = h('button', { type: 'button', class: 'btn secondary refund-btn' }, t('account.refund_btn'));
        btn.addEventListener('click', async () => {
          if (!btn.dataset.armed) {
            btn.dataset.armed = '1';
            status.textContent = t('account.refund_confirm');
            return;
          }
          btn.disabled = true;
          try {
            const res = await root.PP_API.post('/api/refund', { txn_id: p.txn_id });
            const key = { pending: 'account.refund_pending', succeeded: 'account.refund_done', ineligible: 'account.refund_ineligible' }[res.status] || 'err.refund_failed';
            status.textContent = t(key);
            if (res.status === 'succeeded') this.session = await root.PP_API.session(true);
          } catch (e) {
            btn.disabled = false;
            status.textContent = t('err.refund_failed');
          }
        });
        row.append(btn);
      } else if (p.status === 'paid') {
        status.textContent = t('account.refund_ineligible');
      }
      return row;
    }

    // ---------- countdown setup (/italy/daily) ----------
    viewCountdown() {
      this._setMode('page', 'half');
      const view = this._id('view');
      const trip = root.PP_ICS.loadTrip(this.pack.id);
      const today = this.today();
      if (!trip || root.PP_ICS.validateDepart(trip.depart, today) === 'countdown.date_too_far') return this._countdownSetup(view);
      const left = root.PP_ICS.daysBetween(today, trip.depart);
      if (left <= 0) {
        view.append(h('section', { class: 'panel' },
          h('h1', {}, t('countdown.done_title')), h('p', {}, t('countdown.done_sub')),
          h('a', { href: '/italy', 'data-route': '', class: 'btn secondary' }, t('home.atlas_cta')),
          h('button', { type: 'button', class: 'btn link', onclick: () => this._countdownSetup(view, true) }, t('countdown.change_date'))));
        return null;
      }
      this._setMode('play', 'peek');
      view.append(h('div', { class: 'countdown-left', id: 'countdown-left' },
        h('h2', {}, t('countdown.today_title')), h('p', {}, t('countdown.days_left', { n: left }))));
      return this.startChallenge({ kind: 'countdown', date: this.playDate() });
    }

    _countdownSetup(view, clear) {
      if (clear) view.textContent = '';
      this._setMode('page', 'half');
      const today = this.today();
      const input = h('input', {
        type: 'date', id: 'depart-date', min: root.PP_ICS.addDays(today, 1), max: root.PP_ICS.addDays(today, root.PP_ICS.MAX_DAYS), required: true,
      });
      const msg = h('p', { class: 'form-error', role: 'alert' });
      const form = h('form', { class: 'panel countdown-setup', id: 'countdown-form', novalidate: true },
        h('h1', {}, t('countdown.setup_title')), h('p', {}, t('countdown.setup_sub')),
        h('label', { for: 'depart-date' }, t('countdown.date_label')), input, msg,
        h('button', { type: 'submit', class: 'btn primary', id: 'countdown-save' }, t('home.countdown_cta')));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const bad = root.PP_ICS.validateDepart(input.value, today);
        if (bad) {
          msg.textContent = t(bad);
          return;
        }
        root.PP_ICS.saveTrip(this.pack.id, input.value);
        this.downloadIcs(input.value);
        this.route();
      });
      view.append(form);
    }

    downloadIcs(depart) {
      const text = root.PP_ICS.build({
        brand: this.brand,
        packName: t(this.pack.name_key),
        departDate: depart,
        todayDate: this.today(),
        url: `${this.baseUrl()}${root.PP_SHARE.localPath(`${this.pack.route}/daily`)}`,
      });
      root.PP_ICS.download(`${this.brand.name}-${this.pack.id}-countdown.ics`, text);
      this.toast(t('ics.download_done'));
    }

    // ---------- challenge landing (/c/:code) ----------
    async viewChallenge(code) {
      this._setMode('play', 'half');
      const view = this._id('view');
      let c;
      try {
        c = await root.PP_API.get(`/api/c/${code}`);
      } catch (e) {
        if (e.code === 'NOT_FOUND') {
          view.append(h('section', { class: 'panel' }, h('p', { role: 'alert' }, t('challenge.expired')), h('a', { href: '/', 'data-route': '', class: 'btn secondary' }, t('nav.home'))));
          return null;
        }
        throw e;
      }
      const board = h('ul', { class: 'friend-board', id: 'friend-board' },
        c.friends.length
          ? c.friends.map((f) => h('li', { class: f.is_you ? 'is-you' : '' }, t('challenge.friend_row_tpl', { score: f.total, emoji: f.emoji })))
          : h('li', { class: 'muted' }, t('empty.no_friends')));
      const dated = c.kind === 'quest' ? { date: null, closed: false } : challengePlayDate(c, this.today(), this.playDate());
      const accept = () => {
        view.textContent = '';
        this._landingCam = false;
        if (c.kind === 'quest') return this.viewQuest(c.slug, code);
        // pkg3: a closed day replays the original run as an archived challenge (see challengeStartOpts).
        const o = challengeStartOpts(c, code, this.today(), this.playDate());
        return this.startChallenge({ kind: o.kind, date: o.date, challengeCode: o.challengeCode });
      };
      view.append(h('section', { class: 'panel challenge-landing', 'data-code': code },
        h('h1', {}, t('challenge.landing_title')),
        h('p', {}, t('challenge.landing_sub_tpl', { score: c.from_total })),
        h('p', { class: 'emoji-line' }, c.from_emoji),
        dated.closed ? h('p', { class: 'small challenge-closed', id: 'challenge-closed', role: 'note' }, t('challenge.closed_note')) : null,
        c.you_played ? null : h('button', { type: 'button', class: 'btn primary', id: 'challenge-accept', onclick: accept }, t('challenge.start_cta')),
        h('h2', {}, t('challenge.friends_title')), board));
      this._duelFrom = { code, from_total: c.from_total };
      this._duel('decorateLanding', c);
      this._pride('decorateBoard', c);
      // V4 CP15 C2: City Blitz routes open on the same public city view Q1 uses (CITY_VIEWS); others keep the map.
      this._landingCam = this._routeCamera({ kind: 'quest', slug: c.slug });
      return null;
    }

    // ---------- static pages (built from docs/*.md by scripts/build_pages.mjs) ----------
    async viewPage(name) {
      this._setMode('page', 'full');
      const view = this._id('view');
      // Localized page (/pages/<lang>/<name>.html, e.g. zh) when built; else the English page with a notice.
      const lang = (I18N() && I18N().lang) || 'en';
      let res = lang === 'en' ? null : await fetch(`/pages/${lang}/${name}.html`, { credentials: 'same-origin' }).catch(() => null);
      const localized = Boolean(res && res.ok);
      if (!localized) res = await fetch(`/pages/${name}.html`, { credentials: 'same-origin' });
      if (!res.ok) return this.viewError('err.not_found');
      // Our own build output (not API data): parse inertly, then fill brand fields with textContent.
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      doc.querySelectorAll('script, style, iframe, object').forEach((el) => el.remove());
      const art = h('article', { class: 'panel doc-page', 'data-page': name });
      if (lang !== 'en' && !localized) {
        art.setAttribute('lang', 'en');
        art.appendChild(h('p', { class: 'legal-lang-notice', lang: I18N().htmlLang(lang) }, t('i18n.legal_en_notice')));
      }
      for (const node of [...doc.body.childNodes]) art.appendChild(document.importNode(node, true));
      art.querySelectorAll('[data-brand]').forEach((el) => {
        el.textContent = this.brand[el.getAttribute('data-brand')] || '';
      });
      art.querySelectorAll('[data-brand-href]').forEach((el) => {
        const f = el.getAttribute('data-brand-href');
        el.setAttribute('href', f === 'support_email' ? `mailto:${this.brand.support_email}` : this.brand[f]);
      });
      art.querySelectorAll('a[href^="http"], a[href^="mailto:"]').forEach((a) => {
        if (inPortal()) {
          a.replaceWith(document.createTextNode(a.textContent));
          return;
        }
        if (!/^http/.test(a.getAttribute('href'))) return;
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      });
      view.append(art);
      return null;
    }
  }

  root.AtlasController = AtlasController;
  root.HistoricalAtlasController = AtlasController;
  root.PP_hashColor = hashColor;
  root.PP_eraRouteForYear = eraRouteForYear;
  root.PP_challengeRunDate = challengeRunDate;
  root.PP_polityBlitzSlug = polityBlitzSlug;
  if (typeof module !== 'undefined' && module.exports) module.exports = { eraRouteForYear, challengeRunDate, challengePlayDate, challengeStartOpts, polityBlitzSlug };
  for (const install of root.__ATLAS_MIXINS || []) install(AtlasController);
  root.__ATLAS_MIXINS = [];

  if (typeof document !== 'undefined') {
    const start = () => {
      root.ppApp = new AtlasController();
      root.ppApp.boot();
    };
    // Scripts are deferred; mixins after this file register on DOMContentLoaded, so boot then.
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else setTimeout(start, 0);
  }
})(typeof window !== 'undefined' ? window : globalThis);
