/**
 * V3 CP3 five-stop story theater for the guided tour (quest:italy-warmup): before each stop a 2–2.8 s
 * transition (polity layer swept from → to year via timelapse.js sweep(), camera pans to the stop, figurine +
 * caption + skip), an era ribbon at the bottom of the map, and reveal-card extras (era banner, lazy landmark
 * photo with credit, figurine badge, "standing here today"). Film autoplay only on the first visit (pp.film.seen).
 * Landmark / figurine images are created on demand only (never referenced by index.html).
 * New file (not upstream code). GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const t = (k, v) => root.PP_COPY.t(k, v);
  const AXIS = [1300, 1871];
  const FILM_KEY = 'pp.film.seen';
  const FIG = '/img/figurines/';
  // y = stop year, from = transition start year, ms = transition length, fig = stop figurine, tfig = transition figurine.
  const STOPS = Object.freeze([
    { city: 'venice', y: 1340, from: 1300, ms: 2000, item: 'Q189883', lm: 'Q189883', polity: 'Republic_of_Venice', lat: 45.437, lng: 12.335, fig: '01_venice_doge.webp', tfig: null },
    { city: 'florence', y: 1478, from: 1340, ms: 2200, item: 'Q772874', lm: 'Q191739', polity: 'Republic_of_Florence', lat: 43.773, lng: 11.256, fig: '02_renaissance_artist.webp', tfig: null },
    { city: 'rome', y: 1527, from: 1478, ms: 2500, item: 'Q465627', lm: 'Q486382', polity: 'Papal_States', lat: 41.903, lng: 12.466, fig: '03_papal_herald.webp', tfig: '04_alpine_knight.webp' },
    { city: 'naples', y: 1748, from: 1527, ms: 2400, item: 'Q43332', lm: 'Q43332', polity: 'Kingdom_of_Naples', lat: 40.851, lng: 14.268, fig: null, tfig: null },
    { city: 'genoa', y: 1860, from: 1748, ms: 2800, item: 'Q228284', lm: 'Q531979', polity: 'Kingdom_of_Sardinia', lat: 44.407, lng: 8.934, fig: '06_garibaldi.webp', tfig: '05_napoleon.webp' },
  ].map((s) => Object.freeze(s)));

  // Polity keys are Cliopatria English names (polity-names.json keys) with spaces written as _.
  const polityKey = (s) => s.polity.replace(/_/g, ' ');

  // ---------- pure helpers (unit-tested in tests/unit/story_theater.test.mjs) ----------
  function reducedMotion(mm) {
    const m = mm || (root.matchMedia ? root.matchMedia.bind(root) : null);
    try { return Boolean(m && m('(prefers-reduced-motion: reduce)').matches); } catch (_) { return false; }
  }

  function figurineFor(idx, phase) {
    const s = STOPS[idx];
    if (!s) return null;
    return (phase === 'transition' ? (s.tfig || s.fig) : s.fig) || null;
  }

  function stopMatches(idx, item) {
    const s = STOPS[idx];
    return !!(s && item && Number(item.year) === s.y);
  }

  function transitionFor(idx, reduced) {
    const s = STOPS[idx];
    if (!s) return null;
    return { from: s.from, to: s.y, ms: reduced ? 0 : s.ms, figurine: figurineFor(idx, 'transition'), captionKey: `theater.to${idx + 1}` };
  }

  // State machine: idle → transition → stop → revealed → transition (next) … → done. skip: transition → stop.
  function step(st, action) {
    const s = st || { phase: 'idle', idx: -1 };
    const n = STOPS.length;
    if (action === 'skip') return s.phase === 'transition' ? { phase: 'stop', idx: s.idx } : s;
    if (action !== 'next') return s;
    switch (s.phase) {
      case 'idle': return { phase: 'transition', idx: 0 };
      case 'transition': return { phase: 'stop', idx: s.idx };
      case 'stop': return { phase: 'revealed', idx: s.idx };
      case 'revealed': return s.idx + 1 < n ? { phase: 'transition', idx: s.idx + 1 } : { phase: 'done', idx: s.idx };
      default: return s;
    }
  }
  function machine() {
    let st = { phase: 'idle', idx: -1 };
    return { state: () => st, next: () => (st = step(st, 'next')), skip: () => (st = step(st, 'skip')) };
  }

  function progress(year) {
    return Math.max(0, Math.min(1, (Number(year) - AXIS[0]) / (AXIS[1] - AXIS[0])));
  }

  function ribbonModel(currentIdx, doneSet) {
    const done = doneSet || new Set();
    const cur = STOPS[currentIdx];
    return {
      value: cur ? cur.y : AXIS[0],
      pct: Math.round((cur ? progress(cur.y) : 0) * 1000) / 10,
      dots: STOPS.map((s, i) => ({ idx: i, year: s.y, pct: Math.round(progress(s.y) * 1000) / 10, state: done.has(i) ? 'done' : (i === currentIdx ? 'current' : 'todo') })),
    };
  }

  function shouldAutoplayFilm(storage) {
    try { return storage.getItem(FILM_KEY) !== '1'; } catch (_) { return false; }
  }
  function markFilmSeen(storage) {
    try { storage.setItem(FILM_KEY, '1'); } catch (_) {}
  }

  function creditFor(data, qid) {
    if (!data) return null;
    if (Array.isArray(data)) return data.find((r) => r && r.qid === qid) || null;
    const tbl = data.credits || data.landmarks || data;
    return (Array.isArray(tbl) ? tbl.find((r) => r && r.qid === qid) : tbl[qid]) || null;
  }

  // ---------- controller mixin ----------
  class StoryTheaterMixin {
    _theaterRibbon(idx) {
      const vf = this._id('viewport-frame');
      if (!vf) return;
      const done = this._theaterDone || (this._theaterDone = new Set());
      const m = ribbonModel(idx, done);
      const h = this.h;
      let rb = this._id('pp-ribbon');
      if (!rb) {
        rb = h('div', { class: 'pp-ribbon', id: 'pp-ribbon', role: 'progressbar', 'aria-valuemin': AXIS[0], 'aria-valuemax': AXIS[1], 'aria-label': t('theater.ribbon_label') });
        vf.append(rb);
      }
      rb.hidden = false;
      rb.setAttribute('aria-valuenow', m.value);
      rb.setAttribute('aria-valuetext', t('theater.ribbon_value_tpl', { year: m.value }));
      rb.textContent = '';
      rb.append(h('span', { class: 'pp-ribbon-track', 'aria-hidden': 'true' }, h('span', { class: 'pp-ribbon-fill', style: `width:${m.pct}%` })),
        ...m.dots.map((d) => h('span', { class: `pp-ribbon-dot is-${d.state}`, style: `left:${d.pct}%`, 'aria-hidden': 'true', title: d.state === 'done' ? t('theater.stop_done') : null },
          h('b', {}, String(d.year)), d.state === 'done' ? h('i', { class: 'pp-stamp' }, '✓') : null)));
    }

    _theaterClear() {
      const vf = this._id('viewport-frame');
      if (vf) vf.classList.remove('is-theater-active');
      const rb = this._id('pp-ribbon');
      if (rb) rb.remove();
      const ov = this._id('pp-theater');
      if (ov) ov.remove();
      this._theaterDone = new Set();
    }

    // Runs the transition for stop idx, then go(). Returns false (caller presents the round itself) outside the tour.
    _theaterTransition(idx, go) {
      if (typeof this._isTourRun !== 'function' || !this._isTourRun()) return false;
      if (idx === 0) this._theaterDone = new Set();
      const reduced = reducedMotion();
      const tr = transitionFor(idx, reduced);
      if (!tr) return false;
      const stop = STOPS[idx];
      const q = this.challenge;
      // Only theater rounds whose item is the stop (V3 seed); V1 warmup items fall back to plain rounds.
      if (!stopMatches(idx, q && q.items && q.items[idx])) return false;
      const h = this.h;
      this._theaterRibbon(idx);
      if (this.grpChallenge) this.grpChallenge.textContent = '';
      const view = this._id('view');
      if (view) {
        const keep = view.querySelector('#countdown-left');
        view.textContent = '';
        if (keep) view.append(keep);
      }
      if (typeof this.setSheet === 'function') this.setSheet('peek');
      const old = this._id('pp-theater');
      if (old) old.remove();
      const skip = h('button', { type: 'button', class: 'btn chip pp-theater-skip', id: 'pp-theater-skip' }, t('theater.skip'));
      const ov = h('div', { class: 'pp-theater', id: 'pp-theater', role: 'status', 'aria-live': 'polite' },
        tr.figurine ? h('img', { class: 'pp-fig', src: FIG + tr.figurine, alt: t('theater.figurine_alt'), loading: 'lazy', decoding: 'async', width: 96, height: 128 }) : null,
        h('p', { class: 'pp-theater-cap' }, h('b', {}, `${tr.from} → ${tr.to}`), ' ', t(tr.captionKey)), skip);
      const vf = this._id('viewport-frame');
      if (vf && tr.ms > 0) {
        vf.classList.add('is-theater-active');
        vf.append(ov);
      }
      let finished = false;
      let cancel = () => {};
      let timer = 0;
      const finish = (skipped) => {
        if (finished) return;
        finished = true;
        cancel();
        clearTimeout(timer);
        if (vf) vf.classList.remove('is-theater-active');
        ov.remove();
        this.setYear(tr.to, { immediate: true });
        if (this.challenge === q) {
          go();
          if (!skipped && !reduced && typeof this._fxPulsePolity === 'function') {
            this._fxPulsePolity(polityKey(stop), 1400);
          }
        }
      };
      skip.addEventListener('click', () => finish(true));
      this.centerOn(stop.lat, stop.lng, 2.4, tr.ms > 0);
      if (tr.ms <= 0) { finish(false); return true; }
      const run = (TL) => { if (!finished && TL && TL.sweep) cancel = TL.sweep(this, tr.from, tr.to, tr.ms, () => finish(false)); };
      const p = typeof this._loadTimelapse === 'function' ? this._loadTimelapse() : null;
      if (p) p.then(run, () => {});
      timer = setTimeout(() => finish(false), tr.ms + 1500); // never trap the player if the sweep stalls
      return true;
    }

    _theaterCredits() {
      if (!this._creditsP) {
        const id = (this.pack && this.pack.id) || 'italy';
        this._creditsP = fetch(`/packs/${id}/landmark-credits.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      }
      return this._creditsP;
    }

    // Reveal-card extras for tour stop idx (reveal = /api/guess reveal payload).
    _theaterReveal(idx, reveal) {
      const stop = STOPS[idx];
      const card = this._id('view') && this._id('view').querySelector('.learn-card');
      if (!stop || !card) return;
      const h = this.h;
      (this._theaterDone || (this._theaterDone = new Set())).add(idx);
      this._theaterRibbon(idx);
      const I = root.PP_I18N;
      const polity = I && typeof I.polityName === 'function' ? I.polityName(polityKey(stop)) : polityKey(stop);
      const thumb = reveal && reveal.card && reveal.card.media && reveal.card.media.thumb_url;
      const img = h('img', { class: 'pp-lm-photo', src: `/img/landmarks/${stop.lm}.webp`, alt: '', loading: 'lazy', decoding: 'async', width: 640, height: 400 });
      img.onerror = () => { if (thumb && img.getAttribute('src') !== thumb) img.src = thumb; else fig.remove(); };
      const credit = h('figcaption', { class: 'pp-lm-credit small' });
      const fig = h('figure', { class: 'pp-lm' }, img, credit);
      const badgeFile = figurineFor(idx, 'stop');
      const place = (reveal && reveal.card && reveal.card.landmark && reveal.card.landmark.name) || (reveal && reveal.card && reveal.card.now);
      card.prepend(h('p', { class: 'pp-era-banner' }, t('theater.banner_tpl', { year: stop.y, polity })), fig,
        badgeFile ? h('img', { class: 'pp-fig-badge', src: FIG + badgeFile, alt: t('theater.figurine_alt'), loading: 'lazy', decoding: 'async', width: 56, height: 75 }) : null);
      if (place) card.append(h('p', { class: 'pp-today' }, t('theater.today_here', { place })));
      this._theaterCredits().then((data) => {
        const c = creditFor(data, stop.lm);
        if (!c || !credit.isConnected) return;
        const txt = [c.author, c.license].filter(Boolean).join(' · ');
        const url = c.commons_page || c.url || c.source_url || c.license_url;
        credit.append(`${t('theater.photo_credit_label')} `, url ? this.extLink(url, txt, 'pp-credit-link') : txt);
      });
    }
  }

  const PP_THEATER = { STOPS, AXIS, FILM_KEY, reducedMotion, stopMatches, figurineFor, transitionFor, step, machine, progress, ribbonModel, shouldAutoplayFilm, markFilmSeen, creditFor, polityKey, StoryTheaterMixin };
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_THEATER;
  if (typeof window === 'undefined') return;
  root.PP_THEATER = PP_THEATER;
  const install = (Ctrl) => Ctrl._extendPrototype(StoryTheaterMixin);
  if (root.HistoricalAtlasController && typeof root.HistoricalAtlasController._extendPrototype === 'function') install(root.HistoricalAtlasController);
  else (root.__ATLAS_MIXINS = root.__ATLAS_MIXINS || []).push(install);
})(typeof window !== 'undefined' ? window : globalThis);
