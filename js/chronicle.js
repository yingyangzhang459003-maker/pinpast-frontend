/**
 * V4 CP8 "5-stop chronicle" + passport stamp banner on the result card.
 *   - chronicle: <details id="result-chronicle"> (closed by default) after the last .result-actions row. One row per
 *     revealed round, sorted by year: landmark thumbnail (self-hosted, landmark-credits.json) or a year badge in the
 *     polity's mineral colour (PP_PALETTE + the atlas layer for that year), title "{year} · {polity or landmark}",
 *     km pill in the emoji tier colour, the reveal card text already shown, and a link to the map at that year.
 *     Only data the player has already seen; no new requests besides the cached credits / polity layers.
 *   - stamp banner: on italy-warmup and city-* runs only, "{name} stamp lit · {done}/{n}" linking to the passport.
 *     V4 CP10A: data-fresh="1" (+ a short seal animation) when this run lit the stamp for the first time.
 *   - V4 CP10A #result-pb: "+{delta}" over this device's earlier score on the same route / mode (pp.pb.v1).
 * Injected on demand by app.js (_loadChronicle); never referenced by index.html. Styles: css/chronicle.css.
 * New file (not upstream code). GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const STAMPS = ['italy-warmup', 'city-rome', 'city-florence', 'city-venice', 'city-south', 'city-north'];
  const BLITZ_KEY = 'pp.blitz';
  const MAP_LINK = /^\/[a-z]{2,16}\?y=-?\d{1,4}(&lat=-?\d{1,3}(\.\d+)?&lng=-?\d{1,3}(\.\d+)?(&z=\d{1,2})?)?$/;
  const STONE = '#cbb994';

  // ---------- pure helpers (unit-tested in tests/unit/cp8_chronicle.test.mjs) ----------
  function numOr(v, d) {
    const n = Number(v);
    return v !== null && v !== undefined && v !== '' && Number.isFinite(n) ? n : d;
  }

  /** Revealed rounds as stops, sorted by year (ties keep the play order). kms = /api/finish kms (authoritative). */
  function buildStops(items, reveals, kms) {
    const out = [];
    const list = Array.isArray(items) ? items : [];
    for (let i = 0; i < list.length; i++) {
      const r = reveals && reveals[i];
      if (!r || !r.card) continue;
      const year = numOr(list[i] && list[i].year, numOr(r.card.year, null));
      if (year === null) continue;
      const km = numOr(kms && kms[i], numOr(r.km, null));
      out.push({ idx: i, year, km, reveal: r });
    }
    return out.sort((a, b) => (a.year - b.year) || (a.idx - b.idx));
  }

  function yearSpan(stops) {
    if (!stops.length) return null;
    return { from: stops[0].year, to: stops[stops.length - 1].year };
  }

  /** Title name: concise polity (not a long/year-prefixed sentence), else landmark name, else '' (never invented). */
  function stopName(stop) {
    const c = (stop && stop.reveal && stop.reveal.card) || {};
    const pol = typeof c.polity === 'string' ? c.polity.trim() : '';
    const lm = c.landmark && typeof c.landmark.name === 'string' ? c.landmark.name.trim() : '';
    // V4 CP9: a short abbreviation dot ("St. Mark", "Rep. of") is fine; a sentence stop (final ".", or "." after a
    // word of 4+ letters followed by a space) still falls back to the landmark name.
    const concisePol = pol && pol.length <= 36 && !/^\d{3,4}\b/.test(pol) && !/[。;；—]|\.\s*$|[A-Za-z]{4}\.\s/.test(pol);
    if (concisePol) return pol;
    if (lm) return lm;
    return pol;
  }

  /** Map jump: the card's own map_link when it has the expected shape, else the year alone. */
  function mapHref(stop, packId) {
    const link = stop && stop.reveal && stop.reveal.card && stop.reveal.card.map_link;
    if (typeof link === 'string' && MAP_LINK.test(link)) return link;
    const id = /^[a-z]{2,16}$/.test(packId || '') ? packId : 'italy';
    return `/${id}?y=${stop.year}`;
  }

  function landmarkFor(credits, reveal) {
    if (!credits || !reveal) return null;
    const lms = credits.landmarks || {};
    const lq = reveal.card && reveal.card.landmark && reveal.card.landmark.qid;
    if (lq && lms[lq]) return Object.assign({ qid: lq }, lms[lq]);
    const viaItem = credits.items && reveal.item_id ? credits.items[reveal.item_id] : null;
    if (viaItem && lms[viaItem]) return Object.assign({ qid: viaItem }, lms[viaItem]);
    return null;
  }

  function photoSrc(c) {
    const p = c && (c.local_path || (c.qid ? `/img/landmarks/${c.qid}.webp` : ''));
    return typeof p === 'string' && /^\/img\/landmarks\/Q[0-9]+\.webp$/.test(p) ? p : null;
  }

  /** Badge model: { kind: 'photo', src, place } or { kind: 'year', year }. */
  function badgeFor(credits, stop) {
    const src = photoSrc(landmarkFor(credits, stop.reveal));
    if (src) {
      const lm = stop.reveal.card.landmark;
      return { kind: 'photo', src, place: (lm && lm.name) || stopName(stop) || String(stop.year) };
    }
    return { kind: 'year', year: stop.year };
  }

  function emojiTier(km, bands) {
    const list = bands || [];
    for (let i = 0; i < list.length; i++) if (list[i].lt_km === null || Number(km) < list[i].lt_km) return i;
    return Math.max(0, list.length - 1);
  }

  /** Atlas polity under the answer for that year (same order as app.polityAt: sub first). */
  function polityProps(fc, pt, inPoly) {
    if (!fc || !pt || typeof inPoly !== 'function') return null;
    const hits = (fc.features || []).filter((f) => f && f.geometry && inPoly(pt, f.geometry));
    if (!hits.length) return null;
    hits.sort((a, b) => ((a.properties && a.properties.sub) || 0) - ((b.properties && b.properties.sub) || 0));
    return hits[0].properties || null;
  }

  function chipColor(palette, props, card) {
    if (!palette) return STONE;
    if (props) return palette.fillFor(props, palette.isForeignQid(props.q));
    const key = (card && (card.polity_feature || card.polity)) || '';
    return key ? palette.fillFor({ n: key }, false) : STONE;
  }

  /** Passport rows (same rule as pride.js) with the slug just finished counted as stamped. */
  function stampState(slug, serverStamps, blitz) {
    if (!STAMPS.includes(slug)) return null;
    const set = new Set(Array.isArray(serverStamps) ? serverStamps : []);
    const rec = blitz || {};
    const done = STAMPS.filter((s) => s === slug || set.has(s) || (rec[s] !== null && rec[s] !== undefined && Number.isFinite(Number(rec[s]))));
    return { slug, key: slug === 'italy-warmup' ? 'warmup' : slug.slice(5), done: done.length, n: STAMPS.length };
  }

  const PB_KEY = 'pp.pb.v1';
  const lit = (rec, s) => Boolean(rec) && rec[s] !== null && rec[s] !== undefined && rec[s] !== '' && Number.isFinite(Number(rec[s]));

  /**
   * V4 CP10A: true only when this run lit the stamp for the first time. q._preBlitz / q._prePb are the local records
   * taken in startChallenge before any write; the server had no result for this slug at start (else run.played, and
   * no snapshot). A later /api/me/profile that already lists the slug cannot change this answer.
   */
  function stampFresh(q) {
    if (!q || q.kind !== 'quest' || !STAMPS.includes(q.slug) || !q._preBlitz || !q._prePb) return false;
    return !lit(q._preBlitz, q.slug) && !lit(q._prePb, q.slug);
  }

  /** Personal record key: the route slug, else the mode (daily / countdown). */
  function pbKey(q) {
    return (q && (q.slug || q.kind)) || null;
  }

  /** { prev, next, delta }: delta only when there was an earlier score on this device and this one beats it. */
  function pbUpdate(prevTable, key, total) {
    const prev = lit(prevTable, key) ? Math.round(Number(prevTable[key])) : null;
    const tot = Number.isFinite(Number(total)) && total !== null && total !== '' ? Math.round(Number(total)) : null;
    if (tot === null) return { prev, next: prev, delta: null };
    const beat = prev !== null && tot > prev;
    return { prev, next: prev === null || beat ? tot : prev, delta: beat ? tot - prev : null };
  }

  const ERAS = ['italy-renaissance-wars', 'italy-risorgimento'];

  /**
   * V4 CP9 relay: next unlit City Blitz route after `slug` (finished routes from pp.blitz, the current one counts),
   * then an era route once all 5 cities are lit. Returns { slug, key } where key is the result_next copy key.
   */
  function nextRoute(slug, blitz) {
    const cities = STAMPS.slice(1);
    const rec = blitz || {};
    const lit = (s) => s === slug || (rec[s] !== null && rec[s] !== undefined && Number.isFinite(Number(rec[s])));
    const start = cities.indexOf(slug);
    for (let i = 1; i <= cities.length; i++) {
      const s = cities[(start + i) % cities.length];
      if (!lit(s)) return { slug: s, key: 'city_tpl', name: s.slice(5) };
    }
    const era = slug === ERAS[0] ? ERAS[1] : ERAS[0];
    return { slug: era, key: era === ERAS[0] ? 'era_wars' : 'era_risorgimento' };
  }

  // ---------- DOM (app = the atlas controller) ----------
  const t = (k, v) => root.PP_COPY.t(k, v);

  function ensureCss() {
    const doc = root.document;
    if (!doc || doc.getElementById('pp-chronicle-css')) return;
    const link = doc.createElement('link');
    link.id = 'pp-chronicle-css';
    link.rel = 'stylesheet';
    link.href = '/css/chronicle.css';
    doc.head.appendChild(link);
  }

  function anchorOf(result) {
    const rows = result.querySelectorAll(':scope > .result-actions');
    return rows.length ? rows[rows.length - 1] : null;
  }

  function readRec(k) {
    try {
      const o = JSON.parse(root.localStorage.getItem(k) || '{}');
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (_) { return {}; }
  }
  const readBlitz = () => readRec(BLITZ_KEY);

  /** Fresh runs only: store the higher score in pp.pb.v1 and show #result-pb when an earlier score was beaten. */
  function renderPb(app, q, res, result) {
    const key = pbKey(q);
    if (!q || !q._prePb || q._pbDone || !key || !res) return null;
    q._pbDone = true;
    const u = pbUpdate(q._prePb, key, res.total);
    if (u.next === null) return null;
    const cur = readRec(PB_KEY);
    const now = pbUpdate(cur, key, u.next);
    if (now.next !== now.prev) {
      cur[key] = now.next;
      try { root.localStorage.setItem(PB_KEY, JSON.stringify(cur)); } catch (_) {}
    }
    if (u.delta === null || app._id('result-pb')) return null;
    const el = app.h('p', { class: 'result-pb', id: 'result-pb', role: 'status', 'data-delta': u.delta }, t('ritual.pb_tpl', { delta: u.delta }));
    const at = result.querySelector(':scope > .rank-title') || app._id('result-total');
    if (at) at.after(el);
    else result.append(el);
    return el;
  }

  function stampName(st) {
    return st.key === 'warmup' ? t('pride.stamp_warmup') : t(`blitz.name.${st.key}`);
  }

  function fillBanner(app, el, st, fresh) {
    el.textContent = '';
    el.dataset.done = String(st.done);
    el.dataset.fresh = fresh ? '1' : '0';
    const vars = { name: stampName(st), done: st.done, n: st.n };
    const msg = st.done >= st.n ? t('stamp_banner.all_tpl', { n: st.n }) : t(fresh ? 'ritual.stamp_new_tpl' : 'stamp_banner.lit_tpl', vars);
    const go = app.h('a', { href: '/', 'data-route': '', class: 'stamp-banner-link', id: 'stamp-banner-link' }, t('stamp_banner.cta'));
    go.addEventListener('click', () => {
      let n = 0;
      const seek = () => {
        const pass = app._id('home-passport');
        if (pass) return pass.scrollIntoView({ block: 'start' });
        if (++n < 25) setTimeout(seek, 120);
        return null;
      };
      setTimeout(seek, 0);
    });
    el.append(app.h('i', { class: 'stamp-banner-seal', 'aria-hidden': 'true' }), app.h('span', { class: 'stamp-banner-text' }, msg), go);
  }

  function renderStampBanner(app, q, result, before) {
    if (!q || q.kind !== 'quest' || !STAMPS.includes(q.slug)) return null;
    const fresh = stampFresh(q);
    const st = stampState(q.slug, [], readBlitz());
    const el = app.h('p', { class: 'stamp-banner', id: 'stamp-banner', role: 'status', 'data-slug': q.slug });
    fillBanner(app, el, st, fresh);
    if (before) before.before(el);
    else result.append(el);
    if (root.PP_API) {
      root.PP_API.get('/api/me/profile').then((res) => {
        if (res && el.isConnected) fillBanner(app, el, stampState(q.slug, res.stamps, readBlitz()), fresh);
      }).catch(() => {});
    }
    return el;
  }

  function renderNext(app, q, result, before) {
    if (!q || q.code || app._id('result-next')) return null;
    const nx = nextRoute(q.kind === 'quest' ? q.slug : null, readBlitz());
    const label = nx.name ? t(`result_next.${nx.key}`, { name: t(`blitz.name.${nx.name}`) }) : t(`result_next.${nx.key}`);
    const el = app.h('p', { class: 'result-next', id: 'result-next', 'data-slug': nx.slug },
      app.h('a', { href: `/q/${nx.slug}`, 'data-route': '', class: 'result-next-link', 'aria-label': `${t('result_next.label')}: ${label}` }, label));
    if (before) before.before(el);
    else result.append(el);
    return el;
  }

  function badgeEl(app, b, stop) {
    if (b.kind === 'photo') {
      const img = app.h('img', { class: 'chr-photo', src: b.src, alt: t('chronicle.photo_alt_tpl', { place: b.place }), width: 56, height: 56, loading: 'lazy', decoding: 'async' });
      return img;
    }
    return app.h('span', { class: 'chr-year', 'data-year': stop.year, role: 'img', 'aria-label': t('chronicle.badge_aria_tpl', { year: stop.year }) }, String(stop.year));
  }

  function paintChip(el, stop) {
    const P = root.PP_PALETTE;
    const card = stop.reveal.card;
    el.style.background = chipColor(P, null, card);
    const ans = stop.reveal.answer;
    if (!root.PP_PACK || !root.PP_GEO || !ans || typeof root.PP_PACK.polities !== 'function') return;
    root.PP_PACK.polities(stop.year).then((r) => {
      const props = polityProps(r && r.fc, { lat: ans.lat, lng: ans.lng }, root.PP_GEO.pointInPolygon);
      if (props) el.style.background = chipColor(P, props, card);
    }).catch(() => {});
  }

  function rowEl(app, stop, credits, bands, packId) {
    const b = badgeFor(credits, stop);
    const badge = badgeEl(app, b, stop);
    if (b.kind === 'year') paintChip(badge, stop);
    else badge.onerror = () => {
      const y = badgeEl(app, { kind: 'year' }, stop);
      paintChip(y, stop);
      badge.replaceWith(y);
    };
    const name = stopName(stop);
    const title = name ? t('chronicle.title_tpl', { year: stop.year, name }) : String(stop.year);
    const km = stop.km === null ? null : app.h('span', { class: 'chr-km', 'data-tier': emojiTier(stop.km, bands) }, t('chronicle.km_tpl', { km: stop.km }));
    const what = stop.reveal.card.what;
    return app.h('li', { class: 'chr-stop', 'data-year': stop.year, 'data-idx': stop.idx, 'data-badge': b.kind },
      badge,
      app.h('div', { class: 'chr-body' },
        app.h('p', { class: 'chr-head' }, app.h('strong', { class: 'chr-title' }, title), km),
        typeof what === 'string' && what ? app.h('p', { class: 'chr-what small' }, what) : null,
        app.h('a', { href: mapHref(stop, packId), 'data-route': '', class: 'chr-map' }, t('chronicle.map_tpl', { year: stop.year }))));
  }

  /** Mount banner + chronicle on #result. Returns the <details> (or null when nothing was revealed). */
  function render(app, q, res) {
    const result = app._id('result');
    if (!result || !q || app._id('result-chronicle')) return null;
    ensureCss();
    renderPb(app, q, res, result);
    const stops = buildStops(q.items, q.reveals, res && res.kms);
    const span = yearSpan(stops);
    const anchor = anchorOf(result);
    let details = null;
    if (span) {
      const list = app.h('ol', { class: 'chr-list', 'aria-label': t('chronicle.list_label') });
      details = app.h('details', { class: 'result-chronicle', id: 'result-chronicle', 'data-n': stops.length },
        app.h('summary', { class: 'chr-summary' }, t('chronicle.summary_tpl', { from: span.from, to: span.to, n: stops.length })),
        list);
      const packId = app.pack && app.pack.id;
      const bands = app.pack && app.pack.emoji;
      const fill = (credits) => {
        list.textContent = '';
        for (const s of stops) list.append(rowEl(app, s, credits, bands, packId));
      };
      fill(null);
      if (typeof app._theaterCredits === 'function') {
        app._theaterCredits().then((c) => { if (c && details.isConnected) fill(c); }).catch(() => {});
      }
      if (anchor) anchor.after(details);
      else result.append(details);
    }
    const before = details || (anchor && anchor.nextSibling) || null;
    renderNext(app, q, result, before);
    renderStampBanner(app, q, result, before);
    return details;
  }

  const PP_CHRONICLE = { STAMPS, buildStops, yearSpan, stopName, mapHref, landmarkFor, photoSrc, badgeFor, emojiTier, polityProps, chipColor, stampState, stampFresh, pbKey, pbUpdate, nextRoute, render };
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_CHRONICLE;
  if (typeof window !== 'undefined') root.PP_CHRONICLE = PP_CHRONICLE;
})(typeof window !== 'undefined' ? window : globalThis);
